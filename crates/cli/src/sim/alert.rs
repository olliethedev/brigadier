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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sim::screen::El;

    fn screen(buttons: &[(&str, &str, bool)]) -> Screen {
        Screen {
            app: "app".into(),
            size: (100.0, 100.0),
            keyboard: false,
            cut: false,
            settled: false,
            offscreen: 0,
            scrollable: false,
            items: buttons
                .iter()
                .enumerate()
                .map(|(n, (id, label, alert))| {
                    (
                        n as u32,
                        El {
                            role: "Button".into(),
                            label: (*label).into(),
                            value: String::new(),
                            id: (*id).into(),
                            alert: *alert,
                            frame: [0.0, 0.0, 10.0, 10.0],
                            state: vec![],
                        },
                    )
                })
                .collect(),
        }
    }

    #[test]
    fn only_alerts_and_unambiguous_choices() {
        let s = screen(&[
            ("", "Allow", false),
            ("", "Don't Allow", true),
            ("", "Allow", true),
        ]);
        assert_eq!(button(&s, false, true).unwrap(), 2);
        assert_eq!(button(&s, false, false).unwrap(), 1);
        assert!(button(&screen(&[("", "Allow", false)]), false, true).is_err());
        assert!(
            button(
                &screen(&[("", "Allow", true), ("", "Allow", true)]),
                false,
                true
            )
            .is_err()
        );
        assert!(button(&screen(&[("", "unrecognized", true)]), false, true).is_err());
        assert_eq!(label_rank("Don’t Allow", false), Some(0));
    }

    #[test]
    fn flattened_springboard_prompts_need_both_choices_and_no_app_controls() {
        let mut s = screen(&[
            ("", "Allow", false),
            ("", "Don’t Allow", false),
            ("", "Would like notifications", false),
        ]);
        s.app = " ".into();
        s.items[2].1.role = "StaticText".into();
        assert_eq!(button(&s, false, true).unwrap(), 0);
        assert_eq!(button(&s, false, false).unwrap(), 1);
        s.app = "App".into();
        assert!(button(&s, false, true).is_err());
        s.app.clear();
        s.items[2].1.role = "TextField".into();
        assert!(button(&s, false, true).is_err());
    }

    #[test]
    fn android_permission_ids_work_independently_of_language() {
        let s = screen(&[
            ("permission_allow_one_time_button", "一度だけ", true),
            (
                "permission_allow_foreground_only_button",
                "使用中のみ",
                true,
            ),
            ("permission_deny_button", "許可しない", true),
        ]);
        assert_eq!(button(&s, true, true).unwrap(), 1);
        assert_eq!(button(&s, true, false).unwrap(), 2);
        assert!(button(&s, false, true).is_err());
        assert!(button(&screen(&[("button1", "OK", false)]), true, true).is_err());
        for args in [&[][..], &["yes"][..], &["accept", "extra"][..]] {
            assert!(action(args).is_err());
        }
        assert_eq!(action(&["accept"]), Ok(true));
        assert_eq!(action(&["dismiss"]), Ok(false));
    }
}
