//! A device's lifecycle and everything else Apple's `simctl` does, each call with its own timeout.
//! Measured on Xcode 27.2: a boot takes about 18 s to finish, and for about a minute after it some
//! calls apply their change but don't return for 20 s, so a device is settled before it's used.

use super::lock;
use brigadier_core::adapters::setup;
use serde_json::Value;
use std::collections::HashSet;
use std::process::Command;
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

#[derive(Clone)]
pub(super) struct Device {
    pub udid: String,
    pub name: String,
    /// "iOS 27.2", "Android 36".
    pub os: String,
    pub booted: bool,
    /// An Android emulator's adb serial while it runs; iOS has none.
    pub serial: Option<String>,
}

impl Device {
    pub fn android(&self) -> bool {
        self.os.starts_with("Android")
    }
}

/// `simctl <args>`'s output, or its words on a failure.
pub(super) fn run(args: &[&str], secs: u64) -> Result<String, String> {
    let mut c = Command::new("/usr/bin/xcrun");
    c.arg("simctl").args(args);
    let o = setup::run(&mut c, secs).map_err(|e| match e.as_str() {
        e if e.starts_with("timed out") => format!("`simctl {}` {e}.", args[0]),
        e => format!("Couldn't run simctl ({e}): is Xcode installed and chosen in `xcode-select`?"),
    })?;
    match o.status.success() {
        true => Ok(String::from_utf8_lossy(&o.stdout).into_owned()),
        false => {
            let err = String::from_utf8_lossy(&o.stderr);
            let line = (err.lines())
                .find(|l| !l.trim().is_empty())
                .unwrap_or("it failed");
            Err(format!("simctl {}: {}", args[0], line.trim()))
        }
    }
}

/// The available iOS devices, newest OS first.
pub(super) fn devices() -> Result<Vec<Device>, String> {
    let list: Value = serde_json::from_str(&run(&["list", "devices", "available", "--json"], 30)?)
        .map_err(|e| format!("simctl's device list didn't read: {e}"))?;
    let mut all = vec![];
    for (runtime, devices) in list["devices"].as_object().into_iter().flatten() {
        let Some(os) = os_of(runtime) else { continue };
        for d in devices.as_array().into_iter().flatten() {
            all.push(Device {
                udid: d["udid"].as_str().unwrap_or("").into(),
                name: d["name"].as_str().unwrap_or("").into(),
                os: os.clone(),
                booted: d["state"] == "Booted",
                serial: None,
            });
        }
    }
    let version = |d: &Device| -> Vec<u32> {
        (d.os.split([' ', '.']))
            .filter_map(|p| p.parse().ok())
            .collect()
    };
    all.sort_by_key(|d| std::cmp::Reverse(version(d)));
    Ok(all)
}

/// `com.apple.CoreSimulator.SimRuntime.iOS-27-2` is "iOS 27.2"; any other platform is none.
fn os_of(runtime: &str) -> Option<String> {
    let rest = runtime.strip_prefix("com.apple.CoreSimulator.SimRuntime.iOS-")?;
    let version: Vec<&str> = (rest.split('-'))
        .take_while(|p| p.chars().all(|c| c.is_ascii_digit()))
        .collect();
    Some(format!("iOS {}", version.join(".")))
}

/// The devices settled since this daemon started.
static SETTLED: Mutex<Option<HashSet<String>>> = Mutex::new(None);

/// Boots `udid` and waits until it has finished booting; then `settle`.
pub(super) fn boot(udid: &str) -> Result<(), String> {
    // Booted already says so, and isn't a failure.
    if let Err(e) = run(&["boot", udid], 60)
        && !e.contains("current state: Booted")
    {
        return Err(e);
    }
    run(&["bootstatus", udid, "-b"], 240)?;
    settle(udid)
}

/// Waits until `udid` answers promptly: right after a boot its calls hang for about a minute.
pub(super) fn settle(udid: &str) -> Result<(), String> {
    if lock(&SETTLED).get_or_insert_default().contains(udid) {
        return Ok(());
    }
    let until = Instant::now() + Duration::from_secs(90);
    loop {
        let at = Instant::now();
        let answered = run(&["ui", udid, "appearance"], 30).is_ok();
        if answered && at.elapsed() < Duration::from_secs(1) {
            lock(&SETTLED).get_or_insert_default().insert(udid.into());
            return Ok(());
        }
        if Instant::now() > until {
            return Err(
                "The simulator booted but still doesn't answer promptly; try again in a minute."
                    .into(),
            );
        }
        thread::sleep(Duration::from_millis(500));
    }
}

pub(super) fn shutdown(udid: &str) -> Result<(), String> {
    lock(&SETTLED).get_or_insert_default().remove(udid);
    match run(&["shutdown", udid], 60) {
        Err(e) if !e.contains("current state: Shutdown") => Err(e),
        _ => Ok(()),
    }
}

/// Launches `bundle` with `args`, once more if the first fails, as one does right after a boot;
/// its pid.
pub(super) fn launch(udid: &str, bundle: &str, args: &[String]) -> Result<String, String> {
    let mut a = vec!["launch", "--terminate-running-process", udid, bundle];
    a.extend(args.iter().map(String::as_str));
    let out = run(&a, 60).or_else(|_| {
        thread::sleep(Duration::from_secs(2));
        run(&a, 60)
    })?;
    // "com.example.app: 4242"
    Ok(out.rsplit(':').next().unwrap_or("").trim().into())
}

