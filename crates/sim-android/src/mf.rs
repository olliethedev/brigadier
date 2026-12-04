//! Windows: the emulator's raw RGB888 frames encoded to H.264 by Media Foundation's own encoder with
//! the iOS helper's settings (High profile, low latency, no B-frames, a key frame on each new watch),
//! written as the Mac's `ev: frame` lines (D60). No encoder (Windows N without the Media Feature
//! Pack) means None, and the view goes to PNG.

use crate::yuv;
use base64::Engine;
use serde_json::json;
use std::mem::ManuallyDrop;
use windows::Win32::Media::MediaFoundation::*;
use windows::Win32::System::Com::{
    CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx,
};
use windows::Win32::System::Variant::{VARIANT, VT_UI4};
use windows::core::Interface;

pub struct Encoder {
    mft: IMFTransform,
    watch: String,
    pub size: (u32, u32),
    /// SPS and PPS, put before a key frame that came without them.
    header: Vec<u8>,
    out_size: u32,
    count: i64,
}

// The encoder is free-threaded; the stream's task owns this alone.
unsafe impl Send for Encoder {}

const FRAME: i64 = 10_000_000 / 60;

impl Encoder {
    pub fn new(watch: &str, w: u32, h: u32) -> Option<Self> {
        Self::open(watch, w, h)
            .inspect_err(|e| eprintln!("frames {watch}: no Media Foundation H.264: {e}"))
            .ok()
    }

