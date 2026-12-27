# Hagelslag

Flashcards for learning Dutch nouns and verbs. React + TypeScript + Vite.

- Swipe right if you knew it, left to see it again (or ← / → keys); tap or Space to flip.
- English → Dutch or Dutch → English; all words, nouns only, or verbs only.
- Type mode: type the answer and it gets checked. A word is learned only if you write it exactly like the
  answer, with its article (or "to"), capitals and accents. Text in brackets is optional.
- Undo last card (or Ctrl/Cmd+Z) takes back a grade, card by card to the start of the round.
- Reset progress forgets every learned word, for nouns and verbs, after asking you to confirm.

## Run

```bash
npm install
npm run dev
```

`npm test` runs the tests (`src/App.test.tsx` uses the screen as a learner would), `npm run typecheck` the type
checker, `npm run build` a production build into `dist/`.

## Saving progress (optional)

Progress is saved only to your Google account, through a Firebase project; the free Spark plan is enough.
Nothing is saved in the browser: signed out, or without a project (which hides the sign-in button),
progress is gone when the page closes.

1. Create a project at <https://console.firebase.google.com> and add a web app to it.
2. Authentication > Sign-in method: enable Google. Under Settings > Authorized domains, add your production domain.
3. Firestore Database: create a database in production mode, then paste `firestore.rules` into its Rules tab and publish.
4. Copy `.env.example` to `.env.local` and fill in the web app's config. Add the same variables to the
   Vercel project and redeploy.

Words learned or missed on two devices are combined. For the settings and the start of each round, the last device to save wins.

To develop without a project, run `npx firebase-tools emulators:start --project demo-hagelslag` and set
`VITE_FIREBASE_EMULATOR=1`, `VITE_FIREBASE_PROJECT_ID=demo-hagelslag` and `VITE_FIREBASE_API_KEY=demo`.

## Layout

- `src/data/words.ts`: the word list: 638 verbs and nouns from the *Dutch A2 Spreken Vocabulary* list (DUO A2 inburgering), grouped by topic.
  Add words here; keep each `id` stable, since saved progress uses it.
- `src/lib/check.ts`: answer checking.
- `src/lib/deck.ts`: what a deck holds, and the rules: what is left, missed and learned, and which few fields each action changes.
  [ADR 1](docs/adr/0001-save-marks-not-rounds.md) tells why it holds marks and not rounds.
- `src/lib/useProgress.ts`: the one hook the screen uses: what to show, and what the learner can do.
- `src/lib/store.ts`: holds the deck on screen. Signed in, that is the account's deck as Firestore last showed it, with this page's
  unconfirmed changes on top; an action only writes what it changes.
- `src/lib/cloud.ts`: what an account's document holds and how it is read and written. `firebase.ts` does that with the SDK, `memoryCloud.ts` in the tests.
- `src/lib/legacy.ts`: converts decks saved by earlier versions, on signing in. Their old fields stay in the document as a backup.
- `firestore.rules`: lets each user reach only their own deck.
- `src/components/`: `Account` (sign-in), `FlashCard` (swipe and flip), `AnswerForm`, `Segmented` controls.
