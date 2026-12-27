import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { Word } from "../data/words";
import type { Direction } from "./check";
import { createDeck, type Mode, type Readout, type TypeFilter } from "./deck";
import { createStore, type AccountStatus, type LoadCloud, type Store } from "./store";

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

/** What the learner can do to the deck in this store. */
const actionsOn = ({ dispatch }: Store) => ({
  grade: (id: string, ok: boolean) => dispatch({ type: "grade", id, ok }),
  undo: () => dispatch({ type: "undo" }),
  nextRound: () => dispatch({ type: "nextRound" }),
  startOver: () => dispatch({ type: "startOver" }),
  reset: () => dispatch({ type: "reset" }),
  setDir: (dir: Direction) => dispatch({ type: "setDir", dir }),
  setType: (filter: TypeFilter) => dispatch({ type: "setType", filter }),
  setMode: (mode: Mode) => dispatch({ type: "setMode", mode }),
});

/** The learner's progress through these words, saved to their account while signed in. Both arguments count only on the first render. */
export function useProgress(words: Word[], loadCloud: LoadCloud): Progress {
  const [rules] = useState(() => createDeck(words));
  const [store] = useState(() => createStore(rules, loadCloud));
  const { deck, status, ready } = useSyncExternalStore(store.subscribe, store.getState);
  useEffect(() => store.start(), [store]);
  const actions = useMemo(() => actionsOn(store), [store]);
  const { word, ...counts } = rules.read(deck);

  return {
    ...counts,
    ...actions,
    card: word ? { key: String(deck.step), word } : null,
    settings: { dir: deck.dir, type: deck.type, mode: deck.mode },
    account: { status, ready, signIn: store.signIn, signOut: store.signOut },
    canUndo: Boolean(deck.history?.length),
    canReset: status !== "loading" && status !== "restoring",
  };
}
