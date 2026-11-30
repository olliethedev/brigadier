// Starts the detached daemon; a same-build daemon that stays serving reports exit code 3.
import { type ChildProcess, spawn } from "node:child_process";
import path from "node:path";

import { app, BrowserWindow, ipcMain } from "electron";

// Packaged, the bundle's daemon installs its build outside the bundle and execs it there [D40].
const exe = process.platform === "win32" ? ".exe" : "";
const [daemonPath, daemonArgs] = app.isPackaged
  ? [path.join(process.resourcesPath, `bin/brigadierd${exe}`), ["--install"]]
  : [path.join(__dirname, `../../../target/debug/brigadierd${exe}`), []];

let warning = false;
let started: ChildProcess | undefined;
ipcMain.handle("daemon-warning", (_event, pid?: number) => {
  if (pid !== undefined && pid === started?.pid) warning = false;
  return warning;
});

// The daemon decides whether to replace an older build; a same-build daemon keeps serving.
export function startDaemon(): void {
  // Socket retries during a slow start must not launch a duplicate of our own daemon.
  if (started) return;
  const daemon = spawn(daemonPath, daemonArgs, { detached: true, stdio: "ignore", windowsHide: true });
  started = daemon;
  daemon.once("error", (error) => {
    started = undefined;
    console.error("Could not start the daemon:", error);
  });
  daemon.once("exit", (code) => {
    started = undefined;
    if (code !== 3 || app.isPackaged || warning) return;
    warning = true;
    for (const window of BrowserWindow.getAllWindows()) window.webContents.send("daemon-warning", true);
  });
  daemon.unref();
}
