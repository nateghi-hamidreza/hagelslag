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
  it("accepts only the exact answer", () => {
    expect(checkAnswer("de dag", dag, "en-nl")).toMatchObject({ ok: true, level: "ok" });
    expect(checkAnswer(" het huis ", huis, "en-nl")).toMatchObject({ ok: true, level: "ok" });
  });

  it.each([
    ["a missing article", "huis", huis, "missed the article"],
    ["the wrong article", "het dag", dag, "wrong article: de dag"],
    ["a one-letter typo", "luisteen", luisteren, "typo"],
    ["different capitals", "Het Huis", huis, "written het huis"],
  ])("rejects %s and says so", (_, guess, word, msg) => {
    const r = checkAnswer(guess, word, "en-nl");
    expect(r).toMatchObject({ ok: false, level: "almost" });
    expect(r.msg).toContain(msg);
  });

  it("rejects another word", () => {
    expect(checkAnswer("dak", dag, "en-nl")).toMatchObject({ ok: false, level: "bad" });
  });

  it("rejects another Dutch word with the same meaning, naming this card's", () => {
    const syn = sameMeaning(wonen, WORDS);
    expect(syn.map((w) => w.id)).toContain("leven");
    const r = checkAnswer("leven", wonen, "en-nl", syn);
    expect(r).toMatchObject({ ok: false, level: "almost" });
    expect(r.msg).toContain("wonen");
  });

  it("treats an empty answer as wrong", () => {
    expect(checkAnswer("   ", dag, "en-nl").ok).toBe(false);
  });
});

describe("checkAnswer nl-en", () => {
  it("accepts any listed meaning", () => {
    expect(checkAnswer("to think", vinden, "nl-en").ok).toBe(true);
    expect(checkAnswer("to find", vinden, "nl-en").ok).toBe(true);
  });

  it("treats bracketed text as optional", () => {
    expect(checkAnswer("to know", kennen, "nl-en").ok).toBe(true);
    expect(checkAnswer("to know (someone/something)", kennen, "nl-en").ok).toBe(true);
  });

  it("rejects a missing 'to', an extra 'the' and typos", () => {
    expect(checkAnswer("walk", lopen, "nl-en")).toMatchObject({ ok: false, level: "almost" });
    expect(checkAnswer("the house", huis, "nl-en")).toMatchObject({ ok: false, level: "almost" });
    expect(checkAnswer("hause", huis, "nl-en")).toMatchObject({ ok: false, level: "almost" });
  });

  it("rejects a wrong word", () => {
    expect(checkAnswer("run", lopen, "nl-en")).toMatchObject({ ok: false, level: "bad" });
  });
});

describe("every card", () => {
  it("accepts its own answer in both directions", () => {
    for (const w of WORDS) {
      expect(checkAnswer(w.nl, w, "en-nl", sameMeaning(w, WORDS)).ok, w.id).toBe(true);
      for (const en of w.en.split("|")) expect(checkAnswer(en, w, "nl-en").ok, w.id).toBe(true);
    }
  });
});

describe("word list", () => {
  it("has unique ids", () => {
    expect(new Set(WORDS.map((w) => w.id)).size).toBe(WORDS.length);
  });

  it("gives every noun an article", () => {
    expect(WORDS.filter((w) => w.t === "n" && !/^(de|het) /.test(w.nl))).toEqual([]);
  });

  it("has no two words with the same kind and Dutch", () => {
    const keys = WORDS.map((w) => `${w.t} ${normalize(w.nl)}`);
    expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([]);
  });

  it("has an English answer for every word", () => {
    expect(WORDS.filter((w) => !w.en.trim())).toEqual([]);
  });
});
