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
  /** This round's grades that can still be undone, oldest first. Lives only in this page, not in the cloud. */
  history?: { id: string; ok: boolean; parked: DeckState["parked"] }[];
}

const progressOf = ({ queue, known, missed, total, round }: DeckState): Progress => ({ queue, known, missed, total, round });

/** Drops ids that no longer exist or that are in `skip`. */
export const keep = (ids: string[] | undefined, skip: string[] = []) => {
  const out = new Set(skip);
  return (ids ?? []).filter((id) => id in WORDS_BY_ID && !out.has(id));
};

export type DeckAction =
  | { type: "grade"; ok: boolean }
  /** Take back the last grade: the card returns to the top, and is no longer learned if it was. */
  | { type: "undo" }
  /** Forget everything learned, under every filter, and start round 1 with these cards. */
  | { type: "reset"; queue: string[] }
  /** Forget what was learned under this filter and start again from round 1 with these cards. */
  | { type: "newRound"; queue: string[] }
  /** Start the next round with this round's missed cards (already shuffled). */
  | { type: "nextRound"; queue: string[] }
  | { type: "setDir"; dir: Direction }
  | { type: "setMode"; mode: Mode }
  /** Switch filter: resume its parked round, or start round 1 with the cards of `queue` not yet learned or missed if it has none. */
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
  return { ...s, queue, known: [], missed: [], total: queue.length, round, step: s.step + 1, history: [] };
};

/** Moves a missed word out of the parked rounds still to show it, so it waits for the next round there too. */
const missInParked = (parked: DeckState["parked"], id: string): DeckState["parked"] => {
  const out = { ...parked };
  for (const filter of Object.keys(out) as TypeFilter[]) {
    const p = out[filter]!;
    if (p.queue.includes(id)) out[filter] = { ...p, queue: p.queue.filter((q) => q !== id), missed: [...p.missed, id] };
  }
  return out;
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
      const next = { ...s, queue: rest, step: s.step + 1, history: [...(s.history ?? []), { id, ok: a.ok, parked: s.parked }] };
      return a.ok
        ? { ...next, known: [...s.known, id], learned: [...s.learned, id] }
        : { ...next, missed: [...s.missed, id], parked: missInParked(s.parked, id) };
    }
    case "undo": {
      const last = s.history?.at(-1);
      if (!last) return s;
      const others = (ids: string[]) => ids.filter((id) => id !== last.id);
      return {
        ...s,
        queue: [last.id, ...s.queue],
        known: others(s.known),
        missed: others(s.missed),
        learned: last.ok ? others(s.learned) : s.learned,
        parked: last.parked,
        step: s.step + 1,
        history: s.history!.slice(0, -1),
      };
    }
    case "reset":
      return startRound({ ...s, learned: [], parked: {} }, a.queue, 1);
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
      const round = resume ?? progressOf(startRound(next, a.queue, 1));
      // Words missed under another filter wait for the next round here too, unless this filter is already a round ahead.
      // Checked on every switch, not only when grading: progress saved by older versions can lack those misses.
      const missedElsewhere = new Set(
        Object.values(next.parked).filter((p) => p.round >= round.round).flatMap((p) => p.missed),
      );
      // Words learned under another filter since this one was parked drop out of its round.
      const queue = keep(round.queue, s.learned);
      const missed = keep(round.missed, s.learned);
      return {
        ...next,
        ...round,
        queue: queue.filter((id) => !missedElsewhere.has(id)),
        known: keep(round.known),
        missed: [...missed, ...queue.filter((id) => missedElsewhere.has(id))],
        step: s.step + 1,
        history: [],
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

const EMPTY: DeckState = {
  dir: "en-nl", type: "all", mode: "swipe", queue: [], known: [], missed: [], total: 0, round: 1, step: 0,
  learned: [], parked: {},
};

/** Round 1 with every word, nothing learned. */
export const freshDeck = (): DeckState => startRound(EMPTY, shuffle(idsFor("all")), 1);
