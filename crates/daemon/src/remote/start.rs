//! `start` from the phone (remote design §4.1): in a project, where the daemon picks the worktree
//! unless the checkout or one of its worktrees is asked for, or a chat with no project in a folder
//! of the Mac's or of its own. Signed, with each power it uses on [D50].

use super::allow::{Ctx, Fail, Flags, REFUSED, json_of, number, plain, words};
use super::fresh::{self, Need};
use super::paths::{outside, parts};
use super::rows::{branches, reference};
use std::path::Path;

/// The phone's draft is its own Home book (`--slot`, lane D), which needs `--draft` and `--cid`.
pub(super) fn start(
    cx: &Ctx,
    args: &[String],
    need: &mut Option<Need>,
    slot: &mut bool,
) -> Result<(), Fail> {
    let a = |i: usize| args.get(i).map(String::as_str).ok_or(REFUSED);
    let rest = |from: usize| args.get(from..).unwrap_or(&[]);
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
    Ok(())
}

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
