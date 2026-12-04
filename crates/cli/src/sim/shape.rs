//! A device's screen as its view draws the frame around it (D69, D70): its size, its corners, and its
//! cut-out, from data. iOS: the device type Xcode ships (capabilities.plist's display and home button,
//! profile.plist's family and framebuffer mask, the exact outline with any notch). Android: what the
//! running device reports (`dumpsys window`'s cut-out path and rounded corners), else its AVD's config.

use super::{android, lock, simctl, verbs};
use base64::Engine;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::process::Command;
use std::sync::Mutex;

/// Shapes found, by device; an Android one only while it runs, as its cut-out can change.
static SHAPES: Mutex<Option<HashMap<String, Value>>> = Mutex::new(None);

/// `{"op": "sim_shape", "device"}`: `{ok, shape: {kind, w, h, unit, radii, home, island, mask?, cutout?}}`.
/// `w`, `h` and `radii` (top left, top right, bottom right, bottom left) are in the screen's own
/// units: points on iOS, pixels on Android, `unit` of them to a point.
pub fn shape(data: &Path, device: &str) -> Value {
    if let Some(known) = lock(&SHAPES).get_or_insert_default().get(device) {
        return json!({"ok": true, "shape": known});
    }
    let found = verbs::devices().map(|all| all.into_iter().find(|d| d.udid == device));
    let d = match found {
        Ok(Some(d)) => d,
        Ok(None) => return json!({"ok": false, "error": format!("No device {device}.")}),
        Err(e) => return json!({"ok": false, "error": e}),
    };
    let made = match (d.android(), &d.serial) {
        (true, Some(serial)) => running_android(serial),
        (true, None) => avd(device),
        (false, _) => ios(data, device),
    };
    match made {
        Ok(shape) => {
            if !d.android() || d.serial.is_some() {
                lock(&SHAPES)
                    .get_or_insert_default()
                    .insert(device.into(), shape.clone());
            }
            json!({"ok": true, "shape": shape})
        }
        Err(e) => json!({"ok": false, "error": e}),
    }
}

/// A plist as JSON, through macOS's own plutil.
fn plist(path: &Path) -> Result<Value, String> {
    let o = Command::new("/usr/bin/plutil")
        .args(["-convert", "json", "-o", "-"])
        .arg(path)
        .output()
        .map_err(|e| format!("Couldn't run plutil: {e}"))?;
    serde_json::from_slice(&o.stdout).map_err(|_| format!("{} didn't read.", path.display()))
}

fn ios(data: &Path, udid: &str) -> Result<Value, String> {
    let list: Value = serde_json::from_str(&simctl::run(&["list", "devices", "--json"], 30)?)
        .map_err(|e| format!("simctl's device list didn't read: {e}"))?;
    let kind = (list["devices"].as_object().into_iter().flatten())
        .flat_map(|(_, all)| all.as_array().into_iter().flatten())
        .find(|d| d["udid"] == udid)
        .and_then(|d| d["deviceTypeIdentifier"].as_str().map(String::from))
        .ok_or(format!("No device type for {udid}."))?;
    let types: Value = serde_json::from_str(&simctl::run(&["list", "devicetypes", "--json"], 30)?)
        .map_err(|e| format!("simctl's device types didn't read: {e}"))?;
    let bundle = (types["devicetypes"].as_array().into_iter().flatten())
        .find(|t| t["identifier"] == kind.as_str())
        .and_then(|t| t["bundlePath"].as_str())
        .ok_or(format!("No bundle for {kind}."))?;
    let res = Path::new(bundle).join("Contents/Resources");
    let caps = plist(&res.join("capabilities.plist"))?;
    let profile = plist(&res.join("profile.plist"))?;
    let caps = &caps["capabilities"];
    let screen = &caps["displays"][0];
    let scale = screen["scale"].as_f64().unwrap_or(1.0).max(1.0);
    let radius = |k: &str| {
        screen[k]
            .as_f64()
            .or(caps["DeviceCornerRadius"].as_f64())
            .unwrap_or(0.0)
    };
    // iPad is family 2; HomeButtonType 2 is none (0 a pressed one, 1 a solid-state one).
    let tablet = profile["supportedProductFamilyIDs"][0] == 2;
    let radii = [
        "cornerRadiusUL",
        "cornerRadiusUR",
        "cornerRadiusLR",
        "cornerRadiusLL",
    ]
    .map(radius);
    let mut shape = json!({
        "kind": if tablet { "tablet" } else { "phone" },
        "w": screen["width"].as_f64().unwrap_or(1170.0) / scale,
        "h": screen["height"].as_f64().unwrap_or(2532.0) / scale,
        "unit": 1,
        "radii": radii,
        "home": caps["HomeButtonType"].as_i64().is_some_and(|t| t != 2),
        "island": caps["DeviceSupportsDynamicIsland"] == true,
    });
    if let Some(mask) = profile["framebufferMask"].as_str() {
        shape["mask"] = json!(mask_png(data, &res.join(format!("{mask}.pdf")), mask)?);
    }
    Ok(shape)
}

