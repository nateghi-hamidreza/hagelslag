import { withoutEmptyMaps, type AccountDocument, type Cloud } from "./cloud";
import { apply, type Deck, type DeckAction, type Page, type Patch, type Rules } from "./deck";
import { convert } from "./legacy";

/** Fetches the cloud, or null when there is none: then progress lasts only until the page closes. */
export type LoadCloud = (() => Promise<Cloud>) | null;

/** "off" without a cloud, "loading" until it is here and knows who is signed in. */
export type AccountStatus = "off" | "loading" | "signedOut" | "signInFailed" | "restoring" | "syncing" | "synced" | "error";

export interface StoreState {
  page: Page;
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

/** The deck in a user's document, or null if there is no whole one. An old one is converted, with this seed. */
function deckIn(saved: AccountDocument | null, seed: number): Deck | null {
  if (saved?.seed !== undefined) {
    const { seed, settings, rounds = {}, marks = {}, words = {} } = saved;
    return { seed, settings: settings!, rounds, marks, words };
  }
  return saved?.position ? convert({ position: saved.position, learned: saved.learned }, seed) : null;
}

/**
 * Signed out, the deck lives in this page. Signed in, it is the account's deck as the cloud last showed it, with this
 * page's unconfirmed patches on top: that snapshot may not hold the latest ones yet, and applying one twice does no harm.
 */
export function createStore(rules: Rules, loadCloud: LoadCloud, deck: Deck = rules.fresh()): Store {
  let state: StoreState = { page: { deck, history: [], step: 0 }, status: loadCloud ? "loading" : "off", ready: false };
  let cloud: Cloud | null = null;
  /** The account being followed, if any. */
  let account: { dispatch: (action: DeckAction) => void; stop: () => void } | null = null;
  const listeners = new Set<() => void>();

  const set = (change: Partial<StoreState>) => {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  };

  const dispatchHere = (action: DeckAction) => set({ page: rules.play(state.page, action) });

  const follow = (cloud: Cloud, uid: string) => {
    let stopped = false;
    /** The account's deck as last shown: null if it has none, undefined until that is known. */
    let saved: Deck | null | undefined;
    /** Whether the account holds that deck in today's shape. If not, it still has to be written whole. */
    let current = false;
    /** Whether the server had confirmed everything in it. */
    let settled = false;
    /** This page's patches that the server hasn't confirmed, oldest first. */
    let unconfirmed: Patch[] = [];

    const show = (history?: Page["history"]) => {
      // Without a deck in the account, this page's own goes on. It has these patches already.
      const deck = unconfirmed.reduce<Deck>(apply, saved ?? state.page.deck);
      const status = settled && unconfirmed.length === 0 ? "synced" : "syncing";
      set({ page: rules.show(state.page, deck, history), status });
    };

    const write = (change: Patch, history?: Page["history"]) => {
      const patch = withoutEmptyMaps(change);
      unconfirmed.push(patch);
      show(history);
      cloud.writeDeck(uid, patch).then(() => {
        if (stopped) return;
        unconfirmed = unconfirmed.filter((p) => p !== patch);
        update();
      }, fail);
    };

    /** Shows the deck again. An account without one gets this page's, and an old one is converted, once no patch is on its way. */
    const update = () => {
      if (current || unconfirmed.length > 0) show();
      else if (saved) join(saved);
      else write(state.page.deck);
    };

    /** From here on the progress stays in this page. */
    const fail = (e: Error) => {
      if (stopped) return;
      console.error("Sync stopped", e);
      stop();
      set({ status: "error" });
    };

    const dispatch = (action: DeckAction) => {
      // Until the account's deck has arrived, the page's own deck goes on; join() adds what it learned.
      if (stopped || saved === undefined) return dispatchHere(action);
      const done = rules.act(state.page, action);
      if (done) write(done.patch, done.history);
    };

    /** Takes the account's deck, and adds this page's learned words to it. This page's grades can't be undone there. */
    const join = (theirs: Deck) => {
      const added = rules.join(theirs, state.page.deck);
      const patch = current ? added : apply(theirs, added ?? {});
      if (patch) write(patch, []);
      else show([]);
    };

    const receive = (document: AccountDocument | null, isSettled: boolean) => {
      const first = saved === undefined;
      saved = deckIn(document, state.page.deck.seed);
      current = document?.seed !== undefined;
      settled = isSettled;
      if (first && saved) join(saved);
      else update();
    };

    set({ status: "restoring" });
    const unwatch = cloud.watchDeck(uid, (document, settled) => {
      if (!stopped) receive(document, settled);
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
        set({ page: rules.show(state.page, rules.fresh()) });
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
