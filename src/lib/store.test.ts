import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Word } from "../data/words";
import { withoutEmptyMaps, type AccountDocument } from "./cloud";
import { apply, createRules, type Deck, type DeckAction, type Mark, type Patch } from "./deck";
import { memoryCloud } from "./memoryCloud";
import { createStore } from "./store";

const word = (t: Word["t"]) => (id: string): Word => ({ id, t, nl: id, en: id });
const WORDS = [...["dag", "huis", "boek"].map(word("n")), ...["eten", "lopen"].map(word("v"))];
const rules = createRules(WORDS);

/** A deck under All, whose cards come in the order dag, huis, boek, eten, lopen while no round has started. */
const deckOf = (marks: Record<string, Mark> = {}, rounds: Deck["rounds"] = {}): Deck => ({ ...rules.fresh(SEED), marks, rounds });
const orderOf = (deck: Deck) => {
  const ids: string[] = [];
  for (let w = rules.read(deck).word; w; w = rules.read(deck).word) {
    ids.push(w.id);
    deck = apply(deck, { marks: { [w.id]: { missed: 1 } } });
  }
  return ids.join(" ");
};
let SEED = 0;
while (orderOf(rules.fresh(SEED)) !== "dag huis boek eten lopen") SEED++;

/** What the page's own deck holds before it signs in, if nothing. */
const blank = () => rules.fresh(99);

const right = (id: string): DeckAction => ({ type: "grade", id, ok: true });
const wrong = (id: string): DeckAction => ({ type: "grade", id, ok: false });
const undo: DeckAction = { type: "undo" };
const reset: DeckAction = { type: "reset" };

/** An open page, whose cloud has loaded. */
async function open(memory: ReturnType<typeof memoryCloud>, deck: Deck) {
  const store = createStore(rules, async () => memory.cloud, deck);
  const close = store.start();
  await memory.flush();
  const page = () => store.getState().page;
  return {
    close,
    signIn: store.signIn,
    signOut: store.signOut,
    do: store.dispatch,
    page,
    deck: () => page().deck,
    learned: () => Object.keys(page().deck.marks).filter((id) => page().deck.marks[id].learned).sort(),
    read: () => rules.read(page().deck),
    top: () => rules.read(page().deck).word?.id,
    status: () => store.getState().status,
    /** Every card shown from now on, by its step. */
    watch() {
      const shown: string[] = [];
      store.subscribe(() => {
        const card = `${page().step} ${rules.read(page().deck).word?.id}`;
        if (card !== shown.at(-1)) shown.push(card);
      });
      return shown;
    },
  };
}

/** A page signed in to an account it is fully in step with. */
async function following(saved: AccountDocument) {
  const memory = memoryCloud({ me: saved });
  memory.user("me");
  const page = await open(memory, blank());
  memory.arrive();
  expect(page.status()).toBe("synced");
  return { memory, page };
}

/** Another device adds this to what the server holds. */
const elsewhere = (memory: ReturnType<typeof memoryCloud>, patch: Patch) =>
  memory.saveElsewhere("me", apply(memory.saved("me")!, patch));

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => void vi.restoreAllMocks());

