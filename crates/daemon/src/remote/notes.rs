//! The allowlist's rows for the session's project's notes, as the desktop's note tab, notes column
//! and Save as note send them (`app/ui/src/note`; remote design §4.1, D51 parity) [beat-competitors
//! D51]. Reading and writing them is no grant: only a note's chat, which starts an agent, is signed
//! afresh (§4.2). Each goes with `--here`, so the CLI looks for its note in that folder alone, and
//! only while no link is in it (`brigadier::own_notes`). Home's (`@home`) only to list and read, as
//! the desktop's Notes page does one project at a time, or the notes of chats in no project [phone
//! D42]. Never an image by its Mac path (`--path`, power (e)), another note's images (`--from`) or
//! a reopened chat (`--open`).

use super::allow::{Ctx, Fail, Flags, REFUSED, plain};
use super::fresh::{self, Need};
use super::rows::MAX_B64;

/// A note's words: the CLI finds a flag as a whole argument anywhere (`flag`, `has`), so one word
/// shaped as one (`--base`) is refused; text that only starts with dashes (`---`) is not.
fn text(s: &str) -> Result<(), Fail> {
    let flag = s.starts_with("--")
        && s.as_bytes().get(2).is_some_and(u8::is_ascii_alphabetic)
        && !s.contains(char::is_whitespace);
    (!flag).then_some(()).ok_or(REFUSED)
}

/// `note <id> …`, `--here` added; what its signature must name, if one is needed.
pub(super) fn row(cx: &Ctx, args: &mut Vec<String>) -> Result<Option<Need>, Fail> {
    let a = |i: usize| args.get(i).map(String::as_str).ok_or(REFUSED);
    let owner = a(1)?;
    if owner == "@home" {
        // Only the selected project's folder; the regular verb checks below still apply.
        let at = args.iter().position(|a| a == "--project");
        if let Some(at) = at {
            if at + 2 != args.len() {
                return Err(REFUSED);
            }
            cx.project(a(at + 1)?)?;
        }
    } else {
        if args.iter().any(|a| a == "--project") {
            return Err(REFUSED);
        }
        cx.visible(owner)?;
    }
    brigadier::own_notes(cx.data, owner, args).ok_or(REFUSED)?;
    let project = args.iter().position(|a| a == "--project");
    let count = project.unwrap_or(args.len());
    let mut need = None;
    match (a(2)?, count) {
        ("list" | "chats", 3) => {}
        ("list", 5) if a(3)? == "--q" => text(a(4)?)?,
        ("read" | "delete", 4) => plain(a(3)?)?,
        // Kept on the revision read (`--base`).
        ("write", 6 | 8) => {
            plain(a(3)?)?;
            text(a(4)?)?;
            text(a(5)?)?;
            let f = Flags::parse(&args[6..count], &[("--base", true)])?;
            f.get("--base").map(plain).transpose()?;
        }
        // A photo from the phone, its bytes sent; the CLI checks they are an image.
        ("image", 7) if a(5)? == "--data" => {
            plain(a(3)?)?;
            let data = a(6)?;
            if !brigadier_core::message::notes::plain_name(a(4)?)
                || data.len() > MAX_B64
                || data.starts_with("--")
            {
                return Err(REFUSED);
            }
        }
        ("pin", 5) if matches!(a(4)?, "on" | "off") => plain(a(3)?)?,
        ("rename", 5) => {
            plain(a(3)?)?;
            text(a(4)?)?;
        }
        // The note's chat, made on first use: it starts an agent, under a new id, never an existing
        // session's, which the note's delete would then delete with it.
        ("chat", 5..) => {
            plain(a(3)?)?;
            plain(a(4)?)?;
            let f = Flags::parse(
                &args[5..count],
                &[
                    ("--open", false),
                    ("--new", false),
                    ("--backend", true),
                    ("--model", true),
                ],
            )?;
            if f.has("--open") {
                if f.found_len() != 1 {
                    return Err(REFUSED);
                }
                // The CLI checks this chat is bound to a note in this exact folder.
            } else {
                if brigadier_core::session_dir(cx.data, a(4)?).exists() {
                    return Err(REFUSED);
                }
                if owner == "@home" {
                    brigadier_core::adapters::get(f.get("--backend").ok_or(REFUSED)?)
                        .ok_or(REFUSED)?;
                    super::rows::reference(f.get("--model").ok_or(REFUSED)?)?;
                } else if f.has("--backend") || f.has("--model") {
                    return Err(REFUSED);
                }
            }
            need = fresh::signed(args);
        }
        _ => return Err(REFUSED),
    }
    args.push("--here".into());
    Ok(need)
}
