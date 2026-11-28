//! `brigadier-remote`, the phone gateway: unix.rs, confined by macOS's `sandbox.sb` from outside
//! and on Linux by itself first (linux.rs). Remote access isn't on Windows yet.

#[cfg(target_os = "linux")]
mod linux;
#[cfg(unix)]
mod unix;

#[cfg(unix)]
fn main() {
    #[cfg(target_os = "linux")]
    if let Err(e) = linux::confine() {
        eprintln!("brigadier-remote: {e}");
        std::process::exit(1)
    }
    unix::main()
}

#[cfg(not(unix))]
fn main() {
    eprintln!("brigadier-remote: remote access isn't on this system yet.");
    std::process::exit(1)
}
