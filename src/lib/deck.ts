import type { Word, WordType } from "../data/words";
import type { Direction } from "./check";

export type Mode = "swipe" | "type";
export type TypeFilter = "all" | WordType;

export interface Settings {
  dir: Direction;
  type: TypeFilter;
  mode: Mode;
}

/** When a word was learned and when it was last missed. A word that is both counts as learned. */
export interface Mark {
  learned?: number;
  missed?: number;
}

/**
 * Everything that is saved. The numbers in it come from one counter and only tell what came first; what is left, missed
 * and learned, and the order of the cards, are calculated.
 */
export interface Deck {
  /** Sets the order of the cards, so that learners don't all get the same one. */
  seed: number;
  settings: Settings;
  /** When each filter's round started. A filter that isn't here started at 0. */
  rounds: Partial<Record<TypeFilter, number>>;
  /** By word id. */
  marks: Record<string, Mark>;
}

/** The fields of a deck to change; null deletes. It holds absolute values, so applying it twice does no harm. */
export interface Patch {
  seed?: number;
  settings?: Partial<Settings>;
  rounds?: Deck["rounds"];
  marks?: Record<string, { [field in keyof Mark]: number | null } | null>;
}

/** A grade that can still be undone. */
interface Graded {
  id: string;
  field: keyof Mark;
  wrote: number;
  /** What the field held before, if anything. */
  before: number | undefined;
}

/** The deck on screen, with what lives only in this page and is never saved. */
export interface Page {
  deck: Deck;
  /** This round's grades, oldest first. */
  history: Graded[];
  /** Goes up whenever another card comes on screen, also when a word comes back, so each card mounts fresh. */
  step: number;
}

export type DeckAction =
  /** Ignored unless `id` is the word on screen, so a late grade can't land on another card. */
  | { type: "grade"; id: string; ok: boolean }
  /** Take back the last grade of this round. */
  | { type: "undo" }
  /** Forget every word, and begin again under every filter. */
  | { type: "reset" }
  /** Forget this filter's words and begin its round again. Under All, the same as reset. */
  | { type: "startOver" }
  /** Start a round with every word of this filter that isn't learned yet. */
  | { type: "nextRound" }
  | { type: "setDir"; dir: Direction }
  | { type: "setMode"; mode: Mode }
  | { type: "setType"; filter: TypeFilter };

/** What to show about the current round. */
export interface Readout {
  /** The word on screen, if the round isn't over. */
  word: Word | undefined;
  left: number;
  /** Learned since this round started, under any filter. */
  right: number;
  /** Held for the next round. */
  missed: number;
  /** Words of this filter learned under any filter, out of all its words. */
  learned: number;
  size: number;
  /** How much of the round is behind you, from 0 to 1. */
  progress: number;
  /** How the round ended, or null while cards are left. "more" means there are words for another round. */
  ended: "more" | "perfect" | "cleared" | null;
}

type Fields = Record<string, unknown>;

const isMap = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);

function merge(into: Fields, patch: Fields): Fields {
  const out = { ...into };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete out[key];
    else if (isMap(value) && Object.keys(value).length > 0) out[key] = merge(isMap(out[key]) ? out[key] : {}, value);
    else out[key] = value;
  }
  return out;
}

/** Changes only the fields in the patch. As in a Firestore merge, an empty map replaces the whole map it lands on. */
export const apply = <T extends object>(deck: T, patch: Patch): T => merge(deck as Fields, patch as Fields) as T;

/** One higher than the highest number in the deck. */
function nextNumber({ rounds, marks }: Deck): number {
  let highest = 0;
  for (const start of Object.values(rounds)) highest = Math.max(highest, start);
  for (const { learned = 0, missed = 0 } of Object.values(marks)) highest = Math.max(highest, learned, missed);
  return highest + 1;
}

const startOf = ({ rounds, settings }: Deck) => rounds[settings.type] ?? 0;

const isLearned = (deck: Deck, id: string) => deck.marks[id]?.learned !== undefined;

