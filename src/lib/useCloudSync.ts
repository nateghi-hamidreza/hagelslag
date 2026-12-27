import { useCallback, useEffect, useRef, useState, type Dispatch } from "react";
import type { Deck, DeckAction, DeckState } from "./deck";
import { startSync, type Cloud, type Sync, type SyncStatus } from "./sync";

/** Fetches the cloud, or null when there is none: then progress lasts only until the page closes. Must not change between renders. */
export type LoadCloud = (() => Promise<Cloud>) | null;

/** "off" without a cloud, "loading" until it is here and knows who is signed in. */
export type AccountStatus = "off" | "loading" | SyncStatus;

/** Loads the cloud and connects sync to React; the rules of syncing are in sync.ts. */
export function useCloudSync(loadCloud: LoadCloud, rules: Deck, deck: DeckState, dispatch: Dispatch<DeckAction>) {
  const [status, setStatus] = useState<AccountStatus>(loadCloud ? "loading" : "off");
  const [cloud, setCloud] = useState<Cloud | null>(null);
  const latest = useRef(deck);
  const sync = useRef<Sync | null>(null);

  useEffect(() => {
    if (!loadCloud) return;
    let stale = false;
    // Up front, so a click can open the sign-in popup directly.
    loadCloud().then((c) => !stale && setCloud(c), () => !stale && setStatus("error"));
    return () => {
      stale = true;
    };
  }, [loadCloud]);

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
