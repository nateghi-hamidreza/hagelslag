import { useEffect, useRef, useState, type FormEvent } from "react";
import { WORDS, type Word } from "../data/words";
import { checkAnswer, sameMeaning, type CheckResult, type Direction } from "../lib/check";

interface Props {
  word: Word;
  dir: Direction;
  onChecked: (result: CheckResult) => void;
  onNext: (ok: boolean) => void;
}

/** Remount it (via key) for each new card to clear the guess. */
export function AnswerForm({ word, dir, onChecked, onNext }: Props) {
  const [guess, setGuess] = useState("");
  const [result, setResult] = useState<CheckResult | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => input.current?.focus(), []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (result) return onNext(result.ok);
    const r = checkAnswer(guess, word, dir, sameMeaning(word, WORDS));
    setResult(r);
    onChecked(r);
  };

  return (
    <form className="answer" autoComplete="off" onSubmit={submit}>
      <label htmlFor="guess">Type the {dir === "en-nl" ? "Dutch" : "English"} word</label>
      <div className="row">
        <input
          id="guess"
          ref={input}
          type="text"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="your answer"
          value={guess}
          onChange={(e) => setGuess(e.target.value)}
        />
        <button className="primary" type="submit">{result ? "Next" : "Check"}</button>
      </div>
      <p className={`feedback ${result?.level ?? ""}`} role="status">{result?.msg ?? ""}</p>
    </form>
  );
}
