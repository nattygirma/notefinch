// What the web app can ask the Mac for. Sign-in pages and other sites loaded in the window get nothing.
const { contextBridge, ipcRenderer } = require("electron");

let asked = 0;
const app = process.argv.find((a) => a.startsWith("--notefinch-app="))?.split("=")[1];
if (location.origin === app) {
  contextBridge.exposeInMainWorld("notefinch", {
    systemAudio: true,
    recording: (on) => ipcRenderer.send("recording", !!on),
    onToggle: (fn) => ipcRenderer.on("record", () => fn()),
    ai: {
      status: () => ipcRenderer.invoke("ai:status"),
      signIn: (which) => ipcRenderer.invoke("ai:sign-in", which),
      cancelSignIn: () => ipcRenderer.invoke("ai:cancel-sign-in"),
      models: (which) => ipcRenderer.invoke("ai:models", which),
      run: (which, ask, onText) => {
        const id = ++asked, hear = (_e, i, text) => { if (i === id) onText(text); };
        ipcRenderer.on("ai:text", hear);
        return ipcRenderer.invoke("ai:run", id, which, ask).finally(() => ipcRenderer.removeListener("ai:text", hear));
      },
    },
  });
}

// "Notefinch 0.2 is ready", across the top of whatever the window is showing. It belongs to the app, so the page can't
// read it or press it.
const LOOK = `
  :host { all: initial; position: fixed; inset: 0 0 auto 0; height: 38px; z-index: 2147483647; -webkit-app-region: drag; user-select: none; color-scheme: light dark; }
  div { box-sizing: border-box; height: 100%; display: flex; align-items: center; justify-content: center; gap: 6px; padding: 0 14px 0 84px; border-bottom: 1px solid #e4e3e9; background: #f5f5f8; color: #1c1b22; font: 500 13px/1 -apple-system, system-ui, sans-serif; }
  span { margin-right: 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  button { all: unset; flex: none; padding: 6px 11px; border-radius: 8px; font-weight: 600; cursor: default; -webkit-app-region: no-drag; }
  button:first-of-type { background: #ffd23f; color: #1c1b22; }
  button:last-of-type { color: #65636f; font-weight: 500; }
  button:hover { filter: brightness(.95); }
  button:last-of-type:hover { background: #8883; }
  button:focus-visible { outline: 2px solid #8a6d00; outline-offset: 1px; }
  @media (prefers-color-scheme: dark) { div { background: #211f28; color: #f1f0f5; border-color: #33313c; } button:last-of-type { color: #a5a3b0; } button:focus-visible { outline-color: #ffd23f; } }`;
let host;
ipcRenderer.on("update", (_e, what) => {
  host?.remove();
  host = null;
  if (!what) return;
  const sheet = new CSSStyleSheet(), box = document.createElement("div"), words = document.createElement("span");
  host = document.createElement("div");
  const root = host.attachShadow({ mode: "closed" });
  sheet.replaceSync(LOOK);
  root.adoptedStyleSheets = [sheet];
  box.setAttribute("role", "status");
  words.textContent = `Notefinch ${what.version} is ${what.state === "ready" ? "ready" : "out"}`;
  box.append(words);
  for (const [name, does] of [[what.state === "ready" ? "Restart" : "Download", "use"], ["Later", "later"]]) {
    const b = document.createElement("button");
    b.type = "button"; b.tabIndex = 0; b.textContent = name;
    b.addEventListener("click", (e) => { if (e.isTrusted) ipcRenderer.send("update", does); });
    box.append(b);
  }
  root.append(box);
  document.documentElement.append(host);
});
