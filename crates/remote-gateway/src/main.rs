//! `brigadier-remote`, the phone gateway (serve.rs): confined by macOS's `sandbox.sb` from outside,
//! on Linux by itself first (linux.rs), and on Windows by the AppContainer and job the daemon
//! starts it in (windows.rs).

#[cfg(target_os = "linux")]
mod linux;
mod serve;
#[cfg(windows)]
mod windows;

/// Inherited from the daemon: 3, its end of a socket pair to the daemon; 4, the TCP listener the
/// daemon bound on every interface; 5, the UDP socket it bound for Direct.
#[cfg(unix)]
fn main() {
    use std::net::{TcpListener, UdpSocket};
    use std::os::unix::io::FromRawFd;
    use std::os::unix::net::UnixStream;
    #[cfg(target_os = "linux")]
    if let Err(e) = linux::confine() {
        eprintln!("brigadier-remote: {e}");
        std::process::exit(1)
    }
    let (daemon, listener, udp) = unsafe {
        (
            UnixStream::from_raw_fd(3),
            TcpListener::from_raw_fd(4),
            UdpSocket::from_raw_fd(5),
        )
    };
    let reader = daemon.try_clone().unwrap_or_else(|_| std::process::exit(1));
    serve::serve(Box::new(daemon), reader, listener, udp)
}

#[cfg(windows)]
fn main() {
    windows::main()
}
