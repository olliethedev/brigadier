use std::fs::File;
use std::io::{self, Seek};

pub fn trim(output: &mut File) -> io::Result<()> {
    let meta = output.metadata()?;
    if meta.is_file() && meta.len() >= 5 * 1024 * 1024 {
        output.set_len(0)?;
        // An inherited stderr may not be append-only: reset its shared offset too.
        output.rewind()?;
    }
    Ok(())
}

/// The daemon's log for its stderr, cut first when too big, written on from its end. Not
/// append-only: Windows can't cut a file through such a handle, and the daemon trims its own.
#[cfg(windows)]
pub fn open(path: &std::path::Path) -> io::Result<File> {
    let mut log = (std::fs::OpenOptions::new().create(true).write(true))
        .truncate(false)
        .open(path)?;
    trim(&mut log)?;
    log.seek(io::SeekFrom::End(0))?;
    Ok(log)
}
