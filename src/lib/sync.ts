import { WORDS_BY_ID } from "../data/words";
import type { DeckState, Round, TypeFilter } from "./deck";

/** Everything synced except `learned`: the last device to write wins. */
export type Position = Omit<DeckState, "learned" | "step" | "seed" | "history">;

/** What a user's cloud document holds. */
export interface CloudDeck {
  position: Position;
  /** Changed by adding and removing ids, so two devices don't overwrite each other's words. */
  learned: string[];
}

/** What has to be written to turn one cloud deck into another. */
export interface Change {
  position: Position | null;
  added: string[];
  removed: string[];
}

const roundOf = ({ queue, known, missed, total, round }: Round): Round => ({ queue, known, missed, total, round });

/** Picks the fields in a fixed order: Firestore sorts map keys, and positions are compared as JSON. */
const positionOf = (p: Position): Position => {
  const parked: Position["parked"] = {};
  for (const filter of Object.keys(p.parked).sort() as TypeFilter[]) parked[filter] = roundOf(p.parked[filter]!);
  return { dir: p.dir, type: p.type, mode: p.mode, ...roundOf(p), parked };
};

const samePosition = (a: Position, b: Position) => JSON.stringify(positionOf(a)) === JSON.stringify(positionOf(b));

const without = (ids: string[], drop: string[]) => {
  const out = new Set(drop);
  return ids.filter((id) => !out.has(id));
};

export const toCloud = (s: DeckState): CloudDeck => ({ position: positionOf(s), learned: s.learned });

/** Drops learned words, and ids that no longer exist. */
const prune = (r: Round, learned: string[]): Round => {
  const exists = (id: string) => id in WORDS_BY_ID;
  return { ...r, queue: without(r.queue, learned).filter(exists), missed: without(r.missed, learned).filter(exists), known: r.known.filter(exists) };
};

/** The change from `from` to `to`, or null if there is nothing to write. */
export function diff(from: CloudDeck | null, to: CloudDeck): Change | null {
  const change: Change = {
    position: from && samePosition(from.position, to.position) ? null : to.position,
    added: without(to.learned, from?.learned ?? []),
    removed: without(from?.learned ?? [], to.learned),
  };
  return change.position || change.added.length || change.removed.length ? change : null;
}

/**
 * Replays what this device did since `base` (the last deck it had in common with the cloud) on top of `remote`.
 * Without a base nothing was synced since the page opened, so its learned words are added to whatever the account already has.
 */
export function merge(remote: CloudDeck | null, base: CloudDeck | null, local: DeckState): DeckState {
  if (!remote) return local;
  const mine = diff(base, toCloud(local));
  const learned = [...new Set([...without(remote.learned, mine?.removed ?? []), ...(mine?.added ?? [])])];
  const from = base && mine?.position ? mine.position : remote.position;
  const parked = Object.fromEntries(Object.entries(from.parked).map(([filter, r]) => [filter, prune(r, learned)]));
  const position = positionOf({ ...from, ...prune(from, learned), parked });
  // A new step remounts the card, so only take one when the round really changed.
  return { ...position, learned, seed: local.seed, step: samePosition(position, local) ? local.step : local.step + 1 };
}
