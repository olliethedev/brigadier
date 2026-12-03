//! Settings › Simulators (`brigadier sim status | download | install android|ios | licence |
//! remove`), polled for progress as computer use's status is. Nothing installs without its click.
//! Android installs through Google's `android` CLI, which carries its own Java: it lives, unpacked,
//! under `<data>/android/` and goes with Remove; the SDK it installs goes in the standard folder,
//! shared with Android Studio, and stays. iOS's runtime comes from `xcodebuild -downloadPlatform`.

use super::{android, fetch, helper, lock, records, simctl, verbs};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use std::{fs, thread};

/// What an Install shows while it runs: bytes or tenths of a percent, of `size`.
#[derive(Clone)]
enum Job {
    Going(u64, u64),
    Failed(String),
}

static JOBS: Mutex<Option<HashMap<&'static str, Job>>> = Mutex::new(None);

fn set(which: &'static str, job: Option<Job>) {
    let mut jobs = lock(&JOBS);
    let jobs = jobs.get_or_insert_default();
    match job {
        Some(j) => jobs.insert(which, j),
        None => jobs.remove(which),
    };
}

fn job(which: &str) -> Option<Job> {
    lock(&JOBS).as_ref()?.get(which).cloned()
}

fn going(which: &str) -> bool {
    matches!(job(which), Some(Job::Going(..)))
}

pub fn run(data: &Path, args: &[String]) -> io::Result<Value> {
    let arg = |i: usize| args.get(i).map_or("", String::as_str);
    let fail = |e: String| Ok(json!({"ok": false, "error": e}));
    match (arg(1), arg(2)) {
        ("status", _) => Ok(status(data)),
        ("download", _) => {
            fetch::start(data);
            Ok(json!({"ok": true}))
        }
        ("licence", _) => match licence() {
            Ok(text) => Ok(json!({"ok": true, "text": text, "url": TERMS})),
            Err(e) => fail(e),
        },
        // The page shows Google's licence first; this click is its acceptance.
        ("install", "android") if arg(3) == "--accept-licence" => {
            start("android", data, install_android)
        }
        ("install", "android") => fail("Accept the Android SDK licence first.".into()),
        ("install", "ios") => start("ios", data, |_, p| install_ios(p)),
        ("remove", _) => match remove(data) {
            Ok(()) => Ok(json!({"ok": true})),
            Err(e) => fail(e),
        },
        _ => {
            fail("brigadier sim status | download | install android|ios | licence | remove".into())
        }
    }
}

type Work = fn(&Path, &dyn Fn(u64, u64)) -> Result<(), String>;

fn start(which: &'static str, data: &Path, work: Work) -> io::Result<Value> {
    if going(which) {
        return Ok(json!({"ok": true}));
    }
    set(which, Some(Job::Going(0, 0)));
    let data = data.to_path_buf();
    thread::spawn(move || {
        let done = work(&data, &|d, s| set(which, Some(Job::Going(d, s))));
        set(which, done.err().map(Job::Failed));
        *lock(&CACHE) = None;
    });
    Ok(json!({"ok": true}))
}

/// The platforms' rows, read at most every 10 s: they run simctl and xcodebuild.
static CACHE: Mutex<Option<(Instant, Value)>> = Mutex::new(None);

fn status(data: &Path) -> Value {
    let (helper, size) = fetch::state(data).unwrap_or((Value::Null, 0));
    let rows = {
        let mut c = lock(&CACHE);
        match &*c {
            Some((at, v)) if at.elapsed() < Duration::from_secs(10) => v.clone(),
            _ => {
                let v = rows(data);
                *c = Some((Instant::now(), v.clone()));
                v
            }
        }
    };
    let row = |which: &str, ready: &Value| match job(which) {
        Some(Job::Going(done, size)) => json!({"kind": "going", "done": done, "size": size}),
        Some(Job::Failed(why)) => json!({"kind": "failed", "reason": why}),
        None => ready.clone(),
    };
    let removable = ["simulator", "android"].iter().any(|d| data.join(d).exists());
    json!({
        "ok": true,
        "helper": helper,
        "size": size,
        "removable": removable,
        "xcode": rows["xcode"],
        "runtime": row("ios", &rows["runtime"]),
        "android": row("android", &rows["android"]),
        "kept": rows["kept"],
    })
}

fn ready(line: String) -> Value {
    json!({"kind": "ready", "line": line})
}

const ABSENT: fn() -> Value = || json!({"kind": "absent"});

