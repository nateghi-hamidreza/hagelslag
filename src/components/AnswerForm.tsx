import { useEffect, useRef, type FormEvent } from "react";
import type { CheckResult, Direction } from "../lib/check";

interface Props {
  dir: Direction;
  guess: string;
  /** Null until the answer is checked. */
  result: CheckResult | null;
  onGuess: (guess: string) => void;
  onCheck: () => void;
  onNext: (ok: boolean) => void;
}

/** Remount it (via key) for each new card to focus it. */
export function AnswerForm({ dir, guess, result, onGuess, onCheck, onNext }: Props) {
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => input.current?.focus(), []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (result) onNext(result.ok);
    else onCheck();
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
          onChange={(e) => onGuess(e.target.value)}
        />
        <button className="primary" type="submit">{result ? "Next" : "Check"}</button>
      </div>
      <p className={`feedback ${result?.level ?? ""}`} role="status">{result?.msg ?? ""}</p>
    </form>
  );
}
