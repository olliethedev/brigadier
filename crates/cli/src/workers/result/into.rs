//! A busy lead takes its workers' results into the turn it runs, at its CLI's next step: one turn,
//! not two [D48]. Claude's `priority:"next"`, Codex's `turn/steer`, OpenCode's `/synthetic`.

use super::take::said;
use super::{Res, all, fresh, told};
use crate::workers::{read_json, write_json};
use brigadier_core as core;
use serde_json::Value;
use std::io;
use std::path::Path;
use std::time::Duration;

/// Past this a result goes as its first lines and the command that reads the rest [D65 Q13].
const LONG: usize = 4_000;
const LINES: usize = 30;

/// Every result ready now, into the lead's open turn. Not while it waits on its workers (its own
/// `wait` takes them), nor while a question card is open: that answer comes first (proposed).
pub(super) fn give(data: &Path, pid: &str) -> io::Result<()> {
    let dir = core::session_dir(data, pid);
    let open = |f: &core::fold::Fold| {
        (f.turn.as_ref()).is_some_and(|t| t.question.is_none() && t.asks.is_empty())
            && !crate::workers::holding(data, pid)
    };
    let f = core::fold(&dir, true)?.fold;
    if !open(&f) {
        return Ok(());
    }
    // Codex: what lands within 150 ms goes at once [D48].
    // shortcut: each its own `turn/steer`, back to back; merge them if Codex ever takes them apart.
    if f.backend == "codex" {
        std::thread::sleep(Duration::from_millis(150));
    }
    let spec = core::load(data, pid)?;
    // Under the parent's queue lock, as its own `wait` and its next message take results.
    let _lock = crate::queue::hold(&dir)?;
    // A skill run's caller waiting on it takes it itself.
    let ready =
        |r: &Res| r.state == "written" && fresh(data, r) && !crate::workers::skill::waited(&r.wid);
    for (path, _) in all(data, pid).into_iter().filter(|(_, r)| ready(r)) {
        let f = core::fold(&dir, true)?.fold;
        let Some(mut r) = read_json::<Res>(&path).filter(|r| ready(r)) else {
            continue;
        };
        if !open(&f) {
            return Ok(());
        }
        if !f.cids.contains_key(&r.id) {
            let origin = format!("result:{}", said(data, pid, &r));
            let mut notes = String::new();
            told::with(data, pid, &r.id, &mut notes);
            let text = format!("{notes}{}", short(&r)).trim_start().to_string();
            let reply = crate::control::steer_turn(
                data,
                &spec,
                &text,
                &Value::Null,
                &r.id,
                &origin,
                "next",
            );
            // Its turn ended meanwhile: it goes between turns, as before.
            if !reply.is_ok_and(|v| v["ok"] == true) {
                return Ok(());
            }
        }
        r.state = "sent".into();
        write_json(&path, &r)?;
    }
    Ok(())
}

/// A long result as its first lines and how to read it all [D48, D65 Q13].
fn short(r: &Res) -> String {
    if r.text.len() <= LONG {
        return r.text.clone();
    }
    let head: Vec<&str> = r.text.lines().take(LINES).collect();
    format!(
        "{}\n\n[{} more characters: `brigadier read {}` reads the whole result.]",
        head.join("\n"),
        r.text.len()
            - head
                .iter()
                .map(|l| l.len() + 1)
                .sum::<usize>()
                .min(r.text.len()),
        r.wid
    )
}

/// One a Stop cancelled before its CLI read it waits again, under a new id: the host takes each id
/// once [D75 T2].
pub(super) fn unread(f: &core::fold::Fold, r: &mut Res) -> bool {
    let refused = f.replies.get(&r.id);
    if !refused.is_some_and(|x| x["error"].is_string() && x["how"].is_null()) {
        return false;
    }
    let base = r.id.split(".s").next().unwrap_or(&r.id).to_string();
    (r.id, r.state) = (
        format!("{base}.s{}", brigadier_frames::log::now_ms()),
        "written".into(),
    );
    true
}
