//! Native MCP connection details for Settings › Plugins: which provider profile has each server.

use super::{folders_of, str};
use brigadier_core::{self as core, Spec, adapters, library, projects::Project};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::path::Path;

fn label<'a>(id: &str, name: &'a str) -> &'a str {
    match (id.is_empty(), name.is_empty()) {
        (_, false) => name,
        (true, true) => "This computer's login",
        (false, true) => "Added account",
    }
}

fn source(server: &Value) -> Option<String> {
    let source = server["source"].as_str()?;
    Some(match source.strip_prefix("plugin ") {
        Some(key) => format!("{} plugin", key.split('@').next().unwrap_or(key)),
        None => source.to_string(),
    })
}

fn named(server: &Value) -> String {
    library::key_name(str(&server["name"]))
}

fn same(server: &Value, item: &Value) -> bool {
    named(server).eq_ignore_ascii_case(&named(item)) || library::same(server, item)
}

/// An agent's profiles: the computer's login (id `""`), then each added account's, each as a
/// launch on it, with its name.
pub(super) fn of(data: &Path, agent: &dyn adapters::Adapter) -> Vec<(String, String, Spec)> {
    let store = crate::accounts::load(data);
    let mut all = vec![];
    for (id, name) in crate::accounts::accounts_of(&store, agent.name()) {
        let account = match id.is_empty() {
            true => None,
            false => {
                let profile = agent.accounts();
                let Some(profile) =
                    profile.filter(|_| core::check_id(&id).is_ok() && !core::gone(data, &id))
                else {
                    continue;
                };
                Some((profile.var.to_string(), core::account_home(data, &id)))
            }
        };
        let spec = Spec {
            account,
            ..Spec::default()
        };
        all.push((id, name, spec));
    }
    all
}

/// Each library server's native connections, by its key: the agent, profile, source file and
/// host that configure it, never a secret. `plugins sync` brings every profile's into the library.
pub(super) fn settings(
    data: &Path,
    projects: &[Project],
    items: &[Value],
) -> BTreeMap<String, Vec<Value>> {
    let removed = library::removed(data);
    let mut details = BTreeMap::<String, Vec<Value>>::new();
    let folders: Vec<_> = projects
        .iter()
        .filter(|p| p.trusted == Some(true))
        .flat_map(|p| folders_of(p).into_iter().map(move |folder| (&p.id, folder)))
        .collect();

    for agent in crate::setup::available() {
        for (id, name, spec) in of(data, agent) {
            let profile = label(&id, &name);
            let home = agent.mcp_profile(&spec, None);
            let local = folders.iter().flat_map(|(project, folder)| {
                agent
                    .mcp_profile(&spec, Some(folder))
                    .into_iter()
                    .filter(|s| !home.contains(s))
                    .map(move |s| (project.as_str(), s))
            });
            for (place, server) in local.chain(home.iter().cloned().map(|s| ("", s))) {
                let name = named(&server);
                if name.is_empty() || removed.contains(&format!("server:{name}")) {
                    continue;
                }
                let Some(item) = (items.iter()).find(|i| i["kind"] == "server" && same(&server, i))
                else {
                    continue;
                };
                let status = match server["enabled"] == false {
                    true => "off",
                    false => "unknown",
                };
                let connection = json!({"agent": agent.label(), "profile": profile,
                    "source": source(&server), "host": server["url"].as_str().and_then(library::host),
                    "provider": agent.name(), "account": id, "name": str(&server["name"]),
                    "place": place, "status": status});
                let connections = details.entry(str(&item["key"]).to_string()).or_default();
                if !connections.contains(&connection) {
                    connections.push(connection);
                }
            }
        }
    }
    details
}
