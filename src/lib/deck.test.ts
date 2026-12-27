import { describe, expect, it } from "vitest";
import type { Word } from "../data/words";
import { createDeck, type DeckAction, type DeckState, type TypeFilter } from "./deck";

const word = (t: Word["t"]) => (id: string): Word => ({ id, t, topic: "", nl: id, en: id });
const WORDS = [...["dag", "huis", "boek"].map(word("n")), ...["eten", "lopen"].map(word("v"))];
const NOUNS = ["dag", "huis", "boek"];

const rules = createDeck(WORDS);
const { reducer, read } = rules;

const run = (s: DeckState, ...actions: DeckAction[]) => actions.reduce(reducer, s);
const to = (filter: TypeFilter): DeckAction => ({ type: "setType", filter });
const nextRound: DeckAction = { type: "nextRound" };
const startOver: DeckAction = { type: "startOver" };
const undo: DeckAction = { type: "undo" };

/** Grades these words of the current round, whatever order they were shuffled into. */
const grade = (s: DeckState, ok: boolean, ...ids: string[]) =>
  ids.reduce((d, id) => {
    expect(d.queue).toContain(id);
    return reducer({ ...d, queue: [id, ...d.queue.filter((q) => q !== id)] }, { type: "grade", id, ok });
  }, s);
const right = (s: DeckState, ...ids: string[]) => grade(s, true, ...ids);
const wrong = (s: DeckState, ...ids: string[]) => grade(s, false, ...ids);

const sorted = (ids: string[]) => [...ids].sort();
const start = () => rules.fresh(1);
const nouns = () => run(start(), to("n"));

describe("a fresh deck", () => {
  it("holds every word, in an order set by the seed", () => {
    expect(sorted(start().queue)).toEqual(sorted(WORDS.map((w) => w.id)));
    expect(rules.fresh(1)).toEqual(rules.fresh(1));
    expect(new Set([1, 2, 3, 4, 5].map((seed) => rules.fresh(seed).queue.join())).size).toBeGreaterThan(1);
  });

  it("shuffles each round anew, the same way when replayed", () => {
    const s = start();
    expect(run(s, { type: "reset" })).toEqual(run(s, { type: "reset" }));
    expect(run(s, { type: "reset" }).seed).not.toBe(s.seed);
  });
});

describe("grade", () => {
  it("moves a learned card out of the round", () => {
    const s = right(start(), "dag");
    expect(s.queue).not.toContain("dag");
    expect(s).toMatchObject({ known: ["dag"], learned: ["dag"], missed: [] });
    expect(s.step).toBe(start().step + 1);
  });

  it("puts a missed card aside instead of showing it again this round", () => {
    const s = wrong(start(), "dag");
    expect(s.queue).not.toContain("dag");
    expect(s).toMatchObject({ missed: ["dag"], learned: [] });
  });

  it("is ignored when its word is no longer on screen", () => {
    const s = start();
    const verbs = run(s, to("v"));
    const noun = s.queue.find((id) => NOUNS.includes(id))!;
    expect(run(verbs, { type: "grade", id: noun, ok: true })).toBe(verbs);
  });
});

describe("rounds", () => {
  it("ends after one pass, and the next one holds the missed cards", () => {
    const end = right(wrong(nouns(), "dag", "boek"), "huis");
    expect(read(end)).toMatchObject({ word: undefined, left: 0, right: 1, missed: 2, ended: "more" });
    const s = run(end, nextRound);
    expect(sorted(s.queue)).toEqual(["boek", "dag"]);
    expect(s).toMatchObject({ round: 2, total: 2, known: [], missed: [], learned: ["huis"] });
  });

  it("keeps going round by round until nothing is missed", () => {
    let s = run(right(wrong(nouns(), "dag", "boek"), "huis"), nextRound);
    s = run(wrong(right(s, "dag"), "boek"), nextRound);
    s = right(s, "boek");
    expect(s.round).toBe(3);
    expect(read(s)).toMatchObject({ learned: 3, size: 3, ended: "cleared" });
  });

  it("brings back unlearned words the last round didn't hold, such as ones added to the list", () => {
    const old = createDeck(WORDS.filter((w) => w.id !== "boek"));
    const s = right(old.reducer(old.fresh(1), to("n")), "dag", "huis");
    expect(old.read(s).ended).toBe("perfect");
    expect(read(s)).toMatchObject({ missed: 0, learned: 2, size: 3, ended: "more" });
    expect(run(s, nextRound).queue).toEqual(["boek"]);
  });
});

