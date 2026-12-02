//! A session's site on the phone, live [D5, D9, D12, D16]: the phone's web view reaches one of the
//! session's Local servers through this stream, as a preview tunnel does. `run ["site",
//! <session>, <port>]` (power "site", on unless switched off on the computer) grants this stream that one port; under the grant alone the phone opens TCP connections to it
//! (`tcp_open {cid}`), writes (`tcp {cid, d}`), acks what it took (`tcp_ack {cid, n}`) and closes
//! them (`tcp_close {cid}`). The daemon connects only to loopback on the granted port and sends
//! what it reads as `{tcp: cid, n, z|d}` (`n` bytes, raw deflate when smaller) and `{tcp: cid, end}`. A grant
//! ends when the phone leaves (`site_stop`), opens another, the switch goes off, its sign-in ends or
//! the stream does: its connections are shut with it (`Drop`). Opening needs no Face ID, only the
//! switch [D19, D20]; each opening goes into the device's Activity.

use super::allow::{Ctx, REFUSED, plain};
use super::fresh;
use super::link::{self, Stream};
use super::{STATE, State, devices, powers};
use base64::Engine;
use base64::engine::general_purpose::STANDARD as B64;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{Ipv4Addr, Ipv6Addr, Shutdown, SocketAddr, TcpStream};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, SyncSender};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant};

/// Proposed: bytes a connection may have on the way to the phone unacked, the most read at once,
/// and connections a grant may hold (a browser opens about 6 per host).
const WINDOW: u64 = 256 * 1024;
const PIECE: usize = 32 * 1024;
const CONNS: usize = 16;
/// Phone writes a connection may have queued for the site; past it the site isn't reading and the connection ends.
const QUEUE: usize = 64;
const CONNECT: Duration = Duration::from_secs(2);

static MADE: AtomicU64 = AtomicU64::new(0);

pub(super) struct Grant {
    port: u16,
    signed: Instant,
    conns: HashMap<u64, Conn>,
}

struct Conn {
    key: u64,
    tcp: TcpStream,
    flow: Arc<(Mutex<Flow>, Condvar)>,
    /// To the connection's writer, so a site that stops reading never blocks `STATE`.
    to: SyncSender<Vec<u8>>,
}

#[derive(Default)]
struct Flow {
    unacked: u64,
    gone: bool,
}

impl Drop for Conn {
    fn drop(&mut self) {
        let _ = self.tcp.shutdown(Shutdown::Both);
        self.flow.0.lock().unwrap().gone = true;
        self.flow.1.notify_all();
    }
}

/// The port of a session's Local server, as the New tab lists them (`jobs <id> servers`): plain
/// http on a loopback name only.
fn listed(cx: &Ctx, owner: &str, port: u16) -> bool {
    let all = brigadier::run(cx.data, &["jobs".into(), owner.into(), "servers".into()]);
    let servers = all.ok().map(|a| a["servers"].clone()).unwrap_or_default();
    (servers.as_array().into_iter().flatten()).any(|url| {
        (url.as_str().and_then(|u| u.strip_prefix("http://")))
            .is_some_and(|rest| port_of(rest.split('/').next().unwrap_or("")) == Some(port))
    })
}

/// An http origin's port; with none (`localhost`, `[::1]`), HTTP's 80.
fn port_of(origin: &str) -> Option<u16> {
    match origin.rsplit_once(':') {
        Some((_, p)) if !p.ends_with(']') => p.parse().ok(),
        _ => Some(80),
    }
}

/// `run ["site", <session>, <port>]`: the port it may have, or why not.
pub(super) fn port(cx: &Ctx, args: &[String]) -> Result<u16, &'static str> {
    let [_, owner, port] = args else {
        return Err(REFUSED);
    };
    cx.visible(owner)?;
    plain(port)?;
    let port: u16 = port.parse().map_err(|_| REFUSED)?;
    if !switched_on(cx.data, cx.device) {
        return Err(fresh::OFF);
    }
    if !listed(cx, owner, port) {
        return Err("That site isn't running now");
    }
    Ok(port)
}

/// The signature passed: this stream holds that port now, any grant before it ended.
pub(super) fn grant(stream: &mut Stream, port: u16, signed: Option<Instant>) {
    stream.site = signed.map(|signed| Grant {
        port,
        signed,
        conns: HashMap::new(),
    });
}

/// How this stream reaches the computer, and the relay's month, for the preview's line.
pub(super) fn shown(s: &State, id: u32) -> Value {
    let source = s.streams.get(&id).map_or("", |st| st.source.as_str());
    let via = match () {
        _ if source.starts_with("relay:") => "relay",
        _ if super::route::tailnet(source) => "tailscale",
        _ => "wifi",
    };
    json!({"via": via, "usage": s.relay.usage})
}

fn switched_on(data: &std::path::Path, device: &str) -> bool {
    devices::find(data, device).is_some_and(|d| powers::on(&d, "site"))
}

