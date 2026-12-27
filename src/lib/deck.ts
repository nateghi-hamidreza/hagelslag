import type { Word, WordType } from "../data/words";
import type { Direction } from "./check";

export type Mode = "swipe" | "type";
export type TypeFilter = "all" | WordType;

/** Where you are in one filter's rounds: kept per filter so switching filters doesn't lose it. */
export interface Round {
  /** Ids still to go this round; the first one is on screen. */
  queue: string[];
  /** Ids answered right this round. */
  known: string[];
  /** Missed ids, held for the next round. */
  missed: string[];
  /** Cards in this round. */
  total: number;
  /** 1 for the first pass, then 2, 3, ... Counts one filter's rounds, so never compare it between filters. */
  round: number;
}

/** No round in here, on screen or parked, holds a learned word in its queue or missed cards. */
export interface DeckState extends Round {
  dir: Direction;
  type: TypeFilter;
  mode: Mode;
  /** Goes up on every grade, so each card mounts fresh. */
  step: number;
  /** Every word answered right, under any filter: shared, so a noun learned under Nouns counts under All too. */
  learned: string[];
  /** Rounds of the filters not on screen, to pick up again when you switch back. */
  parked: Partial<Record<TypeFilter, Round>>;
  /** Decides the next shuffle, so the reducer stays pure. Lives only in this page, not in the cloud. */
  seed: number;
  /** This round's grades that can still be undone, oldest first. Lives only in this page, not in the cloud. */
  history?: { id: string; ok: boolean; parked: DeckState["parked"] }[];
}

export type DeckAction =
  /** Ignored unless `id` is the word on screen, so a late grade can't land on another card. */
  | { type: "grade"; id: string; ok: boolean }
  /** Take back the last grade: the card returns to the top, and is no longer learned if it was. */
  | { type: "undo" }
  /** Forget everything learned, under every filter. */
  | { type: "reset" }
  /** Forget what was learned under this filter; filters that share no words with it keep their place. */
  | { type: "startOver" }
  /** Start a round with every word of this filter that isn't learned yet. */
  | { type: "nextRound" }
  | { type: "setDir"; dir: Direction }
  | { type: "setMode"; mode: Mode }
  /** Switch filter: resume its parked round, or start round 1 if it has none. */
  | { type: "setType"; filter: TypeFilter }
  /** Swap in a deck merged with the one saved in the cloud. */
  | { type: "load"; deck: DeckState };

/** The part of a deck that says where you are: everything saved to the account except the learned words. */
export type Position = Omit<DeckState, "learned" | "step" | "seed" | "history">;

/** What to show about the current round. */
export interface Readout {
  /** The word on screen, if the round isn't over. */
  word: Word | undefined;
  left: number;
  /** Answered right this round. */
  right: number;
  missed: number;
  /** Words of this filter learned under any filter, out of all its words. */
  learned: number;
  size: number;
  /** How much of the round is behind you, from 0 to 1. */
  progress: number;
  /** How the round ended, or null while cards are left. "more" means there are words for another round. */
  ended: "more" | "perfect" | "cleared" | null;
}

/** Shuffles with a mulberry32 generator, and returns the seed for the next shuffle. */
function shuffle<T>(items: T[], seed: number): [T[], number] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const j = Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return [a, seed];
}

const without = (ids: string[], id: string) => ids.filter((other) => other !== id);

const roundOf = ({ queue, known, missed, total, round }: Round): Round => ({ queue, known, missed, total, round });

const mapRounds = (parked: DeckState["parked"], change: (r: Round) => Round): DeckState["parked"] =>
  Object.fromEntries(Object.entries(parked).map(([filter, r]) => [filter, change(r)]));

