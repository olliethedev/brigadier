import path from "node:path";
import { pathToFileURL } from "node:url";

import { BrowserWindow, net, protocol, session } from "electron";

import { handleFromApp } from "./appPage";

/**
 * Brigadier's own check of a mockup variant's page (M3), in main with no tab: an offscreen, sandboxed window on a
 * partition of its own, no preload, every permission refused. It loads the page, lets it draw, and answers whether it
 * loaded, the console's and the network's errors, and its picture [mockup-rebuild D6, D14].
 */
const PARTITION = "mockup-check";
/** React draws after `did-finish-load`; this is the time a dev page gets to draw before its picture. */
const SETTLE_MS = 1500;
/** A page that hasn't loaded by then failed. */
const LOAD_MS = 20_000;

type Checked = { ok: boolean; errors: string[]; png: string | null };

/** Each window being checked: the errors its page's requests gave. */
const heard = new Map<number, string[]>();

function checkSession() {
  const ses = session.fromPartition(PARTITION);
  ses.setPermissionRequestHandler((_page, _permission, answer) => answer(false));
  ses.setPermissionCheckHandler(() => false);
  ses.webRequest.onErrorOccurred(({ webContentsId, url, error }) => {
    if (webContentsId !== undefined) heard.get(webContentsId)?.push(`${error} loading ${url}`);
  });
  ses.webRequest.onCompleted(({ webContentsId, url, statusCode }) => {
    if (webContentsId !== undefined && statusCode >= 400) heard.get(webContentsId)?.push(`${statusCode} loading ${url}`);
  });
  return ses;
}

let made: Electron.Session | null = null;

async function check(url: string): Promise<Checked> {
  if (!/^(https?:\/\/|mockup:)/i.test(url)) return { ok: false, errors: [`not a web address: ${url}`], png: null };
  made ??= checkSession();
  const page = new BrowserWindow({ show: false, width: 1280, height: 800, webPreferences: { offscreen: true, sandbox: true, partition: PARTITION, contextIsolation: true, nodeIntegration: false } });
  const contents = page.webContents;
  const errors: string[] = [];
  heard.set(contents.id, errors);
  contents.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (event) => event.preventDefault());
  contents.on("console-message", ({ level, message, sourceId, lineNumber }) => {
    if (level === "error") errors.push(`${message} (${sourceId}:${lineNumber})`);
  });
  try {
    const loaded = await new Promise<string | null>((done) => {
      const timer = setTimeout(() => done(`it didn't load in ${LOAD_MS / 1000} s`), LOAD_MS);
      contents.once("did-finish-load", () => (clearTimeout(timer), done(null)));
      contents.on("did-fail-load", (_event, code, description, _url, mainFrame) => mainFrame && (clearTimeout(timer), done(`${description} (${code})`)));
      contents.loadURL(url).catch(() => {});
    });
    if (loaded) return { ok: false, errors: [`The page didn't load: ${loaded}`, ...errors], png: null };
    // A dev server's first load may optimise its dependencies and reload: the picture waits till the page shows something.
    const sleep = (ms: number) => new Promise((settled) => setTimeout(settled, ms));
    const drew = () => contents.executeJavaScript("!!(document.body?.innerText.trim() || document.querySelector('img,svg,canvas,video'))").then(Boolean, () => false);
    const until = Date.now() + LOAD_MS;
    while (!(await drew()) && Date.now() < until) await sleep(250);
    const blank = !(await drew());
    await sleep(SETTLE_MS);
    const picture = await contents.capturePage();
    const png = picture.isEmpty() ? null : picture.toPNG().toString("base64");
    if (blank || !png) errors.push("The page drew nothing.");
    return { ok: errors.length === 0, errors, png };
  } finally {
    heard.delete(contents.id);
    page.destroy();
  }
}

export function installMockupCheck(): void {
  handleFromApp("brigadier:mockup-check", (_event, url: string) => check(String(url)));
}

/**
 * A one-file variant's page, `mockup://<wid>/<round>/<letter>`: Brigadier's copy at `sessions/<wid>/mockup/<round>-<letter>.html`,
 * never on the app's origin, with Brigadier's CSP whatever the file says: no network, an opaque origin [mockup-rebuild D14].
 * On the app's session for the tab's sandboxed frame, and on the check's partition for Brigadier's own check (M5).
 */
export function serveMockupPages(dataDir: string): void {
  const handler = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const [, round = "", letter = ""] = url.pathname.split("/");
    if (!/^[a-z0-9_][a-z0-9_-]{0,127}$/.test(url.host) || !/^[1-9]\d{0,3}$/.test(round) || !/^[A-Z]$/.test(letter)) return new Response(null, { status: 404 });
    const fetched = await net.fetch(pathToFileURL(path.join(dataDir, "sessions", url.host, "mockup", `${round}-${letter}.html`)).toString()).catch(() => null);
    if (!fetched?.ok) return new Response(null, { status: 404 });
    const headers = new Headers({ "Content-Type": "text/html; charset=utf-8", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" });
    headers.set("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; form-action 'none'; sandbox allow-scripts allow-forms");
    return new Response(fetched.body, { status: 200, headers });
  };
  protocol.handle("mockup", handler);
  session.fromPartition(PARTITION).protocol.handle("mockup", handler);
}

/** The app's page, `contents`, holding one-file mockups' frames [mockup-rebuild D14]. */
export function guardMockupFrames(contents: Electron.WebContents): void {
  // A frame can't reach a local UDP port through WebRTC, which CSP doesn't cover; the app's page uses none.
  contents.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");
  // A mockup frame goes only where the app's page sends it, or reloads itself: never to another session's variant.
  contents.on("will-frame-navigate", (details) => {
    const own = details.frame?.url ?? "";
    if (details.isMainFrame || !(details.url.startsWith("mockup:") || own.startsWith("mockup:"))) return;
    if (details.initiator === contents.mainFrame || details.url === own) return;
    console.warn("A mockup frame's navigation refused:", own, "to", details.url);
    details.preventDefault();
  });
  // Its errors in the user's frame, and a page that's gone (404), go to the tab as a served page's do [flow 18].
  const tell = (url: string, failed: boolean, error: string) => contents.send("brigadier:mockup-frame", { url, failed, error });
  contents.on("console-message", ({ level, message, lineNumber, frame }) => {
    if (level === "error" && frame?.url.startsWith("mockup:")) tell(frame.url, false, `${message} (line ${lineNumber})`);
  });
  contents.on("did-frame-navigate", (_event, url, code, status, isMainFrame) => {
    if (!isMainFrame && url.startsWith("mockup:") && code >= 400) tell(url, true, `${code} ${status}`);
  });
}
