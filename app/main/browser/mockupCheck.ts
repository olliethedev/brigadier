import { BrowserWindow, session } from "electron";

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
  if (!/^https?:\/\//i.test(url)) return { ok: false, errors: [`not a web address: ${url}`], png: null };
  made ??= checkSession();
  const page = new BrowserWindow({ show: false, width: 1280, height: 800, webPreferences: { offscreen: true, sandbox: true, partition: PARTITION, contextIsolation: true, nodeIntegration: false } });
  const contents = page.webContents;
  const errors: string[] = [];
  heard.set(contents.id, errors);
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
    await new Promise((settled) => setTimeout(settled, SETTLE_MS));
    const picture = await contents.capturePage();
    const png = picture.isEmpty() ? null : picture.toPNG().toString("base64");
    if (!png) errors.push("The page drew nothing.");
    return { ok: errors.length === 0, errors, png };
  } finally {
    heard.delete(contents.id);
    page.destroy();
  }
}

export function installMockupCheck(): void {
  handleFromApp("brigadier:mockup-check", (_event, url: string) => check(String(url)));
}
