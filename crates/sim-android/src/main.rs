//! Brigadier Android: the daemon's Android emulator helper, one binary on macOS, Linux and Windows,
//! inside the Brigadier Simulator download. It reaches each emulator through its own gRPC, secured by
//! the token from `-grpc-use-token`. It speaks Brigadier Simulator's lines (crates/cli/src/sim/live.rs):
//! one JSON request per line on stdin, answered by `id` on stdout, and `ev` lines of its own for a
//! view's frames and its end. A request with a null `id` gets no answer.

// Each platform's H.264 encoder, one `Encoder` interface; PNG where none is built (D27, D40, D60).
#[cfg(target_os = "macos")]
mod h264;
#[cfg(target_os = "linux")]
#[path = "h264_linux.rs"]
mod h264;
#[cfg(windows)]
#[path = "mf.rs"]
mod h264;
mod keys;
#[cfg(any(windows, target_os = "linux"))]
mod yuv;
#[allow(clippy::all)]
mod pb {
    tonic::include_proto!("android.emulation.control");
}

use base64::Engine;
use pb::emulator_controller_client::EmulatorControllerClient;
use pb::{
    image_format::ImgFormat, keyboard_event::KeyEventType, physical_model_value::PhysicalType,
};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::io::Write;
use std::sync::{Arc, Mutex};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::task::AbortHandle;
use tonic::metadata::{Ascii, MetadataValue};
use tonic::service::interceptor::InterceptedService;
use tonic::transport::Channel;

#[derive(Clone)]
struct Auth(MetadataValue<Ascii>);

impl tonic::service::Interceptor for Auth {
    fn call(&mut self, mut req: tonic::Request<()>) -> Result<tonic::Request<()>, tonic::Status> {
        req.metadata_mut().insert("authorization", self.0.clone());
        Ok(req)
    }
}

type Client = EmulatorControllerClient<InterceptedService<Channel, Auth>>;

/// A `touch` on a screen turned from the panel's frame: the daemon sends it by adb instead (droid.rs).
const TURNED: &str = "turned";

/// One emulator: its client, its screen in pixels in its natural frame, and the turns Rotate made.
struct Emu {
    client: Client,
    size: (f64, f64),
    turns: Mutex<u32>,
    input: Mutex<Option<tokio::sync::mpsc::UnboundedSender<pb::InputEvent>>>,
}

static EMUS: Mutex<Option<HashMap<String, Arc<Emu>>>> = Mutex::new(None);
/// Each view's stream, and its call for a key frame.
type Watch = (AbortHandle, Arc<tokio::sync::Notify>);
static WATCHES: Mutex<Option<HashMap<String, Watch>>> = Mutex::new(None);

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn line(v: &Value) {
    let mut out = std::io::stdout().lock();
    let _ = writeln!(out, "{v}");
    let _ = out.flush();
}

fn words(s: tonic::Status) -> String {
    match s.code() {
        tonic::Code::Unavailable => {
            "The emulator's gRPC isn't answering: is it still running?".into()
        }
        tonic::Code::Unauthenticated | tonic::Code::PermissionDenied => {
            "The emulator refused its token.".into()
        }
        _ => format!("The emulator said: {}", s.message()),
    }
}

