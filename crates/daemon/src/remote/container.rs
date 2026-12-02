//! Windows: the gateway in an AppContainer of its own, "Brigadier.Gateway" [beat-competitors D132].
//! It may open none of this user's files, pipes or keys (only what grants app containers, or it
//! by name: its own program, below, and its two channels), so neither the daemon's pipe nor the
//! data folder. It is handed no handle: its channels are pipes it opens by a random name, so
//! nothing this daemon makes inheritable for its other children can reach it, or they its channels. It may take
//! connections from this network and make them out (its two capabilities), but reach nothing on
//! this computer's loopback. It runs in a job of its own that lets it start no process and ends
//! it when this daemon goes, nested in any job the daemon is in (no breakaway).
//!
//! std's `Command` (and so `spawn::windowless`) can't give a process an AppContainer, so it is
//! made here, windowless as `windowless` makes the rest (CREATE_NO_WINDOW).

use brigadier_frames::win::{Handle, wide};
use brigadier_frames::wire::{self, Stream};
use std::io;
use std::mem::{size_of, size_of_val, zeroed};
use std::path::Path;
use std::ptr::{null, null_mut};
use std::time::{Duration, Instant};
use windows_sys::Win32::Foundation::{LocalFree, WAIT_OBJECT_0};
use windows_sys::Win32::Security::Authorization::{
    ConvertSidToStringSidW, ConvertStringSidToSidW, EXPLICIT_ACCESS_W, GRANT_ACCESS,
    GetNamedSecurityInfoW, NO_MULTIPLE_TRUSTEE, SE_FILE_OBJECT, SetEntriesInAclW,
    SetNamedSecurityInfoW, TRUSTEE_IS_SID, TRUSTEE_IS_WELL_KNOWN_GROUP, TRUSTEE_W,
};
use windows_sys::Win32::Security::Isolation::{
    CreateAppContainerProfile, DeriveAppContainerSidFromAppContainerName,
};
use windows_sys::Win32::Security::{
    DACL_SECURITY_INFORMATION, FreeSid, NO_INHERITANCE, PSID, SECURITY_CAPABILITIES,
    SID_AND_ATTRIBUTES,
};
use windows_sys::Win32::Storage::FileSystem::{FILE_GENERIC_EXECUTE, FILE_GENERIC_READ};
use windows_sys::Win32::System::JobObjects::{
    CreateJobObjectW, JOB_OBJECT_LIMIT_ACTIVE_PROCESS, JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION,
    JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
    JobObjectExtendedLimitInformation, SetInformationJobObject,
};
use windows_sys::Win32::System::Threading::{
    CREATE_NO_WINDOW, CREATE_SUSPENDED, CREATE_UNICODE_ENVIRONMENT, CreateProcessW,
    DeleteProcThreadAttributeList, EXTENDED_STARTUPINFO_PRESENT, INFINITE,
    InitializeProcThreadAttributeList, PROC_THREAD_ATTRIBUTE_JOB_LIST,
    PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES, PROCESS_INFORMATION, ResumeThread, STARTUPINFOEXW,
    TerminateProcess, UpdateProcThreadAttribute, WaitForSingleObject,
};

const NAME: &str = "Brigadier.Gateway";
/// internetClient (out to the relay), internetClientServer (Direct's phones in from the internet),
/// privateNetworkClientServer (phones in, on this network).
const CAPABILITIES: [&str; 3] = ["S-1-15-3-1", "S-1-15-3-2", "S-1-15-3-3"];
const SE_GROUP_ENABLED: u32 = 4;
/// How long it has to open both channels once let run, as gateway.rs waits for its ready.
const STUCK: Duration = Duration::from_secs(5);
/// The environment the gateway gets: where Windows and this user's profile are, nothing else.
const SYSTEM_ENV: [&str; 10] = [
    "SystemRoot",
    "SystemDrive",
    "windir",
    "ALLUSERSPROFILE",
    "ProgramData",
    "USERPROFILE",
    "APPDATA",
    "LOCALAPPDATA",
    "TEMP",
    "TMP",
];

/// The gateway: its process, and the job whose last handle, this, ends it.
pub(super) struct Child {
    process: Handle,
    _job: Handle,
    pid: u32,
}

impl Child {
    pub(super) fn id(&self) -> u32 {
        self.pid
    }

    pub(super) fn try_wait(&mut self) -> io::Result<Option<()>> {
        Ok((unsafe { WaitForSingleObject(self.process.0, 0) } == WAIT_OBJECT_0).then_some(()))
    }

    pub(super) fn kill(&mut self) -> io::Result<()> {
        ok(unsafe { TerminateProcess(self.process.0, 1) })
    }

    pub(super) fn wait(&mut self) -> io::Result<()> {
        unsafe { WaitForSingleObject(self.process.0, INFINITE) };
        Ok(())
    }
}

fn ok(done: i32) -> io::Result<()> {
    match done {
        0 => Err(io::Error::last_os_error()),
        _ => Ok(()),
    }
}

