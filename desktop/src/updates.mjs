// Keeps the Mac app up to date. Each release on GitHub carries updates-<arch>.json, which says what the newest version
// is; Electron's updater downloads it, makes sure the same people signed it, and puts it in place when the app quits.
import { app, autoUpdater, dialog, net } from "electron";
import fs from "node:fs";
import path from "node:path";

export const PAGE = "https://github.com/nattygirma/notefinch/releases/latest";
/** NOTEFINCH_UPDATES points it somewhere else, for trying it out. */
const FEED = process.env.NOTEFINCH_UPDATES || `${PAGE}/download/updates-${process.arch}.json`;
const HOURS = 60 * 60 * 1000;

/** "ready" is downloaded and waiting for a restart; "download" is for whoever has to fetch it themselves. */
let state = "", version = "", asking = false, checking = false, changed = () => {}, failed = () => {};
/** What there is to offer, if anything. */
export const update = () => (state === "ready" || state === "download" ? { state, version } : null);

const set = (s) => { state = s; changed(); };
const say = (message, detail) => dialog.showMessageBox({ message, detail });

/** Is version a newer than version b? */
function newer(a, b) {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}
/** Opened straight from the .dmg, or somewhere this person can't change, it can't be replaced. */
function replaceable() {
  const bundle = path.resolve(process.execPath, "../../..");
  if (/^\/Volumes\/|\/AppTranslocation\//.test(bundle)) return false;
  try { for (const p of [bundle, path.dirname(bundle)]) fs.accessSync(p, fs.constants.W_OK); return true; } catch { return false; }
}

/** asked: from the menu, so it says what it found. On its own it says nothing until there's something to install. */
export async function check(asked = false) {
  if (state === "ready" || state === "download") return;
  if (state === "loading" || checking) { if (asked) { asking = true; if (version) say(`Downloading Notefinch ${version}`, "It asks to restart when it's ready."); } return; }
  checking = true; asking = asked;
  try {
    const res = await net.fetch(FEED, { cache: "no-store", signal: AbortSignal.timeout(20_000) });
    const { currentRelease } = res.ok ? await res.json() : {};
    if (!/^\d+(\.\d+)*$/.test(currentRelease ?? "")) throw new Error("no version");
    // Asking the updater for anything but a newer one would put an old version back.
    if (!newer(currentRelease, app.getVersion())) { if (asking) say("Notefinch is up to date", `You have ${app.getVersion()}, the newest version.`); return; }
    version = currentRelease;
    if (!replaceable()) return set("download");
    set("loading");
    if (asking) say(`Downloading Notefinch ${version}`, "It asks to restart when it's ready.");
    autoUpdater.setFeedURL({ url: FEED, serverType: "json" });
    autoUpdater.checkForUpdates();
  } catch { if (state === "loading") set(""); if (asking) say("Couldn't check for updates", "Check your connection, then try again."); }
  finally { checking = false; }
}

/** Only once the window has closed: from here the app quits, changes and opens again. */
export const restart = () => autoUpdater.quitAndInstall();

/** on.changed: there's something new to offer, or not any more. on.failed: it couldn't restart after all. */
export function start(on) {
  if (!app.isPackaged) return;
  ({ changed, failed } = on);
  autoUpdater.on("update-downloaded", () => set("ready"));
  autoUpdater.on("update-not-available", () => set(""));
  autoUpdater.on("error", (e) => {
    console.error("update:", e.message);
    const was = state;
    set("");
    if (was === "ready") failed();
    else if (asking) say("Couldn't download the update", "Try again in a while.");
  });
  setTimeout(check, 5000);
  setInterval(check, 4 * HOURS);
}
