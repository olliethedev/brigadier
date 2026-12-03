//! Serializes agent model checks and keeps them scoped to the selected accounts.

use super::{check, saved};
use brigadier_core::{
    self as core,
    adapters::{Adapter, setup},
};
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    fs::{self, File},
    io,
    path::Path,
    thread,
    time::{SystemTime, UNIX_EPOCH},
};

fn now_ns() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos() as u64
}

/// The lock covers daemon threads and CLI processes, and dies with its holder. A caller that
/// waited reuses checks completed since it arrived; an interrupted check is tried again.
pub(crate) fn agents(
    data: &Path,
    cwd: &Path,
    names: Vec<&'static dyn Adapter>,
    cached: bool,
) -> io::Result<Vec<Value>> {
    agents_for(data, cwd, names, cached, &BTreeMap::new())
}

pub(crate) fn agents_for(
    data: &Path,
    cwd: &Path,
    names: Vec<&'static dyn Adapter>,
    cached: bool,
    chosen: &BTreeMap<String, String>,
) -> io::Result<Vec<Value>> {
    let account = |a: &dyn Adapter| chosen.get(a.name()).map(String::as_str);
    let shown = |a: &'static dyn Adapter| saved(data, a, cwd, account(a));
    if cached {
        return Ok(names.into_iter().map(shown).collect());
    }
    fs::create_dir_all(data.join("agents"))?;
    // Its own file, not the lock's: Windows refuses a read of a locked file, even the holder's.
    let done = data.join("agents/check.done");
    let before = fs::read(&done).unwrap_or_default();
    let lock = File::options()
        .create(true)
        .truncate(false)
        .write(true)
        .open(data.join("agents/check.lock"))?;
    lock.lock()?;
    let completed = fs::read(&done).unwrap_or_default();
    let last: Value = serde_json::from_slice(&completed).unwrap_or_default();
    if completed != before
        && last["cwd"] == cwd.to_str().unwrap_or("")
        && last["accounts"] == json!(chosen)
        && names.iter().all(|a| {
            last["names"]
                .as_array()
                .is_some_and(|v| v.iter().any(|n| n == a.name()))
        })
    {
        return Ok(names.into_iter().map(shown).collect());
    }
    setup::refresh();
    let checks: Vec<Value> = thread::scope(|s| {
        let checks: Vec<_> = names
            .iter()
            .map(|a| s.spawn(move || check(data, *a, cwd, account(*a))))
            .collect();
        checks
            .into_iter()
            .map(|t| {
                t.join()
                    .unwrap_or_else(|_| Err(io::Error::other("agent check panicked")))
            })
            .collect::<io::Result<_>>()
    })?;
    // Publish completion only after every cache was saved. A crash leaves waiters free to retry.
    let completed = json!({"cwd": cwd, "accounts": chosen, "names": names.iter().map(|a| a.name()).collect::<Vec<_>>(), "at": now_ns()});
    core::write_atomic(&done, completed.to_string().as_bytes())?;
    Ok(checks)
}
