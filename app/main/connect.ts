import path from "node:path";

import { startDaemon } from "./daemon";

import { type BrowserWindow, MessageChannelMain, utilityProcess, type UtilityProcess } from "electron";

/** Wires `window`'s page to the daemon: its own socket in a utility process, wired again on each load; gone with the window. */
export function connect(window: BrowserWindow, socketPath: string): void {
  let utility: UtilityProcess;
  const wire = (): void => {
    const { port1, port2 } = new MessageChannelMain();
    // A crashed or swapping page throws "Render frame was disposed"; its next load wires again.
    try {
      window.webContents.postMessage("daemon-port", null, [port2]);
    } catch (error) {
      console.warn("Page not ready for the daemon port:", error);
      return;
    }
    utility.postMessage(null, [port1]);
  };
  const fork = (): void => {
    utility = utilityProcess.fork(path.join(__dirname, "socket.js"), [socketPath]);
    utility.on("message", (message) => message === "down" && startDaemon());
    // A dead utility process must not leave the page showing a stale "connected".
    utility.once("exit", () => {
      if (window.isDestroyed()) return;
      fork();
      wire();
    });
  };
  fork();
  window.webContents.on("did-finish-load", wire);
  window.on("closed", () => utility.kill());
}
