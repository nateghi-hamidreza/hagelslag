import type { Deck, Patch } from "./deck";
import type { OldDeck } from "./legacy";

/**
 * What a user's document holds: a deck, without `rounds`, `marks` or `words` while they are empty. Next to it, or instead of it,
 * can be what earlier versions saved. That is never written again: it is a backup, and tabs still running the old code need it.
 */
export type AccountDocument = Partial<Deck> & Partial<OldDeck>;

/** Where accounts and their decks live: Firestore in the app, memory in the tests. */
export interface Cloud {
  /** Tells who is signed in, now and on every change. Returns a function that stops watching, as does watchDeck. */
  watchUser(onUser: (uid: string | null) => void): () => void;
  /**
   * Gives the account's document, now and on every change. This page's own writes show up in it a moment after they are
   * made, long before the server has them. `settled` is false while the server hasn't confirmed them all.
   */
  watchDeck(uid: string, onDeck: (saved: AccountDocument | null, settled: boolean) => void, onError: (e: Error) => void): () => void;
  /**
   * Changes only the fields in the patch. It must hold no empty map: that would erase everything saved there.
   * Resolves once the server has it. If the server refuses it, rejects before watchDeck shows the document without it.
   */
  writeDeck(uid: string, patch: Patch): Promise<void>;
  signIn(): Promise<unknown>;
  /** Signs out. */
  leave(): Promise<void>;
}

/** Leaves out every empty map, also one that is empty only because of this. */
export const withoutEmptyMaps = <T extends object>(patch: T): T =>
  Object.fromEntries(
    Object.entries(patch)
      .map(([key, value]) => [key, value && typeof value === "object" ? withoutEmptyMaps(value) : value])
      .filter(([, value]) => !value || typeof value !== "object" || Object.keys(value).length > 0),
  ) as T;
