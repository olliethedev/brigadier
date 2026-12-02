//! Voice input [D151]: a recorded clip in, its words out, by Parakeet TDT 0.6B v3 through
//! transcribe.cpp on this computer. It picks the language itself, from 25 European ones. The model
//! downloads on first use to `<data>/voice/`, resumed if cut off and pinned by its sha256; it stays
//! loaded while used and is let go after `IDLE`. Both apps send the same `voice` command.

use base64::Engine;
use brigadier_core::adapters::setup;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use std::{fs, thread};
use symphonia::core::codecs::audio::AudioDecoderOptions;
use symphonia::core::formats::probe::Hint;
use symphonia::core::formats::{FormatOptions, TrackType};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use transcribe_cpp::{Model, RunOptions, Session};

const URL: &str = "https://huggingface.co/handy-computer/parakeet-tdt-0.6b-v3-gguf/resolve/main/parakeet-tdt-0.6b-v3-Q5_K_M.gguf";
const SHA256: &str = "cc722e76adc1a629fc0b2535de879d99b8160d07ad4c0215e2ca7d7ea0ae4b8f";
const SIZE: u64 = 548_946_272;
const FILE: &str = "parakeet-tdt-0.6b-v3-Q5_K_M.gguf";
/// A clip as sent, and its length once decoded [D152: 5 minutes, a little over for the stop].
const MAX_CLIP: usize = 12 << 20;
const RATE: usize = 16_000;
const MAX_SAMPLES: usize = RATE * 310;
/// How long the model stays loaded after its last clip; it holds about 1 GB.
const IDLE: Duration = Duration::from_secs(300);
const OFFLINE: &str =
    "Couldn't download the voice model. Check that this computer is online, then try again.";
const MISMATCH: &str = "The voice model's download didn't match the one Brigadier expects, so it wasn't used. Try again.";

enum Fetch {
    Idle,
    Running(u64),
    Failed(String),
}

static FETCH: Mutex<Fetch> = Mutex::new(Fetch::Idle);
/// The loaded model's session and its last use; one clip at a time goes through it.
static ENGINE: Mutex<Option<(Session, Instant)>> = Mutex::new(None);

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn dir(data: &Path) -> PathBuf {
    data.join("voice")
}

pub fn run(data: &Path, args: &[String]) -> io::Result<Value> {
    match args.get(1).map(String::as_str) {
        Some("status") => Ok(status(data)),
        Some("get") => {
            get(data);
            Ok(status(data))
        }
        Some("remove") => {
            if matches!(*lock(&FETCH), Fetch::Running(_)) {
                return Err(io::Error::other("The voice model is still downloading."));
            }
            *lock(&ENGINE) = None;
            match fs::remove_dir_all(dir(data)) {
                Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e),
                _ => {}
            }
            *lock(&FETCH) = Fetch::Idle;
            Ok(status(data))
        }
        Some("transcribe") => transcribe(data, args.get(2).map_or("", |s| s)),
        _ => Err(io::Error::other(
            "usage: brigadier voice status|get|remove|transcribe <base64 clip>",
        )),
    }
}

/// The model as it is now: `ready` once it's whole in its place.
fn status(data: &Path) -> Value {
    if dir(data).join(FILE).is_file() {
        return json!({"ok": true, "state": "ready", "done": SIZE, "size": SIZE});
    }
    match &*lock(&FETCH) {
        Fetch::Running(done) => {
            json!({"ok": true, "state": "downloading", "done": done, "size": SIZE})
        }
        Fetch::Failed(e) => {
            json!({"ok": true, "state": "failed", "done": 0, "size": SIZE, "error": e})
        }
        Fetch::Idle => json!({"ok": true, "state": "missing", "done": 0, "size": SIZE}),
    }
}

/// Starts the download unless the model is here or one is running.
fn get(data: &Path) {
    if dir(data).join(FILE).is_file() {
        return;
    }
    let mut fetch = lock(&FETCH);
    if matches!(*fetch, Fetch::Running(_)) {
        return;
    }
    *fetch = Fetch::Running(0);
    let data = data.to_path_buf();
    thread::spawn(move || {
        let done = download(&dir(&data));
        *lock(&FETCH) = match done {
            Ok(()) => Fetch::Idle,
            Err(e) => Fetch::Failed(e),
        };
    });
}

