//! A summary turn's veto in the helper [D92]: every tool denied from its prompt until the next
//! message, which runs on the level's rules again.

use super::{Server, Shared, State, command};
use serde_json::{Value, json};

/// Before a line: the next turn's message after a summary turn puts the level's rules back
/// first, never a steer into a running one (a job's stop notice); a level picked while one runs
/// is kept for then, the veto staying on top of it, and answered. Whether that took the line.
pub(super) fn before(server: &Server, state: &Shared, c: &Value) -> Result<bool, String> {
    let message = (c["prompt"].is_object() || c["command"].is_object()) && c["summary"].is_null();
    let message =
        message && c["prompt"]["delivery"].is_null() && c["command"]["delivery"].is_null();
    let back = message
        .then(|| state.lock().unwrap().vetoed.take())
        .flatten();
    if let Some(rules) = back {
        command(server, state, &json!({"permissions": rules, "must": true}))?;
    }
    let level = c["permissions"].is_array() && c["veto"] != true;
    if !level || state.lock().unwrap().vetoed.is_none() {
        return Ok(false);
    }
    state.lock().unwrap().vetoed = Some(c["permissions"].clone());
    let rules = super::super::control::denied(&c["permissions"]);
    let line = json!({"permissions": rules, "veto": true, "must": c["must"], "id": c["id"]});
    command(server, state, &line)?;
    Ok(true)
}

/// The rules a veto took the place of, kept for after it; none once a level's own came back.
pub(super) fn took(st: &mut State, c: &Value) {
    st.vetoed = match c["veto"] == true {
        true => Some(st.vetoed.take().unwrap_or_else(|| st.rules.clone())),
        false => None,
    };
}
