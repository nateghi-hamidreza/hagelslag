import { freshDeck, keep, type DeckState, type Progress, type TypeFilter } from "./deck";

/** Everything synced except `learned`: the last device to write wins. */
export type Position = Omit<DeckState, "learned" | "step">;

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

const progress = ({ queue, known, missed, total, round }: Progress): Progress => ({ queue, known, missed, total, round });

/** Picks the fields in a fixed order: Firestore sorts map keys, and positions are compared as JSON. */
const positionOf = (p: Position): Position => {
  const parked: Position["parked"] = {};
  for (const filter of Object.keys(p.parked).sort() as TypeFilter[]) parked[filter] = progress(p.parked[filter]!);
  return { dir: p.dir, type: p.type, mode: p.mode, ...progress(p), parked };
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
 * Without a base this device never synced, so its learned words are added to whatever the account already has.
 */
export function merge(remote: CloudDeck | null, base: CloudDeck | null, local: DeckState): DeckState {
  if (!remote) return local;
  const mine = diff(base, toCloud(local));
  const learned = [...new Set([...without(remote.learned, mine?.removed ?? []), ...(mine?.added ?? [])])];
  const from = base && mine?.position ? mine.position : remote.position;
  const position = positionOf({ ...from, queue: keep(from.queue, learned), missed: keep(from.missed, learned), known: keep(from.known) });
  // A new step remounts the card, so only take one when the round really changed.
  return { ...position, learned, step: samePosition(position, local) ? local.step : local.step + 1 };
}

/** The last deck this browser had in common with an account. */
export interface Base {
  uid: string;
  deck: CloudDeck;
}

/** The deck to show after `uid` signs in. Another account's progress is never carried over. */
export function mergeFor(uid: string, remote: CloudDeck | null, base: Base | null, local: DeckState): DeckState {
  if (!base || base.uid === uid) return merge(remote, base?.deck ?? null, local);
  const fresh = { ...freshDeck(), step: local.step + 1 };
  return remote ? merge(remote, toCloud(fresh), fresh) : fresh;
}

const BASE_KEY = "hagelslag.sync.v1";

export function loadBase(): Base | null {
  try {
    return JSON.parse(localStorage.getItem(BASE_KEY) ?? "null") as Base | null;
  } catch {
    return null;
  }
}

export function saveBase(base: Base): void {
  try {
    localStorage.setItem(BASE_KEY, JSON.stringify(base));
  } catch {
    // ignore: the next sign-in merges as if this browser were new
  }
}
