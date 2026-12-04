//! The fresh verifier [D38]: after one discovery pass, a new session checks only its candidates, on
//! the same Review job, and Rust turns its answer into one batch: each kept finding with a stable
//! id and the commit that introduced it, and the dropped ones in the receipt (research/review §5).

use super::*;

/// Its brief's rule, in plain words (research/review §2: a factual brief, not "attack").
const CHECK: &str = "Check each candidate above, in order, against the code, and only these: don't look for new ones. Keep a candidate only if all of these hold:
1. This change introduced it: the code at the base doesn't already do it.
2. It can happen through the product's real inputs and callers, not only through a call nothing makes.
3. It matters to a user: wrong behaviour, lost or duplicated work, broken permissions, data loss, a crash, or missing work the task asked for. Not style.
4. You have evidence: a command and its output, or the code path from the caller to the wrong result.
5. It isn't the same root cause as an earlier candidate.
Read first. Run a check only when it alone settles a candidate; `brigadier check \"<command>\"` reuses one already run on this exact content. Don't edit files or commit.

Answer with each candidate once, in order, each starting with one of these lines:
## <n>. Keep — <path>:<line> — <title in a few words>
## <n>. Drop — <why, in one line>
Under a Keep: the condition, what happens and what should, the evidence, and what to change. End with one line: `Findings: N`, N the number you kept.";

/// The verifier's start for discovery reviewer `find` (its record `l`): its brief over the
/// candidates, and the same mark with its stage.
pub(super) fn plan(data: &Path, find: &str) -> Result<Plan, Value> {
    let Some(l) = link(data, find) else {
        return Err(refuse("Its reviewer's record is gone."));
    };
    let turn = l.review["held"].as_str().unwrap_or("");
    let said = last_of_turn(data, find, turn).unwrap_or_default();
    let mut mark = l.review.clone();
    (mark["stage"], mark["found"]) = ("verify".into(), find.into());
    for k in ["cmd", "held", "verify"] {
        mark[k] = Value::Null;
    }
    let task = l.review["task"].as_str().unwrap_or("");
    let what = match l.review["plan"].is_string() {
        true => "a review of a plan",
        false => "a review of a change",
    };
    // Too long for a message: all of them in a file it reads, never a cut list judged clean.
    let candidates = match said.len() > 24 << 10 {
        false => said.trim().to_string(),
        true => {
            let key = l.review["key"].as_str().unwrap_or(find);
            let file = data.join("reviews").join(format!("{key}.candidates.md"));
            let _ = fs::create_dir_all(data.join("reviews"));
            if let Err(e) = fs::write(&file, &said) {
                return Err(refuse(&format!("its candidates couldn't be saved: {e}")));
            }
            format!(
                "They are longer than a message: read all of {} first.",
                file.display()
            )
        }
    };
    let brief = format!(
        "Verify {what}'s candidate findings. {task}\n\nThe candidates, as its reviewer gave them:\n\n{candidates}\n\n{CHECK}"
    );
    let authors = l.review["authors"].as_array().cloned().unwrap_or_default();
    let title = format!("{} · verifier", l.title);
    Ok(Plan {
        brief,
        title,
        base: l.review["at"].as_str().map(String::from),
        authors,
        mark,
    })
}

/// One kept finding or dropped candidate, as the verifier numbered it.
struct Said {
    n: u64,
    keep: bool,
    head: String,
    body: String,
}

fn parse(text: &str) -> Vec<Said> {
    let mut out: Vec<Said> = vec![];
    for line in text.lines() {
        let t = line.trim_start_matches('#').trim();
        let head = line.trim_start().starts_with('#').then(|| {
            let (n, rest) = t.split_once('.')?;
            let n = n.trim().parse::<u64>().ok()?;
            let rest = rest.trim_start().trim_start_matches('*');
            let keep = rest.starts_with("Keep");
            (keep || rest.starts_with("Drop")).then(|| {
                let rest = rest[4..]
                    .trim_start_matches([' ', '—', '-', '–', ':', '*'])
                    .trim();
                (n, keep, rest.to_string())
            })
        });
        match head.flatten() {
            Some((n, keep, head)) => out.push(Said {
                n,
                keep,
                head,
                body: String::new(),
            }),
            None if count(line, "findings:").is_some() => {}
            None => {
                if let Some(s) = out.last_mut() {
                    s.body += line;
                    s.body.push('\n');
                }
            }
        }
    }
    out
}

