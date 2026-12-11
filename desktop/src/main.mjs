// Notefinch for Mac: the web app in its own window, plus what a browser can't do. It hears whatever the Mac is
// playing (Zoom, Teams, a video), records from the menu bar or with a shortcut, and keeps the Mac awake meanwhile.
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, powerSaveBlocker, session, shell, Tray } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { answer, cancelSignIn, models, signIn as signInTo, status, stopAll } from "./agents.mjs";
import { forget, PLATFORM, resume, signIn } from "./signin.mjs";
import * as updates from "./updates.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** NOTEFINCH_URL points it at a local `npm run dev`. */
const APP = new URL(process.env.NOTEFINCH_URL || "https://notefinch.appkeep.app").origin;
const SHORTCUT = "Control+Alt+R";
const originOf = (u) => { try { return new URL(u).origin; } catch { return ""; } };
const ours = (u) => originOf(u) === APP;

app.setName("Notefinch");
let win = null, tray = null, recording = false, awake = -1, attempt = 0, codeUrl = "", quitting = false;
/** AppKeep doesn't take codes for Notefinch: sign in inside the window. */
let inWindow = false;

// ------------------------------------------------------------------ sign-in

const local = (o = {}) => win?.loadFile(path.join(HERE, "signin.html"), { hash: new URLSearchParams(o).toString() });
const home = (p = "/") => win?.loadURL(APP + p);

async function needSignIn() {
  const mine = ++attempt;
  const link = await resume("/");
  if (mine !== attempt || !win) return;
  if (link) win.loadURL(link); else local();
}
async function startSignIn() {
  const mine = ++attempt;
  try {
    const link = await signIn((code, url) => { codeUrl = url; local({ code }); shell.openExternal(url); }, () => mine !== attempt, "/");
    if (mine !== attempt || !win) return;
    if (link === "unsupported") { inWindow = true; return home(); }
    if (link) { win.loadURL(link); win.show(); app.focus({ steal: true }); }
  } catch (e) { if (mine === attempt) local({ error: e.message }); }
}
/** Where AppKeep sends someone who isn't signed in. */
const asksToSignIn = (u) => !inWindow && originOf(u) === originOf(PLATFORM) && /^\/(login|signup|device|apps\/[^/]+\/open)\b/.test(new URL(u).pathname);

function button(url) {
  const what = new URL(url).host;
  if (what === "signin") startSignIn();
  else if (what === "again") shell.openExternal(codeUrl);
  else if (what === "reload") home();
  else { attempt++; local(); }
}

// ------------------------------------------------------------------ the window

