//! Brigadier's own check of a variant before it reads ready: the app loads its page with no tab,
//! hears its errors and takes its picture [mockup-rebuild D6, D14, flow 16–18]. A failed check goes
//! to the worker by itself; past `FIXES` the variant stays failed, with "Ask again". The frame's
//! state now (`live`) is the tab's, apart from the check.

use super::tab::none;
use super::*;
use brigadier_core::mockup::{Checked, FIXES, Live};
use std::collections::HashMap;

/// The checks under way, `<wid>/<round>/<letter>`, so a pass doesn't start one twice; true once
/// the variant was reported again meanwhile, so the check loads it again before it counts.
static CHECKING: LazyLock<Mutex<HashMap<String, bool>>> = LazyLock::new(Mutex::default);

/// The app's answer for `url`: whether it drew, its errors, and its picture's PNG; None when no
/// window of the app can check it now.
fn load(url: &str) -> Option<(bool, Vec<String>, Option<Vec<u8>>)> {
    let found = crate::browser::check(url);
    if found["result"] == "failed" {
        return None;
    }
    let errors = (found["errors"].as_array().into_iter().flatten())
        .filter_map(|e| e.as_str().map(String::from))
        .collect();
    let png = found["png"].as_str().and_then(brigadier_frames::unbase64);
    Some((found["ok"] == true, errors, png))
}

/// Checks worker `wid`'s variant `letter` of round `n`, reported at `url`, and keeps what it found:
/// the words for the worker back, None when it wasn't checked (no window, or reported again since).
pub(super) fn run(data: &Path, wid: &str, n: usize, letter: &str, url: &str) -> Option<String> {
    let key = format!("{wid}/{n}/{letter}");
    if let Some(again) = CHECKING.lock().unwrap().get_mut(&key) {
        *again = true;
        return None;
    }
    CHECKING.lock().unwrap().insert(key.clone(), false);
    let found = loop {
        let found = load(url);
        let mut checking = CHECKING.lock().unwrap();
        if !checking.get(&key).copied().unwrap_or(false) {
            checking.remove(&key);
            break found;
        }
        checking.insert(key.clone(), false);
    };
    let (ok, errors, png) = found?;
    let shot = png.and_then(|png| keep_png(data, wid, &format!("check-{n}"), letter, &png).ok());
    let _one = WRITING.lock().unwrap();
    let mut m = state(data, wid)?;
    let last = m.rounds.len();
    let v = (m.rounds.get_mut(n - 1)?.variants.iter_mut()).find(|v| v.letter == letter)?;
    if !v.pending || v.url.as_deref() != Some(url) {
        return None;
    }
    let at = brigadier_frames::log::now_ms();
    v.pending = false;
    v.tries += usize::from(!ok);
    v.checked = Some(Checked {
        ok,
        errors: errors.clone(),
        shot,
        at,
    });
    let (tries, over) = (v.tries, v.over());
    // The round all in, or its card up: the card is drawn again, offering only what passed now.
    let up = m.rounds[n - 1].asked == Some(true);
    if n == last && m.pick.is_none() && (m.all_in() || up) {
        if m.all_in() {
            m.news = at;
        }
        ready(data, wid, &mut m, last, false);
    }
    save(data, &mut m).ok()?;
    let errors = errors.join("; ");
    Some(if ok {
        format!(
            "Brigadier loaded variant {letter} itself: it drew with no errors, and the user sees it in the mockup's tab."
        )
    } else if over {
        format!(
            "Brigadier's check of variant {letter} failed again: {errors}. After {FIXES} fixes it stays failed, shown so to the user, who can ask for it again; go on with the others."
        )
    } else {
        format!(
            "Brigadier loaded variant {letter} itself and it failed: {errors}. The user still sees it as being drawn. Fix it and report it again ({} of {FIXES} fixes left).",
            FIXES + 1 - tries
        )
    })
}

/// The daemon's pass: a variant reported while no window could check it is checked now, and the
/// worker hears a failure as a message.
pub(super) fn due(data: &Path, wid: &str, m: &Mockup) {
    let n = m.rounds.len();
    let Some(last) = m.last() else { return };
    for v in last.variants.iter().filter(|v| v.pending) {
        let (Some(url), key) = (v.url.clone(), format!("{wid}/{n}/{}", v.letter)) else {
            continue;
        };
        if CHECKING.lock().unwrap().contains_key(&key) {
            continue;
        }
        let (data, wid, letter) = (data.to_path_buf(), wid.to_string(), v.letter.clone());
        std::thread::spawn(move || {
            let said = run(&data, &wid, n, &letter, &url);
            let failed = state(&data, &wid).is_some_and(|m| {
                (m.rounds.get(n - 1).and_then(|r| r.variant(&letter))).is_some_and(|v| v.refused())
            });
            if let Some(text) = said.filter(|_| failed) {
                let cid = format!(
                    "mockup-check-{n}-{letter}-{}",
                    brigadier_frames::log::now_ms()
                );
                tell(&data, &wid, &cid, &format!("[mockup] {text}"));
            }
        });
    }
}