/// `site_stop`, `tcp_open`, `tcp`, `tcp_ack` and `tcp_close`. Returns the reply, if one is owed.
pub(super) fn op(s: &mut State, id: u32, req: &Value) -> Option<Value> {
    let data = s.data.clone();
    let signed = super::terminal::signed_in(s, s.streams.get(&id));
    let stream = s.streams.get_mut(&id)?;
    let op = req["op"].as_str().unwrap_or("");
    if op == "site_stop" {
        stream.site = None;
        return Some(json!({"ok": true}));
    }
    let cid = req["cid"].as_u64();
    // A grant made in an earlier sign-in holds nothing.
    if stream
        .site
        .as_ref()
        .is_some_and(|g| Some(g.signed) != signed)
    {
        stream.site = None;
    }
    let Some(grant) = stream.site.as_mut() else {
        return (op == "tcp_open").then(|| json!({"ok": false, "error": fresh::NEEDS}));
    };
    match (op, cid) {
        ("tcp_open", Some(cid)) => {
            if !switched_on(&data, &stream.device) {
                stream.site = None;
                return Some(json!({"ok": false, "error": fresh::OFF}));
            }
            if grant.conns.len() >= CONNS || grant.conns.contains_key(&cid) {
                return Some(json!({"ok": false, "error": "busy"}));
            }
            let Some(tcp) = connect(grant.port) else {
                return Some(json!({"ok": false, "error": "That site isn't answering"}));
            };
            let (key, flow) = (MADE.fetch_add(1, Ordering::SeqCst), Arc::default());
            let from = tcp.try_clone().ok()?;
            let mut into = tcp.try_clone().ok()?;
            let _ = tcp.set_write_timeout(Some(Duration::from_secs(5)));
            let (to, queue) = mpsc::sync_channel::<Vec<u8>>(QUEUE);
            let conn = Conn {
                key,
                tcp,
                flow: Arc::clone(&flow),
                to,
            };
            grant.conns.insert(cid, conn);
            thread::spawn(move || pump(id, cid, key, from, flow));
            // A failed write shuts the socket, so `pump` reads 0 and ends the connection.
            thread::spawn(move || {
                for bytes in queue {
                    if into.write_all(&bytes).is_err() {
                        let _ = into.shutdown(Shutdown::Both);
                        return;
                    }
                }
            });
            let mut answer = shown(s, id);
            answer["ok"] = true.into();
            Some(answer)
        }
        ("tcp", Some(cid)) => {
            let bytes = B64
                .decode(req["d"].as_str().unwrap_or(""))
                .unwrap_or_default();
            let wrote = (grant.conns.get(&cid)).map(|c| c.to.try_send(bytes).is_ok());
            if wrote == Some(false) {
                grant.conns.remove(&cid);
                let _ = link::reply(s, id, &json!({"tcp": cid, "end": true}));
            }
            None
        }
        ("tcp_ack", Some(cid)) => {
            if let Some(c) = grant.conns.get(&cid) {
                let mut flow = c.flow.0.lock().unwrap();
                flow.unacked = flow.unacked.saturating_sub(req["n"].as_u64().unwrap_or(0));
                c.flow.1.notify_all();
            }
            None
        }
        ("tcp_close", Some(cid)) => {
            grant.conns.remove(&cid);
            None
        }
        _ => Some(json!({"ok": false, "error": REFUSED})),
    }
}

/// The site's port on loopback, IPv4 first, as `servers::answers` checks it.
fn connect(port: u16) -> Option<TcpStream> {
    let v4 = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    let v6 = SocketAddr::from((Ipv6Addr::LOCALHOST, port));
    [v4, v6]
        .iter()
        .find_map(|a| TcpStream::connect_timeout(a, CONNECT).ok())
}

/// What the site sends on connection `cid`, to the phone, within its window, until either side ends.
fn pump(id: u32, cid: u64, key: u64, mut tcp: TcpStream, flow: Arc<(Mutex<Flow>, Condvar)>) {
    let mut buf = vec![0; PIECE];
    loop {
        {
            let mut f = flow.0.lock().unwrap();
            while f.unacked >= WINDOW && !f.gone {
                f = flow.1.wait(f).unwrap();
            }
            if f.gone {
                return;
            }
        }
        let n = tcp.read(&mut buf).unwrap_or(0);
        let mut s = STATE.lock().unwrap();
        let signed = super::terminal::signed_in(&s, s.streams.get(&id));
        let Some(grant) = (s.streams.get_mut(&id))
            .and_then(|st| st.site.as_mut())
            .filter(|g| {
                Some(g.signed) == signed && g.conns.get(&cid).is_some_and(|c| c.key == key)
            })
        else {
            return;
        };
        let frame = match n {
            0 => {
                grant.conns.remove(&cid);
                json!({"tcp": cid, "end": true})
            }
            n => {
                flow.0.lock().unwrap().unacked += n as u64;
                let packed = miniz_oxide::deflate::compress_to_vec(&buf[..n], 6);
                match packed.len() < n {
                    true => json!({"tcp": cid, "n": n, "z": B64.encode(packed)}),
                    false => json!({"tcp": cid, "n": n, "d": B64.encode(&buf[..n])}),
                }
            }
        };
        if link::reply(&mut s, id, &frame).is_err() || n == 0 {
            return;
        }
    }
}

/// The switch went off on the computer: each of the device's streams gives up its grant, and the
/// phone hears each open connection end, so no page waits on it.
pub(super) fn off(s: &mut State, device: &str) {
    let ended: Vec<(u32, u64)> = (s.streams.iter_mut())
        .filter(|(_, st)| st.device == device)
        .filter_map(|(id, st)| Some((*id, st.site.take()?)))
        .flat_map(|(id, grant)| grant.conns.into_keys().map(move |cid| (id, cid)))
        .collect();
    for (id, cid) in ended {
        let _ = link::reply(s, id, &json!({"tcp": cid, "end": true}));
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn port_of() {
        assert_eq!(super::port_of("localhost:5173"), Some(5173));
        assert_eq!(super::port_of("[::1]:3000"), Some(3000));
        assert_eq!(super::port_of("localhost"), Some(80));
        assert_eq!(super::port_of("[::1]"), Some(80));
    }
}