describe("read", () => {
  it("tells what is on screen and how far the round is", () => {
    const s = wrong(right(nouns(), "dag"), "huis");
    expect(read(s)).toMatchObject({ word: { id: "boek" }, left: 1, right: 1, missed: 1, learned: 1, size: 3, ended: null });
    expect(read(s).progress).toBeCloseTo(2 / 3);
  });

  it("calls a first round without misses perfect", () => {
    expect(read(right(nouns(), ...NOUNS))).toMatchObject({ progress: 1, ended: "perfect" });
  });

  it("calls a filter whose words were all learned elsewhere cleared", () => {
    expect(read(run(right(start(), "eten", "lopen"), to("v"))).ended).toBe("cleared");
  });
});

describe("switching filter", () => {
  it("keeps each filter's round and resumes it when switching back", () => {
    const all = right(wrong(start(), "dag"), "huis");
    const verbs = right(run(all, to("v")), "eten");
    expect(verbs).toMatchObject({ type: "v", queue: ["lopen"] });

    const back = run(verbs, to("all"));
    expect(back.queue).toEqual(all.queue.filter((id) => id !== "eten"));
    expect(back).toMatchObject({ known: ["huis"], missed: ["dag"] });
    expect(run(back, to("v"))).toMatchObject({ queue: ["lopen"], known: ["eten"] });
  });

  it("keeps the round number of a parked filter, and starts a new one at 1", () => {
    const s = run(right(wrong(nouns(), "dag"), "huis", "boek"), nextRound, to("v"));
    expect(s.round).toBe(1);
    expect(run(s, to("n"))).toMatchObject({ round: 2, queue: ["dag"] });
  });
});

describe("learning is shared between filters", () => {
  it("a noun learned under Nouns counts and drops out under All", () => {
    const s = right(nouns(), "huis");
    expect(s.parked.all!.queue).not.toContain("huis");
    const all = run(s, to("all"));
    expect(all.queue).not.toContain("huis");
    expect(read(all).learned).toBe(1);
  });

  it("a filter opened for the first time skips words learned elsewhere", () => {
    expect(run(right(start(), "eten"), to("v")).queue).toEqual(["lopen"]);
  });

  it("a word learned elsewhere is no longer missed in a parked round", () => {
    const s = run(wrong(start(), "huis"), to("n"));
    expect(s.missed).toEqual(["huis"]);
    expect(run(right(run(s, nextRound), "huis"), to("all")).missed).toEqual([]);
  });
});

