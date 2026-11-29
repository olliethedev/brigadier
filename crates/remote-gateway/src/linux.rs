//! The gateway's confinement on Linux, the counterpart of macOS's `sandbox.sb` [beat-competitors
//! D131 D132]: applied by the gateway to itself before it reads a byte, irrevocable, and passed to
//! anything it could start. Landlock: read only the system's libraries and the resolver's files
//! (`/usr`, `/lib*`, `/etc`, systemd-resolved's `/run/systemd/resolve`, the folder `/etc/resolv.conf`
//! resolves to), write nothing, run nothing, bind nothing (the daemon's listener is inherited), TCP
//! out only to 443 and DNS's 53. seccomp: no
//! socket but IPv4 and IPv6 TCP and UDP (so no Unix socket: not `daemon.sock`, the session bus or
//! its keyring), no signal to any other process (I/O signals' owners included), no exec, ptrace,
//! other processes' memory, limits or scheduling, System V IPC or POSIX message queues, kernel
//! keyring, BPF or io_uring, no listen() or TCP Fast Open (both get round
//! Landlock's ports), and no change to any file's mode, owner, times or extended attributes. Weaker than macOS, accepted (D132): TCP 443 on loopback and UDP anywhere are open.
//! Needs Landlock ABI 4 (Linux 6.7); below it the gateway doesn't start.

use std::ffi::CString;
use std::io;
use std::os::unix::ffi::OsStrExt;
use std::path::Path;

/// The line Connections shows where the rules can't be had.
pub const TOO_OLD: &str = "Phone access needs Linux 6.7 or later on this computer.";
/// Its line where Landlock is in the kernel but not in its boot settings' `lsm=`.
pub const OFF: &str =
    "Phone access needs Landlock, which isn't turned on in this computer's Linux boot settings.";

#[repr(C)]
struct Ruleset {
    fs: u64,
    net: u64,
}

#[repr(C, packed)]
struct Beneath {
    allowed: u64,
    parent: i32,
}

#[repr(C)]
struct Port {
    allowed: u64,
    port: u64,
}

const READ_FILE: u64 = 1 << 2;
const READ_DIR: u64 = 1 << 3;
const BIND_TCP: u64 = 1;
const CONNECT_TCP: u64 = 2;
const PATH_BENEATH: i32 = 1;
const NET_PORT: i32 = 2;

/// Landlock's ABI version, or 0 without it; refused where it is built in but left off at boot.
pub fn abi() -> io::Result<i64> {
    let v = unsafe {
        libc::syscall(
            libc::SYS_landlock_create_ruleset,
            std::ptr::null::<u8>(),
            0,
            1,
        )
    };
    if v < 0 && io::Error::last_os_error().raw_os_error() == Some(libc::EOPNOTSUPP) {
        return Err(io::Error::other(OFF));
    }
    Ok(v.max(0))
}

pub fn confine() -> io::Result<()> {
    let abi = abi()?;
    if abi < 4 {
        return Err(io::Error::other(TOO_OLD));
    }
    let check = |r: i64| {
        if r < 0 {
            Err(io::Error::last_os_error())
        } else {
            Ok(r)
        }
    };
    // Every filesystem right this ABI knows: up to truncate (ABI 3), and ioctl on devices from 5.
    let fs = (1u64 << if abi >= 5 { 16 } else { 15 }) - 1;
    // shortcut: a debug build's local relay (BRIGADIER_RELAY_DEV) may use any port, as macOS's
    // profile lets it reach any localhost one; release builds never read this.
    let dev =
        cfg!(debug_assertions) && std::env::var_os("BRIGADIER_RELAY_DEV").is_some_and(|v| v == "1");
    let attr = Ruleset {
        fs,
        net: if dev {
            BIND_TCP
        } else {
            BIND_TCP | CONNECT_TCP
        },
    };
    let size = std::mem::size_of::<Ruleset>();
    let ruleset =
        check(unsafe { libc::syscall(libc::SYS_landlock_create_ruleset, &attr, size, 0) })? as i32;
    // Where /etc/resolv.conf links out of these (NetworkManager's, resolvconf's, netconfig's), its
    // target's folder too: the file is replaced by rename, so a rule on it alone would go stale.
    let resolver = std::fs::canonicalize("/etc/resolv.conf").ok();
    let resolver = resolver
        .as_deref()
        .and_then(Path::parent)
        .filter(|d| *d != Path::new("/"));
    let dirs = ["/usr", "/lib", "/lib64", "/etc", "/run/systemd/resolve"].map(Path::new);
    for dir in dirs.into_iter().chain(resolver) {
        let Ok(path) = CString::new(dir.as_os_str().as_bytes()) else {
            continue;
        };
        let fd = unsafe { libc::open(path.as_ptr(), libc::O_PATH | libc::O_CLOEXEC) };
        if fd < 0 {
            continue;
        }
        let rule = Beneath {
            allowed: READ_FILE | READ_DIR,
            parent: fd,
        };
        let added =
            unsafe { libc::syscall(libc::SYS_landlock_add_rule, ruleset, PATH_BENEATH, &rule, 0) };
        unsafe { libc::close(fd) };
        check(added)?;
    }
    if !dev {
        for port in [443, 53] {
            let rule = Port {
                allowed: CONNECT_TCP,
                port,
            };
            check(unsafe {
                libc::syscall(libc::SYS_landlock_add_rule, ruleset, NET_PORT, &rule, 0)
            })?;
        }
    }
    check(unsafe { libc::prctl(libc::PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) }.into())?;
    check(unsafe { libc::syscall(libc::SYS_landlock_restrict_self, ruleset, 0) })?;
    unsafe { libc::close(ruleset) };
    seccomp()
}

