//! `brigadier check "<cmd>"`: an identical check runs once per tree [D45]. The command runs here,
//! in the caller's own shell and at its level, like `preview` [D3023]; the daemon takes the
//! snapshot before and after it and holds the results. One is reused only for the same snapshot,
//! real folder, command, programs and environment (what Brigadier starts agents with, D152), and
//! kept only when the snapshot held still while it ran.
//! A check started while the same one runs waits for it: sharing, never a limit [D42, D43].
//! Brigadier never resets or cleans the tree.

use brigadier_core::worktrees::lost;
use brigadier_frames::{procs, spawn};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::env;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Condvar, LazyLock, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

pub const HELP: &str = include_str!("check.txt");

/// How much of a check's output is kept and shown again in full [D152].
// shortcut: the tail of a larger one, held in the daemon's memory; a file per result if one grows.
const KEPT: usize = 16 << 20;
/// A result is dropped a day after its run (proposed).
const DAY_MS: u64 = 24 * 3600 * 1000;
/// Under the caller's 660 s connection timeout: it asks again.
const ROUND: Duration = Duration::from_secs(500);

enum Slot {
    Running {
        pid: i32,
        start_us: u64,
        by: String,
        top: PathBuf,
        fp: String,
    },
    Done {
        exit: i64,
        output: String,
        by: String,
        at: u64,
        head: String,
    },
}

static CACHE: LazyLock<(Mutex<HashMap<String, Slot>>, Condvar)> =
    LazyLock::new(|| (Mutex::new(HashMap::new()), Condvar::new()));

/// The caller's side. `ask` sends one `check` call to the daemon.
pub fn run(args: &[String], ask: &mut dyn FnMut(Vec<String>) -> io::Result<Value>) -> Value {
    let words: Vec<&str> = args[1..].iter().map(String::as_str).collect();
    if words.is_empty() || words.contains(&"--help") {
        return json!({"ok": true, "text": HELP});
    }
    let cmd = words.join(" ");
    let here = match env::current_dir().and_then(brigadier_frames::canonical) {
        Ok(d) => d.to_string_lossy().into_owned(),
        Err(e) => return json!({"ok": false, "error": format!("No folder to run in: {e}")}),
    };
    let me = std::process::id();
    let begin = |s: &str| {
        vec![
            "check".into(),
            s.into(),
            here.clone(),
            seen(&cmd),
            me.to_string(),
            cmd.clone(),
        ]
    };
    let mut reply = ask(begin("--begin"));
    while reply.as_ref().is_ok_and(|r| r["again"] == true) {
        reply = ask(begin("--begin"));
    }
    let reply = match reply {
        Ok(r) if r["ok"] == true => r,
        Ok(r) => return r,
        Err(e) => return json!({"ok": false, "error": format!("Brigadier stopped answering: {e}")}),
    };
    if let Some(exit) = reply["exit"].as_i64() {
        // Said first, so the caller knows it reads another run's output [D152].
        let text = format!(
            "{}\n{}",
            reply["said"].as_str().unwrap_or(""),
            reply["output"].as_str().unwrap_or("")
        );
        return json!({"ok": exit == 0, "text": text, "exit": exit});
    }
    let (exit, output) = match shell(&cmd) {
        Ok(ran) => ran,
        Err(e) => return json!({"ok": false, "error": format!("`{cmd}` didn't start: {e}")}),
    };
    let said = match reply["key"].as_str() {
        Some(key) => {
            let end = vec![
                "check".into(),
                "--end".into(),
                key.into(),
                me.to_string(),
                exit.to_string(),
                output,
            ];
            match ask(end) {
                Ok(r) => r["said"]
                    .as_str()
                    .unwrap_or("Not credited: Brigadier didn't say.")
                    .to_string(),
                Err(e) => format!("Not credited: Brigadier stopped answering: {e}"),
            }
        }
        None => reply["said"]
            .as_str()
            .unwrap_or("Not credited.")
            .to_string(),
    };
    json!({"ok": exit == 0, "text": said, "exit": exit})
}

