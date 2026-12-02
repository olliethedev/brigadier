//! Phone browser calls use the same hub, with the user's authority checked in remote/screen.rs.
use serde_json::Value;

pub fn screen(owner: &str, op: &Value, here: &dyn Fn() -> bool) -> Value {
    super::call(owner, "", "", op, here)
}
