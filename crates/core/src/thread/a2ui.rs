//! A widget owns one row in the turn that created it. Later turns can update that row.

use super::Thread;
use crate::a2ui;
use serde_json::{Value, json};
use std::io;

impl Thread {
    fn a2ui_row(&self, surface: &str) -> Option<&Value> {
        let at = self.named.get(&format!("a2ui:{surface}"))?;
        self.items.get(*at).filter(|row| row["kind"] == "a2ui")
    }

    pub fn a2ui_rows(&self) -> impl Iterator<Item = &Value> {
        self.named
            .iter()
            .filter(|(id, _)| id.starts_with("a2ui:"))
            .filter_map(|(_, at)| self.items.get(*at))
            .filter(|row| row["kind"] == "a2ui" && row["hidden"] != true)
    }

    pub fn a2ui_change<'a>(&self, messages: &'a [Value], allow_new: bool) -> io::Result<&'a str> {
        let surface = a2ui::messages(messages)?;
        let previous = self
            .a2ui_row(surface)
            .and_then(|row| row["messages"].as_array())
            .map_or(&[][..], Vec::as_slice);
        a2ui::change(previous, messages, allow_new)
    }

    pub fn a2ui_action(&self, surface: &str, submitted: &Value) -> io::Result<Vec<Value>> {
        a2ui::check_action(surface, submitted)?;
        let messages = self
            .a2ui_row(surface)
            .filter(|row| row["hidden"] != true)
            .and_then(|row| row["messages"].as_array())
            .ok_or_else(|| io::Error::other("This widget is unavailable."))?;
        let action = &submitted["action"];
        let unavailable = || io::Error::other("This action is no longer available on the widget.");
        let source = messages
            .iter()
            .rev()
            .filter_map(a2ui::operation)
            .filter_map(|(_, body)| body["components"].as_array())
            .flatten()
            .find(|component| component["id"] == action["sourceComponentId"])
            .ok_or_else(unavailable)?;
        if source["component"] == "FollowUp"
            && source.get("onFollowUp").is_none_or(Value::is_null)
            && action["name"] == "follow_up"
        {
            return action_updates(
                surface,
                source,
                "onFollowUp",
                &Value::Null,
                &action["context"],
            );
        }
        let component = source["component"].as_str().unwrap_or("");
        let props = &a2ui::catalog()["components"][component]["properties"];
        let mut result = Err(unavailable());
        for (prop, value) in source.as_object().into_iter().flatten() {
            if prop != "onVisible"
                && props[prop]["$ref"] == "common_types.json#/$defs/Action"
                && value["event"]["name"] == action["name"]
            {
                result = action_updates(surface, source, prop, &value["event"], &action["context"]);
                if result.is_ok() {
                    break;
                }
            }
        }
        let updates = result?;
        if !updates.is_empty() {
            a2ui::change(messages, &updates, false)?;
        }
        Ok(updates)
    }

    pub(super) fn a2ui_note(&mut self, item: &Value) {
        if !self
            .fold
            .turn
            .as_ref()
            .is_some_and(|turn| item["turn"] == turn.id.as_str() && !turn.held && !turn.stopping)
        {
            return;
        }
        let Some(messages) = item["messages"].as_array() else {
            return;
        };
        let Ok(surface) = self.a2ui_change(messages, true) else {
            return;
        };
        let id = format!("a2ui:{surface}");
        if let Some(&at) = self.named.get(&id) {
            self.a2ui_update(at, messages);
            if let Some(fallback) = item["fallback"].as_str() {
                self.items[at]["fallback"] = fallback.into();
            }
        } else if self.open.is_some() {
            let mut row = json!({"kind":"a2ui","surfaceId":surface,"messages":messages});
            if let Some(fallback) = item["fallback"].as_str() {
                row["fallback"] = fallback.into();
            }
            if let Some(delete) = messages
                .last()
                .filter(|last| last.get("deleteSurface").is_some())
            {
                row["messages"] = json!([delete]);
                row["hidden"] = true.into();
            }
            let at = self.kept_row(row);
            self.named.insert(id, at);
        }
    }

    pub(super) fn a2ui_submission(&mut self, item: &Value) {
        if item["origin"] != "user" {
            return;
        }
        let submitted = &item["parts"]["a2ui"];
        if let Some(surface) = submitted["action"]["surfaceId"].as_str()
            && let Some(&at) = self.named.get(&format!("a2ui:{surface}"))
            && let Ok(updates) = self.a2ui_action(surface, submitted)
            && !updates.is_empty()
        {
            self.a2ui_update(at, &updates);
        }
    }

    fn a2ui_update(&mut self, at: usize, messages: &[Value]) {
        let row = &mut self.items[at];
        if let Some(saved) = row["messages"].as_array_mut() {
            if let Some(delete) = messages
                .last()
                .filter(|last| last.get("deleteSurface").is_some())
            {
                saved.clear();
                saved.push(delete.clone());
                row["hidden"] = true.into();
            } else {
                saved.extend_from_slice(messages);
            }
            self.changed_items.insert(at);
        }
    }
}

