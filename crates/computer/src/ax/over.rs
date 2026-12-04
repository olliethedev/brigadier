//! What accessibility has in the app's windows over the one read: a popover or a menu hangs under
//! the control that opened it, out of Cua's read of the window, a panel is a window of its own
//! (w98's audit of a chat, D145). The daemon finds the windows; this names what's in them.

use super::{CFType, PRESSABLE, at, attr, children, name_of, text, window_id};
use serde_json::{Value, json};

/// The most controls named for one window.
const MOST: usize = 60;

/// For each of `p`'s windows (`window_id`, `bounds`): the element at its centre, followed up to
/// the outermost one still in that window, its role and title, the control it hangs under, and
/// its controls' names; nothing where accessibility has no element of that window there.
pub fn over(app: &CFType, p: &Value) -> Vec<Value> {
    (p["windows"].as_array().into_iter().flatten())
        .map(|w| {
            let id = w["window_id"].as_u64().unwrap_or(0) as u32;
            let b = |k: &str| w["bounds"][k].as_f64().unwrap_or(0.0);
            let (x, y) = (b("x") + b("width") / 2.0, b("y") + b("height") / 2.0);
            let (mut here, mut root, mut opener) = (at(app, x as f32, y as f32), None, None);
            while let Some(e) = here.take() {
                if window_id(&e) == Some(id) {
                    here = attr(&e, "AXParent");
                    root = Some(e);
                } else if root.is_some() && text(&e, "AXRole") != "AXApplication" {
                    opener = Some(e);
                }
            }
            let Some(root) = root else {
                return json!({"window": id});
            };
            let mut items = vec![];
            names(&root, &mut items, 0);
            json!({
                "window": id,
                "role": text(&root, "AXRole"),
                "title": text(&root, "AXTitle"),
                "opener": opener.map(|o| format!("{} \"{}\"", text(&o, "AXRole"), name_of(&o))),
                "items": items,
            })
        })
        .collect()
}

/// The named controls under `e`, as `role "name"`.
fn names(e: &CFType, out: &mut Vec<String>, depth: u8) {
    if depth > 15 || out.len() >= MOST {
        return;
    }
    let (role, name) = (text(e, "AXRole"), name_of(e));
    if PRESSABLE.contains(&role.as_str()) && !name.is_empty() {
        out.push(format!("{role} \"{name}\""));
    }
    for c in children(e) {
        names(&c, out, depth + 1);
    }
}
