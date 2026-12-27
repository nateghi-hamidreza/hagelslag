import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Word } from "../data/words";
import { createDeck, type DeckAction, type DeckState, type Round } from "./deck";
import { memoryCloud } from "./memoryCloud";
import { startSync, type AccountDeck, type SyncStatus } from "./sync";

const word = (t: Word["t"]) => (id: string): Word => ({ id, t, topic: "", nl: id, en: id });
const WORDS = [...["dag", "huis", "boek"].map(word("n")), ...["eten", "lopen"].map(word("v"))];
const rules = createDeck(WORDS);

const round = (queue: string[], missed: string[] = []): Round =>
  ({ queue, known: [], missed, total: queue.length + missed.length, round: 1 });

/** An account's deck, under All. */
const saved = (queue: string[], learned: string[] = [], parked: DeckState["parked"] = {}): AccountDeck =>
  ({ position: { dir: "en-nl", type: "all", mode: "swipe", ...round(queue), parked }, learned });

const local = (deck: AccountDeck): DeckState => ({ ...deck.position, learned: deck.learned, step: 5, seed: 1 });

const right = (id: string): DeckAction => ({ type: "grade", id, ok: true });
const sorted = (ids: string[]) => [...ids].sort();

/** A page with sync running, wired up as useCloudSync does it. */
function open(memory: ReturnType<typeof memoryCloud>, start: DeckState) {
  let deck = start;
  const statuses: SyncStatus[] = [];
  const onDeck = vi.fn((next: DeckState) => {
    deck = next;
    // React tells sync about the new deck only after rendering it.
    queueMicrotask(() => sync.deckChanged(deck));
  });
  const sync = startSync({ cloud: memory.cloud, rules, deck, onDeck, onStatus: (s) => void statuses.push(s) });
  return {
    sync,
    onDeck,
    deck: () => deck,
    status: () => statuses.at(-1),
    do(action: DeckAction) {
      deck = rules.reducer(deck, action);
      sync.deckChanged(deck);
    },
  };
}

/** A page signed in to an account it is fully in step with. */
function following(deck: AccountDeck) {
  const memory = memoryCloud({ me: deck });
  memory.user("me");
  const page = open(memory, local(deck));
  memory.arrive();
  expect(page.status()).toBe("synced");
  page.onDeck.mockClear();
  return { memory, page };
}

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => void vi.restoreAllMocks());

describe("signing in", () => {
  it("saves this page's deck when the account has none", async () => {
    const memory = memoryCloud();
    const page = open(memory, local(saved(["dag"], ["huis"])));
    expect(page.status()).toBe("signedOut");
    page.sync.signIn();
    expect(page.status()).toBe("restoring");
    memory.arrive();
    expect(page.status()).toBe("syncing");
    await memory.confirm();
    expect(page.status()).toBe("synced");
    expect(memory.saved("me")).toMatchObject({ position: { queue: ["dag"] }, learned: ["huis"] });
    expect(page.onDeck).not.toHaveBeenCalled();
  });

  it("adds this page's learned words and takes the account's round", async () => {
    const memory = memoryCloud({ me: saved(["huis", "boek", "eten"], ["dag"]) });
    const page = open(memory, local(saved(["eten", "dag", "boek"], ["huis"])));
    memory.user("me");
    memory.arrive();
    expect(sorted(page.deck().learned)).toEqual(["dag", "huis"]);
    expect(page.deck().queue).toEqual(["boek", "eten"]);
    await memory.confirm();
    expect(sorted(memory.saved("me")!.learned)).toEqual(["dag", "huis"]);
  });

  it("is not synced while the account's deck still holds unconfirmed writes", () => {
    const memory = memoryCloud({ me: saved(["dag"]) });
    const page = open(memory, local(saved(["dag"])));
    memory.user("me");
    memory.arriveUnsettled();
    expect(page.status()).toBe("syncing");
    memory.arrive();
    expect(page.status()).toBe("synced");
  });

  it("writes nothing before the account's deck arrives, then includes what was graded meanwhile", () => {
    const memory = memoryCloud({ me: saved(["dag", "huis"]) });
    const page = open(memory, local(saved(["dag", "huis"])));
    memory.user("me");
    page.do(right("dag"));
    expect(memory.unconfirmed()).toEqual([]);
    memory.arrive();
    expect(page.deck()).toMatchObject({ learned: ["dag"], queue: ["huis"] });
    expect(memory.unconfirmed()).toMatchObject([{ added: ["dag"] }]);
  });

  it("does nothing when the popup is closed", async () => {
    const memory = memoryCloud();
    const page = open(memory, local(saved(["dag"])));
    memory.failSignIn("auth/popup-closed-by-user");
    page.sync.signIn();
    await memory.flush();
    expect(page.status()).toBe("signedOut");
  });

  it("reports any other failure, keeps the deck, and can try again", async () => {
    const memory = memoryCloud();
    const page = open(memory, local(saved(["dag"], ["huis"])));
    memory.failSignIn("auth/popup-blocked");
    page.sync.signIn();
    await memory.flush();
    expect(page.status()).toBe("signInFailed");
    expect(page.onDeck).not.toHaveBeenCalled();

    memory.failSignIn(null);
    page.sync.signIn();
    memory.arrive();
    await memory.confirm();
    expect(page.status()).toBe("synced");
    expect(memory.saved("me")!.learned).toEqual(["huis"]);
  });
});

