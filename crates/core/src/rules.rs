//! Brigadier's own checks on a turn's end, outside the prompt [D527, D529]: a question asked in
//! the reply's words instead of the question tool gets one send-back [D484], and each session
//! keeps local counts of its misses in `rules.json`, never sent anywhere [D530].

use serde_json::{Value, json};
use std::path::Path;

mod turn;
pub use turn::{Fire, items, judged, turn_end};

/// The one send-back, a fact rather than an order, as hooks' added context should be.
pub const SEND_BACK: &str = "[Brigadier: your reply ends by asking the user in prose. Brigadier shows questions only through your question tool, so ask there.]";

/// Whether an input's words are one of Brigadier's turn-end send-backs [D529, D20-D22].
pub fn sent_back(text: &str) -> bool {
    text == SEND_BACK
        || ["you wrote “", "your to-do has ", "you haven't opened "]
            .iter()
            .any(|p| text.starts_with(&format!("[Brigadier: {p}")))
}

/// Paths a message names, as the user writes them, for the hand-off and the turn-end check [D19,
/// D22]: `~/` or a root folder's path, spaces and all, up to its first known extension (a
/// recording on the Desktop); a relative `dir/file.rs`; a bare media or log file's name.
pub fn paths(text: &str) -> Vec<&str> {
    const ROOTS: [&str; 7] = [
        "~/",
        "/Users/",
        "/tmp/",
        "/private/",
        "/var/",
        "/Applications/",
        "/Volumes/",
    ];
    const ANY: [&str; 30] = [
        "mov", "mp4", "webm", "m4v", "png", "jpg", "jpeg", "gif", "heic", "pdf", "md", "txt",
        "log", "json", "jsonl", "csv", "zip", "ts", "tsx", "js", "jsx", "rs", "py", "sh", "toml",
        "yml", "yaml", "html", "css", "swift",
    ];
    const CODE: [&str; 12] = [
        "ts", "tsx", "js", "jsx", "rs", "py", "md", "json", "toml", "swift", "css", "html",
    ];
    const MEDIA: [&str; 8] = ["mov", "mp4", "webm", "png", "jpg", "jpeg", "pdf", "log"];
    let word = |c: char| c.is_alphanumeric() || c == '_';
    let part = |c: char| word(c) || matches!(c, '.' | '/' | '-');
    // Where a known extension after the dot at `j` ends: it must be the dot's whole word.
    let ext = |j: usize, exts: &[&str]| {
        let rest = &text[j + 1..];
        let n = rest.find(|c| !word(c)).unwrap_or(rest.len());
        exts.contains(&&rest[..n]).then_some(j + 1 + n)
    };
    let dots = |from: usize, to: usize| (from..to).filter(|&j| text.as_bytes()[j] == b'.');
    let (mut out, mut i) = (vec![], 0);
    while i < text.len() {
        let rest = &text[i..];
        let prev = text[..i].chars().next_back();
        let rooted = ROOTS.iter().find(|r| rest.starts_with(**r)).and_then(|r| {
            // Spaces are a path's own, a closing backtick or quote isn't.
            let quote = prev.filter(|c| matches!(c, '"' | '\'' | '“'));
            let stop = |c: char| c == '\n' || c == '`' || quote.is_some_and(|q| c == q || c == '”');
            let line = rest.find(stop).map_or(text.len(), |n| i + n);
            dots(i + r.len(), line).find_map(|j| ext(j, &ANY))
        });
        let relative = || {
            let token = rest.find(|c| !part(c)).map_or(text.len(), |n| i + n);
            let slash = text[i..token]
                .find('/')
                .filter(|&s| s > 0 && !prev.is_some_and(part))?;
            dots(i + slash + 2, token).rev().find_map(|j| ext(j, &CODE))
        };
        let bare = || {
            let n = rest
                .find(|c: char| !word(c) && c != '-')
                .unwrap_or(rest.len());
            let free = !prev.is_some_and(|c| word(c) || c == '/');
            (free && n > 0 && rest[n..].starts_with('.')).then(|| ext(i + n, &MEDIA))?
        };
        match rooted.or_else(relative).or_else(bare) {
            Some(end) => {
                (!out.contains(&&text[i..end])).then(|| out.push(&text[i..end]));
                i = end;
            }
            None => i += rest.chars().next().map_or(1, char::len_utf8),
        }
    }
    out
}

/// Words that ask the user for a choice, a fact or a go-ahead the next step waits on. A sign-off
/// about later events ("let me know if anything breaks") is none of them, nor is saying who
/// decides ("marking it ready is your call"): "your call" asks only as a sentence's opening.
const ASKS: [&str; 17] = [
    "please provide",
    "please confirm",
    "please choose",
    "please pick",
    "tell me which",
    "tell me whether",
    "let me know which",
    "let me know whether",
    "let me know if i should",
    "let me know if you want me",
    "let me know if you'd like me",
    "say go",
    "say yes",
    "say the word",
    "want me to",
    "shall i",
    "should i",
];

