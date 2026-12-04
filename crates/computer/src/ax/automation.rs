//! macOS's Automation answer for an app, for Cua's Apple Events route to a greyed ⌘S [C106].

use super::{attr, by_key, enabled, front, number, text};
use core_foundation::base::{CFType, TCFType};
use core_foundation::bundle::{CFBundle, CFBundleRef};
use core_foundation::string::{CFString, CFStringRef};
use core_foundation::url::CFURL;
use serde_json::{Value, json};
use std::ffi::c_void;
use std::sync::{Mutex, PoisonError};
use std::thread;

unsafe extern "C" {
    fn CFBundleGetIdentifier(bundle: CFBundleRef) -> CFStringRef;
}

/// Whether Cua may carry out `keys` by Apple Events, as it does a plain ⌘S item the app greys in
/// the background, and macOS's Automation answer for that app, read without asking [C106]. Where
/// macOS hasn't asked yet, it asks now, once at a time, charged to this app. Cua first tries
/// making the window key, which can enable the item: so this may say yes where Cua then presses.
/// `scripts` is a caller that knows Cua scripts the app, as it renames a file in Finder [D129].
pub(super) fn automation(app: &CFType, pid: i32, p: &Value) -> Value {
    // As Cua's item_is_save: plain ⌘S, greyed, the app behind; in front, keys go as keys.
    let save = |item: &CFType| {
        text(item, "AXMenuItemCmdChar").eq_ignore_ascii_case("s")
            && number(item, "AXMenuItemCmdModifiers").unwrap_or(0) == 0
            && !enabled(item)
    };
    let scripted = p["scripts"] == true
        || front() != Some(pid)
            && (attr(app, "AXMenuBar").and_then(|bar| by_key(&bar, p).ok()))
                .is_some_and(|(item, _)| save(&item));
    let Some(id) = scripted.then(|| bundle_id(pid)).flatten() else {
        let status = if scripted { "none" } else { "" };
        return json!({"scripted": scripted, "status": status});
    };
    static ASKING: Mutex<Vec<String>> = Mutex::new(Vec::new());
    let mut asking = ASKING.lock().unwrap_or_else(PoisonError::into_inner);
    // errAEEventNotPermitted, errAEEventWouldRequireUserConsent; else it may ask. While our prompt
    // for it is up, macOS's answer waits for the user, past the CLI's wait [C130].
    let status = match asking.contains(&id) {
        true => "ask",
        false => match apple_events(&id, false) {
            0 => "granted",
            -1743 => "denied",
            _ => "ask",
        },
    };
    if status == "ask" && !asking.contains(&id) {
        asking.push(id.clone());
        thread::spawn(move || {
            apple_events(&id, true);
            (ASKING.lock().unwrap_or_else(PoisonError::into_inner)).retain(|a| *a != id);
        });
    }
    json!({"scripted": true, "status": status})
}

/// The id of the app bundle `pid` runs from, as the kernel names its file; none for a bare
/// executable or a bundle without one.
fn bundle_id(pid: i32) -> Option<String> {
    let exe = brigadier_frames::procs::exe(pid)?;
    let app = exe
        .ancestors()
        .find(|a| a.extension().is_some_and(|e| e.eq_ignore_ascii_case("app")))?;
    let bundle = CFBundle::new(CFURL::from_path(app, true)?)?;
    let id = unsafe { CFBundleGetIdentifier(bundle.as_concrete_TypeRef()) };
    (!id.is_null()).then(|| unsafe { CFString::wrap_under_get_rule(id) }.to_string())
}

/// macOS's Automation answer for this app sending Apple Events to bundle `id`; with `ask`, its
/// prompt where it hasn't asked yet, which waits for the user.
fn apple_events(id: &str, ask: bool) -> i32 {
    #[repr(C)]
    struct AEDesc {
        kind: u32,
        data: *mut c_void,
    }
    #[link(name = "CoreServices", kind = "framework")]
    unsafe extern "C" {
        fn AECreateDesc(kind: u32, data: *const c_void, size: isize, out: *mut AEDesc) -> i16;
        fn AEDisposeDesc(desc: *mut AEDesc) -> i16;
        fn AEDeterminePermissionToAutomateTarget(
            target: *const AEDesc,
            class: u32,
            id: u32,
            ask: u8,
        ) -> i32;
    }
    // typeApplicationBundleID, typeWildCard.
    const BUND: u32 = 0x62756e64;
    const ANY: u32 = 0x2a2a2a2a;
    let mut desc = AEDesc {
        kind: 0,
        data: std::ptr::null_mut(),
    };
    unsafe {
        let made = AECreateDesc(BUND, id.as_ptr().cast(), id.len() as isize, &mut desc);
        if made != 0 {
            return i32::from(made);
        }
        let status = AEDeterminePermissionToAutomateTarget(&desc, ANY, ANY, u8::from(ask));
        AEDisposeDesc(&mut desc);
        status
    }
}
