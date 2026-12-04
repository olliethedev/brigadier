//! The capped note [D12, D32, D40, D44]: under 40,000 characters however long the session ran,
//! with the model-written summary, each worker on one line, a pointer for everything else, and
//! the pointers to read before going on named. Two versions behind `BRIGADIER_NOTE` until the
//! continuity drill picks one: `a` keeps the user's newest words verbatim, `b` points at them
//! only. Unset, the growing hand-off stays. The budgets are proposed (NH-3.2).

use super::estimate::tokens;
use super::records::{asked, key, when};
use super::state::{newest, rows, short};
use super::{Past, pointers};
use crate::Spec;
use crate::fold::Fold;

/// The whole note's most, in bytes, so never more characters; then each budgeted section's.
const CAP: usize = 40_000;
const WORDS: usize = 14_000;
/// The summary's, in estimated tokens: about 12,000 characters.
pub(super) const SUMMARY: usize = 3_000;
const WORKERS: usize = 5_000;
pub(super) const EXCHANGE: usize = 3_000;
/// The conversations the pointers name one by one, and the workers the must-read list does.
pub(super) const CONVERSATIONS: usize = 5;
const MUST: usize = 8;
/// A worker's last words on its line, in characters.
const SAID: usize = 160;
/// Where a note too long even without the words and summary was cut.
const CUT: &str = "\n(The rest of this part was cut to fit the note: `brigadier read` has it.)\n";

/// Said in the note's first line [D33].
pub(super) const START: &str = "Read what's under \"Must read\" at the end first, then do the next step. `brigadier` is yours at any time for anything this note doesn't hold: `brigadier help` lists what it gives; find a specific fact with `brigadier search` or `brigadier read";

/// The note's version, `a` or `b`; none keeps the growing hand-off.
pub fn version() -> Option<&'static str> {
    match std::env::var("BRIGADIER_NOTE").as_deref() {
        Ok("a") => Some("a"),
        Ok("b") => Some("b"),
        _ => None,
    }
}

/// `s` cut to `max` bytes on a character boundary, marked where cut.
fn upto(s: &str, max: usize) -> String {
    if s.len() <= max {
        return s.into();
    }
    let mut at = max.saturating_sub('…'.len_utf8());
    while !s.is_char_boundary(at) {
        at -= 1;
    }
    format!("{}…", &s[..at])
}

/// The brief a worker started from, its lead's words, from its link [plan D3006].
fn brief(spec: &Spec) -> Option<String> {
    let link = std::fs::read(spec.dir.join("worker.json")).ok()?;
    let link: serde_json::Value = serde_json::from_slice(&link).ok()?;
    Some(link["brief"].as_str()?.trim_end().to_string()).filter(|b| !b.is_empty())
}

/// The user's words [D32, D40] within `max` bytes: on `a` verbatim, newest first, the older
/// ones behind the `--user` pointer; on `b` that pointer alone, its space left empty. A
/// worker's brief comes first, whole up to the budget, on both.
pub(super) fn words(spec: &Spec, p: &Past, v: &str, max: usize) -> String {
    let id = spec.id.as_str();
    let mut out = String::new();
    let brief = brief(spec);
    if let Some(b) = &brief {
        let head = "\n## Your brief from your lead, verbatim\n";
        out += head;
        out += &upto(b, max.saturating_sub(head.len() + 1));
        out += "\n";
    }
    let user = pointers::user(p);
    let (Some(first), Some(last)) = (user.first(), user.last()) else {
        return out;
    };
    if v == "b" {
        let newest = newest(spec, p).map_or(last.to_string(), |n| n.0);
        return out
            + &format!(
                "\n## The user's words, not copied here\nRead them before you go on: the newest, `brigadier read {id}#{newest} --around 0`; all of them, {}; oldest first in pages, `brigadier read {id}#{first} --to {last} --user`.\n",
                every(id, user.len())
            );
    }
    // Newest first, each with what a short answer answered; a worker's brief is its first.
    let mut said: Vec<((u8, u64), &str, String)> = (p.entries.iter().enumerate())
        .filter(|(_, e)| e.from == "user" && e.who.is_empty())
        // The brief shown above, where it's logged as the user's; a held worker's is its lead's.
        .filter(|(_, e)| brief.as_deref() != Some(e.text.trim_end()))
        .map(|(i, e)| {
            let context = asked(id, &p.entries, i, e);
            let head = format!("[{id}#{}, the user, {}{context}]", e.at, when(e.ts));
            (
                key(&e.at),
                e.at.as_str(),
                format!("\n{head}\n{}\n", e.text.trim_end()),
            )
        })
        .collect();
    said.extend((p.answers.iter().filter(|a| a.2.is_empty())).map(|a| {
        let head = format!("[{id}#{}, the user's answer to your question]", a.0);
        (a.3, a.0.as_str(), format!("\n{head}\n{}\n", a.1.trim_end()))
    }));
    said.sort_by_key(|s| std::cmp::Reverse(s.0));
    let head = "\n## The user's words, newest first, verbatim\nA newer message overrides an older one; only the newest is what's asked now.\n";
    let mut left = max.saturating_sub(out.len() + head.len() + 200);
    let mut body = String::new();
    let mut shown = 0;
    for (_, at, line) in &said {
        if line.len() > left {
            // The newest alone too long: its start, the rest one command away.
            if shown == 0 && left > 200 {
                let more = format!("… (whole: `brigadier read {id}#{at} --around 0`)\n");
                body += upto(line, left - more.len()).trim_end_matches('…');
                body += &more;
                shown = 1;
            }
            break;
        }
        left -= line.len();
        body += line;
        shown += 1;
    }
    if let Some((_, to, _)) = said.get(shown) {
        let n = said.len() - shown;
        body += &format!(
            "\n{n} more, older, aren't copied here: `brigadier read {id}#{first} --to {to} --user` has them whole.\n"
        );
    }
    out + head + &body
}

