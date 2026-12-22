import { useCallback, useEffect, useRef, useState, type Dispatch } from "react";
import type { DeckAction, DeckState } from "./deck";
import { diff, loadBase, mergeFor, saveBase, toCloud, type Base, type CloudDeck } from "./sync";

/** Without a Firebase project the app keeps working on localStorage alone. */
const ENABLED = Boolean(import.meta.env.VITE_FIREBASE_PROJECT_ID);

export type SyncStatus = "off" | "loading" | "signedOut" | "syncing" | "synced" | "error";

type Cloud = typeof import("./firebase");

/** Keeps the deck in step with the signed-in user's document in Firestore. */
export function useCloudSync(deck: DeckState, dispatch: Dispatch<DeckAction>) {
  const [status, setStatus] = useState<SyncStatus>(ENABLED ? "loading" : "off");
  const [cloud, setCloud] = useState<Cloud | null>(null);
  const latest = useRef(deck);
  /** Sends the deck's changes; set only while an account's document is being followed. */
  const push = useRef<(() => void) | null>(null);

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
    if (!cloud) return;
    let unfollow = () => {};

    const follow = (uid: string) => {
      let stopped = false;
      let base: Base | null = loadBase();
      let remote: { deck: CloudDeck | null; settled: boolean } | null = null;
      let unsent = 0;

      const fail = (e: Error) => {
        if (stopped) return;
        console.error("Sync stopped", e);
        stop();
        setStatus("error");
      };

      const send = (from: CloudDeck | null) => {
        const to = toCloud(latest.current);
        const change = diff(from, to);
        base = { uid, deck: to };
        if (!change) return;
        unsent++;
        setStatus("syncing");
        cloud.writeDeck(uid, change).then(() => {
          unsent--;
          if (!stopped) receive();
        }, fail);
      };

      const receive = () => {
        // While writes are under way a snapshot may predate them, and would undo the last card.
        if (!remote || unsent) return;
        const { deck: theirs, settled } = remote;
        const merged = mergeFor(uid, theirs, base, latest.current);
        if (diff(toCloud(latest.current), toCloud(merged))) {
          latest.current = merged;
          dispatch({ type: "load", deck: merged });
        }
        send(theirs);
        if (unsent) return;
        // Saved only once the server has it all, so a failed write is retried instead of taken for synced.
        if (settled) saveBase({ uid, deck: toCloud(latest.current) });
        setStatus(settled ? "synced" : "syncing");
      };

      setStatus("syncing");
      const unwatch = cloud.watchDeck(uid, (d, settled) => {
        if (stopped) return;
        remote = { deck: d, settled };
        receive();
      }, fail);
      // Until the first snapshot there is nothing to compare with; receive() picks up changes made before it.
      push.current = () => {
        if (remote && base) send(base.deck);
      };
      const stop = () => {
        stopped = true;
        push.current = null;
        unwatch();
      };
      return stop;
    };

    const unwatchUser = cloud.watchUser((uid) => {
      unfollow();
      unfollow = () => {};
      if (uid) unfollow = follow(uid);
      else setStatus("signedOut");
    });
    return () => {
      unwatchUser();
      unfollow();
    };
  }, [cloud, dispatch]);

  useEffect(() => {
    latest.current = deck;
    push.current?.();
  }, [deck]);

  const signIn = useCallback(() => {
    cloud?.signIn().catch((e: { code?: string }) => {
      if (e.code === "auth/popup-closed-by-user" || e.code === "auth/cancelled-popup-request") return;
      console.error("Sign-in failed", e);
      setStatus("error");
    });
  }, [cloud]);
  const signOut = useCallback(() => void cloud?.leave(), [cloud]);

  return { status, ready: cloud !== null, signIn, signOut };
}
