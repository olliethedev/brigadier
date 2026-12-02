import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import { AppState, Linking, View } from "react-native";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { REACH_WORDS } from "../app/shared/away";
import { CONNECTION_WORDS } from "../app/shared/words";
import { CheckCircle } from "../app/ui/src/icons";
import Link, { type Mac } from "./modules/link";
import { focus, linkOf, onEnded, ways } from "./src/link";
import { forgetCache } from "./src/cache";
import { drop, seed, start, stop } from "./src/mac/mac";
import { MacScreens } from "./src/mac/MacScreens";
import { composerSample, loadComposerSample, loadSample, loadSheets, SHEETS } from "./src/mac/sample";
import { Confirm } from "./src/act/Confirm";
import { FULL_ACCESS } from "./src/powers/Level";
import type { Status } from "./src/macs/Macs";
import { Loader } from "./src/Loader";
import { color } from "./src/theme";
import { Lock } from "./src/Lock";
import { Notice, PROBLEMS } from "./src/Notice";
import { Code } from "./src/pair/Code";
import { Connect } from "./src/pair/Connect";
import { Finishing } from "./src/pair/Finishing";
import { cancelPairing, hello, look, pair, readQr, signIn, type Offer, type Problem } from "./src/pair/pair";
import { Scan } from "./src/pair/Scan";
import { DrawBoundary } from "./src/thread/Row";

/** Tailscale's 100.64/10, as "ip:port". */
const tailnet = (a: string) => /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(a);
// How often a stream on Tailscale or the relay looks for a better way beside it.
const BETTER_MS = 30_000;

/**
 * How a sign-in came about: the user's Open or Try again (shows the computer once in), the one on opening (the first
 * in shows its computer, while the list still shows), coming back from the background (its failure shows the list
 * while no other computer is connected), or a network change (changes nothing shown).
 */
type How = "open" | "launch" | "again" | "quiet";
/**
 * Each paired computer's sign-ins: whether one runs, whether the network changed while it ran or nothing was shown
 * (what a network change reaches again, once it can), whether the app came back and it hasn't yet signed in again for
 * that, and the latest one's number (only its result counts).
 */
type Per = { busy: boolean; again: boolean; woke: boolean; reaching: number };

type At =
  | { at: "loading" | "connect" | "scan" | "code" }
  | { at: "finishing"; check?: string }
  | { at: "connected"; mac: Mac }
  | { at: "mac"; mac: Mac }
  | { at: "notice"; problem: Problem; retry?: () => void };

// `-screen <name>` opens one screen with sample data and no network, for simulator screenshots.
const sample = Link.screen;
const SAMPLE_MAC: Mac = { pk: "sample", name: "MacBook Pro", device: "", addresses: [] };
/** `-screen power-full`: Full access's confirm over the sample thread (`-screen powers`), with sample args. */
const POWER_SHEETS: Record<string, { title: string; body?: string; shown: string; args: string[] }> = {
  "power-full": { ...FULL_ACCESS, args: ["level", "s1", "full", "--op", "o1"] },
};
const powers = sample === "powers" || (sample !== null && sample in POWER_SHEETS);
function sampleAt(): At {
  if (sample === "finishing") return { at: "finishing", check: "042917" };
  if (sample === "connected") return { at: "connected", mac: SAMPLE_MAC };
  if (composerSample) {
    loadComposerSample(composerSample);
    return { at: "mac", mac: SAMPLE_MAC };
  }
  if (sample === "sessions" || sample === "thread" || sample === "markdown" || powers || SHEETS.includes(sample!)) {
    loadSample(powers, sample === "markdown");
    if (SHEETS.includes(sample!)) loadSheets(sample!);
    return { at: "mac", mac: SAMPLE_MAC };
  }
  if (sample?.startsWith("notice-")) return { at: "notice", problem: sample.slice(7) as Problem };
  if (sample === "scan" || sample === "code") return { at: sample };
  if (sample === "loading") return { at: "loading" };
  return { at: "connect" };
}