/// The framebuffer mask as a PNG data URL, drawn from its PDF once by sips and kept.
fn mask_png(data: &Path, pdf: &Path, name: &str) -> Result<String, String> {
    let png = data.join("sim-masks").join(format!("{name}.png"));
    if !png.exists() {
        fs::create_dir_all(png.parent().unwrap_or(data)).map_err(|e| e.to_string())?;
        let ok = Command::new("/usr/bin/sips")
            .args(["-s", "format", "png"])
            .arg(pdf)
            .arg("--out")
            .arg(&png)
            .output()
            .is_ok_and(|o| o.status.success());
        if !ok {
            return Err(format!("Couldn't draw {}.", pdf.display()));
        }
    }
    let bytes = fs::read(&png).map_err(|e| e.to_string())?;
    Ok(format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    ))
}

/// A running emulator: its size, density, rounded corners and cut-out path as it reports them.
fn running_android(serial: &str) -> Result<Value, String> {
    let size = android::shell(serial, &["wm", "size"], 15)?;
    let density = android::shell(serial, &["wm", "density"], 15)?;
    let windows = android::shell(serial, &["dumpsys", "window", "displays"], 15)?;
    // "Physical size: 1080x2400", an "Override size: …" after it wins.
    let (w, h) = (size
        .lines()
        .filter_map(|l| l.split(": ").nth(1)?.split_once('x'))
        .next_back())
    .and_then(|(w, h)| Some((w.trim().parse::<f64>().ok()?, h.trim().parse::<f64>().ok()?)))
    .ok_or("`wm size` didn't read.")?;
    let dpi = (density
        .lines()
        .filter_map(|l| l.split(": ").nth(1)?.trim().parse::<f64>().ok())
        .next_back())
    .unwrap_or(160.0);
    // RoundedCorner{position=TopLeft, radius=0, …}, in that order round the screen.
    let radii: Vec<f64> = ["TopLeft", "TopRight", "BottomRight", "BottomLeft"]
        .iter()
        .map(|p| {
            (windows.split(&format!("position={p}, radius=")).nth(1))
                .and_then(|r| r.split(',').next()?.parse().ok())
                .unwrap_or(0.0)
        })
        .collect();
    // cutoutSpec={M 128,83 A 44,44 0 0 1 84,127 … Z @left}: Android's own path language, empty for none.
    let cutout = (windows.split("cutoutSpec={").nth(1))
        .and_then(|s| s.split('}').next())
        .map(str::trim)
        .filter(|s| !s.is_empty());
    Ok(
        json!({"kind": "phone", "w": w, "h": h, "unit": dpi / 160.0, "radii": radii, "home": false, "island": false, "cutout": cutout}),
    )
}

/// An emulator that isn't running: its AVD's screen, square, with no cut-out known yet.
fn avd(name: &str) -> Result<Value, String> {
    let config = (android::avd_home().map(|h| h.join(format!("{name}.avd")).join("config.ini")))
        .and_then(|p| fs::read_to_string(p).ok())
        .ok_or(format!("No config for {name}."))?;
    let get = |k: &str, or: f64| {
        (config
            .lines()
            .find_map(|l| l.strip_prefix(k)?.trim_start().strip_prefix('=')))
        .and_then(|v| v.trim().parse().ok())
        .unwrap_or(or)
    };
    let (w, h, dpi) = (
        get("hw.lcd.width", 1080.0),
        get("hw.lcd.height", 2400.0),
        get("hw.lcd.density", 420.0),
    );
    Ok(
        json!({"kind": "phone", "w": w, "h": h, "unit": dpi / 160.0, "radii": [0, 0, 0, 0], "home": false, "island": false}),
    )
}
