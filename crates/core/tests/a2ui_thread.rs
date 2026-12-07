//! Inline widgets keep their original row as updates arrive and as history is replayed.

use brigadier_core::thread::Thread;
use serde_json::{Value, json};

#[test]
fn a_surface_streams_updates_into_its_original_row() {
    let input = json!({"kind":"input","cid":"turn-one","backend":"fake","origin":"user","text":"Show the rollout"});
    let create = json!({"kind":"note","event":"a2ui","turn":"turn-one","messages":[
        {"version":"1.0","createSurface":{"surfaceId":"rollout","catalogId":"https://copilotkit.ai/a2ui/catalogs/playground/v1"}},
        {"version":"1.0","updateComponents":{"surfaceId":"rollout","components":[
            {"id":"root","component":"Text","text":"Rollout"}
        ]}}
    ]});
    let text = json!({"kind":"text","text":"Here is the rollout."});
    let end = json!({"kind":"turn_end","ok":true});
    let refine = json!({"kind":"input","cid":"turn-two","backend":"fake","origin":"user","text":"Name the current stage"});
    let update = json!({"kind":"note","event":"a2ui","turn":"turn-two","messages":[
        {"version":"1.0","updateDataModel":{"surfaceId":"rollout","path":"/stage","value":"verified"}}
    ]});

    let mut live = Thread::default();
    live.push(&input);
    live.push(&create);
    let first = surface(&live.take().expect("streamed changes")).clone();
    assert_eq!(first["surfaceId"], "rollout");
    assert_eq!(first["turnId"], "turn-one");
    live.push(&text);
    live.push(&end);
    assert!(
        live.session("chat", "", None, None)["work"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    live.push(&refine);
    live.take();
    live.push(&update);
    let delta = live.take().expect("streamed update");
    let updated = surface(&delta);
    assert_eq!(updated["id"], first["id"]);
    assert_eq!(updated["turnId"], first["turnId"]);
    assert_eq!(
        updated["messages"][2]["updateDataModel"]["value"],
        "verified"
    );

    let mut replayed = Thread::default();
    for event in [input, create, text, end, refine, update] {
        replayed.push(&event);
    }
    let history = replayed.session("chat", "", None, None);
    assert_eq!(surface(&history), updated);
    assert!(
        history["items"]
            .as_array()
            .unwrap()
            .iter()
            .any(|row| row["text"] == "Here is the rollout.")
    );
}

fn surface(frame: &Value) -> &Value {
    frame["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["kind"] == "a2ui")
        .expect("inline widget row")
}
