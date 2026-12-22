import { WORDS, WORDS_BY_ID, type WordType } from "../data/words";
import type { Direction } from "./check";

export type Mode = "swipe" | "type";
export type TypeFilter = "all" | WordType;

/** Where you are in one word-type deck's rounds: kept per filter so switching filters doesn't lose it. */
export interface Progress {
  /** Ids still to go this round; the first one is on screen. */
  queue: string[];
  /** Ids answered right this round. */
  known: string[];
  /** Ids answered wrong this round: they make up the next round. */
  missed: string[];
  /** Cards in this round. */
  total: number;
  /** 1 for a pass through the deck, then 2, 3, ... for each pass through the missed ones. */
  round: number;
}

export interface DeckState extends Progress {
  dir: Direction;
  type: TypeFilter;
  mode: Mode;
  /** Goes up on every grade, so each card mounts fresh. */
  step: number;
  /** Every word answered right, under any filter: shared, so a noun learned under Nouns counts under All too. */
  learned: string[];
  /** Rounds of the filters not on screen, to pick up again when you switch back. */
  parked: Partial<Record<TypeFilter, Progress>>;
}

const progressOf = ({ queue, known, missed, total, round }: DeckState): Progress => ({ queue, known, missed, total, round });

/** Drops ids that no longer exist or that are in `skip`. */
export const keep = (ids: string[] | undefined, skip: string[] = []) => {
  const out = new Set(skip);
  return (ids ?? []).filter((id) => id in WORDS_BY_ID && !out.has(id));
};

export type DeckAction =
  | { type: "grade"; ok: boolean }
  /** Forget what was learned under this filter and start again from round 1 with these cards. */
  | { type: "newRound"; queue: string[] }
  /** Start the next round with this round's missed cards (already shuffled). */
  | { type: "nextRound"; queue: string[] }
  | { type: "setDir"; dir: Direction }
  | { type: "setMode"; mode: Mode }
  /** Switch filter: resume its parked round, or start round 1 with the unlearned cards of `queue` if it has none. */
  | { type: "setType"; filter: TypeFilter; queue: string[] }
  /** Swap in a deck merged with the one saved in the cloud. */
  | { type: "load"; deck: DeckState };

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
  const queue = keep(ids, s.learned);
  return { ...s, queue, known: [], missed: [], total: queue.length, round, step: s.step + 1 };
};

/** How many of this filter's words are learned, out of how many. */
export function learnedOf(s: Pick<DeckState, "learned">, filter: TypeFilter): { learned: number; size: number } {
  const ids = idsFor(filter);
  const learned = new Set(s.learned);
  return { learned: ids.filter((id) => learned.has(id)).length, size: ids.length };
}

export function deckReducer(s: DeckState, a: DeckAction): DeckState {
  switch (a.type) {
    case "grade": {
      const [id, ...rest] = s.queue;
      if (!id) return s;
      // Either way the card leaves this round; missed ones wait for the next round.
      return a.ok
        ? { ...s, queue: rest, known: [...s.known, id], learned: [...s.learned, id], step: s.step + 1 }
        : { ...s, queue: rest, missed: [...s.missed, id], step: s.step + 1 };
    }
    case "newRound": {
      // Other filters' parked rounds were built without these words, so they start afresh too.
      const forget = new Set(idsFor(s.type));
      return startRound({ ...s, learned: s.learned.filter((id) => !forget.has(id)), parked: {} }, a.queue, 1);
    }
    case "nextRound":
      return startRound(s, a.queue, s.round + 1);
    case "setType": {
      if (a.filter === s.type) return s;
      const { [a.filter]: resume, ...others } = s.parked;
      const next: DeckState = { ...s, type: a.filter, parked: { ...others, [s.type]: progressOf(s) } };
      if (!resume) return startRound(next, a.queue, 1);
      // Words learned under another filter since this one was parked drop out of its round.
      return {
        ...next,
        ...resume,
        queue: keep(resume.queue, s.learned),
        known: keep(resume.known),
        missed: keep(resume.missed, s.learned),
        step: s.step + 1,
      };
    }
    case "setDir":
      return { ...s, dir: a.dir };
    case "setMode":
      return { ...s, mode: a.mode };
    case "load":
      return a.deck;
  }
}

// v2: new word list from the A2 Spreken vocabulary; old rounds start fresh.
const STORAGE_KEY = "hagelslag.deck.v2";

const EMPTY: DeckState = {
  dir: "en-nl", type: "all", mode: "swipe", queue: [], known: [], missed: [], total: 0, round: 1, step: 0,
  learned: [], parked: {},
};

/** Round 1 with every word, nothing learned. */
export const freshDeck = (): DeckState => startRound(EMPTY, shuffle(idsFor("all")), 1);

export function loadDeck(): DeckState {
  const fresh = EMPTY;
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Partial<DeckState> | null;
    if (saved && Array.isArray(saved.queue)) {
      const queue = saved.queue.filter((id) => id in WORDS_BY_ID);
      // Saves from before rounds existed could hold a missed card in both lists.
      const missed = (saved.missed ?? []).filter((id) => id in WORDS_BY_ID && !queue.includes(id));
      const parked = saved.parked ?? {};
      const type = saved.type ?? fresh.type;
      const learned = Array.isArray(saved.learned)
        ? keep(saved.learned)
        : learnedBefore([[type, { queue, missed }], ...Object.entries(parked)] as [TypeFilter, Pick<Progress, "queue" | "missed">][]);
      const { deckSize: _, ...rest } = saved as Partial<DeckState> & { deckSize?: number };
      // A word learned under one filter can still sit in another's round in older saves.
      return { ...fresh, ...rest, queue: keep(queue, learned), missed: keep(missed, learned), learned, parked };
    }
  } catch {
    // storage unavailable or corrupt: start fresh
  }
  return freshDeck();
}

/** Saves from before `learned` existed: a filter's words not left in its round were learned. */
function learnedBefore(decks: [TypeFilter, Pick<Progress, "queue" | "missed">][]): string[] {
  const learned = new Set<string>();
  for (const [filter, p] of decks) {
    const left = new Set([...(p.queue ?? []), ...(p.missed ?? [])]);
    for (const id of idsFor(filter)) if (!left.has(id)) learned.add(id);
  }
  return [...learned];
}

export function saveDeck(s: DeckState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    // ignore: progress just won't persist
  }
}
