//! The user's own input while the lane has an app in front: their keys, clicks or scrolls would
//! land in it, so their app is given back the moment they come, and a step not yet sent isn't [D28].

use super::super::act::idle;
use super::super::{Sess, lock, refuse};
use super::{front, in_front, restore};
use serde_json::Value;
use std::cell::RefCell;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

/// From when the user's input is their own: none while the driver posts its own, which counts as
/// input too (measured: a mouse move posted at the HID tap reset the HID idle time; one posted at
/// the session tap didn't).
type Quiet = Arc<Mutex<Option<Instant>>>;

thread_local! {
    /// This thread's lane's: another chat's lane, let in while a call of this one is paused, has
    /// its own.
    static QUIET: RefCell<Option<Quiet>> = const { RefCell::new(None) };
}

/// Key down, modifiers, left, right and other mouse down, scroll: what lands in the app in front.
#[cfg(not(windows))]
const LANDS: [u32; 6] = [10, 12, 1, 3, 25, 22];
#[cfg(windows)]
const LANDS: [u32; 0] = [];

/// `send` with `s`'s app in front, watched: on the user's input, their app `user` is given back
/// whenever `s`'s is in front, till the step ends; and what was said of it then, if they typed.
pub(super) fn sent(
    data: &Path,
    s: &mut Sess,
    user: Option<i64>,
    window: Option<&Value>,
    send: &mut dyn FnMut(&mut Sess) -> Result<String, Value>,
) -> (Result<String, Value>, String) {
    let quiet: Quiet = Arc::new(Mutex::new(Some(Instant::now())));
    QUIET.set(Some(quiet.clone()));
    let (stop, back) = (AtomicBool::new(false), Mutex::new(None::<bool>));
    let pid = s.pid;
    // Again and again: a raise still under way when they typed brings the app forward after.
    let give = |user: i64| {
        if front(data, &|| true) == Some(pid) {
            *lock(&back) = Some(restore(data, user, window));
        }
    };
    let done = thread::scope(|scope| {
        if let Some(user) = user {
            let (stop, quiet, give) = (&stop, &quiet, &give);
            scope.spawn(move || {
                while !stop.load(Ordering::Relaxed) {
                    let seen = typed(quiet);
                    if seen {
                        give(user);
                    }
                    thread::sleep(Duration::from_millis(if seen { 50 } else { 20 }));
                }
            });
        }
        let done = send(s);
        stop.store(true, Ordering::Relaxed);
        done
    });
    QUIET.set(None);
    if !typed(&quiet) && lock(&back).is_none() {
        return (done, String::new());
    }
    if let Some(user) = user {
        give(user);
    }
    let came = format!(
        "{} came to the front for it, and the user typed or clicked meanwhile",
        s.app
    );
    let said = match *lock(&back) {
        Some(true) => format!("({came}, so their app was given back at once.)"),
        Some(false) => format!("({came}; their app couldn't be put back: tell the user.)"),
        None => format!("({came}.)"),
    };
    (done, said)
}

/// Keys, clicks or scrolls of the user's since the lane brought the app forward.
fn typed(quiet: &Mutex<Option<Instant>>) -> bool {
    let since = *lock(quiet);
    since.is_some_and(|t| {
        LANDS.iter().map(|k| idle(*k)).fold(f64::MAX, f64::min) < t.elapsed().as_secs_f64()
    })
}

/// Right before a step goes with its app in front: not sent if the user typed since it came
/// forward, as it'd go where they work; the lane gives their app back.
pub(in super::super) fn untouched(app: &str) -> Result<(), Value> {
    let typed = QUIET.with_borrow(|q| q.as_ref().is_some_and(|q| typed(q)));
    match in_front() && typed {
        true => Err(refuse(&format!(
            "Not sent: the user typed or clicked while {app} was in front for this. Make this same call again in a moment."
        ))),
        false => Ok(()),
    }
}

/// The driver posting with the app in front: its own input isn't the user's.
// shortcut: the user's input during the driver's own post isn't told from it; upgrade with an
// event tap in the helper that reads each event's source pid.
pub(in super::super) fn posting<T>(f: impl FnOnce() -> T) -> T {
    let Some(quiet) = QUIET.with_borrow(Clone::clone).filter(|_| in_front()) else {
        return f();
    };
    *lock(&quiet) = None;
    let done = f();
    *lock(&quiet) = Some(Instant::now());
    done
}
