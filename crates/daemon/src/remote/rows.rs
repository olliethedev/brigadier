//! The allowlist's rows that start or fork an agent, attach files, read a checkout's diffs, files or
//! a project's branches, set a session's model, archive, rename or delete a session as
//! the desktop's sidebar does, add and drop the Review tab's comments, or add a project (remote design
//! §4.1, with msgs/w40-outline.md §R2's `source` rows) [beat-competitors D51]. A start, a side session,
//! a creating fork and a delete (it removes a worktree) need a fresh signature (§4.2); a path outside
//! the project (an image, a file, a chat's folder, a project's) is power (e).

use super::allow::{Ctx, Fail, Flags, REFUSED, draft_target, ids, json_of, number, plain, words};
use super::fresh::{self, Need};
use super::paths::{outside, parts};
use super::{devices, powers};
use brigadier_core::git::{self, Target, files};
use brigadier_core::{projects, worktrees};
use serde_json::{Map, Value, json};
use std::collections::{HashMap, HashSet};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};

/// `MAX_BYTES` (`crates/core/src/message.rs`): the most one file may be, as base64.
pub(super) const MAX_B64: usize = (10 << 20) / 3 * 4 + 4;

/// A branch or ref name: what git allows, never a flag or a way up.
fn reference(r: &str) -> Result<(), Fail> {
    let ok = |c: char| c.is_ascii_alphanumeric() || "._/-".contains(c);
    (!r.is_empty() && !r.starts_with('-') && !r.contains("..") && r.chars().all(ok))
        .then_some(())
        .ok_or(REFUSED)
}

/// A path inside a checkout, as its repository names it: relative, never going up.
pub(super) fn inside(path: &str) -> Result<(), Fail> {
    let p = Path::new(path);
    let down = p
        .components()
        .all(|c| matches!(c, Component::Normal(_) | Component::CurDir));
    (!path.is_empty() && !path.starts_with('~') && !path.starts_with("--") && down)
        .then_some(())
        .ok_or(REFUSED)
}

/// A diff comment as the Review tab makes one (`app/shared/chips.ts` `Chip`), its own fields and
/// nothing else: the Mac's composer shows and quotes it, so a malformed one is never kept.
fn comment(raw: &str) -> Result<(), Fail> {
    let chip = json_of(raw)?;
    let c = &chip["comment"];
    let only = |v: &serde_json::Value, keys: &[&str]| {
        (v.as_object())
            .is_some_and(|o| o.len() == keys.len() && keys.iter().all(|k| o.contains_key(*k)))
    };
    let line = |k: &str| c[k].as_u64().filter(|n| *n > 0).ok_or(REFUSED);
    let ok = only(&chip, &["kind", "id", "on", "comment"])
        && only(
            c,
            &["id", "path", "side", "start", "end", "excerpt", "text"],
        )
        && chip["kind"] == "comment"
        && chip["on"] == "review"
        && chip["id"] == c["id"]
        && matches!(c["side"].as_str(), Some("additions" | "deletions"))
        && line("start")? <= line("end")?
        && c["excerpt"].is_string()
        && c["text"].as_str().is_some_and(|t| !t.trim().is_empty());
    if !ok {
        return Err(REFUSED);
    }
    plain(c["id"].as_str().ok_or(REFUSED)?)?;
    inside(c["path"].as_str().ok_or(REFUSED)?)
}

/// `paths {owner, paths}` (D81): which of an answer's words are the session's files and folders, for
/// the desktop's chips [D251]. A path outside its checkout (whole, `~`, or one leading out of it) is
/// asked only with power (e) on; else dropped here, unasked. Each asked once, no git here: this runs
/// under the remote's lock.
pub(super) fn paths(
    cx: &Ctx,
    req: &Value,
    out: &mut Map<String, Value>,
) -> Result<&'static [&'static str], Fail> {
    let owner = req["owner"].as_str().ok_or(REFUSED)?;
    cx.visible(owner)?;
    let asked = (req["paths"].as_array().filter(|l| l.len() <= 200)).ok_or(REFUSED)?;
    let wide = devices::find(cx.data, cx.device).is_some_and(|d| powers::on(&d, "paths"));
    let mut kept = std::collections::BTreeSet::new();
    for p in asked {
        let p = p.as_str().ok_or(REFUSED)?;
        if wide || inside(p).is_ok() {
            kept.insert(p);
        }
    }
    out.insert("paths".into(), Value::from_iter(kept));
    out.insert("phone".into(), true.into());
    Ok(&["paths", "owner"])
}