fn download(dir: &Path) -> Result<(), String> {
    let part = dir.join(format!("{FILE}.part"));
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let have = fs::metadata(&part).map_or(0, |f| f.len());
    if brigadier_core::os::free_bytes(dir).is_some_and(|free| free < SIZE - have.min(SIZE)) {
        return Err(format!(
            "Not enough disk space for the voice model: it needs {} MB free.",
            SIZE.div_ceil(1_000_000)
        ));
    }
    if have < SIZE {
        fetched(&part)?;
    }
    let mut file = fs::File::open(&part).map_err(|e| e.to_string())?;
    let mut hash = Sha256::new();
    let mut buf = vec![0; 1 << 16];
    loop {
        match file.read(&mut buf).map_err(|e| e.to_string())? {
            0 => break,
            n => hash.update(&buf[..n]),
        }
    }
    let sha: String = hash.finalize().iter().map(|b| format!("{b:02x}")).collect();
    if sha != SHA256 {
        // A bad piece can't be found again, so the next try starts over.
        let _ = fs::remove_file(&part);
        return Err(MISMATCH.into());
    }
    fs::rename(&part, dir.join(FILE)).map_err(|e| e.to_string())
}

/// curl carries on from what `part` already holds [D151].
fn fetched(part: &Path) -> Result<(), String> {
    let curl = setup::find("curl", &[]).ok_or("Couldn't find curl to download the voice model.")?;
    let mut child = brigadier_frames::spawn::windowless(curl)
        .args(["-fsSL", "-C", "-", "--connect-timeout", "15"])
        .args(["--speed-limit", "1024", "--speed-time", "30", "-o"])
        .arg(part)
        .arg(URL)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    let status = loop {
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            break status;
        }
        *lock(&FETCH) = Fetch::Running(fs::metadata(part).map_or(0, |f| f.len()));
        thread::sleep(Duration::from_millis(250));
    };
    let len = fs::metadata(part).map_or(0, |f| f.len());
    match status.code() {
        Some(0) if len == SIZE => Ok(()),
        // Couldn't resolve, connect, or send; timed out, too slow, or cut off.
        Some(6 | 7 | 18 | 28 | 35 | 52 | 55 | 56) => Err(OFFLINE.into()),
        Some(23) => Err("Not enough disk space for the voice model.".into()),
        _ if len > SIZE => {
            let _ = fs::remove_file(part);
            Err(MISMATCH.into())
        }
        // Resuming past the end, or a server that won't resume: start over next time.
        Some(33 | 36) => {
            let _ = fs::remove_file(part);
            Err(OFFLINE.into())
        }
        code => Err(format!(
            "Couldn't download the voice model (curl {}). Try again.",
            code.unwrap_or(-1)
        )),
    }
}

