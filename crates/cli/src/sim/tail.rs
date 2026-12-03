//! The Device tab's app picker and logs (simulator.md "The tab"): the apps sessions installed on a
//! device, and the lines of the one launched there last, by the picker or an agent's `sim launch`,
//! streamed to the device's views while one watches.

use super::simctl::{self, Device};
use super::{android, live, lock, records};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::io::{BufRead, BufReader};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::sync::mpsc::{RecvTimeoutError, channel};
use std::thread;
use std::time::Duration;

/// A device's app launched last, and the log stream following it while a view watches.
type Tail = (String, Option<Child>);
static TAILS: Mutex<Option<HashMap<String, Tail>>> = Mutex::new(None);

/// The `log` predicate for `app`'s own lines and prints, not the system frameworks' chatter in its process.
pub(super) fn predicate(udid: &str, app: &str) -> String {
    let q = simctl::quoted(app);
    let exe = simctl::app_key(udid, app, "CFBundleExecutable").map(|e| {
        let e = simctl::quoted(&e);
        format!(" OR (process == \"{e}\" AND NOT subsystem BEGINSWITH \"com.apple\")")
    });
    format!("(subsystem == \"{q}\"{})", exe.unwrap_or_default())
}

/// `{"ev": "apps"}` for `d`'s views: the apps any session installed there, and the one launched last.
pub(super) fn apps(data: &std::path::Path, d: &Device) -> Value {
    let named: Vec<Value> = (records::on(data, &d.udid).iter())
        .map(|id| {
            let name = match d.android() {
                true => None,
                false => simctl::app_key(&d.udid, id, "CFBundleDisplayName")
                    .or_else(|| simctl::app_key(&d.udid, id, "CFBundleName")),
            };
            json!({"id": id, "name": name.unwrap_or_else(|| id.clone())})
        })
        .collect();
    let app = lock(&TAILS)
        .get_or_insert_default()
        .get(&d.udid)
        .map(|t| t.0.clone());
    json!({"ev": "apps", "apps": named, "app": app})
}

/// `app` came up on `d`: its views' picker shows it, and its logs follow while one watches.
pub(super) fn launched(data: &std::path::Path, d: &Device, app: &str) {
    if let Some((_, Some(mut was))) = lock(&TAILS)
        .get_or_insert_default()
        .insert(d.udid.clone(), (app.into(), None))
    {
        let _ = was.kill();
        let _ = was.wait();
    }
    if live::watched(&d.udid) {
        live::tell(&d.udid, apps(data, d));
        follow(d);
    }
}

/// A view started watching `d`: its picker, and the logs of the app launched last, if they aren't
/// followed already.
pub(super) fn watching(data: &std::path::Path, d: &Device) {
    live::tell(&d.udid, apps(data, d));
    follow(d);
}

fn follow(d: &Device) {
    let d = d.clone();
    // Off the caller's thread: reading the app's pid or executable takes a moment.
    thread::spawn(move || stream(&d));
}

fn stream(d: &Device) {
    let current = || {
        let mut all = lock(&TAILS);
        (all.get_or_insert_default().get(&d.udid))
            .filter(|t| t.1.is_none())
            .map(|t| t.0.clone())
    };
    let Some(app) = current() else { return };
    let mut c = match (d.android(), d.serial.as_deref()) {
        (true, Some(s)) => {
            // Not running yet the moment `am start` returns, on a slow boot.
            let pid = (0..20).find_map(|_| {
                let out = android::shell(s, &["pidof", &app], 15).unwrap_or_default();
                let pid = out.split_whitespace().next().map(String::from);
                if pid.is_none() {
                    thread::sleep(Duration::from_millis(500));
                }
                pid
            });
            let (Some(pid), Ok(adb)) = (pid, android::adb_exe()) else {
                return;
            };
            let mut c = Command::new(adb);
            c.args(["-s", s, "logcat", "-v", "time", &format!("--pid={pid}")]);
            c
        }
        (true, None) => return,
        (false, _) => {
            let mut c = Command::new("/usr/bin/xcrun");
            let p = predicate(&d.udid, &app);
            c.args([
                "simctl",
                "spawn",
                &d.udid,
                "log",
                "stream",
                "--style",
                "compact",
                "--predicate",
                &p,
            ]);
            c
        }
    };
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut c, 0x0800_0000);
    let Ok(mut spawned) = c
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
    else {
        return;
    };
    let Some(out) = spawned.stdout.take() else {
        return;
    };
    let pid = spawned.id();
    {
        let mut all = lock(&TAILS);
        match all.get_or_insert_default().get_mut(&d.udid) {
            // Still the app launched last, and not followed meanwhile.
            Some(t) if t.0 == app && t.1.is_none() => t.1 = Some(spawned),
            _ => {
                let _ = spawned.kill();
                let _ = spawned.wait();
                return;
            }
        }
    }
    let (udid, android) = (d.udid.clone(), d.android());
    let (tx, rx) = channel::<String>();
    thread::spawn(move || {
        for l in BufReader::new(out).lines().map_while(Result::ok) {
            if tx.send(l).is_err() {
                break;
            }
        }
    });
    // Lines go out a tenth of a second at a time; the stream ends once no view watches.
    thread::spawn(move || {
        loop {
            let mut lines = vec![];
            let ended = loop {
                match rx.recv_timeout(Duration::from_millis(100)) {
                    Ok(l) => lines.extend(line(&l, android)),
                    Err(RecvTimeoutError::Timeout) => break false,
                    Err(RecvTimeoutError::Disconnected) => break true,
                }
                if lines.len() >= 200 {
                    break false;
                }
            };
            if !lines.is_empty() {
                live::tell(&udid, json!({"ev": "logs", "lines": lines}));
            }
            if ended || !live::watched(&udid) {
                // Only its own stream: a later launch may have started another.
                let mine = (lock(&TAILS).get_or_insert_default().get_mut(&udid))
                    .and_then(|t| t.1.take_if(|c| c.id() == pid));
                if let Some(mut c) = mine {
                    let _ = c.kill();
                    let _ = c.wait();
                }
                return;
            }
        }
    });
}

/// One stream line as the tab's `LogLine`: `log stream --style compact`'s `2026-12-03 23:59:01.123 E  …`,
/// or `logcat -v time`'s `12-03 23:59:01.123 E/Tag( 123): …`.
fn line(l: &str, android: bool) -> Option<Value> {
    let (at, rest) = match android {
        true => (l.get(6..18)?, l.get(19..)?),
        false => (l.get(11..23)?, l.get(24..)?),
    };
    if !at.as_bytes().first()?.is_ascii_digit() {
        return None;
    }
    let error = matches!(rest.chars().next(), Some('E' | 'F'));
    let text = match android {
        true => rest,
        false => rest.split_once(' ').map_or(rest, |(_, t)| t.trim_start()),
    };
    Some(json!({"at": at, "error": error, "text": text}))
}
