//! OpenCode's own record of a session: whether it's still there, and what it holds.

use super::OpenCode;
use crate::Spec;
use crate::adapters::{home_path, s};
use rusqlite::{Connection, Error, OpenFlags};
use serde_json::Value;
use std::time::Duration;

/// Asked for an id it doesn't have, its server makes an empty session of it, so its store is read
/// first; a store it can't read proves nothing.
pub(super) fn lost(resume: &str) -> bool {
    let db = home_path(".local/share/opencode/opencode.db");
    let found = Connection::open_with_flags(db, OpenFlags::SQLITE_OPEN_READ_ONLY).and_then(|db| {
        db.busy_timeout(Duration::from_secs(2))?;
        db.query_row("SELECT 1 FROM session_v2 WHERE id = ?1", [resume], |_| {
            Ok(())
        })
    });
    matches!(found, Err(Error::QueryReturnedNoRows))
}

/// Assistant texts and tool calls in its export.
pub(super) fn counts(o: &OpenCode, spec: &Spec, resume: &str) -> Option<(u64, u64)> {
    let out = o.run(spec, &["session", "export", resume]).ok()?;
    let v: Value = serde_json::from_str(&out[out.find('{')?..]).ok()?;
    let (mut texts, mut tools) = (0, 0);
    for m in v["messages"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|m| s(m, &["type"]) == "assistant")
    {
        for p in m["content"].as_array().into_iter().flatten() {
            match s(p, &["type"]) {
                "text" => texts += 1,
                "tool" => tools += 1,
                _ => {}
            }
        }
    }
    Some((texts, tools))
}