/// Proposed: how long a phone's `paths` reuses its checkout's listing.
const LISTING: Duration = Duration::from_secs(3);

type Listing = Arc<Vec<(u8, String, bool)>>;
/// Each checkout's listing for the phones' `paths`, by its root, and when it was listed.
static LISTED: LazyLock<Mutex<HashMap<PathBuf, (Instant, Listing)>>> =
    LazyLock::new(Mutex::default);
/// The devices with a `paths` lookup running, until its thread ends: a closed stream frees nothing.
static LOOKING: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(Mutex::default);

/// A phone's `paths`, on its lookup's thread, one at a time per device [D115]. Its power is read
/// once any wait for the checkout's lock is over: off, the answer is git's listing alone (file
/// names, folders, a bare name's one match) and no path is read, a link in it a hit by its name.
pub(crate) fn lookup(data: &Path, device: &str, req: &Value) -> Value {
    struct Held(String);
    impl Drop for Held {
        fn drop(&mut self) {
            LOOKING.lock().unwrap().remove(&self.0);
        }
    }
    if !LOOKING.lock().unwrap().insert(device.into()) {
        return json!({"ok": false, "error": "busy"});
    }
    let _held = Held(device.into());
    let target = Target::Session(req["owner"].as_str().unwrap_or(""));
    let checkout = git::files_of(data, &target).ok();
    let listed = checkout.as_ref().and_then(listing);
    let wide = devices::find(data, device).is_some_and(|d| powers::on(&d, "paths"));
    let listed = listed.as_ref().map(|l| l.as_slice());
    let mut reply = brigadier::mention::paths_in(data, req, checkout.as_ref(), listed, !wide);
    reply["listed"] = (!wide).into();
    reply
}

/// `checkout`'s listing, as the `@` menu's, listed again once `LISTING` old.
fn listing(checkout: &git::Checkout) -> Option<Listing> {
    let mut kept = LISTED.lock().unwrap();
    kept.retain(|_, (at, _)| at.elapsed() < LISTING);
    if let Some((_, listed)) = kept.get(&checkout.root) {
        return Some(listed.clone());
    }
    drop(kept);
    let listed = Arc::new(files::mention(checkout, "", &AtomicBool::new(false)).ok()?);
    let fresh = (Instant::now(), listed.clone());
    LISTED.lock().unwrap().insert(checkout.root.clone(), fresh);
    Some(listed)
}

/// A `paths` reply as the phone gets it: no hit's Mac path (`at`); with power (e) off now, only a
/// listing-only lookup's hits (`listed`), none read on disk here [D81, D115].
pub(super) fn found(data: &Path, device: &str, frame: &mut Value) {
    let wide = devices::find(data, device).is_some_and(|d| powers::on(&d, "paths"));
    let listed = (frame.as_object_mut()).and_then(|f| f.remove("listed")) == Some(true.into());
    let Some(found) = frame.get_mut("found").and_then(Value::as_object_mut) else {
        return;
    };
    found.retain(|_, hit| {
        let at = (hit.as_object_mut()).and_then(|h| h.remove("at"));
        if !wide {
            return listed;
        }
        let at = at.as_ref().and_then(Value::as_str).unwrap_or("");
        let root = at.strip_suffix(hit["path"].as_str().unwrap_or("-"));
        let real = |p: &str| std::fs::canonicalize(p).ok();
        if (root.and_then(real).zip(real(at))).is_some_and(|(r, a)| !a.starts_with(r)) {
            hit["outside"] = true.into();
        }
        true
    });
}

fn folder_chat(cx: &Ctx, id: &str) -> bool {
    brigadier_core::load(cx.data, id).is_ok_and(|s| brigadier_core::folder::chat(&s))
}

/// A known project's local branches, read as `projects branches` reads them.
fn branches(cx: &Ctx, p: &str) -> Result<serde_json::Value, Fail> {
    cx.project(p)?;
    let folder = projects::get(cx.data, p).map_err(|_| REFUSED)?.folder;
    worktrees::branches(cx.data, Path::new(&folder)).map_err(|_| REFUSED)
}

/// A kept start as Home's book holds it (`--home <draft>`, its draft not): as the phone sends one,
/// the adopt's `--draft` its own, for the start row to check.
pub(super) fn booked(
    mut op: Vec<String>,
    home: &str,
    draft: Option<&str>,
) -> Result<Vec<String>, Fail> {
    let at = (op.iter().skip(2).position(|x| x == "--home")).ok_or(REFUSED)? + 2;
    if op.get(at + 1).map(String::as_str) != Some(home) {
        return Err(REFUSED);
    }
    op.drain(at..at + 2);
    op.extend(["--draft".into(), draft.ok_or(REFUSED)?.into()]);
    Ok(op)
}

