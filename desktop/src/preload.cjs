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
      run: (which, ask, onText) => {
        const id = ++asked, hear = (_e, i, text) => { if (i === id) onText(text); };
        ipcRenderer.on("ai:text", hear);
        return ipcRenderer.invoke("ai:run", id, which, ask).finally(() => ipcRenderer.removeListener("ai:text", hear));
      },
    },
  });
}