/// Where a finding is: its path and line, from "path:line — title".
fn place(head: &str) -> Option<(String, u64)> {
    let loc = head.split(['—', '–']).next()?.trim().trim_matches('`');
    let (path, line) = loc.rsplit_once(':')?;
    let line = line.split(['-', ',']).next()?.trim().parse().ok()?;
    Some((path.trim().to_string(), line))
}

/// The commit that introduced `path:line` in the reviewed checkout, by `git blame` at its head: its
/// short hash and subject, or "before this change" where it's the base's or older. A session's
/// review has no range: its reviewer's own worktree `own`, at the head it reviewed, where blame
/// can't tell the change's lines from older ones, so it names the line's last commit [D125].
fn commit(review: &Value, own: &Path, path: &str, line: u64) -> Option<String> {
    let spans = review["spans"].as_array().cloned().unwrap_or_default();
    let span = (spans.into_iter())
        .find(|s| {
            Path::new(s["at"].as_str().unwrap_or(""))
                .join(path)
                .exists()
        })
        .unwrap_or_else(|| json!({"at": own.display().to_string(), "head": "HEAD"}));
    let (at, head) = (span["at"].as_str()?, span["head"].as_str()?);
    let l = format!("{line},{line}");
    let blame = git(at, &["blame", "--porcelain", "-L", &l, head, "--", path])?;
    let sha = blame.split_whitespace().next()?.to_string();
    let base = span["base"].as_str().unwrap_or("");
    let old = !base.is_empty() && git(at, &["merge-base", "--is-ancestor", &sha, base]).is_some();
    if old {
        return Some(format!(
            "before this change (at its base {})",
            &base[..base.len().min(9)]
        ));
    }
    let subject = git(at, &["log", "-1", "--format=%s", &sha]).unwrap_or_default();
    let how = if base.is_empty() {
        "last changed in"
    } else {
        "introduced in"
    };
    Some(format!("{how} {} \"{subject}\"", &sha[..sha.len().min(9)]))
}

/// The batch from the verifier's answer `said` for the job `key` of reviewer record `review`:
/// the author's text, the count kept, the candidates seen, and the receipt of those dropped.
pub(super) struct Batch {
    pub text: String,
    /// None where its answer isn't in its form: never read as clean.
    pub kept: Option<u64>,
    pub seen: u64,
    pub receipt: String,
}

pub(super) fn batch(key: &str, review: &Value, own: &Path, said: &str) -> Batch {
    let all = parse(said);
    // Not in its form, or only partly (no closing count, as when it stopped midway, or one that
    // isn't what was read): its words as they are, its count only where it said one and none was
    // misread.
    let read = all.iter().filter(|s| s.keep).count() as u64;
    let said_n = count(said, "findings:");
    if all.is_empty() || said_n != Some(read) {
        let kept = said_n.filter(|_| all.is_empty());
        let text = if kept == Some(0) {
            String::new()
        } else {
            said.trim().to_string()
        };
        return Batch {
            text,
            kept,
            seen: kept.unwrap_or(0),
            receipt: String::new(),
        };
    }
    // Kept ones numbered 1 to N in order, as Overnight's `--fixed "<n>: …"` counts them; the id
    // keeps the job's key, so it's the same wherever it's quoted.
    let short = &key[..key.len().min(6)];
    let mut text = String::new();
    for (i, s) in all.iter().filter(|s| s.keep).enumerate() {
        let id = format!("{short}-{}", i + 1);
        // A plan has no commits yet: its findings name none, never the line's older commit.
        let named = match review["plan"].is_string() {
            true => String::new(),
            false => {
                let at = place(&s.head);
                let named = (at.as_ref())
                    .and_then(|(p, l)| commit(review, own, p, *l))
                    .unwrap_or_else(|| "its commit couldn't be named".into());
                format!(" · {named}")
            }
        };
        text += &format!("### {id} · {}{named}\n{}\n", s.head, s.body.trim());
    }
    let dropped: Vec<String> = (all.iter().filter(|s| !s.keep))
        .map(|s| format!("- candidate {}: {}", s.n, s.head))
        .collect();
    let receipt = match dropped.len() {
        0 => String::new(),
        n => format!("Dropped by its verifier ({n}):\n{}\n", dropped.join("\n")),
    };
    Batch {
        text: text.trim_end().to_string(),
        kept: Some(read),
        seen: all.len() as u64,
        receipt,
    }
}
