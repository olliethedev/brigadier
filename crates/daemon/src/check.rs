//! The turn-end check for an agent whose CLI has no hook that runs it [D529]: a reply that asks
//! the user in prose goes back to its agent once, as Brigadier's own words, which the thread
//! folds into the same block with no bubble [D510, D521]. Every lead's turn end also gets the
//! record's checks [D20-D22], at most one send-back a turn.

use brigadier::queue;
use brigadier_core::{self as core, rules};
use brigadier_frames::log::now_ms;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::thread;

/// A session's turn just ended: judged off the daemon's loop.
pub fn turn_ended(data: &Path, id: &str) {
    let (data, id): (PathBuf, String) = (data.into(), id.into());
    thread::spawn(move || check(&data, &id));
}

fn check(data: &Path, id: &str) -> Option<()> {
    let dir = core::session_dir(data, id);
    let f = core::fold(&dir, true).ok()?.fold;
    let last = f.last.as_ref().filter(|_| f.turns.is_empty())?;
    // A summary turn's end, however it ended, frees the tools; it's never sent back [rev 3 §2.2].
    if last["origin"] == "summary" {
        let _ = std::fs::remove_file(core::summary::flag(&dir));
        return None;
    }
    let turn = last["id"].as_str()?;
    // Only a turn that ended well just now: the daemon's first pass sees every session's last.
    if last["outcome"] != "done" || now_ms().saturating_sub(last["ts"].as_u64()?) > 120_000 {
        return None;
    }
    let counts: Value =
        serde_json::from_slice(&std::fs::read(dir.join("rules.json")).unwrap_or_default())
            .unwrap_or_default();
    // The record's checks [D20-D22], every lead's turn, hook or not; one send-back a turn: its cid.
    let lead = core::load(data, id).ok().filter(|s| !s.naked);
    if let Some(spec) = lead.as_ref().filter(|_| counts["ended"] != turn) {
        let night = core::overnight::load(&dir).night();
        let fire = rules::turn_end(spec, &f, &rules::items(spec), night, &counts);
        let fire = fire.filter(|x| queue::send_back(data, id, turn, &x.text).unwrap_or(false));
        let path = dir.join("rules.json");
        let mut c: Value = serde_json::from_slice(&std::fs::read(&path).unwrap_or_default())
            .unwrap_or_else(|_| serde_json::json!({}));
        rules::judged(&mut c, turn, fire.as_ref());
        let _ = std::fs::write(&path, c.to_string());
    }
    // Judged already, here or inside the turn by its agent's own hook.
    if counts["judged"] == turn || counts["judged"]["hook"] == last["backend"] {
        return None;
    }
    let reply = last["reply"].as_str().unwrap_or("");
    let retry = last["origin"] == "system" && last["text"] == rules::SEND_BACK;
    let hit = rules::asks_in_prose(reply);
    // A worker's last words go to its lead as its result, a question included.
    let sent = hit
        && !core::overnight::load(&dir).night()
        && !retry
        && lead.is_some()
        && queue::send_back(data, id, turn, rules::SEND_BACK).unwrap_or(false);
    rules::count(&dir, reply, hit, sent, retry, turn.into());
    Some(())
}
