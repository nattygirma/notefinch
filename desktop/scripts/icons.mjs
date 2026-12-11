// Draws the app and menu-bar icons from ../icon.svg. Run with Electron: npm run icons
import { app, BrowserWindow } from "electron";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
const dir = path.resolve(import.meta.dirname, "..");
const svg = fs.readFileSync(path.join(dir, "../icon.svg"), "utf8");
// The menu bar takes a black shape on nothing: the bird alone, its wing cut out.
const bird = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="8 10 50 50"><mask id="m"><rect x="0" y="0" width="64" height="64" fill="#fff"/><path d="M22 36c6 1 12-1 15-6 0 8-6 12-12 12-2 0-3-2-3-6z"/><circle cx="42" cy="25" r="2.6"/></mask><path mask="url(#m)" d="M13 38c0-11 8-19 18-19 4 0 7 1 9 3 2-4 5-6 9-6-1 2-1 4 0 6l5 4-6 2c0 12-8 20-19 20H15l7-6c-6 0-9-2-9-4z"/></svg>`;
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  await win.loadURL("data:text/html,<meta charset=utf-8>");
  async function png(markup, size, inset = 0) {
    const url = await win.webContents.executeJavaScript(`new Promise((ok, no) => { const i = new Image(); i.onload = () => { const c = document.createElement("canvas"); c.width = c.height = ${size}; c.getContext("2d").drawImage(i, ${inset}, ${inset}, ${size - 2 * inset}, ${size - 2 * inset}); ok(c.toDataURL()); }; i.onerror = no; i.src = "data:image/svg+xml;base64," + ${JSON.stringify(Buffer.from(markup.replace("<svg ", '<svg width="1024" height="1024" ')).toString("base64"))}; })`);
    return Buffer.from(url.split(",")[1], "base64");
  }
  const out = path.join(dir, "resources"), set = path.join(out, "icon.iconset");
  fs.mkdirSync(set, { recursive: true });
  for (const n of [16, 32, 128, 256, 512]) for (const k of [1, 2]) fs.writeFileSync(path.join(set, `icon_${n}x${n}${k === 2 ? "@2x" : ""}.png`), await png(svg, n * k, Math.round(n * k * 0.1)));
  execFileSync("iconutil", ["-c", "icns", set, "-o", path.join(out, "icon.icns")]);
  fs.rmSync(set, { recursive: true });
  fs.writeFileSync(path.join(out, "trayTemplate.png"), await png(bird, 18));
  fs.writeFileSync(path.join(out, "trayTemplate@2x.png"), await png(bird, 36));
  app.quit();
}).catch((e) => { console.error(e); app.exit(1); });
