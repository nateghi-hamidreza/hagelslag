# Hagelslag

Flashcards for learning Dutch nouns and verbs. React + TypeScript + Vite.

- Swipe right if you knew it, left to see it again (or ← / → keys); tap or Space to flip.
- English → Dutch or Dutch → English; all words, nouns only, or verbs only.
- Type mode: type the answer and it gets checked. Forgives case, accents, a one-letter typo,
  and a missing "to"/"the"; a noun without its article counts with a reminder, a wrong article doesn't.

## Run

```bash
npm install
npm run dev
```

`npm test` runs the tests, `npm run typecheck` the type checker, `npm run build` a production build into `dist/`.

## Layout

- `src/data/words.ts`: the word list: 638 verbs and nouns from the *Dutch A2 Spreken Vocabulary* list (DUO A2 inburgering), grouped by topic.
  Add words here; keep each `id` stable, since saved progress uses it.
- `src/lib/check.ts`: answer checking.
- `src/lib/deck.ts`: deck state (reducer) and saving to localStorage.
- `src/components/`: `FlashCard` (swipe and flip), `AnswerForm`, `Segmented` controls.
