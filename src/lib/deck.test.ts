import { describe, expect, it } from "vitest";
import type { Word } from "../data/words";
import { apply, createRules, type Deck, type DeckAction, type Page, type TypeFilter, type WordEntry } from "./deck";

const word = (t: Word["t"]) => (id: string): Word => ({ id, t, nl: id, en: id });
const WORDS = [...["dag", "huis", "boek"].map(word("n")), ...["eten", "lopen"].map(word("v"))];
const NOUNS = ["dag", "huis", "boek"];
const VERBS = ["eten", "lopen"];

const rules = createRules(WORDS);

const page = (deck: Deck = rules.fresh(1)): Page => ({ deck, history: [], step: 0 });
const run = (p: Page, ...actions: DeckAction[]) => actions.reduce(rules.play, p);
const read = (p: Page) => rules.read(p.deck);
const top = (p: Page) => read(p).word!.id;
const to = (filter: TypeFilter): DeckAction => ({ type: "setType", filter });
const nextRound: DeckAction = { type: "nextRound" };
const startOver: DeckAction = { type: "startOver" };
const undo: DeckAction = { type: "undo" };
const reset: DeckAction = { type: "reset" };

/** The words still to go, in order, found by grading them all. */
function left(p: Page): string[] {
  const ids: string[] = [];
  for (; read(p).word; p = run(p, { type: "grade", id: top(p), ok: false })) ids.push(top(p));
  return ids;
}
const sorted = (ids: string[]) => [...ids].sort();

/** Grades these words of the current round, whatever their order: under a seed that puts each one on top. */
const grade = (p: Page, ok: boolean, ...ids: string[]) =>
  ids.reduce((q, id) => {
    expect(left(q)).toContain(id);
    let seed = 0;
    while (rules.read({ ...q.deck, seed }).word!.id !== id) seed++;
    const { patch, history } = rules.act({ ...q, deck: { ...q.deck, seed } }, { type: "grade", id, ok })!;
    return rules.show(q, apply(q.deck, patch), history);
  }, p);
const right = (p: Page, ...ids: string[]) => grade(p, true, ...ids);
const wrong = (p: Page, ...ids: string[]) => grade(p, false, ...ids);
/** Grades the word on screen. */
const top1 = (p: Page, ok: boolean) => run(p, { type: "grade", id: top(p), ok });

const nouns = () => run(page(), to("n"));

describe("apply", () => {
  const deck: Deck = { ...rules.fresh(1), rounds: { n: 3 }, marks: { dag: { learned: 2, missed: 1 }, huis: { missed: 4 } } };

  it("changes only the fields in the patch, and null deletes", () => {
    const patch = { rounds: { all: 5 }, marks: { dag: { learned: null }, huis: null, boek: { missed: 6 } } };
    const next = apply(deck, patch);
    expect(next).toEqual({ ...deck, rounds: { n: 3, all: 5 }, marks: { dag: { missed: 1 }, boek: { missed: 6 } } });
    expect(apply(next, patch)).toEqual(next);
    expect(deck.marks.huis).toEqual({ missed: 4 });
  });
});

describe("the order of the cards", () => {
  it("holds every word once, in an order set by the seed", () => {
    expect(sorted(left(page()))).toEqual(sorted([...NOUNS, ...VERBS]));
    expect(left(page())).toEqual(left(page()));
    expect(new Set([1, 2, 3, 4, 5].map((seed) => left(page(rules.fresh(seed))).join())).size).toBeGreaterThan(1);
  });

  it("does not depend on the order of the list or the marks", () => {
    const other = createRules([...WORDS].reverse());
    expect(other.read(rules.fresh(1)).word).toEqual(rules.read(rules.fresh(1)).word);
  });

  it("is new for every round", () => {
    const orders = new Set<string>();
    let p = page();
    for (let i = 0; i < 6; i++) {
      orders.add(left(p).join());
      p = run(p, reset);
    }
    expect(orders.size).toBeGreaterThan(3);
  });
});

