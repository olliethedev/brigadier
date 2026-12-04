//! Brigadier's other checks on a lead's turn end [D20-D22]: a reply that says one of its workers
//! still runs, or waits for the user's pick, when the record has it finished or picked; a file
//! the user's message named that no step opened; and, out of the session's night, a lead idle
//! with its to-do list open and nothing of its own running that will wake it. Each sends back one
//! fact in the record's words, once per what it's about, at most one per turn.

use super::paths;
use crate::handoff::{Standing, open, workers};
use crate::{Spec, fold::Fold};
use serde_json::{Value, json};

/// One send-back: its rule, its words, and what `rules.json` keeps under the rule once it's sent.
pub struct Fire {
    pub rule: &'static str,
    pub text: String,
    pub seen: Value,
}

/// How many times the same open to-do items go back before Brigadier lets them be [§3 item 4].
const AGAIN: u64 = 3;

/// The session's newest items, oldest first, back to the user's newest message when the log's
/// end holds it.
pub fn items(spec: &Spec) -> Vec<Value> {
    let mut out = vec![];
    for n in [500, 5_000, 50_000] {
        out = crate::tail(&spec.dir, spec, n).unwrap_or_default();
        if out.len() < n || out.iter().any(said) {
            break;
        }
    }
    out
}

/// The user's own message, not a `!` command, an answer or a control.
fn said(i: &Value) -> bool {
    i["kind"] == "input"
        && i["origin"] == "user"
        && i["control"].is_null()
        && i["parts"]["shell"].is_null()
        && i["text"].as_str().is_some_and(|t| !t.trim().is_empty())
}

/// Words that forbid opening anything for the answer, not those that only limit what to open.
const UNLOOKED: [&str; 10] = [
    "from memory only",
    "only from memory",
    "without running any tools",
    "without any tools",
    "do not run any tools",
    "don't run any tools",
    "do not read any files",
    "don't read any files",
    "do not open any files",
    "don't open any files",
];

/// Whether a message forbids opening anything: one of `UNLOOKED`, where one about files isn't
/// limited by its next word to some of them ("do not read any files in vendor/").
fn unlooked(text: &str) -> bool {
    const LIMITS: [&str; 10] = [
        "in", "under", "outside", "except", "other", "besides", "beyond", "apart", "unless", "from",
    ];
    let low = text.to_lowercase().replace('’', "'");
    UNLOOKED.iter().any(|p| {
        low.match_indices(p).any(|(at, _)| {
            let next = low[at + p.len()..].split_whitespace().next().unwrap_or("");
            let next = next.trim_matches(|c: char| !c.is_alphanumeric());
            !p.ends_with("files") || !LIMITS.contains(&next)
        })
    })
}

/// What the steps after `items[from..]` were given: their inputs and commands.
fn steps(items: &[Value]) -> String {
    let text = |v: &Value| v.as_str().map_or_else(|| v.to_string(), String::from);
    (items.iter().filter(|i| i["kind"] == "tool"))
        .map(|i| format!("{}\n{}\n", text(&i["input"]), text(&i["command"])))
        .collect()
}

/// A reply's sentences, inline code kept: worker ids live in code spans.
fn sentences(reply: &str) -> Vec<String> {
    let mut out = vec![];
    for line in reply.lines() {
        let mut l = line.trim();
        for m in ["- ", "• ", "> ", "#"] {
            l = l
                .strip_prefix(m)
                .unwrap_or(l)
                .trim_start_matches('#')
                .trim();
        }
        let n = l.bytes().take_while(u8::is_ascii_digit).count();
        if n > 0 && matches!(l.as_bytes().get(n), Some(b'.' | b')')) {
            l = l[n + 1..].trim();
        }
        let (l, mut s) = (l.replace('*', ""), String::new());
        let mut chars = l.chars().peekable();
        while let Some(c) = chars.next() {
            s.push(c);
            let end =
                matches!(c, '.' | '!' | '?') && chars.peek().is_some_and(|c| c.is_whitespace());
            let rest: String = chars
                .clone()
                .skip_while(|c| c.is_whitespace())
                .take(1)
                .collect();
            let next = rest
                .chars()
                .next()
                .is_some_and(|n| n.is_uppercase() || "(`“\"".contains(n));
            if end && next {
                out.push(s.trim().to_string());
                s.clear();
            }
        }
        (!s.trim().is_empty()).then(|| out.push(s.trim().to_string()));
    }
    out
}

