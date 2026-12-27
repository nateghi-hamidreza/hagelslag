import type { DeckState, Position, Round, TypeFilter } from "./deck";

/** The account's deck: what a user's document holds. */
export interface AccountDeck {
  /** The last device to write wins. */
  position: Position;
  /** Changed by adding and removing ids, so two devices don't overwrite each other's words. */
  learned: string[];
}

/** What has to be written to turn one saved deck into another. */
export interface Change {
  position: Position | null;
  added: string[];
  removed: string[];
}

/** Where accounts and their decks live: Firestore in the app, memory in the tests. */
export interface Cloud {
  /** Tells who is signed in, now and on every change. Returns a function that stops watching, as does watchDeck. */
  watchUser(onUser: (uid: string | null) => void): () => void;
  /**
   * Gives the account's deck, now and on every change, always with this page's own writes in it: a write shows up here
   * a moment after it is made, long before the server has it. `settled` is false while the server hasn't confirmed them all.
   */
  watchDeck(uid: string, onDeck: (deck: AccountDeck | null, settled: boolean) => void, onError: (e: Error) => void): () => void;
  /** Resolves once the server has the change. If the server refuses it, rejects before watchDeck shows the deck without it. */
  writeDeck(uid: string, change: Change): Promise<void>;
  signIn(): Promise<unknown>;
  /** Signs out. */
  leave(): Promise<void>;
}

const roundOf = ({ queue, known, missed, total, round }: Round): Round => ({ queue, known, missed, total, round });

/** Picks the fields in a fixed order: Firestore sorts map keys, and positions are compared as JSON. */
const positionOf = (p: Position): Position => {
  const parked: Position["parked"] = {};
  for (const filter of Object.keys(p.parked).sort() as TypeFilter[]) parked[filter] = roundOf(p.parked[filter]!);
  return { dir: p.dir, type: p.type, mode: p.mode, ...roundOf(p), parked };
};

export const samePosition = (a: Position, b: Position) => JSON.stringify(positionOf(a)) === JSON.stringify(positionOf(b));

const without = (ids: string[], drop: string[]) => {
  const out = new Set(drop);
  return ids.filter((id) => !out.has(id));
};

/** The change from what the account holds to this deck, or null if there is nothing to write. */
export function diff(from: AccountDeck | null, to: DeckState): Change | null {
  const change: Change = {
    position: from && samePosition(from.position, to) ? null : positionOf(to),
    added: without(to.learned, from?.learned ?? []),
    removed: without(from?.learned ?? [], to.learned),
  };
  return change.position || change.added.length || change.removed.length ? change : null;
}
