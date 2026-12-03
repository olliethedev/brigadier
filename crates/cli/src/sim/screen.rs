//! The screen as elements with refs, as the browser's snapshot: `e<n>` names one element for as
//! long as it stays where it was with the same role and name (or is the only one with them), across reads and actions; a ref whose
//! element left or moved is refused, never guessed at. An action settles, then says what changed.

use super::simctl::Device;
use super::{helper, layout, lock};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

#[derive(Clone, PartialEq)]
pub(super) struct El {
    pub role: String,
    pub label: String,
    pub value: String,
    pub id: String,
    pub alert: bool,
    /// x, y, width, height in points.
    pub frame: [f64; 4],
    pub state: Vec<&'static str>,
}

impl El {
    fn who(&self) -> (&str, &str, &str) {
        (&self.role, &self.label, &self.id)
    }

    fn same(&self, o: &El) -> bool {
        let near = (0..4).all(|i| (self.frame[i] - o.frame[i]).abs() <= 2.0);
        self.who() == o.who() && near
    }

    pub fn centre(&self) -> (f64, f64) {
        let [x, y, w, h] = self.frame;
        ((x + w / 2.0).round(), (y + h / 2.0).round())
    }

    /// Where a tap goes: the centre, but a switch row's knob end, as its label doesn't toggle it.
    pub fn aim(&self) -> (f64, f64) {
        let [x, _, w, h] = self.frame;
        match matches!(self.role.as_str(), "CheckBox" | "Switch") && w > 3.0 * h {
            true => ((x + w - 25.0).round(), self.centre().1),
            false => self.centre(),
        }
    }

    /// `Button "Wi-Fi" = "On" (selected) @201,406`.
    pub fn line(&self) -> String {
        let mut s = self.role.clone();
        if !self.label.is_empty() {
            s += &format!(" \"{}\"", clip(&self.label));
        }
        if !self.value.is_empty() {
            s += &format!(" = \"{}\"", clip(&self.value));
        }
        if !self.state.is_empty() {
            s += &format!(" ({})", self.state.join(", "));
        }
        let (x, y) = self.centre();
        s + &format!(" @{x},{y}")
    }

    /// Its words or value hold `text`.
    pub fn says(&self, text: &str) -> bool {
        let t = text.to_lowercase();
        self.label.to_lowercase().contains(&t) || self.value.to_lowercase().contains(&t)
    }
}

fn clip(s: &str) -> String {
    let s: String = s.chars().filter(|c| !c.is_control()).collect();
    match s.chars().count() > 120 {
        true => s.chars().take(117).collect::<String>() + "…",
        false => s,
    }
}

pub(super) struct Screen {
    pub app: String,
    pub size: (f64, f64),
    /// In reading order, each with its ref.
    pub items: Vec<(u32, El)>,
    pub keyboard: bool,
    pub cut: bool,
    pub settled: bool,
    pub offscreen: usize,
    pub scrollable: bool,
}

impl Screen {
    pub fn get(&self, r: u32) -> Option<&El> {
        self.items.iter().find(|(n, _)| *n == r).map(|(_, e)| e)
    }

    /// What `me` was last shown of it, for a diff.
    fn key(&self) -> Vec<String> {
        self.items.iter().map(|(_, e)| e.line()).collect()
    }
}

#[derive(Default)]
struct Refs {
    next: u32,
    app: String,
    live: Vec<(u32, El)>,
}

/// By session and device, the elements its refs name now.
static REFS: Mutex<Option<HashMap<(String, String), Refs>>> = Mutex::new(None);

/// `me`'s refs on `udid` go: the device was shut down or the session left it.
pub(super) fn forget(me: &str, udid: Option<&str>) {
    if let Some(r) = lock(&REFS).as_mut() {
        r.retain(|(s, d), _| s != me || udid.is_some_and(|u| u != d));
    }
}

/// Roles that do something when tapped, kept even with no words.
const ACTS: [&str; 10] = [
    "Button",
    "TextField",
    "SecureTextField",
    "TextArea",
    "Switch",
    "CheckBox",
    "Slider",
    "Link",
    "Cell",
    "Tab",
];

