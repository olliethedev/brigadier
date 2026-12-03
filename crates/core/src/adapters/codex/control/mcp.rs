//! The configured MCP servers and plugin manifests in a Codex profile.

use super::config;
use serde_json::Value;

/// Its MCP servers in the folder's `.codex/config.toml` and its home's, read only, each as the
/// relay takes it [D100], and those of the plugins on in them, each with the file or plugin it
/// comes from [D565].
// shortcut: `env_vars` and `bearer_token_env_var` aren't passed; upgrade with the library (4.12).
pub(super) fn read(
    data: &std::path::Path,
    home: &std::path::Path,
    folder: Option<&std::path::Path>,
) -> Vec<Value> {
    let (mut all, mut on) = (vec![], std::collections::BTreeMap::new());
    let locals = folder.map(|folder| folder.join(".codex/config.toml"));
    for file in locals.into_iter().chain([home.join("config.toml")]) {
        let Some(doc) = config(data, &file) else {
            continue;
        };
        let servers = doc.get("mcp_servers").and_then(|t| t.as_table_like());
        for (name, item) in servers.into_iter().flat_map(|t| t.iter()) {
            let mut d = json_of(item);
            d["name"] = name.into();
            d["headers"] = d["http_headers"].take();
            d["source"] = file.display().to_string().into();
            all.push(d);
        }
        // Its plugins, `[plugins."<plugin>@<marketplace>"] enabled = …`, the folder's word first.
        let plugins = doc.get("plugins").and_then(|t| t.as_table_like());
        for (key, item) in plugins.into_iter().flat_map(|t| t.iter()) {
            if let Some(enabled) = item.get("enabled").and_then(|e| e.as_bool()) {
                on.entry(key.to_string()).or_insert(enabled);
            }
        }
    }
    for (key, _) in on.iter().filter(|(_, on)| **on) {
        let (plugin, market) = key.split_once('@').unwrap_or((key, ""));
        // shortcut: the last version folder by name; upgrade if Codex records the one in use.
        let dir = home.join("plugins/cache").join(market).join(plugin);
        let mut versions: Vec<_> = (std::fs::read_dir(dir).into_iter().flatten())
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.join(".codex-plugin/plugin.json").is_file())
            .collect();
        versions.sort();
        if let Some(root) = versions.last() {
            let manifest = ".codex-plugin/plugin.json";
            all.extend(crate::adapters::files::plugin_servers(
                root, manifest, key, None,
            ));
        }
    }
    all
}

/// A TOML item as JSON: tables, arrays, strings, numbers and booleans.
fn json_of(item: &toml_edit::Item) -> Value {
    if let Some(t) = item.as_table_like() {
        let map: serde_json::Map<String, Value> =
            t.iter().map(|(k, v)| (k.to_string(), json_of(v))).collect();
        return map.into();
    }
    match item.as_value() {
        Some(toml_edit::Value::String(s)) => s.value().clone().into(),
        Some(toml_edit::Value::Boolean(b)) => (*b.value()).into(),
        Some(toml_edit::Value::Integer(i)) => (*i.value()).into(),
        Some(toml_edit::Value::Array(a)) => (a.iter())
            .map(|v| json_of(&toml_edit::Item::Value(v.clone())))
            .collect::<Vec<_>>()
            .into(),
        _ => Value::Null,
    }
}
