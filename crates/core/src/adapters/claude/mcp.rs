//! The user's own MCP servers in Claude Code's config, for the relay [D100], and the library at
//! launch [D2043].

use crate::adapters::{cli_home, files, home_path};
use crate::{Spec, library};
use serde_json::{Map, Value, json};
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

/// The user's MCP servers in its global config, user scope, this folder's local scope, its
/// `.mcp.json` and its plugins', read only, the local first (code.claude.com/docs/en/mcp) [D100];
/// each with its `source`, the file or plugin it comes from [D565].
// shortcut: `${VAR}` in values isn't expanded; upgrade when a relay call needs one.
pub fn mcp_servers(folder: &Path) -> Vec<Value> {
    read_servers(
        Some(folder),
        &home_path(".claude.json"),
        &home_path(".claude"),
    )
}

pub(super) fn profile(spec: &Spec, folder: Option<&Path>) -> Vec<Value> {
    let home = cli_home(spec, ".claude", "");
    let config = match spec.account.is_some() {
        true => home.join(".claude.json"),
        false => home_path(".claude.json"),
    };
    read_servers(folder, &config, &home)
}

fn read_servers(folder: Option<&Path>, config: &Path, home: &Path) -> Vec<Value> {
    let v = read(config);
    let (project, mcp) = folder.map_or_else(
        || (Value::Null, String::new()),
        |folder| {
            let path = folder.join(".mcp.json");
            (read(&path), path.display().to_string())
        },
    );
    let local = folder.map_or(&Value::Null, |folder| {
        &v["projects"][folder.display().to_string()]["mcpServers"]
    });
    let config = config.display().to_string();
    let all = [
        (local, &config),
        (&project["mcpServers"], &mcp),
        (&v["mcpServers"], &config),
    ];
    let mut found: Vec<Value> = (all.into_iter())
        .flat_map(|(m, from)| (m.as_object().into_iter().flatten()).map(move |s| (s, from)))
        .map(|((name, d), from)| {
            let mut d = d.clone();
            (d["name"], d["source"]) = (name.as_str().into(), from.as_str().into());
            d
        })
        .collect();
    found.extend(read_plugins(folder, home));
    found
}

fn read(path: &Path) -> Value {
    serde_json::from_slice(&std::fs::read(path).unwrap_or_default()).unwrap_or_default()
}

/// Whether Claude Code has plugin `key` installed, at home or for a project [D608].
pub fn has_plugin(key: &str) -> bool {
    let installed = read(&home_path(".claude/plugins/installed_plugins.json"));
    installed["plugins"][key]
        .as_array()
        .is_some_and(|a| !a.is_empty())
}

/// Turns plugin `key` on, as `enabledPlugins` [D608]: in the user's settings for every project,
/// or in each folder's own local settings. A file that isn't JSON is left as it is.
pub fn plugin_on(key: &str, folders: Option<&[PathBuf]>) -> io::Result<()> {
    let files: Vec<PathBuf> = match folders {
        None => vec![home_path(".claude/settings.json")],
        Some(f) => (f.iter())
            .map(|f| f.join(".claude/settings.local.json"))
            .collect(),
    };
    for f in files {
        let text = std::fs::read(&f).unwrap_or_default();
        let bad = || io::Error::other(format!("{} isn't JSON Brigadier can change.", f.display()));
        let mut v: Value = match text.iter().all(u8::is_ascii_whitespace) {
            true => json!({}),
            false => serde_json::from_slice(&text).map_err(|_| bad())?,
        };
        let on = v.get("enabledPlugins").unwrap_or(&Value::Null);
        if !v.is_object() || !(on.is_object() || on.is_null()) {
            return Err(bad());
        }
        v["enabledPlugins"][key] = true.into();
        std::fs::create_dir_all(f.parent().unwrap_or(Path::new(".")))?;
        // Through a link to the file the link points at, so a dotfiles link stays one.
        let to = brigadier_frames::canonical(&f).unwrap_or(f);
        crate::write_atomic(&to, format!("{v:#}\n").as_bytes())?;
    }
    Ok(())
}

/// The servers of each plugin on in this folder, the last of the user's, the project's and its
/// local `enabledPlugins` winning, named as Claude names them, `plugin:<plugin>:<server>`
/// (code.claude.com/docs/en/plugins-reference) [D565].
fn plugin_servers(folder: &Path) -> Vec<Value> {
    read_plugins(Some(folder), &home_path(".claude"))
}