function open(p = "/") {
  if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); return; }
  win = new BrowserWindow({
    width: 1180, height: 800, minWidth: 420, minHeight: 560, show: false, title: "Notefinch",
    titleBarStyle: "hiddenInset", trafficLightPosition: LIGHTS,
    webPreferences: {
      preload: path.join(HERE, "preload.cjs"), partition: "persist:notefinch", additionalArguments: [`--notefinch-app=${APP}`],
      contextIsolation: true, sandbox: true, nodeIntegration: false,
      // A lecture is recorded and read while the window is behind something else.
      backgroundThrottling: false,
    },
  });
  const wc = win.webContents;
  win.once("ready-to-show", () => win?.show());
  win.on("closed", () => {
    win = null; attempt++; barCss = ""; setRecording(false); stopAll();
    if (restarting) updates.restart();
  });
  // Reloading throws away whatever was waiting for an answer.
  wc.on("did-start-navigation", (d) => { if (d.isMainFrame && !d.isSameDocument) stopAll(); });

  const visit = (e, url) => {
    if (url.startsWith("notefinch:")) { e.preventDefault(); if (wc.getURL().startsWith("file:")) button(url); return; }
    if (asksToSignIn(url)) { e.preventDefault(); needSignIn(); return; }
    // Otherwise the saved sign-in would let them straight back in.
    if (ours(url) && new URL(url).pathname === "/_altstack/logout") { e.preventDefault(); signOut(); return; }
    // Signing in inside the window goes through AppKeep's own pages. Everything else there (adding money, keys) belongs
    // in the browser, where they're signed in to AppKeep.
    if (ours(url) || (inWindow && originOf(url) === originOf(PLATFORM))) return;
    e.preventDefault();
    if (/^https:\/\/accounts\.google\.com\//.test(url)) dialog.showMessageBox(win, { message: "Google sign-in doesn't work in here yet", detail: "Sign in with your AppKeep email and password instead. If you don't have a password, use “Forgot password” to make one." });
    else if (/^https?:/.test(url)) shell.openExternal(url);
  };
  wc.on("will-navigate", (e) => visit(e, e.url));
  wc.on("will-redirect", (e) => { if (e.isMainFrame) visit(e, e.url); });
  wc.setWindowOpenHandler(({ url }) => {
    if (ours(url)) wc.loadURL(url); else if (/^(https?|mailto):/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  wc.on("did-fail-load", (_e, code, _d, url, main) => { if (main && code !== -3 && !url.startsWith("file:")) local({ offline: 1 }); });
  // Closing, reloading or quitting mid-recording: the page objects, and this asks.
  wc.on("will-prevent-unload", (e) => {
    const leave = dialog.showMessageBoxSync(win, { type: "warning", message: "You're still recording", detail: "Leaving now loses this recording.", buttons: ["Keep recording", "Lose it"], defaultId: 0, cancelId: 0 }) === 1;
    if (leave) { setRecording(false); e.preventDefault(); } else quitting = restarting = false;
  });
  wc.on("dom-ready", () => { barCss = ""; bar(); });
  wc.on("did-finish-load", () => { if (pending && ours(wc.getURL())) { pending = false; setTimeout(() => wc.send("record"), 400); } });
  home(p);
}

// ------------------------------------------------------------------ recording

let pending = false;
/** From the menu bar or the shortcut: shows the window, and starts if nothing is being recorded. */
function record() {
  const there = win && ours(win.webContents.getURL()) && !win.webContents.isLoading();
  open();
  if (recording) return;
  if (there) win.webContents.send("record"); else pending = true;
}
function setRecording(on) {
  recording = on;
  if (on && awake < 0) awake = powerSaveBlocker.start("prevent-app-suspension");
  if (!on && awake >= 0) { powerSaveBlocker.stop(awake); awake = -1; }
  tray?.setTitle(on ? " Recording" : "");
  menus();
  bar();
}
ipcMain.on("recording", (e, on) => { if (ours(e.senderFrame?.url ?? "")) setRecording(on); });

// ------------------------------------------------------------------ updates

const LIGHTS = { x: 18, y: 17 };
/** The bar's height, which preload.cjs draws. The page moves down to make room for it. */
const BAR = 38;
const ROOM = `html.mac { scroll-padding-top: ${BAR}px } html.mac body { padding-top: ${BAR}px } html.mac .side { top: ${BAR}px; height: calc(100dvh - ${BAR}px); padding-top: 12px }
  html.mac :is(.frame, .session) { min-height: calc(100dvh - ${BAR}px) } html.mac :is(.page, .session) { padding-top: 14px } html.mac .test-bar { top: ${BAR}px }`;
let later = false, restarting = false, barCss = "";

const offer = () => (!recording && !later ? updates.update() : null);
/** Shows or hides "Notefinch 0.2 is ready". Never over a recording. */
async function bar() {
  if (!win || win.isDestroyed()) return;
  const wc = win.webContents, what = offer();
  wc.send("update", what);
  win.setWindowButtonPosition(what ? { x: LIGHTS.x, y: 12 } : LIGHTS);
  if (!what) return takeRoom(wc);
  if (barCss) return;
  barCss = "coming";
  barCss = await wc.insertCSS(ROOM).catch(() => "");
  if (!offer()) takeRoom(wc);
}
function takeRoom(wc) {
  if (!barCss || barCss === "coming" || wc.isDestroyed()) return;
  wc.removeInsertedCSS(barCss).catch(() => {});
  barCss = "";
}
function useUpdate() {
  const what = updates.update();
  if (!what || recording) return;
  if (what.state === "download") return shell.openExternal(updates.PAGE);
  if (!win) return updates.restart();
  // Closing first lets the page object. If it does, nothing is left waiting to restart the app later.
  restarting = true;
  win.close();
}
ipcMain.on("update", (e, what) => {
  if (!win || e.sender !== win.webContents) return;
  if (what === "use") useUpdate();
  else if (what === "later") { later = true; bar(); }
});
function updateItem() {
  const what = updates.update();
  if (!what) return { label: "Check for Updates…", enabled: app.isPackaged, click: () => updates.check(true) };
  return { label: what.state === "ready" ? `Restart to Update to ${what.version}` : `Download Notefinch ${what.version}…`, enabled: !recording, click: useUpdate };
}

// ------------------------------------------------------------------ the student's own Claude or ChatGPT plan

/** Only Notefinch's own page may ask, and only for these two programs. */
const mayAsk = (e, which) => ours(e.senderFrame?.url ?? "") && ["claude", "codex"].includes(which);
ipcMain.handle("ai:status", (e) => (ours(e.senderFrame?.url ?? "") ? status() : null));
ipcMain.handle("ai:models", (e, which) => (mayAsk(e, which) ? models(which) : []));
ipcMain.handle("ai:sign-in", async (e, which) => {
  if (!mayAsk(e, which)) return { error: "Notefinch couldn't start that sign-in." };
  const r = await signInTo(which);
  // They finished in the browser, so bring them back.
  if (r.ok && win) { if (win.isMinimized()) win.restore(); win.show(); app.focus({ steal: true }); }
  return r;
});
ipcMain.handle("ai:cancel-sign-in", (e) => { if (ours(e.senderFrame?.url ?? "")) cancelSignIn(); });
ipcMain.handle("ai:run", async (e, id, which, ask) => {
  if (!mayAsk(e, which) || typeof ask?.system !== "string" || !Array.isArray(ask.messages) || !ask.messages.length) return { error: "Notefinch couldn't ask that." };
  try { return { text: await answer(which, ask, (text) => { if (!e.sender.isDestroyed()) e.sender.send("ai:text", id, text); }) }; }
  catch (err) { return { error: err.message, needs: err.needs }; }
});

function menus() {
  const rec = { label: recording ? "Show the recording" : "Record a lecture", accelerator: SHORTCUT, registerAccelerator: false, click: record };
  tray?.setContextMenu(Menu.buildFromTemplate([rec, { label: "Open Notefinch", click: () => open() }, { type: "separator" }, { label: "Quit", click: () => app.quit() }]));
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: "Notefinch", submenu: [{ role: "about" }, updateItem(), { type: "separator" }, { label: "Sign Out", click: signOut }, { type: "separator" }, { role: "hide" }, { role: "hideOthers" }, { type: "separator" }, { role: "quit" }] },
    { label: "File", submenu: [rec, { label: "New Set", accelerator: "Cmd+N", click: () => { open(); go("/new"); } }, { type: "separator" }, { role: "close" }] },
    { role: "editMenu" },
    { label: "View", submenu: [{ label: "Home", accelerator: "Cmd+Shift+H", click: () => { open(); go("/"); } }, { label: "Back", accelerator: "Cmd+[", click: () => win?.webContents.navigationHistory.goBack() }, { role: "reload" }, { type: "separator" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { role: "togglefullscreen" }] },
    { role: "windowMenu" },
  ]));
}
const go = (p) => { if (win && !recording && ours(win.webContents.getURL())) home(p); };
async function signOut() {
  if (recording) return;
  attempt++;
  inWindow = false;
  await forget();
  await session.fromPartition("persist:notefinch").clearStorageData({ storages: ["cookies"] });
  open();
  local();
}

