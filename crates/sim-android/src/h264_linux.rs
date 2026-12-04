//! Linux loads the system's OpenH264 first, or Cisco's separately downloaded library (D87).
//! ABI 7 and 8 have different frame layouts; ABI 7 uses the stable parameter prefix and its own output layout.

use base64::Engine;
use openh264::encoder::{
    BitRate, EncoderConfig, FrameRate, IntraFramePeriod, Profile, RateControlMode, UsageType,
};
use openh264::formats::{YUVSlices, YUVSource};
use openh264_sys2::{API, ISVCEncoder, SEncParamExt, SSourcePicture};
use serde_json::json;
use std::path::PathBuf;

// One per stream, so the size gap costs nothing.
#[allow(clippy::large_enum_variant)]
enum Codec {
    V7(Abi7),
    V8(openh264::encoder::Encoder),
}

pub struct Encoder {
    codec: Codec,
    watch: String,
    pub size: (u32, u32),
    count: u64,
}

/// On unless turned off in Settings › Simulators. Measured scrolling in WSL on a software GPU: helper and
/// emulator 807% of a core at 43 fps against PNG's 836% at 39, a twentieth of the data (D87, D93).
pub fn wanted() -> bool {
    crate::yuv::setting("sim_openh264") != "false"
}

impl Encoder {
    pub fn new(watch: &str, w: u32, h: u32) -> Option<Self> {
        if w < 2 || h < 2 || w.max(h) > 3840 || w.min(h) > 2160 {
            return None;
        }
        let data = PathBuf::from(std::env::var_os("BRIGADIER_SIM_DATA")?);
        let rate = (u64::from(w) * u64::from(h) * 6).clamp(6_000_000, 30_000_000) as u32;
        let config = EncoderConfig::new()
            .usage_type(UsageType::ScreenContentRealTime)
            .profile(Profile::Baseline)
            .bitrate(BitRate::from_bps(rate))
            .rate_control_mode(RateControlMode::Bitrate)
            .max_frame_rate(FrameRate::from_hz(60.0))
            .intra_frame_period(IntraFramePeriod::from_num_frames(300))
            .skip_frames(false);
        // The soname fixes the ABI; downloaded binaries are also checked against Cisco's hashes.
        let v8 = unsafe { openh264::OpenH264API::from_blob_path_unchecked("libopenh264.so.8") }
            .ok()
            .and_then(|api| openh264::encoder::Encoder::with_api_config(api, config).ok());
        let codec = if let Some(enc) = v8 {
            Codec::V8(enc)
        } else {
            let v7 = Abi7::new(w & !1, h & !1, rate);
            match v7 {
                Some(enc) => Codec::V7(enc),
                None => {
                    let api = openh264::OpenH264API::from_blob_path(
                        data.join("openh264/libopenh264.so.8"),
                    )
                    .ok()?;
                    Codec::V8(openh264::encoder::Encoder::with_api_config(api, config).ok()?)
                }
            }
        };
        Some(Self {
            codec,
            watch: watch.into(),
            size: (w, h),
            count: 0,
        })
    }

    pub fn encode(&mut self, rgb: &[u8], rot: i32, key: bool) -> bool {
        let (w, h) = (self.size.0 as usize, self.size.1 as usize);
        if rgb.len() != w * h * 3 {
            return false;
        }
        let (frame, ew, eh) = crate::yuv::i420(rgb, w, h);
        let (y, uv) = frame.split_at(ew * eh);
        let (u, v) = uv.split_at(ew * eh / 4);
        let yuv = YUVSlices::new((y, u, v), (ew, eh), (ew, ew / 2, ew / 2));
        // ABI 7's defaults are baseline, with no B-frames; request the same IDR interval as the Mac.
        let key = key || self.count.is_multiple_of(300);
        let ms = self.count * 1000 / 60;
        self.count += 1;
        let data = match &mut self.codec {
            Codec::V8(enc) => {
                if key {
                    enc.force_intra_frame();
                }
                let Ok(frame) = enc.encode_at(&yuv, openh264::Timestamp::from_millis(ms)) else {
                    return false;
                };
                frame.to_vec()
            }
            Codec::V7(enc) => match enc.encode(&yuv, ms, key) {
                Some(frame) => frame,
                None => return false,
            },
        };
        if data.is_empty() {
            return false;
        }
        let key = crate::yuv::nal_types(&data).any(|t| t == 5);
        crate::line(
            &json!({"ev": "frame", "watch": self.watch, "codec": "h264", "key": key,
            "w": ew, "h": eh, "rot": rot,
            "data": base64::engine::general_purpose::STANDARD.encode(&data)}),
        );
        true
    }
}

// OpenH264 2.3–2.5 (soname 7) differs from 2.6 (soname 8) only by appended PSNR fields in
// SEncParamExt and SSourcePicture, and one in each SLayerBSInfo. Never use ABI 8's layer stride for 7.
#[repr(C)]
#[derive(Clone, Copy, Default)]
struct Layer7 {
    temporal: u8,
    spatial: u8,
    quality: u8,
    frame_type: i32,
    layer_type: u8,
    subsequence: i32,
    count: i32,
    lengths: *mut i32,
    bytes: *mut u8,
}

