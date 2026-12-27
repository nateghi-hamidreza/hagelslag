import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { Word, WordContent } from "../data/words";
import type { Direction } from "./check";
import { createRules, type Clash, type Mode, type Origin, type Readout, type Rules, type Settings, type TypeFilter } from "./deck";
import { createStore, type AccountStatus, type LoadCloud, type Store } from "./store";

/** What the learner can do to the words. Saving and restoring return the word that stands in the way, if one does. */
export interface WordChanges {
  /** Edits the word with this id, or adds one. */
  save: (entry: WordContent, id?: string) => Clash | null;
  remove: (id: string) => void;
  /** Brings back the original of an edited or deleted word. */
  restore: (id: string) => Clash | null;
}

/** Everything the screen shows about the learner's progress, and everything it can do to it. */
export interface Progress extends Omit<Readout, "word"> {
  /** The card on screen, or null once the round is over. Its key is new for every card, also when a word comes back. */
  card: { key: string; word: Word } | null;
  /** Every word to practise, under any filter. */
  words: Word[];
  /** The originals of the deleted words. */
  deletedWords: Word[];
  originOf: (id: string) => Origin;
  /** Null unless they would be saved: signed in, with the account's deck here and sync working. */
  changes: WordChanges | null;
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

const changesOn = ({ dispatch, getState }: Store, rules: Rules): WordChanges => {
  const clash = (id: string, entry?: WordContent) => rules.clash(getState().page.deck, id, entry);
  return {
    save(entry, id = crypto.randomUUID()) {
      const found = clash(id, entry);
      if (!found) dispatch({ type: "saveWord", id, entry });
      return found;
    },
    remove: (id) => dispatch({ type: "deleteWord", id }),
    restore(id) {
      const found = clash(id);
      if (!found) dispatch({ type: "restoreWord", id });
      return found;
    },
  };
};

/** The learner's progress through these words, saved to their account while signed in. Both arguments count only on the first render. */
export function useProgress(builtIn: Word[], loadCloud: LoadCloud): Progress {
  const [rules] = useState(() => createRules(builtIn));
  const [store] = useState(() => createStore(rules, loadCloud));
  const { page, status, ready } = useSyncExternalStore(store.subscribe, store.getState);
  useEffect(() => store.start(), [store]);
  const actions = useMemo(() => actionsOn(store), [store]);
  const changes = useMemo(() => changesOn(store, rules), [store, rules]);
  const { word, ...counts } = rules.read(page.deck);
  const { words, deleted } = rules.wordsIn(page.deck);

  return {
    ...counts,
    ...actions,
    card: word ? { key: String(page.step), word } : null,
    words,
    deletedWords: deleted,
    originOf: (id) => rules.originOf(page.deck, id),
    changes: status === "syncing" || status === "synced" ? changes : null,
    settings: page.deck.settings,
    account: { status, ready, signIn: store.signIn, signOut: store.signOut },
    canUndo: page.history.length > 0,
    canReset: status !== "loading" && status !== "restoring",
  };
}
