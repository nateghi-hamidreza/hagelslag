/** Earlier versions kept progress in the browser: removes what they left behind. */
export function clearSaved(): void {
  try {
    localStorage.removeItem("hagelslag.deck.v2");
    localStorage.removeItem("hagelslag.sync.v1");
    const project = import.meta.env.VITE_FIREBASE_PROJECT_ID;
    if (!project) return;
    // Firestore's offline cache, and the keys it used to share that cache between tabs.
    const cache = `firestore/[DEFAULT]/${project}/`;
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("firestore_") && key.includes(cache)) localStorage.removeItem(key);
    }
    indexedDB.deleteDatabase(`${cache}main`);
  } catch {
    // storage unavailable: nothing was saved
  }
}
