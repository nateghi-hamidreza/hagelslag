import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { Account } from "./components/Account";
import { AnswerForm } from "./components/AnswerForm";
import { Segmented } from "./components/Controls";
import { FlashCard, type Exit } from "./components/FlashCard";
import { WORDS_BY_ID } from "./data/words";
import { deckReducer, freshDeck, idsFor, learnedOf, shuffle, type Mode, type TypeFilter } from "./lib/deck";
import type { Direction } from "./lib/check";
import { useCloudSync } from "./lib/useCloudSync";

/** How long the fly-off animation runs before the next card shows (ms). */
const EXIT_MS = 260;

export default function App() {
  const [deck, dispatch] = useReducer(deckReducer, undefined, freshDeck);
  // The card is flipped only while flippedAt matches the current step, so a new card always starts face up.
  const [flippedAt, setFlippedAt] = useState<number | null>(null);
  const flipped = flippedAt === deck.step;
  const toggleFlip = useCallback(() => setFlippedAt((f) => (f === deck.step ? null : deck.step)), [deck.step]);
  const [exit, setExit] = useState<Exit>(null);
  const exiting = useRef(false);

  const sync = useCloudSync(deck, dispatch);

  const word = WORDS_BY_ID[deck.queue[0]];

  /** The card whose typed answer was right: in type mode nothing else counts as learned. */
  const cardId = `${deck.step}-${deck.dir}`;
  const [rightFor, setRightFor] = useState<string | null>(null);
  const canPass = deck.mode === "swipe" || rightFor === cardId;

  const grade = useCallback((ok: boolean) => {
    if (exiting.current || (ok && !canPass)) return;
    exiting.current = true;
    setExit(ok ? "yes" : "no");
    setTimeout(() => {
      dispatch({ type: "grade", ok });
      setExit(null);
      exiting.current = false;
    }, EXIT_MS);
  }, [canPass]);

  const canUndo = Boolean(deck.history?.length);
  const undo = useCallback(() => {
    if (!exiting.current) dispatch({ type: "undo" });
  }, []);

  const reset = () => {
    if (exiting.current) return;
    if (!confirm("Reset all progress? Every learned word, nouns and verbs, goes back into the deck. This can't be undone.")) return;
    dispatch({ type: "reset", queue: shuffle(idsFor(deck.type)) });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).matches("input, textarea")) return;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo();
        return;
      }
      if (!word) return;
      if (e.key === "ArrowRight") grade(true);
      else if (e.key === "ArrowLeft") grade(false);
      else if (e.key === " ") {
        e.preventDefault();
        toggleFlip();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [word, grade, toggleFlip, undo]);

  const known = deck.known.length;
  const missed = deck.missed.length;
  /** Cards still to go this round, the one on screen included. */
  const left = deck.queue.length;
  /** Words of this filter answered right under any filter, out of all its words. */
  const { learned, size } = learnedOf(deck, deck.type);
  const cardKey = `${deck.step}`;

  return (
    <>
      <header>
        <h1>Hagelslag</h1>
        <p className="stats" aria-live="polite">
          {left > 0 && `${left} left · `}{learned} / {size} learned{missed > 0 && ` · ${missed} missed`}
        </p>
      </header>
      <Account status={sync.status} ready={sync.ready} onSignIn={sync.signIn} onSignOut={sync.signOut} />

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
          {/* Counts what is left, since words learned under another filter leave the round without being graded here. */}
          <div className="fill" style={{ width: deck.total ? `${(1 - deck.queue.length / deck.total) * 100}%` : 0 }} />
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
              {size === 0 ? (
                <h2>No words match this filter</h2>
              ) : missed > 0 ? (
                <>
                  <h2>Round done</h2>
                  <p>
                    {known} right, {missed} missed. Next round is just the {missed} missed {missed === 1 ? "word" : "words"}.
                  </p>
                  <button className="primary" onClick={() => dispatch({ type: "nextRound", queue: shuffle(deck.missed) })}>
                    Next round: {missed} missed
                  </button>
                </>
              ) : (
                <>
                  <h2>{deck.round === 1 && deck.total > 0 ? "Perfect round" : "All cleared"}</h2>
                  <p>
                    All {size} words learned. Lekker bezig!
                  </p>
                </>
              )}
              <button onClick={() => dispatch({ type: "newRound", queue: shuffle(idsFor(deck.type)) })}>Start over</button>
            </div>
          )}
        </section>

        {word && deck.mode === "type" && (
          <AnswerForm
            key={cardId}
            word={word}
            dir={deck.dir}
            onChecked={(r) => {
              setFlippedAt(deck.step);
              if (r.ok) setRightFor(cardId);
            }}
            onNext={grade}
          />
        )}

        {word && (
          <>
            <div className="actions">
              <button className="no" onClick={() => grade(false)}>← Again</button>
              {deck.mode === "swipe" && <button onClick={toggleFlip}>Flip</button>}
              <button className="yes" disabled={!canPass} onClick={() => grade(true)}>Got it →</button>
            </div>
            <p className="tip">
              {deck.mode === "swipe"
                ? "Tap the card to flip. Swipe right if you knew it, left to save it for the next round."
                : "Type and press Enter to check, Enter again for the next card. Only an exact answer counts, including de or het."}
            </p>
          </>
        )}

        <div className="extras">
          <button disabled={!canUndo} onClick={undo}>Undo last card</button>
          {/* Until the account's deck has arrived, it would bring the old progress straight back. */}
          <button disabled={sync.status === "loading" || sync.status === "restoring"} onClick={reset}>Reset progress</button>
        </div>
      </main>
    </>
  );
}