/// The standard FollowUp and EntityCard add one string argument from the clicked choice.
fn generated_field(source: &Value, prop: &str) -> Option<&'static str> {
    match (source["component"].as_str(), prop) {
        (Some("FollowUp"), "onFollowUp") => Some("message"),
        (Some("EntityCard"), "onAction") => Some("label"),
        _ => None,
    }
}

fn dynamic(value: &Value) -> bool {
    value["@path"].is_string() || value["@call"].is_string()
}

fn matches_choice(source: &Value, key: &str, value: &Value) -> bool {
    if !value.is_string() {
        return false;
    }
    let choices = if key == "message" {
        &source["items"]
    } else {
        &source["actions"]
    };
    // A dynamic value has the same input boundary as a bound context field. Only the
    // argument the catalog sends is accepted, and it never writes back to the model.
    dynamic(choices)
        || choices.as_array().is_some_and(|choices| {
            choices
                .iter()
                .take(if key == "label" { 3 } else { usize::MAX })
                .any(|choice| {
                    if dynamic(choice) {
                        return true;
                    }
                    if key == "label"
                        && choice["href"].as_str().is_some_and(|href| !href.is_empty())
                    {
                        return false;
                    }
                    let field = match key {
                        "message" if choice.is_string() => choice,
                        "message" => choice
                            .get("message")
                            .filter(|v| !v.is_null())
                            .unwrap_or(&choice["label"]),
                        _ => &choice["label"],
                    };
                    field == value || dynamic(field)
                })
        })
}

fn action_updates(
    surface: &str,
    source: &Value,
    prop: &str,
    event: &Value,
    context: &Value,
) -> io::Result<Vec<Value>> {
    let generated = generated_field(source, prop);
    if let Some(key) = generated
        && event["context"].get(key).is_none()
        && !matches_choice(source, key, &context[key])
    {
        return Err(io::Error::other(
            "This choice is no longer available on the widget.",
        ));
    }
    let mut updates = vec![];
    for (key, value) in context.as_object().into_iter().flatten() {
        let Some(binding) = event["context"].get(key) else {
            if generated == Some(key.as_str()) {
                continue;
            }
            return Err(io::Error::other(
                "The widget action has an unexpected context field.",
            ));
        };
        if !dynamic(binding) && binding != value {
            return Err(io::Error::other("A fixed widget action value changed."));
        }
        // Each directly bound field was explicitly submitted in this action. Other fields
        // in the renderer's model stay local, and computed context is input only.
        if let Some(path) = binding["@path"].as_str()
            && path.len() > 1
            && a2ui::path(path)
        {
            updates.push(json!({"version":"1.0","updateDataModel":{"surfaceId":surface,"path":path,"value":value}}));
        }
    }
    Ok(updates)
}
