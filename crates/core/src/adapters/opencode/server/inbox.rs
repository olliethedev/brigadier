//! Steers in OpenCode's inbox: each confirmed when OpenCode says it took it in
//! (`session.inbox.delivered`), never when it was only accepted [D6].

use super::super::http::Server;
use super::{Shared, State, say};
use serde_json::{Value, json};
use std::collections::HashSet;

/// An inbox item's delivery or cancel seen before its POST's answer named it.
const TOOK: &str = "\0took";
const TOOK_BACK: &str = "\0took-back";
const CANCELLED: &str = "Cancelled before the agent read it.";

/// A steer's POST answered with its inbox id: its receipt can beat this answer, then it was taken
/// in already, or cancelled; else it waits for one.
pub(super) fn answered(state: &Shared, id: &str, inbox: String) {
    let mut st = state.lock().unwrap();
    match st.steering.remove(&inbox) {
        Some(how) => {
            drop(st);
            let error = how.starts_with(TOOK_BACK).then_some(CANCELLED);
            say(json!({"type": "brigadier.reply", "data": {"id": id, "error": error}}));
        }
        None => drop(st.steering.insert(inbox, id.into())),
    }
}

/// OpenCode took an inbox item in, or withdrew it.
pub(super) fn receipt(st: &mut State, inbox: &str, took_back: bool) {
    match st.steering.remove(inbox) {
        Some(cid) if !cid.starts_with('\0') => {
            let error = took_back.then_some(CANCELLED);
            say(json!({"type": "brigadier.reply", "data": {"id": cid, "error": error}}));
        }
        // Before its POST's answer named it: kept for that answer to settle, a minute at most, as
        // most are inputs no steer's answer will name.
        _ => {
            let now = brigadier_frames::log::now_ms();
            let fresh = |v: &String| {
                let at = v.rsplit(':').next()?.parse::<u64>().ok()?;
                (now.saturating_sub(at) < 60_000).then_some(())
            };
            st.steering
                .retain(|_, v| !v.starts_with('\0') || fresh(v).is_some());
            let how = if took_back { TOOK_BACK } else { TOOK };
            st.steering.insert(inbox.into(), format!("{how}:{now}"));
        }
    }
}

/// Steers it took in while the stream was down: no longer in the inbox of its session or a
/// subagent's, so delivered, as OpenCode keeps an item there till then [D6]. An inbox it can't
/// read settles nothing.
pub(super) fn took_while_away(server: &Server, state: &Shared) {
    let sessions: Vec<String> = {
        let st = state.lock().unwrap();
        if !st.steering.values().any(|c| !c.starts_with('\0')) {
            return;
        }
        std::iter::once(st.session.clone())
            .chain(st.children.keys().cloned())
            .collect()
    };
    let mut pending = HashSet::new();
    for s in sessions {
        let Some((_, body)) = server
            .request("GET", &format!("/api/session/{s}/inbox"), &Value::Null)
            .ok()
        else {
            return;
        };
        let Some(items) = serde_json::from_str::<Value>(&body)
            .ok()
            .and_then(|v| v["data"].as_array().cloned())
        else {
            return;
        };
        pending.extend(
            items
                .iter()
                .filter_map(|i| i["id"].as_str().map(String::from)),
        );
    }
    let taken: Vec<String> = {
        let mut st = state.lock().unwrap();
        let gone: Vec<String> = (st.steering.iter())
            .filter(|(inbox, cid)| !cid.starts_with('\0') && !pending.contains(*inbox))
            .map(|(inbox, _)| inbox.clone())
            .collect();
        gone.iter().filter_map(|i| st.steering.remove(i)).collect()
    };
    for cid in taken {
        say(json!({"type": "brigadier.reply", "data": {"id": cid, "error": null}}));
    }
}
