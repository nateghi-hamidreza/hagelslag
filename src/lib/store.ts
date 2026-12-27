import { diff, samePosition, type AccountDeck, type Change, type Cloud } from "./cloud";
import type { Deck, DeckAction, DeckState } from "./deck";

/** Fetches the cloud, or null when there is none: then progress lasts only until the page closes. */
export type LoadCloud = (() => Promise<Cloud>) | null;

/** "off" without a cloud, "loading" until it is here and knows who is signed in. */
export type AccountStatus = "off" | "loading" | "signedOut" | "signInFailed" | "restoring" | "syncing" | "synced" | "error";

export interface StoreState {
  deck: DeckState;
  status: AccountStatus;
  /** Whether the cloud is here, so that signing in is possible. */
  ready: boolean;
}

/** Holds the deck on screen. Its functions don't need `this`, so they can be passed around. */
export interface Store {
  /** The same object until something changes. */
  getState: () => StoreState;
  /** Returns a function that unsubscribes. */
  subscribe: (listener: () => void) => () => void;
  dispatch: (action: DeckAction) => void;
  signIn: () => void;
  signOut: () => void;
  /** Loads the cloud and follows whoever is signed in, until the returned function is called. */
  start: () => () => void;
}

const same = (a: DeckState, b: DeckState) => diff({ position: a, learned: a.learned }, b) === null;

/**
 * Signed out, the deck lives in this page. Signed in, it is the account's deck as the cloud last showed it: an action
 * only writes what it changes, and the deck changes when the cloud shows that write.
 */
export function createStore(rules: Deck, loadCloud: LoadCloud, deck: DeckState = rules.fresh()): Store {
  let state: StoreState = { deck, status: loadCloud ? "loading" : "off", ready: false };
  let cloud: Cloud | null = null;
  /** The account being followed, if any. */
  let account: { dispatch: (action: DeckAction) => void; stop: () => void } | null = null;
  const listeners = new Set<() => void>();

  const set = (change: Partial<StoreState>) => {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  };

  const dispatchHere = (action: DeckAction) => set({ deck: rules.reducer(state.deck, action) });

  const follow = (cloud: Cloud, uid: string) => {
    let stopped = false;
    /** What the account holds; undefined until it has arrived. */
    let saved: AccountDeck | null | undefined;
    /** The deck that was just written, until the cloud shows it. */
    let written: DeckState | null = null;
    /** Actions taken in that moment. They need the deck that is on its way. */
    let waiting: DeckAction[] = [];

    const write = (change: Change, next: DeckState) => {
      written = next;
      cloud.writeDeck(uid, change).catch(fail);
    };

    /** From here on the progress stays in this page. */
    const fail = (e: Error) => {
      if (stopped) return;
      console.error("Sync stopped", e);
      stop();
      set({ deck: waiting.reduce(rules.reducer, written ?? state.deck), status: "error" });
    };

    const dispatch = (action: DeckAction) => {
      // Until the account's deck has arrived, the page's own deck goes on; join() adds what it learned.
      if (stopped || saved === undefined) return dispatchHere(action);
      if (written) return void waiting.push(action);
      const next = rules.reducer(state.deck, action);
      const change = next === state.deck ? null : diff(saved, next);
      if (change) write(change, next);
      else set({ deck: next });
    };

    /** Adds this page's learned words to the account, and takes the account's round if it has one. */
    const join = (theirs: AccountDeck | null, status: AccountStatus) => {
      const mine = state.deck;
      const deck = theirs ? take({ ...theirs, learned: [...new Set([...theirs.learned, ...mine.learned])] }) : mine;
      const change = diff(theirs, deck);
      if (change) write(change, deck);
      else set({ deck, status });
    };

    /** The account's deck, as this page shows it. A new step remounts the card, so it only gets one when the round really changed. */
    const take = ({ position, learned }: AccountDeck): DeckState => {
      const deck = rules.adopt(state.deck, position, learned);
      return samePosition(deck, state.deck) ? deck : { ...deck, step: state.deck.step + 1 };
    };

    const receive = (theirs: AccountDeck | null, settled: boolean) => {
      const first = saved === undefined;
      saved = theirs;
      const status = settled ? "synced" : "syncing";
      if (first || (!theirs && !written)) return join(theirs, status);
      // An account without a deck, whose first one is on its way.
      if (!theirs) return;

      const deck = take(theirs);
      // This page's own write: unlike the cloud, it knows the undo history.
      const own = written && same(deck, written) ? written : null;
      // Nothing new, such as the server confirming an earlier write.
      if (!own && same(deck, state.deck)) return set({ status });
      const actions = waiting;
      written = null;
      waiting = [];
      set({ deck: own ?? deck, status });
      actions.forEach(dispatch);
    };

    set({ status: "restoring" });
    const unwatch = cloud.watchDeck(uid, (deck, settled) => {
      if (!stopped) receive(deck, settled);
    }, fail);
    const stop = () => {
      stopped = true;
      unwatch();
    };
    return { dispatch, stop };
  };

  /** Follows whoever is signed in. */
  const watch = (cloud: Cloud) =>
    cloud.watchUser((uid) => {
      if (account) {
        account.stop();
        account = null;
        // The deck belongs to the account that just left.
        set({ deck: { ...rules.fresh(), step: state.deck.step + 1 } });
      }
      if (uid) account = follow(cloud, uid);
      else set({ status: "signedOut" });
    });

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    dispatch: (action) => (account ? account.dispatch(action) : dispatchHere(action)),
    signIn() {
      cloud?.signIn().catch((e: { code?: string }) => {
        if (e.code === "auth/popup-closed-by-user" || e.code === "auth/cancelled-popup-request") return;
        console.error("Sign-in failed", e);
        set({ status: "signInFailed" });
      });
    },
    signOut: () => void cloud?.leave(),
    start() {
      if (!loadCloud) return () => {};
      let stopped = false;
      let unwatch: (() => void) | null = null;
      loadCloud().then((loaded) => {
        if (stopped) return;
        cloud = loaded;
        set({ ready: true });
        unwatch = watch(loaded);
      }, () => {
        if (!stopped) set({ status: "error" });
      });
      return () => {
        stopped = true;
        unwatch?.();
        account?.stop();
        account = null;
      };
    },
  };
}
