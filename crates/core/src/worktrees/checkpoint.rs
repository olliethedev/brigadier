//! A free's checkpoint [D180]: the worktree's changes, those in repositories it holds too, committed
//! to its branch.

use super::{Owned, branch, err, git, inner};
use brigadier_frames::procs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};
use std::{fs, io, thread};

/// The longest a checkpoint's `git add` may take: on Windows each changed file it stores is a new
/// object file, some 5 ms each, so 30k changed files take minutes [D32].
const ADD_SECS: u64 = 900;

/// How long a worktree's git may take: an add `ADD_SECS`, any other `GIT_SECS`.
pub(super) fn secs(args: &[&str]) -> u64 {
    match args.first() {
        Some(&"add") => ADD_SECS,
        _ => super::GIT_SECS,
    }
}

/// Waits out the git a daemon killed mid-checkpoint left at work in `dir`'s worktree, so the
/// archive it cut short goes on rather than failing on its index lock [D32]. A git alive that
/// started before the lock in this worktree, by `-C` (ours, see `command`) or its folder (the
/// user's, another agent's), may hold it; with none, the lock is a killed one's, and goes. One
/// held past `ADD_SECS` fails the archive, said plainly for its toast [D33].
pub fn index_settled(dir: &Path) -> io::Result<()> {
    let Some((lock, path)) = (super::read(dir).ok().flatten())
        .and_then(|o| Some((Path::new(&o.admin?).join("index.lock"), o.path?)))
    else {
        return Ok(());
    };
    // As `procs::cwd` resolves a process's folder.
    let path = brigadier_frames::canonical(&path).unwrap_or(path.into());
    let inside = |pid: i32, argv: Vec<String>| {
        let mut to = (argv.windows(2).filter(|w| w[0] == "-C")).map(|w| PathBuf::from(&w[1]));
        match (to.next_back(), procs::cwd(pid)) {
            // Its own watcher never writes the index, and lives as long as the worktree.
            _ if argv.iter().any(|a| a == "fsmonitor--daemon") => false,
            (Some(to), _) if to.is_absolute() => to.starts_with(&path),
            (to, Some(cwd)) => cwd.join(to.unwrap_or_default()).starts_with(&path),
            // A folder that can't be read (another user's git) may be this one.
            (_, None) => true,
        }
    };
    let holds = |p: &procs::Proc, age: Duration| {
        let git =
            procs::exe(p.pid).is_some_and(|e| procs::program_name(&e.to_string_lossy()) == "git");
        // A second's slack for the clocks the two times come from.
        git && procs::age_us(p.start_us) + 1_000_000 >= age.as_micros() as u64
            && procs::args(p.pid).is_some_and(|(argv, _)| inside(p.pid, argv))
    };
    // One check more than seconds waited: a git that ended in the last one lets its lock go.
    for _ in 0..=ADD_SECS {
        let Some(age) = (fs::metadata(&lock).and_then(|m| m.modified()).ok())
            .and_then(|m| SystemTime::now().duration_since(m).ok())
        else {
            return Ok(());
        };
        if !procs::all().iter().any(|p| holds(p, age)) {
            let _ = fs::remove_file(&lock);
            return Ok(());
        }
        thread::sleep(Duration::from_secs(1));
    }
    err(format!(
        "it waited {} minutes for a git command still running in its folder; try again when that finishes.",
        ADD_SECS / 60
    ))
}

/// Commits what changed in `path`, `owned`'s worktree; on another branch or none, nothing, and why
/// if it has changes or commits on no branch. Clean there, it has nothing to keep: its commits stay.
pub(super) fn commit(owned: &Owned, path: &Path) -> io::Result<()> {
    // None: a detached HEAD.
    let branch = branch::at(path).ok();
    let held = inner::held(path)?;
    if branch.as_ref() != owned.branch.as_ref() {
        let on = branch.unwrap_or_else(|| "a detached HEAD".into());
        let status = ["status", "--porcelain", "-z", "--untracked-files=all", "--"].into_iter();
        let status: Vec<&str> = status.chain(held.iter().map(String::as_str)).collect();
        if !git(path, &status)?.is_empty() {
            return err(format!(
                "The worktree is on {on} with uncommitted changes; commit them or switch back first."
            ));
        }
        // Detached, its commits on no branch would go with the worktree.
        let loose = [
            "rev-list",
            "-n1",
            "HEAD",
            "--not",
            "--branches",
            "--tags",
            "--remotes",
        ];
        if !git(path, &loose)?.is_empty() {
            return err(format!(
                "The worktree is on {on} with commits on no branch; branch them or switch back first."
            ));
        }
        return Ok(());
    }
    let add = ["add", "-A", "--"].into_iter();
    git(
        path,
        &add.chain(held.iter().map(String::as_str))
            .collect::<Vec<_>>(),
    )?;
    if !git(path, &["diff", "--cached", "--name-only", "-z"])?.is_empty() {
        git(
            path,
            &[
                "commit",
                "--quiet",
                "--no-verify",
                "-m",
                "Brigadier checkpoint",
            ],
        )?;
    }
    Ok(())
}
