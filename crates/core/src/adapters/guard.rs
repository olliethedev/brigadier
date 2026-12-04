//! The agent CLIs' guard [D175]: an agent's shell command that starts an agent CLI itself is refused,
//! in every agent. Run that way it is unseen by Brigadier, outside its launch and on the user's own
//! account; another agent's skill runs through `brigadier skill run`, other work through a worker.
//! Brigadier's own launches (hosts, `skill run`, workers) start no shell command, so pass by.

/// Its refusal, naming the CLI.
pub fn refusal(cli: &str) -> String {
    format!(
        "Refused: `{cli}` is an agent's CLI, and an agent here never starts one itself: it would run unseen, on the user's account. Another agent's skill runs with `brigadier skill run <name>` (`brigadier skill` lists them); other work goes to a worker, `brigadier start`."
    )
}

/// Shells, whose `-c` script is read too.
const SHELLS: [&str; 5] = ["sh", "bash", "zsh", "dash", "fish"];

/// Words that run the next word as the program, each with its options that take a value.
const BEFORE: [(&str, &[&str]); 16] = [
    ("env", &["-u", "-C", "-P", "-S"]),
    ("exec", &["-a"]),
    ("nohup", &[]),
    ("time", &["-f", "-o"]),
    (
        "sudo",
        &[
            "-u", "-g", "-C", "-D", "-h", "-p", "-R", "-T", "-U", "-r", "-t",
        ],
    ),
    ("nice", &["-n"]),
    ("caffeinate", &["-t", "-w"]),
    ("xargs", &["-I", "-L", "-n", "-P", "-s", "-d", "-E", "-a"]),
    ("timeout", &["-s", "-k"]),
    ("gtimeout", &["-s", "-k"]),
    ("stdbuf", &["-i", "-o", "-e"]),
    ("if", &[]),
    ("then", &[]),
    ("else", &[]),
    ("do", &[]),
    ("!", &[]),
];

/// The agent CLI `command` starts as a program of its own, by an adapter's name, its program's name
/// or the file the user chose for it in Settings, if any. Each part between `;`, `&&`, `|`, `(`, a
/// backtick or a new line outside quotes, and each `$(…)` in double quotes, is read, past `NAME=value`s
/// and wrappers; `sh -c`'s and `eval`'s script too; a heredoc's body isn't.
// shortcut: a program an interpreter starts (python's subprocess, node's spawn) isn't read, nor a `$(…)` in an
// unquoted heredoc's body; a PATH shim would catch them.
pub fn starts_agent(command: &str) -> Option<String> {
    let names: Vec<String> = (super::all().into_iter())
        .filter(|a| a.name() != "fake")
        .flat_map(|a| {
            let chosen = super::setup::chosen(a.name())
                .and_then(|p| p.file_name().map(|f| f.to_string_lossy().into_owned()));
            [
                Some(a.name().to_string()),
                Some(a.bin().0.to_string()),
                chosen,
            ]
        })
        .flatten()
        .filter(|n| !n.is_empty())
        .collect();
    started(command, &names, 0)
}

fn started(command: &str, names: &[String], depth: u8) -> Option<String> {
    parts(&bodiless(command)).into_iter().find_map(|words| {
        let (mut words, mut takes): (_, &[&str]) = (words.into_iter(), &[]);
        while let Some(word) = words.next() {
            let file = word.rsplit('/').next().unwrap_or(&word).to_string();
            let assigns = word.find('=').is_some_and(|at| !word[..at].contains('/'));
            let length = word
                .trim_end_matches(['s', 'm', 'h', 'd'])
                .parse::<f64>()
                .is_ok();
            if takes.contains(&word.as_str()) {
                words.next(); // the option's value
                continue;
            }
            if file == "eval" || SHELLS.contains(&file.as_str()) {
                // Its script (`-c`'s, or eval's words), read as a command of its own.
                let script = match file.as_str() {
                    "eval" => words.collect::<Vec<_>>().join(" "),
                    _ => words.find(|w| !w.starts_with('-'))?,
                };
                return (depth < 4)
                    .then(|| started(&script, names, depth + 1))
                    .flatten();
            }
            if let Some((_, options)) = BEFORE.iter().find(|(w, _)| *w == file) {
                takes = options;
                continue;
            }
            if assigns || word.starts_with('-') || length {
                continue;
            }
            return names.contains(&file).then_some(file);
        }
        None
    })
}

/// `command` without its heredocs' bodies, which are text, not commands.
fn bodiless(command: &str) -> String {
    let (mut out, mut ends) = (String::new(), std::collections::VecDeque::new());
    for line in command.lines() {
        if let Some(end) = ends.front() {
            if line.trim() == end {
                ends.pop_front();
            }
            continue;
        }
        out.push_str(line);
        out.push('\n');
        let mut rest = line;
        while let Some(at) = rest.find("<<") {
            rest = &rest[at + 2..];
            if rest.starts_with('<') {
                rest = &rest[1..]; // a here-string's word is on its line
                continue;
            }
            let word = rest.trim_start_matches('-').trim_start();
            let end: String = (word.chars())
                .take_while(|c| !c.is_whitespace() && !";|&<>()".contains(*c))
                .filter(|c| !"'\"\\".contains(*c))
                .collect();
            if !end.is_empty() {
                ends.push_back(end);
            }
        }
    }
    out
}

/// Its parts, each its words, quotes taken off; a separator inside quotes is a word's, but a `$(…)`
/// or backtick inside double quotes is a part of its own.
fn parts(command: &str) -> Vec<Vec<String>> {
    let (mut all, mut words, mut word, mut quote) = (vec![], vec![], String::new(), None);
    // Each substitution opened inside double quotes: the quote to go back to, and its closer.
    let mut inside: Vec<(Option<char>, char)> = vec![];
    let cut = |words: &mut Vec<String>, word: &mut String, all: &mut Vec<Vec<String>>| {
        if !word.is_empty() {
            words.push(std::mem::take(word));
        }
        if !words.is_empty() {
            all.push(std::mem::take(words));
        }
    };
    let mut chars = command.chars().chain([';']).peekable();
    while let Some(c) = chars.next() {
        match (quote, c) {
            (Some('"'), '$') if chars.peek() == Some(&'(') => {
                chars.next();
                inside.push((quote.take(), ')'));
                cut(&mut words, &mut word, &mut all);
            }
            (Some('"'), '`') => {
                inside.push((quote.take(), '`'));
                cut(&mut words, &mut word, &mut all);
            }
            (None, c) if inside.last().is_some_and(|(_, end)| *end == c) => {
                quote = inside.pop().and_then(|(q, _)| q);
                cut(&mut words, &mut word, &mut all);
            }
            (Some(q), c) if c == q => quote = None,
            (Some(_), c) => word.push(c),
            (None, '\'' | '"') => quote = Some(c),
            (None, ' ' | '\t') => {
                if !word.is_empty() {
                    words.push(std::mem::take(&mut word));
                }
            }
            (None, c) if c.is_whitespace() || ";|&()`{}".contains(c) => {
                cut(&mut words, &mut word, &mut all)
            }
            (None, c) => word.push(c),
        }
    }
    all
}
