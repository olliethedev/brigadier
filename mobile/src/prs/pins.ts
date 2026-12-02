// Pins belong to this phone and computer, just as the desktop keeps its own PR pins.
import { File, Paths } from "expo-file-system";
import type { PrRow } from "../../../app/shared/pull-requests";
import { store } from "../../../app/shared/store";
import { macNow } from "../link";

const file = new File(Paths.document, "pr-pins.json");
function read(): Record<string, PrRow[]> {
  try {
    const value = file.exists ? JSON.parse(file.textSync()) : {};
    if (!value || Array.isArray(value) || typeof value !== "object") return {};
    const valid = Object.values(value).every((rows) => Array.isArray(rows) && rows.every((row) => row && typeof row.ref === "string" && typeof row.title === "string" && typeof row.url === "string" && typeof row.number === "number" && ["open", "closed", "merged"].includes(row.state)));
    return valid ? value : {};
  } catch { return {}; }
}
export const pins = store<Record<string, PrRow[]>>(read());
export function togglePin(row: PrRow) {
  const key = macNow();
  const old = pins.get();
  const rows = old[key] ?? [];
  const next = { ...old, [key]: rows.some((each) => each.ref === row.ref) ? rows.filter((each) => each.ref !== row.ref) : [...rows, row] };
  file.write(JSON.stringify(next));
  pins.set(next);
}

/** A fresh host read updates an existing pin's title and state without moving it. */
export function refreshPin(row: PrRow) {
  const key = macNow(), old = pins.get(), rows = old[key] ?? [];
  const found = rows.find((each) => each.ref === row.ref);
  if (!found) return;
  const nextRow = { ...found, ...row };
  if (JSON.stringify(found) === JSON.stringify(nextRow)) return;
  const next = { ...old, [key]: rows.map((each) => each.ref === row.ref ? nextRow : each) };
  file.write(JSON.stringify(next));
  pins.set(next);
}
