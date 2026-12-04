//! One checkout's snapshot, for `exact` and `brigadier check` [D45].

use super::{configs, git, hidden};
use sha2::{Digest, Sha256};
use std::path::Path;
use std::{fs, io};

/// Equal for two checkouts only when they hold one snapshot: its commit and every ignored file but
/// build output (config such as `.env`), by path and bytes or link. None while it has an edit git
/// sees or is told to skip, or an untracked file: no snapshot names that.
pub fn fingerprint(path: &Path) -> io::Result<Option<String>> {
    let edits = git(path, &["status", "--porcelain", "--untracked-files=all"])?;
    if !edits.is_empty() || !hidden(path)?.is_empty() {
        return Ok(None);
    }
    let mut hash = Sha256::new();
    hash.update(git(path, &["rev-parse", "HEAD"])?);
    for rel in configs(path)? {
        // One it can't read names no snapshot, as `same` holds it unequal.
        let Some((kind, bytes)) = held(&path.join(&rel)) else {
            return Ok(None);
        };
        hash.update(format!("\0{rel}\0{kind}{}\0", bytes.len()));
        hash.update(bytes);
    }
    Ok(Some(
        hash.finalize().iter().map(|b| format!("{b:02x}")).collect(),
    ))
}

/// A link's target or a file's bytes.
fn held(at: &Path) -> Option<(&'static str, Vec<u8>)> {
    let meta = fs::symlink_metadata(at).ok()?;
    match meta.is_symlink() {
        true => Some((
            "link",
            fs::read_link(at)
                .ok()?
                .into_os_string()
                .into_encoded_bytes(),
        )),
        // Never a pipe's read, which waits.
        false if meta.is_file() => Some(("file", fs::read(at).ok()?)),
        false => None,
    }
}
