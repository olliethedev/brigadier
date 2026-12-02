//! Windows: the daemon's channel is two pipes it names on the command line, one read and one
//! written (so a read waiting never holds up a write), opened here: it is handed no handle. It
//! binds its own listener, as an AppContainer can be given no socket: on every interface, IPv4
//! too, at the port the daemon names if free.

use std::fs::OpenOptions;
use std::io;
use std::net::{Ipv6Addr, SocketAddr, TcpListener, UdpSocket};

pub fn main() {
    let mut args = std::env::args().skip(1);
    let port = args.next().and_then(|p| p.parse().ok());
    let mut open = |write: bool| {
        (args.next())
            .and_then(|name| OpenOptions::new().read(!write).write(write).open(name).ok())
            .unwrap_or_else(|| std::process::exit(1))
    };
    let from = open(false);
    let to = open(true);
    let listener = port
        .map_or_else(|| listen(0), listen)
        .or_else(|_| listen(0));
    let (Ok(listener), Ok(udp)) = (listener, udp()) else {
        std::process::exit(1)
    };
    super::serve::serve(Box::new(to), from, listener, udp)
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

/// Direct's UDP socket, any port, IPv4 too.
fn udp() -> io::Result<UdpSocket> {
    use socket2::{Domain, Socket, Type};
    let socket = Socket::new(Domain::IPV6, Type::DGRAM, None)?;
    socket.set_only_v6(false)?;
    socket.bind(&SocketAddr::from((Ipv6Addr::UNSPECIFIED, 0)).into())?;
    Ok(socket.into())
}
