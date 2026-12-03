//! "Done" on a row the user started [D65 Q4]: its last turn ended and nothing is at work, open or
//! unmerged, so its row and its thread's end offer Archive in place of a question to its agent.
//! Git answers whether its work landed off the index's pass, one session at a time.

use crate::workers::{below, owes};
use brigadier_core::{self as core, share, worktrees};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::Path;
use std::sync::{LazyLock, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime};

/// What a session's row was worked out from, as its entry keeps it at rest.
pub(super) type Key = (u64, Option<SystemTime>, Option<SystemTime>);

/// How long a git answer stands for an unchanged session: a merge outside Brigadier shows by then.
const RECHECK: Duration = Duration::from_secs(60);

/// Each session's last answer, those asked for, whether the prober runs, and the rows to redo.
#[derive(Default)]
struct Probes {
    known: HashMap<String, (Key, Instant, bool)>,
    due: Vec<(String, Key)>,
    running: bool,
    fresh: BTreeSet<String>,
}

static PROBES: LazyLock<Mutex<Probes>> = LazyLock::new(Mutex::default);

fn lock() -> MutexGuard<'static, Probes> {
    PROBES.lock().unwrap_or_else(|e| e.into_inner())
}

/// The sessions whose answer changed since the last pass: their rows are worked out again.
pub(super) fn fresh() -> BTreeSet<String> {
    std::mem::take(&mut lock().fresh)
}

/// Whether `row`, at rest (`rests`), is done; `rows` holds its workers' rows as the index has them.
pub(super) fn done(
    data: &Path,
    row: &Value,
    rests: bool,
    key: Key,
    rows: &BTreeMap<String, Value>,
) -> bool {
    let empty = |v: &Value| v.as_array().is_none_or(Vec::is_empty);
    let quiet = rests
        && row["state"] == "idle"
        && row["finished"].as_u64() > Some(0)
        && (row["mark"].is_null() || row["mark"] == "unread")
        && (row["notice"].is_null() || row["notice"]["kind"] == "done")
        && row["worker"].is_null()
        && row["archived"].is_null()
        && row["holding"] != true
        && row["queue"].is_null()
        && empty(&row["background"])
        && empty(&row["arriving"])
        // Overnight asking, its Start night card up, or its night: not done.
        && !matches!(row["overnight"]["state"].as_str(), Some("asking" | "ready" | "night"))
        && row["overnight_due"] != true;
    let id = row["id"].as_str().unwrap_or("");
    // None of its workers runs or waits on anyone, a turn the user sent one directly too.
    let idle = |r: &Value| {
        r["running"] != true
            && empty(&r["background"])
            && !matches!(r["mark"].as_str(), Some("working" | "needs"))
            && !matches!(
                r["state"].as_str(),
                Some("waiting_answer" | "asking" | "sign_in")
            )
    };
    quiet
        && (below(data, id).iter()).all(|w| rows.get(&w.wid).is_none_or(idle))
        && landed(data, id, key)
}

/// Its last answer for `key`, asking for a newer one once it's RECHECK old; none yet is no.
fn landed(data: &Path, id: &str, key: Key) -> bool {
    let mut p = lock();
    let known = p.known.get(id).filter(|(k, ..)| *k == key).copied();
    let stale = known.is_none_or(|(_, at, _)| at.elapsed() >= RECHECK);
    if stale && !p.due.iter().any(|(d, _)| d == id) {
        p.due.push((id.to_string(), key));
        if !std::mem::replace(&mut p.running, true) {
            let data = data.to_path_buf();
            std::thread::spawn(move || probe(&data));
        }
    }
    known.is_some_and(|(.., is)| is)
}

/// One at a time, so many asks never run git at once: its branch and each worker's landed, and no
/// worker still owes it a result.
fn probe(data: &Path) {
    loop {
        let next = {
            let mut p = lock();
            let next = p.due.pop();
            p.running = next.is_some();
            next
        };
        let Some((id, key)) = next else { return };
        // In an existing worktree, the session that made it holds its record [D1080].
        let landed = |id: &str| {
            let dir = core::load(data, id).map(|s| share::holder(data, &s).unwrap_or(s).dir);
            // A worker deleted since left nothing to land.
            dir.map_or(true, |dir| matches!(worktrees::unlanded(&dir), Ok(None)))
        };
        let workers = below(data, &id);
        let is = landed(&id)
            && workers
                .iter()
                .all(|w| !owes(data, &w.wid) && landed(&w.wid));
        let mut p = lock();
        let was = p.known.get(&id).is_some_and(|(k, _, v)| *k == key && *v);
        if was != is {
            p.fresh.insert(id.clone());
        }
        p.known.insert(id, (key, Instant::now(), is));
    }
}
