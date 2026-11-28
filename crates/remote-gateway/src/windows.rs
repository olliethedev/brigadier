//! Windows: the daemon's channel is two pipes, read as stdin and written as stdout (one handle
//! each, so a read waiting never holds up a write). It binds its own listener, as an AppContainer
//! can be given no socket: on every interface, IPv4 too, at the port the daemon names if free.

use std::fs::File;
use std::io;
use std::net::{Ipv6Addr, SocketAddr, TcpListener};
use std::os::windows::io::AsHandle;

pub fn main() {
    let port = std::env::args().nth(1).and_then(|p| p.parse().ok());
    let listener = port
        .map_or_else(|| listen(0), listen)
        .or_else(|_| listen(0));
    let handle = |h: io::Result<_>| h.map(File::from).unwrap_or_else(|_| std::process::exit(1));
    let from = handle(io::stdin().as_handle().try_clone_to_owned());
    let to = handle(io::stdout().as_handle().try_clone_to_owned());
    let Ok(listener) = listener else {
        std::process::exit(1)
    };
    super::serve::serve(Box::new(to), from, listener)
}

/// `[::]:port`, taking IPv4 as macOS and Linux do (Windows makes it IPv6-only unless told).
fn listen(port: u16) -> io::Result<TcpListener> {
    use socket2::{Domain, Socket, Type};
    let socket = Socket::new(Domain::IPV6, Type::STREAM, None)?;
    socket.set_only_v6(false)?;
    socket.bind(&SocketAddr::from((Ipv6Addr::UNSPECIFIED, port)).into())?;
    socket.listen(128)?;
    Ok(socket.into())
}
