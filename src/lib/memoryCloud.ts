import type { AccountDeck, Change, Cloud } from "./sync";

/** Firestore returns map keys sorted, whatever order they were written in. */
const stored = <T>(value: T): T =>
  JSON.parse(JSON.stringify(value), (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v);

const apply = (deck: AccountDeck | null, { position, added, removed }: Change): AccountDeck => ({
  position: position ?? deck!.position,
  learned: [...new Set([...(deck?.learned ?? []), ...added])].filter((id) => !removed.includes(id)),
});

/** Lets the promises that a confirmed or failed write set off run. */
const flush = () => new Promise<void>((done) => setTimeout(done));

/** A cloud for tests, seen from one device: nothing is confirmed, refused or changed elsewhere until the test says so. */
export function memoryCloud(saved: Record<string, AccountDeck> = {}) {
  const server = new Map(Object.entries(saved));
  let uid: string | null = null;
  let onUser: ((uid: string | null) => void) | null = null;
  let watcher: { uid: string; onDeck: (deck: AccountDeck | null, settled: boolean) => void; onError: (e: Error) => void } | null = null;
  let pending: { uid: string; change: Change; done: () => void; refuse: (e: Error) => void }[] = [];
  let signInError: { code: string } | null = null;

  /** Like Firestore, shows this device's own writes before the server has confirmed them. */
  const show = () => {
    if (!watcher) return;
    const mine = pending.filter((w) => w.uid === watcher!.uid);
    const deck = mine.reduce<AccountDeck | null>((d, w) => apply(d, w.change), server.get(watcher.uid) ?? null);
    watcher.onDeck(stored(deck), mine.length === 0);
  };

  const cloud: Cloud = {
    watchUser(cb) {
      onUser = cb;
      cb(uid);
      return () => {
        onUser = null;
      };
    },
    watchDeck(id, onDeck, onError) {
      const mine = { uid: id, onDeck, onError };
      watcher = mine;
      return () => {
        if (watcher === mine) watcher = null;
      };
    },
    writeDeck: (id, change) =>
      new Promise((done, refuse) => {
        pending.push({ uid: id, change: stored(change), done, refuse });
        show();
      }),
    async signIn() {
      if (signInError) throw signInError;
      user("me");
    },
    async leave() {
      user(null);
    },
  };

  const user = (next: string | null) => {
    uid = next;
    onUser?.(next);
  };

  return {
    cloud,
    /** Signs this user in or out, as if from the account itself. */
    user,
    /** Delivers the account's deck for the first time, or again. */
    arrive: show,
    /** Delivers the account's deck while it still holds writes from an earlier sync that the server hasn't confirmed. */
    arriveUnsettled: () => watcher?.onDeck(stored(server.get(watcher.uid) ?? null), false),
    /** Delivers what the server had before this device's unconfirmed writes. */
    arriveStale: () => watcher?.onDeck(stored(server.get(watcher.uid) ?? null), true),
    /** Another device saves this deck. */
    saveElsewhere(id: string, deck: AccountDeck) {
      server.set(id, stored(deck));
      show();
    },
    /** The server accepts the oldest write. */
    async confirm() {
      const write = pending.shift()!;
      server.set(write.uid, apply(server.get(write.uid) ?? null, write.change));
      show();
      write.done();
      await flush();
    },
    /** The server refuses the oldest write. */
    async refuse() {
      pending.shift()!.refuse(new Error("refused"));
      await flush();
    },
    /** Every sign-in fails like this, until called with null. */
    failSignIn(code: string | null) {
      signInError = code ? { code } : null;
    },
    watching: () => watcher !== null,
    saved: (id: string) => server.get(id),
    unconfirmed: () => pending.map((w) => w.change),
    flush,
  };
}
