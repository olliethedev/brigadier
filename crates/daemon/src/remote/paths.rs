//! What names a Mac path (remote design §4.1 "The parts rule" and "Paths outside the project";
//! D57): a message's parts, the folders the phone's file browser lists (`browse`), and power (e)'s
//! check of any path outside the project, which is signed only as its own resolved form
//! [beat-competitors D51]. With the power off, nothing about such a path is read or said.

use super::allow::{Ctx, Fail, REFUSED, json_of, plain};
use super::{devices, fresh, powers};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};

/// Power (e)'s path named other than as its resolved form; the answer carries that form.
pub(super) const NOT_CANONICAL: &str = "not_canonical";
/// Proposed: the most entries one `browse` lists.
const ENTRIES: usize = 2000;

/// `path` resolved with its links followed, power (e) on (checked before the path is touched), and
/// never in the data folder but for `own` (the session's checkout): the Mac's drafts, the devices'
/// records and its pairing keys are there.
fn resolve(cx: &Ctx, path: &Path, own: Option<PathBuf>) -> Result<PathBuf, Fail> {
    let device = devices::find(cx.data, cx.device).ok_or(REFUSED)?;
    if !powers::on(&device, "paths") {
        return Err(fresh::OFF);
    }
    let real = brigadier_frames::canonical(path).map_err(|_| REFUSED)?;
    let data = brigadier_frames::canonical(cx.data).map_err(|_| REFUSED)?;
    if real.starts_with(&data) && !own.is_some_and(|c| real.starts_with(c)) {
        return Err(REFUSED);
    }
    Ok(real)
}

/// Power (e)'s path in a command: absolute, as the CLI takes it (`attach::named`), and its own
/// resolved form. One that isn't is answered with that form, which the phone can't work out, to
/// show and sign; the answer grants nothing.
pub(super) fn outside(cx: &Ctx, path: &str, own: Option<PathBuf>) -> Result<(), Fail> {
    if !path.starts_with('/') {
        return Err(REFUSED);
    }
    let real = resolve(cx, Path::new(path), own)?;
    if real != Path::new(path) {
        cx.resolved.set(Some(real.to_str().ok_or(REFUSED)?.into()));
        return Err(NOT_CANONICAL);
    }
    Ok(())
}

/// `--parts`: plain text, mentions of a visible chat, a note, a worker of `session`, a tab or a
/// plugin, a file or folder in its checkout, images and pastes by attachment id, command chips.
/// True when a file or folder is named outside the checkout: power (e), by its resolved path.
pub(super) fn parts(cx: &Ctx, session: Option<&str>, raw: &str) -> Result<bool, Fail> {
    let parts = json_of(raw)?;
    let mut wide = false;
    if parts.is_null() {
        return Ok(wide);
    }
    for part in parts["parts"].as_array().into_iter().flatten() {
        let id = part["id"].as_str().unwrap_or("");
        match (part["kind"].as_str(), part["type"].as_str()) {
            (None, _) if part.is_string() => {}
            (Some("mention"), Some("chat")) => drop(cx.visible(id)?),
            (Some("mention"), Some("worker")) => cx.worker_of(id, session.ok_or(REFUSED)?)?,
            // A note's file that leads out of its folder is a path outside: power (e), never echoed.
            (Some("mention"), Some("note")) => {
                wide |= !brigadier_core::message::notes::unlinked(cx.data, id)
            }
            (Some("mention"), Some("tab" | "plugin")) => {}
            // A path in the session's checkout, as its `@` menu gives it: the agent's own folder.
            (Some("mention"), Some("file" | "folder")) if part["label"] == id => {
                if super::rows::inside(id).is_err() {
                    outside(cx, id, None)?;
                    wide = true;
                }
            }
            (Some("image" | "paste"), _) => plain(part["attachmentId"].as_str().ok_or(REFUSED)?)?,
            (Some("command"), _) => {}
            _ => return Err(REFUSED),
        }
    }
    for id in parts["attachmentIds"].as_array().into_iter().flatten() {
        plain(id.as_str().ok_or(REFUSED)?)?;
    }
    Ok(wide)
}

/// Whether a kept command (a device's book's, run again by `draft … retry`) names a Mac path: a
/// chat's folder, a file attached by its path, or a part outside the checkout, checked as at first.
pub(super) fn kept(cx: &Ctx, session: &str, op: &[String]) -> Result<bool, Fail> {
    let mut wide = false;
    for (at, word) in op.iter().enumerate() {
        match word.as_str() {
            // Its path checked again as at first: a folder may be a link by now.
            "--cwd" | "--path" => {
                outside(cx, op.get(at + 1).ok_or(REFUSED)?, None)?;
                wide = true;
            }
            "--parts" => wide |= parts(cx, Some(session), op.get(at + 1).ok_or(REFUSED)?)?,
            _ => {}
        }
    }
    Ok(wide)
}