// ------------------------------------------------------------------ start

if (!app.requestSingleInstanceLock()) app.quit();
app.on("second-instance", () => open());
app.on("activate", () => open());
app.on("before-quit", () => { quitting = true; });
// The menu bar keeps it handy; a quit that got this far is a real one.
app.on("window-all-closed", () => { if (quitting || process.platform !== "darwin") app.quit(); });
app.on("will-quit", () => { globalShortcut.unregisterAll(); stopAll(); });

// Not a top-level await: Electron isn't ready until this file has finished loading.
app.whenReady().then(() => {
  const ses = session.fromPartition("persist:notefinch");
  const ALLOWED = new Set(["media", "display-capture", "clipboard-sanitized-write", "screen-wake-lock", "fullscreen"]);
  ses.setPermissionRequestHandler((_wc, what, done, d) => done(ALLOWED.has(what) && ours(d.requestingUrl ?? "")));
  ses.setPermissionCheckHandler((_wc, what, origin) => ALLOWED.has(what) && ours(origin));
  // "Computer sound": what the Mac is playing. The picture that has to come with it is Notefinch's own window, so this
  // needs the Mac's permission to hear, never to see the screen.
  ses.setDisplayMediaRequestHandler((req, give) => {
    if (!req.frame || !ours(req.securityOrigin)) return give({});
    give({ video: req.frame, audio: "loopback" });
  });
  tray = new Tray(nativeImage.createFromPath(path.join(HERE, "../resources/trayTemplate.png")));
  tray.setToolTip("Notefinch");
  globalShortcut.register(SHORTCUT, record);
  menus();
  open();
  updates.start({ changed: () => { menus(); bar(); }, failed: () => { restarting = quitting = false; open(); } });
});
