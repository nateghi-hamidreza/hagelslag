import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { AnswerForm } from "./components/AnswerForm";
import { Segmented } from "./components/Controls";
import { FlashCard, type Exit } from "./components/FlashCard";
import { WORDS_BY_ID } from "./data/words";
import { deckReducer, idsFor, loadDeck, saveDeck, shuffle, type Mode, type TypeFilter } from "./lib/deck";
import type { Direction } from "./lib/check";

/** How long the fly-off animation runs before the next card shows (ms). */
const EXIT_MS = 260;

export default function App() {
  const [deck, dispatch] = useReducer(deckReducer, undefined, loadDeck);
  // The card is flipped only while flippedAt matches the current step, so a new card always starts face up.
  const [flippedAt, setFlippedAt] = useState<number | null>(null);
  const flipped = flippedAt === deck.step;
  const toggleFlip = useCallback(() => setFlippedAt((f) => (f === deck.step ? null : deck.step)), [deck.step]);
  const [exit, setExit] = useState<Exit>(null);
  const exiting = useRef(false);

  useEffect(() => saveDeck(deck), [deck]);

  const word = WORDS_BY_ID[deck.queue[0]];

  const grade = useCallback((ok: boolean) => {
    if (exiting.current) return;
    exiting.current = true;
    setExit(ok ? "yes" : "no");
    setTimeout(() => {
      dispatch({ type: "grade", ok });
      setExit(null);
      exiting.current = false;
    }, EXIT_MS);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!word || (e.target as HTMLElement).matches("input, textarea")) return;
      if (e.key === "ArrowRight") grade(true);
      else if (e.key === "ArrowLeft") grade(false);
      else if (e.key === " ") {
        e.preventDefault();
        toggleFlip();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [word, grade, toggleFlip]);

  const known = deck.known.length;
  const cardKey = `${deck.step}`;

  return (
    <>
      <header>
        <h1>Hagelslag</h1>
        <p className="stats" aria-live="polite">
          {known} / {deck.total} known{deck.missed.length > 0 && ` · ${deck.missed.length} missed`}
        </p>
      </header>

      <nav className="controls" aria-label="Settings">
        <Segmented<Direction>
          label="Direction"
          value={deck.dir}
          options={[{ value: "en-nl", label: "EN → NL" }, { value: "nl-en", label: "NL → EN" }]}
          onChange={(dir) => dispatch({ type: "setDir", dir })}
        />
        <Segmented<TypeFilter>
          label="Word type"
          value={deck.type}
          options={[{ value: "all", label: "All" }, { value: "n", label: "Nouns" }, { value: "v", label: "Verbs" }]}
          onChange={(filter) => filter !== deck.type && dispatch({ type: "setType", filter, queue: shuffle(idsFor(filter)) })}
        />
        <Segmented<Mode>
          label="Answer mode"
          value={deck.mode}
          options={[{ value: "swipe", label: "Swipe" }, { value: "type", label: "Type" }]}
          onChange={(mode) => dispatch({ type: "setMode", mode })}
        />
      </nav>

      <main>
        <div className="bar">
          <div className="fill" style={{ width: deck.total ? `${(known / deck.total) * 100}%` : 0 }} />
        </div>

        <section className="stage" aria-live="polite">
          {word ? (
            <>
              {deck.queue.length > 1 && <div className="card ghost" aria-hidden="true" />}
              <FlashCard
                key={cardKey}
                word={word}
                dir={deck.dir}
                flipped={flipped}
                exit={exit}
                onFlip={toggleFlip}
                onSwipe={grade}
              />
            </>
          ) : (
            <div className="card done">
              <h2>Round done</h2>
              <p>
                {deck.total === 0
                  ? "No words match this filter."
                  : `You knew all ${deck.total} words` +
                    (deck.missed.length ? `, ${deck.missed.length} after a retry.` : " first time. Lekker bezig!")}
              </p>
              {deck.missed.length > 0 && (
                <button className="primary" onClick={() => dispatch({ type: "newRound", queue: shuffle(deck.missed) })}>
                  Practise the missed ones
                </button>
              )}
              <button onClick={() => dispatch({ type: "newRound", queue: shuffle(idsFor(deck.type)) })}>Start over</button>
            </div>
          )}
        </section>

        {word && deck.mode === "type" && (
          <AnswerForm key={`${cardKey}-${deck.dir}`} word={word} dir={deck.dir} onChecked={() => setFlippedAt(deck.step)} onNext={grade} />
        )}

        {word && (
          <>
            <div className="actions">
              <button className="no" onClick={() => grade(false)}>← Again</button>
              {deck.mode === "swipe" && <button onClick={toggleFlip}>Flip</button>}
              <button className="yes" onClick={() => grade(true)}>Got it →</button>
            </div>
            <p className="tip">
              {deck.mode === "swipe"
                ? "Tap the card to flip. Swipe right if you knew it, left to see it again."
                : "Type and press Enter to check, Enter again for the next card. You can still swipe."}
            </p>
          </>
        )}
      </main>
    </>
  );
}
