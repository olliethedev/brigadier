//! The general pasteboard, for `paste` [D145]: the user's clipboard is kept whole, a file goes on
//! it as a file URL, as Finder's Copy puts one, and the user's comes back after, unless they copied
//! since. Reading it is what macOS's Paste from Other Apps setting governs: where that says no,
//! nothing is put on it, as the user's couldn't come back.

use core_foundation::array::CFArray;
use core_foundation::base::{CFType, TCFType};
use core_foundation::data::CFData;
use core_foundation::string::CFString;
use serde_json::{Value, json};
use std::ffi::{CStr, c_char, c_int, c_void};
use std::sync::atomic::{AtomicI32, Ordering};
use std::sync::{Mutex, PoisonError};
use std::thread;
use std::time::{Duration, Instant};

type Id = *mut c_void;

#[link(name = "AppKit", kind = "framework")]
unsafe extern "C" {
    fn objc_getClass(name: *const c_char) -> Id;
    fn sel_registerName(name: *const c_char) -> Id;
    fn objc_msgSend();
}

/// The user's clipboard as it was, item by item and type by type, and the change count that
/// putting the file left, which a restore checks.
struct Kept {
    count: isize,
    items: Items,
}

/// Each item's types and their data.
type Items = Vec<Vec<(CFString, CFData)>>;

// CFString and CFData are immutable, so they may cross threads.
unsafe impl Send for Kept {}

static KEPT: Mutex<Option<Kept>> = Mutex::new(None);

/// Past this, a read macOS asked the user about ends without writing: the daemon waits 20 s for
/// an answer, and a write after it gave up would never be put back.
const LATE: Duration = Duration::from_secs(15);
/// A clipboard the daemon never asked back comes back by itself this long after.
const KEEP: Duration = Duration::from_secs(60);

const DENIED: &str = "macOS didn't let Brigadier Computer Use read the user's clipboard, so a paste couldn't put it back after; nothing was pasted. Ask the user to allow Brigadier Computer Use in System Settings › Privacy & Security › Paste from Other Apps.";

/// `{"put": path}` keeps the clipboard and puts the file on it; `{}` puts the user's back.
pub fn handle(p: &Value) -> Result<Value, String> {
    match p["put"].as_str() {
        Some(path) => put(path, Instant::now()).map(|()| json!({"put": true})),
        None => Ok(json!({"restored": restore(None)})),
    }
}

fn put(path: &str, start: Instant) -> Result<(), String> {
    // One that was never asked back goes back first, so a second put never keeps our own file.
    restore(None);
    let pb = general();
    // NSPasteboardAccessBehaviorAlwaysDeny (macOS 15.4+): the read would come back empty.
    if unsafe { yes(pb, c"respondsToSelector:", sel(c"accessBehavior")) }
        && unsafe { int(pb, c"accessBehavior") } == 3
    {
        return Err(DENIED.into());
    }
    let was = unsafe { int(pb, c"changeCount") };
    // None: AppKit couldn't get the items, so the user's couldn't come back.
    let Some((items, asked, got)) = read(pb) else {
        return Err(
            "The user's clipboard couldn't be read, so nothing was pasted. Try again.".into(),
        );
    };
    // Types listed and none of their data given: macOS said no.
    if asked > 0 && got == 0 {
        return Err(DENIED.into());
    }
    // The user copied while theirs was read: what was kept isn't what they have.
    if unsafe { int(pb, c"changeCount") } != was {
        return Err(
            "The user copied something just then, so nothing was pasted. Try again.".into(),
        );
    }
    if start.elapsed() > LATE {
        return Err(
            "macOS took too long to let the clipboard be read; nothing was pasted. Try again."
                .into(),
        );
    }
    let url: Id = unsafe {
        send1(
            class(c"NSURL"),
            c"fileURLWithPath:",
            CFString::new(path).as_concrete_TypeRef() as Id,
        )
    };
    if url.is_null() {
        return Err(format!("{path} can't be put on the clipboard."));
    }
    // Given as data now, not an NSURL AppKit provides lazily, which goes with this process.
    let item = unsafe {
        let made: Id = send0(send0(class(c"NSPasteboardItem"), c"alloc"), c"init");
        let set: unsafe extern "C" fn(Id, Id, Id, Id) -> i8 = msg();
        set(
            made,
            sel(c"setString:forType:"),
            send0(url, c"absoluteString"),
            CFString::new("public.file-url").as_concrete_TypeRef() as Id,
        );
        CFType::wrap_under_create_rule(made as _)
    };
    unsafe { int(pb, c"clearContents") };
    let wrote = unsafe {
        yes(
            pb,
            c"writeObjects:",
            CFArray::from_CFTypes(&[item]).as_concrete_TypeRef() as Id,
        )
    };
    let count = unsafe { int(pb, c"changeCount") };
    *KEPT.lock().unwrap_or_else(PoisonError::into_inner) = Some(Kept { count, items });
    if !wrote {
        restore(Some(count));
        return Err(format!("{path} can't be put on the clipboard."));
    }
    thread::spawn(move || {
        thread::sleep(KEEP);
        restore(Some(count));
    });
    Ok(())
}