fn read_plugins(folder: Option<&Path>, home: &Path) -> Vec<Value> {
    let local = folder.into_iter().flat_map(|folder| {
        [
            folder.join(".claude/settings.json"),
            folder.join(".claude/settings.local.json"),
        ]
    });
    let settings = std::iter::once(home.join("settings.json")).chain(local);
    let mut on = Map::new();
    for f in settings.map(|f| read(&f)) {
        on.extend(f["enabledPlugins"].as_object().cloned().unwrap_or_default());
    }
    let installed = read(&home.join("plugins/installed_plugins.json"));
    let mut all = vec![];
    for (key, _) in on.iter().filter(|(_, v)| **v == true) {
        let installs = installed["plugins"][key].as_array().cloned();
        let installs = installs.unwrap_or_default();
        let here =
            (installs.iter()).find(|i| i["projectPath"].as_str() == folder.and_then(Path::to_str));
        if let Some(root) = here
            .or(installs.first())
            .and_then(|i| i["installPath"].as_str())
        {
            let (manifest, var) = (".claude-plugin/plugin.json", Some("${CLAUDE_PLUGIN_ROOT}"));
            all.extend(files::plugin_servers(Path::new(root), manifest, key, var));
        }
    }
    all
}

/// The servers of Claude Code's Slack plugin when it's on in the worker's project, under the
/// plugin's own names, so Claude uses the sign-in it keeps for them: the one exception to naked
/// workers, as `--strict-mcp-config` connects no plugin servers [D586].
fn slack(cwd: &Path) -> Map<String, Value> {
    let root = crate::projects::root(cwd).unwrap_or_else(|| cwd.into());
    (plugin_servers(&root).into_iter())
        .filter(|s| s["source"] == "plugin slack@claude-plugins-official")
        .filter_map(|mut s| {
            let o = s.as_object_mut()?;
            o.remove("source");
            let name = o.remove("name")?.as_str()?.to_string();
            Some((name, s))
        })
        .collect()
}

/// Keep a worker's native settings under the session's private directory, for Claude to read
/// at launch. The command line holds a path, and each new launch replaces the previous config.
fn worker_config(dir: &Path, servers: Map<String, Value>) -> String {
    let path = dir.join("worker-mcp.json");
    if servers.is_empty() {
        let _ = fs::remove_file(&path);
        return r#"{"mcpServers":{}}"#.into();
    }
    let tmp = path.with_extension(format!("{}.tmp", files::uuid()));
    let mut options = OpenOptions::new();
    let wrote = brigadier_frames::private(options.create_new(true).write(true))
        .open(&tmp)
        .and_then(|mut file| {
            let written = file.write_all(json!({"mcpServers": servers}).to_string().as_bytes());
            drop(file);
            let replaced = written.and_then(|()| fs::rename(&tmp, &path));
            if replaced.is_err() {
                let _ = fs::remove_file(&tmp);
            }
            replaced
        });
    match wrote {
        Ok(()) => path.display().to_string(),
        // Claude reports the unreadable config and cannot start with stale settings.
        Err(_) => dir
            .join(format!("unavailable-mcp-{}.json", files::uuid()))
            .display()
            .to_string(),
    }
}

/// Every launch gets the library [D62]: a naked one only it, a lead's beside the user's own.
pub fn launch(spec: &Spec, argv: &mut Vec<String>, env: &mut Vec<(String, String)>) {
    let cwd = Path::new(&spec.cwd);
    if spec.naked {
        // A connector call's child keeps the account's claude.ai connectors, that one alone [D60].
        if let Some(name) = spec.opts.get("connector") {
            return super::connector::launch(spec, cwd, name, argv, env);
        }
        let (servers, _) = library(spec, cwd, argv, env);
        super::control::naked(argv, &worker_config(&spec.dir, servers));
        // A skill run's skill, in a folder Claude reads skills from [D60].
        let run = spec.dir.join("skill-run");
        if library::run_skill(spec, &run.join(".claude/skills")).is_some() {
            argv.extend(["--add-dir".into(), run.display().to_string()]);
        }
        // How it signs in stays, though the user's settings don't: their helper commands, never a value.
        let user = read(&cli_home(spec, ".claude", "settings.json"));
        let at = argv.iter().rposition(|a| a == "--settings");
        if let Some(at) = at {
            let mut settings: Value = serde_json::from_str(&argv[at + 1]).unwrap_or_default();
            for k in [
                "apiKeyHelper",
                "awsAuthRefresh",
                "awsCredentialExport",
                "gcpAuthRefresh",
            ] {
                if user[k].is_string() {
                    settings[k] = user[k].clone();
                }
            }
            // Its commands and skills are back [D60]: those the library holds off stay off.
            // Beside the computer-use skill held off at every launch [D28].
            for (name, off) in skills_held(spec, cwd) {
                settings["skillOverrides"][name] = off;
            }
            argv[at + 1] = settings.to_string();
        }
        return;
    }
    let (servers, mut off) = library(spec, cwd, argv, env);
    let file = spec.dir.join("plugins/mcp.json");
    let body = json!({ "mcpServers": servers }).to_string();
    match !servers.is_empty() && std::fs::write(&file, body).is_ok() {
        true => argv.extend(["--mcp-config".into(), file.display().to_string()]),
        // None given in their place: the user's own copies stay on.
        false => off.clear(),
    }
    let (data, project) = (crate::data_of(spec), spec.project.as_deref());
    off.extend(library::own_off(&data, project, &profile(spec, Some(cwd))));
    let skills = skills_held(spec, cwd);
    // Claude Code drops its Slack plugin's server for a claude.ai Slack connector at the same
    // address, even one not signed in; the plugin is the Slack Brigadier uses [D586, D768].
    if !slack(cwd).is_empty() {
        off.push("claude.ai Slack".into());
    }
    let denied: Vec<Value> = (off.iter()).map(|n| json!({ "serverName": n })).collect();
    let at = argv.iter().rposition(|a| a == "--settings");
    if let (false, Some(at)) = (denied.is_empty() && skills.is_empty(), at) {
        let mut settings: Value = serde_json::from_str(&argv[at + 1]).unwrap_or_default();
        if !denied.is_empty() {
            settings["deniedMcpServers"] = denied.into();
        }
        for (name, off) in skills {
            settings["skillOverrides"][name] = off;
        }
        argv[at + 1] = settings.to_string();
    }
}

