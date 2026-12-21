import type { Word } from "../data/words";

export type Direction = "en-nl" | "nl-en";

export interface CheckResult {
  /** Whether the card counts as known. */
  ok: boolean;
  level: "ok" | "almost" | "bad";
  msg: string;
}

export const forms = (s: string): string[] =>
  s.split("|").map((x) => x.trim()).filter(Boolean);

/** Lowercase, drop accents and punctuation, collapse spaces. */
export const normalize = (s: string): string =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’`]/g, "'")
    .replace(/[.,!?;:]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const stripEn = (s: string) => s.replace(/^(to|the|a|an) /, "");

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

/** A one-letter slip is forgiven for words of 5+ letters. */
const isTypo = (guess: string, target: string) =>
  target.length >= 5 && levenshtein(guess, target) === 1;

export function checkAnswer(guess: string, word: Word, dir: Direction): CheckResult {
  const g = normalize(guess);
  if (!g) return { ok: false, level: "bad", msg: "No answer — counted as again." };

  if (dir === "en-nl") {
    const target = forms(word.nl)[0];
    const [art, bare] = splitNl(normalize(target));
    const [gArt, gBare] = splitNl(g);

    if (g === normalize(target)) return { ok: true, level: "ok", msg: "Correct!" };
    if (word.t === "n" && art) {
      if (gBare === bare && gArt && gArt !== art)
        return { ok: false, level: "almost", msg: `Right word, wrong article: ${target}` };
      if (g === bare)
        return { ok: true, level: "almost", msg: `Correct — remember the article: ${target}` };
    }
    if (isTypo(gBare, bare) && (!art || !gArt || gArt === art))
      return { ok: true, level: "almost", msg: `Small typo — it's ${target}` };
    return { ok: false, level: "bad", msg: `Not quite — it's ${target}` };
  }

  // nl-en: any listed English form, with or without "to" / "the" / "a"
  const opts = forms(word.en);
  const gb = stripEn(g);
  if (opts.some((o) => stripEn(normalize(o)) === gb))
    return { ok: true, level: "ok", msg: opts.length > 1 ? `Correct! (${opts.join(" / ")})` : "Correct!" };
  if (opts.some((o) => isTypo(gb, stripEn(normalize(o)))))
    return { ok: true, level: "almost", msg: `Small typo — it's ${opts[0]}` };
  return { ok: false, level: "bad", msg: `Not quite — it's ${opts.join(" / ")}` };
}