async fn emu(req: &Value) -> Result<Arc<Emu>, String> {
    let at = req["grpc"].as_str().ok_or("No emulator given.")?;
    let token = req["token"].as_str().ok_or("No gRPC token given.")?;
    // By token too: an emulator started again on the port has a new one.
    let key = format!("{at} {token}");
    if let Some(e) = lock(&EMUS).get_or_insert_default().get(&key) {
        return Ok(e.clone());
    }
    let auth =
        MetadataValue::try_from(format!("Bearer {token}")).map_err(|_| "A bad gRPC token.")?;
    let channel = (Channel::from_shared(format!("http://{at}")).map_err(|e| e.to_string())?)
        // Room for a raw frame in flight (Expo's serve-emu uses 8 MiB windows).
        .initial_stream_window_size(8 << 20)
        .initial_connection_window_size(16 << 20)
        .connect()
        .await
        .map_err(|e| format!("The emulator's gRPC at {at} didn't connect: {e}"))?;
    let mut client = EmulatorControllerClient::with_interceptor(channel, Auth(auth))
        .max_decoding_message_size(64 << 20);
    let status = client.get_status(()).await.map_err(words)?.into_inner();
    let px = |k: &str| {
        status
            .platform_config
            .get(k)
            .and_then(|v| v.parse::<f64>().ok())
    };
    let size = (
        px("hw.lcd.width").unwrap_or(1080.0),
        px("hw.lcd.height").unwrap_or(2400.0),
    );
    let e = Arc::new(Emu {
        client,
        size,
        turns: Mutex::new(0),
        input: Mutex::new(None),
    });
    let mut emus = lock(&EMUS);
    let emus = emus.get_or_insert_default();
    // The port's last emulator went with its token.
    emus.retain(|k, _| !k.starts_with(&format!("{at} ")));
    emus.insert(key, e.clone());
    Ok(e)
}

async fn stream(e: &Emu, raw: bool) -> Result<tonic::Streaming<pb::Image>, String> {
    // A square box: the emulator fits the screen in it, so turned it's as sharp as upright.
    let side = (e.size.0.max(e.size.1) / 2.0) as u32;
    let format = [ImgFormat::Png, ImgFormat::Rgb888][usize::from(raw)];
    let format = pb::ImageFormat {
        format: format as i32,
        width: side,
        height: side,
        ..Default::default()
    };
    let frames = e.client.clone().stream_screenshot(format).await;
    Ok(frames.map_err(words)?.into_inner())
}

/// A view's frames, until unwatched or the stream ends. Raw frames encoded to H.264 as the iOS helper
/// does where the platform has an encoder; PNG at half size where it has none or it refuses.
async fn watch(id: String, e: Arc<Emu>) -> Result<(), String> {
    #[cfg_attr(
        not(any(target_os = "macos", target_os = "linux", windows)),
        allow(unused_mut)
    )]
    let mut raw = cfg!(any(target_os = "macos", target_os = "linux", windows));
    let mut frames = stream(&e, raw).await?;
    let key = Arc::new(tokio::sync::Notify::new());
    let (for_task, asked) = (id.clone(), key.clone());
    let task = tokio::spawn(async move {
        let id = for_task;
        #[cfg(any(target_os = "macos", target_os = "linux", windows))]
        let mut enc: Option<h264::Encoder> = None;
        let mut last: Option<pb::Image> = None;
        let error = loop {
            // A key frame asked for on a still screen is the last frame again.
            let (img, key) = tokio::select! {
                got = frames.message() => match got {
                    Ok(Some(img)) => (img, false),
                    Ok(None) => break "The emulator ended the stream.".to_string(),
                    Err(s) => break words(s),
                },
                () = asked.notified(), if raw => match last.take() {
                    Some(img) => (img, true),
                    None => continue,
                },
            };
            let f = img.format.clone().unwrap_or_default();
            let rot = f.rotation.map_or(0, |r| r.rotation);
            #[cfg(any(target_os = "macos", target_os = "linux", windows))]
            if raw {
                if enc.as_ref().is_none_or(|x| x.size != (f.width, f.height)) {
                    enc = h264::Encoder::new(&id, f.width, f.height);
                }
                if enc.as_mut().is_some_and(|x| x.encode(&img.image, rot, key)) {
                    last = Some(img);
                    continue;
                }
                eprintln!(
                    "frames {id}: no H.264 for {:?}, PNG instead",
                    (f.width, f.height)
                );
                (raw, enc) = (false, None);
                match stream(&e, false).await {
                    Ok(s) => frames = s,
                    Err(err) => break err,
                }
                continue;
            }
            let _ = key; // Every PNG is whole.
            let data = base64::engine::general_purpose::STANDARD.encode(&img.image);
            line(
                &json!({"ev": "frame", "watch": id, "codec": "png", "key": true,
                "w": f.width, "h": f.height, "rot": rot, "data": data}),
            );
        };
        if lock(&WATCHES).get_or_insert_default().remove(&id).is_some() {
            line(&json!({"ev": "ended", "watch": id, "error": error}));
        }
    });
    lock(&WATCHES)
        .get_or_insert_default()
        .insert(id, (task.abort_handle(), key));
    Ok(())
}

