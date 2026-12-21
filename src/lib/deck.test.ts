import { describe, expect, it } from "vitest";
import { deckReducer, RETRY_GAP, type DeckState } from "./deck";

const deck = (queue: string[]): DeckState => ({
  dir: "en-nl", type: "all", mode: "swipe", queue, known: [], missed: [], total: queue.length, step: 0,
});

describe("deckReducer grade", () => {
  it("moves a known card out of the queue", () => {
    const s = deckReducer(deck(["dag", "huis"]), { type: "grade", ok: true });
    expect(s.queue).toEqual(["huis"]);
    expect(s.known).toEqual(["dag"]);
    expect(s.step).toBe(1);
  });

  it("puts a missed card back a few cards later and remembers it", () => {
    const s = deckReducer(deck(["dag", "huis", "boek", "kat", "hond"]), { type: "grade", ok: false });
    expect(s.queue.indexOf("dag")).toBe(RETRY_GAP);
    expect(s.missed).toEqual(["dag"]);
    expect(s.known).toEqual([]);
  });

  it("keeps the last card in play when it is missed", () => {
    const s = deckReducer(deck(["dag"]), { type: "grade", ok: false });
    expect(s.queue).toEqual(["dag"]);
    expect(s.step).toBe(1);
  });
});

describe("deckReducer newRound", () => {
  it("resets progress and drops unknown ids", () => {
    const played = { ...deck(["dag"]), known: ["huis"], missed: ["huis"] };
    const s = deckReducer(played, { type: "newRound", queue: ["huis", "nope"] });
    expect(s.queue).toEqual(["huis"]);
    expect(s.known).toEqual([]);
    expect(s.missed).toEqual([]);
  });
});
