//! Windows and Linux: what their H.264 encoders share. An emulator's RGB888 frame as I420 (BT.709, studio range, what Chromium assumes of
//! a stream that doesn't say, as these encoders' don't) for their H.264 encoders, cropped to even sides as
//! 4:2:0 needs.

/// The frame's Y, U and V planes back to back, and its even width and height.
pub fn i420(rgb: &[u8], w: usize, h: usize) -> (Vec<u8>, usize, usize) {
    let (ew, eh) = (w & !1, h & !1);
    let mut out = vec![0u8; ew * eh * 3 / 2];
    let (y, uv) = out.split_at_mut(ew * eh);
    let (u, v) = uv.split_at_mut(ew * eh / 4);
    let px = |x: usize, r: usize| {
        let i = (r * w + x) * 3;
        [rgb[i] as i32, rgb[i + 1] as i32, rgb[i + 2] as i32]
    };
    for r in (0..eh).step_by(2) {
        for x in (0..ew).step_by(2) {
            let mut sum = [0; 3];
            for (dx, dr) in [(0, 0), (1, 0), (0, 1), (1, 1)] {
                let p = px(x + dx, r + dr);
                y[(r + dr) * ew + x + dx] =
                    (((47 * p[0] + 157 * p[1] + 16 * p[2] + 128) >> 8) + 16) as u8;
                (0..3).for_each(|c| sum[c] += p[c]);
            }
            let [rr, g, b] = sum.map(|s| s / 4);
            let at = r / 2 * ew / 2 + x / 2;
            u[at] = (((-26 * rr - 86 * g + 112 * b + 128) >> 8) + 128) as u8;
            v[at] = (((112 * rr - 102 * g - 10 * b + 128) >> 8) + 128) as u8;
        }
    }
    (out, ew, eh)
}

/// The Annex B stream's NAL unit types, in order.
pub fn nal_types(data: &[u8]) -> impl Iterator<Item = u8> + '_ {
    data.windows(4)
        .filter(|s| s[..3] == [0, 0, 1])
        .map(|s| s[3] & 0x1f)
}

#[cfg(windows)]
/// The same frame as NV12, U and V interleaved after Y, as graphics cards' encoders take it.
pub fn nv12(rgb: &[u8], w: usize, h: usize) -> (Vec<u8>, usize, usize) {
    let (mut out, ew, eh) = i420(rgb, w, h);
    let n = ew * eh;
    let (u, v) = out[n..].split_at(n / 4);
    let uv: Vec<u8> = u.iter().zip(v).flat_map(|(&a, &b)| [a, b]).collect();
    out[n..].copy_from_slice(&uv);
    (out, ew, eh)
}

/// A setting from the daemon's data folder (crates/cli/src/settings.rs), "" when unset or unreadable.
pub fn setting(key: &str) -> String {
    let data = std::env::var_os("BRIGADIER_SIM_DATA").unwrap_or_default();
    std::fs::read(std::path::Path::new(&data).join("settings.json"))
        .ok()
        .and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok())
        .and_then(|v| v[key].as_str().map(String::from))
        .unwrap_or_default()
}