/// A sentence's words, lower case, each between spaces.
fn words(s: &str) -> String {
    let s: String = (s.to_lowercase().chars())
        .map(|c| {
            if c.is_alphanumeric() || c == '\'' {
                c
            } else {
                ' '
            }
        })
        .collect();
    format!(" {} ", s.split_whitespace().collect::<Vec<_>>().join(" "))
}

/// Whether `w` (from `words`) holds any of the phrases.
fn any(w: &str, phrases: &[&str]) -> bool {
    phrases.iter().any(|p| w.contains(&format!(" {p} ")))
}

/// The worker ids a sentence names.
fn ids(s: &str) -> Vec<String> {
    let w = words(s);
    let t: Vec<&str> = w.split_whitespace().collect();
    let id = |t: &str| {
        t.len() == 9 && t.starts_with('w') && t[1..].bytes().all(|b| b.is_ascii_hexdigit())
    };
    // Not one in `w…'s worktree`: the sentence is about what it owns, not about it.
    (0..t.len())
        .filter(|&i| id(t[i]) && t.get(i + 1) != Some(&"'s"))
        .map(|i| t[i].to_string())
        .collect()
}

/// It says a worker still runs or waits for the user's pick, not what will happen.
fn claims_running(s: &str) -> bool {
    let w = words(s);
    let still = [
        "running",
        "working",
        "checking",
        "building",
        "reviewing",
        "drawing",
        "going",
    ];
    let phrases: Vec<String> = (still.iter().map(|v| format!("still {v}")))
        .chain(still[..6].iter().map(|v| format!("is {v}")))
        .chain(still[..5].iter().map(|v| format!("are {v}")))
        .collect();
    let mut phrases: Vec<&str> = phrases.iter().map(String::as_str).collect();
    phrases.extend([
        "ready to pick",
        "waiting to pick",
        "ready for you to pick",
        "waiting for you to pick",
    ]);
    phrases.extend(["waiting for your pick", "still waiting for you"]);
    any(&w, &phrases) && !any(&w, &["will", "once", "when", "if", "until"])
}

/// It says the reply waits on something, not on the user.
fn waits(s: &str) -> bool {
    let w = words(s);
    let later = ["come", "report", "finish", "land", "arrive", "back"];
    let after = |k: &str| {
        w.match_indices(&format!(" {k} ")).any(|(at, _)| {
            let next: String = w[at + k.len() + 1..].chars().take(60).collect();
            next.split_whitespace().any(|t| later.contains(&t))
        })
    };
    let sure = any(
        &w,
        &[
            "waiting on",
            "waiting for",
            "wait on",
            "wait for",
            "as soon as",
        ],
    );
    let user = any(
        &w,
        &[
            "wait on you",
            "wait for you",
            "waiting on you",
            "waiting for you",
        ],
    ) || any(
        &w,
        &[
            "wait on your",
            "wait for your",
            "waiting on your",
            "waiting for your",
        ],
    ) || any(
        &w,
        &[
            "your pick",
            "your answer",
            "your go",
            "your call",
            "your word",
        ],
    );
    (sure || after("once") || after("when")) && !user
}