/// Its own skills the library holds off here: `skillOverrides` (code.claude.com/docs/en/skills),
/// which a plugin's skill doesn't take.
fn skills_held(spec: &Spec, cwd: &Path) -> Map<String, Value> {
    let hidden = library::hidden(&crate::data_of(spec), spec.project.as_deref());
    (super::commands::fixed(Some(cwd), Some(spec)).iter())
        .filter(|k| hidden.has(k))
        .filter_map(|k| Some((k["name"].as_str()?.to_string(), "off".into())))
        .collect()
}

/// The library at launch, its skills' folder added: its servers by name, and the names of the
/// user's own servers it turns off. A naked launch has no servers of its own, so one it keeps as
/// Claude has it goes in under its own name, Claude's sign-in with it [D62, D586].
fn library(
    spec: &Spec,
    cwd: &Path,
    argv: &mut Vec<String>,
    env: &mut Vec<(String, String)>,
) -> (Map<String, Value>, Vec<String>) {
    // Its own skill of a library skill's name wins, and no flag turns only that one off: the
    // library's isn't linked [D415]. A naked one loads only the project's own.
    let project = cwd.join(".claude");
    let own: Vec<String> = (super::commands::fixed(Some(cwd), Some(spec)).into_iter())
        .filter(|k| k["kind"] == "skill")
        .filter(|k| {
            !spec.naked
                || k["path"]
                    .as_str()
                    .is_some_and(|p| Path::new(p).starts_with(&project))
        })
        .filter_map(|k| k["name"].as_str().map(String::from))
        .collect();
    let Some(kit) = library::kit(spec, &own) else {
        return (Map::new(), vec![]);
    };
    argv.extend(["--add-dir".into(), kit.dir.display().to_string()]);
    // Its own copy of each goes off for this session by name, the user's others untouched [D407].
    // A worker's in its worktree: the project's local scope is under the project's own folder.
    let root = crate::projects::root(cwd).filter(|_| spec.naked);
    let mine = profile(spec, Some(root.as_deref().unwrap_or(cwd)));
    let (given, off) = library::split(&kit.servers, &mine);
    // Each secret reaches its server through a variable of Claude's own env, never the file.
    let mut servers = Map::new();
    for (i, s) in given.iter().enumerate() {
        let name = library::named(s["name"].as_str().unwrap_or(""));
        // The proxy's bearer as it is: Claude empties a credential-looking `${VAR}` in a remote
        // server's headers (w07 §2); it opens only this session's proxy.
        if s["to"].is_string() {
            servers.insert(
                name,
                json!({"type": "http", "url": s["to"], "headers": s["headers"]}),
            );
            continue;
        }
        let mut vars = Map::new();
        for (k, v) in s["env"].as_object().into_iter().flatten() {
            let var = format!("BRIGADIER_MCP_{i}_{k}");
            env.push((var.clone(), v.as_str().unwrap_or("").into()));
            vars.insert(k.clone(), format!("${{{var}}}").into());
        }
        servers.insert(
            name,
            json!({"command": s["command"], "args": s["args"], "env": vars}),
        );
    }
    let kept = |o: &&Value| {
        kit.servers
            .iter()
            .any(|s| library::keeps(s) && library::same(o, s))
    };
    for mut o in mine.iter().filter(|_| spec.naked).filter(kept).cloned() {
        let name = o["name"].as_str().unwrap_or("").to_string();
        if let Some(o) = o.as_object_mut() {
            o.remove("source");
            o.remove("name");
        }
        // The first of a name, the local one, as Claude takes it.
        servers.entry(name).or_insert(o);
    }
    (servers, off)
}
