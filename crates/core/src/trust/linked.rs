//! A synced replacement stays beside a hard-linked config until its in-place write is synced.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Seek, Write};
use std::path::{Path, PathBuf};

fn backup(file: &Path) -> PathBuf {
    let mut path = file.as_os_str().to_owned();
    path.push(".brigadier-backup");
    path.into()
}

pub fn write(file: &Path, temp: &Path) -> io::Result<()> {
    fs::rename(temp, backup(file))?;
    recover(file)
}

pub fn recover(file: &Path) -> io::Result<()> {
    let backup = backup(file);
    let text = match fs::read(&backup) {
        Ok(text) => text,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(e),
    };
    // A leftover is a pending commit: even a parseable mix of old and new bytes must be replayed.
    let mut out = OpenOptions::new().write(true).open(file)?;
    if let Err(error) = replace(&mut out, &text) {
        replace(&mut out, &text).map_err(|restore| {
            io::Error::other(format!(
                "{}: {error}; recovery failed: {restore}; copy kept at {}",
                file.display(),
                backup.display()
            ))
        })?;
        return Err(error);
    }
    fs::remove_file(backup)
}

fn replace(out: &mut File, text: &[u8]) -> io::Result<()> {
    out.rewind()?;
    out.write_all(text)?;
    out.set_len(text.len() as u64)?;
    out.sync_all()
}