/// The environment part of the key [D152], by a hash: the caller's values of the variables
/// Brigadier starts every agent with (`setup::base_env`), but TMPDIR (one per session), its marks and
/// a CLI's sign-in home; the build settings the caller exported; and, for PATH, the file each of the
/// command's programs runs. What a CLI sets for itself in its shell (its markers, locale, pager)
/// isn't there.
fn seen(cmd: &str) -> String {
    use brigadier_core::adapters::{all, setup::system_env};
    let mut names: Vec<String> = ["HOME", "USER", "LANG"].map(String::from).into();
    names.extend(system_env().into_iter().map(|(k, _)| k));
    names.extend(all().iter().flat_map(|a| a.keys()));
    // And the build and test settings the caller exported (`RUSTFLAGS=-Dwarnings`, `NODE_ENV`): a
    // result under others isn't this check's. No CLI sets these in its shell, so sharing holds.
    let build = |k: &str| {
        let k = k.to_ascii_uppercase();
        ["FLAGS", "_OPTIONS", "_OPTS", "_ENV"]
            .iter()
            .any(|s| k.ends_with(s))
            || [
                "CARGO_",
                "RUST",
                "NODE_",
                "NPM_CONFIG_",
                "PNPM_",
                "YARN_",
                "PYTHON",
                "PIP_",
                "GO",
                "JAVA_",
                "GRADLE_",
                "MAVEN_",
                "CC",
                "CXX",
                "CI",
                "SDKROOT",
                "DEVELOPER_DIR",
                "MACOSX_DEPLOYMENT_TARGET",
            ]
            .iter()
            .any(|p| k.starts_with(p))
    };
    names.extend(env::vars_os().filter_map(|(k, _)| k.into_string().ok().filter(|k| build(k))));
    names.sort();
    names.dedup();
    let vars = names.iter().map(|k| match env::var_os(k) {
        Some(v) => format!("{k}={}\0", v.to_string_lossy()),
        None => format!("{k}\0"),
    });
    let path = env::var_os("PATH").unwrap_or_default();
    let programs = (brigadier_core::adapters::programs(cmd).into_iter())
        // Past wrappers and their options (`env A=1`, `timeout 60`), as `programs` reads them.
        .filter_map(|part| {
            let wrapper = |w: &str| {
                let name = Path::new(w)
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or(w);
                matches!(
                    name,
                    "timeout" | "env" | "nice" | "nohup" | "time" | "exec" | "command"
                ) || w.starts_with(['-', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'])
                    || w.contains('=')
            };
            part.split_whitespace()
                .find(|w| !wrapper(w))
                .map(String::from)
        })
        .map(|w| {
            let found = match w.contains('/') {
                true => brigadier_frames::canonical(&w).ok(),
                false => env::split_paths(&path)
                    .map(|d| d.join(&w))
                    .find(|f| f.is_file())
                    .and_then(|f| brigadier_frames::canonical(f).ok()),
            };
            found.map_or(w, |f| f.to_string_lossy().into_owned()) + "\0"
        });
    let all: String = vars.chain(programs).collect();
    hex([all.as_bytes()])
}

/// Runs `cmd` in the caller's shell, its output shown as it comes; its exit and output's tail.
fn shell(cmd: &str) -> io::Result<(i64, String)> {
    let (shell, flag) = if cfg!(windows) {
        ("cmd", "/C")
    } else {
        ("/bin/sh", "-c")
    };
    let (mut read, write) = io::pipe()?;
    let mut child = Command::new(shell)
        .args([flag, cmd])
        .stdin(Stdio::null())
        .stdout(write.try_clone()?)
        .stderr(write)
        .spawn()?;
    let (mut kept, mut buf, mut out) = (Vec::new(), [0u8; 8192], io::stdout());
    loop {
        let n = read.read(&mut buf)?;
        if n == 0 {
            break;
        }
        let _ = out.write_all(&buf[..n]).and_then(|_| out.flush());
        kept.extend_from_slice(&buf[..n]);
        if kept.len() > 2 * KEPT {
            kept.drain(..kept.len() - KEPT);
        }
    }
    let status = child.wait()?;
    // A signal's death reads as the shell's 128 + its number.
    #[cfg(unix)]
    let code = std::os::unix::process::ExitStatusExt::signal(&status).map(|s| 128 + s);
    #[cfg(not(unix))]
    let code = None;
    Ok((status.code().or(code).unwrap_or(1) as i64, tail(&kept)))
}

fn tail(bytes: &[u8]) -> String {
    let text = String::from_utf8_lossy(&bytes[bytes.len().saturating_sub(KEPT)..]);
    match bytes.len() > KEPT {
        true => format!(
            "…(earlier output cut)\n{}",
            text.trim_start_matches(|c: char| c != '\n')
        ),
        false => text.into_owned(),
    }
}

fn hex<'a>(parts: impl IntoIterator<Item = &'a [u8]>) -> String {
    let mut hash = Sha256::new();
    for part in parts {
        hash.update(part);
    }
    hash.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

/// The daemon's side, for the session `me`: `--begin <dir> <env> <pid> <cmd>` and
/// `--end <key> <pid> <exit> <output>`.
pub fn daemon(
    me: &str,
    args: &[String],
    rows: &dyn Fn() -> Vec<Value>,
    here: &dyn Fn() -> bool,
) -> Value {
    let a = |i: usize| args.get(i).map_or("", String::as_str);
    let pid = a(4).parse::<i32>().unwrap_or(0);
    match a(1) {
        "--begin" => begin(me, Path::new(a(2)), a(3), pid, a(5), rows, here),
        "--end" => end(
            me,
            a(2),
            a(3).parse().unwrap_or(0),
            a(4).parse().unwrap_or(1),
            a(5),
        ),
        _ => {
            json!({"ok": false, "error": "`brigadier check \"<command>\"` runs a check; `brigadier help checks` says how."})
        }
    }
}

fn begin(
    me: &str,
    dir: &Path,
    seen: &str,
    pid: i32,
    cmd: &str,
    rows: &dyn Fn() -> Vec<Value>,
    here: &dyn Fn() -> bool,
) -> Value {
    let not = |why: &str| json!({"ok": true, "said": format!("Not credited: {why}. It ran here and isn't kept.")});
    let Some((top, _)) = top_and_head(dir) else {
        return not("this folder isn't in a git checkout");
    };
    let fp = match lost::fingerprint(&top) {
        Ok(Some(fp)) => fp,
        Ok(None) => {
            return not(
                "the tree has uncommitted edits or untracked files, so no snapshot names it",
            );
        }
        Err(e) => return not(&format!("its snapshot couldn't be taken ({e})")),
    };
    let key = hex([
        fp.as_bytes(),
        b"\0",
        dir.as_os_str().as_encoded_bytes(),
        b"\0",
        seen.as_bytes(),
        b"\0",
        cmd.as_bytes(),
    ]);
    let (lock, ready) = &*CACHE;
    let mut cache = lock.lock().unwrap();
    let (started, mut waited) = (Instant::now(), false);
    loop {
        cache.retain(
            |_, s| !matches!(s, Slot::Done { at, .. } if now_ms().saturating_sub(*at) > DAY_MS),
        );
        let alive = |s: Option<&Slot>| matches!(s, Some(Slot::Running { pid, start_us, .. }) if procs::same(*pid, *start_us).is_some());
        // One that waited takes its snapshot again: the tree may have moved meanwhile.
        if waited && !alive(cache.get(&key)) {
            return json!({"ok": true, "again": true});
        }
        let running = match cache.get(&key) {
            Some(Slot::Done {
                exit,
                output,
                by,
                at,
                head,
            }) => {
                let mins = now_ms().saturating_sub(*at) / 60_000;
                // Named by its title too, so the caller knows whose run it reads [D152].
                let title = (rows().into_iter())
                    .find(|r| r["id"] == by.as_str())
                    .and_then(|r| {
                        r["title"]
                            .as_str()
                            .map(|t| format!(" (\u{201c}{t}\u{201d})"))
                    })
                    .unwrap_or_default();
                let who = match by == me {
                    true => "you".to_string(),
                    false => format!("session {by}{title}"),
                };
                let said = format!(
                    "Reused, not run again: {who} ran it {mins} min ago at this snapshot (HEAD {}), in this folder, and it exited {exit}. Its whole output:",
                    &head[..head.len().min(10)]
                );
                return json!({"ok": true, "exit": exit, "output": output, "said": said});
            }
            other => alive(other),
        };
        if !running {
            // Never started, or its runner is gone: this caller runs it.
            let Some(start_us) = procs::info(pid).map(|p| p.start_us) else {
                return not("the caller couldn't be found");
            };
            let (by, fp) = (me.to_string(), fp.clone());
            cache.insert(
                key.clone(),
                Slot::Running {
                    pid,
                    start_us,
                    by,
                    top: top.clone(),
                    fp,
                },
            );
            return json!({"ok": true, "key": key});
        }
        if !here() || started.elapsed() > ROUND {
            return json!({"ok": true, "again": true});
        }
        cache = ready.wait_timeout(cache, Duration::from_secs(1)).unwrap().0;
        waited = true;
    }
}

fn end(me: &str, key: &str, pid: i32, exit: i64, output: &str) -> Value {
    let (lock, ready) = &*CACHE;
    let ours = |s: Option<&Slot>| matches!(s, Some(Slot::Running { pid: p, by, .. }) if *p == pid && by == me);
    // Held as running till its last snapshot is taken, so no identical one starts meanwhile.
    let found = match lock.lock().unwrap().get(key) {
        s @ Some(Slot::Running { top, fp, .. }) if ours(s) => Some((top.clone(), fp.clone())),
        _ => None,
    };
    let Some((top, fp)) = found else {
        return json!({"ok": true, "said": "Not credited: this run wasn't the one Brigadier was waiting for."});
    };
    let held = lost::fingerprint(&top).ok().flatten() == Some(fp);
    let head = top_and_head(&top).map(|(_, h)| h).filter(|_| held);
    let mut cache = lock.lock().unwrap();
    let said = match (ours(cache.get(key)), head) {
        (true, Some(head)) => {
            let said = format!(
                "Credited: kept for this snapshot (HEAD {}); the same check here is reused, not run again.",
                &head[..head.len().min(10)]
            );
            let (by, at, output) = (me.to_string(), now_ms(), output.to_string());
            cache.insert(
                key.to_string(),
                Slot::Done {
                    exit,
                    output,
                    by,
                    at,
                    head,
                },
            );
            said
        }
        (true, None) => {
            cache.remove(key);
            "Not credited: the tree changed while it ran, so its result isn't kept.".to_string()
        }
        (false, _) => {
            "Not credited: this run wasn't the one Brigadier was waiting for.".to_string()
        }
    };
    ready.notify_all();
    json!({"ok": true, "said": said})
}

/// The checkout's top folder and its HEAD, for a folder in it.
fn top_and_head(dir: &Path) -> Option<(PathBuf, String)> {
    let out = spawn::windowless("git")
        .arg("-C")
        .arg(dir)
        .args(["rev-parse", "--show-toplevel", "HEAD"])
        .stdin(Stdio::null())
        .output()
        .ok()
        .filter(|o| o.status.success())?;
    let text = String::from_utf8(out.stdout).ok()?;
    let mut lines = text.lines();
    let top = brigadier_frames::canonical(lines.next()?).ok()?;
    Some((top, lines.next()?.to_string()))
}
