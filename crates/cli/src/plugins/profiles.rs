//! Native MCP connection details for Settings and the chat tool picker.

use super::{folders_of, str};
use brigadier_core::{self as core, Spec, adapters, library, projects::Project};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

/// An address shown outside the provider's config must omit user info, port, path and query.
pub(super) fn host(url: &str) -> Option<&str> {
    let (scheme, rest) = url.split_once("://")?;
    if !matches!(scheme, "http" | "https") {
        return None;
    }
    let authority = rest.split(['/', '?', '#', '\\']).next()?;
    let host = authority.rsplit('@').next()?;
    let name = match host.strip_prefix('[') {
        Some(address) => {
            let (ip, suffix) = address.split_once(']')?;
            if ip.parse::<std::net::Ipv6Addr>().is_err() || !port(suffix) {
                return None;
            }
            &host[..ip.len() + 2]
        }
        None => {
            let (name, suffix) = match host.find(':') {
                Some(at) => host.split_at(at),
                None => (host, ""),
            };
            if !port(suffix)
                || !name
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
            {
                return None;
            }
            name
        }
    };
    (!name.is_empty()).then_some(name)
}

fn port(suffix: &str) -> bool {
    suffix.is_empty()
        || suffix
            .strip_prefix(':')
            .is_some_and(|port| port.parse::<u16>().is_ok())
}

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

fn describe(agent: &dyn adapters::Adapter, profile: &str, server: &Value) -> Value {
    json!({"agent": agent.label(), "profile": profile, "source": source(server),
        "host": server["url"].as_str().and_then(host)})
}

fn named(server: &Value) -> String {
    library::key_name(str(&server["name"]))
}

fn same(server: &Value, item: &Value) -> bool {
    named(server).eq_ignore_ascii_case(&named(item)) || library::same(server, item)
}

/// Adds display details beside the library's records. An extra profile's native-only servers
/// have no library record to act on and are shown separately.
pub(super) fn settings(
    data: &Path,
    projects: &[Project],
    items: &[Value],
) -> (BTreeMap<String, Vec<Value>>, Vec<Value>) {
    let account_store = crate::accounts::load(data);
    let removed = library::removed(data);
    let mut details = BTreeMap::<String, Vec<Value>>::new();
    let mut others: Vec<(Value, Vec<Value>)> = vec![];
    let folders: Vec<_> = projects
        .iter()
        .filter(|p| p.trusted == Some(true))
        .flat_map(|p| folders_of(p).into_iter().map(move |folder| (&p.id, folder)))
        .collect();

    for agent in crate::setup::available() {
        for (id, name) in crate::accounts::accounts_of(&account_store, agent.name()) {
            let account = if id.is_empty() {
                None
            } else {
                let Some(profile) = agent
                    .accounts()
                    .filter(|_| core::check_id(&id).is_ok() && !core::gone(data, &id))
                else {
                    continue;
                };
                Some((profile.var.to_string(), core::account_home(data, &id)))
            };
            let spec = Spec {
                account,
                ..Spec::default()
            };
            let profile = label(&id, &name);
            let home = agent.mcp_profile(&spec, None);
            let local = folders.iter().flat_map(|(project, folder)| {
                agent
                    .mcp_profile(&spec, Some(folder))
                    .into_iter()
                    .filter(|s| !home.contains(s))
                    .map(move |s| (*project, s))
            });
            for (place, server) in local
                .map(|(p, s)| (p.as_str(), s))
                .chain(home.iter().cloned().map(|s| ("", s)))
            {
                let name = named(&server);
                let key = format!("server:{name}");
                if name.is_empty() || removed.contains(&key) {
                    continue;
                }
                let mut connection = describe(agent, profile, &server);
                connection["provider"] = agent.name().into();
                connection["account"] = id.as_str().into();
                connection["name"] = str(&server["name"]).into();
                connection["place"] = place.into();
                connection["status"] = if server["enabled"] == false {
                    "off"
                } else {
                    "unknown"
                }
                .into();
                let connections = if let Some(i) = items
                    .iter()
                    .find(|i| i["kind"] == "server" && same(&server, i))
                {
                    details.entry(str(&i["key"]).to_string()).or_default()
                } else if let Some(at) = others.iter().position(|(i, _)| same(&server, i)) {
                    &mut others[at].1
                } else {
                    others.push((server, vec![]));
                    &mut others.last_mut().expect("just added").1
                };
                if !connections.contains(&connection) {
                    connections.push(connection);
                }
            }
        }
    }
    let native = others
        .into_iter()
        .map(|(server, connections)| {
            let name = named(&server);
            json!({"key": format!("native:{name}"), "kind": "server", "name": name,
            "scope": {"projects": []}, "on": connections.iter().any(|c| c["status"] != "off"),
            "status": null, "sign_in": null, "signed_in": null, "agents": [], "note": null,
            "description": "", "detail": "", "native_only": true, "connections": connections})
        })
        .collect();
    (details, native)
}

/// Labels the route chosen by the existing launch rules. A library copy remains the library
/// route even if the current profile has another server with the same name.
pub(crate) fn chat(data: &Path, backend: &str, id: &str, run: &Spec, commands: &mut Vec<Value>) {
    let Some(agent) = adapters::get(backend) else {
        return;
    };
    if run.naked {
        return;
    }
    let folder = (!core::projects::held(data, run))
        .then(|| Path::new(&run.cwd))
        .filter(|path| !path.as_os_str().is_empty());
    let own = agent.mcp_profile(run, folder);
    let mut launch = run.clone();
    if folder.is_none() {
        let home = adapters::home_path("");
        launch.cwd = home.display().to_string();
    }
    let items = library::items(data);
    let active = items
        .iter()
        .filter(|i| i["kind"] == "server" && library::on(i, run.project.as_deref()))
        .cloned()
        .collect::<Vec<_>>();
    let (mounted, _) = library::split(&active, &agent.launched_servers(&launch));
    let held = library::own_off(data, run.project.as_deref(), &own);
    let account_store = crate::accounts::load(data);
    let names = crate::accounts::accounts_of(&account_store, backend);
    let profile = label(
        id,
        names
            .iter()
            .find(|(account, _)| account == id)
            .map_or("", |(_, name)| name),
    );
    let mut seen = BTreeSet::new();
    for server in own {
        let name = str(&server["name"]);
        if name.is_empty()
            || !seen.insert(name.to_string())
            || server["enabled"] == false
            || held.iter().any(|held| held == name)
        {
            continue;
        }
        let name = items
            .iter()
            .find(|i| i["kind"] == "server" && same(&server, i))
            .map_or_else(|| named(&server), |i| str(&i["name"]).to_string());
        if name.is_empty() || mounted.iter().any(|i| i["name"] == name) {
            continue;
        }
        let connection = describe(agent, profile, &server);
        if let Some(item) = commands
            .iter_mut()
            .find(|item| item["kind"] == "mcp" && item["name"] == name)
        {
            item["connection"] = connection;
        } else {
            commands.push(
                json!({"name": name, "kind": "mcp", "instant": false, "connection": connection}),
            );
        }
    }
    for item in commands
        .iter_mut()
        .filter(|item| item["kind"] == "mcp" && item["connection"].is_null())
    {
        if let Some(server) = mounted.iter().find(|server| server["name"] == item["name"]) {
            item["connection"] = json!({"agent":"Brigadier", "profile":"Library",
                "host":server["url"].as_str().and_then(host)});
        }
    }
}
