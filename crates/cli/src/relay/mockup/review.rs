//! A mockup's review, after its pick is wired in [mockup-rebuild D6, D16 flow 34–36, D23]: its
//! worker's review (`workers/review.rs`, 4.10's as it is) mirrored into the record, so every
//! surface says it runs; the reviewer's browser tab kept as the Review sub-tab's page, never the
//! strip's; the fixture pages' folder in git's exclude, and any its rounds committed left out of
//! rule A's count.

use super::*;
use brigadier_core::mockup::{Driver, Finding, Review, ReviewPage};

/// Reviewed worker `wid`'s `review` (`worker.json`'s, written with it), into its mockup's record
/// once its pick is made; `null`: its turn committed nothing, so there was nothing to review.
pub(crate) fn mirror(data: &Path, wid: &str, l: &workers::Link) {
    if l.asked["mockup"].is_null() {
        return;
    }
    let r = &l.review;
    let line = r["line"].as_str().unwrap_or("");
    let state = match r["state"].as_str() {
        None => "skipped",
        Some("glancing") => "deciding",
        Some("running" | "sending" | "agent") => "reviewing",
        Some("sent") => "fixing",
        Some("off") if line.starts_with("Review didn't finish") => "unfinished",
        Some(s) => s,
    };
    let why = match state {
        "skipped" => Some(r["why"].as_str().unwrap_or("it committed nothing")),
        "off" | "unfinished" => Some(line.split_once(": ").map_or(line, |x| x.1)),
        _ => None,
    };
    let by = r["by"].as_str().filter(|_| state != "skipped");
    let model = by.and_then(|b| model_of(data, b));
    let n = |k: &str| r[k].as_u64().unwrap_or(0) as usize;
    write(data, wid, |was| Review {
        state: state.into(),
        reviewer: model.or_else(|| was.and_then(|w| w.reviewer.clone())),
        by: by.map(String::from),
        why: why.map(String::from),
        findings: n("findings"),
        fixed: n("fixed"),
        rejected: n("rejected"),
        items: items(r["said"].as_str().unwrap_or("")),
        page: was.and_then(|w| w.page.clone()),
        waits: (was.and_then(|w| w.waits.clone())).filter(|_| state == "reviewing"),
    });
}

/// The daemon's pass for worker `rid` (its index row): while it reviews a mockup's pick and waits
/// on the user, asking them, or asking its parent who asks them, that review says so. An ask its
/// parent's agent answers itself is no wait of the user's.
pub(crate) fn asking(data: &Path, rid: &str, row: &Value) {
    let Some(l) = workers::link(data, rid).filter(|l| l.review["of"].is_string()) else {
        return;
    };
    let of = l.review["of"].as_str().unwrap_or("");
    let user = |id: &str| {
        core::fold(&core::session_dir(data, id), true).is_ok_and(|f| {
            (f.fold.turns.first()).is_some_and(|t| t.asks.values().any(|r| r["to"].is_null()))
        })
    };
    let asks = row["worker"]["kind"] == "needsYou" || (row["state"] == "asking" && user(&l.parent));
    let waits = asks.then(|| "Waiting on you: the reviewer asks you something in the chat".into());
    let _one = WRITING.lock().unwrap();
    let Some(mut m) = state(data, of) else {
        return;
    };
    let mine = |r: &&mut Review| r.by.as_deref() == Some(rid) && r.state == "reviewing";
    if let Some(r) = m.review.as_mut().filter(mine).filter(|r| r.waits != waits) {
        r.waits = waits;
        let _ = save(data, &mut m);
    }
}

/// Reviewer `by`'s model as its chip names it: the routing row's name, else the model's.
fn model_of(data: &Path, by: &str) -> Option<String> {
    let b = workers::link(data, by)?;
    let name = b.ran.get("name").filter(|n| n.is_string());
    name.unwrap_or(&b.ran["model"]).as_str().map(String::from)
}

/// The daemon's pass: a reviewer's name, kept once its record has it, which can be just after
/// its start was mirrored.
pub(super) fn named(data: &Path, m: &mut Mockup) {
    if let Some(r) = m.review.as_mut().filter(|r| r.reviewer.is_none()) {
        r.reviewer = r.by.as_deref().and_then(|b| model_of(data, b));
    }
}

/// With the switch off, a finished Use turn says so in the Review sub-tab.
pub(crate) fn unswitched(data: &Path, wid: &str, l: &workers::Link, how: &str) {
    if how == "finished" && !l.asked["mockup"].is_null() {
        write(data, wid, |was| Review {
            state: "skipped".into(),
            why: Some("Adversarial review is off in Settings".into()),
            page: was.and_then(|w| w.page.clone()),
            ..Review::default()
        });
    }
}

/// The record's review, from what it was; saved only when it changed, and only after a pick.
fn write(data: &Path, wid: &str, next: impl FnOnce(Option<&Review>) -> Review) {
    let _one = WRITING.lock().unwrap();
    let Some(mut m) = state(data, wid).filter(|m| m.pick.is_some()) else {
        return;
    };
    let review = Some(next(m.review.as_ref()));
    if review != m.review {
        m.review = review;
        let _ = save(data, &mut m);
    }
}