fn rows(data: &Path) -> Value {
    let out = |c: &mut Command| {
        let o = brigadier_core::adapters::setup::run(c, 30).ok()?;
        o.status
            .success()
            .then(|| String::from_utf8_lossy(&o.stdout).trim().to_string())
    };
    let mac = cfg!(target_os = "macos");
    let xcode = (mac
        && out(Command::new("/usr/bin/xcode-select").arg("-p"))
            .is_some_and(|p| p.contains(".app/")))
    .then(|| out(Command::new("/usr/bin/xcrun").args(["xcodebuild", "-version"])))
    .flatten();
    let runtime = xcode
        .as_ref()
        .and_then(|_| simctl::run(&["list", "runtimes", "available", "-j"], 30).ok())
        .and_then(|j| serde_json::from_str::<Value>(&j).ok())
        .and_then(|j| {
            let all = j["runtimes"].as_array()?.clone();
            let ios = all.into_iter().rfind(|r| r["platform"] == "iOS")?;
            Some(format!("iOS {}", ios["version"].as_str()?))
        });
    let mut kept = vec![];
    let sdk = android::sdk();
    let avd = brigadier_avd(data);
    let android = match (&sdk, &avd) {
        (Some(s), Some((name, dir))) if s.join("emulator").is_dir() => {
            kept.push(json!({"what": "sdk", "path": tilde(s), "size": size_of(s)}));
            kept.push(
                json!({"what": "avd", "name": name, "path": tilde(dir), "size": size_of(dir)}),
            );
            ready(format!("{} · {name}", tilde(s)))
        }
        (Some(s), _) if s.join("emulator").is_dir() && !android::devices().is_empty() => {
            kept.push(json!({"what": "sdk", "path": tilde(s), "size": size_of(s)}));
            ready(tilde(s))
        }
        _ => ABSENT(),
    };
    json!({
        "xcode": xcode.map_or_else(ABSENT, |v| ready(v.lines().next().unwrap_or("Xcode").into())),
        "runtime": runtime.map_or_else(ABSENT, ready),
        "android": android,
        "kept": kept,
    })
}

fn tilde(p: &Path) -> String {
    let home = std::env::home_dir().unwrap_or_default();
    match p.strip_prefix(&home) {
        Ok(rest) if !home.as_os_str().is_empty() => format!("~/{}", rest.display()),
        _ => p.display().to_string(),
    }
}

/// Bytes under `p`, not following links.
fn size_of(p: &Path) -> u64 {
    let Ok(m) = fs::symlink_metadata(p) else {
        return 0;
    };
    if !m.is_dir() {
        return m.len();
    }
    (fs::read_dir(p).into_iter().flatten().flatten())
        .map(|e| size_of(&e.path()))
        .sum()
}

/// Brigadier's own AVD, made by Install: its name and folder.
fn brigadier_avd(data: &Path) -> Option<(String, PathBuf)> {
    let name = fs::read_to_string(data.join("sim-records/avd-name")).ok()?;
    let name = name.trim().to_string();
    let dir = android::avd_home()?.join(format!("{name}.avd"));
    dir.is_dir().then_some((name, dir))
}

/// Brigadier's `android` CLI, if Install has fetched it.
pub(super) fn cli(data: &Path) -> Option<PathBuf> {
    let p = data.join("android").join(if cfg!(windows) {
        "android.exe"
    } else {
        "android"
    });
    p.is_file().then_some(p)
}

/// `android --no-metrics …` with its unpacked self kept under `<data>/android/`, and the user's
/// AVDs where the emulator finds them.
pub(super) fn android_cli(data: &Path, sdk: &Path) -> Option<Command> {
    let mut c = Command::new(cli(data)?);
    c.env("ANDROID_USER_HOME", data.join("android/home"))
        .arg("--no-metrics")
        .arg(format!("--sdk={}", sdk.display()));
    if let Some(avd) = android::avd_home() {
        c.env("ANDROID_AVD_HOME", avd);
    }
    Some(c)
}

const TERMS: &str = "https://developer.android.com/studio/terms";
const REPO: &str = "https://dl.google.com/android/repository/repository2-3.xml";

fn curl(args: &[&str], secs: u64) -> Result<Vec<u8>, String> {
    let o =
        brigadier_core::adapters::setup::run(Command::new("curl").args(["-fsSL"]).args(args), secs)
            .map_err(|e| format!("Couldn't download: {e}"))?;
    match o.status.success() {
        true => Ok(o.stdout),
        false => Err(
            "Couldn't download from Google. Check that this computer is online, then try again."
                .into(),
        ),
    }
}