pub(super) fn row(
    cx: &Ctx,
    args: &mut Vec<String>,
    need: &mut Option<Need>,
    slot: &mut bool,
) -> Result<(), Fail> {
    let a = |i: usize| args.get(i).map(String::as_str).ok_or(REFUSED);
    let n = args.len();
    let rest = |from: usize| args.get(from..).unwrap_or(&[]);
    match a(0)? {
        // Start in a project: the daemon picks the worktree and the project's level; the phone's
        // draft is its own Home book (`--slot`, lane D), which needs `--draft` and `--cid`.
        "start" => {
            plain(a(1)?)?;
            let f = Flags::parse(rest(2), &START)?;
            // Or a chat with no project in a Mac folder (D388): power (e), the folder as resolved,
            // looked at only once the power is known on; or in a folder of its own [D26].
            // `--local`: the project's checkout, or with `--cwd` one of its own worktrees [D50].
            let local = f.has("--local");
            if local && f.has("--base") {
                return Err(REFUSED);
            }
            let folder = match (f.get("--project"), f.get("--cwd"), f.has("--scratch")) {
                (Some(p), None, false) => cx.project(p).map(|_| false)?,
                (Some(p), Some(c), false) if local => {
                    let repo = branches(cx, p)?;
                    let listed = repo["worktrees"].as_array();
                    (listed.is_some_and(|l| l.iter().any(|w| w["path"] == c)))
                        .then_some(false)
                        .ok_or(REFUSED)?
                }
                (None, Some(c), false) if !f.has("--base") && !local => {
                    outside(cx, c, None)?;
                    Path::new(c).is_dir().then_some(true).ok_or(REFUSED)?
                }
                (None, None, true) if !f.has("--base") && !local => false,
                _ => return Err(REFUSED),
            };
            plain(f.get("--cid").ok_or(REFUSED)?)?;
            json_of(f.get("--draft").ok_or(REFUSED)?)?;
            f.get("--draft-rev").map(number).transpose()?;
            words(f.get("--text").unwrap_or(""))?;
            f.get("--backend").map(plain).transpose()?;
            f.get("--model").map(reference).transpose()?;
            f.get("--effort").map(plain).transpose()?;
            // A plain ref (never an option, whatever git lets a branch be called) that the
            // project's own branch list holds, as the desktop's pick offers.
            if let Some(b) = f.get("--base") {
                reference(b)?;
                let repo = branches(cx, f.get("--project").ok_or(REFUSED)?)?;
                if !repo["branches"]
                    .as_array()
                    .is_some_and(|l| l.iter().any(|x| x == b))
                {
                    return Err(REFUSED);
                }
            }
            let parts = f.get("--parts").map(|p| parts(cx, None, p)).transpose()?;
            // Each power the start uses, as the same change on a session needs it [D50].
            let level = f.get("--level").map(|l| match l {
                "ask" | "auto" | "full" => Ok("level"),
                _ => Err(REFUSED),
            });
            let paths = (folder || parts == Some(true)).then_some("paths");
            let night = f.has("--overnight").then_some("overnight");
            let used = [paths, level.transpose()?, night].into_iter().flatten();
            *need = fresh::powers(used.collect(), args);
            *slot = true;
        }
        // Send as a new session; the replay form only on the user's tap. No slot: no files.
        "side" => {
            cx.visible(a(1)?)?;
            plain(a(2)?)?;
            *need = fresh::signed(args);
            let mut given = None;
            if n > 3 {
                let f = Flags::parse(rest(3), &SIDE)?;
                words(f.get("--text").ok_or(REFUSED)?)?;
                plain(f.get("--cid").ok_or(REFUSED)?)?;
                f.get("--qid").map(plain).transpose()?;
                given = f.get("--parts").map(String::from);
            }
            super::paths::side(cx, args, given.as_deref())?;
        }
        "fork" => {
            cx.visible(a(1)?)?;
            match a(2)? {
                "--check" if n == 4 => plain(a(3)?)?,
                // `--check` on the latest answer, a read too [beat-competitors D87].
                "--latest" if n == 3 => {}
                new => {
                    plain(new)?;
                    let f = Flags::parse(rest(3), &FORK)?;
                    plain(f.get("--at").ok_or(REFUSED)?)?;
                    let place = f.get("--where").unwrap_or("worktree");
                    if !matches!(place, "worktree" | "chat") {
                        return Err(REFUSED);
                    }
                    f.get("--fingerprint").map(plain).transpose()?;
                    match (f.get("--to"), f.get("--model")) {
                        (Some(b), Some(m)) => {
                            plain(b)?;
                            reference(m)?;
                        }
                        (None, None) if !f.has("--effort") && !f.has("--fast") => {}
                        _ => return Err(REFUSED),
                    }
                    f.get("--effort").map(plain).transpose()?;
                    *need = fresh::signed(args);
                }
            }
        }
        "attach" => {
            // Home's files are the device's for every project: the CLI takes only bare `@home`.
            let owner = a(1)?;
            if owner.starts_with("@home:") {
                return Err(REFUSED);
            }
            draft_target(cx, owner)?;
            match (a(2)?, n) {
                ("add", _) => {
                    plain(a(3)?)?;
                    let name = a(4)?;
                    if name.contains(super::paths::CUTS) || name.starts_with('.') {
                        return Err(REFUSED);
                    }
                    words(name)?;
                    let f = Flags::parse(rest(5), &ATTACH)?;
                    f.get("--backend").map(plain).transpose()?;
                    f.get("--in").map(ids).transpose()?;
                    match (f.get("--data"), f.get("--path")) {
                        (Some(data), None) if data.len() <= MAX_B64 && !data.starts_with("--") => {}
                        // A plain file on the Mac (no device or pipe) by its path: power (e), as resolved.
                        (None, Some(path)) => {
                            outside(cx, path, None)?;
                            (std::fs::metadata(path).ok().filter(|m| m.is_file()))
                                .ok_or(REFUSED)?;
                            *need = fresh::power("paths", args);
                        }
                        _ => return Err(REFUSED),
                    }
                    *slot = true;
                }
                ("remove", 4) => {
                    plain(a(3)?)?;
                    *slot = true;
                }
                ("list", 3) => *slot = true,
                // An image in a reply: a file inside the checkout, links followed, as the CLI
                // finds it first; anything else only as its own canonical path, signed once
                // (power (e), step 1), so the CLI's search by name never reaches past it.
                ("view", 4) if !owner.starts_with('@') => {
                    let path = a(3)?;
                    let checkout = git::checkout(cx.data, &Target::Session(owner)).ok();
                    let found = (checkout.as_ref())
                        .and_then(|c| git::inside(c, path.trim_start_matches("./")).ok());
                    // The CLI reads `~/…` as the home folder before the checkout (`attach::named`).
                    if path.starts_with("~/") || !found.is_some_and(|at| at.is_file()) {
                        outside(cx, path, checkout.map(|c| c.root))?;
                        *need = fresh::power("paths", args);
                    }
                }
                _ => return Err(REFUSED),
            }
        }
        // Diffs, read only: a visible session or one of its repositories, never `--project`.
        "source" => {
            let target = a(1)?;
            // `<id>@<repo>`, as the CLI's `Target::session` splits it.
            let (session, repo) = target.split_once('@').unwrap_or((target, "x"));
            plain(repo)?;
            cx.visible(session)?;
            match (a(2)?, n) {
                ("status" | "truth" | "since", 3) => {}
                // The Files tree and its filename search, from git's listing alone (`--listed`: what
                // it ignores left out, D115). A folder chat's stay the Mac's: a repo it hasn't claimed
                // is the project's own folder.
                ("files", 3) | ("find", 4) if target == session && !folder_chat(cx, session) => {
                    args.get(3).map(|q| words(q)).transpose()?;
                    if n == 3 {
                        args.push("--listed".into());
                    }
                }
                ("review", 4) => reference(a(3)?)?,
                ("review-file", 5 | 6) if a(3)? != "last" => {
                    reference(a(3)?)?;
                    inside(a(4)?)?;
                    args.get(5).map(|r| reference(r)).transpose()?;
                }
                ("review-file", 7 | 8) if a(3)? == "last" => {
                    reference(a(4)?)?;
                    reference(a(5)?)?;
                    inside(a(6)?)?;
                    args.get(7).map(|r| reference(r)).transpose()?;
                }
                _ => return Err(REFUSED),
            }
        }
        // The CLI checks the agent is set up, and the model and effort against its list.
        "set" => {
            let row = cx.visible(a(1)?)?;
            let f = Flags::parse(rest(2), &SET)?;
            plain(f.get("--op").ok_or(REFUSED)?)?;
            if f.has("--now") {
                if f.found_len() != 2 {
                    return Err(REFUSED);
                }
            } else {
                let agent = f.get("--agent").ok_or(REFUSED)?;
                brigadier_core::adapters::get(agent).ok_or(REFUSED)?;
                reference(f.get("--model").ok_or(REFUSED)?)?;
                f.get("--effort").map(plain).transpose()?;
                // Another agent ("Switch to X?") signed; its own only while still its as it runs.
                match row["backend"] == agent {
                    true => args.push("--same".into()),
                    false => *need = fresh::signed(args),
                }
            }
        }
        // The new chat's branch pick and the icon the desktop shows [D27], read only.
        "projects" if n == 3 && matches!(a(1)?, "branches" | "icon") => cx.project(a(2)?)?,
        // Add project, as the desktop adds a folder: power (e), the folder as resolved.
        "projects" if n == 5 && a(1)? == "add" && a(3)? == "--id" => {
            plain(a(4)?)?;
            outside(cx, a(2)?, None)?;
            *need = fresh::power("paths", args);
        }
        // Archive, as the sidebar's (`sidebar/actions.ts`): its `--named` workers only narrow which
        // of its finished workers lose their ignored files.
        "archive" if n == 3 => {
            cx.visible(a(1)?)?;
            match a(2)?.strip_prefix("--named=") {
                Some("") => {}
                Some(named) => ids(named)?,
                None if a(2)? == "--check" => {}
                None => return Err(REFUSED),
            }
        }
        // Rust picks the branch's new name itself; `--branch` only pins the preview's (`-`: none).
        "rename" if n <= 5 => {
            cx.visible(a(1)?)?;
            words(a(2)?)?;
            match (args.get(3).map(String::as_str), args.get(4)) {
                (None, None) | (Some("--preview"), None) => {}
                (Some("--branch"), Some(b)) if b == "-" => {}
                (Some("--branch"), Some(b)) => reference(b)?,
                _ => return Err(REFUSED),
            }
        }
        // Delete's confirm reads whose workers it stops; the delete itself keeps the branch, as
        // the desktop's, and is signed afresh.
        "delete" if n == 3 && a(2)? == "--check" => drop(cx.visible(a(1)?)?),
        "delete" if n == 4 && a(2)? == "--branch" && a(3)? == "keep" => {
            cx.visible(a(1)?)?;
            *need = fresh::signed(args);
        }
        // What waits above the composer, and the Review tab's comments the desktop's panel/chips.ts
        // writes: one added, some dropped. The comment being written is the Mac's own (`draft`, one
        // a session), and a send takes its chips itself (`--chips`), so no `take` or `back`.
        "chips" => {
            cx.visible(a(1)?)?;
            match (args.get(2).map(String::as_str), n) {
                (None, _) => {}
                (Some("add"), 4) => comment(a(3)?)?,
                (Some("drop"), 4..) => rest(3).iter().try_for_each(|id| plain(id))?,
                _ => return Err(REFUSED),
            }
        }
        "note" => *need = super::notes::row(cx, args)?,
        // An instant command the agent lists: the CLI refuses any other name.
        "command" if n == 3 => {
            cx.visible(a(1)?)?;
            plain(a(2)?)?;
        }
        _ => return Err(REFUSED),
    }
    Ok(())
}

const ATTACH: [(&str, bool); 4] = [
    ("--backend", true),
    ("--in", true),
    ("--data", true),
    ("--path", true),
];
const START: [(&str, bool); 16] = [
    ("--project", true),
    ("--scratch", false),
    ("--cwd", true),
    ("--text", true),
    ("--cid", true),
    ("--backend", true),
    ("--model", true),
    ("--effort", true),
    ("--parts", true),
    ("--fast", false),
    ("--base", true),
    ("--draft", true),
    ("--draft-rev", true),
    ("--local", false),
    ("--level", true),
    ("--overnight", false),
];
const SIDE: [(&str, bool); 4] = [
    ("--text", true),
    ("--cid", true),
    ("--qid", true),
    ("--parts", true),
];
const FORK: [(&str, bool); 7] = [
    ("--at", true),
    ("--where", true),
    ("--fingerprint", true),
    ("--to", true),
    ("--model", true),
    ("--effort", true),
    ("--fast", false),
];
const SET: [(&str, bool); 6] = [
    ("--agent", true),
    ("--model", true),
    ("--effort", true),
    ("--fast", false),
    ("--op", true),
    ("--now", false),
];