/** The round rules, over a list of words. */
export function createDeck(words: Word[]) {
  const byId = new Map(words.map((w) => [w.id, w]));
  const idsFor = (filter: TypeFilter) => words.filter((w) => filter === "all" || w.t === filter).map((w) => w.id);

  /** Starts a round with the filter's unlearned words, setting `aside` for the round after it. */
  const startRound = (s: DeckState, round: number, aside: string[] = []): DeckState => {
    const learned = new Set(s.learned);
    const [ids, seed] = shuffle(idsFor(s.type).filter((id) => !learned.has(id)), s.seed);
    const wait = new Set(aside);
    return {
      ...s,
      queue: ids.filter((id) => !wait.has(id)),
      known: [],
      missed: ids.filter((id) => wait.has(id)),
      total: ids.length,
      round,
      seed,
      step: s.step + 1,
      history: [],
    };
  };

  /** Round 1 with every word, nothing learned. */
  const fresh = (seed = Math.floor(Math.random() * 2 ** 32)): DeckState =>
    startRound({
      dir: "en-nl", type: "all", mode: "swipe", queue: [], known: [], missed: [], total: 0, round: 1, step: 0,
      learned: [], parked: {}, seed,
    }, 1);

  function reducer(s: DeckState, a: DeckAction): DeckState {
    switch (a.type) {
      case "grade": {
        const { id, ok } = a;
        if (s.queue[0] !== id) return s;
        const next = { ...s, queue: s.queue.slice(1), step: s.step + 1, history: [...(s.history ?? []), { id, ok, parked: s.parked }] };
        // A learned word leaves every round. A missed one waits for the next round, in every filter still to show it.
        return ok
          ? {
              ...next,
              known: [...s.known, id],
              learned: [...s.learned, id],
              parked: mapRounds(s.parked, (r) => ({ ...r, queue: without(r.queue, id), missed: without(r.missed, id) })),
            }
          : {
              ...next,
              missed: [...s.missed, id],
              parked: mapRounds(s.parked, (r) =>
                r.queue.includes(id) ? { ...r, queue: without(r.queue, id), missed: [...r.missed, id] } : r),
            };
      }
      case "undo": {
        const last = s.history?.at(-1);
        if (!last) return s;
        return {
          ...s,
          queue: [last.id, ...s.queue],
          known: without(s.known, last.id),
          missed: without(s.missed, last.id),
          learned: last.ok ? without(s.learned, last.id) : s.learned,
          parked: last.parked,
          step: s.step + 1,
          history: s.history!.slice(0, -1),
        };
      }
      case "reset":
        return startRound({ ...s, learned: [], parked: {} }, 1);
      case "startOver": {
        const forget = new Set(idsFor(s.type));
        // Rounds of filters that share these words were built without them, so those filters start afresh too.
        const parked = Object.fromEntries(
          Object.entries(s.parked).filter(([filter]) => !idsFor(filter as TypeFilter).some((id) => forget.has(id))),
        );
        return startRound({ ...s, learned: s.learned.filter((id) => !forget.has(id)), parked }, 1);
      }
      case "nextRound":
        return startRound(s, s.round + 1);
      case "setType": {
        if (a.filter === s.type) return s;
        const { [a.filter]: resume, ...others } = s.parked;
        const next: DeckState = { ...s, type: a.filter, parked: { ...others, [s.type]: roundOf(s) } };
        return resume
          ? { ...next, ...resume, step: s.step + 1, history: [] }
          : startRound(next, 1, Object.values(next.parked).flatMap((r) => r.missed));
      }
      case "setDir":
        return { ...s, dir: a.dir };
      case "setMode":
        return { ...s, mode: a.mode };
      case "load":
        return a.deck;
    }
  }

  /** Moves this device's deck to another position and learned list, such as the account's, keeping the round rules true. */
  function adopt(s: DeckState, position: Position, learned: string[]): DeckState {
    const done = new Set(learned);
    const exists = (id: string) => byId.has(id);
    const toLearn = (id: string) => exists(id) && !done.has(id);
    const prune = (r: Round): Round => ({
      ...roundOf(r), queue: r.queue.filter(toLearn), known: r.known.filter(exists), missed: r.missed.filter(toLearn),
    });
    const { dir, type, mode, parked } = position;
    return { dir, type, mode, ...prune(position), parked: mapRounds(parked, prune), learned, step: s.step, seed: s.seed };
  }

  function read(s: DeckState): Readout {
    const done = new Set(s.learned);
    const ids = idsFor(s.type);
    const learned = ids.filter((id) => done.has(id)).length;
    const left = s.queue.length;
    return {
      word: byId.get(s.queue[0]),
      left,
      right: s.known.length,
      missed: s.missed.length,
      learned,
      size: ids.length,
      // Counts what is left, since words learned under another filter leave the round without being graded here.
      progress: s.total ? 1 - left / s.total : 0,
      ended: left > 0 ? null : learned < ids.length ? "more" : s.round === 1 && s.total > 0 ? "perfect" : "cleared",
    };
  }

  return { fresh, reducer, read, adopt };
}

export type Deck = ReturnType<typeof createDeck>;
