//! Windows: the emulator's raw RGB888 frames encoded to H.264 by Media Foundation with the iOS helper's
//! settings (High profile, low latency, no B-frames, a key frame every 300 and on each new watch),
//! written as the Mac's `ev: frame` lines (D60), unless turned off (`wanted`). The graphics card's encoder
//! first, driven by its events; Windows' own software encoder when there is none (D91). Neither (Windows
//! N without the Media Feature Pack) means None, and the view goes to PNG.

use crate::yuv;
use base64::Engine;
use serde_json::json;
use std::mem::ManuallyDrop;
use std::sync::atomic::{AtomicI32, Ordering};
use std::sync::{Arc, mpsc};
use std::time::Duration;
use windows::Win32::Foundation::VARIANT_TRUE;
use windows::Win32::Media::MediaFoundation::*;
use windows::Win32::System::Com::{
    CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree,
};
use windows::Win32::System::Variant::{VARIANT, VT_BOOL, VT_UI4};
use windows::core::{GUID, Interface, Result};

pub struct Encoder {
    mft: IMFTransform,
    out: Arc<Out>,
    pub size: (u32, u32),
    /// A graphics card's: its event thread's go-aheads for the next frame, and it takes NV12.
    asks: Option<mpsc::Receiver<()>>,
    count: i64,
}

/// What a finished frame goes out as; the graphics card's come on its event thread.
struct Out {
    watch: String,
    even: (usize, usize),
    /// SPS and PPS, put before a key frame that came without them.
    header: Vec<u8>,
    /// Zero when the encoder hands out its own samples.
    out_size: u32,
    rot: AtomicI32,
}

/// Media Foundation's objects here are free-threaded; Rust's types don't know it.
struct Free<T>(T);
unsafe impl<T> Send for Free<T> {}
unsafe impl Send for Encoder {}

const FRAME: i64 = 10_000_000 / 60;

fn uint(n: u32) -> VARIANT {
    let mut v = VARIANT::default();
    unsafe {
        (*v.Anonymous.Anonymous).vt = VT_UI4;
        (*v.Anonymous.Anonymous).Anonymous.ulVal = n;
    }
    v
}

/// On unless turned off in Settings › Simulators. Measured scrolling at ~50 fps on an RTX 3060 Ti and a
/// Ryzen's graphics: helper and emulator ~140–155% of a core in all against PNG's ~185%, a tenth of the data
/// (D91, D93).
pub fn wanted() -> bool {
    crate::yuv::setting("sim_h264") != "false"
}

impl Encoder {
    pub fn new(watch: &str, w: u32, h: u32) -> Option<Self> {
        unsafe {
            // The process's apartment; S_FALSE or a different mode on a later call is fine.
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            MFStartup(MF_VERSION, MFSTARTUP_LITE).ok()?;
        }
        for (card, name) in unsafe { cards() } {
            let opened = unsafe { card.ActivateObject::<IMFTransform>() }
                .and_then(|mft| unsafe { Self::open(watch, w, h, mft, true) });
            match opened {
                Ok(e) => {
                    eprintln!("frames {watch}: H.264 by {name}");
                    return Some(e);
                }
                Err(e) => eprintln!("frames {watch}: {name} refused: {e}"),
            }
        }
        unsafe {
            CoCreateInstance(&CLSID_MSH264EncoderMFT, None, CLSCTX_INPROC_SERVER)
                .and_then(|mft| Self::open(watch, w, h, mft, false))
        }
        .inspect(|_| eprintln!("frames {watch}: H.264 by Windows' software encoder"))
        .inspect_err(|e| eprintln!("frames {watch}: no Media Foundation H.264: {e}"))
        .ok()
    }

