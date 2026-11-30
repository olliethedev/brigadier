//! Agents' search over the archive's entries [D103].

use super::db_err;
use super::search::{CLOSE, OPEN, words};
use rusqlite::{Connection, OpenFlags, params};
use serde_json::{Value, json};
use std::io;
use std::path::Path;

/// At most this many entries come back from an agent's search.
const FOUND: usize = 30;

/// The archive entries holding every word, all in the same entry, newest first [D103]: from one
/// session (`within`), one sender (`from`), and touching a file (`file`, a path's words in order),
/// as any of these asks. Each as `{id, at, from, ts, snippet}`. With none and two words or more,
/// the closest by any of the words, best first by bm25, and `true` [H-1, D14].
pub fn find(
    data: &Path,
    q: &str,
    within: Option<&str>,
    from: Option<&str>,
    file: Option<&str>,
) -> io::Result<(Vec<Value>, bool)> {
    let all = query(data, &words(q).join(" "), within, from, file, "ts DESC")?;
    if !all.is_empty() || words(q).len() < 2 {
        return Ok((all, false));
    }
    let any = query(
        data,
        &words(q).join(" OR "),
        within,
        from,
        file,
        "bm25(text)",
    )?;
    Ok((any, true))
}

fn query(
    data: &Path,
    q: &str,
    within: Option<&str>,
    from: Option<&str>,
    file: Option<&str>,
    order: &str,
) -> io::Result<Vec<Value>> {
    let mut parts = vec![];
    if !q.trim().is_empty() {
        parts.push(format!("body : ({q})"));
    }
    if let Some(file) = file {
        parts.push(format!("files : \"{}\"", file.replace('"', "\"\"")));
    }
    if parts.is_empty() {
        return Ok(vec![]);
    }
    let db = Connection::open_with_flags(data.join("index.db"), OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(db_err)?;
    let sql = format!(
        "SELECT id, at, src, ts, snippet(text, 4, char(2), char(3), '…', 16), files FROM text
               WHERE text MATCH ?1 AND (?2 IS NULL OR id = ?2) AND (?3 IS NULL OR src = ?3)
               ORDER BY {order} LIMIT ?4"
    );
    let mut stmt = db.prepare(&sql).map_err(db_err)?;
    let rows = stmt
        .query_map(
            params![parts.join(" AND "), within, from, FOUND as i64],
            |r| {
                let marked: String = r.get(4)?;
                let snippet: String = marked.chars().filter(|c| ![OPEN, CLOSE].contains(c)).collect();
                Ok(json!({"id": r.get::<_, String>(0)?, "at": r.get::<_, String>(1)?, "from": r.get::<_, String>(2)?,
                    "ts": r.get::<_, i64>(3)?, "snippet": snippet.split_whitespace().collect::<Vec<_>>().join(" "),
                    "files": r.get::<_, String>(5)?}))
            },
        )
        .map_err(db_err)?;
    rows.collect::<Result<_, _>>().map_err(db_err)
}

/// `search`'s text for the agent: each entry's reference, sender, age and title, then its line.
/// A closest answer has its heading, and stays under the agent's cap [H-1].
pub fn listed(list: &[Value], closest: bool) -> String {
    let head = "Nothing holds every word in one message. Closest, by any of the words, best match first:\n";
    let mut text = String::from(if closest { head } else { "" });
    for line in (list.iter()).map(|h| {
        let s = |k: &str| h[k].as_str().unwrap_or("").to_string();
        let line = match (s("line"), s("files")) {
            (l, f) if l.is_empty() => f,
            (l, _) => l,
        };
        let age = crate::agent::ago(h["ts"].as_u64().unwrap_or(0));
        let (at, from, title) = (s("ref"), s("from"), s("title"));
        format!("{at} · {from} · {age} · {title}\n  {line}\n")
    }) {
        // Best first: past the agent's cap the worst go (the best is cut), never the heading [H-1].
        let room = crate::agent::CAP.saturating_sub(text.len());
        if closest && line.len() >= room {
            let first = text.len() == head.len();
            text.extend(line.chars().take(if first { room / 4 } else { 0 }));
            break;
        }
        text += &line;
    }
    if list.is_empty() {
        text = "Nothing holds every word in one message. Try fewer words.\n".into();
    }
    text
}
