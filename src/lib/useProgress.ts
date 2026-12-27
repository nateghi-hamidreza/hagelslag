import { useCallback, useReducer, useState } from "react";
import type { Word } from "../data/words";
import type { Direction } from "./check";
import { createDeck, type Mode, type Readout, type TypeFilter } from "./deck";
import { useCloudSync, type AccountStatus, type LoadCloud } from "./useCloudSync";

export interface Settings {
  dir: Direction;
  type: TypeFilter;
  mode: Mode;
}

/** Everything the screen shows about the learner's progress, and everything it can do to it. */
export interface Progress extends Omit<Readout, "word"> {
  /** The card on screen, or null once the round is over. Its key is new for every card, also when a word comes back. */
  card: { key: string; word: Word } | null;
  settings: Settings;
  account: {
    status: AccountStatus;
    /** Whether signing in is possible yet. */
    ready: boolean;
    signIn: () => void;
    signOut: () => void;
  };
  canUndo: boolean;
  /** False until the account's deck has arrived: it would bring the old progress straight back. */
  canReset: boolean;
  /** Ignored unless `id` is the word on screen. */
  grade: (id: string, ok: boolean) => void;
  undo: () => void;
  nextRound: () => void;
  /** Forgets this filter's words. */
  startOver: () => void;
  /** Forgets every word. */
  reset: () => void;
  setDir: (dir: Direction) => void;
  setType: (filter: TypeFilter) => void;
  setMode: (mode: Mode) => void;
}

/** The learner's progress through these words, saved to their account while signed in. */
export function useProgress(words: Word[], loadCloud: LoadCloud): Progress {
  const [rules] = useState(() => createDeck(words));
  const [deck, dispatch] = useReducer(rules.reducer, undefined, () => rules.fresh());
  const account = useCloudSync(loadCloud, rules, deck, dispatch);
  const { word, ...counts } = rules.read(deck);

  return {
    ...counts,
    card: word ? { key: String(deck.step), word } : null,
    settings: { dir: deck.dir, type: deck.type, mode: deck.mode },
    account,
    canUndo: Boolean(deck.history?.length),
    canReset: account.status !== "loading" && account.status !== "restoring",
    grade: useCallback((id, ok) => dispatch({ type: "grade", id, ok }), []),
    undo: useCallback(() => dispatch({ type: "undo" }), []),
    nextRound: useCallback(() => dispatch({ type: "nextRound" }), []),
    startOver: useCallback(() => dispatch({ type: "startOver" }), []),
    reset: useCallback(() => dispatch({ type: "reset" }), []),
    setDir: useCallback((dir) => dispatch({ type: "setDir", dir }), []),
    setType: useCallback((filter) => dispatch({ type: "setType", filter }), []),
    setMode: useCallback((mode) => dispatch({ type: "setMode", mode }), []),
  };
}
