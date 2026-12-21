export type WordType = "n" | "v";

export interface Word {
  /** Unique and stable: saved progress refers to it. */
  id: string;
  t: WordType;
  /** Dutch. Nouns carry their article (de/het). Several accepted forms are separated by "|". */
  nl: string;
  /** English. Several accepted forms are separated by "|"; the first is the one shown. */
  en: string;
}

const n = (id: string, nl: string, en: string): Word => ({ id, t: "n", nl, en });
const v = (id: string, nl: string, en: string): Word => ({ id, t: "v", nl, en });

export const WORDS: Word[] = [
  // Nouns
  n("huis", "het huis", "house|home"),
  n("boek", "het boek", "book"),
  n("tafel", "de tafel", "table"),
  n("stoel", "de stoel", "chair"),
  n("deur", "de deur", "door"),
  n("raam", "het raam", "window"),
  n("fiets", "de fiets", "bicycle|bike"),
  n("auto", "de auto", "car"),
  n("water", "het water", "water"),
  n("brood", "het brood", "bread"),
  n("kaas", "de kaas", "cheese"),
  n("appel", "de appel", "apple"),
  n("hond", "de hond", "dog"),
  n("kat", "de kat", "cat"),
  n("vogel", "de vogel", "bird"),
  n("kind", "het kind", "child|kid"),
  n("vrouw", "de vrouw", "woman|wife"),
  n("man", "de man", "man|husband"),
  n("vriend", "de vriend", "friend|boyfriend"),
  n("werk", "het werk", "work|job"),
  n("geld", "het geld", "money"),
  n("tijd", "de tijd", "time"),
  n("dag", "de dag", "day"),
  n("nacht", "de nacht", "night"),
  n("week", "de week", "week"),
  n("jaar", "het jaar", "year"),
  n("stad", "de stad", "city|town"),
  n("straat", "de straat", "street"),
  n("winkel", "de winkel", "shop|store"),
  n("school", "de school", "school"),
  n("trein", "de trein", "train"),
  n("weer", "het weer", "weather"),
  n("regen", "de regen", "rain"),
  n("zon", "de zon", "sun"),
  n("hand", "de hand", "hand"),
  n("hoofd", "het hoofd", "head"),
  n("oog", "het oog", "eye"),
  n("keuken", "de keuken", "kitchen"),
  n("bed", "het bed", "bed"),
  n("taal", "de taal", "language"),

  // Verbs
  v("zijn", "zijn", "to be"),
  v("hebben", "hebben", "to have"),
  v("gaan", "gaan", "to go"),
  v("komen", "komen", "to come"),
  v("doen", "doen", "to do"),
  v("maken", "maken", "to make"),
  v("zien", "zien", "to see"),
  v("kijken", "kijken", "to look|to watch"),
  v("horen", "horen", "to hear"),
  v("luisteren", "luisteren", "to listen"),
  v("zeggen", "zeggen", "to say"),
  v("praten", "praten", "to talk"),
  v("spreken", "spreken", "to speak"),
  v("eten", "eten", "to eat"),
  v("drinken", "drinken", "to drink"),
  v("slapen", "slapen", "to sleep"),
  v("lopen", "lopen", "to walk"),
  v("rennen", "rennen", "to run"),
  v("fietsen", "fietsen", "to cycle|to bike"),
  v("werken", "werken", "to work"),
  v("wonen", "wonen", "to live|to reside"),
  v("leren", "leren", "to learn|to teach"),
  v("lezen", "lezen", "to read"),
  v("schrijven", "schrijven", "to write"),
  v("kopen", "kopen", "to buy"),
  v("betalen", "betalen", "to pay"),
  v("geven", "geven", "to give"),
  v("nemen", "nemen", "to take"),
  v("weten", "weten", "to know"),
  v("denken", "denken", "to think"),
  v("willen", "willen", "to want"),
  v("kunnen", "kunnen", "can|to be able to"),
  v("moeten", "moeten", "must|to have to"),
  v("vragen", "vragen", "to ask"),
  v("helpen", "helpen", "to help"),
];

export const WORDS_BY_ID: Record<string, Word> = Object.fromEntries(WORDS.map((w) => [w.id, w]));