    unsafe fn open(watch: &str, w: u32, h: u32, mft: IMFTransform, card: bool) -> Result<Self> {
        let (ew, eh) = (w & !1, h & !1);
        unsafe {
            if let Ok(a) = mft.GetAttributes() {
                if card {
                    a.SetUINT32(&MF_TRANSFORM_ASYNC_UNLOCK, 1)?;
                }
                let _ = a.SetUINT32(&MF_LOW_LATENCY, 1);
            }
            if let Ok(api) = mft.cast::<ICodecAPI>() {
                let mut yes = VARIANT::default();
                (*yes.Anonymous.Anonymous).vt = VT_BOOL;
                (*yes.Anonymous.Anonymous).Anonymous.boolVal = VARIANT_TRUE;
                let _ = api.SetValue(&CODECAPI_AVLowLatencyMode, &yes);
                let _ = api.SetValue(&CODECAPI_AVEncMPVGOPSize, &uint(300));
                let _ = api.SetValue(&CODECAPI_AVEncMPVDefaultBPictureCount, &uint(0));
            }
            let size = (u64::from(ew) << 32) | u64::from(eh);
            let video = |sub: &GUID| -> Result<IMFMediaType> {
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
            // An encoder takes its output type first. The software one's name for I420 is IYUV; it
            // refuses the I420 FOURCC itself.
            mft.SetOutputType(0, &out, 0)?;
            let input = [MFVideoFormat_IYUV, MFVideoFormat_NV12][usize::from(card)];
            mft.SetInputType(0, &video(&input)?, 0)?;
            let header = mft
                .GetOutputCurrentType(0)
                .and_then(|t| {
                    let n = t.GetBlobSize(&MF_MT_MPEG_SEQUENCE_HEADER)?;
                    let mut b = vec![0; n as usize];
                    t.GetBlob(&MF_MT_MPEG_SEQUENCE_HEADER, &mut b, None)?;
                    Ok(b)
                })
                .unwrap_or_default();
            let info = mft.GetOutputStreamInfo(0)?;
            let own = info.dwFlags & MFT_OUTPUT_STREAM_PROVIDES_SAMPLES.0 as u32 != 0;
            let out = Arc::new(Out {
                watch: watch.into(),
                even: (ew as usize, eh as usize),
                header,
                out_size: if own {
                    0
                } else {
                    info.cbSize.max(ew * eh * 3 / 2)
                },
                rot: 0.into(),
            });
            let asks = if card {
                let events: IMFMediaEventGenerator = mft.cast()?;
                let (tx, rx) = mpsc::channel();
                let (m, o, ev) = (Free(mft.clone()), out.clone(), Free(events));
                std::thread::spawn(move || {
                    let (m, ev) = (m, ev);
                    // Ends when the encoder shuts down (Drop) or fails.
                    while let Ok(e) = ev.0.GetEvent(MF_EVENT_FLAG_NONE) {
                        let t = e.GetType().unwrap_or_default();
                        if t == METransformNeedInput.0 as u32 && tx.send(()).is_err() {
                            break;
                        }
                        if t == METransformHaveOutput.0 as u32
                            && let Err(e) = o.take(&m.0, true)
                        {
                            eprintln!("frames {}: encode failed {e}", o.watch);
                            break;
                        }
                    }
                });
                Some(rx)
            } else {
                None
            };
            mft.ProcessMessage(MFT_MESSAGE_NOTIFY_BEGIN_STREAMING, 0)?;
            mft.ProcessMessage(MFT_MESSAGE_NOTIFY_START_OF_STREAM, 0)?;
            Ok(Encoder {
                mft,
                out,
                size: (w, h),
                asks,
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
        // A card's encoder says when it's ready for the next frame.
        if let Some(asks) = &self.asks
            && asks.recv_timeout(Duration::from_secs(1)).is_err()
        {
            eprintln!(
                "frames {}: the encoder stopped asking for frames",
                self.out.watch
            );
            return false;
        }
        let (frame, ..) = [yuv::i420, yuv::nv12][usize::from(self.asks.is_some())](rgb, w, h);
        self.out.rot.store(rot, Ordering::Relaxed);
        // The first frame is a key frame anyway.
        let sent = unsafe { self.input(&frame, key && self.count > 0) };
        self.count += 1;
        let sent = match (sent, &self.asks) {
            (Ok(()), None) => unsafe { self.out.take(&self.mft, false) },
            (sent, _) => sent,
        };
        sent.inspect_err(|e| eprintln!("frames {}: encode failed {e}", self.out.watch))
            .is_ok()
    }

    unsafe fn input(&self, frame: &[u8], key: bool) -> Result<()> {
        unsafe {
            if key {
                let api: ICodecAPI = self.mft.cast()?;
                api.SetValue(&CODECAPI_AVEncVideoForceKeyFrame, &uint(1))?;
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
}

impl Out {
    /// Writes what the encoder has ready: one frame for a card's (one per its event), all of it for the
    /// software one.
    unsafe fn take(&self, mft: &IMFTransform, once: bool) -> Result<()> {
        loop {
            unsafe {
                let sample = if self.out_size == 0 {
                    None
                } else {
                    let s = MFCreateSample()?;
                    s.AddBuffer(&MFCreateMemoryBuffer(self.out_size)?)?;
                    Some(s)
                };
                let mut buf = [MFT_OUTPUT_DATA_BUFFER {
                    dwStreamID: 0,
                    pSample: ManuallyDrop::new(sample),
                    dwStatus: 0,
                    pEvents: ManuallyDrop::new(None),
                }];
                let mut status = 0;
                let got = mft.ProcessOutput(0, &mut buf, &mut status);
                let [b] = buf;
                drop(ManuallyDrop::into_inner(b.pEvents));
                let sample = ManuallyDrop::into_inner(b.pSample);
                match got {
                    Err(e) if e.code() == MF_E_TRANSFORM_NEED_MORE_INPUT => return Ok(()),
                    // Some cards settle their output type with the first frame.
                    Err(e) if e.code() == MF_E_TRANSFORM_STREAM_CHANGE => {
                        mft.SetOutputType(0, &mft.GetOutputAvailableType(0, 0)?, 0)?;
                        continue;
                    }
                    Err(e) => return Err(e),
                    Ok(()) => {}
                }
                if let Some(sample) = sample {
                    let one = sample.ConvertToContiguousBuffer()?;
                    let (mut at, mut len) = (std::ptr::null_mut(), 0);
                    one.Lock(&mut at, None, Some(&mut len))?;
                    let data = std::slice::from_raw_parts(at, len as usize).to_vec();
                    one.Unlock()?;
                    self.send(data);
                }
                if once {
                    return Ok(());
                }
            }
        }
    }

    fn send(&self, data: Vec<u8>) {
        let key = yuv::nal_types(&data).any(|t| t == 5);
        let data = if key && !yuv::nal_types(&data).any(|t| t == 7) {
            [&self.header[..], &data].concat()
        } else {
            data
        };
        crate::line(
            &json!({"ev": "frame", "watch": self.watch, "codec": "h264", "key": key,
            "w": self.even.0, "h": self.even.1, "rot": self.rot.load(Ordering::Relaxed),
            "data": base64::engine::general_purpose::STANDARD.encode(&data)}),
        );
    }
}

impl Drop for Encoder {
    fn drop(&mut self) {
        // A card's encoder ends its event thread by shutting down.
        if self.asks.is_some()
            && let Ok(s) = self.mft.cast::<IMFShutdown>()
        {
            let _ = unsafe { s.Shutdown() };
        }
    }
}

/// The graphics card's H.264 encoders, best first, each with its name.
unsafe fn cards() -> Vec<(IMFActivate, String)> {
    let kind = |sub| MFT_REGISTER_TYPE_INFO {
        guidMajorType: MFMediaType_Video,
        guidSubtype: sub,
    };
    let (input, output) = (kind(MFVideoFormat_NV12), kind(MFVideoFormat_H264));
    let (mut list, mut n) = (std::ptr::null_mut(), 0);
    let flags = MFT_ENUM_FLAG(MFT_ENUM_FLAG_HARDWARE.0 | MFT_ENUM_FLAG_SORTANDFILTER.0);
    unsafe {
        if MFTEnumEx(
            MFT_CATEGORY_VIDEO_ENCODER,
            flags,
            Some(&input),
            Some(&output),
            &mut list,
            &mut n,
        )
        .is_err()
            || list.is_null()
        {
            return vec![];
        }
        let all: Vec<_> = (0..n as usize)
            .filter_map(|i| std::ptr::read(list.add(i)))
            .collect();
        CoTaskMemFree(Some(list.cast()));
        all.into_iter()
            .map(|a| {
                let len = a.GetStringLength(&MFT_FRIENDLY_NAME_Attribute).unwrap_or(0);
                let mut name = vec![0u16; len as usize + 1];
                let _ = a.GetString(&MFT_FRIENDLY_NAME_Attribute, &mut name, None);
                let name = String::from_utf16_lossy(&name[..len as usize]);
                (a, name)
            })
            .collect()
    }
}