/// The front app's screen, read just now, with `me`'s refs carried over to what stayed.
pub(super) fn read(
    data: &Path,
    here: &dyn Fn() -> bool,
    me: &str,
    d: &Device,
) -> Result<Screen, String> {
    let udid = d.udid.as_str();
    let r = match &d.serial {
        Some(s) if d.android() => layout::read(data, s)?,
        _ => helper::call(
            data,
            here,
            json!({"op": "elements", "udid": udid}),
            Duration::from_secs(30),
        )?,
    };
    let size = (
        r["screen"][0].as_f64().unwrap_or(0.0),
        r["screen"][1].as_f64().unwrap_or(0.0),
    );
    let text = |e: &Value, k: &str| e[k].as_str().unwrap_or("").to_string();
    let all = r["elements"].as_array().cloned().unwrap_or_default();
    let app = all.first().map(|e| text(e, "label")).unwrap_or_default();
    let mut offscreen = 0;
    let mut els: Vec<El> = all
        .iter()
        .skip(1)
        .filter_map(|e| {
            let f = e["frame"].as_array()?;
            let frame = [0, 1, 2, 3].map(|i| f.get(i).and_then(Value::as_f64).unwrap_or(0.0));
            let mut state = vec![];
            for (k, word) in [("focused", "focused"), ("selected", "selected")] {
                if e[k] == true {
                    state.push(word);
                }
            }
            if e["enabled"] == false {
                state.push("disabled");
            }
            let el = El {
                role: text(e, "role"),
                label: text(e, "label"),
                value: text(e, "value"),
                id: text(e, "id"),
                alert: e["alert"] == true,
                frame,
                state,
            };
            // Off the screen, of no size, or a bare container: not the agent's.
            let [x, y, w, h] = frame;
            let seen =
                w >= 1.0 && h >= 1.0 && x < size.0 && y < size.1 && x + w > 0.0 && y + h > 0.0;
            let worded =
                !el.label.is_empty() || !el.value.is_empty() || ACTS.contains(&el.role.as_str());
            if !seen && w >= 1.0 && h >= 1.0 && worded {
                offscreen += 1;
            }
            (seen && worded).then_some(el)
        })
        .collect();
    // The software keyboard's keys are one line: `type` types.
    let keys = |e: &El| e.role == "Button" && e.label.chars().count() == 1;
    let keys_up = els.iter().any(|e| e.role == "Button" && e.label == "shift")
        && els
            .iter()
            .any(|e| e.role == "Button" && e.label == "delete");
    // Android's keyboard is its own window, not in the app's elements.
    let keyboard = r["keyboard"] == true || keys_up;
    if keys_up
        && let Some(top) = els
            .iter()
            .filter(|e| keys(e))
            .map(|e| e.frame[1])
            .reduce(f64::min)
    {
        els.retain(|e| e.frame[1] < top - 1.0);
    }
    let mut refs = lock(&REFS);
    let refs = refs
        .get_or_insert_default()
        .entry((me.into(), udid.into()))
        .or_default();
    // Another app in front: none of the last one's refs name anything in it.
    if refs.app != app {
        refs.live.clear();
        refs.app = app.clone();
    }
    let mut items: Vec<(u32, El)> = vec![];
    for el in &els {
        let taken = |n: &u32| items.iter().any(|(m, _)| m == n);
        let one =
            |e: &El| e.who() == el.who() && (2..4).all(|i| (e.frame[i] - el.frame[i]).abs() <= 2.0);
        // A layout shift (the keyboard coming up) moves everything: an element alone with its
        // role, name and size in both reads is still the same one.
        let alone = els.iter().filter(|e| one(e)).count() == 1
            && refs.live.iter().filter(|(_, e)| one(e)).count() == 1;
        let r = match refs
            .live
            .iter()
            .find(|(n, old)| (old.same(el) || alone && one(old)) && !taken(n))
        {
            Some((n, _)) => *n,
            None => {
                refs.next += 1;
                refs.next
            }
        };
        items.push((r, el.clone()));
    }
    refs.live = items.clone();
    Ok(Screen {
        app,
        size,
        items,
        keyboard,
        cut: r["cut"] == true,
        settled: false,
        offscreen,
        scrollable: r["scrollable"] == true,
    })
}

/// The whole screen as the agent reads it.
pub(super) fn shown(device: &str, s: &Screen) -> String {
    let mut out = format!(
        "{device} · {}\n",
        if s.app.is_empty() {
            "no app in front"
        } else {
            &s.app
        }
    );
    for (r, e) in &s.items {
        out += &format!("e{r} {}\n", e.line());
    }
    if s.items.is_empty() {
        out += "(no elements: the app may still be starting; snapshot again)\n";
    }
    if s.keyboard {
        out +=
            "(the keyboard is up: `brigadier sim type \"<text>\"` types into the focused field)\n";
    }
    if s.cut {
        out += "(cut at 600 elements)\n";
    }
    out.trim_end().into()
}

