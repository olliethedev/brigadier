//! The owner's and agents' input to an emulator: touches, keys and text, on its gRPC.

use super::{Emu, lock, pb, words};
use pb::keyboard_event::KeyEventType;

/// The owner's live input goes on one stream per emulator, as Android Studio's: in order, without a
/// call for each event; one that ended opens again with the next event. An agent's is a call each, so
/// a failure is heard and the daemon goes by adb instead (droid.rs).
pub(super) async fn send(e: &Emu, ev: pb::input_event::Type, live: bool) -> Result<(), String> {
    use pb::input_event::Type;
    if !live {
        let mut c = e.client.clone();
        let sent = match ev {
            Type::KeyEvent(k) => c.send_key(k).await.map(drop),
            Type::TouchEvent(t) => c.send_touch(t).await.map(drop),
            _ => Ok(()),
        };
        return sent.map_err(words);
    }
    let mut ev = pb::InputEvent { r#type: Some(ev) };
    let mut tx = lock(&e.input);
    if let Some(t) = tx.as_ref() {
        match t.send(ev) {
            Ok(()) => return Ok(()),
            Err(back) => ev = back.0,
        }
    }
    let (t, rx) = tokio::sync::mpsc::unbounded_channel();
    let mut client = e.client.clone();
    tokio::spawn(async move {
        let events = tokio_stream::wrappers::UnboundedReceiverStream::new(rx);
        if let Err(s) = client.stream_input_event(events).await {
            eprintln!("input: {}", words(s));
        }
    });
    t.send(ev).map_err(|_| "The input stream didn't open.")?;
    *tx = Some(t);
    Ok(())
}

pub(super) async fn key(e: &Emu, key: &str, kind: KeyEventType, live: bool) -> Result<(), String> {
    let ev = pb::KeyboardEvent {
        event_type: kind as i32,
        key: key.into(),
        ..Default::default()
    };
    send(e, pb::input_event::Type::KeyEvent(ev), live).await
}

/// Keys held down around the last: `cmd+a`, `shift+tab`.
pub(super) async fn combo(e: &Emu, keys: &[String], live: bool) -> Result<(), String> {
    let Some((last, held)) = keys.split_last() else {
        return Err("No key given.".into());
    };
    for m in held {
        key(e, m, KeyEventType::Keydown, live).await?;
    }
    let sent = key(e, last, KeyEventType::Keypress, live).await;
    for m in held.iter().rev() {
        key(e, m, KeyEventType::Keyup, live).await?;
    }
    sent
}

pub(super) async fn touch(e: &Emu, x: i32, y: i32, down: bool, live: bool) -> Result<(), String> {
    let touch = pb::Touch {
        x,
        y,
        identifier: 0,
        pressure: i32::from(down),
        expiration: pb::touch::EventExpiration::NeverExpire as i32,
        ..Default::default()
    };
    let ev = pb::TouchEvent {
        touches: vec![touch],
        display: 0,
    };
    send(e, pb::input_event::Type::TouchEvent(ev), live).await
}

/// A failure after part of the input went: the daemon mustn't send it all again by adb (droid.rs).
pub(super) fn partly(e: String) -> String {
    format!("{e}; part of it was sent, so it may or may not have been done: read the screen again.")
}

/// An agent's text: printable ASCII as key events; anything else pasted from the clipboard, which is
/// put back after (the emulator's keyboard has no keys for it).
pub(super) async fn text(e: &Emu, text: &str) -> Result<(), String> {
    if text.chars().all(|c| (' '..='~').contains(&c)) {
        let chars: Vec<char> = text.chars().collect();
        // The proto warns against more than ~1 kB a call.
        for (i, part) in chars.chunks(500).enumerate() {
            let ev = pb::KeyboardEvent {
                text: part.iter().collect(),
                ..Default::default()
            };
            let sent = send(e, pb::input_event::Type::KeyEvent(ev), false).await;
            sent.map_err(|err| if i > 0 { partly(err) } else { err })?;
        }
        return Ok(());
    }
    let mut c = e.client.clone();
    let was = c.get_clipboard(()).await.ok().map(|r| r.into_inner());
    c.set_clipboard(pb::ClipData { text: text.into() })
        .await
        .map_err(words)?;
    // The guest hears the host's clipboard a moment later.
    tokio::time::sleep(std::time::Duration::from_millis(150)).await;
    let pasted = combo(e, &["Control".into(), "v".into()], false).await;
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    if let Some(was) = was {
        let _ = c.set_clipboard(was).await;
    }
    pasted
}
