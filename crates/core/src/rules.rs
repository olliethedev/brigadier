//! What's left of Brigadier's turn-end checks, which D36 dropped: the paths a message names, for
//! the hand-off, and old logs' send-backs, which their thread still folds into the block before.

/// Whether an input's words are one of the send-backs an older Brigadier wrote [D529, D20-D22].
pub fn sent_back(text: &str) -> bool {
    text == "[Brigadier: your reply ends by asking the user in prose. Brigadier shows questions only through your question tool, so ask there.]"
        || ["you wrote “", "your to-do has ", "you haven't opened "]
            .iter()
            .any(|p| text.starts_with(&format!("[Brigadier: {p}")))
}

/// Paths a message names, as the user writes them, for the hand-off [D19]: `~/` or a root
/// folder's path, spaces and all, up to its first known extension (a recording on the Desktop); a
/// relative `dir/file.rs`; a bare media or log file's name.
pub fn paths(text: &str) -> Vec<&str> {
    const ROOTS: [&str; 7] = [
        "~/",
        "/Users/",
        "/tmp/",
        "/private/",
        "/var/",
        "/Applications/",
        "/Volumes/",
    ];
    const ANY: [&str; 30] = [
        "mov", "mp4", "webm", "m4v", "png", "jpg", "jpeg", "gif", "heic", "pdf", "md", "txt",
        "log", "json", "jsonl", "csv", "zip", "ts", "tsx", "js", "jsx", "rs", "py", "sh", "toml",
        "yml", "yaml", "html", "css", "swift",
    ];
    const CODE: [&str; 12] = [
        "ts", "tsx", "js", "jsx", "rs", "py", "md", "json", "toml", "swift", "css", "html",
    ];
    const MEDIA: [&str; 8] = ["mov", "mp4", "webm", "png", "jpg", "jpeg", "pdf", "log"];
    let word = |c: char| c.is_alphanumeric() || c == '_';
    let part = |c: char| word(c) || matches!(c, '.' | '/' | '-');
    // Where a known extension after the dot at `j` ends: it must be the dot's whole word.
    let ext = |j: usize, exts: &[&str]| {
        let rest = &text[j + 1..];
        let n = rest.find(|c| !word(c)).unwrap_or(rest.len());
        exts.contains(&&rest[..n]).then_some(j + 1 + n)
    };
    let dots = |from: usize, to: usize| (from..to).filter(|&j| text.as_bytes()[j] == b'.');
    let (mut out, mut i) = (vec![], 0);
    while i < text.len() {
        let rest = &text[i..];
        let prev = text[..i].chars().next_back();
        let rooted = ROOTS.iter().find(|r| rest.starts_with(**r)).and_then(|r| {
            // Spaces are a path's own, a closing backtick or quote isn't.
            let quote = prev.filter(|c| matches!(c, '"' | '\'' | '“'));
            let stop = |c: char| c == '\n' || c == '`' || quote.is_some_and(|q| c == q || c == '”');
            let line = rest.find(stop).map_or(text.len(), |n| i + n);
            dots(i + r.len(), line).find_map(|j| ext(j, &ANY))
        });
        let relative = || {
            let token = rest.find(|c| !part(c)).map_or(text.len(), |n| i + n);
            let slash = text[i..token]
                .find('/')
                .filter(|&s| s > 0 && !prev.is_some_and(part))?;
            dots(i + slash + 2, token).rev().find_map(|j| ext(j, &CODE))
        };
        let bare = || {
            let n = rest
                .find(|c: char| !word(c) && c != '-')
                .unwrap_or(rest.len());
            let free = !prev.is_some_and(|c| word(c) || c == '/');
            (free && n > 0 && rest[n..].starts_with('.')).then(|| ext(i + n, &MEDIA))?
        };
        match rooted.or_else(relative).or_else(bare) {
            Some(end) => {
                (!out.contains(&&text[i..end])).then(|| out.push(&text[i..end]));
                i = end;
            }
            None => i += rest.chars().next().map_or(1, char::len_utf8),
        }
    }
    out
}
