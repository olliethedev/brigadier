//! The standing text each agent gets at launch [D527, D529], its parts' bytes held by `scripts/limits`.

use crate::Spec;
use crate::agent::LINE;

/// The standing text's parts, each one where its rule can't live in a tool, a check or the
/// renderer, their bytes held by `scripts/limits` [D527, D529]: the commit style [D1029], a
/// session's lead rule, which a worker doesn't get [D181, D387], asking [D484, D526] and the voice.
pub const COMMITS: &str = include_str!("standing/commits.txt");
pub const LEAD: &str = include_str!("standing/lead.txt");
/// A worker's own text [D59]: its one task, its result, its questions to its lead, the brigadier CLI
/// always there [D33], the rule files through `brigadier instructions` [D58], diagrams [D53]; then
/// the command list, the same `brigadier help` prints, so the two can't drift.
const WORKER: &str = include_str!("standing/worker.txt");
pub const HELP: &str = include_str!("standing/help.txt");
const ASK: &str = include_str!("standing/ask.txt");
const VOICE: &str = include_str!("standing/voice.txt");

/// The standing text an adapter passes at launch: the commit style (as Settings › Git has it), the line, a session's lead
/// rule and the user's jobs [D387], a folder chat's repos [D494], then the ask rule [D484] and
/// the voice.
pub fn standing(spec: &Spec) -> String {
    // A run with no tools (the message writer, the queue's judge) gets the commit style alone: the
    // rest is about tools it hasn't, and would only end it (proposed) [D771].
    if spec.opts.contains_key("no_tools") {
        return crate::writer::style(COMMITS);
    }
    let repos = crate::folder::standing(spec).map_or(String::new(), |r| format!("{r}\n\n"));
    if spec.naked {
        return format!(
            "{} {}\n\n{repos}{WORKER}",
            crate::writer::style(COMMITS),
            LINE.trim()
        );
    }
    let lead = match &spec.jobs {
        Some(jobs) => format!("{LEAD}\n\n{jobs}\n\n"),
        None => format!("{LEAD}\n\n"),
    };
    format!(
        "{} {}\n\n{lead}{repos}{ASK}\n\n{VOICE}",
        crate::writer::style(COMMITS),
        LINE.trim()
    )
}
