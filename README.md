# Notefinch

Record a lecture, or add a PDF, a video or photos of your notes. Notefinch turns it into notes, flashcards and quizzes.

![Notes made from a lecture](store/notes.png)

- **Recording is free and private.** Your own device turns the talking into text (Whisper, in the browser), so the sound is never uploaded.
- **Flashcards come back just before you'd forget them**, and before your exam (FSRS, the method Anki uses).
- **Quizzes explain their answers**, and a tutor answers questions from your own material.
- **Learn, match and practice tests**, with cards brought in from Quizlet or Anki if you have them.
- **Listen to it**: notes read aloud, or turned into a short audio lesson, in Gemini's voices.
- **On a Mac**, the app also records what's playing (Zoom, Teams, a video) from the menu bar, and can write with your own Claude or ChatGPT plan through Claude Code or Codex.

## Get it

- **On the web:** Notefinch runs on [AppKeep](https://appkeep.io). The app is free. You pay for hosting, and for the AI you use.
- **On a Mac with Apple silicon:** download the .dmg from [Releases](https://github.com/nattygirma/notefinch/releases/latest). It's a window onto your Notefinch on AppKeep, so you need an account there.

## Work on it

Needs Node 22 or later.

```bash
npm install && npm run dev      # http://localhost:8795, with made-up AI replies and no real charges
npm test                        # unit tests, then the API against a private local server
npm run typecheck
```

- `server/` is the Worker (Hono and D1). Everything belongs to one member: each query is narrowed by `user_id`.
- `web/` is the Vue app. Speech recognition is in `web/src/lib/speech.ts`. The ONNX engine is shipped gzipped because AppKeep's files stop at 25 MB.
- AI runs on `claude-haiku-5-5` unless Settings says otherwise. Its prompts over 100,000 tokens cost five times more per word, so long material is read in parts (`PART` in `server/modules/sets.ts`).
- Cards are scheduled in `server/lib/schedule.ts`.
- `dev/harness.ts` stands in for AppKeep locally and is never published. `POST /_altstack/dev-ai` queues AI replies.
- `desktop/` is the Mac app: see [its README](desktop/README.md).

[MIT](LICENSE). Other people's work in it is listed in [NOTICE.md](NOTICE.md).
