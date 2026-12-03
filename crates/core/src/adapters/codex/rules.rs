//! The one owner-approved file in Codex's home [native-harness D29, D72].

use serde_json::Value;
use std::path::{Path, PathBuf};
use std::{fs, io};

/// Before thread/start loads rules, using the server's own home, including a wrapper's override.
pub fn install(config: &Value) -> io::Result<()> {
    let home = config["layers"]
        .as_array()
        .into_iter()
        .flatten()
        .find(|l| l["name"]["type"] == "user")
        .and_then(|l| l["name"]["file"].as_str())
        .map(Path::new)
        .and_then(Path::parent)
        .ok_or_else(|| io::Error::other("Codex didn't name its user config folder."))?;
    let exe = brigadier_frames::canonical(brigadier_frames::beside("brigadier"))?;
    let rule = format!(
        "prefix_rule(pattern = [{}], decision = \"allow\")\n",
        serde_json::json!(exe)
    );
    let dir = home.join("rules");
    fs::create_dir_all(&dir)?;
    let path = dir.join("brigadier.rules");
    // Record the exact external path before writing, so uninstall also finds custom homes.
    let paths = crate::data_dir().join("codex-rules");
    fs::create_dir_all(&paths)?;
    let bytes = serde_json::to_vec(&path)?;
    fs::write(paths.join(crate::adapters::sha1(&bytes)), bytes)?;
    match fs::read_to_string(&path) {
        Ok(old) if old == rule => return Ok(()),
        Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e),
        _ => {}
    }
    // Each launch has its own temporary file; Codex only loads the .rules extension.
    let tmp = path.with_extension(format!("{}-tmp", crate::adapters::uuid()));
    let done = fs::write(&tmp, rule).and_then(|_| fs::rename(&tmp, &path));
    let _ = fs::remove_file(tmp);
    done
}

/// Uninstall leaves Codex's other rules and logins alone; account removal takes its own home.
pub fn uninstall(data: &Path) -> io::Result<()> {
    let paths = match fs::read_dir(data.join("codex-rules")) {
        Ok(paths) => paths,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(e),
    };
    for entry in paths {
        let entry = entry?;
        let path: PathBuf = serde_json::from_slice(&fs::read(entry.path())?)?;
        if !path.is_absolute() || !path.ends_with("rules/brigadier.rules") {
            return Err(io::Error::other("Invalid Brigadier rule path."));
        }
        match fs::remove_file(path) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e),
            _ => {}
        }
        fs::remove_file(entry.path())?;
    }
    Ok(())
}
