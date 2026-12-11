# Notefinch for Mac

The web app in a Mac window, plus what a browser can't do:

- records whatever the Mac is playing (Zoom, Teams, a video), with the Mac's permission to hear, never to see the screen
- starts from the menu bar, or with Control-Option-R anywhere
- keeps the Mac awake while it records, and asks before a recording is lost
- can run its AI on the student's own Claude or ChatGPT plan, through Claude Code or Codex on the Mac, and start their sign-in (`src/agents.mjs`)

```bash
npm install
npm run dev        # against `npm run dev` in the folder above
npm run package    # dist/Notefinch-darwin-arm64/Notefinch.app, and the .dmg, .zip and updates-arm64.json beside it
```

Needs macOS 14.2 or later for the computer's sound. To point the packaged app at a local server:
`open -n dist/Notefinch-darwin-arm64/Notefinch.app --env NOTEFINCH_URL=http://localhost:8795`

## Giving it to other people

- `npm run package` signs with the Apple "Developer ID Application" certificate in the keychain. Without one, the app is signed only for the Mac that made it, and there's no .dmg.
- Other Macs warn about it until Apple has checked it. Save a login once with `xcrun notarytool store-credentials notefinch`, then `NOTARY_PROFILE=notefinch npm run package`.
- The Claude and ChatGPT switch runs the Claude Code or Codex that the student installed, and opens its own sign-in page in their browser. Notefinch never sees the password. Anthropic's and OpenAI's terms decide what those plans may be used for: check them before selling something built on this.

## Updates

The app checks GitHub a few seconds after it opens and every four hours. A newer version downloads by itself, then a bar across the top offers Restart or Later; after Later it goes in when the app quits. Nothing appears during a recording. Opened from the .dmg, or where it can't be replaced, the bar offers the download page instead.

So every release, tagged `v<version>`, must carry all three files that `npm run package` makes: `Notefinch-<version>-arm64.dmg`, `Notefinch-<version>-arm64.zip` and `updates-arm64.json`. Without the last two nobody is offered it. They all have to be signed with the same certificate, or installed copies refuse the update. To try one out, set `NOTEFINCH_UPDATES` to the address of another `updates-arm64.json`.

## Signing in

Google won't sign people in inside an app's window, so the app shows a code and the student approves it on AppKeep in their browser (`src/signin.mjs`). AppKeep knows the app as `notefinch` in `platform/src/desktop/index.ts`: that sign-in can open Notefinch and nothing else. An AppKeep that doesn't know it gets the email and password page in the window instead.