/// The author's triage, one finding a line: "- Fixed: …" or "- Rejected: … — why".
/// shortcut: reads the model's own lines; a finding worded otherwise is only counted, not listed.
fn items(said: &str) -> Vec<Finding> {
    let marks = |c: char| matches!(c, '-' | '*' | '•' | ' ' | '_' | '`');
    (said.lines())
        .filter_map(|l| {
            let l = l.trim_start_matches(marks);
            let (key, rest) = l.split_once(':')?;
            let rest = rest.trim_start_matches(marks);
            let fixed = match key.trim_end_matches(marks).to_lowercase().as_str() {
                "fixed" => true,
                "rejected" => false,
                _ => return None,
            };
            // "Fixed: 3, rejected: 1", the counts' line, isn't one.
            if rest.is_empty() || rest.starts_with(|c: char| c.is_ascii_digit()) {
                return None;
            }
            let (text, why) = match rest.split_once(" — ").or_else(|| rest.split_once(" - ")) {
                Some((t, w)) if !fixed => (t, Some(w.trim().to_string())),
                _ => (rest, None),
            };
            Some(Finding {
                text: text.trim().into(),
                fixed,
                why,
            })
        })
        .collect()
}

/// The fix turn's ask beside 4.10's: each finding on its line, so the Review sub-tab marks it.
pub(crate) fn triage_line(l: &workers::Link) -> &'static str {
    match l.asked["mockup"].is_null() {
        true => "",
        false => {
            " Before it, list each finding on its own line: `- Fixed: <the finding in a few words>` or `- Rejected: <the finding> — <why>`."
        }
    }
}

/// The reviewer's brief beside 4.10's, for a mockup's wired-in pick: it checks the real screen
/// in its browser, in the tab the user watches and can take [mockup-rebuild D23, D41].
pub(crate) fn brief_line(data: &Path, of: &str) -> String {
    let real = state(data, of).and_then(|m| m.real.or_else(|| m.server.and_then(|s| s.url)));
    match real {
        Some(url) => format!(
            "\n\nIt wires the mockup the user picked into the app's real screen, at {url}. Try that screen in your browser: `brigadier browser open {url}`. The user watches that tab and may take it over; then wait for them to give it back."
        ),
        None => String::new(),
    }
}

/// `tabs <owner> drive <tab> <url> <driver>`: a mockup reviewer's tab is its Review sub-tab's page.
pub(crate) fn drove(data: &Path, args: &[String]) {
    let [tab, url, driver] = [0, 1, 2].map(|i| args.get(i).map_or("", String::as_str));
    let Some(of) =
        workers::link(data, driver).and_then(|r| r.review["of"].as_str().map(String::from))
    else {
        return;
    };
    if core::check_id(tab).is_err() || !web(url) {
        return;
    }
    let page = Some(ReviewPage {
        url: Some(url.into()),
        id: Some(tab.into()),
        driver: Driver::Agent,
    });
    let _one = WRITING.lock().unwrap();
    let Some(mut m) = state(data, &of) else {
        return;
    };
    let mine = |r: &&mut Review| r.by.as_deref() == Some(driver) && r.page != page;
    if let Some(r) = m.review.as_mut().filter(mine) {
        r.page = page;
        let _ = save(data, &mut m);
    }
}

/// `browser <session> paused <tab> true|false`: the user took the Review sub-tab's page from its
/// reviewer, or gave it back.
pub(crate) fn taken(data: &Path, session: &str, tab: &str, paused: bool) {
    if core::check_id(session).is_err() {
        return;
    }
    let _one = WRITING.lock().unwrap();
    for mut m in record::all(&core::session_dir(data, session)) {
        let Some(page) = (m.review.as_mut()).and_then(|r| r.page.as_mut()) else {
            continue;
        };
        let driver = if paused { Driver::User } else { Driver::Agent };
        if page.id.as_deref() == Some(tab) && page.driver != driver {
            page.driver = driver;
            let _ = save(data, &mut m);
        }
    }
}

/// The files mockup worker `wid`'s commits added in `base..HEAD` of `at` before its pick: its
/// rounds' fixture pages, which rule A never counts [mockup-rebuild D16 flow 34].
pub(crate) fn fixtures(data: &Path, wid: &str, at: &str, base: &str) -> Vec<String> {
    let Some(pick) = state(data, wid).and_then(|m| m.pick) else {
        return vec![];
    };
    let range = format!("{base}..HEAD");
    let args = [
        "log",
        "--no-merges",
        "--diff-filter=A",
        "--name-only",
        "--format=\x01%ct",
        &range,
    ];
    let log = workers::git(at, &args).unwrap_or_default();
    (log.split('\x01'))
        .filter_map(|c| c.split_once('\n'))
        .filter(|(ct, _)| ct.trim().parse::<u64>().is_ok_and(|s| s * 1000 < pick.at))
        .flat_map(|(_, names)| names.lines().filter(|n| !n.is_empty()).map(String::from))
        .collect()
}

/// Mockup worker `wid`'s fixture folders, named `mockup-fixtures` anywhere in its worktree, put in
/// its git exclude so no fixture is ever committed and the pick's page stays after the build
/// [mockup-rebuild D50, flow 34]. The exclude is the repo's own, shared by its worktrees.
pub(super) fn exclude(data: &Path, wid: &str) {
    let Ok(s) = core::load(data, wid) else { return };
    let args = [
        "rev-parse",
        "--path-format=absolute",
        "--git-path",
        "info/exclude",
    ];
    let Some(path) = workers::git(&s.cwd, &args).map(PathBuf::from) else {
        return;
    };
    let was = fs::read_to_string(&path).unwrap_or_default();
    if was.lines().any(|l| l == "mockup-fixtures/") {
        return;
    }
    let gap = if was.is_empty() || was.ends_with('\n') {
        ""
    } else {
        "\n"
    };
    let _ = (path.parent().map(fs::create_dir_all))
        .unwrap_or(Ok(()))
        .and_then(|_| fs::write(&path, format!("{was}{gap}mockup-fixtures/\n")));
}
