import { type Env, hex, utf8 } from "./wire";

// The payment provider (Creem), kept to this one file behind a seller-neutral shape, because its terms may come to
// bar a relay as a VPN service and another seller of licence keys must be able to take its place here alone.

/** A licence as the relay keeps it: lifting the ceiling (`active`, `past_due` while the seller retries a payment) or not. */
export type State = "active" | "past_due" | "expired";

/** A key's answer on this computer: its instance, its state, and when it ends (unix s, null: no end date). */
export type Seat = { instance: string; state: State; until: number | null };

/** A seller's event about a subscription, in order by `at` (ms, the subscription's own last change where it has one): its state, if it changes one, and new keys in clear. */
export type Event = { at: number; subscription: string; state: State | null; keys: string[] };

/** Whether this deploy can sell: until the owner sets both secrets and names the product, the licence answers "off". */
export const configured = (env: Env) => Boolean(env.CREEM_API_KEY && env.CREEM_WEBHOOK_SECRET && env.CREEM_PRODUCT);

const TIMEOUT_MS = 10_000;

// One call to the licence API: its JSON on 2xx, "refused" on 4xx (a bad key, a deactivated instance, its limit),
// null when it can't be reached or fails on its side.
async function call(env: Env, path: string, body: object) {
  try {
    const r = await fetch(`${env.CREEM_URL || "https://test-api.creem.io"}/v1/licenses/${path}`, {
      method: "POST",
      headers: { "x-api-key": env.CREEM_API_KEY ?? "", "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (r.ok) return ((await r.json().catch(() => null)) as Record<string, any> | null) ?? null;
    await r.body?.cancel();
    return r.status >= 400 && r.status < 500 && r.status !== 401 && r.status !== 429 ? "refused" : null;
  } catch {
    return null;
  }
}

// A licence entity to a seat: refused when it isn't this deploy's product, or isn't active or expired.
function seat(env: Env, l: Record<string, any> | "refused" | null): Seat | "refused" | null {
  if (l === null || l === "refused") return l;
  if (l.product_id !== env.CREEM_PRODUCT) return "refused";
  const instance = l.instance?.id;
  if (typeof instance !== "string" || l.instance?.status !== "active") return "refused";
  const ends = typeof l.expires_at === "string" ? Date.parse(l.expires_at) / 1000 : NaN;
  const until = Number.isFinite(ends) ? Math.floor(ends) : null;
  const state = l.status === "active" && (until === null || until > Date.now() / 1000) ? "active" : l.status === "expired" ? "expired" : null;
  return state ? { instance, state, until } : "refused";
}

/** Takes one of the key's activations for `name` (the room). */
export const activate = async (env: Env, key: string, name: string) => seat(env, await call(env, "activate", { key, instance_name: name }));

/** The key's state on `instance` now. */
export const validate = async (env: Env, key: string, instance: string) => seat(env, await call(env, "validate", { key, instance_id: instance }));

/** Gives the activation back; whether the seller took it. */
export const deactivate = async (env: Env, key: string, instance: string) => {
  const r = await call(env, "deactivate", { key, instance_id: instance });
  return r !== null;
};

// Grant on active, trialing and paid, take away on canceled, expired, paused and unpaid (the seller's own guidance);
// past due keeps it while the seller retries, and ends with canceled if every retry fails.
const STATES: Record<string, State> = {
  "subscription.active": "active",
  "subscription.paid": "active",
  "subscription.trialing": "active",
  "subscription.past_due": "past_due",
  "subscription.canceled": "expired",
  "subscription.expired": "expired",
  "subscription.paused": "expired",
  "subscription.unpaid": "expired",
};

// Equal-time comparison of two hex digests.
function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** A webhook's event, if its signature (HMAC-SHA256 of the raw body, hex) is good; null otherwise or when it's none of ours. */
export async function event(env: Env, body: string, headers: Headers): Promise<Event | null> {
  const given = (headers.get("creem-signature") ?? "").toLowerCase();
  if (!env.CREEM_WEBHOOK_SECRET || !/^[0-9a-f]{64}$/.test(given)) return null;
  const k = await crypto.subtle.importKey("raw", utf8(env.CREEM_WEBHOOK_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  if (!same(hex(new Uint8Array(await crypto.subtle.sign("HMAC", k, utf8(body)))), given)) return null;
  let e: Record<string, any>;
  try {
    e = JSON.parse(body);
  } catch {
    e = {};
  }
  const o = e?.object;
  const checkout = e?.eventType === "checkout.completed";
  const sub = checkout ? o?.subscription?.id : o?.object === "subscription" ? o.id : null;
  // Signed but nothing of ours (another event, another product, no subscription): taken, so it isn't sent again.
  const ours = typeof sub === "string" && Number.isFinite(e.created_at) && !(checkout && o?.product?.id !== env.CREEM_PRODUCT);
  if (!ours) return { at: 0, subscription: "", state: null, keys: [] };
  const state = checkout ? null : (STATES[e.eventType] ?? null);
  const keys = checkout && Array.isArray(o.license_keys) ? o.license_keys.map((l: any) => l?.key).filter((k: unknown) => typeof k === "string") : [];
  // A resend from the seller's dashboard is stamped anew, but carries the subscription as it was then.
  const changed = checkout ? NaN : Date.parse(o?.updated_at);
  return { at: Number.isFinite(changed) ? changed : e.created_at, subscription: sub, state, keys };
}
