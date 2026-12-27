import type { AccountDocument, Cloud } from "./cloud";
import { apply, type Patch } from "./deck";

/** Firestore returns map keys sorted, whatever order they were written in. */
const stored = <T>(value: T): T =>
  JSON.parse(JSON.stringify(value), (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v);

/** Lets the promises that a confirmed or failed write set off run. */
const flush = () => new Promise<void>((done) => setTimeout(done));

/** A cloud for tests, seen from one device: nothing is confirmed, refused or changed elsewhere until the test says so. */
export function memoryCloud(saved: Record<string, AccountDocument> = {}) {
  const server = new Map(Object.entries(saved));
  let uid: string | null = null;
  let onUser: ((uid: string | null) => void) | null = null;
  let watcher: { uid: string; onDeck: (deck: AccountDocument | null, settled: boolean) => void; onError: (e: Error) => void } | null = null;
  let pending: { uid: string; patch: Patch; shown: boolean; done: () => void; refuse: (e: Error) => void }[] = [];
  /** Whether writes wait for `arrive` before they show up on this device. */
  let slow = false;
  let signInError: { code: string } | null = null;

  /** Like Firestore, shows this device's own writes before the server has confirmed them. */
  const show = () => {
    if (!watcher) return;
    const mine = pending.filter((w) => w.uid === watcher!.uid);
    const deck = mine.filter((w) => w.shown).reduce<AccountDocument | null>((d, w) => apply(d ?? {}, w.patch), server.get(watcher.uid) ?? null);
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
    writeDeck: (id, patch) =>
      new Promise((done, refuse) => {
        pending.push({ uid: id, patch: stored(patch), shown: !slow, done, refuse });
        if (!slow) show();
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
    /** Delivers the account's deck for the first time, or again, with every write in it. */
    arrive() {
      for (const w of pending) w.shown = true;
      show();
    },
    /** As in Firestore, a write takes a moment to show up on its own device: from now on, until `showOldest` or `arrive`. */
    showWritesLate() {
      slow = true;
    },
    /** Delivers the account's deck with one more write in it, the oldest that wasn't. */
    showOldest() {
      pending.find((w) => !w.shown)!.shown = true;
      show();
    },
    /** Delivers the account's deck while it still holds writes from an earlier sync that the server hasn't confirmed. */
    arriveUnsettled: () => watcher?.onDeck(stored(server.get(watcher.uid) ?? null), false),
    /** Another device leaves the document like this. */
    saveElsewhere(id: string, deck: AccountDocument) {
      server.set(id, stored(deck));
      show();
    },
    /** The document is deleted, as if from the console. */
    deleteElsewhere(id: string) {
      server.delete(id);
      show();
    },
    /** The server accepts the oldest write. */
    async confirm() {
      const write = pending.shift()!;
      server.set(write.uid, apply(server.get(write.uid) ?? {}, write.patch));
      show();
      write.done();
      await flush();
    },
    /** The server refuses the oldest write. As in Firestore, the write fails first, and then its change disappears. */
    async refuse() {
      pending.shift()!.refuse(new Error("refused"));
      await flush();
      show();
    },
    /** Every sign-in fails like this, until called with null. */
    failSignIn(code: string | null) {
      signInError = code ? { code } : null;
    },
    watching: () => watcher !== null,
    saved: (id: string) => server.get(id),
    unconfirmed: () => pending.map((w) => w.patch),
    flush,
  };
}
