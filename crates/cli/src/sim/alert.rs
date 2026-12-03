//! Choose only a recognized alert button, never a similarly named app control.
use super::screen::Screen;

pub(super) fn action(args: &[&str]) -> Result<bool, String> {
    match args {
        ["accept"] => Ok(true),
        ["dismiss"] => Ok(false),
        _ => Err("Not sent: alert takes accept or dismiss.".into()),
    }
}

pub(super) fn button(s: &Screen, android: bool, accept: bool) -> Result<u32, String> {
    // The simulator AX translator flattens SpringBoard prompts and leaves the app name blank.
    let system = !android
        && s.app.trim().is_empty()
        && s.items
            .iter()
            .all(|(_, e)| matches!(e.role.as_str(), "Button" | "StaticText"))
        && s.items.iter().any(|(_, e)| e.role == "StaticText")
        && s.items
            .iter()
            .any(|(_, e)| e.role == "Button" && label_rank(&e.label, true).is_some())
        && s.items
            .iter()
            .any(|(_, e)| e.role == "Button" && label_rank(&e.label, false).is_some())
        && s.items
            .iter()
            .filter(|(_, e)| e.role == "Button")
            .all(|(_, e)| {
                label_rank(&e.label, true).is_some() || label_rank(&e.label, false).is_some()
            });
    let mut choices: Vec<_> = s
        .items
        .iter()
        .filter_map(|(n, e)| {
            if e.role != "Button" || e.state.contains(&"disabled") {
                return None;
            }
            let rank = if android && e.alert {
                android_rank(&e.id, accept)
            } else {
                None
            };
            rank.or_else(|| {
                (e.alert || system)
                    .then(|| label_rank(&e.label, accept))
                    .flatten()
            })
            .map(|r| (r, *n))
        })
        .collect();
    choices.sort_unstable();
    match choices.as_slice() {
        [(rank, n), rest @ ..] if rest.first().is_none_or(|(next, _)| rank != next) => Ok(*n),
        [] => {
            Err("Not sent: no recognized alert button; snapshot and tap its ref explicitly.".into())
        }
        _ => Err(
            "Not sent: the alert's choice is ambiguous; snapshot and tap its ref explicitly."
                .into(),
        ),
    }
}

fn android_rank(id: &str, accept: bool) -> Option<usize> {
    let ids: &[&str] = if accept {
        &[
            "permission_allow_all_button",
            "permission_allow_foreground_only_button",
            "permission_allow_button",
            "permission_allow_always_button",
            "permission_allow_one_time_button",
            "button1",
            "aerr_wait",
        ]
    } else {
        &[
            "permission_deny_button",
            "permission_deny_and_dont_ask_again_button",
            "button2",
            "aerr_close",
        ]
    };
    ids.iter().position(|candidate| id == *candidate)
}

fn label_rank(label: &str, accept: bool) -> Option<usize> {
    // shortcut: unknown localized iOS labels require an explicit ref tap; add OS string lookup when needed.
    let label = label.trim().to_lowercase().replace('’', "'");
    let labels: &[&str] = if accept {
        &[
            "allow while using app",
            "allow while using the app",
            "allow",
            "ok",
            "open",
            "continue",
            "allow once",
        ]
    } else {
        &[
            "don't allow",
            "do not allow",
            "cancel",
            "not now",
            "deny",
            "ask app not to track",
        ]
    };
    labels.iter().position(|candidate| label == *candidate)
}