/// The owner's live input goes on one stream per emulator, as Android Studio's: in order, without a
/// call for each event; one that ended opens again with the next event. An agent's is a call each, so
/// a failure is heard and the daemon goes by adb instead (droid.rs).
async fn send(e: &Emu, ev: pb::input_event::Type, live: bool) -> Result<(), String> {
    use pb::input_event::Type;
    if !live {
        let mut c = e.client.clone();
        let sent = match ev {
            Type::KeyEvent(k) => c.send_key(k).await.map(drop),
            Type::TouchEvent(t) => c.send_touch(t).await.map(drop),
            _ => Ok(()),
        };
        return sent.map_err(words);
    }
    let mut ev = pb::InputEvent { r#type: Some(ev) };
    let mut tx = lock(&e.input);
    if let Some(t) = tx.as_ref() {
        match t.send(ev) {
            Ok(()) => return Ok(()),
            Err(back) => ev = back.0,
        }
    }
    let (t, rx) = tokio::sync::mpsc::unbounded_channel();
    let mut client = e.client.clone();
    tokio::spawn(async move {
        let events = tokio_stream::wrappers::UnboundedReceiverStream::new(rx);
        if let Err(s) = client.stream_input_event(events).await {
            eprintln!("input: {}", words(s));
        }
    });
    t.send(ev).map_err(|_| "The input stream didn't open.")?;
    *tx = Some(t);
    Ok(())
}

async fn key(e: &Emu, key: &str, kind: KeyEventType, live: bool) -> Result<(), String> {
    let ev = pb::KeyboardEvent {
        event_type: kind as i32,
        key: key.into(),
        ..Default::default()
    };
    send(e, pb::input_event::Type::KeyEvent(ev), live).await
}

/// Keys held down around the last: `cmd+a`, `shift+tab`.
async fn combo(e: &Emu, keys: &[String], live: bool) -> Result<(), String> {
    let Some((last, held)) = keys.split_last() else {
        return Err("No key given.".into());
    };
    for m in held {
        key(e, m, KeyEventType::Keydown, live).await?;
    }
    let sent = key(e, last, KeyEventType::Keypress, live).await;
    for m in held.iter().rev() {
        key(e, m, KeyEventType::Keyup, live).await?;
    }
    sent
}

async fn touch(e: &Emu, x: i32, y: i32, down: bool, live: bool) -> Result<(), String> {
    let touch = pb::Touch {
        x,
        y,
        identifier: 0,
        pressure: i32::from(down),
        expiration: pb::touch::EventExpiration::NeverExpire as i32,
        ..Default::default()
    };
    let ev = pb::TouchEvent {
        touches: vec![touch],
        display: 0,
    };
    send(e, pb::input_event::Type::TouchEvent(ev), live).await
}

/// A failure after part of the input went: the daemon mustn't send it all again by adb (droid.rs).
fn partly(e: String) -> String {
    format!("{e}; part of it was sent, so it may or may not have been done: read the screen again.")
}

/// An agent's text: printable ASCII as key events; anything else pasted from the clipboard, which is
/// put back after (the emulator's keyboard has no keys for it).
async fn text(e: &Emu, text: &str) -> Result<(), String> {
    if text.chars().all(|c| (' '..='~').contains(&c)) {
        let chars: Vec<char> = text.chars().collect();
        // The proto warns against more than ~1 kB a call.
        for (i, part) in chars.chunks(500).enumerate() {
            let ev = pb::KeyboardEvent {
                text: part.iter().collect(),
                ..Default::default()
            };
            let sent = send(e, pb::input_event::Type::KeyEvent(ev), false).await;
            sent.map_err(|err| if i > 0 { partly(err) } else { err })?;
        }
        return Ok(());
    }
    let mut c = e.client.clone();
    let was = c.get_clipboard(()).await.ok().map(|r| r.into_inner());
    c.set_clipboard(pb::ClipData { text: text.into() })
        .await
        .map_err(words)?;
    // The guest hears the host's clipboard a moment later.
    tokio::time::sleep(std::time::Duration::from_millis(150)).await;
    let pasted = combo(e, &["Control".into(), "v".into()], false).await;
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    if let Some(was) = was {
        let _ = c.set_clipboard(was).await;
    }
    pasted
}

async fn handle(req: &Value) -> Result<Value, String> {
    let op = req["op"].as_str().unwrap_or("");
    if op == "version" {
        return Ok(json!({"helper": "android", "version": env!("CARGO_PKG_VERSION")}));
    }
    if op == "unwatch" {
        if let Some(task) = lock(&WATCHES)
            .get_or_insert_default()
            .remove(req["watch"].as_str().unwrap_or(""))
        {
            task.0.abort();
        }
        return Ok(json!({}));
    }
    if op == "keyframe" {
        if let Some(w) = lock(&WATCHES)
            .get_or_insert_default()
            .get(req["watch"].as_str().unwrap_or(""))
        {
            w.1.notify_one();
        }
        return Ok(json!({}));
    }
    let e = emu(req).await?;
    match op {
        "watch" => watch(req["watch"].as_str().ok_or("No watch id.")?.into(), e).await?,
        "press" => {
            let at = |k: &str, n: f64| (req[k].as_f64().unwrap_or(0.0).clamp(0.0, 1.0) * n) as i32;
            touch(
                &e,
                at("x", e.size.0),
                at("y", e.size.1),
                req["phase"] != "up",
                true,
            )
            .await?;
        }
        // An agent's tap or swipe, in pixels of the screen as it read (`screen`).
        "touch" => {
            let (w, h) = (
                req["screen"][0].as_f64().unwrap_or(e.size.0),
                req["screen"][1].as_f64().unwrap_or(e.size.1),
            );
            // The emulator's touches are in the panel's unturned frame; a turned screen goes by adb.
            if (w > h) != (e.size.0 > e.size.1) {
                return Err(TURNED.into());
            }
            let points: Vec<(i32, i32)> = (req["points"].as_array().into_iter().flatten())
                .map(|p| {
                    let v = |i: usize, n: f64, of: f64| {
                        (p[i].as_f64().unwrap_or(0.0) * n / of).clamp(0.0, n) as i32
                    };
                    (v(0, e.size.0, w), v(1, e.size.1, h))
                })
                .collect();
            let (Some(first), Some(last)) = (points.first(), points.last()) else {
                return Err("No points.".into());
            };
            let step = req["ms"].as_f64().unwrap_or(0.0) / (points.len().max(2) - 1) as f64;
            touch(&e, first.0, first.1, true, false).await?;
            let rest = async {
                for p in &points[1..] {
                    tokio::time::sleep(std::time::Duration::from_millis(step as u64)).await;
                    touch(&e, p.0, p.1, true, false).await?;
                }
                touch(&e, last.0, last.1, false, false).await
            };
            rest.await.map_err(partly)?;
        }
        "keys" if req["text"].is_string() => text(&e, req["text"].as_str().unwrap_or("")).await?,
        "keys" => {
            let combo_ = req["combo"].as_str().unwrap_or("");
            let keys: Option<Vec<String>> = combo_.split('+').map(keys::w3c).collect();
            let keys = keys.ok_or(format!(
                "Not sent: there's no {combo_} key on Android: brigadier sim --help."
            ))?;
            combo(&e, &keys, false).await?;
        }
        "key" => {
            let k = req["key"].as_str().ok_or("No key given.")?;
            // Shift is already in a printable key's value; the rest are held around it.
            let mut keys: Vec<String> = (req["mods"].as_array().into_iter().flatten())
                .filter_map(|m| match m.as_str()? {
                    "ctrl" => Some("Control".into()),
                    "alt" => Some("Alt".into()),
                    "meta" => Some("Meta".into()),
                    "shift" if k.chars().count() > 1 => Some("Shift".into()),
                    _ => None,
                })
                .collect();
            keys.push(k.into());
            combo(&e, &keys, true).await?;
        }
        "button" => match req["name"].as_str().unwrap_or("") {
            "home" => key(&e, "GoHome", KeyEventType::Keypress, false).await?,
            "back" => key(&e, "GoBack", KeyEventType::Keypress, false).await?,
            "rotate" => {
                let turns = {
                    let mut t = lock(&e.turns);
                    *t = (*t + 1) % 4;
                    *t
                };
                // The device turned a quarter to the left each time, as the emulator's own Rotate.
                let value = pb::ParameterValue {
                    data: vec![0.0, 0.0, 90.0 * turns as f32],
                };
                let model = pb::PhysicalModelValue {
                    target: PhysicalType::Rotation as i32,
                    value: Some(value),
                    ..Default::default()
                };
                e.client
                    .clone()
                    .set_physical_model(model)
                    .await
                    .map_err(words)?;
            }
            other => {
                let k = keys::w3c(other).ok_or(format!(
                    "Not sent: there's no {other} key on Android: brigadier sim --help."
                ))?;
                key(&e, &k, KeyEventType::Keypress, false).await?
            }
        },
        // The Device menu's clipboard, through the emulator's own (simulator.md "Controls").
        "clipboard" => {
            let got = e.client.clone().get_clipboard(()).await.map_err(words)?;
            return Ok(json!({"text": got.into_inner().text}));
        }
        "setClipboard" => {
            let text = req["text"].as_str().unwrap_or("").to_string();
            (e.client.clone().set_clipboard(pb::ClipData { text }).await).map_err(words)?;
        }
        other => return Err(format!("No helper op `{other}`.")),
    }
    Ok(json!({}))
}

#[tokio::main]
async fn main() {
    let mut lines = BufReader::new(tokio::io::stdin()).lines();
    // Input for one emulator goes in the order it came; each emulator's calls run one at a time.
    let mut queues: HashMap<String, tokio::sync::mpsc::UnboundedSender<Value>> = HashMap::new();
    while let Ok(Some(text)) = lines.next_line().await {
        let Ok(req) = serde_json::from_str::<Value>(&text) else {
            continue;
        };
        // A key frame asked for doesn't wait behind an agent's swipe.
        let at = match req["op"] == "keyframe" {
            true => "keyframe".into(),
            false => req["grpc"].as_str().unwrap_or("").to_string(),
        };
        let queue = queues.entry(at).or_insert_with(|| {
            let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<Value>();
            tokio::spawn(async move {
                while let Some(req) = rx.recv().await {
                    let reply = handle(&req).await;
                    if req["id"].is_null() {
                        continue;
                    }
                    let mut body = match reply {
                        Ok(mut body) => {
                            body["ok"] = true.into();
                            body
                        }
                        Err(e) => json!({"ok": false, "error": e}),
                    };
                    body["id"] = req["id"].clone();
                    line(&body);
                }
            });
            tx
        });
        let _ = queue.send(req);
    }
    // The daemon closed the pipe: it's gone, and so is this.
    std::process::exit(0);
}
