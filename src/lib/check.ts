import type { Word, WordContent } from "../data/words";

export type Direction = "en-nl" | "nl-en";

export interface CheckResult {
  /** Whether the card counts as known. */
  ok: boolean;
  level: "ok" | "almost" | "bad";
  msg: string;
}

export const forms = (s: string): string[] =>
  s.split("|").map((x) => x.trim()).filter(Boolean);

/** Lowercase and drop accents. */
const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Lowercase, drop accents and punctuation, collapse spaces. */
export const normalize = (s: string): string =>
  plain(s)
    .replace(/[’`]/g, "'")
    .replace(/[.,!?;:]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const stripEn = (s: string) => s.replace(/^(to|the|a|an) /, "");

/** Bracketed text is a hint, not part of the answer: "to take (medicine)" -> "to take". */
export const answerPart = (s: string) => normalize(s.replace(/\([^)]*\)/g, ""));

const splitNl = (s: string): [string | null, string] => {
  const m = s.match(/^(de|het|een) (.+)$/);
  return m ? [m[1], m[2]] : [null, s];
};

export function levenshtein(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** A one-letter slip in a word of 5+ letters: still wrong, but worth pointing out. */
const isTypo = (guess: string, target: string) =>
  target.length >= 5 && levenshtein(guess, target) === 1;

/**
 * Words whose English prompt is the same as this one's (to live: wonen / leven).
 * Typing one of those for this card is wrong, but gets its own message.
 */
export function sameMeaning(word: Word, all: Word[]): Word[] {
  const prompt = answerPart(forms(word.en)[0]);
  return all.filter((o) => o.id !== word.id && o.t === word.t && forms(o.en).some((f) => answerPart(f) === prompt));
}

/** Only evens out what a keyboard decides by itself: apostrophe style, how accents are encoded, stray spaces. */
const tidy = (s: string) => s.normalize("NFC").replace(/[’`]/g, "'").replace(/\s+/g, " ").trim();

/** Whether two words have the same kind and Dutch, whatever the capitals and accents. A noun's article counts. */
export const isDuplicate = (a: WordContent, b: WordContent) => a.t === b.t && plain(tidy(a.nl)) === plain(tidy(b.nl));

/** Exactly as written, with or without the bracketed hint. */
const isExact = (guess: string, form: string) =>
  [form, form.replace(/\([^)]*\)/g, "")].some((f) => tidy(f) === tidy(guess));

/** Right only when the guess is written exactly like the answer; for near misses the message says what was off. */
export function checkAnswer(guess: string, word: Word, dir: Direction, synonyms: Word[] = []): CheckResult {
  const almost = (msg: string): CheckResult => ({ ok: false, level: "almost", msg });
  const g = normalize(guess);
  if (!g) return { ok: false, level: "bad", msg: "No answer — counted as again." };

  if (dir === "en-nl") {
    const target = forms(word.nl)[0];
    if (isExact(guess, target)) return { ok: true, level: "ok", msg: "Correct!" };

    const [art, bare] = splitNl(normalize(target));
    const [gArt, gBare] = splitNl(g);
    if (g === normalize(target)) return almost(`Almost — it's written ${target}`);
    if (synonyms.some((o) => normalize(forms(o.nl)[0]) === g)) return almost(`Same meaning, but this card is ${target}`);
    if (gBare === bare) {
      if (art && !gArt) return almost(`You missed the article: ${target}`);
      if (art) return almost(`Right word, wrong article: ${target}`);
      return almost(`Almost — it's ${target}`);
    }
    if (isTypo(gBare, bare)) return almost(`Small typo — it's ${target}`);
    return { ok: false, level: "bad", msg: `Not quite — it's ${target}` };
  }

  // nl-en: any one of the listed English forms
  const opts = forms(word.en);
  if (opts.some((o) => isExact(guess, o)))
    return { ok: true, level: "ok", msg: opts.length > 1 ? `Correct! (${opts.join(" / ")})` : "Correct!" };
  const gb = stripEn(g);
  const near = opts.find((o) => stripEn(answerPart(o)) === gb);
  if (near) return almost(`Almost — it's written ${near}`);
  const typo = opts.find((o) => isTypo(gb, stripEn(answerPart(o))));
  if (typo) return almost(`Small typo — it's ${typo}`);
  return { ok: false, level: "bad", msg: `Not quite — it's ${opts.join(" / ")}` };
}