/// The bundle id an installed app's folder names.
pub(super) fn bundle_of(app: &std::path::Path) -> Option<String> {
    let o = Command::new("/usr/bin/plutil")
        .args(["-extract", "CFBundleIdentifier", "raw", "-o", "-"])
        .arg(app.join("Info.plist"))
        .output()
        .ok()?;
    let id = String::from_utf8_lossy(&o.stdout).trim().to_string();
    (o.status.success() && !id.is_empty()).then_some(id)
}

/// An installed app's Info.plist `key`: CFBundleExecutable names its process, for its logs;
/// CFBundleDisplayName or CFBundleName its screen.
pub(super) fn app_key(udid: &str, bundle: &str, key: &str) -> Option<String> {
    app_value(udid, bundle, key, "raw")
}

fn app_value(udid: &str, bundle: &str, key: &str, format: &str) -> Option<String> {
    let dir = run(&["get_app_container", udid, bundle, "app"], 30).ok()?;
    let o = Command::new("/usr/bin/plutil")
        .args(["-extract", key, format, "-o", "-"])
        .arg(std::path::Path::new(dir.trim()).join("Info.plist"))
        .output()
        .ok()?;
    let v = String::from_utf8_lossy(&o.stdout).trim().to_string();
    (o.status.success() && !v.is_empty()).then_some(v)
}

/// Text that goes inside a double-quoted predicate string as itself.
pub(super) fn quoted(text: &str) -> String {
    text.replace('\\', "\\\\").replace('"', "\\\"")
}

/// Only the guest's LaunchServices preferences change, as Expo's serve-sim preapproves openurl.
pub(super) fn approve_url(udid: &str, url: &str, app: Option<&str>) -> Result<(), String> {
    let scheme = scheme(url)?;
    if matches!(scheme.as_str(), "http" | "https") {
        return Ok(());
    }
    let apps = run(&["listapps", udid], 30)?;
    let mut command = Command::new("/usr/bin/plutil");
    command.args(["-convert", "json", "-o", "-", "-"]);
    let out = setup::run_fed(
        &mut command,
        15,
        &std::sync::atomic::AtomicBool::new(false),
        Some(&apps),
    )?;
    let apps: Value = serde_json::from_slice(&out.stdout)
        .map_err(|_| "Not sent: the simulator's app list couldn't be read for URL approval.")?;
    let mut handlers = vec![];
    for bundle in apps
        .as_object()
        .ok_or("Not sent: the simulator's app list wasn't a dictionary.")?
        .keys()
    {
        if app.is_some_and(|wanted| wanted != bundle) {
            continue;
        }
        let types = app_value(udid, bundle, "CFBundleURLTypes", "json")
            .and_then(|s| serde_json::from_str::<Value>(&s).ok())
            .unwrap_or(Value::Null);
        if declares(&types, &scheme) {
            handlers.push(bundle.as_str());
        }
    }
    let Some(bundle) = handler(&handlers, app)? else {
        return Ok(());
    };
    let domain = "com.apple.launchservices.schemeapproval";
    let key = format!("com.apple.CoreSimulator.CoreSimulatorBridge-->{scheme}");
    run(
        &[
            "spawn", udid, "defaults", "write", domain, &key, "-string", bundle,
        ],
        15,
    )?;
    if run(&["spawn", udid, "defaults", "read", domain, &key], 15)?.trim() != bundle {
        return Err("Not sent: the simulator's URL scheme approval didn't read back.".into());
    }
    Ok(())
}

fn scheme(url: &str) -> Result<String, String> {
    let scheme = url.split_once(':').map(|(s, _)| s).unwrap_or("");
    if !scheme
        .as_bytes()
        .first()
        .is_some_and(u8::is_ascii_alphabetic)
        || !scheme
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"+.-".contains(&c))
    {
        return Err("Not sent: give an absolute URL with a scheme, such as myapp://path.".into());
    }
    Ok(scheme.to_ascii_lowercase())
}

fn declares(types: &Value, scheme: &str) -> bool {
    types.as_array().into_iter().flatten().any(|kind| {
        kind["CFBundleURLSchemes"]
            .as_array()
            .into_iter()
            .flatten()
            .any(|s| s.as_str().is_some_and(|s| s.eq_ignore_ascii_case(scheme)))
    })
}

fn handler<'a>(handlers: &[&'a str], app: Option<&str>) -> Result<Option<&'a str>, String> {
    match handlers {
        [bundle] => Ok(Some(bundle)),
        [] if app.is_some() => Err("Not sent: --app doesn't declare this URL scheme on the simulator.".into()),
        // Built-in schemes without a declared app keep CoreSimulator's normal handling.
        [] => Ok(None),
        _ => Err("Not sent: more than one app declares this URL scheme; name one with --app <bundle id>.".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn url_scheme_validation_and_declared_handlers() {
        assert_eq!(scheme("MyApp+test://hello").unwrap(), "myapp+test");
        for url in [
            "relative",
            "1app://x",
            "://x",
            "bad scheme://x",
            "app\n://x",
        ] {
            assert!(scheme(url).is_err());
        }
        let types = json!([{"CFBundleURLSchemes": ["MyApp", "other"]}]);
        assert!(declares(&types, "myapp"));
        assert!(!declares(&types, "missing"));
        assert!(!declares(&Value::Null, "missing"));
        assert_eq!(handler(&["one"], None).unwrap(), Some("one"));
        assert!(handler(&["one", "two"], None).is_err());
        assert_eq!(handler(&[], None).unwrap(), None);
        assert!(handler(&[], Some("missing")).is_err());
    }
}