/** Where a word comes in a round: an FNV-1a hash, mixed once more so that similar ids end up far apart. */
function place(seed: number, start: number, id: string): number {
  let h = 0x811c9dc5;
  for (const char of `${seed}/${start}/${id}`) h = Math.imul(h ^ char.codePointAt(0)!, 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** The rules, over a list of words. */
export function createRules(words: Word[]) {
  const wordsFor = (filter: TypeFilter) => words.filter((w) => filter === "all" || w.t === filter);

  /** Nothing learned or missed, under any filter. */
  const fresh = (seed = Math.floor(Math.random() * 2 ** 32)): Deck =>
    ({ seed, settings: { dir: "en-nl", type: "all", mode: "swipe" }, rounds: {}, marks: {} });

  function read(deck: Deck): Readout {
    const start = startOf(deck);
    const ofFilter = wordsFor(deck.settings.type);
    let [left, right, missed, learned] = [0, 0, 0, 0];
    let everMissed = false;
    /** The word that comes first of those left. */
    let word: Word | undefined;
    let first = Infinity;
    for (const w of ofFilter) {
      const mark = deck.marks[w.id] ?? {};
      if (mark.missed !== undefined) everMissed = true;
      if (mark.learned !== undefined) {
        learned++;
        if (mark.learned > start) right++;
      } else if (mark.missed !== undefined && mark.missed > start) {
        missed++;
      } else {
        left++;
        const at = place(deck.seed, start, w.id);
        if (!word || at < first || (at === first && w.id < word.id)) [word, first] = [w, at];
      }
    }
    const total = left + missed + right;
    const size = ofFilter.length;
    return {
      word, left, right, missed, learned, size,
      progress: total ? 1 - left / total : 0,
      ended: left > 0 ? null : missed > 0 ? "more" : size > 0 && !everMissed ? "perfect" : "cleared",
    };
  }

  /** What an action changes, and the grades that can be undone after it. Null if it changes nothing. */
  function act({ deck, history }: Page, action: DeckAction): { patch: Patch; history: Graded[] } | null {
    const { settings } = deck;
    const setting = (change: Partial<Settings>) => ({ patch: { settings: change }, history });
    switch (action.type) {
      case "grade": {
        const { id } = action;
        if (read(deck).word?.id !== id) return null;
        const field = action.ok ? "learned" : "missed";
        const wrote = nextNumber(deck);
        return {
          patch: { marks: { [id]: { [field]: wrote } } },
          history: [...history, { id, field, wrote, before: deck.marks[id]?.[field] }],
        };
      }
      case "undo": {
        const last = history.at(-1);
        if (!last) return null;
        return { patch: { marks: { [last.id]: { [last.field]: last.before ?? null } } }, history: history.slice(0, -1) };
      }
      case "reset":
      case "startOver": {
        const start = nextNumber(deck);
        const everything = action.type === "reset" || settings.type === "all";
        // From the marks, not the words: a word may have left the list since.
        const forget = everything
          ? Object.keys(deck.marks)
          : wordsFor(settings.type).map((w) => w.id).filter((id) => id in deck.marks);
        return {
          patch: {
            rounds: everything ? { all: start, n: start, v: start } : { [settings.type]: start },
            marks: Object.fromEntries(forget.map((id) => [id, null])),
          },
          history: [],
        };
      }
      case "nextRound":
        return { patch: { rounds: { [settings.type]: nextNumber(deck) } }, history: [] };
      case "setDir":
        return action.dir === settings.dir ? null : setting({ dir: action.dir });
      case "setMode":
        return action.mode === settings.mode ? null : setting({ mode: action.mode });
      case "setType":
        return action.filter === settings.type ? null : setting({ type: action.filter });
    }
  }

  /** Puts another deck on screen, whoever changed it, and drops the grades that can't be undone any more. */
  function show(page: Page, deck: Deck, history = page.history): Page {
    const before = page.deck;
    const sameRound =
      deck.seed === before.seed && deck.settings.type === before.settings.type && startOf(deck) === startOf(before);
    return {
      deck,
      history: sameRound ? history.filter(({ id, field, wrote }) => deck.marks[id]?.[field] === wrote) : [],
      step: sameRound && read(deck).word?.id === read(before).word?.id ? page.step : page.step + 1,
    };
  }

  /** Does an action in this page alone. */
  function play(page: Page, action: DeckAction): Page {
    const done = act(page, action);
    return done ? show(page, apply(page.deck, done.patch), done.history) : page;
  }

  /** What to add to the account's deck: the words learned in this page that it hasn't learned. */
  function join(theirs: Deck, mine: Deck): Patch | null {
    const ids = Object.keys(mine.marks).filter((id) => isLearned(mine, id) && !isLearned(theirs, id));
    const learned = nextNumber(theirs);
    return ids.length ? { marks: Object.fromEntries(ids.map((id) => [id, { learned }])) } : null;
  }

  return { fresh, read, act, show, play, join };
}

export type Rules = ReturnType<typeof createRules>;
