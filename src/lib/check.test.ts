import { describe, expect, it } from "vitest";
import { WORDS, WORDS_BY_ID } from "../data/words";
import { checkAnswer, levenshtein, normalize, sameMeaning } from "./check";

const dag = WORDS_BY_ID["dag"]; // de dag / day
const huis = WORDS_BY_ID["huis"]; // het huis / house
const lopen = WORDS_BY_ID["lopen"]; // lopen / to walk
const luisteren = WORDS_BY_ID["luisteren"];
const wonen = WORDS_BY_ID["wonen"]; // to live (as is leven)
const kennen = WORDS_BY_ID["kennen"]; // to know (someone/something)
const vinden = WORDS_BY_ID["vinden"]; // to find|to think

describe("normalize", () => {
  it("ignores case, accents, punctuation and extra spaces", () => {
    expect(normalize("  Één   Café! ")).toBe("een cafe");
  });
});

describe("levenshtein", () => {
  it("counts edits", () => {
    expect(levenshtein("kitten", "sitting")).toBe(3);
    expect(levenshtein("same", "same")).toBe(0);
  });
});

describe("checkAnswer en-nl", () => {
  it("accepts the full answer", () => {
    expect(checkAnswer("de dag", dag, "en-nl")).toMatchObject({ ok: true, level: "ok" });
    expect(checkAnswer("Het Huis", huis, "en-nl")).toMatchObject({ ok: true, level: "ok" });
  });

  it("accepts a noun without its article, with a reminder", () => {
    expect(checkAnswer("huis", huis, "en-nl")).toMatchObject({ ok: true, level: "almost" });
  });

  it("rejects the wrong article", () => {
    const r = checkAnswer("het dag", dag, "en-nl");
    expect(r).toMatchObject({ ok: false, level: "almost" });
    expect(r.msg).toContain("de dag");
  });

  it("forgives a one-letter typo on longer words", () => {
    expect(checkAnswer("luisteen", luisteren, "en-nl")).toMatchObject({ ok: true, level: "almost" });
  });

  it("does not forgive typos on short words", () => {
    expect(checkAnswer("dak", dag, "en-nl").ok).toBe(false);
  });

  it("accepts another Dutch word with the same meaning", () => {
    const syn = sameMeaning(wonen, WORDS);
    expect(syn.map((w) => w.id)).toContain("leven");
    const r = checkAnswer("leven", wonen, "en-nl", syn);
    expect(r).toMatchObject({ ok: true, level: "almost" });
    expect(r.msg).toContain("wonen");
  });

  it("treats an empty answer as wrong", () => {
    expect(checkAnswer("   ", dag, "en-nl").ok).toBe(false);
  });
});

describe("checkAnswer nl-en", () => {
  it("accepts any listed meaning", () => {
    expect(checkAnswer("think", vinden, "nl-en").ok).toBe(true);
    expect(checkAnswer("to find", vinden, "nl-en").ok).toBe(true);
    expect(checkAnswer("the house", huis, "nl-en").ok).toBe(true);
  });

  it("treats bracketed text as optional", () => {
    expect(checkAnswer("to know", kennen, "nl-en")).toMatchObject({ ok: true, level: "ok" });
  });

  it("accepts verbs with or without 'to'", () => {
    expect(checkAnswer("walk", lopen, "nl-en").ok).toBe(true);
    expect(checkAnswer("to walk", lopen, "nl-en").ok).toBe(true);
  });

  it("rejects a wrong word", () => {
    expect(checkAnswer("run", lopen, "nl-en")).toMatchObject({ ok: false, level: "bad" });
  });
});

describe("word list", () => {
  it("has unique ids", () => {
    expect(new Set(WORDS.map((w) => w.id)).size).toBe(WORDS.length);
  });

  it("gives every noun an article", () => {
    expect(WORDS.filter((w) => w.t === "n" && !/^(de|het) /.test(w.nl))).toEqual([]);
  });

  it("has an English answer for every word", () => {
    expect(WORDS.filter((w) => !w.en.trim())).toEqual([]);
  });
});