describe("saving", () => {
  it("writes a grade, and is synced once the server has it", async () => {
    const { memory, page } = following(saved(["dag", "huis"]));
    page.do(right("dag"));
    expect(page.status()).toBe("syncing");
    expect(memory.unconfirmed()).toMatchObject([{ added: ["dag"], removed: [], position: { queue: ["huis"] } }]);
    await memory.confirm();
    expect(page.status()).toBe("synced");
    expect(memory.saved("me")).toMatchObject({ learned: ["dag"], position: { queue: ["huis"] } });
  });

  it("writes only what changed since the last write", () => {
    const { memory, page } = following(saved(["dag", "huis", "boek"]));
    page.do(right("dag"));
    page.do(right("huis"));
    expect(memory.unconfirmed()).toMatchObject([{ added: ["dag"] }, { added: ["huis"] }]);
  });

  it("takes an undone word out of the account, and never saves the undo history", async () => {
    const { memory, page } = following(saved(["dag", "huis"]));
    page.do(right("dag"));
    await memory.confirm();
    page.do({ type: "undo" });
    expect(memory.unconfirmed()).toMatchObject([{ added: [], removed: ["dag"], position: { queue: ["dag", "huis"] } }]);
    expect(memory.unconfirmed()[0].position).not.toHaveProperty("history");
  });

  it("writes nothing when the account already has this deck, parked rounds and all", () => {
    const { memory, page } = following(saved(["dag", "eten"], [], { v: round(["eten"]), n: round(["dag"]) }));
    page.do({ type: "setMode", mode: "swipe" });
    memory.arrive();
    expect(memory.unconfirmed()).toEqual([]);
    expect(page.onDeck).not.toHaveBeenCalled();
  });

  it("stops for good when the server refuses a write", async () => {
    const { memory, page } = following(saved(["dag", "huis"]));
    page.do(right("dag"));
    await memory.refuse();
    expect(page.status()).toBe("error");
    page.do(right("huis"));
    memory.saveElsewhere("me", saved(["boek"]));
    expect(memory.unconfirmed()).toEqual([]);
    expect(page.status()).toBe("error");
    expect(sorted(page.deck().learned)).toEqual(["dag", "huis"]);
  });
});

