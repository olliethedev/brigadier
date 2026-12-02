// The localStorage the shared logic takes from a browser, set up before any of it loads (index.ts imports it first;
// session/model.ts reads its stars as it loads).
import { File, Paths } from "expo-file-system";

const g = globalThis as any;
if (!g.localStorage) {
  // One file iOS doesn't purge, for only what shared code keeps (messages on their way, starred models), so they outlive
  // a relaunch [D98]. Its keys are the object's own, as a browser's are, so Object.keys(localStorage) lists them.
  const file = new File(Paths.document, "kv.json");
  const save = (all: object) => {
    try {
      file.writeSync(JSON.stringify(all));
    } catch (e) {
      console.warn("kv:", e);
    }
  };
  const has = (all: object, k: string) => Object.prototype.hasOwnProperty.call(all, k);
  const methods = {
    getItem(this: Record<string, string>, k: string) { return has(this, k) ? this[k]! : null; },
    setItem(this: Record<string, string>, k: string, v: string) { this[k] = String(v); save(this); },
    removeItem(this: Record<string, string>, k: string) { if (has(this, k)) (delete this[k], save(this)); },
  };
  let saved: Record<string, string> = {};
  try {
    if (file.exists) saved = JSON.parse(file.textSync());
  } catch (e) {
    console.warn("kv:", e);
  }
  g.localStorage = Object.assign(Object.create(methods), saved);
}
