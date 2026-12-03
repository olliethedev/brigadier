//! Attach a CLI profile by reference, leaving its login and folder under the user's control.

use super::{STORE, agent, kept_apart, load, save};
use brigadier_core::{
    Spec,
    account::{PROFILE_UNAVAILABLE, account_slot, external_home},
    adapters,
};
use serde_json::{Value, json};
use std::{fs, io, path::Path};

pub(super) fn unavailable(data: &Path, id: &str) -> Option<Value> {
    external_home(data, id).filter(|home| !home.is_dir()).map(
        |_| json!({"installed": true, "profile_unavailable": true, "error": PROFILE_UNAVAILABLE}),
    )
}

pub(super) fn run(data: &Path, args: &[String]) -> io::Result<Value> {
    let [_, _, name, folder] = args else {
        return Err(io::Error::other(
            "usage: brigadier accounts link <agent> <folder>",
        ));
    };
    let a = agent(name)?;
    let accounts = a
        .accounts()
        .ok_or_else(|| io::Error::other("This agent keeps one login only"))?;
    let exe = a
        .exe()
        .ok_or_else(|| io::Error::other(format!("{} is not installed", a.label())))?;
    let home = fs::canonicalize(folder)?;
    fs::create_dir_all(data)?;
    let data_root = fs::canonicalize(data)?;
    let default = fs::canonicalize(adapters::home_path(accounts.home)).ok();
    if !home.is_dir()
        || home.starts_with(&data_root)
        || data_root.starts_with(&home)
        || default.as_ref() == Some(&home)
    {
        return Err(io::Error::other(
            "Choose a separate existing CLI profile folder.",
        ));
    }
    let path = home
        .to_str()
        .ok_or_else(|| io::Error::other("The profile folder must be a UTF-8 path."))?;
    let cwd = adapters::home_path("");
    let spec = Spec {
        account: Some((accounts.var.into(), home.clone())),
        ..Default::default()
    };
    let checked = a.check(&spec, &exe, &cwd).map_err(io::Error::other)?;
    if checked.signed_in != Some(true) || !kept_apart(a, "external", &checked.how) {
        return Err(io::Error::other(format!(
            "Sign in to {} in this folder from your terminal first.",
            a.label()
        )));
    }

    let _one = STORE.lock().unwrap();
    let mut v = load(data);
    let entries = v["accounts"].as_array_mut().unwrap();
    if entries
        .iter()
        .filter_map(|entry| entry["id"].as_str())
        .any(|id| external_home(data, id).as_ref() == Some(&home))
    {
        return Err(io::Error::other("This profile folder is already linked."));
    }
    let id = format!("a{}", &adapters::uuid()[..8]);
    let slot = account_slot(data, &id);
    fs::create_dir_all(slot.parent().unwrap())?;
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut fs::DirBuilder::new(), 0o700).create(&slot)?;
    #[cfg(not(unix))]
    fs::create_dir(&slot)?;
    let name: String = home
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("")
        .chars()
        .take(60)
        .collect();
    entries.push(json!({"id": id, "agent": a.name(), "name": name}));
    if let Err(error) =
        fs::write(slot.join("brigadier-external-home"), path).and_then(|()| save(data, &v))
    {
        let _ = fs::remove_dir_all(&slot);
        return Err(error);
    }
    Ok(json!({"ok": true, "account": id}))
}