#[repr(C)]
struct Frame7 {
    count: i32,
    layers: [Layer7; 128],
    frame_type: i32,
    size: i32,
    timestamp: i64,
}

#[cfg(target_pointer_width = "64")]
const _: () = {
    assert!(std::mem::size_of::<Layer7>() == 40);
    assert!(std::mem::size_of::<Frame7>() == 5144);
};

struct Abi7 {
    api: openh264_sys2::DynamicAPI,
    ptr: *mut ISVCEncoder,
}

// The stream task owns this encoder and its buffers exclusively.
unsafe impl Send for Abi7 {}

impl Abi7 {
    fn new(w: u32, h: u32, rate: u32) -> Option<Self> {
        unsafe {
            let api =
                openh264_sys2::DynamicAPI::from_blob_path_unchecked("libopenh264.so.7").ok()?;
            let v = api.WelsGetCodecVersion();
            if v.uMajor != 2 || !(3..=5).contains(&v.uMinor) {
                return None;
            }
            let mut ptr = std::ptr::null_mut();
            if api.WelsCreateSVCEncoder(&mut ptr) != 0 || ptr.is_null() {
                return None;
            }
            let enc = Self { api, ptr };
            let vt = &**ptr;
            let mut params = SEncParamExt::default();
            // ABI 7 writes/reads the shared prefix, leaving ABI 8's appended PSNR flags alone.
            if vt.GetDefaultParams?(ptr, &mut params) != 0 {
                return None;
            }
            params.iPicWidth = w as i32;
            params.iPicHeight = h as i32;
            params.iUsageType = openh264_sys2::SCREEN_CONTENT_REAL_TIME;
            params.iTargetBitrate = rate as i32;
            params.iRCMode = openh264_sys2::RC_BITRATE_MODE;
            params.fMaxFrameRate = 60.0;
            params.uiIntraPeriod = 300;
            params.bEnableFrameSkip = false;
            params.iEntropyCodingModeFlag = 0;
            let layer = &mut params.sSpatialLayers[0];
            layer.uiProfileIdc = openh264_sys2::PRO_BASELINE;
            layer.iVideoWidth = w as i32;
            layer.iVideoHeight = h as i32;
            layer.fFrameRate = 60.0;
            layer.iSpatialBitrate = rate as i32;
            layer.iMaxSpatialBitrate = rate as i32;
            layer.sSliceArgument.uiSliceNum = 1;
            if vt.InitializeExt?(ptr, &params) != 0 {
                return None;
            }
            Some(enc)
        }
    }

    fn encode(&mut self, yuv: &impl YUVSource, ms: u64, key: bool) -> Option<Vec<u8>> {
        unsafe {
            let vt = &**self.ptr;
            if key && vt.ForceIntraFrame?(self.ptr, true) != 0 {
                return None;
            }
            let (w, h) = yuv.dimensions();
            let (sy, su, sv) = yuv.strides();
            let picture = SSourcePicture {
                iColorFormat: openh264_sys2::videoFormatI420,
                iStride: [sy as i32, su as i32, sv as i32, 0],
                pData: [
                    yuv.y().as_ptr().cast_mut(),
                    yuv.u().as_ptr().cast_mut(),
                    yuv.v().as_ptr().cast_mut(),
                    std::ptr::null_mut(),
                ],
                iPicWidth: w as i32,
                iPicHeight: h as i32,
                uiTimeStamp: ms as i64,
                ..Default::default()
            };
            let mut frame = Frame7 {
                count: 0,
                layers: [Layer7::default(); 128],
                frame_type: 0,
                size: 0,
                timestamp: 0,
            };
            // The function's ABI is identical, but it writes Frame7, not SFrameBSInfo from 2.6.
            if vt.EncodeFrame?(self.ptr, &picture, (&raw mut frame).cast()) != 0 {
                return None;
            }
            let layers = frame.layers.get(..usize::try_from(frame.count).ok()?)?;
            let mut data = Vec::new();
            for layer in layers {
                if layer.count == 0 {
                    continue;
                }
                if !(1..=128).contains(&layer.count)
                    || layer.lengths.is_null()
                    || layer.bytes.is_null()
                {
                    return None;
                }
                let lengths = std::slice::from_raw_parts(layer.lengths, layer.count as usize);
                let len = lengths
                    .iter()
                    .try_fold(0usize, |sum, &n| sum.checked_add(usize::try_from(n).ok()?))?;
                if len > usize::try_from(frame.size).ok()? {
                    return None;
                }
                data.extend_from_slice(std::slice::from_raw_parts(layer.bytes, len));
            }
            Some(data)
        }
    }
}

impl Drop for Abi7 {
    fn drop(&mut self) {
        unsafe {
            self.api.WelsDestroySVCEncoder(self.ptr);
        }
    }
}