describe("signing in", () => {
  it("saves this page's deck when the account has none", async () => {
    const memory = memoryCloud();
    const start = deckOf({ huis: { learned: 1 }, boek: { missed: 2 } });
    const page = await open(memory, start);
    expect(page.status()).toBe("signedOut");
    page.do(right("dag"));
    const { deck, step } = page.page();
    page.signIn();
    expect(page.status()).toBe("restoring");
    memory.arrive();
    expect(page.status()).toBe("syncing");
    await memory.confirm();
    expect(page.status()).toBe("synced");
    expect(memory.saved("me")).toEqual({ seed: deck.seed, settings: deck.settings, marks: deck.marks });
    expect(page.page()).toMatchObject({ deck, step, history: [{ id: "dag" }] });
  });

  it("adds this page's learned words to the account's deck, but not its misses", async () => {
    const memory = memoryCloud({ me: deckOf({ dag: { learned: 3 } }, { all: 1 }) });
    const page = await open(memory, { ...blank(), marks: { huis: { learned: 1 }, dag: { learned: 2 }, boek: { missed: 3 } } });
    memory.user("me");
    memory.arrive();
    expect(page.deck()).toEqual(deckOf({ dag: { learned: 3 }, huis: { learned: 4 } }, { all: 1 }));
    expect(memory.unconfirmed()).toEqual([{ marks: { huis: { learned: 4 } } }]);
    await memory.confirm();
    expect(memory.saved("me")).toEqual(page.deck());
  });

  it("can't undo in the account what was graded before", async () => {
    const memory = memoryCloud({ me: deckOf({ dag: { learned: 1 } }) });
    const page = await open(memory, deckOf());
    page.do(right("dag"));
    memory.user("me");
    memory.arrive();
    page.do(undo);
    expect(page.page().history).toEqual([]);
    expect(page.learned()).toEqual(["dag"]);
  });

  it("reads an account without marks or rounds, and writes nothing when it has nothing to add", async () => {
    const { seed, settings } = deckOf();
    const { memory, page } = await following({ seed, settings });
    expect(page.deck()).toEqual(deckOf());
    expect(memory.unconfirmed()).toEqual([]);
  });

  it("is not synced while the account's deck still holds unconfirmed writes", async () => {
    const memory = memoryCloud({ me: deckOf() });
    const page = await open(memory, blank());
    memory.user("me");
    memory.arriveUnsettled();
    expect(page.status()).toBe("syncing");
    memory.arrive();
    expect(page.status()).toBe("synced");
  });

  it("writes nothing before the account's deck arrives, then includes what was graded meanwhile", async () => {
    const memory = memoryCloud({ me: deckOf() });
    const page = await open(memory, deckOf());
    memory.user("me");
    page.do(right("dag"));
    expect(memory.unconfirmed()).toEqual([]);
    memory.arrive();
    expect(page.top()).toBe("huis");
    expect(memory.unconfirmed()).toEqual([{ marks: { dag: { learned: 1 } } }]);
  });

  it("does nothing when the popup is closed", async () => {
    const memory = memoryCloud();
    const page = await open(memory, blank());
    memory.failSignIn("auth/popup-closed-by-user");
    page.signIn();
    await memory.flush();
    expect(page.status()).toBe("signedOut");
  });

  it("reports any other failure, keeps the deck, and can try again", async () => {
    const memory = memoryCloud();
    const page = await open(memory, deckOf({ huis: { learned: 1 } }));
    memory.failSignIn("auth/popup-blocked");
    page.signIn();
    await memory.flush();
    expect(page.status()).toBe("signInFailed");
    expect(page.learned()).toEqual(["huis"]);

    memory.failSignIn(null);
    page.signIn();
    memory.arrive();
    await memory.confirm();
    expect(page.status()).toBe("synced");
    expect(memory.saved("me")!.marks).toEqual({ huis: { learned: 1 } });
  });
});

describe("saving", () => {
  it("writes only the grade, shows it at once, and is synced once the server has it", async () => {
    const { memory, page } = await following(deckOf({ lopen: { learned: 4 } }));
    page.do(right("dag"));
    expect(page.top()).toBe("huis");
    expect(page.status()).toBe("syncing");
    page.do(wrong("huis"));
    expect(memory.unconfirmed()).toEqual([{ marks: { dag: { learned: 5 } } }, { marks: { huis: { missed: 6 } } }]);
    await memory.confirm();
    expect(page.status()).toBe("syncing");
    await memory.confirm();
    expect(page.status()).toBe("synced");
    expect(memory.saved("me")!.marks).toEqual({ lopen: { learned: 4 }, dag: { learned: 5 }, huis: { missed: 6 } });
  });

  it("takes an undone word out of the account, and saves nothing that belongs to the page", async () => {
    const { memory, page } = await following(deckOf());
    page.do(right("dag"));
    await memory.confirm();
    page.do(undo);
    expect(memory.unconfirmed()).toEqual([{ marks: { dag: { learned: null } } }]);
    await memory.confirm();
    expect(page.top()).toBe("dag");
    expect(Object.keys(memory.saved("me")!).sort()).toEqual(["marks", "rounds", "seed", "settings", "words"]);
  });

  it("writes nothing when an action changes nothing", async () => {
    const { memory, page } = await following(deckOf());
    page.do({ type: "setMode", mode: "swipe" });
    page.do(right("lopen"));
    page.do(undo);
    expect(memory.unconfirmed()).toEqual([]);
  });

  it("stops for good when the server refuses a write, and keeps every grade in the page", async () => {
    const { memory, page } = await following(deckOf());
    page.do(right("dag"));
    page.do(right("huis"));
    await memory.refuse();
    expect(page.status()).toBe("error");
    page.do(right("boek"));
    memory.saveElsewhere("me", deckOf());
    await memory.confirm();
    expect(memory.unconfirmed()).toEqual([]);
    expect(page.status()).toBe("error");
    expect(page.learned()).toEqual(["boek", "dag", "huis"]);
  });
});

