//! Playground macros (MIT, see THIRD_PARTY_NOTICES.md). Expand before checking the wire catalog.
use std::collections::HashMap;

use serde::Deserialize;
use serde_json::{Value, json};

pub(super) fn expand(mut operations: Vec<Value>) -> Result<Vec<Value>, String> {
    for operation in &mut operations {
        let Some(components) = operation
            .pointer_mut("/updateComponents/components")
            .and_then(Value::as_array_mut)
        else {
            continue;
        };
        let mut expanded = Vec::new();
        for entry in std::mem::take(components) {
            let tree = match entry["component"].as_str() {
                Some("FlightCard") => flight(&entry)?,
                Some("ProductCard") => product(&entry)?,
                Some("WeatherReport") => weather(&entry)?,
                _ => {
                    expanded.push(entry);
                    continue;
                }
            };
            let id = entry["id"]
                .as_str()
                .filter(|id| !id.is_empty())
                .ok_or("A2UI macro must have a component id")?;
            tree.flatten(id, id, &mut HashMap::new(), &mut expanded);
        }
        *components = expanded;
    }
    Ok(operations)
}

struct Node {
    kind: &'static str,
    props: Value,
    children: Vec<Node>,
}

impl Node {
    fn flatten(
        self,
        id: &str,
        root: &str,
        counts: &mut HashMap<&'static str, usize>,
        out: &mut Vec<Value>,
    ) {
        let mut props = self.props;
        props["id"] = json!(id);
        props["component"] = json!(self.kind);
        let named = self
            .children
            .into_iter()
            .map(|child| {
                let count = counts.entry(child.kind).or_default();
                *count += 1;
                (
                    format!("{root}__{}_{count}", child.kind.to_ascii_lowercase()),
                    child,
                )
            })
            .collect::<Vec<_>>();
        if !named.is_empty() {
            props["children"] = json!(named.iter().map(|(id, _)| id).collect::<Vec<_>>());
        }
        out.push(props);
        for (id, node) in named {
            node.flatten(&id, root, counts, out);
        }
    }
}

fn branch(kind: &'static str, props: Value, children: Vec<Node>) -> Node {
    Node {
        kind,
        props,
        children,
    }
}

fn leaf(kind: &'static str, props: Value) -> Node {
    branch(kind, props, Vec::new())
}

fn title(text: &Value, size: &str) -> Node {
    leaf("Title", json!({"text":text,"size":size}))
}

fn caption(text: &Value) -> Node {
    leaf("Caption", json!({"text":text}))
}

fn present(value: &Value) -> bool {
    !value.is_null() && value.as_str() != Some("") && !value.as_array().is_some_and(Vec::is_empty)
}

fn dynamic(value: &Value) -> bool {
    value.get("@path").is_some() || value.get("@call").is_some()
}

fn required_text<'a>(props: &'a Value, name: &str) -> Result<&'a Value, String> {
    let value = &props[name];
    (value.is_string() || dynamic(value))
        .then_some(value)
        .ok_or_else(|| format!("A2UI macro requires {name}"))
}

fn derive(value: &Value, expression: &str, literal: impl FnOnce(&Value) -> Value) -> Value {
    if dynamic(value) {
        json!({"@call":"calc","args":{"expression":expression,"v":value}})
    } else {
        literal(value)
    }
}

fn join(parts: [&Value; 2]) -> Value {
    let mut present = parts.into_iter().filter(|value| self::present(value));
    let Some(first) = present.next() else {
        return Value::Null;
    };
    let Some(second) = present.next() else {
        return first.clone();
    };
    if let (Some(a), Some(b)) = (first.as_str(), second.as_str()) {
        return json!(format!("{a}  ·  {b}"));
    }
    let as_template = |value: &Value| {
        if let Some(path) = value["@path"].as_str() {
            Some(format!("${{{path}}}"))
        } else {
            value.as_str().map(|text| text.replace("${", "\\${"))
        }
    };
    match (as_template(first), as_template(second)) {
        (Some(a), Some(b)) => {
            json!({"@call":"formatString","args":{"value":format!("{a}  ·  {b}")}})
        }
        _ => first.clone(),
    }
}