/// Whether a reply ends by asking the user in prose: its last paragraph outside fences, quotes
/// and code ends on a question, asks in so many words, or is a list of items that open with one.
pub fn asks_in_prose(reply: &str) -> bool {
    let paragraphs = prose(reply);
    let Some(last) = paragraphs.last() else {
        return false;
    };
    let list = last.iter().all(|l| item(l).is_some());
    let lead = (paragraphs.len() > 1 && list).then(|| &paragraphs[paragraphs.len() - 2]);
    let said: Vec<String> = lead
        .into_iter()
        .chain([last])
        .flatten()
        .flat_map(|l| sentences(item(l).unwrap_or(l)))
        .collect();
    let ends = |s: &str| s.ends_with('?');
    // A quoted question isn't one: its closing quote comes after the mark.
    let opens = |l: &String| {
        sentences(item(l).unwrap_or(l))
            .first()
            .is_some_and(|s| ends(s) && !s.contains([':', '"', '“']))
    };
    said.last().is_some_and(|s| ends(s))
        || (list
            && (lead.is_some_and(|p| {
                p.last()
                    .is_some_and(|l| sentences(l).last().is_some_and(|s| ends(s)))
            }) || last.iter().any(opens)))
        || said.iter().any(|s| {
            // Whole words only: "your callback" isn't "your call".
            let words: String = (s.to_lowercase().replace('’', "'").chars())
                .map(|c| {
                    if c.is_alphanumeric() || c == '\'' {
                        c
                    } else {
                        ' '
                    }
                })
                .collect();
            let s = format!(
                " {} ",
                words.split_whitespace().collect::<Vec<_>>().join(" ")
            );
            ASKS.iter().any(|a| s.contains(&format!(" {a} ")))
                || s.starts_with(" your call ")
                || (["approve", "confirm", "pick", "choose"]
                    .iter()
                    .any(|v| s.starts_with(&format!(" {v} ")))
                    && (s.contains(" i'll ") || s.contains(" i will ")))
        })
}

/// The reply's prose paragraphs, each its lines: fenced blocks, `>` quotes and headings are cut,
/// inline code dropped.
fn prose(reply: &str) -> Vec<Vec<String>> {
    let (mut out, mut para, mut fenced) = (vec![], vec![], false);
    for line in reply.lines() {
        let t = line.trim();
        if t.starts_with("```") || t.starts_with("~~~") {
            fenced = !fenced;
        }
        if fenced
            || t.is_empty()
            || t.starts_with("```")
            || t.starts_with("~~~")
            || t.starts_with('>')
            || t.starts_with('#')
        {
            if !para.is_empty() {
                out.push(std::mem::take(&mut para));
            }
            continue;
        }
        let plain: String = t.split('`').step_by(2).collect();
        para.push(plain.replace(['*', '_'], "").trim().to_string());
    }
    if !para.is_empty() {
        out.push(para);
    }
    out
}

/// A list item's text, past its marker.
fn item(line: &str) -> Option<&str> {
    let rest = line.strip_prefix("- ").or_else(|| line.strip_prefix("• "));
    rest.or_else(|| {
        let digits = line
            .find(|c: char| !c.is_ascii_digit())
            .filter(|&n| n > 0)?;
        line[digits..]
            .strip_prefix(". ")
            .or_else(|| line[digits..].strip_prefix(") "))
    })
}

/// A line's sentences, each with its closing mark.
fn sentences(line: &str) -> Vec<String> {
    let (mut out, mut s) = (vec![], String::new());
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        s.push(c);
        if matches!(c, '.' | '!' | '?') && chars.peek().is_none_or(|n| n.is_whitespace()) {
            out.push(s.trim().to_string());
            s.clear();
        }
    }
    if !s.trim().is_empty() {
        out.push(s.trim().to_string());
    }
    out
}

/// Counts a judged turn end in the session's `rules.json`: `hit` its reply asked in prose, `sent`
/// it went back for that, `retry` it was the answer to a send-back. A final reply adds its prose
/// lines and drafts left in fences. `by`: the turn's id, or the agent whose own hook judged it.
pub fn count(dir: &Path, reply: &str, hit: bool, sent: bool, retry: bool, by: Value) {
    let path = dir.join("rules.json");
    let mut c: Value = std::fs::read(&path)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_else(|| json!({}));
    let mut add = |k: &str, n: usize| c[k] = (c[k].as_u64().unwrap_or(0) + n as u64).into();
    add("asked_in_prose", (hit && !retry) as usize);
    add("sent_back", sent as usize);
    add("still_in_prose", (hit && retry) as usize);
    if !sent {
        let fences = reply
            .lines()
            .map(str::trim)
            .filter(|l| l.starts_with("```") && l.len() > 3);
        add(
            "fence_drafts",
            fences
                // A bare `text` fence is output, not a draft [D749]; `l` is trimmed, so a space means a destination.
                .filter(|l| {
                    l[3..]
                        .strip_prefix("text")
                        .is_some_and(|r| r.starts_with(char::is_whitespace))
                        || l[3..].starts_with("brigadier-message")
                })
                .filter(|l| *l != crate::norm::DRAFT.trim_end())
                .count(),
        );
        add("replies", 1);
        add("reply_lines", prose(reply).iter().map(Vec::len).sum());
    }
    c["judged"] = by;
    let _ = std::fs::write(&path, c.to_string());
}

/// Claude's `Stop` hook, as `brigadier hook stop <agent>`: judges the reply it is about to end
/// on, counts it, and sends it back once. Its record names the agent, so the daemon leaves that
/// agent's turns to it.
pub fn stop_hook(input: &Value, agent: &str, dir: Option<&Path>) -> Option<Value> {
    // A summary turn's reply is never sent back nor counted [rev 3 §2.2].
    if dir.is_some_and(crate::summary::running) {
        return None;
    }
    let reply = input["last_assistant_message"].as_str().unwrap_or("");
    let retry = input["stop_hook_active"] == true;
    let hit = asks_in_prose(reply);
    // At night nobody answers: Brigadier carries the turn on itself.
    let night = dir.is_some_and(|d| crate::overnight::load(d).night());
    let sent = hit && !retry && !night;
    if let Some(dir) = dir {
        count(dir, reply, hit, sent, retry, json!({"hook": agent}));
    }
    sent.then(|| json!({"decision": "block", "reason": SEND_BACK}))
}