describe("grade", () => {
  it("saves one number for a learned word", () => {
    const p = page();
    const id = top(p);
    expect(rules.act(p, { type: "grade", id, ok: true })!.patch).toEqual({ marks: { [id]: { learned: 1 } } });
    expect(left(top1(p, true))).toEqual(left(p).slice(1));
    expect(read(top1(p, true))).toMatchObject({ right: 1, learned: 1, missed: 0 });
  });

  it("puts a missed card aside instead of showing it again this round", () => {
    const p = wrong(page(), "dag");
    expect(left(p)).not.toContain("dag");
    expect(p.deck.marks).toEqual({ dag: { missed: 1 } });
    expect(read(p)).toMatchObject({ missed: 1, learned: 0 });
  });

  it("numbers from the highest number in the deck, whether a mark or a round", () => {
    const deck = { ...rules.fresh(1), rounds: { v: 7 }, marks: { gone: { learned: 3 } } };
    expect(Object.values(top1(page(deck), true).deck.marks)).toContainEqual({ learned: 8 });
  });

  it("is ignored when its word is not on screen", () => {
    const p = page();
    expect(run(p, { type: "grade", id: left(p)[1], ok: true })).toBe(p);
    const verbs = run(p, to("v"));
    expect(run(verbs, { type: "grade", id: "dag", ok: true })).toBe(verbs);
  });
});

describe("settings", () => {
  it("writes only the setting, and nothing when it is already chosen", () => {
    const p = page();
    expect(rules.act(p, to("n"))!.patch).toEqual({ settings: { type: "n" } });
    expect(rules.act(p, { type: "setDir", dir: "nl-en" })!.patch).toEqual({ settings: { dir: "nl-en" } });
    expect(rules.act(p, { type: "setMode", mode: "type" })!.patch).toEqual({ settings: { mode: "type" } });
    for (const same of [to("all"), { type: "setDir", dir: "en-nl" }, { type: "setMode", mode: "swipe" }] as DeckAction[]) {
      expect(run(p, same)).toBe(p);
    }
  });
});

describe("rounds", () => {
  it("ends after one pass, and the next one holds the missed cards", () => {
    const end = right(wrong(nouns(), "dag", "boek"), "huis");
    expect(read(end)).toMatchObject({ word: undefined, left: 0, right: 1, missed: 2, ended: "more" });
    const p = run(end, nextRound);
    expect(p.deck.rounds).toEqual({ n: 4 });
    expect(sorted(left(p))).toEqual(["boek", "dag"]);
    expect(read(p)).toMatchObject({ left: 2, right: 0, missed: 0, learned: 1, progress: 0 });
  });

  it("keeps going round by round until nothing is missed", () => {
    let p = run(right(wrong(nouns(), "dag", "boek"), "huis"), nextRound);
    p = run(wrong(right(p, "dag"), "boek"), nextRound);
    expect(left(p)).toEqual(["boek"]);
    expect(read(right(p, "boek"))).toMatchObject({ learned: 3, size: 3, ended: "cleared" });
  });

  it("shows words added to the list in the current round", () => {
    const old = createRules(WORDS.filter((w) => w.id !== "boek"));
    const p = right(nouns(), "dag", "huis");
    expect(old.read(p.deck).ended).toBe("perfect");
    expect(read(p)).toMatchObject({ left: 1, learned: 2, size: 3, ended: null });
    expect(top(p)).toBe("boek");
  });
});

describe("read", () => {
  it("tells what is on screen and how far the round is", () => {
    const p = wrong(right(nouns(), "dag"), "huis");
    expect(read(p)).toMatchObject({ word: { id: "boek" }, left: 1, right: 1, missed: 1, learned: 1, size: 3, ended: null });
    expect(read(p).progress).toBeCloseTo(2 / 3);
  });

  it("counts a word that is both learned and missed as learned", () => {
    const deck: Deck = { ...rules.fresh(1), marks: { dag: { learned: 1, missed: 2 } } };
    expect(rules.read(deck)).toMatchObject({ left: 4, right: 1, missed: 0, learned: 1 });
  });

  it("calls a filter learned without a miss perfect, also when that happened elsewhere", () => {
    expect(read(right(nouns(), ...NOUNS))).toMatchObject({ progress: 1, ended: "perfect" });
    expect(read(run(right(page(), ...VERBS), to("v"))).ended).toBe("perfect");
  });

  it("never calls it perfect once a word was missed", () => {
    const p = run(right(wrong(nouns(), "dag"), "huis", "boek"), nextRound);
    expect(read(right(p, "dag")).ended).toBe("cleared");
    expect(read(run(right(p, "dag"), to("all"), to("n"))).ended).toBe("cleared");
  });

  it("handles a filter without words", () => {
    const verbless = createRules(WORDS.filter((w) => w.t === "n"));
    const p = verbless.play(page(), to("v"));
    expect(verbless.read(p.deck)).toMatchObject({ word: undefined, size: 0, left: 0, progress: 0, ended: "cleared" });
  });
});

