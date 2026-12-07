use super::*;

fn components(entries: Value) -> Result<Vec<Value>, String> {
    let mut operations = expand(vec![json!({
        "version": "1.0",
        "updateComponents": {"surfaceId": "report", "components": entries}
    })])?;
    Ok(operations[0]["updateComponents"]["components"]
        .as_array_mut()
        .map(std::mem::take)
        .unwrap_or_default())
}

#[test]
fn flight_selection_keeps_the_parent_reference_and_action() {
    let action = json!({"event":{"name":"select-flight","context":{"flight":"TP 218"}}});
    let nodes = components(json!([
        {"id":"root","component":"Column","children":["flight"]},
        {"id":"flight","component":"FlightCard","airline":"TAP","flightNumber":"TP 218",
         "from":"BOS","to":"LIS","depart":"22:40","arrive":"09:55","stops":0,"onAction":action}
    ]))
    .unwrap();
    assert_eq!(nodes[0]["children"], json!(["flight"]));
    assert_eq!(nodes[1]["id"], "flight");
    assert_eq!(nodes[1]["component"], "Card");
    assert!(nodes.iter().any(|n| n["label"] == "Nonstop"));
    assert!(nodes.iter().any(|n| n["onClick"] == action));
}

#[test]
fn product_keeps_bound_values_and_uses_catalog_components() {
    let nodes = components(json!([
        {"id":"root","component":"ProductCard","name":{"@path":"name"},"price":"$99",
         "rating":4.8,"reviews":1200,"specs":["USB-C","2-year warranty"]}
    ]))
    .unwrap();
    assert!(nodes.iter().any(|n| n["text"] == json!({"@path":"name"})));
    assert!(nodes.iter().any(|n| n["text"] == "(1,200 reviews)"));
    assert!(
        nodes
            .iter()
            .any(|n| n["component"] == "List" && n["items"][0] == "USB-C")
    );
}

#[test]
fn weather_uses_the_provided_forecast_and_unit() {
    let nodes = components(json!([
        {"id":"root","component":"WeatherReport","location":"Lisbon","unit":"F","forecast":{
            "current":{"temp":20,"feels":19,"humidity":45,"wind":10,"condition":"Sunny","icon":"sun"},
            "hourly":[{"label":"12:00","temp":20}],
            "daily":[{"label":"Today","min":10,"max":20,"condition":"Sunny","icon":"sun"}]
        }}
    ]))
    .unwrap();
    assert!(nodes.iter().any(|n| n["text"] == "68°F"));
    assert!(
        nodes
            .iter()
            .any(|n| n["component"] == "Chart" && n["data"][0]["temp"] == 68.0)
    );
    assert!(
        components(json!([{"id":"root","component":"WeatherReport","location":"Lisbon"}])).is_err()
    );
}
