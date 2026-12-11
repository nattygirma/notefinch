// Builds dist/Notefinch-darwin-arm64/Notefinch.app and dist/Notefinch-<version>-arm64.dmg, plus the .zip and updates-arm64.json
// that installed copies update themselves from (src/updates.mjs). All three go on the GitHub release, named v<version>.
// With an Apple "Developer ID Application" certificate in the keychain they're signed with it; without one, the app is
// signed only for this Mac and no .dmg is made. Other people's Macs also want Apple to have checked it: NOTARY_PROFILE
// names the login saved with `xcrun notarytool store-credentials`, and sends the .dmg to Apple.
import { packager } from "@electron/packager";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
const dir = path.resolve(import.meta.dirname, ".."), dist = path.join(dir, "dist"), arch = process.env.ARCH || "arm64";
const { version } = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: "inherit" });
const identity = execFileSync("security", ["find-identity", "-v", "-p", "codesigning"], { encoding: "utf8" }).match(/"(Developer ID Application: [^"]+)"/)?.[1];

const [out] = await packager({
  dir, out: dist, overwrite: true, platform: "darwin", arch,
  name: "Notefinch", appBundleId: "app.appkeep.notefinch", appCategoryType: "public.app-category.education", icon: path.join(dir, "resources/icon.icns"),
  // Electron's and Chromium's licenses have to travel with them, and so do ours.
  extraResource: ["node_modules/electron/dist/LICENSE", "node_modules/electron/dist/LICENSES.chromium.html", "../NOTICE.md"].map((f) => path.join(dir, f)),
  ignore: [/^\/scripts/, /^\/dist/, /^\/node_modules/, /^\/\.gitignore/, /^\/README/],
  extendInfo: {
    NSMicrophoneUsageDescription: "Notefinch listens to your lecture to write it down. The sound stays on this Mac.",
    NSAudioCaptureUsageDescription: "Notefinch listens to what this Mac is playing, like an online class, to write it down. The sound stays on this Mac.",
  },
  ...(identity && { osxSign: { identity, continueOnError: false, optionsForFile: () => ({ hardenedRuntime: true, entitlements: path.join(dir, "resources/entitlements.plist") }) } }),
});
const app = path.join(out, "Notefinch.app");
if (!identity) {
  run("codesign", "--force", "--deep", "--sign", "-", app);
  console.log(`${app}\nSigned only for this Mac: there's no Developer ID certificate in the keychain.`);
  process.exit();
}
run("codesign", "--verify", "--deep", "--strict", app);

const dmg = path.join(dist, `Notefinch-${version}-${arch}.dmg`), box = fs.mkdtempSync(path.join(dist, "dmg-"));
fs.chmodSync(box, 0o755);
run("ditto", app, path.join(box, "Notefinch.app"));
fs.symlinkSync("/Applications", path.join(box, "Applications"));
run("hdiutil", "create", "-quiet", "-ov", "-volname", "Notefinch", "-srcfolder", box, "-fs", "HFS+", "-format", "ULFO", dmg);
fs.rmSync(box, { recursive: true });
run("codesign", "--sign", identity, "--timestamp", dmg);
if (process.env.NOTARY_PROFILE) {
  run("xcrun", "notarytool", "submit", dmg, "--keychain-profile", process.env.NOTARY_PROFILE, "--wait");
  run("xcrun", "stapler", "staple", dmg);
  // Checking the .dmg checked the app inside it, so the app in the .zip can carry the same approval.
  run("xcrun", "stapler", "staple", app);
} else console.log("Not checked by Apple yet, so other Macs will warn about it. Set NOTARY_PROFILE to send it.");

const zip = path.join(dist, `Notefinch-${version}-${arch}.zip`), feed = path.join(dist, `updates-${arch}.json`);
fs.rmSync(zip, { force: true });
run("ditto", "-c", "-k", "--sequesterRsrc", "--keepParent", app, zip);
const url = `https://github.com/nattygirma/notefinch/releases/download/v${version}/${path.basename(zip)}`;
fs.writeFileSync(feed, JSON.stringify({ currentRelease: version, releases: [{ version, updateTo: { version, url, name: `Notefinch ${version}`, notes: "", pub_date: new Date().toISOString() } }] }, null, 2));
console.log([dmg, zip, feed].join("\n"));