    fn open(watch: &str, w: u32, h: u32) -> windows::core::Result<Self> {
        let (ew, eh) = (w & !1, h & !1);
        unsafe {
            // The process's apartment; S_FALSE or a different mode on a later call is fine.
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            MFStartup(MF_VERSION, MFSTARTUP_LITE)?;
            let mft: IMFTransform =
                CoCreateInstance(&CLSID_MSH264EncoderMFT, None, CLSCTX_INPROC_SERVER)?;
            if let Ok(a) = mft.GetAttributes() {
                let _ = a.SetUINT32(&MF_LOW_LATENCY, 1);
            }
            let size = (u64::from(ew) << 32) | u64::from(eh);
            let video = |sub: &windows::core::GUID| -> windows::core::Result<IMFMediaType> {
                let t = MFCreateMediaType()?;
                t.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)?;
                t.SetGUID(&MF_MT_SUBTYPE, sub)?;
                t.SetUINT64(&MF_MT_FRAME_SIZE, size)?;
                t.SetUINT64(&MF_MT_FRAME_RATE, (60 << 32) | 1)?;
                t.SetUINT64(&MF_MT_PIXEL_ASPECT_RATIO, (1 << 32) | 1)?;
                t.SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32)?;
                t.SetUINT32(&MF_MT_YUV_MATRIX, MFVideoTransferMatrix_BT709.0 as u32)?;
                t.SetUINT32(&MF_MT_VIDEO_NOMINAL_RANGE, MFNominalRange_16_235.0 as u32)?;
                Ok(t)
            };
            // serve-sim's numbers, as the Mac's: 0.1 bit a pixel at 60 fps, 6–30 Mbps.
            let rate = ((ew * eh) as f64 * 60.0 * 0.1).clamp(6e6, 30e6) as u32;
            let out = video(&MFVideoFormat_H264)?;
            out.SetUINT32(&MF_MT_AVG_BITRATE, rate)?;
            out.SetUINT32(&MF_MT_MPEG2_PROFILE, eAVEncH264VProfile_High.0 as u32)?;
            // An encoder takes its output type first.
            mft.SetOutputType(0, &out, 0)?;
            // Its own name for I420; it refuses the I420 FOURCC itself.
            mft.SetInputType(0, &video(&MFVideoFormat_IYUV)?, 0)?;
            let header = mft
                .GetOutputCurrentType(0)
                .and_then(|t| {
                    let n = t.GetBlobSize(&MF_MT_MPEG_SEQUENCE_HEADER)?;
                    let mut b = vec![0; n as usize];
                    t.GetBlob(&MF_MT_MPEG_SEQUENCE_HEADER, &mut b, None)?;
                    Ok(b)
                })
                .unwrap_or_default();
            let out_size = mft.GetOutputStreamInfo(0)?.cbSize.max(ew * eh * 3 / 2);
            mft.ProcessMessage(MFT_MESSAGE_NOTIFY_BEGIN_STREAMING, 0)?;
            mft.ProcessMessage(MFT_MESSAGE_NOTIFY_START_OF_STREAM, 0)?;
            Ok(Encoder {
                mft,
                watch: watch.into(),
                size: (w, h),
                header,
                out_size,
                count: 0,
            })
        }
    }

    /// One `w*h*3` RGB888 frame; false when Media Foundation refused it. `rot` goes out with it.
    pub fn encode(&mut self, rgb: &[u8], rot: i32, key: bool) -> bool {
        let (w, h) = (self.size.0 as usize, self.size.1 as usize);
        if rgb.len() != w * h * 3 {
            return false;
        }
        let (frame, ew, eh) = yuv::i420(rgb, w, h);
        let sent = unsafe { self.input(&frame, key && self.count > 0) };
        self.count += 1;
        let sent = sent.and_then(|()| unsafe { self.output() });
        match sent {
            Ok(outs) => {
                for data in outs {
                    let key = yuv::nal_types(&data).any(|t| t == 5);
                    let data = if key && !yuv::nal_types(&data).any(|t| t == 7) {
                        [&self.header[..], &data].concat()
                    } else {
                        data
                    };
                    crate::line(
                        &json!({"ev": "frame", "watch": self.watch, "codec": "h264", "key": key,
                        "w": ew, "h": eh, "rot": rot,
                        "data": base64::engine::general_purpose::STANDARD.encode(&data)}),
                    );
                }
                true
            }
            Err(e) => {
                eprintln!("frames {}: encode failed {e}", self.watch);
                false
            }
        }
    }

    unsafe fn input(&self, frame: &[u8], key: bool) -> windows::core::Result<()> {
        unsafe {
            if key {
                let api: ICodecAPI = self.mft.cast()?;
                let mut one = VARIANT::default();
                (*one.Anonymous.Anonymous).vt = VT_UI4;
                (*one.Anonymous.Anonymous).Anonymous.ulVal = 1;
                api.SetValue(&CODECAPI_AVEncVideoForceKeyFrame, &one)?;
            }
            let buf = MFCreateMemoryBuffer(frame.len() as u32)?;
            let mut at = std::ptr::null_mut();
            buf.Lock(&mut at, None, None)?;
            std::ptr::copy_nonoverlapping(frame.as_ptr(), at, frame.len());
            buf.Unlock()?;
            buf.SetCurrentLength(frame.len() as u32)?;
            let sample = MFCreateSample()?;
            sample.AddBuffer(&buf)?;
            sample.SetSampleTime(self.count * FRAME)?;
            sample.SetSampleDuration(FRAME)?;
            self.mft.ProcessInput(0, &sample, 0)
        }
    }

    /// What the encoder has ready, each an Annex B access unit.
    unsafe fn output(&self) -> windows::core::Result<Vec<Vec<u8>>> {
        let mut outs = vec![];
        loop {
            unsafe {
                let sample = MFCreateSample()?;
                sample.AddBuffer(&MFCreateMemoryBuffer(self.out_size)?)?;
                let mut buf = [MFT_OUTPUT_DATA_BUFFER {
                    dwStreamID: 0,
                    pSample: ManuallyDrop::new(Some(sample)),
                    dwStatus: 0,
                    pEvents: ManuallyDrop::new(None),
                }];
                let mut status = 0;
                let got = self.mft.ProcessOutput(0, &mut buf, &mut status);
                let [b] = buf;
                drop(ManuallyDrop::into_inner(b.pEvents));
                let sample = ManuallyDrop::into_inner(b.pSample);
                match got {
                    Err(e) if e.code() == MF_E_TRANSFORM_NEED_MORE_INPUT => return Ok(outs),
                    Err(e) => return Err(e),
                    Ok(()) => {}
                }
                let Some(sample) = sample else { continue };
                let one = sample.ConvertToContiguousBuffer()?;
                let (mut at, mut len) = (std::ptr::null_mut(), 0);
                one.Lock(&mut at, None, Some(&mut len))?;
                outs.push(std::slice::from_raw_parts(at, len as usize).to_vec());
                one.Unlock()?;
            }
        }
    }
}
