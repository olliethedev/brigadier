//! A steer is taken in when Codex's `userMessage` item comes back under its id, not when
//! `turn/steer` answers: an accepted steer waits in Codex's memory, and a Stop before it's read
//! drops it [D6; research/codex-side/delivery]. One its turn ended without goes again once, as the
//! next turn's first words: at once after an end of Codex's own, with the next start after a Stop,
//! so it's never lost and never sent twice [D75 T2].

use super::{Pending, State, ask, reply};
use serde_json::{Value, json};

/// Steers the thread's turn under command id `cid`; its reply waits for its `userMessage`.
pub(super) fn send(st: &mut State, cid: String, turn: &str, input: Value) {
    let params = json!({"threadId": st.thread, "expectedTurnId": turn, "input": input, "clientUserMessageId": cid});
    st.steers.push((cid.clone(), input));
    ask(st, "turn/steer", params, Pending::Steer(cid));
}

/// `turn/steer`'s answer. A refusal while its turn runs is the user's to see; one after the turn
/// ended was taken by that end (`ended`), and goes with the next turn.
pub(super) fn answered(st: &mut State, cid: &str, result: Result<Value, String>) {
    if let Err(e) = result
        && let Some(at) = st.steers.iter().position(|(c, _)| c == cid)
    {
        st.steers.remove(at);
        reply(cid, Some(e));
    }
}

/// A `userMessage` item of the thread: the steer it names is in the conversation now.
pub(super) fn took(st: &mut State, item: &Value) {
    let id = item["clientId"].as_str().unwrap_or("");
    if let Some(at) = st.steers.iter().position(|(c, _)| c == id) {
        st.steers.remove(at);
        reply(id, None);
    }
}

/// The turn's end is said: what it never took in waits for the next turn, which Brigadier starts
/// now unless the user (or Brigadier) stopped it.
pub(super) fn ended(st: &mut State) {
    let left = std::mem::take(&mut st.steers);
    st.missed.extend(left);
    if st.missed.is_empty() || st.stopped {
        return;
    }
    let first = st.missed[0].0.clone();
    let mut params = json!({"threadId": st.thread, "input": [], "clientUserMessageId": first});
    let then = carry(st, &mut params, String::new());
    ask(st, "turn/start", params, then);
}

/// A turn's start takes the steers that missed theirs, ahead of its own words, in order.
pub(super) fn carry(st: &mut State, params: &mut Value, cid: String) -> Pending {
    if st.missed.is_empty() {
        return Pending::Reply(cid);
    }
    let missed = std::mem::take(&mut st.missed);
    let own = params["input"].as_array().cloned().unwrap_or_default();
    let mut all: Vec<Value> = (missed.iter())
        .flat_map(|(_, i)| i.as_array().cloned().unwrap_or_default())
        .collect();
    all.extend(own);
    params["input"] = all.into();
    Pending::Start(cid, missed.into_iter().map(|(c, _)| c).collect())
}

/// The start's answer settles its own message and each steer it carried, once either way.
pub(super) fn started(cid: &str, carried: &[String], result: Result<Value, String>) {
    let error = result.err();
    for c in carried.iter().map(String::as_str).chain([cid]) {
        reply(c, error.clone());
    }
}