describe("an empty map", () => {
  it("in a write would erase everything saved there", async () => {
    const memory = memoryCloud({ me: deckOf({ dag: { learned: 1 } }) });
    void memory.cloud.writeDeck("me", { marks: {} });
    await memory.confirm();
    expect(memory.saved("me")!.marks).toEqual({});
  });

  it("is left out, however deep, and nulls stay", () => {
    expect(withoutEmptyMaps({ seed: 0, rounds: {}, marks: { dag: {}, huis: null, boek: { missed: null } } }))
      .toEqual({ seed: 0, marks: { huis: null, boek: { missed: null } } });
    expect(withoutEmptyMaps({ marks: { dag: {} } })).toEqual({});
  });

  it("is not written by a reset that sees no marks, so another device's survive", async () => {
    const { memory, page } = await following(deckOf());
    page.do(reset);
    expect(memory.unconfirmed()).toEqual([{ rounds: { all: 1, n: 1, v: 1, o: 1 } }]);
    elsewhere(memory, { marks: { dag: { learned: 1 } } });
    await memory.confirm();
    expect(memory.saved("me")!.marks).toEqual({ dag: { learned: 1 } });
  });

  it("is not written with a fresh deck either", async () => {
    const memory = memoryCloud({ me: { marks: { dag: { learned: 1 } } } });
    const page = await open(memory, deckOf());
    memory.user("me");
    memory.arrive();
    await memory.confirm();
    expect(memory.saved("me")).toEqual({ seed: SEED, settings: deckOf().settings, marks: { dag: { learned: 1 } } });
    expect(page.learned()).toEqual(["dag"]);
  });
});

describe("the moment before a write shows up", () => {
  /** A followed account whose cloud shows writes only when told to. */
  async function late() {
    const all = await following(deckOf());
    all.memory.showWritesLate();
    return { ...all, shown: all.page.watch() };
  }

  it("shows quick grades at once, and never goes back when a snapshot lags behind the second", async () => {
    const { memory, page, shown } = await late();
    page.do(right("dag"));
    page.do(wrong("huis"));
    memory.showOldest();
    expect(page.top()).toBe("boek");
    await memory.confirm();
    expect(page.status()).toBe("syncing");
    memory.showOldest();
    await memory.confirm();
    expect(shown).toEqual(["2 huis", "3 boek"]);
    expect(page.page().history).toHaveLength(2);
    expect(page.status()).toBe("synced");
    expect(memory.saved("me")!.marks).toEqual({ dag: { learned: 1 }, huis: { missed: 2 } });
  });

  it("does not bring back a grade that was undone meanwhile", async () => {
    const { memory, page } = await late();
    page.do(right("dag"));
    page.do(undo);
    memory.showOldest();
    expect(page.top()).toBe("dag");
    await memory.confirm();
    expect(page.top()).toBe("dag");
    memory.showOldest();
    await memory.confirm();
    expect(page.learned()).toEqual([]);
  });

  it("keeps every action when the server refuses the write", async () => {
    const { memory, page } = await late();
    page.do(right("dag"));
    page.do({ type: "setDir", dir: "nl-en" });
    page.do(right("huis"));
    await memory.refuse();
    expect(page.status()).toBe("error");
    expect(page.deck().settings.dir).toBe("nl-en");
    expect(page.learned()).toEqual(["dag", "huis"]);
  });
});