describe("missing is shared between filters", () => {
  it("a noun missed under Nouns waits for the next round under All", () => {
    let s = run(wrong(nouns(), "huis"), to("all"));
    expect(s).toMatchObject({ missed: ["huis"], total: 5 });
    expect(s.queue).not.toContain("huis");
    s = run(right(s, "dag", "boek", "eten", "lopen"), nextRound);
    expect(s.queue).toEqual(["huis"]);
  });

  it("a filter opened for the first time sets aside words missed elsewhere", () => {
    const s = run(wrong(start(), "huis"), to("n"));
    expect(sorted(s.queue)).toEqual(["boek", "dag"]);
    expect(s).toMatchObject({ missed: ["huis"], total: 3 });
  });

  it("a word is back in play once a filter starts its own next round, and only there", () => {
    const s = run(right(wrong(nouns(), "huis"), "dag", "boek"), nextRound, to("all"));
    expect(s.missed).toEqual(["huis"]);
    expect(run(s, to("n")).queue).toEqual(["huis"]);
  });

  it("a miss under All also leaves a Nouns round that is ahead", () => {
    // Start over under Nouns drops All's round, so All opens at round 1 while Nouns is on round 2.
    let s = run(right(wrong(run(nouns(), startOver), "huis"), "dag", "boek"), nextRound, to("all"));
    expect(s.round).toBe(1);
    s = run(wrong(s, "huis"), to("n"));
    expect(s).toMatchObject({ round: 2, queue: [], missed: ["huis"] });
  });

  it("looking at a filter that is rounds ahead leaves this round alone", () => {
    let s = right(wrong(start(), "huis"), "dag", "boek", "eten", "lopen");
    s = run(s, to("n"), to("all"));
    s = wrong(run(wrong(run(s, nextRound), "huis"), nextRound), "huis");
    s = run(s, to("n"), nextRound);
    expect(s).toMatchObject({ round: 2, queue: ["huis"] });
    expect(run(s, to("all"), to("n"))).toMatchObject({ round: 2, queue: ["huis"], missed: [] });
  });
});

describe("undo", () => {
  it("puts a card graded right back on top and forgets it", () => {
    const s = run(right(start(), "dag"), undo);
    expect(s.queue[0]).toBe("dag");
    expect(s).toMatchObject({ known: [], learned: [], step: start().step + 2 });
  });

  it("goes back card by card, misses included", () => {
    let s = run(wrong(right(nouns(), "dag"), "huis"), undo);
    expect(s).toMatchObject({ queue: ["huis", "boek"], missed: [], learned: ["dag"] });
    s = run(s, undo);
    expect(s).toMatchObject({ queue: ["dag", "huis", "boek"], learned: [] });
    expect(run(s, undo)).toBe(s);
  });

  it("puts the word back in the other filters' rounds", () => {
    const before = nouns();
    expect(run(wrong(before, "huis"), undo).parked).toEqual(before.parked);
    expect(run(right(before, "huis"), undo).parked).toEqual(before.parked);
  });

  it("stops at the start of a round and when switching filter", () => {
    const next = run(wrong(nouns(), ...NOUNS), nextRound);
    expect(run(next, undo)).toBe(next);
    const verbs = run(right(start(), "dag"), to("v"));
    expect(run(verbs, undo)).toBe(verbs);
    const back = run(verbs, to("all"));
    expect(run(back, undo)).toBe(back);
  });
});

describe("start over", () => {
  it("forgets only this filter's words and goes back to round 1", () => {
    let s = right(start(), "huis", "eten");
    s = run(right(wrong(run(s, to("n")), "dag"), "boek"), nextRound, startOver);
    expect(s).toMatchObject({ type: "n", round: 1, total: 3, known: [], missed: [], learned: ["eten"] });
    expect(sorted(s.queue)).toEqual(sorted(NOUNS));
  });

  it("keeps the place of a filter that shares no words, and restarts one that does", () => {
    const verbs = wrong(run(start(), to("v")), "eten");
    const s = run(verbs, to("n"), startOver);
    expect(run(s, to("v"))).toMatchObject({ queue: ["lopen"], missed: ["eten"] });
    expect(run(s, to("all"))).toMatchObject({ round: 1, total: 5, missed: ["eten"] });
    expect(run(verbs, to("all"), startOver).parked).toEqual({});
  });
});

describe("reset", () => {
  it("forgets every filter's progress but keeps the settings", () => {
    const s = run(right(start(), "dag", "eten"), { type: "setMode", mode: "type" }, to("v"), { type: "reset" });
    expect(s).toMatchObject({ type: "v", mode: "type", learned: [], parked: {}, round: 1, known: [], missed: [] });
    expect(sorted(s.queue)).toEqual(["eten", "lopen"]);
    expect(run(s, undo)).toBe(s);
  });
});