fn win32(error: u32) -> io::Result<()> {
    match error {
        0 => Ok(()),
        e => Err(io::Error::from_raw_os_error(e as i32)),
    }
}

/// A SID FreeSid or LocalFree frees.
struct Sid(PSID, bool);

impl Drop for Sid {
    fn drop(&mut self) {
        match self.1 {
            true => unsafe { FreeSid(self.0) },
            false => unsafe { LocalFree(self.0) },
        };
    }
}

/// The container's SID, its profile made the first time.
fn container() -> io::Result<Sid> {
    let name = wide(NAME);
    let what = wide("The phone gateway of Brigadier");
    let mut sid = null_mut();
    let mut hr = unsafe {
        CreateAppContainerProfile(
            name.as_ptr(),
            name.as_ptr(),
            what.as_ptr(),
            null(),
            0,
            &mut sid,
        )
    };
    // HRESULT_FROM_WIN32(ERROR_ALREADY_EXISTS)
    if hr as u32 == 0x8007_00B7 {
        hr = unsafe { DeriveAppContainerSidFromAppContainerName(name.as_ptr(), &mut sid) };
    }
    if hr < 0 {
        return Err(io::Error::from_raw_os_error(hr));
    }
    Ok(Sid(sid, true))
}

/// The container's package SID, as Windows Firewall's rule names it.
pub(super) fn package() -> io::Result<String> {
    let sid = container()?;
    let mut s = null_mut();
    ok(unsafe { ConvertSidToStringSidW(sid.0, &mut s) })?;
    let len = (0..).take_while(|&i| unsafe { *s.add(i) } != 0).count();
    let text = String::from_utf16_lossy(unsafe { std::slice::from_raw_parts(s, len) });
    unsafe { LocalFree(s.cast()) };
    Ok(text)
}

/// Lets the container read and run `program`, and nothing else of this user's.
fn grant(program: &Path, sid: &Sid) -> io::Result<()> {
    let path = wide(program);
    let (mut dacl, mut sd) = (null_mut(), null_mut());
    win32(unsafe {
        GetNamedSecurityInfoW(
            path.as_ptr(),
            SE_FILE_OBJECT,
            DACL_SECURITY_INFORMATION,
            null_mut(),
            null_mut(),
            &mut dacl,
            null_mut(),
            &mut sd,
        )
    })?;
    let access = EXPLICIT_ACCESS_W {
        grfAccessPermissions: FILE_GENERIC_READ | FILE_GENERIC_EXECUTE,
        grfAccessMode: GRANT_ACCESS,
        grfInheritance: NO_INHERITANCE,
        Trustee: TRUSTEE_W {
            pMultipleTrustee: null_mut(),
            MultipleTrusteeOperation: NO_MULTIPLE_TRUSTEE,
            TrusteeForm: TRUSTEE_IS_SID,
            TrusteeType: TRUSTEE_IS_WELL_KNOWN_GROUP,
            ptstrName: sid.0.cast(),
        },
    };
    let mut new = null_mut();
    let made = win32(unsafe { SetEntriesInAclW(1, &access, dacl, &mut new) }).and_then(|()| {
        win32(unsafe {
            SetNamedSecurityInfoW(
                path.as_ptr(),
                SE_FILE_OBJECT,
                DACL_SECURITY_INFORMATION,
                null_mut(),
                null_mut(),
                new,
                null(),
            )
        })
    });
    unsafe {
        LocalFree(new.cast());
        LocalFree(sd);
    }
    made
}