describe("changes from another device", () => {
  it("combines what was learned and missed on both at once", async () => {
    const { memory, page } = await following(deckOf());
    page.do(right("dag"));
    page.do(wrong("huis"));
    elsewhere(memory, { marks: { boek: { learned: 1 }, eten: { missed: 2 } } });
    await memory.confirm();
    await memory.confirm();
    expect(page.read()).toMatchObject({ word: { id: "lopen" }, left: 1, right: 2, missed: 2 });
    expect(memory.saved("me")!.marks).toEqual(page.deck().marks);
  });

  it("lets learned win when the same word was missed there", async () => {
    const { memory, page } = await following(deckOf());
    page.do(right("dag"));
    elsewhere(memory, { marks: { dag: { missed: 1 } } });
    await memory.confirm();
    expect(page.read()).toMatchObject({ learned: 1, missed: 0 });
  });

  it("leaves this page's grades to be undone", async () => {
    const { memory, page } = await following(deckOf());
    page.do(right("dag"));
    await memory.confirm();
    elsewhere(memory, { marks: { huis: { learned: 2 } } });
    expect(page.top()).toBe("boek");
    page.do(undo);
    expect(page.top()).toBe("dag");
    await memory.confirm();
    expect(memory.saved("me")!.marks!.huis).toEqual({ learned: 2 });
    expect(page.learned()).toEqual(["huis"]);
  });

  it("clears undo when it starts another round or switches filter", async () => {
    for (const patch of [{ rounds: { all: 5 } }, { settings: { type: "n" } }] as Patch[]) {
      const { memory, page } = await following(deckOf());
      page.do(right("dag"));
      await memory.confirm();
      elsewhere(memory, patch);
      expect(page.page().history).toEqual([]);
    }
  });

  it("takes a reset, on a fresh card", async () => {
    const { memory, page } = await following(deckOf({ dag: { learned: 1 } }));
    const { step } = page.page();
    memory.saveElsewhere("me", deckOf({}, { all: 2, n: 2, v: 2 }));
    expect(page.read()).toMatchObject({ learned: 0, left: 5 });
    expect(page.page().step).toBe(step + 1);
    expect(memory.unconfirmed()).toEqual([]);
  });

  it("keeps the card on screen when only other words changed", async () => {
    const { memory, page } = await following(deckOf());
    const { step } = page.page();
    elsewhere(memory, { marks: { huis: { learned: 1 }, boek: { missed: 2 } } });
    expect(page.top()).toBe("dag");
    expect(page.page().step).toBe(step);
  });

  it("offers words forgotten there in the current round", async () => {
    const all = Object.fromEntries(WORDS.map((w) => [w.id, { learned: 1 }]));
    const { memory, page } = await following(deckOf(all));
    expect(page.read().ended).toBe("perfect");
    elsewhere(memory, { marks: { boek: null } });
    expect(page.top()).toBe("boek");
  });
});

describe("a document that disappears", () => {
  it("is written again, whole", async () => {
    const { memory, page } = await following(deckOf({ dag: { learned: 1 } }));
    const deck = page.deck();
    memory.deleteElsewhere("me");
    expect(page.deck()).toEqual(deck);
    await memory.confirm();
    expect(memory.saved("me")).toEqual({ seed: deck.seed, settings: deck.settings, marks: deck.marks });
    expect(page.status()).toBe("synced");
  });

  it("is written whole after a grade that was on its way brought it back", async () => {
    const { memory, page } = await following(deckOf({ dag: { learned: 1 } }));
    page.do(right("huis"));
    memory.deleteElsewhere("me");
    expect(page.learned()).toEqual(["dag", "huis"]);
    expect(memory.unconfirmed()).toHaveLength(1);
    await memory.confirm();
    expect(memory.saved("me")).toEqual({ marks: { huis: { learned: 2 } } });
    expect(page.learned()).toEqual(["dag", "huis"]);
    await memory.confirm();
    expect(memory.saved("me")).toMatchObject({ seed: SEED, marks: { dag: { learned: 1 }, huis: { learned: 2 } } });
    expect(page.status()).toBe("synced");
  });
});

