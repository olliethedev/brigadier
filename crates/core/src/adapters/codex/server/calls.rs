//! A mapped command's call in its turn's place [D54]: `review/start`, which runs a turn of
//! Codex's; `thread/goal/*`, where an active goal starts Codex's own turn and a paused or cleared
//! one starts none; `thread/name/set`, a control's, which opens no turn.

use super::{Pending, State, ask, reply, say};
use serde_json::{Value, json};

/// The line's call, if it names one; whether it did.
pub(super) fn send(st: &mut State, c: &Value, thread: &str, cid: &str) -> bool {
    let (goal, cid) = (&c["goal"], cid.to_string());
    let (method, params, then) = if c["review"].is_object() {
        let params = json!({"threadId": thread, "target": c["review"], "delivery": "inline"});
        ("review/start", params, Pending::Reply(cid))
    } else if goal["clear"] == true {
        (
            "thread/goal/clear",
            json!({"threadId": thread}),
            Pending::Goal(cid),
        )
    } else if goal.is_object() {
        let mut params = goal.clone();
        params["threadId"] = thread.into();
        let then = match goal["status"] == "active" {
            true => Pending::Reply(cid),
            false => Pending::Goal(cid),
        };
        ("thread/goal/set", params, then)
    } else if c["name"].is_string() {
        let params = json!({"threadId": thread, "name": c["name"]});
        ("thread/name/set", params, Pending::Reply(cid))
    } else {
        return false;
    };
    ask(st, method, params, then);
    true
}

/// A goal paused or cleared: Codex runs no turn, so the one its message opened ends here, saying
/// what it did, as Codex's TUI does ("Goal paused").
pub(super) fn goal(cid: &str, result: Result<Value, String>) {
    let Ok(done) = result else {
        return reply(cid, result.err());
    };
    reply(cid, None);
    let status = done["goal"]["status"].as_str().unwrap_or("cleared");
    let text = format!("Goal {status}.");
    say(json!({"method": "turn/started", "params": {}}));
    let item = json!({"type": "agentMessage", "id": cid, "text": text});
    say(json!({"method": "item/completed", "params": {"item": item}}));
    let turn = json!({"status": "completed"});
    say(json!({"method": "turn/completed", "params": {"turn": turn}}));
}