describe("switching filter", () => {
  it("keeps each filter's round and resumes it when switching back", () => {
    const all = right(wrong(page(), "dag"), "huis");
    const verbs = right(run(all, to("v")), "eten");
    expect(left(verbs)).toEqual(["lopen"]);
    const back = run(verbs, to("all"));
    expect(left(back)).toEqual(left(all).filter((id) => id !== "eten"));
    // Eten was learned during this round too, though under Verbs.
    expect(read(back)).toMatchObject({ right: 2, missed: 1 });
  });

  it("keeps the round of the other filter", () => {
    const p = run(right(wrong(nouns(), "dag"), "huis", "boek"), nextRound, to("v"));
    expect(sorted(left(p))).toEqual(VERBS);
    expect(left(run(p, to("n")))).toEqual(["dag"]);
  });

  it("opens a filter late in the round that All has reached", () => {
    let p = right(wrong(page(), "dag", "eten"), "huis", "boek", "lopen");
    p = run(p, nextRound, to("n"));
    expect(read(p)).toMatchObject({ left: 1, right: 0, missed: 0, learned: 2, progress: 0, ended: null });
    expect(left(p)).toEqual(["dag"]);
  });
});

describe("learning and missing are shared between filters", () => {
  it("a noun learned under Nouns counts and drops out under All", () => {
    const all = run(right(nouns(), "huis"), to("all"));
    expect(left(all)).not.toContain("huis");
    expect(read(all)).toMatchObject({ learned: 1, right: 1 });
  });

  it("a word learned elsewhere is no longer missed", () => {
    const p = run(wrong(page(), "huis"), to("n"));
    expect(read(p).missed).toBe(1);
    expect(read(run(right(run(p, nextRound), "huis"), to("all"))).missed).toBe(0);
  });

  it("a noun missed under Nouns waits for the next round under All", () => {
    let p = run(wrong(nouns(), "huis"), to("all"));
    expect(read(p)).toMatchObject({ missed: 1, left: 4 });
    expect(left(p)).not.toContain("huis");
    p = run(right(p, "dag", "boek", "eten", "lopen"), nextRound);
    expect(left(p)).toEqual(["huis"]);
  });

  it("the next round under Nouns brings the missed nouns back under All too, but no verbs", () => {
    const verbs = wrong(run(page(), to("v")), "eten");
    const p = run(right(wrong(run(verbs, to("n")), "huis"), "dag", "boek"), nextRound);
    expect(left(p)).toEqual(["huis"]);
    expect(read(run(p, to("v")))).toMatchObject({ left: 1, missed: 1 });
    expect(sorted(left(run(p, to("all"))))).toEqual(["huis", "lopen"]);
    expect(read(run(p, to("all")))).toMatchObject({ left: 2, missed: 1 });
  });

  it("the next round under All brings the missed words back under every filter", () => {
    const p = run(wrong(page(), ...NOUNS, ...VERBS), nextRound);
    expect(sorted(left(run(p, to("n"))))).toEqual(sorted(NOUNS));
    expect(sorted(left(run(p, to("v"))))).toEqual(VERBS);
  });

  it("All is done once every other filter is, also after its own next round", () => {
    let p = run(wrong(page(), ...NOUNS, ...VERBS), nextRound, to("n"));
    p = run(wrong(p, ...NOUNS), to("v"));
    p = run(right(p, ...VERBS), to("all"));
    expect(read(p)).toMatchObject({ left: 0, right: 2, missed: 3, ended: "more" });
  });

  it("All counts the other filters together, whatever was done", () => {
    let p = page();
    const filters: TypeFilter[] = ["n", "all", "v", "n", "o", "v", "all"];
    for (let i = 0; i < 200; i++) {
      p = run(p, to(filters[(i * 5 + (i >> 3)) % filters.length]));
      if (read(p).word) p = top1(p, i % 7 === 0);
      else p = run(p, i % 11 === 0 ? startOver : nextRound);
      const all = read(run(p, to("all")));
      const parts = (["n", "v", "o"] as const).map((t) => read(run(p, to(t))));
      for (const count of ["left", "right", "missed", "learned", "size"] as const)
        expect(all[count]).toBe(parts.reduce((sum, part) => sum + part[count], 0));
    }
  });
});

