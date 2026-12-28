# Hagelslag

Flashcards for learning Dutch words. React + TypeScript + Vite.

- Swipe right if you knew it, left to see it again (or ← / → keys); tap or Space to flip.
- English → Dutch or Dutch → English; all words, or only the nouns, the verbs or the other words.
- Type mode: type the answer and it gets checked. A word is learned only if you write it exactly like the
  answer, with its article (or "to"), capitals and accents. Text in brackets is optional.
- A word can have a context that tells which sense of the English is meant, shown below the English word. It is optional when you add or edit a word.
- A word can have an example sentence with its English translation, shown on the back of the card. Both are optional when you add or edit a word.
- Undo (or Ctrl/Cmd+Z) takes back a grade, card by card to the start of the round.
- Reset progress forgets every learned word, under every filter, after asking you to confirm. Added, edited and deleted words stay as they are.
- Word list shows and searches every word. Signed in, you can add words there, and edit or delete any word, for yourself only.
  Edit is also below the card while you practise; it opens the whole word, so it shows the answer too. Built-in words you edited or deleted can be restored.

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

Your own word changes are saved there too; without a project they aren't offered.

Words learned or missed on two devices are combined. When both change the same word, the last change to be saved wins. For the settings and the start of each round, the last device to save wins.

To develop without a project, run `npx firebase-tools emulators:start --project demo-hagelslag` and set
`VITE_FIREBASE_EMULATOR=1`, `VITE_FIREBASE_PROJECT_ID=demo-hagelslag` and `VITE_FIREBASE_API_KEY=demo`.

## Layout

- `src/data/words.ts`: the built-in words: 638 verbs and nouns from the *Dutch A2 Spreken Vocabulary* list (DUO A2 inburgering).
  Add words for every learner here; keep each `id` stable, since saved progress and learners' own changes use it.
- `src/lib/check.ts`: answer checking.
- `src/lib/deck.ts`: what a deck holds, and the rules: what is left, missed and learned, and which few fields each action changes.
  [ADR 1](docs/adr/0001-save-marks-not-rounds.md) tells why it holds marks and not rounds, and
  [ADR 2](docs/adr/0002-save-word-changes-in-the-account.md) how it holds the learner's own word changes.
- `src/lib/draft.ts`: turns what is typed in the word form into a word, or tells what is missing.
- `src/lib/useProgress.ts`: the one hook the screen uses: what to show, and what the learner can do.
- `src/lib/store.ts`: holds the deck on screen. Signed in, that is the account's deck as Firestore last showed it, with this page's
  unconfirmed changes on top; an action only writes what it changes.
- `src/lib/cloud.ts`: what an account's document holds and how it is read and written. `firebase.ts` does that with the SDK, `memoryCloud.ts` in the tests.
- `src/lib/legacy.ts`: converts decks saved by earlier versions, on signing in. Their old fields stay in the document as a backup.
- `firestore.rules`: lets each user reach only their own deck.
- `src/components/`: `Account` (sign-in), `FlashCard` (swipe and flip), `AnswerForm`, `WordList`, `WordForm`, `Segmented` controls.
