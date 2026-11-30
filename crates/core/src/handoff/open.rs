//! What a hand-off lists as open: workers not yet reported back, the user's `!` commands still running.

use super::{OPEN, fill, head};
use crate::Spec;
use crate::archive::Entry;
use serde_json::Value;
use std::path::Path;

/// Where one of the session's own workers stands, by its record and results.
pub enum Standing {
    /// Its result comes to the session by itself.
    Working,
    /// A review under the routing switch: its findings go to that worker, not to the session.
    Reviewing(String),
    /// Finished; its result waits on its review by that worker and any fix.
    Reviewed(String),
    /// Its result is in.
    Back,
}

/// The session's own workers (`dir` its folder), each with its title and where it stands; a
/// worker with no result record is back when `entries` hold its result.
pub fn workers(dir: &Path, entries: &[Entry]) -> Vec<(String, String, Standing)> {
    let records: Vec<Value> = (std::fs::read_dir(dir.join("workers")).into_iter())
        .flatten()
        .flatten()
        .filter_map(|w| serde_json::from_slice(&std::fs::read(w.path()).ok()?).ok())
        .collect();
    let results: Vec<(String, Value)> = (std::fs::read_dir(dir.join("results")).into_iter())
        .flatten()
        .flatten()
        .filter_map(|f| {
            let r = serde_json::from_slice(&std::fs::read(f.path()).ok()?).ok()?;
            Some((f.file_name().to_string_lossy().into_owned(), r))
        })
        .collect();
    let switch = |r: &Value| r["review"]["switch"] == true;
    (records.iter())
        .filter_map(|r| {
            let wid = r["wid"].as_str()?;
            // Its newest record, written before its delivery, says it ended, unless it's a question
            // it asked and waits on (O50). Words to or from it while it runs (told, notice) aren't one.
            // shortcut: a worker told again after a result reads as done.
            let newest = (results.iter())
                .filter(|(name, _)| name.starts_with(&format!("{wid}.")))
                .filter_map(|(_, r)| {
                    let how = r["how"].as_str()?.to_string();
                    // Its own time: delivery rewrites a record, so its file's is no order (O50).
                    let when = (
                        r["at"].as_u64().unwrap_or(0),
                        r["end"].as_u64().unwrap_or(0),
                    );
                    (!["told", "notice", "shell"].contains(&how.as_str())).then_some((when, how))
                })
                .max();
            let back = match newest {
                Some((_, how)) => how != "asks",
                None => entries.iter().any(|e| e.from == "worker" && e.who == wid),
            };
            // The newest: one that failed or met its limit is followed by the next one tried.
            let by = (records.iter())
                .filter(|x| switch(x) && x["review"]["of"] == wid)
                .max_by_key(|x| x["at"].as_u64().unwrap_or(0));
            let standing = match (r["state"] == "started" && !back, r["review"]["of"].as_str()) {
                (false, _) => Standing::Back,
                (true, Some(of)) if switch(r) => Standing::Reviewing(of.into()),
                _ => match by.and_then(|b| b["wid"].as_str()) {
                    Some(by) => Standing::Reviewed(by.into()),
                    None => Standing::Working,
                },
            };
            Some((
                wid.into(),
                r["title"].as_str().unwrap_or("").into(),
                standing,
            ))
        })
        .collect()
}

pub(super) fn items(spec: &Spec, entries: &[Entry]) -> String {
    // Open items: workers started and not yet reported back.
    let open = workers(&spec.dir, entries).into_iter().filter_map(|(wid, title, s)| match s {
        Standing::Working => Some(format!(
            "- worker {wid} ({title}) is still working; its result comes to you by itself\n"
        )),
        Standing::Reviewing(of) => Some(format!("- worker {wid} ({title}) is reviewing worker {of} for it; its findings go to {of}, not to you, and {of}'s result carries them\n")),
        Standing::Reviewed(by) => Some(format!("- worker {wid} ({title}) finished; its review (worker {by}) and any fix come first, then its result comes to you by itself\n")),
        Standing::Back => None,
    });
    // And the user's `!` commands still running, by their marks.
    let commands = std::fs::read_dir(spec.dir.join("commands"))
        .into_iter()
        .flatten()
        .flatten();
    let commands = commands.filter_map(|c| {
        let mark = std::fs::read_to_string(c.path()).ok()?;
        let (line, cmd) = (head(mark.strip_prefix('!')?, 300), c.file_name());
        Some(format!("- `{line}`, which the user ran with `!`, is still running; you'll hear when it ends (`brigadier terminal read {}`)\n", cmd.to_string_lossy()))
    });
    let open = open.chain(commands);
    fill(open, OPEN, "`brigadier sessions` lists them")
}
