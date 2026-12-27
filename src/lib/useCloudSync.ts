import { useCallback, useEffect, useRef, useState, type Dispatch } from "react";
import type { Deck, DeckAction, DeckState } from "./deck";
import { startSync, type Cloud, type Sync, type SyncStatus } from "./sync";

/** Without a Firebase project the app still works, but progress lasts only until the page closes. */
const ENABLED = Boolean(import.meta.env.VITE_FIREBASE_PROJECT_ID);

/** "off" without a Firebase project, "loading" until its SDK is here and knows who is signed in. */
export type AccountStatus = "off" | "loading" | SyncStatus;

/** Loads the Firebase SDK and connects sync to React; the rules of syncing are in sync.ts. */
export function useCloudSync(rules: Deck, deck: DeckState, dispatch: Dispatch<DeckAction>) {
  const [status, setStatus] = useState<AccountStatus>(ENABLED ? "loading" : "off");
  const [cloud, setCloud] = useState<Cloud | null>(null);
  const latest = useRef(deck);
  const sync = useRef<Sync | null>(null);

  useEffect(() => {
    if (!ENABLED) return;
    let stale = false;
    // Loaded apart so the cards don't wait for the SDK, and up front so a click can open the popup directly.
    import("./firebase").then((c) => !stale && setCloud(c), () => !stale && setStatus("error"));
    return () => {
      stale = true;
    };
  }, []);

  useEffect(() => {
    latest.current = deck;
    sync.current?.deckChanged(deck);
  }, [deck]);

  useEffect(() => {
    if (!cloud) return;
    const running = startSync({
      cloud,
      rules,
      deck: latest.current,
      onDeck: (merged) => dispatch({ type: "load", deck: merged }),
      onStatus: setStatus,
    });
    sync.current = running;
    return () => {
      sync.current = null;
      running.stop();
    };
  }, [cloud, rules, dispatch]);

  const signIn = useCallback(() => sync.current?.signIn(), []);
  const signOut = useCallback(() => sync.current?.signOut(), []);

  return { status, ready: cloud !== null, signIn, signOut };
}
