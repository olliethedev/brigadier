//! The one Brigadier Simulator this daemon runs: its child, spoken to in JSON lines on its pipes.
//! It needs no macOS permissions, so it isn't started through LaunchServices as computer use's is;
//! the pipe is private to the two, and its signature is checked before each launch (fetch.rs).
//! A line with an `id` answers a call; one with an `ev` is the helper's own news, a live view's
//! frame or its end, and goes to live.rs. When the helper dies, live.rs hears it at once.

use super::{fetch, lock};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{RecvTimeoutError, Sender, channel};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

type Waiting = Arc<Mutex<HashMap<u64, Sender<Value>>>>;

struct Link {
    child: Child,
    stdin: ChildStdin,
    waiting: Waiting,
    /// CoreSimulator's version, and whether this helper was checked on it.
    version: (String, bool),
}

static LINK: Mutex<Option<Link>> = Mutex::new(None);
static NEXT: AtomicU64 = AtomicU64::new(1);

/// `req` answered by the helper within `wait`, its words on a failure.
pub(super) fn call(
    data: &Path,
    here: &dyn Fn() -> bool,
    mut req: Value,
    wait: Duration,
) -> Result<Value, String> {
    let id = NEXT.fetch_add(1, Ordering::SeqCst);
    req["id"] = id.into();
    let (tx, rx) = channel();
    {
        let mut link = lock(&LINK);
        if link
            .as_mut()
            .is_none_or(|l| l.child.try_wait().is_ok_and(|s| s.is_some()))
        {
            *link = Some(launch(data, here)?);
        }
        let l = link.as_mut().expect("launched");
        lock(&l.waiting).insert(id, tx);
        let line = format!("{req}\n");
        if l.stdin.write_all(line.as_bytes()).is_err() {
            *link = None;
            return Err("Brigadier Simulator stopped; nothing was sent. Try again.".into());
        }
    }
    match rx.recv_timeout(wait) {
        Ok(reply) if reply["ok"] == true => Ok(reply),
        Ok(reply) => Err(reply["error"].as_str().unwrap_or("Brigadier Simulator failed.").into()),
        Err(RecvTimeoutError::Disconnected) => {
            Err("Brigadier Simulator stopped mid-call; it may or may not have been done: read the screen again.".into())
        }
        Err(RecvTimeoutError::Timeout) => {
            // Stuck: it's ended, and the next call starts another.
            if let Some(mut l) = lock(&LINK).take() {
                let _ = l.child.kill();
            }
            Err(format!(
                "Brigadier Simulator didn't answer in {} s and was restarted; it may or may not have been done: read the screen again.",
                wait.as_secs()
            ))
        }
    }
}

/// `req` written to the running helper with no answer awaited: a live view's input, in order.
pub(super) fn post(mut req: Value) -> Result<(), String> {
    req["id"] = Value::Null;
    let mut link = lock(&LINK);
    let l = (link.as_mut()).ok_or("Brigadier Simulator isn't running; nothing was sent.")?;
    (l.stdin.write_all(format!("{req}\n").as_bytes()))
        .map_err(|_| "Brigadier Simulator stopped; nothing was sent.".to_string())
}

/// A line for the results while CoreSimulator is one this helper wasn't checked on.
pub(super) fn unchecked() -> Option<String> {
    let link = lock(&LINK);
    let (version, checked) = &link.as_ref()?.version;
    (!checked).then(|| format!("(CoreSimulator {version} is one Brigadier wasn't checked on: if a step misbehaves, that's likely why.)"))
}

fn launch(data: &Path, here: &dyn Fn() -> bool) -> Result<Link, String> {
    let exe = fetch::need(data, here)?;
    let mut child = Command::new(&exe)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Brigadier Simulator didn't start: {e}"))?;
    let stdin = child
        .stdin
        .take()
        .ok_or("Brigadier Simulator has no input.")?;
    let stdout = child
        .stdout
        .take()
        .ok_or("Brigadier Simulator has no output.")?;
    let waiting: Waiting = Arc::default();
    let replies = waiting.clone();
    thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            let Ok(reply) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            if reply.get("ev").is_some() {
                super::live::event(reply);
                continue;
            }
            let to = reply["id"]
                .as_u64()
                .and_then(|id| lock(&replies).remove(&id));
            if let Some(to) = to {
                let _ = to.send(reply);
            }
        }
        // Gone: whoever waits hears it at once, and so does every live view.
        lock(&replies).clear();
        super::live::helper_gone();
    });
    let mut link = Link {
        child,
        stdin,
        waiting,
        version: (String::new(), true),
    };
    // Its first answer says which CoreSimulator it loaded, for the version gate.
    let (tx, rx) = channel();
    lock(&link.waiting).insert(0, tx);
    let _ = link.stdin.write_all(b"{\"id\":0,\"op\":\"version\"}\n");
    let v = rx
        .recv_timeout(Duration::from_secs(20))
        .unwrap_or(json!({}));
    if v["ok"] != true {
        let _ = link.child.kill();
        return Err(v["error"]
            .as_str()
            .map_or("Brigadier Simulator didn't come up.".into(), |e| {
                format!("Brigadier Simulator couldn't start: {e}")
            }));
    }
    let version = v["coreSimulator"].as_str().unwrap_or("unknown").to_string();
    link.version = (version, v["checked"] == true);
    Ok(link)
}

/// Remove: the helper ends now; a later call would start it again.
pub(super) fn stop() {
    if let Some(mut l) = lock(&LINK).take() {
        let _ = l.child.kill();
    }
}
