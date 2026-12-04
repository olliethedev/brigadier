//! Each CLI's own code review of the commits `base..head`, run as a reviewer's first message
//! [D47, D60]: the command's name and its words. None: it has none, and a review takes Brigadier's
//! brief.

/// For the agent named `agent`, at `effort`; `facts` (the task) go where the command takes free text.
pub fn command(
    agent: &str,
    base: &str,
    head: &str,
    effort: Option<&str>,
    facts: &str,
) -> Option<(&'static str, String)> {
    match agent {
        // Its bundled `/code-review` on a revision range; never `max`, which its own guide keeps for
        // an explicit ask. It takes no free text: its verifier has the task.
        "claude" => {
            let level = effort.filter(|e| ["low", "medium", "high", "xhigh"].contains(e));
            Some((
                "code-review",
                format!("{} {base}..{head}", level.unwrap_or("high")),
            ))
        }
        // Its own `/review` with custom instructions, which its mapped call runs as `review/start`.
        "codex" => Some((
            "review",
            format!(
                "Review the code changes in the commits {base}..{head} (`git diff {base} {head}`); this checkout is at {head}. Report only problems these commits introduced.\n\n{facts}"
            ),
        )),
        // Its server's own `review` command on the range (research/opencode §built-ins).
        "opencode" => Some(("review", format!("{base}..{head}"))),
        _ => None,
    }
}
