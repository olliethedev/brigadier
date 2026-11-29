import { DurableObject } from "cloudflare:workers";
import { type Event, type Seat, type State, activate, configured, deactivate, validate } from "./pay";
import { type Env, hex, now, sha256, utf8 } from "./wire";

/** One subscription covers this many computers (rooms). */
export const COMPUTERS = 3;
const DAY = 86_400;
// A room's state lasts this long from the seller's last answer: the seller unreachable, or a room never checked
// again (its computer resends the key daily), it then lapses.
const STALE = 7 * DAY;

/** What a room holds of its licence: its key's hash (never the key), state, end, the seller's last answer, computers in use, and the key record's revision (`v`), so a room never takes an older answer over a newer one. */
export type Licence = { hash: string; state: State; until: number | null; checked: number; used: number; v: number };

/** R8's seam: whether a room's phones pass its ceiling. */
export const paid = (l: Licence | null | undefined) =>
  Boolean(l && l.state !== "expired" && (l.until === null || l.until > now()) && now() - l.checked < STALE);

/** The licence frame to the computer; `error` why the last set or remove didn't take (off, full, refused, unreachable). */
export const frame = (l: Licence | null, error?: string) =>
  JSON.stringify({ t: "licence", state: l ? (paid(l) ? l.state : "expired") : "none", used: l?.used ?? 0, of: COMPUTERS, ...(error && { error }) });

const hashOf = async (key: string) => hex(await sha256(utf8(key)));

// A key's record, by its hash: each room's instance and when the seller last answered for it, the key's state as the
// seller last gave it, and its subscription once a checkout named it. A subscription's: its state by its newest event,
// and its keys' hashes.
type Key = { rooms: Record<string, { instance: string; checked: number }>; state: State; until: number | null; sub?: string; v?: number };
type Sub = { state: State | null; at: number; keys: string[] };
type Answer = { licence: Licence | null; error?: string };

// Every licence, kept by key hash in one object: so up to 3 rooms a key is counted in one place.
export class Licences extends DurableObject<Env> {
  // One change at a time per key, across the seller's calls, so two rooms can't both take a key's last place.
  private queue = new Map<string, Promise<unknown>>();
  private serial<T>(hash: string, work: () => Promise<T>): Promise<T> {
    const run = (this.queue.get(hash) ?? Promise.resolve()).then(work, work);
    const tail = run.catch(() => {}).finally(() => this.queue.get(hash) === tail && this.queue.delete(hash));
    this.queue.set(hash, tail);
    return run;
  }

  // Every change to a key's record is a new revision.
  private async save(hash: string, rec: Key) {
    rec.v = (rec.v ?? 0) + 1;
    await this.ctx.storage.put(`k:${hash}`, rec);
  }

  /**
   * The key on `room`: checked at most once a day, activated when the room has no place yet and one is free. `hash`
   * is the key's, from the room: taken without waiting, so one room's calls queue in the order it made them.
   */
  async claim(key: string, hash: string, room: string): Promise<Answer> {
    if (!configured(this.env)) return { licence: null, error: "off" };
    return this.serial(hash, async () => {
      const store = this.ctx.storage;
      let rec = await store.get<Key>(`k:${hash}`);
      const place = rec?.rooms[room];
      let seat: Seat | "refused" | null = null;
      if (rec && place) {
        if (now() - place.checked < DAY) return { licence: await this.licence(hash, rec, room) };
        seat = await validate(this.env, key, place.instance);
        // Kept as last checked, so it lapses STALE after that.
        if (seat === null) return { licence: await this.licence(hash, rec, room), error: "unreachable" };
        // Deactivated at the seller: its place is gone, and taken again below if one is free.
        if (seat === "refused") {
          delete rec.rooms[room];
          await this.save(hash, rec);
          await this.tell(hash, rec);
        }
      }
      if (!seat || seat === "refused") {
        if (Object.keys(rec?.rooms ?? {}).length >= COMPUTERS) return { licence: null, error: "full" };
        seat = await activate(this.env, key, room);
        if (seat === null) return { licence: null, error: "unreachable" };
        if (seat === "refused") return { licence: null, error: "refused" };
      }
      const rooms = { ...rec?.rooms, [room]: { instance: seat.instance, checked: now() } };
      rec = { ...rec, rooms, state: seat.state, until: seat.until };
      await this.save(hash, rec);
      await this.tell(hash, rec, room);
      return { licence: await this.licence(hash, rec, room) };
    });
  }

  /** The key off `room`: its place freed here at once, and given back at the seller. */
  async release(key: string, hash: string, room: string): Promise<Answer> {
    return this.serial(hash, async () => {
      const rec = await this.ctx.storage.get<Key>(`k:${hash}`);
      const instance = rec?.rooms[room]?.instance;
      if (!rec || !instance) return { licence: null };
      delete rec.rooms[room];
      await this.save(hash, rec);
      await this.tell(hash, rec);
      // shortcut: an activation the seller didn't take back stays counted there; retry it at the key's next claim if the seller's own limit is ever reached by those.
      return (await deactivate(this.env, key, instance)) ? { licence: null } : { licence: null, error: "unreachable" };
    });
  }

  /** A seller's event, already checked: the newest per subscription wins, so a replayed or late older one changes nothing. */
  async event(e: Event) {
    if (!e.subscription) return;
    const store = this.ctx.storage;
    const at = `s:${e.subscription}`;
    // Hashed first: hashing lets other events in, so between the read and the write below only storage calls wait.
    const added = await Promise.all(e.keys.map(hashOf));
    const sub = (await store.get<Sub>(at)) ?? { state: null, at: 0, keys: [] };
    if (e.state) {
      // At the same time, the event that takes the licence away wins.
      if (e.at < sub.at || (e.at === sub.at && sub.state === "expired")) return;
      Object.assign(sub, { state: e.state, at: e.at });
    }
    sub.keys = [...new Set([...sub.keys, ...added])];
    await store.put(at, sub);
    for (const hash of sub.keys) {
      await this.serial(hash, async () => {
        const rec = (await store.get<Key>(`k:${hash}`)) ?? { rooms: {}, state: "expired", until: null };
        rec.sub = e.subscription;
        await this.save(hash, rec);
        await this.tell(hash, rec);
      });
    }
  }

  // The key's state for a room: the seller's word on the key, unless its subscription's newest event took it away.
  private async licence(hash: string, rec: Key, room: string): Promise<Licence | null> {
    if (!rec.rooms[room]) return null;
    const sub = rec.sub ? await this.ctx.storage.get<Sub>(`s:${rec.sub}`) : undefined;
    const checked = rec.rooms[room].checked;
    const state = rec.state === "expired" ? "expired" : (sub?.state ?? rec.state);
    return { hash, state, until: rec.until, checked, used: Object.keys(rec.rooms).length, v: rec.v ?? 0 };
  }

  // Each room on the key hears its state; a room that has let it go ignores it.
  private async tell(hash: string, rec: Key, except?: string) {
    for (const room of Object.keys(rec.rooms)) {
      if (room === except) continue;
      const l = await this.licence(hash, rec, room);
      await this.env.ROOM.get(this.env.ROOM.idFromName(room))
        .licensed(l)
        .catch(() => {});
    }
  }
}