/// The tab's ops on a variant: `again` (Ask again on a failed one), `frame` (its frame loaded or
/// failed) and `recheck` (Retry: check it again; a failure goes to the worker).
pub(super) fn op(data: &Path, wid: &str, args: &[String]) -> io::Result<Value> {
    let arg = |i: usize| args.get(i).map_or("", String::as_str);
    let n: usize = arg(3).parse().map_err(|_| io::Error::other("round"))?;
    let letter = arg(4).to_string();
    let _one = WRITING.lock().unwrap();
    let mut m = state(data, wid).ok_or_else(none)?;
    let last = m.rounds.len();
    let v = (m.rounds.get_mut(n.wrapping_sub(1)).into_iter())
        .flat_map(|r| r.variants.iter_mut())
        .find(|v| v.letter == letter)
        .ok_or_else(none)?;
    let at = brigadier_frames::log::now_ms();
    match arg(2) {
        "again" if n == last && v.refused() => {
            let errors = v.checked.take().map_or(vec![], |c| c.errors).join("; ");
            (v.url, v.shot, v.tries, v.live) = (None, None, 0, None);
            save(data, &mut m)?;
            let text = format!(
                "[mockup] The user asks for variant {letter} of round {n} again. Brigadier's check of it last said: {errors}. Draw it again and report it with --round {n} --variant {letter}."
            );
            crate::control::tell(
                data,
                wid,
                &format!("mockup-again-{n}-{letter}-{at}"),
                &text,
                true,
            );
        }
        "frame" if ["loading", "loaded", "failed"].contains(&arg(5)) => {
            let error = Some(arg(6).to_string()).filter(|e| !e.is_empty());
            let live = Live {
                state: arg(5).into(),
                error,
                at,
            };
            if v.live
                .as_ref()
                .is_some_and(|l| l.state == live.state && l.error == live.error)
            {
                return Ok(json!({"ok": true}));
            }
            let url = v.url.clone().unwrap_or_default();
            let told = (live.state == "loaded")
                .then(|| live.error.clone())
                .flatten();
            v.live = Some(live);
            save(data, &mut m)?;
            // A page that loaded but logs an error in the user's frame: its worker hears it, once [flow 18].
            if let Some(e) = told {
                let text = format!(
                    "[mockup] Variant {letter} of round {n} logs an error in the user's frame at {url}: {e}. Fix it; the user sees the page as it is."
                );
                tell(
                    data,
                    wid,
                    &format!("mockup-console-{n}-{letter}-{at}"),
                    &text,
                );
            }
        }
        "recheck" => {
            let url = v.url.clone().ok_or_else(none)?;
            let (data, wid) = (data.to_path_buf(), wid.to_string());
            std::thread::spawn(move || recheck(&data, &wid, n, &letter, &url));
        }
        _ => return Ok(json!({"ok": false, "error": "invalid", "message": "Not now."})),
    }
    Ok(json!({"ok": true}))
}

/// Retry on a variant that stopped loading: loaded again or not, into its `live`; a failure goes to
/// the worker, whose dev server most likely stopped.
fn recheck(data: &Path, wid: &str, n: usize, letter: &str, url: &str) {
    let Some((ok, errors, _)) = load(url) else {
        return;
    };
    let at = brigadier_frames::log::now_ms();
    {
        let _one = WRITING.lock().unwrap();
        let Some(mut m) = state(data, wid) else {
            return;
        };
        let Some(v) = (m.rounds.get_mut(n - 1).into_iter())
            .flat_map(|r| r.variants.iter_mut())
            .find(|v| v.letter == letter)
        else {
            return;
        };
        let error = (!ok).then(|| errors.join("; "));
        let state = if ok { "loaded" } else { "failed" }.to_string();
        v.live = Some(Live { state, error, at });
        let _ = save(data, &mut m);
    }
    if !ok {
        let text = format!(
            "[mockup] Variant {letter} of round {n} no longer loads for the user at {url}: {}. Get it loading again (its dev server, most likely); the user's Retry checks it again.",
            errors.join("; ")
        );
        tell(data, wid, &format!("mockup-live-{n}-{letter}-{at}"), &text);
    }
}

/// Brigadier's own word on a check to worker `wid`: into its turn, or a turn of its own, but never
/// waking a worker the user stopped; the record keeps the error for its next turn and the tab.
/// Stopped is the record's own fact, the link's, which a daemon restart keeps, as a queue's pause isn't.
pub(super) fn tell(data: &Path, wid: &str, cid: &str, text: &str) {
    let stopped = super::stopped(data, wid)
        || crate::queue::held_still(&core::session_dir(data, wid)).unwrap_or(false);
    crate::control::tell(data, wid, cid, text, !stopped);
}
