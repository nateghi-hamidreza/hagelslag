import { useCallback, useEffect, useRef, useState } from "react";
import { Account } from "./components/Account";
import { AnswerForm } from "./components/AnswerForm";
import { Segmented } from "./components/Controls";
import { FlashCard } from "./components/FlashCard";
import type { Word } from "./data/words";
import type { Direction } from "./lib/check";
import type { Mode, TypeFilter } from "./lib/deck";
import type { LoadCloud } from "./lib/useCloudSync";
import { useProgress } from "./lib/useProgress";

/** How long the fly-off animation runs before the next card shows (ms). */
const EXIT_MS = 260;

interface Props {
  words: Word[];
  loadCloud: LoadCloud;
}

export default function App({ words, loadCloud }: Props) {
  const {
    card, left, right, missed, learned, size, progress, ended, settings, account, canUndo, canReset,
    grade: saveGrade, undo: undoGrade, reset: resetAll, nextRound, startOver, setDir, setType, setMode,
  } = useProgress(words, loadCloud);
  /** Words the next round will hold. */
  const toLearn = size - learned;
  const cardKey = card?.key ?? null;
  const wordId = card?.word.id;

  // Each of these holds the key of the card it is about, so nothing carries over to the next card.
  const [flippedKey, setFlippedKey] = useState<string | null>(null);
  const [exit, setExit] = useState<{ key: string; ok: boolean } | null>(null);
  /** The card and direction whose typed answer was right: in type mode nothing else counts as learned. */
  const [rightFor, setRightFor] = useState<string | null>(null);

  const flipped = cardKey !== null && flippedKey === cardKey;
  const toggleFlip = useCallback(() => setFlippedKey((k) => (k === cardKey ? null : cardKey)), [cardKey]);
  const answerKey = `${cardKey}-${settings.dir}`;
  const canPass = settings.mode === "swipe" || rightFor === answerKey;

  /** True while a card flies off: until it is graded, nothing else can be graded, undone or reset. */
  const exiting = useRef(false);

  const grade = useCallback((ok: boolean) => {
    if (!wordId || !cardKey || exiting.current || (ok && !canPass)) return;
    exiting.current = true;
    setExit({ key: cardKey, ok });
    setTimeout(() => {
      saveGrade(wordId, ok);
      exiting.current = false;
    }, EXIT_MS);
  }, [canPass, cardKey, saveGrade, wordId]);

  const undo = useCallback(() => {
    if (!exiting.current) undoGrade();
  }, [undoGrade]);

  const reset = () => {
    if (exiting.current) return;
    if (!confirm("Reset all progress? Every learned word, nouns and verbs, goes back into the deck. This can't be undone.")) return;
    resetAll();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).matches("input, textarea")) return;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo();
        return;
      }
      if (!cardKey) return;
      if (e.key === "ArrowRight") grade(true);
      else if (e.key === "ArrowLeft") grade(false);
      else if (e.key === " ") {
        e.preventDefault();
        toggleFlip();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [cardKey, grade, toggleFlip, undo]);

  return (
    <>
      <header>
        <h1>Hagelslag</h1>
        <p className="stats" aria-live="polite">
          {left > 0 && `${left} left · `}{learned} / {size} learned{missed > 0 && ` · ${missed} missed`}
        </p>
      </header>
      <Account status={account.status} ready={account.ready} onSignIn={account.signIn} onSignOut={account.signOut} />

      <nav className="controls" aria-label="Settings">
        <Segmented<Direction>
          label="Direction"
          value={settings.dir}
          options={[{ value: "en-nl", label: "EN → NL" }, { value: "nl-en", label: "NL → EN" }]}
          onChange={setDir}
        />
        <Segmented<TypeFilter>
          label="Word type"
          value={settings.type}
          options={[{ value: "all", label: "All" }, { value: "n", label: "Nouns" }, { value: "v", label: "Verbs" }]}
          onChange={setType}
        />
        <Segmented<Mode>
          label="Answer mode"
          value={settings.mode}
          options={[{ value: "swipe", label: "Swipe" }, { value: "type", label: "Type" }]}
          onChange={setMode}
        />
      </nav>

      <main>
        <div className="bar">
          <div className="fill" style={{ width: `${progress * 100}%` }} />
        </div>

        <section className="stage" aria-live="polite">
          {card ? (
            <>
              {left > 1 && <div className="card ghost" aria-hidden="true" />}
              <FlashCard
                key={card.key}
                word={card.word}
                dir={settings.dir}
                flipped={flipped}
                exit={exit?.key !== card.key ? null : exit.ok ? "yes" : "no"}
                onFlip={toggleFlip}
                onSwipe={grade}
              />
            </>
          ) : (
            <div className="card done">
              {size === 0 ? (
                <h2>No words match this filter</h2>
              ) : ended === "more" ? (
                <>
                  <h2>Round done</h2>
                  <p>
                    {right} right, {missed} missed.{" "}
                    {toLearn === missed
                      ? `Next round is just the ${missed} missed ${missed === 1 ? "word" : "words"}.`
                      : `Next round has the ${toLearn} ${toLearn === 1 ? "word" : "words"} still to learn.`}
                  </p>
                  <button className="primary" onClick={nextRound}>
                    Next round: {toLearn} {toLearn === missed ? "missed" : "to learn"}
                  </button>
                </>
              ) : (
                <>
                  <h2>{ended === "perfect" ? "Perfect round" : "All cleared"}</h2>
                  <p>
                    All {size} words learned. Lekker bezig!
                  </p>
                </>
              )}
              <button onClick={startOver}>Start over</button>
            </div>
          )}
        </section>

        {card && settings.mode === "type" && (
          <AnswerForm
            key={answerKey}
            word={card.word}
            dir={settings.dir}
            onChecked={(r) => {
              setFlippedKey(card.key);
              if (r.ok) setRightFor(answerKey);
            }}
            onNext={grade}
          />
        )}

        {card && (
          <>
            <div className="actions">
              <button className="no" onClick={() => grade(false)}>← Again</button>
              {settings.mode === "swipe" && <button onClick={toggleFlip}>Flip</button>}
              <button className="yes" disabled={!canPass} onClick={() => grade(true)}>Got it →</button>
            </div>
            <p className="tip">
              {settings.mode === "swipe"
                ? "Tap the card to flip. Swipe right if you knew it, left to save it for the next round."
                : "Type and press Enter to check, Enter again for the next card. Only an exact answer counts, including de or het."}
            </p>
          </>
        )}

        <div className="extras">
          <button disabled={!canUndo} onClick={undo}>Undo last card</button>
          <button disabled={!canReset} onClick={reset}>Reset progress</button>
        </div>
      </main>
    </>
  );
}
