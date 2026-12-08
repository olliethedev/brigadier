//! The current widget and its reachable controls, as the clients render them.

use super::{operation, path};
use serde_json::Value;
use std::collections::HashMap;
use std::io;

pub(crate) struct Surface<'a> {
    pub model: Value,
    nodes: HashMap<&'a str, &'a Value>,
}

pub(crate) fn binding(value: &Value) -> Option<&str> {
    value["@path"].as_str().filter(|p| path(p))
}

impl<'a> Surface<'a> {
    pub fn read(messages: &'a [Value]) -> Option<Self> {
        let mut surface = Self {
            model: Value::Null,
            nodes: HashMap::new(),
        };
        for (kind, body) in messages.iter().filter_map(operation) {
            match kind {
                "createSurface" => {
                    surface.model = body
                        .get("dataModel")
                        .cloned()
                        .unwrap_or_else(|| Value::Object(Default::default()));
                }
                "updateDataModel" => {
                    let raw = body["path"].as_str().unwrap_or("");
                    write(&mut surface.model, &parts(raw), &body["value"]);
                }
                "deleteSurface" => return None,
                _ => {}
            }
            for node in body["components"].as_array().into_iter().flatten() {
                surface.nodes.insert(node["id"].as_str()?, node);
            }
        }
        Some(surface)
    }

    pub fn value<'v>(&'v self, property: &'v Value) -> &'v Value {
        let Some(at) = binding(property) else {
            return property;
        };
        if at == "/" {
            return &self.model;
        }
        self.model.pointer(at).unwrap_or(&Value::Null)
    }

    pub fn reachable(&self) -> Option<Vec<&'a Value>> {
        let mut nodes = Vec::new();
        self.visit("root", &mut Vec::new(), &mut nodes)
            .then_some(nodes)
    }

    fn visit(&self, id: &str, parents: &mut Vec<&'a str>, reached: &mut Vec<&'a Value>) -> bool {
        let Some((&id, &node)) = self.nodes.get_key_value(id) else {
            return false;
        };
        if parents.len() >= 24 || parents.contains(&id) || reached.len() >= 256 {
            return false;
        }
        if node["component"] == "Form"
            && parents
                .iter()
                .any(|parent| self.nodes[parent]["component"] == "Form")
        {
            return false;
        }
        reached.push(node);
        parents.push(id);
        let valid = match node["component"].as_str() {
            Some("Column" | "Row" | "Grid" | "Card" | "Section" | "Form") => {
                entries(self.value(&node["children"]))
                    .filter_map(Value::as_str)
                    .all(|child| self.visit(child, parents, reached))
            }
            Some(kind @ ("Accordion" | "Tabs")) => {
                let key = if kind == "Accordion" { "items" } else { "tabs" };
                entries(self.value(&node[key]))
                    .take(128)
                    .filter_map(|entry| entry["child"].as_str())
                    .filter(|child| !child.is_empty())
                    .all(|child| self.visit(child, parents, reached))
            }
            _ => true,
        };
        parents.pop();
        valid
    }

    /// A path bound to a control is editable. Other context bindings read the current model.
    pub fn editable(&self, nodes: &[&Value], at: &str, value: &Value) -> io::Result<bool> {
        let mut editable = false;
        for node in nodes {
            if binding(&node["value"]) != Some(at) {
                continue;
            }
            let valid = match node["component"].as_str() {
                Some("TextField" | "TextArea") => value.is_string(),
                Some("CheckBox" | "Switch") => value.is_boolean(),
                Some("Slider") => value.as_f64().is_some_and(|value| {
                    let min = self.value(&node["min"]).as_f64().unwrap_or(0.0);
                    let max = self.value(&node["max"]).as_f64().unwrap_or(100.0);
                    (min..=max).contains(&value)
                }),
                Some("Select" | "RadioGroup" | "SegmentedControl") => {
                    value.as_str().is_some_and(|choice| {
                        !choice.is_empty()
                            && entries(self.value(&node["options"]))
                                .take(128)
                                .any(|option| option["value"] == choice)
                    })
                }
                _ => continue,
            };
            if !valid {
                return Err(io::Error::other(
                    "The widget action has an invalid field value.",
                ));
            }
            editable = true;
        }
        Ok(editable)
    }
}

fn entries(value: &Value) -> impl Iterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}

fn parts(path: &str) -> Vec<String> {
    if path.is_empty() || path == "/" {
        return vec![];
    }
    path[1..]
        .split('/')
        .map(|key| key.replace("~1", "/").replace("~0", "~"))
        .collect()
}

fn write(model: &mut Value, keys: &[String], value: &Value) {
    let Some((key, keys)) = keys.split_first() else {
        *model = value.clone();
        return;
    };
    if let Some(items) = model.as_array_mut() {
        let Ok(at) = key.parse::<usize>() else { return };
        if at > items.len() || at.to_string() != *key {
            return;
        }
        if keys.is_empty() && value.is_null() {
            if at < items.len() {
                items.remove(at);
            }
        } else if at == items.len() {
            let mut item = Value::Null;
            write(&mut item, keys, value);
            items.push(item);
        } else {
            write(&mut items[at], keys, value);
        }
    } else {
        if !model.is_object() {
            *model = Value::Object(Default::default());
        }
        let fields = model.as_object_mut().unwrap();
        if keys.is_empty() && value.is_null() {
            fields.remove(key);
        } else {
            write(
                fields.entry(key.clone()).or_insert(Value::Null),
                keys,
                value,
            );
        }
    }
}