/// The clipboard's items, each as its types' data, with how many types it listed and how many
/// gave their data.
fn read(pb: Id) -> Option<(Items, usize, usize)> {
    let (mut asked, mut got) = (0, 0);
    let all = unsafe { send0(pb, c"pasteboardItems") };
    if all.is_null() {
        return None;
    }
    let items = (unsafe { array(all) }.iter())
        .map(|item| {
            (unsafe { array(send0(*item, c"types")) }.iter())
                .filter_map(|t| {
                    asked += 1;
                    let data = unsafe { send1(*item, c"dataForType:", *t) };
                    (!data.is_null()).then(|| {
                        got += 1;
                        unsafe {
                            (
                                CFString::wrap_under_get_rule(*t as _),
                                CFData::wrap_under_get_rule(data as _),
                            )
                        }
                    })
                })
                .collect()
        })
        .collect();
    Some((items, asked, got))
}

/// The user's clipboard back now, as the helper ends.
pub fn give_back() {
    restore(None);
}

/// On SIGTERM, SIGINT or SIGHUP (the daemon ends its helpers when computer use goes off) the
/// user's clipboard goes back first, then the signal does what it would have.
pub fn on_signals() {
    static FD: AtomicI32 = AtomicI32::new(-1);
    extern "C" fn note(sig: c_int) {
        let b = sig as u8;
        unsafe { libc::write(FD.load(Ordering::Relaxed), (&raw const b).cast(), 1) };
    }
    let mut fds = [0; 2];
    if unsafe { libc::pipe(fds.as_mut_ptr()) } != 0 {
        return;
    }
    for fd in fds {
        unsafe { libc::fcntl(fd, libc::F_SETFD, libc::FD_CLOEXEC) };
    }
    FD.store(fds[1], Ordering::Relaxed);
    for sig in [libc::SIGTERM, libc::SIGINT, libc::SIGHUP] {
        unsafe { libc::signal(sig, note as extern "C" fn(c_int) as libc::sighandler_t) };
    }
    thread::spawn(move || {
        let mut b = 0u8;
        if unsafe { libc::read(fds[0], (&raw mut b).cast(), 1) } == 1 {
            restore(None);
            unsafe {
                libc::signal(c_int::from(b), libc::SIG_DFL);
                libc::raise(c_int::from(b));
            }
        }
    });
}

/// Puts the user's clipboard back while it still holds what `put` left (`only`: the put that left
/// that count): "yes", "changed" when it was copied over since, or "none" with nothing kept.
fn restore(only: Option<isize>) -> &'static str {
    let mut kept = KEPT.lock().unwrap_or_else(PoisonError::into_inner);
    let Some(k) = kept.take_if(|k| only.is_none_or(|c| c == k.count)) else {
        return "none";
    };
    let pb = general();
    if unsafe { int(pb, c"changeCount") } != k.count {
        return "changed";
    }
    unsafe { int(pb, c"clearContents") };
    let items: Vec<CFType> = (k.items.iter())
        .map(|types| unsafe {
            let made: Id = send0(send0(class(c"NSPasteboardItem"), c"alloc"), c"init");
            let item = CFType::wrap_under_create_rule(made as _);
            for (t, data) in types {
                let set: unsafe extern "C" fn(Id, Id, Id, Id) -> i8 = msg();
                set(
                    made,
                    sel(c"setData:forType:"),
                    data.as_concrete_TypeRef() as Id,
                    t.as_concrete_TypeRef() as Id,
                );
            }
            item
        })
        .collect();
    if !items.is_empty() {
        unsafe {
            yes(
                pb,
                c"writeObjects:",
                CFArray::from_CFTypes(&items).as_concrete_TypeRef() as Id,
            )
        };
    }
    "yes"
}

fn general() -> Id {
    unsafe { send0(class(c"NSPasteboard"), c"generalPasteboard") }
}

fn class(name: &CStr) -> Id {
    unsafe { objc_getClass(name.as_ptr()) }
}

fn sel(name: &CStr) -> Id {
    unsafe { sel_registerName(name.as_ptr()) }
}

/// objc_msgSend as the method's own signature.
unsafe fn msg<F: Copy>() -> F {
    let send = objc_msgSend as unsafe extern "C" fn();
    unsafe { std::mem::transmute_copy(&send) }
}

unsafe fn send0(to: Id, name: &CStr) -> Id {
    let f: unsafe extern "C" fn(Id, Id) -> Id = unsafe { msg() };
    unsafe { f(to, sel(name)) }
}

unsafe fn send1(to: Id, name: &CStr, a: Id) -> Id {
    let f: unsafe extern "C" fn(Id, Id, Id) -> Id = unsafe { msg() };
    unsafe { f(to, sel(name), a) }
}

unsafe fn int(to: Id, name: &CStr) -> isize {
    let f: unsafe extern "C" fn(Id, Id) -> isize = unsafe { msg() };
    unsafe { f(to, sel(name)) }
}

unsafe fn yes(to: Id, name: &CStr, a: Id) -> bool {
    let f: unsafe extern "C" fn(Id, Id, Id) -> i8 = unsafe { msg() };
    unsafe { f(to, sel(name), a) != 0 }
}

/// An NSArray's objects, none for nil.
unsafe fn array(a: Id) -> Vec<Id> {
    if a.is_null() {
        return vec![];
    }
    let list = unsafe { CFArray::<*const c_void>::wrap_under_get_rule(a as _) };
    list.iter().map(|p| *p as Id).collect()
}
