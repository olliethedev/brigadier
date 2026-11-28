//! What a process got from its parent's handles, let go of at its start [D197].

use super::{Handle, basic};
use std::mem::{size_of, size_of_val};
use windows_sys::Wdk::System::Threading::{NtQueryInformationProcess, ProcessHandleInformation};
use windows_sys::Win32::Foundation::{
    CloseHandle, HANDLE, HANDLE_FLAG_INHERIT, INVALID_HANDLE_VALUE, SetHandleInformation,
};
use windows_sys::Win32::System::Console::{
    GetStdHandle, STD_ERROR_HANDLE, STD_INPUT_HANDLE, STD_OUTPUT_HANDLE,
};
use windows_sys::Win32::System::Threading::GetCurrentProcess;

/// Closes every handle this process inherited but its stdin, stdout and stderr, and keeps those out
/// of what its children inherit. A parent that hands on all it can (Electron's child_process, a
/// terminal, an agent's shell) gives us its sockets and pipes: we'd hold them, and pass them to
/// every host and agent, long after it has gone [D197]. A child given one of our std handles still
/// gets it, as std hands it a copy of its own. Run first, before anything is opened or started.
pub fn private_handles() {
    /// `PROCESS_HANDLE_TABLE_ENTRY_INFO`.
    #[repr(C)]
    struct Entry {
        value: HANDLE,
        count: usize,
        pointers: usize,
        access: u32,
        kind: u32,
        attributes: u32,
        reserved: u32,
    }
    const OBJ_INHERIT: u32 = 2;
    let std = [STD_INPUT_HANDLE, STD_OUTPUT_HANDLE, STD_ERROR_HANDLE]
        .map(|id| unsafe { GetStdHandle(id) });
    for &h in &std {
        if !h.is_null() && h != INVALID_HANDLE_VALUE {
            unsafe { SetHandleInformation(h, HANDLE_FLAG_INHERIT, 0) };
        }
    }
    let me = std::mem::ManuallyDrop::new(Handle(unsafe { GetCurrentProcess() }));
    let Some(basic) = basic(&me) else { return };
    // Its own, opened inheritable for it: its console's and its current folder's. x64 offsets:
    // PEB.ProcessParameters at 0x20; its ConsoleHandle at 0x10, CurrentDirectory.Handle at 0x48.
    let params = unsafe { *((basic.peb + 0x20) as *const usize) };
    let own = [0x10, 0x48].map(|at| unsafe { *((params + at) as *const HANDLE) });
    // A snapshot of its handles (Windows 8 on), asked again while it's too small.
    let mut buf = vec![0usize; 1 << 12];
    loop {
        let (bytes, mut len) = (size_of_val(buf.as_slice()) as u32, 0);
        let at = buf.as_mut_ptr().cast();
        let status = unsafe {
            NtQueryInformationProcess(me.0, ProcessHandleInformation, at, bytes, &mut len)
        };
        // STATUS_INFO_LENGTH_MISMATCH, STATUS_BUFFER_TOO_SMALL
        if [0xC000_0004_u32, 0xC000_0023].contains(&(status as u32)) {
            let more = (len as usize / size_of::<usize>() + 1024).max(buf.len() * 2);
            buf.resize(more, 0);
            continue;
        }
        if status < 0 {
            return;
        }
        break;
    }
    // `PROCESS_HANDLE_SNAPSHOT_INFORMATION`: a count, a reserved word, then the entries.
    let entries =
        unsafe { std::slice::from_raw_parts(buf.as_ptr().add(2).cast::<Entry>(), buf[0]) };
    for e in entries {
        if e.attributes & OBJ_INHERIT != 0 && !std.contains(&e.value) && !own.contains(&e.value) {
            unsafe { CloseHandle(e.value) };
        }
    }
}
