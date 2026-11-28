//! Windows: Windows Firewall lets phones in to the gateway only with a rule for it, which needs
//! the owner's yes through Windows' own elevation prompt, once [beat-competitors D132]. The rule
//! names the gateway's program, the Private profile, and only this network's own subnet and
//! Tailscale's ranges (the gateway's own `near` takes no one else). Brigadier's relay needs none.

use std::io;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};

const RULE: &str = "Brigadier phone gateway";
/// One prompt at a time: a second Allow while one is up is turned down.
static ASKING: AtomicBool = AtomicBool::new(false);

fn program() -> io::Result<PathBuf> {
    brigadier_frames::canonical(brigadier_frames::beside("brigadier-remote"))
}

/// Windows' own program in System32, by its full path: never one a folder searched first could plant.
fn system(name: &str) -> PathBuf {
    use windows_sys::Win32::System::SystemInformation::GetSystemDirectoryW;
    let mut buf = [0u16; 260];
    let n = unsafe { GetSystemDirectoryW(buf.as_mut_ptr(), buf.len() as u32) } as usize;
    let dir = String::from_utf16_lossy(&buf[..n.min(buf.len())]);
    PathBuf::from(if n == 0 {
        r"C:\Windows\System32".into()
    } else {
        dir
    })
    .join(name)
}

/// Whether an enabled rule lets phones in to this gateway: inbound, allow, on the Private profile
/// (or every one), for this program. Read from the rules' fields, not netsh's words, which are the
/// system's language.
/// Its output is UTF-8, as it is read, whatever the system's code page.
pub(super) fn allowed() -> bool {
    let script = format!(
        "[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false; \
         Get-NetFirewallRule -DisplayName '{RULE}' -ErrorAction SilentlyContinue | Where-Object {{ \
         $_.Enabled -eq 'True' -and $_.Direction -eq 'Inbound' -and $_.Action -eq 'Allow' -and \
         (([int]$_.Profile -eq 0) -or ([int]$_.Profile -band 2)) }} \
         | Get-NetFirewallApplicationFilter | ForEach-Object {{ $_.Program }}"
    );
    let shell = system(r"WindowsPowerShell\v1.0\powershell.exe");
    let (Ok(program), Ok(out)) = (
        program(),
        brigadier_frames::spawn::windowless(shell)
            .args(["-NoProfile", "-NonInteractive", "-Command", &script])
            .output(),
    ) else {
        return false;
    };
    let program = program.to_string_lossy().to_lowercase();
    (String::from_utf8_lossy(&out.stdout).lines()).any(|p| p.trim().to_lowercase() == program)
}

/// Adds the rule through the elevation prompt, waiting for the owner's answer and netsh's.
pub(super) fn allow() -> Result<(), String> {
    if ASKING.swap(true, Ordering::SeqCst) {
        return Err("Windows is already asking: answer its prompt.".into());
    }
    let done = ask();
    ASKING.store(false, Ordering::SeqCst);
    done
}

fn ask() -> Result<(), String> {
    use brigadier_frames::win::{handle, wide};
    use windows_sys::Win32::System::Threading::{
        GetExitCodeProcess, INFINITE, WaitForSingleObject,
    };
    use windows_sys::Win32::UI::Shell::{
        SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW, ShellExecuteExW,
    };
    let program = program().map_err(|e| e.to_string())?;
    let params = wide(format!(
        "advfirewall firewall add rule name=\"{RULE}\" dir=in action=allow enable=yes \
         profile=private protocol=tcp program=\"{}\" \
         remoteip=localsubnet,100.64.0.0/10,fd7a:115c:a1e0::/48",
        program.display()
    ));
    let (verb, file) = (wide("runas"), wide(system("netsh.exe")));
    let mut info: SHELLEXECUTEINFOW = unsafe { std::mem::zeroed() };
    info.cbSize = size_of::<SHELLEXECUTEINFOW>() as u32;
    info.fMask = SEE_MASK_NOCLOSEPROCESS;
    (info.lpVerb, info.lpFile, info.lpParameters) = (verb.as_ptr(), file.as_ptr(), params.as_ptr());
    // SW_HIDE: netsh's console isn't shown; the prompt is Windows' own.
    info.nShow = 0;
    if unsafe { ShellExecuteExW(&mut info) } == 0 {
        return Err(match io::Error::last_os_error().raw_os_error() {
            Some(1223) => "Windows Firewall wasn't changed: the prompt was cancelled.".into(),
            _ => "Windows Firewall couldn't be changed.".into(),
        });
    }
    let mut code = 1;
    if let Some(process) = handle(info.hProcess) {
        unsafe {
            WaitForSingleObject(process.0, INFINITE);
            GetExitCodeProcess(process.0, &mut code);
        }
    }
    match code {
        0 => Ok(()),
        _ => Err("Windows Firewall couldn't be changed.".into()),
    }
}