fn transcribe(data: &Path, clip: &str) -> io::Result<Value> {
    let model = dir(data).join(FILE);
    if !model.is_file() {
        return Ok(
            json!({"ok": false, "missing": true, "error": "The voice model isn't on this computer yet."}),
        );
    }
    if clip.len() > MAX_CLIP * 4 / 3 + 4 {
        return Err(io::Error::other("That clip is too long."));
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(clip)
        .map_err(|_| io::Error::other("That clip isn't audio."))?;
    let pcm = decode(bytes)?;
    let Some(speech) = speech(&pcm) else {
        return Ok(json!({"ok": true, "text": ""}));
    };
    let mut engine = lock(&ENGINE);
    if engine.is_none() {
        static QUIET: std::sync::Once = std::sync::Once::new();
        QUIET.call_once(transcribe_cpp::disable_logging);
        let session = Model::load(&model)
            .and_then(|m| m.session())
            .map_err(|e| io::Error::other(format!("Couldn't load the voice model: {e}")))?;
        *engine = Some((session, Instant::now()));
        thread::spawn(|| {
            loop {
                thread::sleep(Duration::from_secs(30));
                let mut engine = lock(&ENGINE);
                match &*engine {
                    Some((_, used)) if used.elapsed() < IDLE => {}
                    _ => {
                        *engine = None;
                        return;
                    }
                }
            }
        });
    }
    let (session, used) = engine.as_mut().expect("loaded above");
    let heard = session.run(speech, &RunOptions::default());
    *used = Instant::now();
    let heard =
        heard.map_err(|e| io::Error::other(format!("Couldn't turn that into text: {e}")))?;
    Ok(json!({"ok": true, "text": heard.text.trim()}))
}

/// The clip as 16 kHz mono: an m4a from the phone, a wav from the desktop, or any other the
/// enabled formats read.
fn decode(bytes: Vec<u8>) -> io::Result<Vec<f32>> {
    fn bad<E>(_: E) -> io::Error {
        io::Error::other("That clip isn't audio this computer can read.")
    }
    let mss = MediaSourceStream::new(Box::new(io::Cursor::new(bytes)), Default::default());
    let mut format = symphonia::default::get_probe()
        .probe(
            &Hint::new(),
            mss,
            FormatOptions::default(),
            MetadataOptions::default(),
        )
        .map_err(bad)?;
    let track = format
        .default_track(TrackType::Audio)
        .ok_or_else(|| bad(()))?;
    let id = track.id;
    let params = (track.codec_params.as_ref())
        .and_then(|p| p.audio())
        .ok_or_else(|| bad(()))?;
    let mut decoder = symphonia::default::get_codecs()
        .make_audio_decoder(params, &AudioDecoderOptions::default())
        .map_err(bad)?;
    let (mut mono, mut rate, mut frame) = (Vec::new(), 0, Vec::new());
    while let Some(packet) = format.next_packet().map_err(bad)? {
        if packet.track_id != id {
            continue;
        }
        let Ok(buf) = decoder.decode(&packet) else {
            continue;
        };
        let channels = buf.spec().channels().count().max(1);
        rate = buf.spec().rate() as usize;
        frame.resize(buf.samples_interleaved(), 0f32);
        buf.copy_to_slice_interleaved(&mut frame);
        mono.extend(
            frame
                .chunks(channels)
                .map(|c| c.iter().sum::<f32>() / channels as f32),
        );
        if rate > 0 && mono.len() / rate > MAX_SAMPLES / RATE {
            return Err(io::Error::other("That clip is over 5 minutes."));
        }
    }
    if rate == 0 || rate == RATE {
        return Ok(mono);
    }
    // Linear is enough for speech; the recorders already ask for 16 kHz.
    let step = rate as f64 / RATE as f64;
    let n = (mono.len() as f64 / step) as usize;
    Ok((0..n)
        .map(|i| {
            let at = i as f64 * step;
            let (j, t) = (at as usize, (at.fract()) as f32);
            let next = mono.get(j + 1).copied().unwrap_or(mono[j]);
            mono[j] + (next - mono[j]) * t
        })
        .collect())
}

/// The clip from its first sound to its last, by loudness per 30 ms; None when there's under
/// 0.3 s of it or no voice in it, so silence and room noise never come back as invented words.
fn speech(pcm: &[f32]) -> Option<&[f32]> {
    const FRAME: usize = RATE * 30 / 1000;
    let loud: Vec<f32> = pcm
        .chunks(FRAME)
        .map(|f| (f.iter().map(|s| s * s).sum::<f32>() / f.len() as f32).sqrt())
        .collect();
    let mut sorted = loud.clone();
    sorted.sort_by(f32::total_cmp);
    // Above the room's own hum, as its quietest tenth sounds.
    let floor = sorted.get(sorted.len() / 10).copied().unwrap_or(0.0);
    let over = (floor * 3.0).max(0.006);
    let heard: Vec<usize> = (0..loud.len()).filter(|&i| loud[i] > over).collect();
    if heard.len() < 10 {
        return None;
    }
    // A bump or the phone's rising gain is loud too, and comes back as made-up words [D175]: a
    // voice's pitch is the speech, so some of the loud part must have it (120 ms, a short "yes").
    let frame = |i: usize| &pcm[i * FRAME..((i + 1) * FRAME).min(pcm.len())];
    if heard.iter().filter(|&&i| voiced(frame(i))).take(4).count() < 4 {
        return None;
    }
    // A breath either side, so the first and last words aren't clipped.
    let pad = 8;
    let from = heard[0].saturating_sub(pad) * FRAME;
    let to = ((heard[heard.len() - 1] + 1 + pad) * FRAME).min(pcm.len());
    Some(&pcm[from..to])
}

/// A frame that repeats itself at a voice's pitch, 80 to 400 Hz. Pre-emphasis first, so a room's
/// low rumble, which follows itself at every short lag, doesn't count as one.
fn voiced(frame: &[f32]) -> bool {
    let x: Vec<f32> = frame.windows(2).map(|w| w[1] - 0.97 * w[0]).collect();
    // Running energy, so each lag's two halves cost one subtraction.
    let mut e = vec![0f32; x.len() + 1];
    for (i, s) in x.iter().enumerate() {
        e[i + 1] = e[i] + s * s;
    }
    let n = x.len();
    (RATE / 400..=RATE / 80)
        .take_while(|&lag| lag < n)
        .any(|lag| {
            let ab: f32 = x[..n - lag].iter().zip(&x[lag..]).map(|(a, b)| a * b).sum();
            ab > 0.5 * ((e[n - lag] - e[0]) * (e[n] - e[lag])).sqrt()
        })
}
