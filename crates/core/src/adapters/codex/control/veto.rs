//! The summary turn's tool block on Codex [D92, D65 Q11]: Brigadier's `hook tool` as a PreToolUse
//! hook on every tool, as on Claude, which refuses each call before it runs while a summary turn
//! does. Given in the thread's settings and trusted there by its own hash, so no other hook's trust
//! changes (`bypass_hook_trust` would run a repo's untrusted ones too). A hook that fails or times
//! out blocks too. Hosted web search runs on OpenAI's side, past any hook: the summary's check
//! counts it as a tool and fails that summary. The tools stay as they are, so the prompt cache holds.

use crate::Spec;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::path::Path;

/// Adds the hook to `open`'s settings on a version that vetoes.
pub(super) fn add(spec: &Spec, open: &mut Value, me: &Path) {
    if !crate::summary::vetoes(spec, "codex") {
        return;
    }
    let me = me.display().to_string().replace('\'', r"'\''");
    let handler = json!({"async": false, "command": format!("'{me}' hook tool"), "onFailure": "block", "timeout": 3, "type": "command"});
    // Codex trusts a hook by its definition's hash: keys sorted, compact (codex-rs `hook_hash`).
    let hashed = json!({"event_name": "pre_tool_use", "hooks": [handler], "matcher": "*"});
    let hash: String = (Sha256::digest(hashed.to_string()).iter())
        .map(|b| format!("{b:02x}"))
        .collect();
    // The session-flags layer's key on macOS and Linux; Windows' starts `C:\`, so there
    // `summary::vetoes` is false and no summary turn runs.
    let key = "/<session-flags>/config.toml:pre_tool_use:0:0";
    open["config"]["hooks"] = json!({"PreToolUse": [{"matcher": "*", "hooks": hashed["hooks"]}],
        "state": {key: {"trusted_hash": format!("sha256:{hash}")}}});
}
