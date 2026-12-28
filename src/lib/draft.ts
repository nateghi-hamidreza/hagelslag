import type { Word, WordContent, WordType } from "../data/words";
import { answerPart, forms, normalize } from "./check";

/** What the word form holds: "" where nothing is chosen yet. */
export interface Draft {
  t: WordType | "";
  article: "de" | "het" | "";
  /** Without the article. */
  nl: string;
  /** The meanings as the learner types them, separated by commas. */
  en: string;
  /** Which sense of the English is meant, optional. */
  ctx: string;
  /** The example sentence and its translation, both optional. */
  ex: string;
  exEn: string;
}

const ARTICLE = /^(de|het)\s+/i;

/** The Dutch of a noun without its article, and other Dutch as it is. */
export const withoutArticle = ({ t, nl }: Word) => (t === "n" ? nl.replace(ARTICLE, "") : nl);

/** The English as the learner reads and types it. */
export const meanings = ({ en }: Word) => forms(en).join(", ");

/** The form's content for a word, or for a new one of this kind. */
export function draftOf(word: Word | null, kind: Draft["t"]): Draft {
  if (!word) return { t: kind, article: "", nl: "", en: "", ctx: "", ex: "", exEn: "" };
  const article = word.t === "n" && /^het\s/i.test(word.nl) ? "het" : word.t === "n" ? "de" : "";
  return { t: word.t, article, nl: withoutArticle(word), en: meanings(word), ctx: word.ctx ?? "", ex: word.ex ?? "", exEn: word.exEn ?? "" };
}

const trimSpaces = (s: string) => s.replace(/\s+/g, " ").trim();

/** Splits on the commas that aren't inside brackets, which may hold one more pair. The "|" that separates saved meanings can't be part of one. */
const splitMeanings = (en: string) => (en.replaceAll("|", ",").match(/(?:\((?:[^()]|\([^()]*\))*\)|[^,])+/g) ?? []).map(trimSpaces).filter(Boolean);

/** The word to save, or what the learner still has to do before it can be. */
export function readDraft({ t, article, nl: typed, en: typedEn, ctx: typedCtx, ex: typedEx, exEn: typedExEn }: Draft): { entry: WordContent } | { problems: string[] } {
  const nl = trimSpaces(typed.replaceAll("|", " "));
  const en = splitMeanings(typedEn);
  const ctx = trimSpaces(typedCtx);
  const ex = trimSpaces(typedEx);
  const exEn = trimSpaces(typedExEn);
  const problems: string[] = [];
  if (!t) problems.push("Choose noun, verb or other.");
  if (t === "n" && !article) problems.push("Choose de or het.");
  if (!normalize(nl)) problems.push("Fill in the Dutch.");
  else if (t === "n" && ARTICLE.test(nl)) problems.push("Leave out de or het before the Dutch: choose it above.");
  if (!en.some(answerPart)) problems.push("Fill in at least one English meaning, outside brackets.");
  if (exEn && !ex) problems.push("Fill in the example sentence, or clear its translation.");
  if (!t || problems.length) return { problems };
  return { entry: { t, nl: t === "n" ? `${article} ${nl}` : nl, en: en.join("|"), ctx, ex, exEn } };
}
