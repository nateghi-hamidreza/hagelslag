import { describe, expect, it } from "vitest";
import { WORDS } from "../data/words";
import { createDeck, type DeckState } from "./deck";
import { diff, merge, toCloud } from "./sync";

const rules = createDeck(WORDS);
const { reducer } = rules;

const deck = (queue: string[], learned: string[] = []): DeckState => ({
  dir: "en-nl", type: "all", mode: "swipe", queue, known: [], missed: [],
  total: queue.length, round: 1, step: 0, learned, parked: {}, seed: 1,
});
const right = (s: DeckState) => reducer(s, { type: "grade", id: s.queue[0], ok: true });

describe("diff", () => {
  it("is null when nothing changed, whatever the key order", () => {
    const s: DeckState = { ...deck(["dag"]), parked: { n: { queue: ["huis"], known: [], missed: [], total: 1, round: 1 } } };
    const cloud = toCloud(s);
    const sorted = JSON.parse(JSON.stringify({
      ...cloud,
      position: Object.fromEntries(Object.entries(cloud.position).sort(([a], [b]) => a.localeCompare(b))),
    }));
    expect(diff(sorted, cloud)).toBeNull();
  });

  it("takes an undone word out of the account, and never uploads the undo history", () => {
    const graded = right(deck(["dag", "huis"]));
    const change = diff(toCloud(graded), toCloud(reducer(graded, { type: "undo" })));
    expect(change).toMatchObject({ added: [], removed: ["dag"], position: { queue: ["dag", "huis"] } });
    expect(change!.position).not.toHaveProperty("history");
  });

  it("lists words learned and forgotten", () => {
    const change = diff(toCloud(deck([], ["dag", "huis"])), toCloud(deck([], ["huis", "boek"])));
    expect(change).toEqual({ position: null, added: ["boek"], removed: ["dag"] });
  });
});

describe("merge", () => {
  it("uploads this device's deck when the account has none", () => {
    const local = deck(["dag"], ["huis"]);
    expect(merge(rules, null, null, local)).toBe(local);
  });

  it("adds learned words on first sign-in and keeps the account's round", () => {
    const s = merge(rules, toCloud(deck(["huis", "boek"], ["dag"])), null, deck(["dag", "boek"], ["huis"]));
    expect(s.learned.sort()).toEqual(["dag", "huis"]);
    expect(s.queue).toEqual(["boek"]);
  });

  it("keeps words learned on two devices at once", () => {
    const base = deck(["dag", "huis", "boek"]);
    const remote = deck(["dag", "boek"], ["huis"]);
    const s = merge(rules, toCloud(remote), toCloud(base), right(base));
    expect(s.learned.sort()).toEqual(["dag", "huis"]);
    expect(s.queue).toEqual(["boek"]);
  });

  it("takes the other device's changes, including a start over", () => {
    const base = deck(["boek"], ["dag", "huis"]);
    const s = merge(rules, toCloud(deck(["huis", "dag", "boek"])), toCloud(base), base);
    expect(s.learned).toEqual([]);
    expect(s.queue).toEqual(["huis", "dag", "boek"]);
    expect(s.step).toBe(base.step + 1);
  });

  it("leaves the card alone when nothing changed", () => {
    const local = { ...deck(["dag"]), step: 7 };
    expect(merge(rules, toCloud(local), toCloud(local), local)).toEqual(local);
  });

  it("takes words learned on the other device out of parked rounds too", () => {
    const parked = { n: { queue: ["huis", "boek"], known: [], missed: ["dag"], total: 3, round: 1 } };
    const base: DeckState = { ...deck(["eten"]), type: "v", parked };
    const s = merge(rules, { ...toCloud(base), learned: ["huis", "dag"] }, toCloud(base), base);
    expect(s.parked.n).toMatchObject({ queue: ["boek"], missed: [] });
  });

  it("still offers words another device forgot while this one finished its round", () => {
    const small = createDeck(WORDS.filter((w) => ["dag", "huis", "boek"].includes(w.id)));
    const base = deck(["boek"], ["dag", "huis"]);
    const s = merge(small, toCloud(small.reducer(base, { type: "reset" })), toCloud(base), right(base));
    expect(s.learned).toEqual(["boek"]);
    expect(small.read(s).ended).toBe("more");
    expect(small.reducer(s, { type: "nextRound" }).queue.sort()).toEqual(["dag", "huis"]);
  });
});
