import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from "firebase/auth";
import {
  arrayRemove, arrayUnion, connectFirestoreEmulator, doc, getFirestore, onSnapshot, waitForPendingWrites, writeBatch,
} from "firebase/firestore";
import type { Change, AccountDeck } from "./cloud";

const env = import.meta.env;

const app = initializeApp({
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  appId: env.VITE_FIREBASE_APP_ID,
});
const auth = getAuth(app);
// The default cache is in memory, so no progress is left in the browser.
const db = getFirestore(app);

if (env.DEV && env.VITE_FIREBASE_EMULATOR) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099");
  connectFirestoreEmulator(db, "127.0.0.1", 8181);
}

export const watchUser = (onUser: (uid: string | null) => void) => onAuthStateChanged(auth, (user) => onUser(user?.uid ?? null));

export const signIn = () => signInWithPopup(auth, new GoogleAuthProvider());

/** Gives the last cards a moment to reach the server, since nothing else keeps them; offline, signs out anyway. */
export async function leave(): Promise<void> {
  await Promise.race([waitForPendingWrites(db), new Promise((done) => setTimeout(done, 3000))]);
  await signOut(auth);
}

const deckRef = (uid: string) => doc(db, "decks", uid);

/** `settled` is false while the deck still holds writes the server hasn't confirmed. */
export const watchDeck = (uid: string, onDeck: (deck: AccountDeck | null, settled: boolean) => void, onError: (e: Error) => void) =>
  onSnapshot(
    deckRef(uid),
    { includeMetadataChanges: true },
    (snap) => {
      // Missing from the cache only means "not downloaded yet".
      if (!snap.exists() && snap.metadata.fromCache) return;
      onDeck((snap.data() as AccountDeck | undefined) ?? null, !snap.metadata.hasPendingWrites);
    },
    onError,
  );

/** Resolves once the server has the change; offline, it waits and is sent later if the page stays open. */
export function writeDeck(uid: string, { position, added, removed }: Change): Promise<void> {
  const batch = writeBatch(db);
  const ref = deckRef(uid);
  // mergeFields replaces `position` whole; { merge: true } would leave old parked rounds behind.
  // `learned` needs the opposite: mergeFields would empty it before arrayUnion runs.
  if (position) batch.set(ref, { position }, { mergeFields: ["position"] });
  if (added.length) batch.set(ref, { learned: arrayUnion(...added) }, { merge: true });
  // Also makes sure `learned` exists on a new document.
  if (removed.length || !added.length) batch.set(ref, { learned: arrayRemove(...removed) }, { merge: true });
  return batch.commit();
}
