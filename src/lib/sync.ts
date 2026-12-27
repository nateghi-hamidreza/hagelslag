import type { Deck, DeckState, Position, Round, TypeFilter } from "./deck";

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
  /** `settled` is false while the deck still holds writes the server hasn't confirmed. */
  watchDeck(uid: string, onDeck: (deck: AccountDeck | null, settled: boolean) => void, onError: (e: Error) => void): () => void;
  /** Resolves once the server has the change. */
  writeDeck(uid: string, change: Change): Promise<void>;
  signIn(): Promise<unknown>;
  /** Signs out. */
  leave(): Promise<void>;
}

export type SyncStatus = "signedOut" | "signInFailed" | "restoring" | "syncing" | "synced" | "error";

interface Options {
  cloud: Cloud;
  rules: Deck;
  /** The deck on this page as sync starts. */
  deck: DeckState;
  /** Swap in this deck: it was merged with the account's, or its account signed out. */
  onDeck: (deck: DeckState) => void;
  onStatus: (status: SyncStatus) => void;
}

export interface Sync {
  /** Call after every change to the deck, including those from onDeck. */
  deckChanged(deck: DeckState): void;
  signIn(): void;
  signOut(): void;
  stop(): void;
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

const toSaved = (s: DeckState): AccountDeck => ({ position: positionOf(s), learned: s.learned });

/** The change from `from` to `to`, or null if there is nothing to write. */
function diff(from: AccountDeck | null, to: AccountDeck): Change | null {
  const change: Change = {
    position: from && samePosition(from.position, to.position) ? null : to.position,
    added: without(to.learned, from?.learned ?? []),
    removed: without(from?.learned ?? [], to.learned),
  };
  return change.position || change.added.length || change.removed.length ? change : null;
}

/**
 * Replays what this device did since `base` (the last deck it had in common with the account) on top of `theirs`.
 * Only decides which learned words and whose position win; the deck applies the round rules to them.
 * Without a base nothing was synced since the page opened, so its learned words are added to whatever the account already has.
 */
function merge(rules: Deck, theirs: AccountDeck | null, base: AccountDeck | null, local: DeckState): DeckState {
  if (!theirs) return local;
  const mine = diff(base, toSaved(local));
  const learned = [...new Set([...without(theirs.learned, mine?.removed ?? []), ...(mine?.added ?? [])])];
  const merged = rules.adopt(local, base && mine?.position ? mine.position : theirs.position, learned);
  // A new step remounts the card, so only take one when the round really changed.
  return samePosition(merged, local) ? merged : { ...merged, step: local.step + 1 };
}

/** Keeps the deck in step with the deck of whoever is signed in. */
export function startSync({ cloud, rules, deck, onDeck, onStatus }: Options): Sync {
  let latest = deck;
  /** Sends the deck's changes; set only while an account's deck is being followed. */
  let push: (() => void) | null = null;
  let unfollow: (() => void) | null = null;

  const follow = (uid: string) => {
    let stopped = false;
    /** The last deck this page had in common with the account. */
    let base: AccountDeck | null = null;
    let account: { deck: AccountDeck | null; settled: boolean } | null = null;
    let unsent = 0;

    const fail = (e: Error) => {
      if (stopped) return;
      console.error("Sync stopped", e);
      stop();
      onStatus("error");
    };

    const send = (from: AccountDeck | null) => {
      const to = toSaved(latest);
      const change = diff(from, to);
      base = to;
      if (!change) return;
      unsent++;
      onStatus("syncing");
      cloud.writeDeck(uid, change).then(() => {
        unsent--;
        if (!stopped) receive();
      }, fail);
    };

    const receive = () => {
      // While writes are under way a snapshot may predate them, and would undo the last card.
      if (!account || unsent) return;
      const { deck: theirs, settled } = account;
      const merged = merge(rules, theirs, base, latest);
      if (diff(toSaved(latest), toSaved(merged))) {
        latest = merged;
        onDeck(merged);
      }
      send(theirs);
      if (unsent) return;
      onStatus(settled ? "synced" : "syncing");
    };

    onStatus("restoring");
    const unwatch = cloud.watchDeck(uid, (d, settled) => {
      if (stopped) return;
      account = { deck: d, settled };
      receive();
    }, fail);
    // Until the first snapshot there is nothing to compare with; receive() picks up changes made before it.
    push = () => {
      if (account && base) send(base);
    };
    const stop = () => {
      stopped = true;
      push = null;
      unwatch();
    };
    return stop;
  };

  const unwatchUser = cloud.watchUser((uid) => {
    if (unfollow) {
      unfollow();
      unfollow = null;
      // The deck belongs to the account that just left.
      latest = { ...rules.fresh(), step: latest.step + 1 };
      onDeck(latest);
    }
    if (uid) unfollow = follow(uid);
    else onStatus("signedOut");
  });

  return {
    deckChanged(next) {
      latest = next;
      push?.();
    },
    signIn() {
      cloud.signIn().catch((e: { code?: string }) => {
        if (e.code === "auth/popup-closed-by-user" || e.code === "auth/cancelled-popup-request") return;
        console.error("Sign-in failed", e);
        onStatus("signInFailed");
      });
    },
    signOut: () => void cloud.leave(),
    stop() {
      unwatchUser();
      unfollow?.();
    },
  };
}
