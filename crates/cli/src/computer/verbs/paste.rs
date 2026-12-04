//! `paste <path>`: a file handed to the window read through its app's Edit › Paste, found by its
//! ⌘V in any language, the way Finder's Copy would leave it; the user's clipboard is kept and put
//! back after [D145]. `open <app> <path>` only suits an app that opens that file type: Telegram
//! put an alert in front of the user for a PDF, and a lead then wrote its own script that replaced
//! the user's clipboard (w98's audit of a chat). And why a menu item wasn't pressed.

#[cfg(not(windows))]
use super::act::wait_for_user;
#[cfg(not(windows))]
use super::apps::blocked_path;
#[cfg(not(windows))]
use super::open::{own, press};
use super::{Sess, Words, refuse};
use serde_json::Value;
#[cfg(not(windows))]
use serde_json::json;
use std::path::Path;

#[cfg(not(windows))]
pub(super) fn paste(
    data: &Path,
    me: &str,
    s: &mut Sess,
    w: &Words,
    here: &dyn Fn() -> bool,
) -> Result<String, Value> {
    let path = w.rest.join(" ");
    let path = match path.strip_prefix('~') {
        Some(rest) => format!("{}{rest}", std::env::var("HOME").unwrap_or_default()),
        None => path,
    };
    if !path.starts_with('/') || !Path::new(&path).exists() {
        return Err(refuse(
            "`brigadier computer paste` takes a file's whole path, after a click in the field it goes to: paste ~/Documents/report.pdf",
        ));
    }
    blocked_path(data, Path::new(&path), None)?;
    // Every wait comes before the clipboard is replaced, none while it is.
    wait_for_user(data, s, here)?;
    let mut again = |s: &mut Sess| once(data, me, s, &path, w, here);
    match again(s) {
        // Greyed while its app is behind (an app never in front greys Paste for good, measured:
        // TextEdit), or bound for another of its windows [D156]: the user's clipboard is back
        // already, and goes again only once it's in front.
        Err(no)
            if no["error"].as_str().is_some_and(|e| {
                e.contains("greyed out now.") || e.contains("so nothing was pressed.")
            }) =>
        {
            super::front::menu(data, me, s, no, here, &mut again)
        }
        done => done,
    }
}

/// The file on the clipboard, Edit › Paste in the window read, the user's clipboard back.
#[cfg(not(windows))]
fn once(
    data: &Path,
    me: &str,
    s: &mut Sess,
    path: &str,
    w: &Words,
    here: &dyn Fn() -> bool,
) -> Result<String, Value> {
    let done = own(data, "clip", json!({"put": path}), here).and_then(|_| {
        let keys = json!({"keys": ["cmd", "v"]});
        super::front::no_lane(|| press(data, me, s, keys, ("", Value::Null), w, here))
    });
    // Always, a stopped call too: the user's clipboard is theirs.
    let back = own(data, "clip", json!({}), &|| true);
    let after = match back.as_ref().map(|b| b["restored"].as_str().unwrap_or("")) {
        Ok("yes") => "The user's clipboard was put back as it was.",
        Ok("changed") => "The clipboard changed during the paste, so it was left as it is now.",
        Ok(_) => "",
        Err(_) => "The user's clipboard couldn't be put back: tell the user.",
    };
    match done {
        Ok(text) => Ok(format!("{text}\n{after}").trim_end().to_string()),
        Err(no) if after.is_empty() => Err(no),
        Err(no) => Err(refuse(&format!(
            "{} {after}",
            no["error"].as_str().unwrap_or("Not pasted.")
        ))),
    }
}

#[cfg(windows)]
pub(super) fn paste(
    _: &Path,
    _: &str,
    _: &mut Sess,
    _: &Words,
    _: &dyn Fn() -> bool,
) -> Result<String, Value> {
    Err(refuse(
        "`brigadier computer paste` is on macOS only for now: use the app's own attach button.",
    ))
}

/// Why a menu item wasn't pressed: the app would send it to another window than the one read
/// [C79], one the app couldn't make its main window from the background, or the app's in front
/// with the user's window key [D145]. The words are proposed.
pub(super) fn elsewhere(
    data: &Path,
    s: &Sess,
    item: &str,
    to: &Value,
    here: &dyn Fn() -> bool,
) -> String {
    let (app, id) = (&s.app, to["window"].as_u64().unwrap_or(0));
    if id == 0 {
        return format!(
            "{item}: I can't tell which of {app}'s windows would get it, so nothing was pressed. Read the window again, or ask the user."
        );
    }
    let key = to["key"].as_str().unwrap_or("");
    // Keys go to the window read, except in Chromium and Electron, where none are sent [D909].
    let keys = match key.is_empty() || super::window::chromium(data, s.pid, here) {
        true => String::new(),
        false => format!(
            " Or press its key, {key}, in the window you read (`brigadier computer key`), then read to check it took."
        ),
    };
    let why = match to["front"] == true {
        true => format!(
            "{app} is in front, where making the window you read its main one would move the user's own"
        ),
        false => format!("{app} didn't make the window you read its main one from the background"),
    };
    format!(
        "{item} would go to {app}'s window \"{}\" (--window {id}), not the one you read: {why}, so nothing was pressed. Read that window first if you mean it (`brigadier computer read {app} --window {id}`), or ask the user.{keys}",
        to["title"].as_str().unwrap_or("")
    )
}
