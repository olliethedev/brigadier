//! A few simulator actions in one call: every step still settles and checks its effect.

use super::{Words, on_device, screen, words};
use crate::sim::simctl::Device;
use std::path::Path;
use std::time::Duration;

const MOST: usize = 32;
const STEPS: [&str; 8] = [
    "tap", "type", "key", "swipe", "open", "launch", "wait", "alert",
];
const HELP: &str = "Not sent: give 1 to 32 steps, each in quotes: brigadier sim run 'tap e5' 'type \"hello world\"' 'wait \"hello world\"'. A step is tap, type, key, swipe, open, launch, alert or wait.";

pub(super) fn parse(rest: &[&str]) -> Result<Vec<Vec<String>>, String> {
    if rest.is_empty() || rest.len() > MOST {
        return Err(HELP.into());
    }
    rest.iter()
        .map(|step| {
            let step = split(step)?;
            let w = words(&step)?;
            if !STEPS.contains(&w.verb) {
                return Err(HELP.into());
            }
            for (i, (flag, _)) in w.flag.iter().enumerate() {
                if !["--expect", "--ms", "--for", "--app"].contains(flag) || w.json {
                    return Err("Not sent: a step takes --expect or --ms, wait's --for, or open's --app; give --device outside the steps.".into());
                }
                if w.flag[..i].iter().any(|(f, _)| f == flag) {
                    return Err(format!("Not sent: a step gives {flag} twice; give it once."));
                }
            }
            if w.json || (w.verb != "wait" && w.get("--for").is_some()) {
                return Err("Not sent: only wait takes --for; give --json outside the steps.".into());
            }
            if w.get("--app").is_some() && w.verb != "open" {
                return Err("Not sent: only an open step takes --app.".into());
            }
            if w.verb == "wait" {
                wait_for(&w)?;
            }
            Ok(step)
        })
        .collect()
}

/// The computer run grammar: spaces outside single or double quotes separate words.
fn split(step: &str) -> Result<Vec<String>, String> {
    let (mut out, mut word, mut quote, mut started) = (vec![], String::new(), None, false);
    for c in step.chars() {
        match (c, quote) {
            ('"' | '\'', None) => {
                quote = Some(c);
                started = true;
            }
            (c, Some(q)) if c == q => quote = None,
            (c, None) if c.is_whitespace() => {
                if started {
                    out.push(std::mem::take(&mut word));
                    started = false;
                }
            }
            _ => {
                word.push(c);
                started = true;
            }
        }
    }
    if quote.is_some() {
        return Err("Not sent: close the quote in each step.".into());
    }
    if started {
        out.push(word);
    }
    Ok(out)
}

fn wait_for(w: &Words) -> Result<Duration, String> {
    if w.rest.len() != 1 || w.rest[0].is_empty() {
        return Err("Not sent: wait takes words to look for, as wait \"hello\" --for 8.".into());
    }
    let secs = w.get("--for").unwrap_or("8").parse::<f64>();
    match secs {
        Ok(s) if s > 0.0 && s <= 100.0 => Ok(Duration::from_secs_f64(s)),
        _ => Err("Not sent: wait's --for takes seconds, more than 0 and at most 100.".into()),
    }
}

pub(super) fn run(
    data: &Path,
    here: &dyn Fn() -> bool,
    me: &str,
    d: &Device,
    steps: &[Vec<String>],
) -> Result<String, String> {
    let before = screen::read(data, here, me, d)?;
    let lines = results(steps, &mut |step| {
        let mut w = words(step)?;
        w.batch = true;
        if w.verb != "wait" {
            return on_device(data, here, me, d, &w);
        }
        crate::sim::live::wait_for_owner(&d.udid)?;
        if !here() {
            return Err("Not sent: stopped.".into());
        }
        let text = w.rest[0];
        let want = |s: &screen::Screen| s.items.iter().any(|(_, e)| e.says(text));
        let now = screen::settled(data, here, me, d, wait_for(&w)?, None, Some(&want))?;
        Ok(match now.settled && want(&now) {
            true => format!("Done: \"{text}\" is on the screen."),
            false => format!("Sent: waited, but \"{text}\" didn't appear."),
        })
    });
    // Every step has already settled. Read the final screen even after a failed step.
    let diff = match screen::read(data, here, me, d) {
        Ok(now) => screen::diff(&before, &now),
        Err(e) => format!("The final screen couldn't be read: {e}"),
    };
    Ok(format!("{lines}\n{diff}"))
}