export default function App() {
  const [ready, setReady] = useState(!!sample);
  const [macs, setMacsState] = useState<Mac[] | null>(sample ? [SAMPLE_MAC] : null);
  const [status, setStatus] = useState<Record<string, Status>>(sample ? { sample: "connected" } : {});
  const [at, setAt] = useState<At>(sample ? sampleAt() : { at: "loading" });
  // The paired computers, every one kept linked, and what shows and how each stands: for the listeners set up once.
  const kept = useRef<Mac[]>([]);
  const setMacs = (list: Mac[]) => {
    kept.current = list;
    seed(list);
    setMacsState(list);
  };
  const atNow = useRef(at);
  atNow.current = at;
  const statusNow = useRef(status);
  statusNow.current = status;
  // Paired, the list, whatever it has (a connected computer's first); else pairing [phone-polish D39].
  const home = (list = macs): At => {
    const mac = list?.find((each) => statusNow.current[each.pk] === "connected") ?? list?.[0];
    return mac ? { at: "mac", mac } : { at: "connect" };
  };
  // Each pairing attempt's number; Cancel moves it on, so the cancelled attempt's result is dropped.
  const attempt = useRef(0);
  // The sign-ins on opening run once; later ones are the user's Try again, or a network change.
  const opened = useRef(false);
  // Whether a computer or the list is shown, and whether the app went to the background.
  const now = useRef({ shown: false, away: false });
  now.current.shown = at.at === "mac";
  const per = useRef(new Map<string, Per>());
  // The computer the user last chose to open: only its sign-in, once in, shows it.
  const chosen = useRef("");
  const of = (pk: string) => per.current.get(pk) ?? per.current.set(pk, { busy: false, again: false, woke: false, reaching: 0 }).get(pk)!;
  // A brigadier.sh/p link the Camera app (or any app) opened, kept until its Macs are read;
  // undefined until the link the app was opened with (if any) is known, so the sign-in on opening waits for it.
  const [link, setLink] = useState<string | null | undefined>(sample ? null : undefined);

  /** Signs in to computer `mac`, beside the others, which go on as they are. */
  async function reach(mac: Mac, how: How) {
    const p = of(mac.pk);
    const mine = ++p.reaching;
    Object.assign(p, { busy: true, again: false });
    setStatus((s) => ({ ...s, [mac.pk]: "connecting" }));
    const r = await signIn(mac, () => mine === p.reaching);
    if (mine !== p.reaching) return;
    p.busy = false;
    // The network changed while this one ran: once more on the network there is now, direct first.
    if (p.again && now.current.shown) return void reach(mac, how);
    // The app came back while a sign-in it didn't start ran: a failure there gets the one try of its own.
    if (r !== "ok" && r !== "cancelled" && p.woke && now.current.shown) return again(mac, how);
    setStatus((s) => ({ ...s, [mac.pk]: r === "ok" ? "connected" : r }));
    // It refuses this phone (revoked): what was kept of it leaves the device.
    if (r === "notPaired") forgetCache(mac.pk);
    // Not reached: the list stays, the drawer says so and offers Try again.
    if (r !== "ok") return;
    start(mac.pk, mac.name);
    // In through the relay: Direct is tried soon after, not at the next 30 s look [D71].
    if (ways.get()[mac.pk]?.via === "relay") setTimeout(() => AppState.currentState === "active" && void better(), 2000);
    // On opening, the first computer in shows; one picked in the drawer shows once it is in; never over a pairing.
    const first = !Object.entries(statusNow.current).some(([pk, s]) => pk !== mac.pk && s === "connected");
    if (atNow.current.at === "mac" && ((how === "open" && chosen.current === mac.pk) || (how === "launch" && first))) {
      focus(mac.pk);
      setAt({ at: "mac", mac });
    }
  }

  /**
   * Back from the background, the stream iOS cut is signed in to again, as the device sign-in always is: resume while
   * the computer's sign-in lives, else a fresh signature. One try, its failure the list's Try again; while another
   * sign-in to it runs, that one's end decides (in `reach`).
   */
  function again(mac: Mac, how: How = "again") {
    const p = of(mac.pk);
    if (!now.current.shown || p.busy) return;
    p.woke = false;
    void reach(mac, how);
  }

  /**
   * Each stream on the relay tries Wi-Fi and Tailscale beside it, one on Tailscale Wi-Fi: found on Bonjour (one look
   * for all of them) or at the addresses kept, local before tailnet. A way that signs in takes the stream's place, and
   * its computer is said hello and subscribed to again on it; one that doesn't changes nothing [D11].
   */
  async function better() {
    // A pairing waiting on Allow keeps its stream where it is.
    if (atNow.current.at === "finishing") return;
    const off = (mac: Mac) => {
      const via = ways.get()[mac.pk]?.via;
      return of(mac.pk).busy || !via || via === "wifi" ? null : via;
    };
    const want = kept.current.filter(off);
    if (!want.length) return;
    // A native call that fails changes nothing: the streams stay as they are until the next look.
    try {
      const { found } = await look();
      const saved = await Link.macs();
      await Promise.all(want.map(async (mac) => {
        const via = off(mac);
        if (!via) return;
        const kept = saved.find((m) => m.pk === mac.pk) ?? mac;
        const local = [...found.filter((f) => f.pk === mac.pk).map((f) => `bonjour:${f.name}`), ...kept.addresses.filter((a) => !tailnet(a))];
        const link = linkOf(mac.pk);
        // Wi-Fi, then Tailscale, then Direct before the relay: Direct is asked for only from the relay [D71, D82].
        const moved = (await link.upgrade(via === "relay" ? [...local, ...kept.addresses.filter(tailnet)] : local)) ??
          (via === "relay" ? await link.upgrade(await link.directTargets()) : null);
        if (!moved) return;
        // Only this stream is ours to close or start on: a sign-in the user starts meanwhile replaces it.
        const n = link.streamNow();
        stop(mac.pk);
        if ((await hello(mac.pk).catch(() => "lost")) !== "ok") return link.close(n);
        if (link.streamNow() !== n) return;
        start(mac.pk, mac.name);
        setStatus((s) => ({ ...s, [mac.pk]: "connected" }));
      }));
    } catch (e) {
      console.warn("better way:", e);
    }
  }

  async function run(how: { offer: Offer } | { code: string }) {
    const mine = ++attempt.current;
    setAt({ at: "finishing" });
    const r = await pair(how, (check) => mine === attempt.current && setAt({ at: "finishing", check }));
    if (mine !== attempt.current) return;
    if (r === "cancelled") return setAt(home());
    try {
      if (typeof r === "string") {
        if (r === "updatePhone" || r === "updateMac") setMacs(await Link.macs());
        return setAt({ at: "notice", problem: r, retry: r === "unreachable" ? () => run(how) : undefined });
      }
      setMacs(await Link.macs());
      // A sign-in to it still running no longer counts, and this pairing's stream is on the network there is now.
      Object.assign(of(r.pk), { reaching: of(r.pk).reaching + 1, busy: false, again: false });
      setStatus((s) => ({ ...s, [r.pk]: "connected" }));
      start(r.pk, r.name);
      focus(r.pk);
      setAt({ at: "connected", mac: r });
    } catch {
      setAt({ at: "notice", problem: "lost" });
    }
  }

  /** A QR's text, from the scanner or a link: paired only by an offer `readQr` takes, as the scanner always was. */
  function scanned(url: string) {
    const offer = readQr(url);
    offer ? void run({ offer }) : setAt({ at: "notice", problem: "badQr" });
  }

  useEffect(() => {
    if (sample) return;
    // The saved Macs live in the Keychain: if it can't be read, say so rather than look unpaired.
    const load = async () => {
      try {
        const list = await Link.macs();
        setMacs(list);
        // The computer in front's saved list shows at once, under "Connecting…" [D108].
        const next = home(list);
        if (next.at === "mac") focus(next.mac.pk);
        setAt(next);
      } catch {
        setAt({ at: "notice", problem: "keychain", retry: load });
      } finally {
        // Even a failed cache read releases the splash when the error screen has laid out.
        setReady(true);
      }
    };
    void load();
    // Joining Wi-Fi or leaving it: every computer signs in again, the direct path first, so the relay is used only
    // while it must be.
    const path = Link.addListener("path", () => {
      for (const mac of kept.current) {
        if (now.current.shown && !of(mac.pk).busy) void reach(mac, "quiet");
        else of(mac.pk).again = true;
      }
    });
    const wake = AppState.addEventListener("change", (state) => {
      if (state === "background") now.current.away = true;
      if (state !== "active" || !now.current.away) return;
      now.current.away = false;
      for (const mac of kept.current) {
        of(mac.pk).woke = true;
        if (linkOf(mac.pk).streamNow() < 0) again(mac);
      }
      void better();
    });
    const tick = setInterval(() => AppState.currentState === "active" && void better(), BETTER_MS);
    const unsubscribe = onEnded((pk, paused) => {
      // The first end since the app came back (the socket's, or a request's timer on a stream left half-open): after this
      // handler, so a Forget or Cancel that closed it has already let the computer go.
      const mac = kept.current.find((each) => each.pk === pk);
      if (paused === undefined && of(pk).woke && mac) queueMicrotask(() => again(mac));
      stop(pk);
      const ended: Status = paused === undefined ? "lost" : { paused };
      setStatus((s) => (s[pk] === "connected" ? { ...s, [pk]: ended } : s));
    });
    // The Camera app's link to brigadier.sh/p (the app's associated domain): on opening, or while it runs.
    const first = (url?: string | null) => setLink((held) => (held === undefined ? (url ?? null) : held));
    Linking.getInitialURL().then(first, () => first(null));
    const links = Linking.addEventListener("url", ({ url }) => setLink(url));
    return () => {
      path.remove();
      wake.remove();
      clearInterval(tick);
      unsubscribe();
      links.remove();
    };
  }, []);

  // Before the sign-in on opening, which the link's pairing takes the place of. A link during a pairing is dropped, so
  // the pairing on screen (its 6 digits, its Cancel) is never replaced or run over; one not to brigadier.sh/p (the
  // app's own scheme, which any app may open) is no QR and changes nothing.
  useEffect(() => {
    if (!link || !macs) return;
    setLink(null);
    if (at.at === "finishing" || !link.startsWith("https://brigadier.sh/p")) return;
    opened.current = true;
    scanned(link);
  }, [link, macs]);

  // A network change kept while pairing or signing in: acted on once a computer or the list shows.
  useEffect(() => {
    if (!now.current.shown) return;
    for (const mac of kept.current) if (of(mac.pk).again && !of(mac.pk).busy) void reach(mac, "quiet");
  }, [at.at]);

  // Once the paired computers are read, sign in to every one of them at once [phone-polish D25].
  useEffect(() => {
    if (sample || !macs || link === undefined || opened.current) return;
    opened.current = true;
    for (const mac of macs) void reach(mac, "launch");
  }, [macs, link]);

  /** Opens computer `mac`, signing in to it first when it isn't. */
  function connect(mac: Mac) {
    chosen.current = mac.pk;
    if (status[mac.pk] !== "connected") return void reach(mac, "open");
    focus(mac.pk);
    setAt({ at: "mac", mac });
  }

  /** Forgets computer `mac`: the list stays, on another computer; with none left, pairing. */
  async function forget(mac: Mac) {
    // A sign-in to it still running stops, and its stream closes.
    Object.assign(of(mac.pk), { reaching: of(mac.pk).reaching + 1, busy: false, woke: false });
    linkOf(mac.pk).close();
    let list: Mac[];
    try {
      await Link.forget(mac.pk);
      list = await Link.macs();
    } catch {
      return setAt({ at: "notice", problem: "keychain" });
    }
    drop(mac.pk);
    forgetCache(mac.pk);
    setMacs(list);
    setStatus(({ [mac.pk]: _, ...rest }) => rest);
    // The list moves to the computer left in front, connected or not, so none of the forgotten one's rows stay.
    const next = home(list);
    if (next.at === "mac") focus(next.mac.pk);
    setAt(next);
  }

  if (!ready) return null;
  return (
    <KeyboardProvider>
      <View style={{ flex: 1, backgroundColor: color.background }} onLayout={() => void SplashScreen.hideAsync().catch(() => {})}>
      <StatusBar style="light" />
      {at.at === "connect" && (
        <Connect
          onBack={macs?.length ? () => setAt(home()) : undefined}
          onScan={() => {
            // Asks for the local network now, while the camera is being aimed, not when the code is read.
            if (!sample) void Link.browse(1000);
            setAt({ at: "scan" });
          }}
          onCode={() => {
            if (!sample) void Link.browse(1000);
            setAt({ at: "code" });
          }}
        />
      )}
      {at.at === "scan" && (
        <Scan
          sample={!!sample}
          onBack={() => setAt(home())}
          onScanned={scanned}
        />
      )}
      {at.at === "code" && <Code onBack={() => setAt(home())} onCode={(code) => void run({ code })} />}
      {at.at === "finishing" && (
        <Finishing
          check={at.check}
          onCancel={() => {
            attempt.current++;
            cancelPairing();
            setAt(home());
          }}
        />
      )}
      {at.at === "connected" && (
        <Notice icon={<CheckCircle className="size-icon-lg" />} title={CONNECTION_WORDS.connected} body={`${at.mac.name} is ready on this iPhone. ${REACH_WORDS.changeOn(false)}`} action={CONNECTION_WORDS.done} onPress={() => setAt({ at: "mac", mac: at.mac })} />
      )}
      {at.at === "notice" && (
        <Notice
          {...PROBLEMS[at.problem]}
          action={at.retry ? "Try again" : "Back"}
          onPress={at.retry ?? (() => setAt(home()))}
        />
      )}
      {/* Opening, until the paired computers are read: the launch screen's black, the mark moving on it. */}
      {at.at === "loading" && <Loader />}
      {/* A screen that throws shows a line, not a blank app [A9 B1]. */}
      {at.at === "mac" && <DrawBoundary summary="This screen couldn’t be shown"><MacScreens name={at.mac.name} paired={{ macs: macs ?? [at.mac], status }} onConnect={connect} onForget={forget} onAdd={() => setAt({ at: "connect" })} open={sample === "thread" || sample === "markdown" ? "thread" : sample?.startsWith("start") ? "start" : powers || composerSample || SHEETS.includes(sample!) ? "thread" : undefined} /></DrawBoundary>}
      {sample && POWER_SHEETS[sample] && <Confirm {...POWER_SHEETS[sample]} onDone={() => {}} />}
      <Lock />
      </View>
    </KeyboardProvider>
  );
}