/// Opt-in projection only: every read still refreshes the full ref registry.
pub(super) fn snapshot(
    device: &str,
    s: &Screen,
    interactive: bool,
    query: Option<&str>,
) -> Result<String, String> {
    if !interactive && query.is_none() {
        return Ok(shown(device, s));
    }
    let area = query
        .map(|q| {
            if let Some(n) = q.strip_prefix('e').and_then(|n| n.parse::<u32>().ok()) {
                return s
                    .get(n)
                    .map(|e| e.frame)
                    .ok_or(format!("No ref {q} on the screen: snapshot again."));
            }
            let coords: Result<Vec<f64>, _> = q.split(',').map(str::parse).collect();
            match coords.as_deref() {
                Ok([x, y, w, h])
                    if [x, y, w, h].iter().all(|n| n.is_finite()) && *w > 0.0 && *h > 0.0 =>
                {
                    Ok([*x, *y, *w, *h])
                }
                _ => Err(
                    "--query takes a ref (e5) or an area x,y,width,height with positive size."
                        .into(),
                ),
            }
        })
        .transpose()?;
    let items = s
        .items
        .iter()
        .filter(|(_, e)| {
            let (x, y) = e.centre();
            (!interactive
                || (ACTS.contains(&e.role.as_str()) || e.role == "RadioButton")
                    && !e.state.contains(&"disabled"))
                && area.is_none_or(|[left, top, w, h]| {
                    x >= left && y >= top && x < left + w && y < top + h
                })
        })
        .cloned()
        .collect();
    let filtered = Screen {
        app: s.app.clone(),
        items,
        size: s.size,
        keyboard: s.keyboard,
        cut: s.cut,
        settled: s.settled,
        offscreen: s.offscreen,
        scrollable: s.scrollable,
    };
    let mut out = shown(device, &filtered);
    if filtered.items.is_empty() {
        out = out.replace(
            "(no elements: the app may still be starting; snapshot again)",
            "(no elements match this snapshot filter)",
        );
    }
    if s.offscreen > 0 {
        out += &format!(
            "\n(off-screen: {} elements; scroll to reveal them)",
            s.offscreen
        );
    } else if s.scrollable {
        out +=
            "\n(off-screen: scrollable content may continue beyond this read; scroll to reveal it)";
    }
    Ok(out)
}

/// Reads until the screen has held its quiet window and the requested effect, within `most`.
#[allow(clippy::too_many_arguments)]
pub(super) fn settled(
    data: &Path,
    here: &dyn Fn() -> bool,
    me: &str,
    d: &Device,
    most: Duration,
    before: Option<&Screen>,
    want: Option<&dyn Fn(&Screen) -> bool>,
) -> Result<Screen, String> {
    let until = Instant::now() + most;
    thread::sleep(Duration::from_millis(250).min(most));
    let mut last = read(data, here, me, d)?;
    let mut quiet_since = Instant::now();
    let mut broad = before.is_some_and(|b| replaced(b, &last));
    loop {
        if !here() || Instant::now() >= until {
            return Ok(last);
        }
        thread::sleep(
            Duration::from_millis(250).min(until.saturating_duration_since(Instant::now())),
        );
        if !here() || Instant::now() >= until {
            return Ok(last);
        }
        let mut now = read(data, here, me, d)?;
        broad |= replaced(&last, &now);
        if now.app != last.app || now.keyboard != last.keyboard || now.key() != last.key() {
            quiet_since = Instant::now();
        }
        now.settled = quiet_enough(&now, quiet_since.elapsed(), broad)
            && want.is_none_or(|w| w(&now))
            && Instant::now() <= until;
        last = now;
        if last.settled {
            return Ok(last);
        }
    }
}

fn quiet_enough(s: &Screen, quiet: Duration, broad: bool) -> bool {
    s.items.len() >= 5 && quiet >= Duration::from_millis(if broad { 1500 } else { 500 })
}

/// Most semantic identities were replaced; movement alone isn't a new screen.
fn replaced(a: &Screen, b: &Screen) -> bool {
    if a.app != b.app {
        return true;
    }
    let mut remaining: Vec<_> = a.items.iter().map(|(_, e)| e.who()).collect();
    let mut shared = 0;
    for (_, e) in &b.items {
        if let Some(i) = remaining.iter().position(|who| *who == e.who()) {
            remaining.swap_remove(i);
            shared += 1;
        }
    }
    shared * 2 < a.items.len().max(b.items.len())
}