describe("undo", () => {
  it("puts a card back on top and forgets the grade", () => {
    for (const ok of [true, false]) {
      const p = page();
      const back = run(top1(p, ok), undo);
      expect(left(back)).toEqual(left(p));
      expect(read(back)).toEqual(read(p));
      expect(back.history).toEqual([]);
    }
  });

  it("goes back card by card to the start of the round", () => {
    const p = nouns();
    const [first, second] = left(p);
    let q = run(top1(top1(p, true), false), undo);
    expect(top(q)).toBe(second);
    expect(read(q)).toMatchObject({ learned: 1, missed: 0 });
    q = run(q, undo);
    expect(top(q)).toBe(first);
    expect(run(q, undo)).toBe(q);
  });

  it("restores the miss of an earlier round", () => {
    const p = run(wrong(nouns(), ...NOUNS), nextRound);
    const id = top(p);
    const before = p.deck.marks[id];
    expect(top1(p, false).deck.marks[id]).not.toEqual(before);
    expect(run(top1(p, false), undo).deck).toEqual(p.deck);
  });

  it("stops at the start of a round and when switching filter", () => {
    const next = run(wrong(nouns(), ...NOUNS), nextRound);
    expect(run(next, undo)).toBe(next);
    const back = run(right(page(), "dag"), to("v"), to("all"));
    expect(run(back, undo)).toBe(back);
  });

  it("survives a change of direction or mode", () => {
    expect(run(right(page(), "dag"), { type: "setMode", mode: "type" }, { type: "setDir", dir: "nl-en" }).history).toHaveLength(1);
  });

  it("drops only the grades that another change overtook", () => {
    const p = wrong(right(page(), "dag"), "huis");
    const q = rules.show(p, apply(p.deck, { marks: { dag: { learned: 9 }, boek: { learned: 10 } } }));
    expect(q.history.map((g) => g.id)).toEqual(["huis"]);
  });

  it("is over when another deck takes this one's place, even with the same numbers", () => {
    const p = right(page(), "dag");
    expect(rules.show(p, { ...p.deck, seed: 2 }).history).toEqual([]);
  });
});

describe("step", () => {
  it("goes up for every other card, also when the same word returns", () => {
    const p = page();
    const graded = top1(p, true);
    expect(graded.step).toBe(1);
    const back = run(graded, undo);
    expect(top(back)).toBe(top(p));
    expect(back.step).toBe(2);
  });

  it("goes up when the next round begins with the word that ended this one", () => {
    const single = createRules([WORDS[0]]);
    let p = single.play(page(), { type: "grade", id: "dag", ok: false });
    const { step } = p;
    p = single.play(p, nextRound);
    expect(single.read(p.deck).word!.id).toBe("dag");
    expect(p.step).toBe(step + 1);
    expect(single.play(p, reset).step).toBe(step + 2);
  });

  it("stays when the card on screen does", () => {
    const p = page();
    expect(run(p, { type: "setMode", mode: "type" }, { type: "setDir", dir: "nl-en" }).step).toBe(p.step);
    expect(rules.show(p, apply(p.deck, { marks: { [left(p)[2]]: { learned: 1 } } })).step).toBe(p.step);
  });
});

describe("start over", () => {
  it("forgets only this filter's words and begins its round again", () => {
    let p = run(right(page(), "huis", "eten"), to("n"));
    p = run(right(wrong(p, "dag"), "boek"), nextRound, startOver);
    expect(p.deck.marks).toEqual({ eten: { learned: 2 } });
    expect(read(p)).toMatchObject({ left: 3, right: 0, missed: 0, learned: 0 });
    expect(p.history).toEqual([]);
  });

  it("keeps the place of the other filters, where the words come back", () => {
    const verbs = wrong(run(page(), to("v")), "eten");
    const p = run(right(run(verbs, to("n")), "dag"), startOver);
    expect(p.deck.rounds).toEqual({ n: 3 });
    expect(read(run(p, to("v")))).toMatchObject({ left: 1, missed: 1 });
    expect(sorted(left(run(p, to("all"))))).toEqual(sorted([...NOUNS, "lopen"]));
    expect(read(run(p, to("all"))).missed).toBe(1);
  });

  it("does the same as reset under All", () => {
    const p = wrong(right(page(), "dag"), "eten");
    expect(run(p, startOver)).toEqual(run(p, reset));
  });
});

describe("reset", () => {
  it("forgets every filter's progress but keeps the settings", () => {
    const deck = { ...rules.fresh(1), marks: { gone: { learned: 6 } } };
    const p = run(right(page(deck), "dag", "eten"), { type: "setMode", mode: "type" }, to("v"), reset);
    expect(p.deck).toEqual({
      seed: 1, settings: { dir: "en-nl", type: "v", mode: "type" }, rounds: { all: 9, n: 9, v: 9, o: 9 }, marks: {}, words: {},
    });
    expect(sorted(left(p))).toEqual(VERBS);
    expect(run(p, undo)).toBe(p);
  });
});