/// Starts `program` confined, given `port` to listen on: the gateway, its channel to read and its
/// channel to write. Created in its job (so never outside it, even if this daemon dies at once) and
/// suspended, then let run.
pub(super) fn spawn(program: &Path, port: u16, dev: bool) -> io::Result<(Child, Stream, Stream)> {
    // Each step named in its failure, for Connections' one line.
    let step = |name: &'static str| move |e: io::Error| io::Error::other(format!("{name}: {e}"));
    let job = job().map_err(step("its job"))?;
    let sid = container().map_err(step("its AppContainer"))?;
    grant(program, &sid).map_err(step("its program's access"))?;
    // Its two channels by name, random so none can be guessed before it is made.
    let mut token = [0u8; 16];
    getrandom::fill(&mut token).map_err(|e| io::Error::other(e.to_string()))?;
    let token: String = token.iter().map(|b| format!("{b:02x}")).collect();
    let names = [0, 1].map(|n| format!(r"\\.\pipe\brigadier-gateway-{token}-{n}"));
    let to = wire::pair_for(sid.0, &names[0], false).map_err(step("its channel"))?;
    let from = wire::pair_for(sid.0, &names[1], true).map_err(step("its channel"))?;
    let mut caps = vec![];
    for cap in CAPABILITIES {
        let mut s = null_mut();
        ok(unsafe { ConvertStringSidToSidW(wide(cap).as_ptr(), &mut s) })?;
        caps.push(Sid(s, false));
    }
    let mut groups: Vec<SID_AND_ATTRIBUTES> = caps
        .iter()
        .map(|c| SID_AND_ATTRIBUTES {
            Sid: c.0,
            Attributes: SE_GROUP_ENABLED,
        })
        .collect();
    let security = SECURITY_CAPABILITIES {
        AppContainerSid: sid.0,
        Capabilities: groups.as_mut_ptr(),
        CapabilityCount: groups.len() as u32,
        Reserved: 0,
    };
    let mut size = 0;
    unsafe { InitializeProcThreadAttributeList(null_mut(), 2, 0, &mut size) };
    let mut list = vec![0usize; size.div_ceil(size_of::<usize>())];
    let attrs = list.as_mut_ptr().cast();
    ok(unsafe { InitializeProcThreadAttributeList(attrs, 2, 0, &mut size) })?;
    let set = |attr: u32, at: *const core::ffi::c_void, len: usize| {
        ok(unsafe {
            UpdateProcThreadAttribute(attrs, 0, attr as usize, at, len, null_mut(), null())
        })
    };
    let made = set(
        PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES,
        (&raw const security).cast(),
        size_of::<SECURITY_CAPABILITIES>(),
    )
    .and_then(|()| {
        set(
            PROC_THREAD_ATTRIBUTE_JOB_LIST,
            (&raw const job.0).cast(),
            size_of_val(&job.0),
        )
    })
    .and_then(|()| {
        let mut info: STARTUPINFOEXW = unsafe { zeroed() };
        info.StartupInfo.cb = size_of::<STARTUPINFOEXW>() as u32;
        info.lpAttributeList = attrs;
        // Only the system's own folders, no secret: Winsock needs SystemRoot, and Windows points
        // the profile ones at the container's own folders, failing where they are missing.
        let mut env: Vec<String> = (SYSTEM_ENV.iter())
            .filter_map(|key| Some(format!("{key}={}\0", std::env::var(key).ok()?)))
            .collect();
        if dev {
            env.push("BRIGADIER_RELAY_DEV=1\0".into());
        }
        // Windows asks for the block sorted, case aside.
        env.sort_by_key(|e| e.to_uppercase());
        let env: Vec<u16> = (env.concat() + "\0").encode_utf16().collect();
        let mut line = wide(format!(
            "\"{}\" {port} {} {}",
            program.display(),
            names[0],
            names[1]
        ));
        let mut made: PROCESS_INFORMATION = unsafe { zeroed() };
        let flags = CREATE_SUSPENDED
            | CREATE_NO_WINDOW
            | EXTENDED_STARTUPINFO_PRESENT
            | CREATE_UNICODE_ENVIRONMENT;
        ok(unsafe {
            CreateProcessW(
                wide(program).as_ptr(),
                line.as_mut_ptr(),
                null(),
                null(),
                0,
                flags,
                env.as_ptr().cast(),
                null(),
                &info.StartupInfo,
                &mut made,
            )
        })
        .map(|()| made)
        .map_err(step("starting it"))
    });
    unsafe { DeleteProcThreadAttributeList(attrs) };
    let made = made?;
    let (process, thread) = (Handle(made.hProcess), Handle(made.hThread));
    if unsafe { ResumeThread(thread.0) } == u32::MAX {
        let e = io::Error::last_os_error();
        unsafe { TerminateProcess(process.0, 1) };
        return Err(e);
    }
    // Both channels opened by it, and by nothing else, within the bound; else it is ended here.
    let end = Instant::now() + STUCK;
    let opened = to
        .connect(made.dwProcessId, STUCK)
        .and_then(|to| {
            let left = end.saturating_duration_since(Instant::now());
            Ok((to, from.connect(made.dwProcessId, left)?))
        })
        .map_err(step("its channel"));
    let (to, from) = match opened {
        Ok(ends) => ends,
        Err(e) => {
            unsafe { TerminateProcess(process.0, 1) };
            return Err(e);
        }
    };
    let child = Child {
        process,
        _job: job,
        pid: made.dwProcessId,
    };
    Ok((child, from, to))
}

/// An unnamed job, so no sweep of named jobs lists it: one process, ended with its last handle.
fn job() -> io::Result<Handle> {
    // Must stay unnamed: the leftover sweep can't see it; named, the gateway drill needs a Windows sweep case.
    let job = brigadier_frames::win::handle(unsafe { CreateJobObjectW(null(), null()) })
        .ok_or_else(io::Error::last_os_error)?;
    let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = unsafe { zeroed() };
    info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_ACTIVE_PROCESS
        | JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        | JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION;
    info.BasicLimitInformation.ActiveProcessLimit = 1;
    let at = (&raw const info).cast();
    let len = size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32;
    ok(unsafe { SetInformationJobObject(job.0, JobObjectExtendedLimitInformation, at, len) })?;
    Ok(job)
}
