//! A sender's wait for its answer: the turn that took its message [D333]. A worker's message to its
//! own lead waits for nothing: it's a note into the lead's turn, and questions go by its question
//! tool [N1, D65 Q2].

use super::{In, Out, note, path, refuse, settle_out};
use crate::{queue, workers};
use brigadier_core::{self as core};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

/// The states an older Brigadier left a worker's question to its lead in: done with.
pub(super) const ASKS: [&str; 3] = ["asking", "asked", "answered"];

/// What a worker hears when its note to its lead is sent.
const NOTED: &str =
    "Sent. To ask your lead something, use your question tool: it waits for the answer.";

/// A worker's message to its own lead: written for the lead as its asks are, so it reaches the
/// lead's turn on the results' channel [D48, D131], then settled. It waits for no answer.
pub(super) fn to_lead(data: &Path, me: &str, out: &mut Out) -> Value {
    if let Err(e) = workers::tell_lead(data, me, &out.mid, &out.text) {
        return refuse(&format!("Couldn't send it: {e}"));
    }
    settle_out(data, me, out, "delivered", None);
    json!({"ok": true, "mid": out.mid, "text": NOTED})
}

/// A send cut short, tried again. A worker's note to its lead goes as a note still, never as a
/// message in its lead's thread.
pub(super) fn again(data: &Path, from: &str, out: &mut Out, fresh: bool) -> std::io::Result<()> {
    if fresh && workers::link(data, from).is_some_and(|l| l.parent == out.to) {
        to_lead(data, from, out);
        return Ok(());
    }
    super::held::hand(data, from, out).map(|_| ())
}

/// Waits running now, by their message's id: who waits, on whom, and the answer sent to it once
/// it came [D333]. Only a live wait takes one, so they live in this daemon alone.
type Waits = BTreeMap<String, (String, String, Option<String>)>;
static WAITING: Mutex<Waits> = Mutex::new(BTreeMap::new());

fn waiting() -> std::sync::MutexGuard<'static, Waits> {
    WAITING.lock().unwrap_or_else(|e| e.into_inner())
}

/// `from`'s message, taken as the answer its receiver's wait on `from` is waiting for: that wait
/// gets it, never also as a message. None when none waits, and it goes as a message [D333].
pub(super) fn answered(data: &Path, from: &str, out: &mut Out) -> Option<Value> {
    let mut waits = waiting();
    let open = (waits.values_mut())
        .find(|(who, on, got)| *who == out.to && on == from && got.is_none())?;
    open.2 = Some(out.text.clone());
    drop(waits);
    super::settle_out(data, from, out, "delivered", None);
    let text = format!(
        "Sent to {}, which was waiting for your answer: it has it now.",
        out.to
    );
    Some(json!({"ok": true, "mid": out.mid, "how": "answered", "text": text}))
}

/// `--wait`: until the receiver sends its answer, or the turn that took the message ends, then its
/// last message, or for one's own worker that turn's result, taken so it isn't sent again
/// [D3006, D3034, D333]. Always times out [D2034].
pub(super) fn waited(
    data: &Path,
    me: &str,
    out: &Out,
    secs: u64,
    here: &dyn Fn() -> bool,
) -> Value {
    let started = Instant::now();
    let to = out.to.as_str();
    let dir = core::session_dir(data, to);
    waiting().insert(out.mid.clone(), (me.into(), to.into(), None));
    // Ends the wait under its lock: an answer after this goes as a message.
    let end = || waiting().remove(&out.mid).and_then(|w| w.2);
    loop {
        let rec: Option<In> = workers::read_json(&path(data, to, "in", &out.mid));
        let Some(rec) = rec.filter(|_| dir.exists()) else {
            end();
            return refuse(&format!("{to} is gone."));
        };
        if rec.state == "dropped" {
            end();
            return refuse(&format!("{to}'s user took your message out of its queue."));
        }
        let turn = rec.turn.clone().unwrap_or_else(|| out.mid.clone());
        let answered = waiting().get(&out.mid).is_some_and(|w| w.2.is_some());
        let ended = answered
            || core::fold(&dir, true).is_ok_and(|f| {
                f.fold.cids.contains_key(&out.mid) && !f.fold.turns().any(|t| t.id == turn)
            });
        let late = started.elapsed() >= Duration::from_secs(secs) || !here();
        let sent = if ended || late { end() } else { None };
        if ended || sent.is_some() {
            let mine = || workers::take(data, me, to, Some(&turn), false);
            let reply = sent.or_else(mine);
            let reply = reply.or_else(|| workers::last_of_turn(data, to, &turn));
            // A worker's result taken here isn't sent again: Overnight's line comes with it.
            let reply = crate::agent::wait::led(data, me, &reply.unwrap_or_default());
            note(data, me, json!({"phase": "replied", "mid": out.mid}));
            let text = format!("{to} answered:\n{}", reply.trim_end());
            return json!({"ok": true, "mid": out.mid, "done": true, "reply": reply, "text": text});
        }
        if late {
            note(data, me, json!({"phase": "waited", "mid": out.mid}));
            // One's own worker's reply comes by itself, and a wait on it looks only once [D599].
            let then = match workers::record(data, me, to).is_some() {
                true => "Its reply comes to you by itself, so end your turn.".to_string(),
                false => format!("`brigadier wait {to}` to wait more, or end your turn."),
            };
            let said = match rec.state.as_str() {
                "uncertain" => queue::UNSURE.into(),
                _ if core::fold(&dir, true).is_ok_and(|f| f.fold.cids.contains_key(&out.mid)) => {
                    "Your message is with it.".into()
                }
                state => queue::waits_for(data, me, to, &out.mid, state == "held"),
            };
            let text = format!("No reply from {to} after {secs}s. {said} {then}");
            return json!({"ok": true, "mid": out.mid, "done": false, "text": text});
        }
        thread::sleep(Duration::from_millis(500));
    }
}
