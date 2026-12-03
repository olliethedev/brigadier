//! A message's bubble inside the running turn: a steer, or one its CLI took in after the first.
use super::Thread;
use serde_json::{Value, json};

impl Thread {
    /// The bubble of a message the open turn took in after its first: the user's or a peer's.
    pub(super) fn joined_bubble(
        &mut self,
        origin: &str,
        text: &Value,
        parts: &Value,
        ts: u64,
        cid: &Value,
    ) {
        let peer = origin.strip_prefix("peer:");
        if origin != "user" && peer.is_none() {
            return;
        }
        let mut row = json!({"kind": "message", "role": "user", "text": text,
            "streaming": false, "origin": "user", "sentAt": ts, "cid": cid,
            "files": parts["files"], "draft": parts});
        if let Some(from) = peer {
            row = Self::peer_item(from, text.as_str().unwrap_or(""), ts, cid);
        }
        row["steer"] = true.into();
        self.steered(row);
    }

    /// A steer's bubble goes where the turn is now: its steps still running move below it, the
    /// same tool's row under a new id [D78]. It stays where it arrived, never folded, the user's
    /// as another session's [D332, D548].
    pub(super) fn steered(&mut self, row: Value) {
        let steer = self.kept_row(row);
        let from = self.open.as_ref().map_or(steer, |o| o.from);
        let running: Vec<usize> = (from..steer)
            .filter(|&at| {
                let row = &self.items[at];
                row["progress"] == "running"
                    && row["hidden"] != true
                    && matches!(row["kind"].as_str(), Some("tool" | "fileChange"))
            })
            .collect();
        for at in running {
            self.move_down(at);
        }
    }

    /// A step's row moves to the turn's end under a new id, its old row hidden: what finds it by
    /// tool id finds the new one. Its own visibility comes along unhidden.
    pub(super) fn move_down(&mut self, at: usize) {
        let mut row = self.items[at].clone();
        self.items[at]["hidden"] = true.into();
        self.changed_items.insert(at);
        for key in ["id", "n", "turnId", "hidden"] {
            row.as_object_mut().map(|o| o.remove(key));
        }
        if let Some(g) = self.member.remove(&at) {
            self.recount(g);
        }
        let moved = self.step(row);
        (self.keys.values_mut().chain(self.children.values_mut()))
            .filter(|v| **v == at)
            .for_each(|v| *v = moved);
    }
}
