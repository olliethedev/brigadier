// What the phone keeps of each computer on the device, so screens paint at once and the live reply then replaces
// it whole [D98, D108]: one file per computer and kind under Paths.cache (iOS may purge it; the computer holds the
// truth), under the shared PROTO, so a build that changed the shape starts clean. In memory after the first read.
import { AppState } from "react-native";
import { Directory, File, Paths } from "expo-file-system";
import { PROTO } from "../../app/shared/proto";
import { macNow } from "./link";

const top = new Directory(Paths.cache, "brigadier");
const root = new Directory(top, String(PROTO));
const dirOf = (pk: string) => new Directory(root, encodeURIComponent(pk));
const fileOf = (pk: string, key: string) => new File(dirOf(pk), `${encodeURIComponent(key)}.json`);
const idOf = (pk: string, key: string) => `${pk}\n${key}`;

const memory = new Map<string, unknown>();
const dirty = new Map<string, [pk: string, key: string]>();
let timer: ReturnType<typeof setTimeout> | undefined;

/** Computer `pk`'s last kept `key`, or null: a sync read, from memory after the first. */
export function cached<T>(pk: string, key: string): T | null {
  const id = idOf(pk, key);
  if (!memory.has(id)) {
    let value: unknown = null;
    try {
      const file = fileOf(pk, key);
      if (file.exists) value = JSON.parse(file.textSync());
    } catch (e) {
      console.warn("cache read:", e);
    }
    memory.set(id, value);
  }
  return memory.get(id) as T | null;
}

/** Keeps `value` as computer `pk`'s `key`: in memory at once, on file 500 ms after the last change or when the app leaves. */
export function keep(pk: string, key: string, value: unknown) {
  if (!pk) return;
  const id = idOf(pk, key);
  memory.set(id, value);
  dirty.set(id, [pk, key]);
  if (key.startsWith(THREAD)) opened(pk, key);
  clearTimeout(timer);
  timer = setTimeout(flush, 500);
}

/** Computer `pk` forgotten or refusing this phone: nothing of it stays on the device. */
export function forgetCache(pk: string) {
  for (const id of [...memory.keys()]) if (id.startsWith(idOf(pk, ""))) (memory.delete(id), dirty.delete(id));
  try {
    if (dirOf(pk).exists) dirOf(pk).delete();
  } catch (e) {
    console.warn("cache forget:", e);
  }
}

let cleaned = false;
function flush() {
  clearTimeout(timer);
  const now = [...dirty.values()];
  dirty.clear();
  for (const [pk, key] of now) {
    try {
      // Once a run, a cache of another PROTO goes: its shape may not be this build's.
      if (!cleaned && top.exists) for (const each of top.list()) each.name !== String(PROTO) && each.delete();
      cleaned = true;
      if (!dirOf(pk).exists) dirOf(pk).create({ intermediates: true });
      const text = JSON.stringify(memory.get(idOf(pk, key)) ?? null);
      fileOf(pk, key).writeSync(text); // sync: a flush as the app leaves must be on disk before iOS suspends it
      if (key.startsWith(THREAD)) sized(pk, key, text.length);
    } catch (e) {
      console.warn("cache write:", e);
    }
  }
}
AppState.addEventListener("change", (state) => state !== "active" && flush());

// Threads, the newest 10 per computer and 20 MB at most, the least recently kept going first; their index, threads.json.
const THREAD = "thread:";
const MAX_THREADS = 10;
const MAX_BYTES = 20 * 1024 * 1024;
type Index = { key: string; bytes: number }[];
const indexOf = (pk: string) => cached<Index>(pk, "threads") ?? [];
function opened(pk: string, key: string) {
  const was = indexOf(pk);
  trim(pk, [was.find((each) => each.key === key) ?? { key, bytes: 0 }, ...was.filter((each) => each.key !== key)]);
}
function sized(pk: string, key: string, bytes: number) {
  trim(pk, indexOf(pk).map((each) => (each.key === key ? { key, bytes } : each)));
}
function trim(pk: string, index: Index) {
  let total = 0;
  const left = index.filter((each, i) => ((total += each.bytes) <= MAX_BYTES && i < MAX_THREADS) || i === 0);
  for (const gone of index.filter((each) => !left.includes(each))) {
    memory.delete(idOf(pk, gone.key));
    dirty.delete(idOf(pk, gone.key));
    try {
      fileOf(pk, gone.key).exists && fileOf(pk, gone.key).delete();
    } catch {}
  }
  // The index is itself a kept key, written with the threads.
  memory.set(idOf(pk, "threads"), left);
  dirty.set(idOf(pk, "threads"), [pk, "threads"]);
}

// Freshness [B5, D98]: each read or change of a computer's `key` takes a number as it is asked, so an older reply landing
// after a newer one (or after a change) never replaces it, and none asked under another computer is shown.
let asked = 0;
const shown = new Map<string, number>();
/** Stamp when asking; the check, called with the reply, says whether it may be shown and kept. */
export function readOrder(pk: string, key: string) {
  const n = ++asked;
  const id = idOf(pk, key);
  return () => {
    if (macNow() !== pk || n < (shown.get(id) ?? 0)) return false;
    shown.set(id, n);
    return true;
  };
}