/// Google's Android SDK licence, as its own repository serves it to sdkmanager.
fn licence() -> Result<String, String> {
    let xml = String::from_utf8_lossy(&curl(&[REPO], 60)?).into_owned();
    let start = xml
        .find("<license id=\"android-sdk-license\"")
        .and_then(|i| Some(i + xml[i..].find('>')? + 1))
        .ok_or("Google's licence wasn't in its repository.")?;
    let end = xml[start..]
        .find("</license>")
        .ok_or("Google's licence didn't read.")?;
    Ok(xml[start..start + end]
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&")
        .trim()
        .to_string())
}

/// About what the SDK, the emulator and one image take, for the bar.
const ANDROID_SIZE: u64 = 6_000_000_000;

fn install_android(data: &Path, progress: &dyn Fn(u64, u64)) -> Result<(), String> {
    let os = match (std::env::consts::OS, std::env::consts::ARCH) {
        ("macos", "aarch64") => "darwin_arm64",
        ("macos", _) => "darwin_x86_64",
        ("linux", "aarch64") => "linux_arm64",
        ("linux", _) => "linux_x86_64",
        // shortcut: Google's Windows build of the CLI isn't checked yet; upgrade with the port.
        _ => return Err("Installing the Android SDK from Brigadier isn't on this system yet: install Android Studio.".into()),
    };
    let sdk = android::sdk()
        .or_else(android::standard)
        .ok_or("No home folder for the SDK.")?;
    let home = data.join("android");
    fs::create_dir_all(home.join("home")).map_err(|e| e.to_string())?;
    if cli(data).is_none() {
        let part = home.join(".android.part");
        let url = format!("https://dl.google.com/android/cli/latest/{os}/android");
        curl(&["-o", &part.to_string_lossy(), &url], 300)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&part, fs::Permissions::from_mode(0o755));
        }
        fs::rename(&part, home.join("android")).map_err(|e| e.to_string())?;
    }
    let base = size_of(&sdk);
    let grown = || {
        progress(
            size_of(&sdk).saturating_sub(base).min(ANDROID_SIZE - 1),
            ANDROID_SIZE,
        )
    };
    let list =
        String::from_utf8_lossy(&step(data, &sdk, &["sdk", "list", "--all"], &grown)?).into_owned();
    let abi = if std::env::consts::ARCH == "aarch64" {
        "arm64-v8a"
    } else {
        "x86_64"
    };
    let image =
        newest_image(&list, abi).ok_or("Google lists no Google APIs image for this computer.")?;
    step(
        data,
        &sdk,
        &["sdk", "install", "platform-tools", "emulator", &image],
        &grown,
    )?;
    let avd = android::avd_home().ok_or("No folder for emulators.")?;
    let had: Vec<_> = fs::read_dir(&avd)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .collect();
    step(data, &sdk, &["emulator", "create", "medium_phone"], &grown)?;
    let made = (fs::read_dir(&avd).into_iter().flatten().flatten())
        .map(|e| e.path())
        .find(|p| p.extension().is_some_and(|x| x == "avd") && !had.contains(p))
        .ok_or("The emulator was installed, but no device was made.")?;
    // Without it key events silently do nothing.
    let config = made.join("config.ini");
    let text = fs::read_to_string(&config).unwrap_or_default();
    let lines: Vec<&str> = (text.lines())
        .filter(|l| !l.starts_with("hw.keyboard"))
        .collect();
    fs::write(&config, format!("{}\nhw.keyboard=yes\n", lines.join("\n")))
        .map_err(|e| e.to_string())?;
    let name = made
        .file_stem()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned();
    fs::create_dir_all(data.join("sim-records")).map_err(|e| e.to_string())?;
    fs::write(data.join("sim-records/avd-name"), name).map_err(|e| e.to_string())?;
    Ok(())
}

/// The highest `system-images/android-<n>/google_apis/<abi>`, not an extension level's.
fn newest_image(list: &str, abi: &str) -> Option<String> {
    let tail = format!("/google_apis/{abi}");
    (list.split_whitespace())
        .filter(|w| w.starts_with("system-images/android-") && w.ends_with(&tail))
        .filter_map(|w| {
            let level = w
                .strip_prefix("system-images/android-")?
                .split('/')
                .next()?;
            let n: Vec<u32> = level
                .split('.')
                .map(|p| p.parse().ok())
                .collect::<Option<_>>()?;
            Some((n, w.to_string()))
        })
        .max()
        .map(|(_, w)| w)
}

