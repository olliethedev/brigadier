//! Starting or reaching one MCP server, before any greeting.

use super::{Way, http, str};
use brigadier_core::{self as core, adapters};
use serde_json::Value;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc::channel;
use std::thread;

/// Starts or reaches a server.
pub(super) fn reach(data: &Path, me: &str, server: &Value, cwd: &Path) -> Result<Way, String> {
    let name = str(&server["name"]);
    let way = match server["url"].as_str() {
        Some(url) => {
            // A library one with its key or the daemon's current token, straight from the daemon.
            let ours = server["agent"] == "library" && server["sign_in"] != "cli";
            let key = server["key"].as_str().filter(|_| ours);
            let (url, own, signed) = match key {
                Some(key) => {
                    let (url, h, _) = crate::signin::reach(data, key, None)?;
                    let used = h
                        .get("Authorization")
                        .and_then(Value::as_str)
                        .map(String::from);
                    (url, Value::Object(h), Some((data.into(), key.into(), used)))
                }
                None => (url.into(), server["headers"].clone(), None),
            };
            let headers = (own.as_object()).filter(|h| !h.is_empty()).map(|h| {
                let path = core::session_dir(data, me)
                    .join(format!("mcp-{}.headers", core::adapters::uuid()));
                (path, http::lines(h))
            });
            let headers = match headers {
                Some((path, text)) => {
                    let mut f = std::fs::OpenOptions::new();
                    #[cfg(unix)]
                    std::os::unix::fs::OpenOptionsExt::mode(&mut f, 0o600);
                    let mut file = f
                        .write(true)
                        .create_new(true)
                        .open(&path)
                        .map_err(|e| e.to_string())?;
                    file.write_all(text.as_bytes()).map_err(|e| e.to_string())?;
                    Some(path)
                }
                None => None,
            };
            Way::Http {
                url,
                headers,
                session: None,
                signed,
            }
        }
        None => {
            let command = server["command"].as_str().filter(|c| !c.is_empty());
            let command = command.ok_or_else(|| format!("{name} has no command or url"))?;
            let login = adapters::setup::login();
            let var = |k: &str| std::env::var(k).unwrap_or_default();
            let mut c = Command::new(command);
            let args = (server["args"].as_array().into_iter().flatten()).filter_map(Value::as_str);
            let env = (server["env"].as_object().into_iter().flatten())
                .map(|(k, v)| (k.clone(), str(v).to_string()));
            c.args(args)
                .current_dir(
                    server["cwd"]
                        .as_str()
                        .map_or(cwd.to_path_buf(), PathBuf::from),
                )
                .env_clear()
                .envs(brigadier_core::adapters::setup::system_env())
                .envs([
                    ("HOME", var("HOME")),
                    ("USER", var("USER")),
                    ("TMPDIR", var("TMPDIR")),
                ])
                .envs([
                    ("LANG", "en_US.UTF-8".to_string()),
                    ("PATH", login.path.clone()),
                ])
                .envs(login.vars)
                .envs(env)
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::null());
            // Its own process group, so a Stop of the agent's turn doesn't take it down.
            let mut child = brigadier_frames::spawn::grouped(&mut c)
                .map_err(|e| format!("{name} didn't start: {e}"))?;
            let (stdin, stdout) = (child.stdin.take().unwrap(), child.stdout.take().unwrap());
            let (tx, lines) = channel();
            thread::spawn(move || {
                for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                    if tx.send(line).is_err() {
                        break;
                    }
                }
            });
            Way::Pipe {
                child,
                stdin,
                lines,
            }
        }
    };
    Ok(way)
}
