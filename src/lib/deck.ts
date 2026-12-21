import { WORDS, WORDS_BY_ID, type WordType } from "../data/words";
import type { Direction } from "./check";

export type Mode = "swipe" | "type";
export type TypeFilter = "all" | WordType;

export interface DeckState {
  dir: Direction;
  type: TypeFilter;
  mode: Mode;
  /** Ids still to go this round; the first one is on screen. */
  queue: string[];
  /** Ids answered right this round. */
  known: string[];
  /** Ids answered wrong this round: they make up the next round. */
  missed: string[];
  /** Cards in this round. */
  total: number;
  /** 1 for a pass through the whole deck, then 2, 3, ... for each pass through the missed ones. */
  round: number;
  /** Cards in round 1, to show how far you are overall. */
  deckSize: number;
  /** Goes up on every grade, so each card mounts fresh. */
  step: number;
}

export type DeckAction =
  | { type: "grade"; ok: boolean }
  /** Start again from round 1 with these cards. */
  | { type: "newRound"; queue: string[] }
  /** Start the next round with this round's missed cards (already shuffled). */
  | { type: "nextRound"; queue: string[] }
  | { type: "setDir"; dir: Direction }
  | { type: "setMode"; mode: Mode }
  | { type: "setType"; filter: TypeFilter; queue: string[] };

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

const startRound = (s: DeckState, ids: string[], round: number): DeckState => {
  const queue = ids.filter((id) => id in WORDS_BY_ID);
  return {
    ...s,
    queue,
    known: [],
    missed: [],
    total: queue.length,
    round,
    deckSize: round === 1 ? queue.length : s.deckSize,
    step: s.step + 1,
  };
};

export function deckReducer(s: DeckState, a: DeckAction): DeckState {
  switch (a.type) {
    case "grade": {
      const [id, ...rest] = s.queue;
      if (!id) return s;
      // Either way the card leaves this round; missed ones wait for the next round.
      return a.ok
        ? { ...s, queue: rest, known: [...s.known, id], step: s.step + 1 }
        : { ...s, queue: rest, missed: [...s.missed, id], step: s.step + 1 };
    }
    case "newRound":
      return startRound(s, a.queue, 1);
    case "nextRound":
      return startRound(s, a.queue, s.round + 1);
    case "setType":
      return startRound({ ...s, type: a.filter }, a.queue, 1);
    case "setDir":
      return { ...s, dir: a.dir };
    case "setMode":
      return { ...s, mode: a.mode };
  }
}

// v2: new word list from the A2 Spreken vocabulary; old rounds start fresh.
const STORAGE_KEY = "hagelslag.deck.v2";

export function loadDeck(): DeckState {
  const fresh: DeckState = {
    dir: "en-nl", type: "all", mode: "swipe", queue: [], known: [], missed: [], total: 0, round: 1, deckSize: 0, step: 0,
  };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Partial<DeckState> | null;
    if (saved && Array.isArray(saved.queue)) {
      const queue = saved.queue.filter((id) => id in WORDS_BY_ID);
      // Saves from before rounds existed could hold a missed card in both lists.
      const missed = (saved.missed ?? []).filter((id) => id in WORDS_BY_ID && !queue.includes(id));
      return { ...fresh, deckSize: saved.total ?? 0, ...saved, queue, missed };
    }
  } catch {
    // storage unavailable or corrupt: start fresh
  }
  return startRound(fresh, shuffle(idsFor("all")), 1);
}

export function saveDeck(s: DeckState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    // ignore: progress just won't persist
  }
}