/// Calls libc 0.2 doesn't name on both targets: numbered alike on all since 424.
const FCHMODAT2: i64 = 452;
const SETXATTRAT: i64 = 463;
const REMOVEXATTRAT: i64 = 466;
const F_SETOWN: u32 = 8;
const F_SETSIG: u32 = 10;
const F_SETOWN_EX: u32 = 15;
const FIOSETOWN: u32 = 0x8901;
const SIOCSPGRP: u32 = 0x8902;
const TIOCSTI: u32 = 0x5412;

#[cfg(target_arch = "x86_64")]
const ARCH: u32 = 0xc000_003e;
#[cfg(target_arch = "aarch64")]
const ARCH: u32 = 0xc000_00b7;

fn seccomp() -> io::Result<()> {
    use libc::{
        BPF_ABS, BPF_ALU, BPF_AND, BPF_JEQ, BPF_JGE, BPF_JMP, BPF_JSET, BPF_K, BPF_LD, BPF_RET,
        BPF_W, sock_filter,
    };
    let ld = |at: u32| sock_filter {
        code: (BPF_LD | BPF_W | BPF_ABS) as u16,
        jt: 0,
        jf: 0,
        k: at,
    };
    let jeq = |k: u32, jt: u8, jf: u8| sock_filter {
        code: (BPF_JMP | BPF_JEQ | BPF_K) as u16,
        jt,
        jf,
        k,
    };
    let ret = |k: u32| sock_filter {
        code: (BPF_RET | BPF_K) as u16,
        jt: 0,
        jf: 0,
        k,
    };
    let (allow, refuse) = (
        libc::SECCOMP_RET_ALLOW,
        libc::SECCOMP_RET_ERRNO | libc::EPERM as u32,
    );
    // seccomp_data: nr at 0, arch at 4, argument n's low half at 16 + 8n (little-endian).
    let (nr, arg0) = (0, 16);
    let arg = |n: u32| 16 + 8 * n;
    let me = std::process::id();
    let mut f = vec![
        ld(4),
        jeq(ARCH, 1, 0),
        ret(libc::SECCOMP_RET_KILL_PROCESS),
        ld(nr),
    ];
    // x86_64's x32 calls are numbered from this bit up.
    #[cfg(target_arch = "x86_64")]
    f.extend([
        sock_filter {
            code: (BPF_JMP | BPF_JGE | BPF_K) as u16,
            jt: 0,
            jf: 1,
            k: 0x4000_0000,
        },
        ret(refuse),
    ]);
    #[cfg(not(target_arch = "x86_64"))]
    let _ = BPF_JGE;
    for call in [
        libc::SYS_execve,
        libc::SYS_execveat,
        libc::SYS_socketpair,
        libc::SYS_ptrace,
        libc::SYS_process_vm_readv,
        libc::SYS_process_vm_writev,
        libc::SYS_keyctl,
        libc::SYS_add_key,
        libc::SYS_request_key,
        libc::SYS_bpf,
        libc::SYS_io_uring_setup,
        libc::SYS_perf_event_open,
        libc::SYS_userfaultfd,
        libc::SYS_tkill,
        libc::SYS_pidfd_open,
        libc::SYS_pidfd_send_signal,
        // The inherited listener already listens; listen() on a new socket would bind one itself.
        libc::SYS_listen,
        // Landlock leaves modes, owners, times and extended attributes alone.
        libc::SYS_fchmod,
        libc::SYS_fchmodat,
        FCHMODAT2,
        libc::SYS_fchown,
        libc::SYS_fchownat,
        libc::SYS_utimensat,
        libc::SYS_setxattr,
        libc::SYS_lsetxattr,
        libc::SYS_fsetxattr,
        SETXATTRAT,
        libc::SYS_removexattr,
        libc::SYS_lremovexattr,
        libc::SYS_fremovexattr,
        REMOVEXATTRAT,
        #[cfg(target_arch = "x86_64")]
        libc::SYS_chmod,
        #[cfg(target_arch = "x86_64")]
        libc::SYS_chown,
        #[cfg(target_arch = "x86_64")]
        libc::SYS_lchown,
        #[cfg(target_arch = "x86_64")]
        libc::SYS_utime,
        #[cfg(target_arch = "x86_64")]
        libc::SYS_utimes,
        #[cfg(target_arch = "x86_64")]
        libc::SYS_futimesat,
        // Another process's priority, CPUs, I/O class or memory placement (the same user may).
        libc::SYS_setpriority,
        libc::SYS_sched_setaffinity,
        libc::SYS_sched_setparam,
        libc::SYS_sched_setscheduler,
        libc::SYS_sched_setattr,
        libc::SYS_ioprio_set,
        libc::SYS_migrate_pages,
        libc::SYS_move_pages,
        libc::SYS_kcmp,
        libc::SYS_process_madvise,
        // System V IPC and POSIX message queues: found by key or name, not path, so Landlock
        // leaves another app's segments and queues open.
        libc::SYS_shmget,
        libc::SYS_shmat,
        libc::SYS_shmctl,
        libc::SYS_shmdt,
        libc::SYS_msgget,
        libc::SYS_msgsnd,
        libc::SYS_msgrcv,
        libc::SYS_msgctl,
        libc::SYS_semget,
        libc::SYS_semop,
        libc::SYS_semtimedop,
        libc::SYS_semctl,
        libc::SYS_mq_open,
        libc::SYS_mq_unlink,
        libc::SYS_mq_timedsend,
        libc::SYS_mq_timedreceive,
        libc::SYS_mq_notify,
        libc::SYS_mq_getsetattr,
    ] {
        f.extend([jeq(call as u32, 0, 1), ret(refuse)]);
    }
    // Resource limits only its own (pid 0 is itself): lowering the daemon's would starve it.
    f.extend([
        jeq(libc::SYS_prlimit64 as u32, 0, 5),
        ld(arg0),
        jeq(0, 2, 0),
        jeq(me, 1, 0),
        ret(refuse),
        ret(allow),
        ld(nr),
    ]);
    // Signals only to itself: abort and a thread's own raise go through tgkill(own pid, …).
    for call in [
        libc::SYS_kill,
        libc::SYS_tgkill,
        libc::SYS_rt_sigqueueinfo,
        libc::SYS_rt_tgsigqueueinfo,
    ] {
        f.extend([
            jeq(call as u32, 0, 4),
            ld(arg0),
            jeq(me, 1, 0),
            ret(refuse),
            ret(allow),
            ld(nr),
        ]);
    }
    // Refused when argument `at` is one of `values` (or, with JSET, has one of their bits).
    let when = |f: &mut Vec<sock_filter>, call: i64, at: u32, op: u32, values: &[u32]| {
        let n = values.len() as u8;
        f.extend([jeq(call as u32, 0, n + 2), ld(arg(at))]);
        for (i, &k) in values.iter().enumerate() {
            let jf = u8::from(i as u8 == n - 1);
            f.push(sock_filter {
                code: (BPF_JMP | op | BPF_K) as u16,
                jt: n - 1 - i as u8,
                jf,
                k,
            });
        }
        f.extend([ret(refuse), ld(nr)]);
    };
    // A file's owner gets its I/O signals: naming another process would signal it.
    when(
        &mut f,
        libc::SYS_fcntl,
        1,
        BPF_JEQ,
        &[F_SETOWN, F_SETSIG, F_SETOWN_EX],
    );
    // Nor type into a terminal (its stderr is the daemon's, maybe a shell's).
    when(
        &mut f,
        libc::SYS_ioctl,
        1,
        BPF_JEQ,
        &[FIOSETOWN, SIOCSPGRP, TIOCSTI],
    );
    // TCP Fast Open's data connects without connect(), so Landlock's port rule never sees it.
    let fast = libc::MSG_FASTOPEN as u32;
    when(&mut f, libc::SYS_sendto, 3, BPF_JSET, &[fast]);
    when(&mut f, libc::SYS_sendmsg, 2, BPF_JSET, &[fast]);
    when(&mut f, libc::SYS_sendmmsg, 3, BPF_JSET, &[fast]);
    // IPv4 or IPv6, and only TCP or UDP (their own protocol or 0): Landlock's ports see TCP alone,
    // so SCTP, MPTCP or ping sockets would get round them.
    let (stream, dgram) = (libc::SOCK_STREAM as u32, libc::SOCK_DGRAM as u32);
    let (tcp, udp) = (libc::IPPROTO_TCP as u32, libc::IPPROTO_UDP as u32);
    f.extend([
        jeq(libc::SYS_socket as u32, 0, 14),
        ld(arg0),
        jeq(libc::AF_INET as u32, 1, 0),
        jeq(libc::AF_INET6 as u32, 0, 10),
        ld(arg(1)),
        // The type without SOCK_NONBLOCK and SOCK_CLOEXEC.
        sock_filter {
            code: (BPF_ALU | BPF_AND | BPF_K) as u16,
            jt: 0,
            jf: 0,
            k: 0xf,
        },
        jeq(stream, 0, 3),
        ld(arg(2)),
        jeq(0, 6, 0),
        jeq(tcp, 5, 4),
        jeq(dgram, 0, 3),
        ld(arg(2)),
        jeq(0, 2, 0),
        jeq(udp, 1, 0),
        ret(refuse),
    ]);
    f.push(ret(allow));
    let prog = libc::sock_fprog {
        len: f.len() as u16,
        filter: f.as_mut_ptr(),
    };
    let r = unsafe { libc::prctl(libc::PR_SET_SECCOMP, libc::SECCOMP_MODE_FILTER, &prog) };
    if r < 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}
