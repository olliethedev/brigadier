//! What a process was started with, read from its own memory (its PEB's process parameters).

use super::{
    Handle, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_VM_READ, ReadProcessMemory, basic, open,
};

/// A process's RTL_USER_PROCESS_PARAMETERS' address, and the process open to read its memory: the
/// same user's processes only. x64 offsets: PEB.ProcessParameters at 0x20, as since Vista.
fn params(pid: u32) -> Option<(Handle, usize)> {
    let p = open(pid, PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ)?;
    let params = word(&p, basic(&p)?.peb + 0x20)?;
    Some((p, params))
}

fn read(p: &Handle, at: usize, buf: &mut [u8]) -> Option<()> {
    let mut n = 0;
    let ok = unsafe { ReadProcessMemory(p.0, at as _, buf.as_mut_ptr().cast(), buf.len(), &mut n) };
    (ok != 0 && n == buf.len()).then_some(())
}

fn word(p: &Handle, at: usize) -> Option<usize> {
    let mut b = [0u8; 8];
    read(p, at, &mut b).map(|()| usize::from_ne_bytes(b))
}

fn units(bytes: &[u8]) -> Vec<u16> {
    (bytes.as_chunks::<2>().0.iter())
        .map(|c| u16::from_ne_bytes(*c))
        .collect()
}

/// The environment a process runs with: the parameters' Environment at 0x80 and EnvironmentSize
/// at 0x3F0.
pub fn environ(pid: u32) -> Option<Vec<String>> {
    let (p, params) = params(pid)?;
    let (env, size) = (word(&p, params + 0x80)?, word(&p, params + 0x3F0)?);
    let mut bytes = vec![0u8; size.min(1 << 20)];
    read(&p, env, &mut bytes)?;
    Some(
        units(&bytes)
            .split(|u| *u == 0)
            .take_while(|v| !v.is_empty())
            .map(String::from_utf16_lossy)
            .collect(),
    )
}

/// The folder a process works in: the parameters' CurrentDirectory.DosPath, a UNICODE_STRING at
/// 0x38 (its Length first, its Buffer at 0x40).
pub fn cwd(pid: u32) -> Option<String> {
    let (p, params) = params(pid)?;
    let mut len = [0u8; 2];
    read(&p, params + 0x38, &mut len)?;
    let mut bytes = vec![0u8; usize::from(u16::from_ne_bytes(len))];
    read(&p, word(&p, params + 0x40)?, &mut bytes)?;
    Some(String::from_utf16_lossy(&units(&bytes)))
}