/// `side <src> <new> [--parts P]`: refused if the parts carry a Mac path or the Mac's files, the
/// phone's own or those already logged for `new`, which a replay runs in their place unshown. The
/// intent checked goes on as `--kept`: the CLI runs only that one, under its lock.
pub(super) fn side(cx: &Ctx, args: &mut Vec<String>, given: Option<&str>) -> Result<(), Fail> {
    let (src, new) = (args[1].clone(), args[2].clone());
    let intent = brigadier::side_kept(cx.data, &src, &new).map_err(|_| REFUSED)?;
    // A start that fails deletes its target: with none logged, never a session already there.
    if intent.is_none() && brigadier_core::session_dir(cx.data, &new).exists() {
        return Err(REFUSED);
    }
    // An object or none: a message's parts get its files set.
    let bad = |p: &str| -> Result<bool, Fail> {
        let shape = json_of(p).is_ok_and(|v| v.is_null() || v.is_object());
        Ok(!shape || parts(cx, Some(&src), p)? || has_files(p)?)
    };
    let kept = intent.as_ref().map(|i| i["parts"].to_string());
    // Any answer about a logged part is a plain refusal: its path's resolved form is never said.
    if given.map(bad).transpose()? == Some(true) || kept.is_some_and(|p| bad(&p) != Ok(false)) {
        return Err(REFUSED);
    }
    args.extend(["--kept".into(), json!(intent).to_string()]);
    Ok(())
}

/// Whether `--parts` carries files: taken from the Mac's own draft by a command with no slot.
pub(super) fn has_files(raw: &str) -> Result<bool, Fail> {
    let p = json_of(raw)?;
    // Any part's `attachmentId` or note `kept` is taken as a file (`message::ids`, `notes::kept`).
    Ok(p["attachmentIds"].as_array().is_some_and(|a| !a.is_empty())
        || (p["parts"].as_array().into_iter().flatten()).any(|x| {
            matches!(x["kind"].as_str(), Some("image" | "paste"))
                || !x["attachmentId"].is_null()
                || !x["kept"].is_null()
        }))
}

/// `browse {path}`: a Mac folder's entries for the phone's file browser, power (e) on: `~`, `~/…`
/// or an absolute path, listed as resolved. Hidden ones left out, as Finder's; each entry's `path`
/// its own resolved form (a link's, where it leads), so a pick is signed as it is.
// shortcut: read under the remote's lock, as `attachment`'s pieces; move to a thread if a slow disk holds it up.
pub(super) fn browse(cx: &Ctx, req: &Value) -> Value {
    let allowed = ["id", "op", "path"];
    let fields = req.as_object().into_iter().flat_map(|m| m.keys());
    let home = std::env::home_dir().unwrap_or_default();
    let asked = match req["path"].as_str() {
        _ if fields.into_iter().any(|k| !allowed.contains(&k.as_str())) => None,
        Some("~") => Some(home),
        Some(p) if p.starts_with("~/") => Some(home.join(&p[2..])),
        Some(p) if p.starts_with('/') => Some(p.into()),
        _ => None,
    };
    let dir = match asked.ok_or(REFUSED).and_then(|p| resolve(cx, &p, None)) {
        Ok(dir) => dir,
        Err(why) => return json!({"ok": false, "error": why}),
    };
    let read = match std::fs::read_dir(&dir) {
        Ok(read) => read,
        Err(e) => return json!({"ok": false, "error": e.to_string()}),
    };
    let data = brigadier_frames::canonical(cx.data).unwrap_or_else(|_| cx.data.into());
    let mut entries: Vec<(bool, String, PathBuf)> = vec![];
    let mut cut = false;
    for (n, entry) in read.flatten().enumerate() {
        if n == ENTRIES * 4 {
            cut = true;
            break;
        }
        // One not in UTF-8 can't go in the answer, by its name or its path.
        let Some(name) = entry.file_name().to_str().map(String::from) else {
            continue;
        };
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        // A link where it leads, or left out when that's nowhere.
        let path = match kind.is_symlink() {
            true => brigadier_frames::canonical(entry.path()).ok(),
            false => Some(entry.path()),
        };
        // A link into the data folder is left out, as the folder itself is.
        // One not in UTF-8 can't go in the answer.
        let path = path
            .filter(|p| !name.starts_with('.') && !p.starts_with(&data) && p.to_str().is_some());
        if let Some(path) = path {
            entries.push((!path.is_dir(), name, path));
        }
    }
    entries.sort_by_key(|(file, name, _)| (*file, name.to_lowercase()));
    let truncated = cut || entries.len() > ENTRIES;
    entries.truncate(ENTRIES);
    let shown: Vec<Value> = (entries.iter())
        .map(|(file, name, path)| json!({"name": name, "folder": !file, "path": path}))
        .collect();
    let up = dir.parent().and_then(Path::to_str).map(String::from);
    let path = dir.display().to_string();
    powers::log(
        cx.data,
        cx.device,
        "paths",
        &["browse".into(), path.clone()],
    );
    json!({"ok": true, "path": path, "up": up, "entries": shown, "truncated": truncated})
}