/// Each of the session's workers on one line, running ones first, then the newest finished,
/// never its result whole [D32]; past the budget, `brigadier workers` lists the rest (D65 Q17).
/// With the workers whose results came in since the user's newest words, to be read first.
pub(super) fn workers(spec: &Spec, f: &Fold, p: &Past) -> (String, Vec<String>) {
    let id = spec.id.as_str();
    let (rows, reviews) = rows(spec, f, p);
    if rows.is_empty() && reviews == 0 {
        return ("\n## Your workers\nNone.\n".into(), vec![]);
    }
    let fresh: Vec<String> = (rows.iter().rev())
        .filter(|r| !r.running && !r.before && !r.said.is_empty())
        .map(|r| r.wid.clone())
        .collect();
    let order = (rows.iter().filter(|r| r.running)).chain(rows.iter().rev().filter(|r| !r.running));
    let lines = order.map(|r| {
        let dir = spec.dir.with_file_name(&r.wid);
        let branch = crate::worktrees::branch(&dir).ok().flatten();
        let branch = branch.map_or(String::new(), |b| format!("; branch {b}"));
        let said = match r.said.is_empty() {
            true => String::new(),
            false => format!("; it reported \"{}\"", short(&r.said, SAID)),
        };
        let wid = &r.wid;
        format!(
            "- {wid} ({}): {}{branch}{said}; `brigadier read {wid}`\n",
            short(&r.title, 30),
            r.words
        )
    });
    let mut out = format!("\n## Your workers, running first ({})\n", rows.len());
    out += &super::fill(
        lines,
        WORKERS,
        &format!("`brigadier workers {id}` lists them all"),
    );
    if reviews > 0 {
        out += &format!("- {reviews} reviews reported to their workers, not you\n");
    }
    (out, fresh)
}

/// The note's end: the pointers to open before going on [D32]: the user's newest words, each
/// worker result that came in since, the last exchange when it was cut, and on `b` every one
/// of the user's words.
pub(super) fn must(spec: &Spec, p: &Past, v: &str, fresh: &[String], cut: &str) -> String {
    let id = spec.id.as_str();
    let user = pointers::user(p);
    let mut out = String::from("\n## Must read before you go on\n");
    if let Some((last, ..)) = newest(spec, p) {
        out += &format!("- the user's newest words: `brigadier read {id}#{last} --around 0`\n");
    }
    for wid in fresh.iter().take(MUST) {
        out += &format!("- worker {wid}'s result, in since then: `brigadier read {wid}`\n");
    }
    if fresh.len() > MUST {
        let n = fresh.len() - MUST;
        out += &format!("- {n} more workers' results in since then: `brigadier workers {id}`\n");
    }
    if !cut.is_empty() {
        out += &format!("- the last exchange, cut above: {cut}\n");
    }
    if v == "b" && !user.is_empty() {
        out += &format!("- every message of the user's: {}\n", every(id, user.len()));
    }
    out
}

/// The user's `n` messages in one reply, newest last, the oldest cut where they pass it, so a
/// late correction is never on a page the reader didn't get to (NH-3.3's cycle run).
fn every(id: &str, n: usize) -> String {
    // `brigadier read`'s most for `--last`.
    let n = n.min(1000);
    format!("`brigadier read {id} --last {n} --user` (a newer one overrides an older one)")
}

/// `out` with the summary put in at `at.0` and the user's words at `at.1`, within the cap and the
/// fresh conversation's `room` in estimated tokens: past either, the oldest words go first, then
/// the summary's end. The other sections are each bounded, so they fit the cap by themselves.
pub(super) fn fit(
    out: String,
    at: (usize, usize),
    room: usize,
    words: impl Fn(usize) -> String,
    summary: impl Fn(usize) -> String,
) -> String {
    let (mut w, mut s) = (WORDS, SUMMARY);
    loop {
        let mut note = out.clone();
        note.insert_str(at.1, &words(w));
        note.insert_str(at.0, &summary(s));
        // A token is about three bytes of text (`estimate`).
        let over = (note.len().saturating_sub(CAP)).max(3 * tokens(&note).saturating_sub(room));
        if over == 0 {
            return note;
        }
        // Past both budgets (many long paths, a small window): the body is cut before the
        // must-read list, which stays whole.
        if w == 0 && s == 0 {
            let end = note.rfind("\n## Must read").unwrap_or(note.len());
            let keep = end.saturating_sub(over + CUT.len());
            return format!("{}{CUT}{}", upto(&note[..end], keep), &note[end..]);
        }
        match w > 0 {
            true => w = w.saturating_sub(over),
            false => s = s.saturating_sub(over.div_ceil(3)),
        }
    }
}
