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

#[test]
fn a_surface_at_its_update_limit_can_be_deleted() {
    let mut thread = Thread::default();
    thread.push(&json!({"kind":"input","cid":"turn","backend":"fake","origin":"user","text":"Show a widget"}));
    let mut messages = vec![json!({"version":"1.0","createSurface":{
        "surfaceId":"rollout","catalogId":"https://copilotkit.ai/a2ui/catalogs/playground/v1"
    }})];
    for index in 1..128 {
        messages.push(json!({"version":"1.0","updateDataModel":{
            "surfaceId":"rollout","path":"/stage","value":index
        }}));
    }
    thread.push(&json!({"kind":"note","event":"a2ui","turn":"turn","messages":messages}));
    assert_eq!(thread.a2ui_rows().count(), 1);
    let update = [json!({"version":"1.0","updateDataModel":{
        "surfaceId":"rollout","path":"/stage","value":128
    }})];
    assert!(thread.a2ui_change(&update, true).is_err());
    let delete = [json!({"version":"1.0","deleteSurface":{"surfaceId":"rollout"}})];
    assert_eq!(thread.a2ui_change(&delete, true).unwrap(), "rollout");
    thread.push(&json!({"kind":"note","event":"a2ui","turn":"turn","messages":delete}));
    assert_eq!(thread.a2ui_rows().count(), 0);
    assert!(thread.a2ui_change(&messages[..1], true).is_err());
}

#[test]
fn catalog_buttons_send_only_their_declared_choices() {
    let mut thread = Thread::default();
    thread.push(&json!({"kind":"input","cid":"turn","backend":"fake","origin":"user","text":"Show my choices"}));
    thread.push(&json!({"kind":"note","event":"a2ui","turn":"turn","messages":[
        {"version":"1.0","createSurface":{
            "surfaceId":"choices","catalogId":"https://copilotkit.ai/a2ui/catalogs/playground/v1"
        }},
        {"version":"1.0","updateComponents":{"surfaceId":"choices","components":[
            {"id":"implicit","component":"FollowUp","items":[
                {"label":"Details","message":"Show details"}
            ]},
            {"id":"bound","component":"FollowUp","items":["Explain"],
                "onFollowUp":{"event":{"name":"explain","context":{"part":3}}}},
            {"id":"card","component":"EntityCard","title":"Rollout","actions":[
                {"label":"Pick"}, {"label":"Read docs","href":"https://example.test"}
            ],"onAction":{"event":{"name":"pick"}}}
        ]}}
    ]}));
    let action = |source, name, context: Value| {
        json!({"version":"1.0","action":{
            "surfaceId":"choices","sourceComponentId":source,"name":name,
            "timestamp":"2026-12-07T00:00:00Z","context":context
        }})
    };
    for (source, name, context) in [
        ("implicit", "follow_up", json!({"message":"Show details"})),
        ("bound", "explain", json!({"message":"Explain","part":3})),
        ("card", "pick", json!({"label":"Pick"})),
    ] {
        assert_eq!(
            thread
                .a2ui_action("choices", &action(source, name, context))
                .unwrap(),
            Vec::<Value>::new()
        );
    }
    for (source, name, context) in [
        ("implicit", "follow_up", json!({"message":"Details"})),
        ("bound", "explain", json!({"message":"Explain","part":4})),
        ("card", "pick", json!({"label":"Read docs"})),
        ("card", "pick", json!({"label":"Pick","draft":"private"})),
    ] {
        assert!(
            thread
                .a2ui_action("choices", &action(source, name, context))
                .is_err()
        );
    }
}

fn surface(frame: &Value) -> &Value {
    frame["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["kind"] == "a2ui")
        .expect("inline widget row")
}