describe("an account saved by an earlier version", () => {
  /** Nouns on screen and Verbs parked, with the fields the old code also had. */
  const old = {
    position: {
      dir: "nl-en", type: "n", mode: "type", queue: ["boek"], known: ["dag"], missed: ["huis"], total: 3, round: 2,
      parked: { v: { queue: [], known: ["eten"], missed: ["lopen"], total: 2, round: 1 } },
    },
    learned: ["dag", "eten"],
  } as const;
  const saved = () => structuredClone(old) as unknown as AccountDocument;

  it("is converted in one write that leaves the old fields alone", async () => {
    const memory = memoryCloud({ me: saved() });
    const page = await open(memory, blank());
    memory.user("me");
    memory.arrive();
    const deck = {
      seed: 99, settings: { dir: "nl-en", type: "n", mode: "type" }, rounds: { n: 1, v: 1 },
      marks: { dag: { learned: 2 }, eten: { learned: 2 }, huis: { missed: 2 }, lopen: { missed: 2 } },
    };
    expect(page.deck()).toEqual({ ...deck, words: {} });
    expect(page.read()).toMatchObject({ word: { id: "boek" }, left: 1, right: 1, missed: 1 });
    expect(memory.unconfirmed()).toEqual([deck]);
    await memory.confirm();
    expect(page.status()).toBe("synced");
    expect(memory.saved("me")).toEqual({ ...old, ...deck });
    page.do({ type: "setType", filter: "v" });
    expect(page.read()).toMatchObject({ left: 0, right: 1, missed: 1 });
  });

  it("also gets the words learned in this page, in that same write", async () => {
    const memory = memoryCloud({ me: saved() });
    const page = await open(memory, { ...blank(), marks: { boek: { learned: 1 }, dag: { learned: 2 } } });
    memory.user("me");
    memory.arrive();
    expect(memory.unconfirmed()).toHaveLength(1);
    expect(page.deck().marks).toMatchObject({ boek: { learned: 3 }, dag: { learned: 2 } });
  });

  it("is converted too when it takes the place of a newer deck, without losing a grade on its way", async () => {
    for (const grading of [false, true]) {
      const { memory, page } = await following(deckOf({ dag: { learned: 1 } }));
      if (grading) page.do(right("huis"));
      memory.saveElsewhere("me", saved());
      if (grading) await memory.confirm();
      expect(memory.unconfirmed()).toHaveLength(1);
      await memory.confirm();
      expect(page.status()).toBe("synced");
      expect(memory.saved("me")).toMatchObject({ ...old, seed: SEED, rounds: { n: 1, v: 1 } });
      expect(page.learned()).toEqual(grading ? ["dag", "eten", "huis"] : ["dag", "eten"]);
      expect(memory.saved("me")!.marks).toEqual(page.deck().marks);
    }
  });

  it("is not converted again, whatever the old fields say", async () => {
    const { memory, page } = await following({ ...saved(), ...deckOf({ lopen: { learned: 1 } }) });
    expect(page.deck()).toEqual(deckOf({ lopen: { learned: 1 } }));
    page.do(reset);
    await memory.confirm();
    expect(page.learned()).toEqual([]);
    expect(memory.saved("me")).toMatchObject(old);
  });
});

describe("leaving an account", () => {
  it("starts a fresh deck on a fresh card, and leaves the account's alone", async () => {
    const { memory, page } = await following(deckOf({ huis: { learned: 1 } }));
    const { step } = page.page();
    page.signOut();
    await memory.flush();
    expect(page.status()).toBe("signedOut");
    expect(page.page()).toMatchObject({ step: step + 1, history: [], deck: { rounds: {}, marks: {} } });
    expect(page.deck().seed).not.toBe(SEED);
    page.do(right(page.top()!));
    expect(memory.unconfirmed()).toEqual([]);
    expect(memory.saved("me")!.marks).toEqual({ huis: { learned: 1 } });
  });

  it("finds the same cards in the same order on signing in again", async () => {
    const { memory, page } = await following(deckOf());
    page.do(right("dag"));
    await memory.confirm();
    const deck = page.deck();
    page.signOut();
    await memory.flush();
    page.signIn();
    memory.arrive();
    expect(page.deck()).toEqual(deck);
    expect(orderOf(page.deck())).toBe("huis boek eten lopen");
  });

  it("never carries one account's words into the next", async () => {
    const { memory, page } = await following(deckOf({ huis: { learned: 1 } }));
    memory.user("you");
    memory.arrive();
    await memory.confirm();
    expect(memory.saved("you")).not.toHaveProperty("marks");
    expect(page.learned()).toEqual([]);
    expect(memory.saved("me")!.marks).toEqual({ huis: { learned: 1 } });
  });

  it.each(["confirm", "refuse"] as const)("ignores the server's answer (%s) to a write of the old account", async (answer) => {
    const { memory, page } = await following(deckOf());
    page.do(right("dag"));
    memory.user(null);
    await memory[answer]();
    expect(page.status()).toBe("signedOut");
    expect(page.learned()).toEqual([]);
    expect(memory.unconfirmed()).toEqual([]);
  });

  it("stops listening and saving when the page closes", async () => {
    const { memory, page } = await following(deckOf());
    page.close();
    expect(memory.watching()).toBe(false);
    const shown = page.watch();
    memory.saveElsewhere("me", deckOf({ dag: { learned: 1 } }));
    memory.user(null);
    expect(shown).toEqual([]);
    page.do(right("dag"));
    expect(memory.unconfirmed()).toEqual([]);
    expect(page.status()).toBe("synced");
  });

  it("can start again after stopping, as StrictMode does", async () => {
    const memory = memoryCloud({ me: deckOf() });
    memory.user("me");
    const store = createStore(rules, async () => memory.cloud, blank());
    store.start()();
    const stop = store.start();
    await memory.flush();
    memory.arrive();
    expect(store.getState()).toMatchObject({ status: "synced", ready: true });
    stop();
    expect(memory.watching()).toBe(false);
  });
});