fn flight(props: &Value) -> Result<Node, String> {
    let airline = required_text(props, "airline")?;
    let endpoint = |code: &str, time: &str, city: &str, align: &str| -> Result<Node, String> {
        let mut children = vec![
            title(required_text(props, code)?, "xl"),
            leaf(
                "Text",
                json!({"text":required_text(props,time)?,"fontWeight":"semibold","tabularNums":true}),
            ),
        ];
        if present(&props[city]) {
            children.push(caption(&props[city]));
        }
        Ok(branch("Column", json!({"gap":0.5,"align":align}), children))
    };
    let meta = join([&props["flightNumber"], &props["cabin"]]);
    let mut brand = vec![title(airline, "sm")];
    if present(&meta) {
        brand.push(caption(&meta));
    }
    let mut header = vec![branch(
        "Row",
        json!({"align":"center","gap":2.5}),
        vec![
            leaf(
                "Icon",
                json!({"name":"plane","size":"lg","color":"primary"}),
            ),
            branch("Column", json!({"gap":0}), brand),
        ],
    )];
    if present(&props["badge"]) {
        header.push(leaf(
            "Badge",
            json!({"label":props["badge"],"color":"success","variant":"soft"}),
        ));
    }
    let mut middle = Vec::new();
    if present(&props["duration"]) {
        middle.push(caption(&props["duration"]));
    }
    middle.push(leaf(
        "Icon",
        json!({"name":"arrow-right","color":"secondary"}),
    ));
    if present(&props["stops"]) {
        let stops = &props["stops"];
        let label = derive(
            stops,
            "v == 0 ? 'Nonstop' : v == 1 ? '1 stop' : v + ' stops'",
            |v| match v.as_u64() {
                Some(0) => json!("Nonstop"),
                Some(1) => json!("1 stop"),
                _ => json!(format!("{v} stops")),
            },
        );
        let color = derive(stops, "v == 0 ? 'success' : 'warning'", |v| {
            if v.as_u64() == Some(0) {
                json!("success")
            } else {
                json!("warning")
            }
        });
        middle.push(leaf(
            "Badge",
            json!({"label":label,"color":color,"variant":"soft","size":"sm"}),
        ));
    }
    let mut fare = Vec::new();
    if present(&props["date"]) {
        fare.push(caption(&props["date"]));
    }
    if present(&props["price"]) {
        fare.push(title(&props["price"], "lg"));
    }
    let mut footer = vec![branch("Column", json!({"gap":0}), fare)];
    if present(&props["onAction"]) {
        footer.push(button(props, "Select flight", None));
    }
    let across = json!({"justify":"spaceBetween","align":"center","gap":3});
    Ok(branch(
        "Card",
        json!({"gap":3}),
        vec![
            branch("Row", across.clone(), header),
            branch(
                "Row",
                across.clone(),
                vec![
                    endpoint("from", "depart", "fromCity", "start")?,
                    branch("Column", json!({"gap":1,"align":"center"}), middle),
                    endpoint("to", "arrive", "toCity", "end")?,
                ],
            ),
            leaf("Divider", json!({})),
            branch("Row", across, footer),
        ],
    ))
}

fn button(props: &Value, default: &str, icon: Option<&str>) -> Node {
    let label = &props["actionLabel"];
    let mut button = json!({
        "label": if present(label) { label.clone() } else { json!(default) },
        "variant":"primary","size":"sm","onClick":props["onAction"]
    });
    if let Some(icon) = icon {
        button["icon"] = json!(icon);
    }
    leaf("Button", button)
}

fn product(props: &Value) -> Result<Node, String> {
    let name = required_text(props, "name")?;
    let price = required_text(props, "price")?;
    let mut children = Vec::new();
    if present(&props["image"]) {
        children.push(leaf("Image", json!({"url":props["image"],"description":name,"aspectRatio":"4/3","fit":"cover","radius":"lg"})));
    }
    let mut heading = vec![title(name, "md")];
    if present(&props["badge"]) {
        heading.push(leaf(
            "Badge",
            json!({"label":props["badge"],"color":"discovery","variant":"soft"}),
        ));
    }
    children.push(branch(
        "Row",
        json!({"justify":"spaceBetween","align":"start","gap":2}),
        heading,
    ));
    if present(&props["rating"]) {
        let rating = derive(&props["rating"], "round(v * 10) / 10", |value| {
            json!(format!("{:.1}", value.as_f64().unwrap_or_default()))
        });
        let mut ranked = vec![
            leaf("Icon", json!({"name":"star","size":"sm","color":"warning"})),
            leaf(
                "Text",
                json!({"text":rating,"size":"sm","fontWeight":"medium"}),
            ),
        ];
        if present(&props["reviews"]) {
            let reviews = derive(&props["reviews"], "'(' + v + ' reviews)'", |value| {
                let digits = value.to_string();
                let mut grouped = String::new();
                for (offset, digit) in digits.chars().enumerate() {
                    if offset > 0 && (digits.len() - offset).is_multiple_of(3) {
                        grouped.push(',');
                    }
                    grouped.push(digit);
                }
                json!(format!("({grouped} reviews)"))
            });
            ranked.push(caption(&reviews));
        }
        children.push(branch("Row", json!({"align":"center","gap":1}), ranked));
    }
    if present(&props["specs"]) {
        children.push(leaf(
            "List",
            json!({"items":props["specs"],"marker":"bullet"}),
        ));
    }
    let mut prices = vec![title(price, "lg")];
    if present(&props["compareAt"]) {
        prices.push(leaf(
            "Text",
            json!({"text":props["compareAt"],"lineThrough":true,"color":"secondary","size":"sm"}),
        ));
    }
    let mut footer = vec![branch("Row", json!({"align":"baseline","gap":2}), prices)];
    if present(&props["onAction"]) {
        footer.push(button(props, "Add to cart", Some("shopping-bag")));
    }
    children.push(branch(
        "Row",
        json!({"justify":"spaceBetween","align":"center","gap":3,"wrap":"wrap"}),
        footer,
    ));
    Ok(branch("Card", json!({"gap":3}), children))
}

