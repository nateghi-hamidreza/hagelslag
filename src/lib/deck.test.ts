import { describe, expect, it } from "vitest";
import { deckReducer, learnedOf, type DeckAction, type DeckState } from "./deck";

const deck = (queue: string[]): DeckState => ({
  dir: "en-nl", type: "all", mode: "swipe", queue, known: [], missed: [],
  total: queue.length, round: 1, step: 0, learned: [], parked: {},
});

const run = (s: DeckState, ...actions: DeckAction[]) => actions.reduce(deckReducer, s);
const right: DeckAction = { type: "grade", ok: true };
const wrong: DeckAction = { type: "grade", ok: false };

describe("deckReducer grade", () => {
  it("moves a known card out of the round", () => {
    const s = run(deck(["dag", "huis"]), right);
    expect(s.queue).toEqual(["huis"]);
    expect(s.known).toEqual(["dag"]);
    expect(s.step).toBe(1);
  });

  it("puts a missed card aside instead of showing it again this round", () => {
    const s = run(deck(["dag", "huis", "boek"]), wrong);
    expect(s.queue).toEqual(["huis", "boek"]);
    expect(s.missed).toEqual(["dag"]);
  });

  it("ends the round after one pass, even with misses", () => {
    const s = run(deck(["dag", "huis", "boek"]), wrong, right, wrong);
    expect(s.queue).toEqual([]);
    expect(s.known).toEqual(["huis"]);
    expect(s.missed).toEqual(["dag", "boek"]);
  });
});

describe("rounds", () => {
  it("next round holds only the missed cards", () => {
    const end = run(deck(["dag", "huis", "boek"]), wrong, right, wrong);
    const s = run(end, { type: "nextRound", queue: end.missed });
    expect(s.round).toBe(2);
    expect(s.queue).toEqual(["dag", "boek"]);
    expect(s.total).toBe(2);
    expect(s.known).toEqual([]);
    expect(s.missed).toEqual([]);
    expect(s.learned).toEqual(["huis"]);
  });

  it("keeps going round by round until nothing is missed", () => {
    let s = run(deck(["dag", "huis", "boek"]), wrong, right, wrong);
    s = run(s, { type: "nextRound", queue: s.missed }, right, wrong);
    expect(s.missed).toEqual(["boek"]);
    s = run(s, { type: "nextRound", queue: s.missed }, right);
    expect(s.round).toBe(3);
    expect(s.queue).toEqual([]);
    expect(s.missed).toEqual([]);
  });

  it("start over goes back to round 1 with a full deck and drops unknown ids", () => {
    const later = { ...deck(["dag"]), round: 3, known: ["huis"], missed: ["huis"], learned: ["huis"] };
    const s = run(later, { type: "newRound", queue: ["huis", "boek", "nope"] });
    expect(s.round).toBe(1);
    expect(s.queue).toEqual(["huis", "boek"]);
    expect(s.learned).toEqual([]);
    expect(s.known).toEqual([]);
    expect(s.missed).toEqual([]);
  });
});

describe("switching word type", () => {
  it("keeps each filter's progress and resumes it when switching back", () => {
    let s = run(deck(["dag", "huis", "boek"]), wrong, right);
    s = run(s, { type: "setType", filter: "v", queue: ["lopen", "eten"] }, right);
    expect(s.type).toBe("v");
    expect(s.queue).toEqual(["eten"]);

    s = run(s, { type: "setType", filter: "all", queue: ["ignored"] });
    expect(s.queue).toEqual(["boek"]);
    expect(s.known).toEqual(["huis"]);
    expect(s.missed).toEqual(["dag"]);

    s = run(s, { type: "setType", filter: "v", queue: ["ignored"] });
    expect(s.queue).toEqual(["eten"]);
    expect(s.known).toEqual(["lopen"]);
  });

  it("keeps the round number of a parked filter", () => {
    let s = run(deck(["dag", "huis"]), wrong, right);
    s = run(s, { type: "nextRound", queue: s.missed });
    s = run(s, { type: "setType", filter: "n", queue: ["huis"] }, { type: "setType", filter: "all", queue: [] });
    expect(s.round).toBe(2);
    expect(s.queue).toEqual(["dag"]);
  });

  it("starts a never-seen filter at round 1", () => {
    const s = run(deck(["dag"]), { type: "setType", filter: "n", queue: ["huis", "boek"] });
    expect(s.round).toBe(1);
    expect(s.queue).toEqual(["huis", "boek"]);
  });
});

