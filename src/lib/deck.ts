import { WORDS, WORDS_BY_ID, type WordType } from "../data/words";
import type { Direction } from "./check";

export type Mode = "swipe" | "type";
export type TypeFilter = "all" | WordType;

export interface DeckState {
  dir: Direction;
  type: TypeFilter;
  mode: Mode;
  /** Ids still to go; the first one is on screen. */
  queue: string[];
  known: string[];
  /** Ids answered wrong at least once this round. */
  missed: string[];
  total: number;
  /** Goes up on every grade, so the card remounts even when the same word comes back. */
  step: number;
}

export type DeckAction =
  | { type: "grade"; ok: boolean }
  | { type: "newRound"; queue: string[] }
  | { type: "setDir"; dir: Direction }
  | { type: "setMode"; mode: Mode }
  | { type: "setType"; filter: TypeFilter; queue: string[] };

/** A missed card comes back after this many other cards. */
export const RETRY_GAP = 3;

export function shuffle<T>(items: T[]): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const idsFor = (filter: TypeFilter): string[] =>
  WORDS.filter((w) => filter === "all" || w.t === filter).map((w) => w.id);

const round = (s: DeckState, ids: string[]): DeckState => {
  const queue = ids.filter((id) => id in WORDS_BY_ID);
  return { ...s, queue, known: [], missed: [], total: queue.length, step: s.step + 1 };
};

export function deckReducer(s: DeckState, a: DeckAction): DeckState {
  switch (a.type) {
    case "grade": {
      const [id, ...rest] = s.queue;
      if (!id) return s;
      if (a.ok) return { ...s, queue: rest, known: [...s.known, id], step: s.step + 1 };
      const queue = [...rest];
      queue.splice(Math.min(RETRY_GAP, queue.length), 0, id);
      const missed = s.missed.includes(id) ? s.missed : [...s.missed, id];
      return { ...s, queue, missed, step: s.step + 1 };
    }
    case "newRound":
      return round(s, a.queue);
    case "setType":
      return round({ ...s, type: a.filter }, a.queue);
    case "setDir":
      return { ...s, dir: a.dir };
    case "setMode":
      return { ...s, mode: a.mode };
  }
}

// v2: new word list from the A2 Spreken vocabulary; old rounds start fresh.
const STORAGE_KEY = "hagelslag.deck.v2";

export function loadDeck(): DeckState {
  const fresh: DeckState = { dir: "en-nl", type: "all", mode: "swipe", queue: [], known: [], missed: [], total: 0, step: 0 };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Partial<DeckState> | null;
    if (saved && Array.isArray(saved.queue)) {
      return { ...fresh, ...saved, queue: saved.queue.filter((id) => id in WORDS_BY_ID) };
    }
  } catch {
    // storage unavailable or corrupt: start fresh
  }
  return round(fresh, shuffle(idsFor("all")));
}

export function saveDeck(s: DeckState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    // ignore: progress just won't persist
  }
}