fn results(
    steps: &[Vec<String>],
    send: &mut dyn FnMut(&[String]) -> Result<String, String>,
) -> String {
    let (mut lines, mut stopped) = (vec![], None);
    for (i, step) in steps.iter().enumerate() {
        if let Some(at) = stopped {
            lines.push(format!(
                "Step {}: Not run: step {at} stopped the run.",
                i + 1
            ));
            continue;
        }
        let line = match send(step) {
            Ok(text) => text.lines().next().unwrap_or("").trim_end().to_string(),
            Err(e) if e.starts_with("Not sent:") => e,
            Err(e) => format!("Not sent: {e}"),
        };
        if !line.starts_with("Done:") {
            stopped = Some(i + 1);
        }
        lines.push(format!("Step {}: {line}", i + 1));
    }
    lines.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_to_32_steps() {
        assert!(parse(&[]).is_err());
        assert!(parse(&["key home"; MOST]).is_ok());
        assert!(parse(&["key home"; MOST + 1]).is_err());
    }

    #[test]
    fn quoted_text_and_empty_words() {
        assert_eq!(
            split("type e5 \"hello world\"").unwrap(),
            ["type", "e5", "hello world"]
        );
        assert_eq!(
            split("type 'a \"quote\"' ").unwrap(),
            ["type", "a \"quote\""]
        );
        assert_eq!(split("type\t\"\"").unwrap(), ["type", ""]);
        assert!(split("type 'unclosed").is_err());
    }

    #[test]
    fn bad_steps_are_refused_before_sending() {
        for step in [
            "",
            "snapshot",
            "alert",
            "alert yes",
            "alert accept extra",
            "run 'tap e1'",
            "tap e1 --device other",
            "tap e1 --app other",
            "tap e1 --json",
            "tap e1 --expect x --expect y",
            "tap e1 --for 1",
            "wait",
            "wait ''",
            "wait x --for",
            "wait x --for 0",
            "wait x --for -1",
            "wait x --for 101",
            "wait x --for NaN",
            "wait x --for inf",
            "tap e1 --unknown",
        ] {
            assert!(parse(&[step]).is_err(), "{step}");
        }
        assert!(
            parse(&[
                "wait 'hello world' --for 0.5",
                "wait x --for 100",
                "alert accept",
                "alert dismiss",
                "open myapp://path --app com.example.app"
            ])
            .is_ok()
        );
    }

    #[test]
    fn failure_and_unproven_steps_stop_the_run_and_list_the_rest() {
        let steps = parse(&["tap e1", "type hello", "key home"]).unwrap();
        for failure in [
            Ok("Sent: no field reads it back.".into()),
            Err("Not sent: stale ref.".into()),
            Err("helper stopped".into()),
        ] {
            let mut calls = 0;
            let lines = results(&steps, &mut |_| {
                calls += 1;
                if calls == 1 {
                    Ok("Done: it changed state.\nignored".into())
                } else {
                    failure.clone()
                }
            });
            assert_eq!(calls, 2);
            assert!(lines.starts_with("Step 1: Done: it changed state.\nStep 2: "));
            assert!(lines.ends_with("\nStep 3: Not run: step 2 stopped the run."));
            assert!(!lines.contains("ignored"));
        }
        assert_eq!(
            results(&steps, &mut |_| Ok("Done: checked.".into())),
            "Step 1: Done: checked.\nStep 2: Done: checked.\nStep 3: Done: checked."
        );
    }
}