describe("learning is shared between filters", () => {
  it("a noun learned under Nouns counts and drops out under All", () => {
    let s = run(deck(["dag", "huis", "eten"]), { type: "setType", filter: "n", queue: ["huis", "dag"] }, right);
    expect(learnedOf(s, "n").learned).toBe(1);
    expect(learnedOf(s, "all").learned).toBe(1);

    s = run(s, { type: "setType", filter: "all", queue: [] });
    expect(s.queue).toEqual(["dag", "eten"]);
  });

  it("a filter started fresh skips words learned elsewhere", () => {
    const s = run(deck(["eten", "huis"]), right, { type: "setType", filter: "v", queue: ["eten", "lopen"] });
    expect(s.queue).toEqual(["lopen"]);
  });

  it("drops a word learned elsewhere from a parked round's missed cards", () => {
    let s = run(deck(["huis", "eten"]), wrong, right);
    s = run(s, { type: "setType", filter: "n", queue: ["huis"] }, { type: "nextRound", queue: ["huis"] }, right);
    s = run(s, { type: "setType", filter: "all", queue: [] });
    expect(s.missed).toEqual([]);
  });

  it("start over forgets only this filter's words", () => {
    let s = run(deck(["huis", "eten"]), right, right, { type: "setType", filter: "n", queue: ["huis"] });
    s = run(s, { type: "newRound", queue: ["huis"] });
    expect(s.learned).toEqual(["eten"]);
    expect(s.queue).toEqual(["huis"]);
  });
});

describe("missing is shared between filters", () => {
  const to = (filter: "all" | "n", queue: string[] = []): DeckAction => ({ type: "setType", filter, queue });

  it("a noun missed under Nouns waits for the next round under All", () => {
    let s = run(deck(["dag", "huis", "eten"]), to("n", ["huis", "dag"]), wrong, to("all"));
    expect(s).toMatchObject({ queue: ["dag", "eten"], missed: ["huis"], total: 3 });
    s = run(s, right, right, { type: "nextRound", queue: s.missed });
    expect(s.queue).toEqual(["huis"]);
  });

  it("a filter started fresh sets aside words missed elsewhere", () => {
    const s = run(deck(["huis", "eten", "dag"]), wrong, to("n", ["dag", "huis"]));
    expect(s).toMatchObject({ queue: ["dag"], missed: ["huis"], total: 2 });
  });

  it("a word is back in play once the other filter starts its next round", () => {
    let s = run(deck(["huis"]), wrong, to("n", ["huis", "dag"]), to("all"));
    s = run(s, { type: "nextRound", queue: s.missed }, to("n"), to("all"));
    expect(s.queue).toEqual(["huis"]);
  });

  it("a saved round that lacks misses from a finished All is finished too", () => {
    const saved: DeckState = {
      ...deck([]), missed: ["dag", "huis", "eten"], total: 3,
      parked: {
        n: { queue: ["huis"], known: [], missed: ["dag"], total: 2, round: 1 },
        v: { queue: ["eten"], known: [], missed: [], total: 1, round: 1 },
      },
    };
    const verbs = run(saved, { type: "setType", filter: "v", queue: [] });
    expect(verbs).toMatchObject({ queue: [], missed: ["eten"], round: 1 });
    // All is parked now, and still counts.
    expect(run(verbs, to("n"))).toMatchObject({ queue: [], missed: ["dag", "huis"], round: 1 });
  });

  it("a filter a round ahead keeps its cards", () => {
    let s = run(deck(["huis"]), wrong, to("n", ["huis"]));
    s = run(s, { type: "nextRound", queue: s.missed }, to("all"), to("n"));
    expect(s).toMatchObject({ queue: ["huis"], missed: [], round: 2 });
  });

  it("undoing a miss puts the word back in the other filter's round", () => {
    const s = run(deck(["dag", "huis"]), to("n", ["huis", "dag"]), wrong, { type: "undo" }, to("all"));
    expect(s).toMatchObject({ queue: ["dag", "huis"], missed: [] });
  });
});

describe("undo", () => {
  const undo: DeckAction = { type: "undo" };

  it("puts a card graded right back on top and forgets it", () => {
    const s = run(deck(["dag", "huis"]), right, undo);
    expect(s).toMatchObject({ queue: ["dag", "huis"], known: [], learned: [], step: 2 });
  });

  it("goes back card by card, misses included", () => {
    let s = run(deck(["dag", "huis"]), right, wrong, undo);
    expect(s).toMatchObject({ queue: ["huis"], missed: [], learned: ["dag"] });
    s = run(s, undo);
    expect(s).toMatchObject({ queue: ["dag", "huis"], learned: [] });
    expect(run(s, undo)).toBe(s);
  });

  it("stops at the start of a round and when switching filter", () => {
    const end = run(deck(["dag"]), wrong);
    const next = run(end, { type: "nextRound", queue: end.missed });
    expect(run(next, undo)).toBe(next);
    let s = run(deck(["dag", "huis"]), right, { type: "setType", filter: "v", queue: ["eten"] });
    expect(run(s, undo)).toBe(s);
    s = run(s, right, { type: "setType", filter: "all", queue: [] });
    expect(run(s, undo)).toBe(s);
  });
});

describe("reset", () => {
  it("forgets every filter's progress but keeps the settings", () => {
    let s = run(deck(["dag", "eten"]), right, right, { type: "setMode", mode: "type" }, { type: "setType", filter: "v", queue: ["eten"] });
    s = run(s, { type: "reset", queue: ["eten", "lopen"] });
    expect(s).toMatchObject({ type: "v", mode: "type", learned: [], parked: {}, round: 1, queue: ["eten", "lopen"], known: [], missed: [] });
    expect(run(s, { type: "undo" })).toBe(s);
  });
});