/// One `android` CLI step to its end, `tick` every 2 s meanwhile; its output, or its words.
fn step(data: &Path, sdk: &Path, args: &[&str], tick: &dyn Fn()) -> Result<Vec<u8>, String> {
    let mut c = android_cli(data, sdk).ok_or("Google's android CLI isn't there.")?;
    let mut child = c
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Google's android CLI didn't start: {e}"))?;
    let mut out = child.stdout.take().ok_or("no output")?;
    let mut err = child.stderr.take().ok_or("no output")?;
    let reader = thread::spawn(move || {
        let mut b = vec![];
        let _ = out.read_to_end(&mut b);
        b
    });
    let errs = thread::spawn(move || {
        let mut b = String::new();
        let _ = err.read_to_string(&mut b);
        b
    });
    let status = loop {
        if let Ok(Some(s)) = child.try_wait() {
            break s;
        }
        tick();
        thread::sleep(Duration::from_secs(2));
    };
    let out = reader.join().unwrap_or_default();
    let errs = errs.join().unwrap_or_default();
    match status.success() {
        true => Ok(out),
        false => {
            let text = format!("{errs}\n{}", String::from_utf8_lossy(&out));
            let line = (text.lines().rev())
                .find(|l| !l.trim().is_empty())
                .unwrap_or("it failed");
            Err(format!("android {}: {}", args.join(" "), line.trim()))
        }
    }
}

/// `xcodebuild -downloadPlatform iOS`, its percent as the bar.
fn install_ios(progress: &dyn Fn(u64, u64)) -> Result<(), String> {
    let mut child = Command::new("/usr/bin/xcrun")
        .args(["xcodebuild", "-downloadPlatform", "iOS"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("xcodebuild didn't start: {e}"))?;
    let mut out = child.stdout.take().ok_or("no output")?;
    let mut err = child.stderr.take().ok_or("no output")?;
    let errs = thread::spawn(move || {
        let mut b = String::new();
        let _ = err.read_to_string(&mut b);
        b
    });
    let mut buf = [0u8; 4096];
    let mut last = String::new();
    while let Ok(n) = out.read(&mut buf) {
        if n == 0 {
            break;
        }
        last.push_str(&String::from_utf8_lossy(&buf[..n]));
        // "Downloading iOS 27.2 Simulator: 12.5% (1 GB of 8 GB)", redrawn with \r.
        let line = last
            .rsplit(['\r', '\n'])
            .find(|l| l.contains('%'))
            .unwrap_or("");
        let pct = line
            .split('%')
            .next()
            .and_then(|h| h.rsplit([' ', ':', '(']).next()?.parse::<f64>().ok());
        if let Some(p) = pct {
            progress((p * 10.0) as u64, 1000);
        }
        if last.len() > 8192 {
            last = last[last.len() - 1024..].to_string();
        }
    }
    let status = child.wait().map_err(|e| e.to_string())?;
    match status.success() {
        true => Ok(()),
        false => {
            let e = errs.join().unwrap_or_default();
            let line = (e.lines().rev())
                .find(|l| !l.trim().is_empty())
                .unwrap_or("it failed");
            Err(format!("xcodebuild: {}", line.trim()))
        }
    }
}

/// Every device the feature booted stops, then Brigadier's own files go: the helper's download and
/// the `android` CLI. The SDK, its images, the AVDs and Xcode's runtimes stay.
fn remove(data: &Path) -> Result<(), String> {
    if going("android") || going("ios") {
        return Err("An install is running: let it finish first.".into());
    }
    let all = verbs::devices().unwrap_or_default();
    let mut failed = None;
    for name in records::take_booted(data) {
        let stopped = match all.iter().find(|d| d.udid == name && d.booted) {
            Some(d) if d.android() => android::shutdown(d.serial.as_deref().unwrap_or("")),
            Some(d) => simctl::shutdown(&d.udid),
            None => Ok(()),
        };
        if let Err(e) = stopped {
            records::booted(data, &name);
            failed.get_or_insert(e);
        }
    }
    if let Some(e) = failed {
        return Err(format!("A device didn't stop, so nothing was deleted: {e}"));
    }
    helper::stop();
    for dir in ["simulator", "android"] {
        match fs::remove_dir_all(data.join(dir)) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => {
                return Err(format!("Couldn't delete {}: {e}", data.join(dir).display()));
            }
            _ => {}
        }
    }
    *lock(&CACHE) = None;
    Ok(())
}