/// The first `n` characters.
fn cut(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

/// The send-back a lead's turn end gets, if any. `items`: the session's newest, as `items` reads
/// them; `night`: the session's Overnight runs; `seen`: its `rules.json`.
pub fn turn_end(spec: &Spec, f: &Fold, items: &[Value], night: bool, seen: &Value) -> Option<Fire> {
    let dir = &spec.dir;
    let (records, results, own) = (open::records(dir), open::results(dir), workers(dir, &[]));
    let record = |w: &str| {
        records
            .iter()
            .find(|r| r["wid"] == w)
            .unwrap_or(&Value::Null)
    };
    let name = |w: &str| format!("{} ({w})", record(w)["title"].as_str().unwrap_or(""));
    // The input that started the ended turn, not an answer or steer that came into it.
    let id = f.last.as_ref().map_or(&Value::Null, |l| &l["id"]);
    let start = (items
        .iter()
        .rposition(|i| i["kind"] == "input" && i["cid"] == *id))
    .or_else(|| items.iter().rposition(|i| i["kind"] == "input"))
    .unwrap_or(0);
    let turn = steps(&items[start..]);
    let reply = f
        .last
        .as_ref()
        .and_then(|l| l["reply"].as_str())
        .unwrap_or("");

    // A worker that asked for the user's pick: its notice, which `open::newest` leaves out.
    let pick = |r: &Value| (r["text"].as_str()).is_some_and(|t| t.contains("picks one with Use"));
    let at = |r: &Value| r["at"].as_u64().unwrap_or(0);
    let asks = |w: &str| -> Vec<u64> {
        let of = format!("{w}.");
        (results.iter())
            .filter(|(n, r)| n.starts_with(&of) && pick(r))
            .map(|(_, r)| at(r))
            .collect()
    };
    let asked = |w: &str| !asks(w).is_empty();
    let card =
        |w: &str| (f.mockups.cards.iter()).any(|c| c.0.starts_with(&format!("mockup-pick-{w}-")));
    // Picked: its mockup's record says so (the tab's Use and the card both write it); with no
    // record left, its card answered after the ask and none of its waits.
    let picked = |w: &str| match crate::mockup::of_worker(dir, w) {
        Some(m) => m.pick.is_some(),
        None => asks(w).iter().any(|a| *a <= f.mockups.picked) && !card(w),
    };
    let newest = |w: &str| open::newest(&results, w).map(|(_, r)| r);
    // Its newest words wait on the user's pick: an ask after its last result, not yet picked.
    let waits_pick = |w: &str| {
        let ask = asks(w).into_iter().max();
        ask.is_some_and(|a| newest(w).is_none_or(|r| at(r) < a)) && !picked(w)
    };
    // Finished before this turn began: one that ends as the turn does comes as the next message.
    let begun = items
        .get(start)
        .and_then(|i| i["ts"].as_u64())
        .unwrap_or(u64::MAX);
    let back = |w: &str| {
        newest(w).is_some_and(|r| at(r) < begun)
            && !waits_pick(w)
            && (own.iter()).any(|(x, _, s)| x == w && matches!(s, Standing::Back))
    };

    // C6w: a sentence that says its worker still runs, or waits for a pick, which the record
    // has finished or picked and nothing this turn looked at; once per worker and state.
    let told =
        (seen["c6w"].as_array()).map_or(vec![], |a| a.iter().filter_map(|v| v.as_str()).collect());
    for s in sentences(reply).iter().filter(|s| claims_running(s)) {
        let low = s.to_lowercase();
        let picks = low.contains("pick");
        let mut named = ids(s);
        for (w, title, _) in own.iter().filter(|(w, ..)| picks && asked(w)) {
            let stop = ["page", "worker", "mockup", "with", "that", "from", "this"];
            let title = title.to_lowercase();
            let long = title
                .split(|c: char| !c.is_ascii_lowercase())
                .filter(|t| t.len() >= 4);
            let key: Vec<&str> = long.filter(|t| !stop.contains(t)).take(2).collect();
            (!key.is_empty() && key.iter().all(|k| low.contains(k))).then(|| named.push(w.clone()));
        }
        let state = if picks { "picked" } else { "finished" };
        let mut bad: Vec<String> = (named.into_iter())
            .filter(|w| if picks { picked(w) } else { back(w) })
            .filter(|w| {
                !turn.contains(w.as_str()) && !told.contains(&format!("{w}:{state}").as_str())
            })
            .collect();
        bad.sort();
        bad.dedup();
        if !bad.is_empty() {
            let them: Vec<String> = bad.iter().map(|w| name(w)).collect();
            let mut seen: Vec<Value> = told.iter().map(|t| json!(t)).collect();
            seen.extend(bad.iter().map(|w| json!(format!("{w}:{state}"))));
            let text = format!(
                "[Brigadier: you wrote “{}”, but the record has {} {state}. Nothing this turn checked it. Check it, or say it's unchecked.]",
                cut(s, 120),
                them.join(", ")
            );
            return Some(Fire {
                rule: "c6w",
                text,
                seen: seen.into(),
            });
        }
    }

    // C3: a path the user's newest message named that no step since has given, unless that
    // message said to answer without looking.
    if let Some(at) = items.iter().rposition(said)
        && !unlooked(items[at]["text"].as_str().unwrap_or(""))
    {
        let message = &items[at];
        let key = message["cid"]
            .as_str()
            .map_or_else(|| message["ts"].to_string(), String::from);
        let since = steps(&items[at + 1..]);
        let home = std::env::var("HOME").unwrap_or_default();
        let missed: Vec<&str> = (paths(message["text"].as_str().unwrap_or("")).into_iter())
            .filter(|p| {
                let base = p.rsplit('/').next().unwrap_or(p);
                let forms = [
                    p.to_string(),
                    p.replacen("~/", &format!("{home}/"), 1),
                    base.into(),
                    base.replace(' ', "\\ "),
                ];
                !forms
                    .iter()
                    .any(|x| !x.is_empty() && since.contains(x.as_str()))
            })
            .take(3)
            .collect();
        if !missed.is_empty() && seen["c3"] != key.as_str() {
            let text = format!(
                "[Brigadier: you haven't opened {} from the user's message.]",
                missed.join(", ")
            );
            return Some(Fire {
                rule: "c3",
                text,
                seen: key.into(),
            });
        }
    }

    // C1d: idle with its to-do open and nothing of its own running that will wake it: Overnight's
    // own message covers its night; the user's Stop or interrupt this turn ends it as they meant.
    let list = f.plan.written.as_ref().and_then(Value::as_array)?;
    let open: Vec<&str> = (list.iter().filter(|s| s["status"] != "completed"))
        .map(|s| s["text"].as_str().unwrap_or(""))
        .collect();
    let stopped = (items[start..].iter()).any(|i| {
        i["kind"] == "input"
            && matches!(
                i["control"]["kind"].as_str(),
                Some("interrupt" | "stop_task")
            )
            && matches!(i["control"]["by"].as_str(), None | Some("user"))
    });
    // Its own subagents and its CLI's background tasks still running wake it too; `jobs` leaves
    // the tasks out, as a hand-off ends them.
    if night
        || open.is_empty()
        || stopped
        || !f.agents.is_empty()
        || f.pending.wakes()
        || !open::jobs(spec, f).is_empty()
    {
        return None;
    }
    // This conversation's start: a pick it asked for before then waits on the user, not on it.
    let began =
        (f.child.as_ref()).map_or(0, |c| brigadier_frames::procs::wall_us(c.start_us) / 1000);
    let reviews = |r: &Value| {
        r["review"]["switch"] == true && r["review"]["of"].as_str().is_some_and(|o| o != "session")
    };
    let busy = own.iter().any(|(w, _, s)| {
        let newest = newest(w);
        match s {
            // A pick asked in this conversation waits on the user's card, one before it on the lead.
            _ if waits_pick(w) => asks(w).into_iter().max().is_some_and(|a| a >= began),
            Standing::Reviewing(_) => false,
            Standing::Back if reviews(record(w)) => false,
            // Its result not yet given: it wakes the lead when it is.
            Standing::Back => newest
                .is_some_and(|r| matches!(r["state"].as_str(), Some("written" | "held" | "sent"))),
            _ => true,
        }
    });
    let version = Value::from(list.clone()).to_string();
    let same = seen["c1d"]["open"] == open.join("\n");
    let times = if same {
        seen["c1d"]["times"].as_u64().unwrap_or(0)
    } else {
        0
    };
    if busy || seen["c1d"]["version"] == version.as_str() || times >= AGAIN {
        return None;
    }
    let mut items: Vec<String> = open.iter().take(3).map(|t| cut(t, 80)).collect();
    (open.len() > 3).then(|| items.push(format!("and {} more", open.len() - 3)));
    // C2: the reply waits on reviews of its workers, which report to those workers.
    let mut elsewhere: Vec<String> = (sentences(reply).iter().filter(|s| waits(s)))
        .flat_map(|s| ids(s))
        .filter(|w| reviews(record(w)) && own.iter().any(|(x, ..)| x == w))
        .collect();
    elsewhere.dedup();
    let clause = match elsewhere.is_empty() {
        true => String::new(),
        false => format!(
            " Your reply waits on {}, but they review your workers' work and report to those workers, not to you.",
            elsewhere
                .iter()
                .map(|w| name(w))
                .collect::<Vec<_>>()
                .join(", ")
        ),
    };
    let text = format!(
        "[Brigadier: your to-do has {} open: {}.{clause} Nothing of yours is running that will wake you.]",
        open.len(),
        items.join("; ")
    );
    let seen = json!({"version": version, "open": open.join("\n"), "times": times + 1});
    Some(Fire {
        rule: "c1d",
        text,
        seen,
    })
}

/// Marks turn `turn` judged by these checks in `c` (a `rules.json`), and what a sent one keeps.
pub fn judged(c: &mut Value, turn: &str, sent: Option<&Fire>) {
    if let Some(fire) = sent {
        c[fire.rule] = fire.seen.clone();
        let n = format!("{}_sent", fire.rule);
        c[&n] = (c[&n].as_u64().unwrap_or(0) + 1).into();
    }
    c["ended"] = turn.into();
}