describe("changes from another device", () => {
  it("combines words learned on both at once", async () => {
    const { memory, page } = following(saved(["dag", "huis", "boek"]));
    page.do(right("dag"));
    memory.saveElsewhere("me", saved(["dag", "boek"], ["huis"]));
    await memory.confirm();
    expect(sorted(page.deck().learned)).toEqual(["dag", "huis"]);
    expect(page.deck().queue).toEqual(["boek"]);
    expect(sorted(memory.saved("me")!.learned)).toEqual(["dag", "huis"]);
  });

  it("does not undo a grade when an older deck arrives while it is being saved", async () => {
    const { memory, page } = following(saved(["dag", "huis"]));
    page.do(right("dag"));
    memory.arriveStale();
    expect(page.onDeck).not.toHaveBeenCalled();
    expect(page.status()).toBe("syncing");
    await memory.confirm();
    expect(page.deck()).toMatchObject({ learned: ["dag"], queue: ["huis"] });
    expect(page.status()).toBe("synced");
  });

  it("takes a start over, on a fresh card", () => {
    const { memory, page } = following(saved(["boek"], ["dag", "huis"]));
    const { step } = page.deck();
    memory.saveElsewhere("me", saved(["huis", "dag", "boek"]));
    expect(page.deck()).toMatchObject({ learned: [], queue: ["huis", "dag", "boek"], step: step + 1 });
    expect(memory.unconfirmed()).toEqual([]);
  });

  it("keeps the card on screen when only learned words changed", () => {
    const { memory, page } = following(saved(["boek"], ["dag"]));
    const { step } = page.deck();
    memory.saveElsewhere("me", saved(["boek"], ["dag", "huis"]));
    expect(page.deck()).toMatchObject({ learned: ["dag", "huis"], step });
  });

  it("takes words learned there out of parked rounds too", () => {
    const parked = { n: round(["huis", "boek"], ["dag"]) };
    const { memory, page } = following(saved(["eten"], [], parked));
    memory.saveElsewhere("me", saved(["eten"], ["huis", "dag"], parked));
    expect(page.deck().parked.n).toMatchObject({ queue: ["boek"], missed: [] });
  });

  it("still offers words forgotten there while this page finished its round", async () => {
    const { memory, page } = following(saved(["boek"], ["dag", "huis", "eten", "lopen"]));
    page.do(right("boek"));
    memory.saveElsewhere("me", saved(["dag", "huis", "boek"], ["eten", "lopen"]));
    await memory.confirm();
    expect(sorted(page.deck().learned)).toEqual(["boek", "eten", "lopen"]);
    expect(rules.read(page.deck()).ended).toBe("more");
    expect(sorted(rules.reducer(page.deck(), { type: "nextRound" }).queue)).toEqual(["dag", "huis"]);
  });
});

describe("leaving an account", () => {
  it("starts a fresh deck on a fresh card, and leaves the account's alone", async () => {
    const { memory, page } = following(saved(["dag"], ["huis"]));
    const { step } = page.deck();
    page.sync.signOut();
    await memory.flush();
    expect(page.status()).toBe("signedOut");
    expect(page.deck()).toMatchObject({ learned: [], parked: {}, step: step + 1 });
    expect(page.deck().queue).toHaveLength(WORDS.length);
    page.do(right(page.deck().queue[0]));
    expect(memory.unconfirmed()).toEqual([]);
    expect(memory.saved("me")!.learned).toEqual(["huis"]);
  });

  it("never carries one account's words into the next", async () => {
    const { memory, page } = following(saved(["dag"], ["huis"]));
    memory.user("you");
    memory.arrive();
    await memory.confirm();
    expect(memory.saved("you")!.learned).toEqual([]);
    expect(page.deck().learned).toEqual([]);
    expect(memory.saved("me")!.learned).toEqual(["huis"]);
  });

  it.each(["confirm", "refuse"] as const)("ignores the server's answer (%s) to a write of the old account", async (answer) => {
    const { memory, page } = following(saved(["dag", "huis"]));
    page.do(right("dag"));
    memory.user(null);
    await memory[answer]();
    expect(page.status()).toBe("signedOut");
    expect(page.deck().learned).toEqual([]);
    expect(memory.unconfirmed()).toEqual([]);
  });

  it("stops listening and saving when the page closes", () => {
    const { memory, page } = following(saved(["dag", "huis"]));
    page.sync.stop();
    expect(memory.watching()).toBe(false);
    page.do(right("dag"));
    memory.saveElsewhere("me", saved(["boek"]));
    memory.user(null);
    expect(memory.unconfirmed()).toEqual([]);
    expect(page.onDeck).not.toHaveBeenCalled();
    expect(page.status()).toBe("synced");
  });
});
