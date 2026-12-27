import type { Deck, DeckState, Position, Round, TypeFilter } from "./deck";

/** What a user's cloud document holds. */
export interface CloudDeck {
  /** The last device to write wins. */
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
 * Only decides which learned words and whose position win; the deck applies the round rules to them.
 * Without a base nothing was synced since the page opened, so its learned words are added to whatever the account already has.
 */
export function merge(rules: Deck, remote: CloudDeck | null, base: CloudDeck | null, local: DeckState): DeckState {
  if (!remote) return local;
  const mine = diff(base, toCloud(local));
  const learned = [...new Set([...without(remote.learned, mine?.removed ?? []), ...(mine?.added ?? [])])];
  const merged = rules.adopt(local, base && mine?.position ? mine.position : remote.position, learned);
  // A new step remounts the card, so only take one when the round really changed.
  return samePosition(merged, local) ? merged : { ...merged, step: local.step + 1 };
}