/// What changed from `a` to `b`, a line each, at most 40.
pub(super) fn diff(a: &Screen, b: &Screen) -> String {
    let mut lines = vec![];
    if a.app != b.app {
        lines.push(format!(
            "now in {}",
            if b.app.is_empty() { "no app" } else { &b.app }
        ));
    }
    for (r, e) in &b.items {
        match a.get(*r) {
            None => lines.push(format!("+ e{r} {}", e.line())),
            Some(was) if was != e => {
                lines.push(format!("~ e{r} {} (was {})", e.line(), was.line()))
            }
            _ => {}
        }
    }
    for (r, e) in &a.items {
        if b.get(*r).is_none() {
            lines.push(format!("- e{r} {}", e.line()));
        }
    }
    if a.keyboard != b.keyboard {
        lines.push(format!(
            "the keyboard is {}",
            if b.keyboard { "up" } else { "down" }
        ));
    }
    if lines.is_empty() {
        return "Nothing on the screen changed.".into();
    }
    let more = lines.len().saturating_sub(40);
    lines.truncate(40);
    if more > 0 {
        lines.push(format!("… {more} more: snapshot for the whole screen"));
    }
    format!("Changed:\n{}", lines.join("\n"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn screen(labels: &[&str]) -> Screen {
        Screen {
            app: "app".into(),
            size: (100.0, 100.0),
            keyboard: false,
            cut: false,
            settled: false,
            offscreen: 0,
            scrollable: false,
            items: labels
                .iter()
                .enumerate()
                .map(|(i, label)| {
                    (
                        i as u32,
                        El {
                            role: "Button".into(),
                            label: (*label).into(),
                            value: String::new(),
                            id: String::new(),
                            alert: false,
                            frame: [0.0, 0.0, 10.0, 10.0],
                            state: vec![],
                        },
                    )
                })
                .collect(),
        }
    }

    #[test]
    fn snapshots_filter_without_renumbering_and_summarize() {
        let mut s = screen(&["a", "b", "c", "d", "e"]);
        s.items[0].1.role = "StaticText".into();
        s.items[4].1.role = "RadioButton".into();
        s.items[1].1.state.push("disabled");
        s.items[2].1.frame = [50.0, 50.0, 10.0, 10.0];
        s.offscreen = 9;
        s.keyboard = true;
        let full = snapshot("device", &s, false, None).unwrap();
        assert_eq!(full, shown("device", &s));
        let short = snapshot("device", &s, true, Some("40,40,30,30")).unwrap();
        assert!(short.contains("e2 Button"));
        assert!(!short.contains("e0 "));
        assert!(!short.contains("e1 "));
        assert!(
            snapshot("device", &s, true, None)
                .unwrap()
                .contains("e4 RadioButton")
        );
        assert!(short.contains("off-screen: 9"));
        assert!(short.contains("the keyboard is up"));
        assert_eq!(snapshot("device", &s, true, Some("e2")).unwrap(), short);
        s.offscreen = 0;
        s.scrollable = true;
        assert!(
            snapshot("device", &s, true, None)
                .unwrap()
                .contains("scrollable content")
        );
        for q in ["e999", "NaN,0,1,1", "0,0,-1,1", "0,0,1", "0,0,inf,1"] {
            assert!(snapshot("device", &s, true, Some(q)).is_err(), "{q}");
        }
        assert!(
            snapshot("device", &s, false, Some("80,80,10,10"))
                .unwrap()
                .contains("no elements match")
        );
    }

    #[test]
    fn quiet_windows_and_splash_screens() {
        let full = screen(&["a", "b", "c", "d", "e"]);
        assert!(!quiet_enough(&full, Duration::from_millis(499), false));
        assert!(quiet_enough(&full, Duration::from_millis(500), false));
        assert!(!quiet_enough(&full, Duration::from_millis(1499), true));
        assert!(quiet_enough(&full, Duration::from_millis(1500), true));
        assert!(!quiet_enough(
            &screen(&["splash"]),
            Duration::from_secs(3),
            false
        ));
    }

    #[test]
    fn broad_replacement_counts_duplicates_and_ignores_movement() {
        let a = screen(&["a", "b", "c", "d", "e"]);
        let mut moved = screen(&["a", "b", "c", "d", "e"]);
        moved.items[0].1.frame[0] = 50.0;
        assert!(!replaced(&a, &moved));
        assert!(!replaced(&a, &screen(&["a", "b", "c", "x", "y"])));
        assert!(replaced(&a, &screen(&["a", "b", "x", "y", "z"])));
        assert!(replaced(&a, &screen(&["a", "a", "a", "a", "a"])));
    }
}