#[derive(Deserialize)]
struct Forecast {
    current: Conditions,
    hourly: Vec<Hour>,
    daily: Vec<Day>,
    source: Option<String>,
}

#[derive(Deserialize)]
struct Conditions {
    temp: f64,
    feels: f64,
    humidity: f64,
    wind: f64,
    condition: String,
    icon: String,
}

#[derive(Deserialize)]
struct Hour {
    label: String,
    temp: f64,
}

#[derive(Deserialize)]
struct Day {
    label: String,
    min: f64,
    max: f64,
    condition: String,
    icon: String,
    precip: Option<f64>,
}

fn weather_icon(icon: &str) -> &str {
    match icon {
        "sun" | "cloud-sun" | "cloud" | "cloud-fog" | "cloud-drizzle" | "cloud-rain"
        | "cloud-snow" | "cloud-lightning" => icon,
        "fog" => "cloud-fog",
        "drizzle" => "cloud-drizzle",
        "rain" => "cloud-rain",
        "snow" => "cloud-snow",
        "storm" => "cloud-lightning",
        _ => "cloud",
    }
}

fn weather(props: &Value) -> Result<Node, String> {
    let location = required_text(props, "location")?;
    let forecast: Forecast = serde_json::from_value(props["forecast"].clone())
        .map_err(|_| "WeatherReport requires a forecast from the agent's data source")?;
    let unit = match props["unit"].as_str() {
        Some("F") => "F",
        None | Some("C") => "C",
        Some(_) => return Err("WeatherReport unit must be C or F".into()),
    };
    let temp = |c: f64| {
        if unit == "F" {
            (c * 1.8 + 32.0).round()
        } else {
            c.round()
        }
    };
    let current = &forecast.current;
    let mut conditions = vec![
        branch(
            "Row",
            json!({"align":"center","gap":1}),
            vec![
                leaf(
                    "Icon",
                    json!({"name":"map-pin","size":"sm","color":"secondary"}),
                ),
                caption(location),
            ],
        ),
        title(&json!(format!("{}°{unit}", temp(current.temp))), "4xl"),
        leaf(
            "Text",
            json!({"text":current.condition,"fontWeight":"medium"}),
        ),
    ];
    if let Some(today) = forecast.daily.first() {
        conditions.push(caption(&json!(format!(
            "H {}°  ·  L {}°",
            temp(today.max),
            temp(today.min)
        ))));
    }
    let fact = |label: &str, value: String| {
        branch(
            "Column",
            json!({"gap":0}),
            vec![
                caption(&json!(label)),
                leaf(
                    "Text",
                    json!({"text":value,"fontWeight":"semibold","tabularNums":true}),
                ),
            ],
        )
    };
    let mut children = vec![
        branch(
            "Row",
            json!({"justify":"spaceBetween","align":"start","gap":3}),
            vec![
                branch("Column", json!({"gap":1}), conditions),
                leaf(
                    "Icon",
                    json!({"name":weather_icon(&current.icon),"size":"xl","color":"warning"}),
                ),
            ],
        ),
        branch(
            "Row",
            json!({"justify":"spaceBetween","gap":3}),
            vec![
                fact("Feels like", format!("{}°", temp(current.feels))),
                fact("Humidity", format!("{}%", current.humidity)),
                fact("Wind", format!("{} km/h", current.wind)),
            ],
        ),
    ];
    if !forecast.hourly.is_empty() {
        let data: Vec<_> = forecast
            .hourly
            .iter()
            .take(12)
            .map(|hour| json!({"time":hour.label,"temp":temp(hour.temp)}))
            .collect();
        children.push(leaf("Chart", json!({
            "chartType":"area","title":"Next 12 hours","data":data,"xKey":"time",
            "series":[{"key":"temp","label":format!("Temperature (°{unit})")}],"height":150,"showLegend":false
        })));
    }
    if !forecast.daily.is_empty() {
        let items: Vec<_> = forecast
            .daily
            .iter()
            .take(7)
            .map(|day| {
                let description = day.precip.filter(|p| *p > 0.0).map_or_else(
                    || day.condition.clone(),
                    |p| format!("{}, {p}% rain", day.condition),
                );
                json!({"label":day.label,"value":format!("{}° / {}°",temp(day.min),temp(day.max)),
                "description":description,"icon":weather_icon(&day.icon)})
            })
            .collect();
        children.push(leaf("List", json!({"marker":"none","items":items})));
    }
    if let Some(source) = forecast.source {
        children.push(caption(&json!(source)));
    }
    Ok(branch("Card", json!({"gap":4}), children))
}

#[cfg(test)]
mod tests;