describe("join", () => {
  it("adds only the words learned here that the account hasn't learned, all with its next number", () => {
    const theirs: Deck = { ...rules.fresh(2), rounds: { all: 4 }, marks: { dag: { learned: 1 }, huis: { missed: 5 } } };
    const mine = wrong(right(page(), "dag", "huis", "eten"), "boek").deck;
    expect(rules.join(theirs, mine)).toEqual({ marks: { huis: { learned: 6 }, eten: { learned: 6 } } });
    expect(rules.join(theirs, wrong(page(), "boek").deck)).toBeNull();
  });
});

describe("word changes", () => {
  const save = (id: string, t: Word["t"], nl: string, en = nl): DeckAction => ({ type: "saveWord", id, entry: { t, nl, en } });
  const remove = (id: string): DeckAction => ({ type: "deleteWord", id });
  const restore = (id: string): DeckAction => ({ type: "restoreWord", id });
  const having = (words: Record<string, WordEntry>, marks: Deck["marks"] = {}) => page({ ...rules.fresh(1), words, marks });

  it("reopens a finished round with an added word", () => {
    const end = right(nouns(), ...NOUNS);
    expect(read(end).ended).toBe("perfect");
    const p = run(end, save("x1", "n", "de kaas"));
    expect(read(p)).toMatchObject({ word: { id: "x1", nl: "de kaas" }, left: 1, learned: 3, size: 4, ended: null });
    expect(read(run(p, to("v"))).size).toBe(2);
  });

  it("keeps the mark, the card and the grades to undo of an edited word", () => {
    const p = right(page(), "dag");
    const q = run(p, save("dag", "n", "de dag", "day"), save(top(p), "o", "iets"));
    expect(q.deck.marks).toEqual(p.deck.marks);
    expect(read(q)).toMatchObject({ word: { id: top(p), nl: "iets" }, learned: 1 });
    expect(q.step).toBe(p.step);
    expect(read(run(q, undo)).learned).toBe(0);
  });

  it("deletes a word with its mark, so its grade can't be undone", () => {
    const p = run(right(page(), "dag"), remove("dag"));
    expect(p.deck).toMatchObject({ marks: {}, words: { dag: "deleted" } });
    expect(read(p)).toMatchObject({ size: 4, learned: 0, left: 4 });
    expect(run(p, undo)).toBe(p);
  });

  it("can still undo the grade of a word that moved to another filter", () => {
    const p = run(right(nouns(), "dag"), save("dag", "v", "dagen"));
    expect(p.deck.marks).toEqual({ dag: { learned: 1 } });
    expect(run(p, undo).deck.marks.dag?.learned).toBeUndefined();
  });

  it("can't undo the grade of a word deleted elsewhere, whatever its mark says", () => {
    const p = right(page(), "dag");
    expect(rules.show(p, apply(p.deck, { words: { dag: "deleted" } })).history).toEqual([]);
  });

  it("removes an added word altogether", () => {
    const p = run(having({ x1: { t: "o", nl: "mooi", en: "beautiful" } }, { x1: { missed: 1 } }), remove("x1"));
    expect(p.deck).toMatchObject({ words: {}, marks: {} });
    expect(run(p, remove("x1"))).toBe(p);
  });

  it("restores a deleted word unlearned, but leaves the mark of an edited one", () => {
    const words: Record<string, WordEntry> = { dag: "deleted", huis: { t: "n", nl: "het pand", en: "building" } };
    const p = run(having(words, { dag: { learned: 1 }, huis: { learned: 2 } }), restore("dag"), restore("huis"));
    expect(p.deck).toMatchObject({ words: {}, marks: { huis: { learned: 2 } } });
    expect(p.deck.marks).not.toHaveProperty("dag");
    expect(read(p)).toMatchObject({ size: 5, learned: 1 });
  });

  it("stay through start over and reset", () => {
    const words: Record<string, WordEntry> = { dag: "deleted", x1: { t: "n", nl: "de kaas", en: "cheese" } };
    expect(run(having(words), to("n"), startOver, reset).deck.words).toEqual(words);
  });

  it("don't let a deleted word be joined to the account as learned", () => {
    const theirs: Deck = { ...rules.fresh(2), words: { dag: "deleted" } };
    expect(rules.join(theirs, right(page(), "dag", "huis").deck)).toEqual({ marks: { huis: { learned: 1 } } });
  });
});
