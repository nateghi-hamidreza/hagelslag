import { describe, expect, it } from "vitest";
import { deckReducer, type DeckAction, type DeckState } from "./deck";

const deck = (queue: string[]): DeckState => ({
  dir: "en-nl", type: "all", mode: "swipe", queue, known: [], missed: [],
  total: queue.length, round: 1, deckSize: queue.length, step: 0,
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
    expect(s.deckSize).toBe(3);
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
    const later = { ...deck(["dag"]), round: 3, known: ["huis"], missed: ["huis"] };
    const s = run(later, { type: "newRound", queue: ["huis", "boek", "nope"] });
    expect(s.round).toBe(1);
    expect(s.queue).toEqual(["huis", "boek"]);
    expect(s.deckSize).toBe(2);
    expect(s.known).toEqual([]);
    expect(s.missed).toEqual([]);
  });
});
