// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import type { Word } from "./data/words";
import { memoryCloud } from "./lib/memoryCloud";
import type { AccountDocument } from "./lib/cloud";
import { createRules, type Mark, type WordEntry } from "./lib/deck";

const word = (t: Word["t"], nl: string, en: string): Word => ({ id: nl, t, nl, en });
const NOUNS = [word("n", "de fiets", "bicycle"), word("n", "het raam", "window"), word("n", "de trein", "train")];
const VERBS = [word("v", "zwemmen", "to swim"), word("v", "lachen", "to laugh")];
const WORDS = [...NOUNS, ...VERBS];

/** Lets timers and promises run: 300 ms is enough for a card to fly off. */
const wait = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));
const FLY_OFF = 300;

const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const key = (name: string, more = {}) => fireEvent.keyDown(document.body, { key: name, ...more });
const stats = () => document.querySelector(".stats")!.textContent;
const bar = () => parseFloat(document.querySelector<HTMLElement>(".fill")!.style.width);
const card = () => document.querySelector<HTMLElement>(".card.flash");
const flipped = () => card()!.classList.contains("flipped");
const flying = () => /translateX\(-?140%\)/.test(card()!.style.transform);

/** The word on screen, found by its English side. */
const onScreen = () => WORDS.find((w) => w.en === card()?.querySelector(".front .word")?.textContent);

const right = async () => {
  press("Got it →");
  await wait(FLY_OFF);
};
const wrong = async () => {
  press("← Again");
  await wait(FLY_OFF);
};

/** Goes through the rest of the round, missing only these words. Returns the words it showed. */
async function finish(...miss: Word[]) {
  const seen: Word[] = [];
  for (let w = onScreen(); w; w = onScreen()) {
    seen.push(w);
    await (miss.includes(w) ? wrong() : right());
  }
  return seen;
}

/** Opens the page without a cloud. */
const open = () => void render(<App words={WORDS} loadCloud={null} />);

/** Opens the page with a cloud, whose accounts hold these decks. */
async function openWith(saved: Record<string, AccountDocument> = {}) {
  const memory = memoryCloud(saved);
  const load = async () => memory.cloud;
  render(<App words={WORDS} loadCloud={load} />);
  await wait();
  /** Runs one of the cloud's events, and what the page does about it. */
  const cloud = (event: () => unknown) =>
    act(async () => {
      const done = event();
      await vi.advanceTimersByTimeAsync(0);
      await done;
    });
  return {
    memory,
    cloud,
    /** Signs in and receives the account's deck. */
    async signIn() {
      press("Sign in with Google");
      await wait();
      await cloud(() => memory.arrive());
    },
    async confirmAll() {
      while (memory.unconfirmed().length) await cloud(() => memory.confirm());
    },
  };
}

/** An account under All, on its first round. */
const account = (learned: Word[] = [], missed: Word[] = []) => ({
  seed: 1,
  settings: { dir: "en-nl", type: "all", mode: "swipe" } as const,
  marks: Object.fromEntries<Mark>([
    ...learned.map((w) => [w.id, { learned: 1 }] as const),
    ...missed.map((w) => [w.id, { missed: 1 }] as const),
  ]),
});

/** The word that such an account shows. */
const firstOf = (saved: ReturnType<typeof account>) => createRules(WORDS).read({ rounds: {}, words: {}, ...saved }).word;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("going through cards", () => {
  it("counts the cards graded with the buttons and the arrow keys", async () => {
    open();
    expect(stats()).toBe("5 left · 0 / 5 learned");
    await right();
    expect(stats()).toBe("4 left · 1 / 5 learned");
    expect(bar()).toBeCloseTo(20);
    await wrong();
    expect(stats()).toBe("3 left · 1 / 5 learned · 1 missed");
    key("ArrowRight");
    await wait(FLY_OFF);
    key("ArrowLeft");
    await wait(FLY_OFF);
    expect(stats()).toBe("1 left · 2 / 5 learned · 2 missed");
    expect(bar()).toBeCloseTo(80);
  });

  it("lets a card fly off once, then shows another one face up", async () => {
    open();
    const first = onScreen();
    press("Flip");
    expect(flipped()).toBe(true);
    press("Got it →");
    press("Got it →");
    key("ArrowLeft");
    expect(flying()).toBe(true);
    expect(onScreen()).toBe(first);
    await wait(FLY_OFF);
    expect(onScreen()).not.toBe(first);
    expect(flying()).toBe(false);
    expect(flipped()).toBe(false);
    expect(stats()).toBe("4 left · 1 / 5 learned");
  });

  it("flips with the space bar, and back", () => {
    open();
    key(" ");
    expect(flipped()).toBe(true);
    key(" ");
    expect(flipped()).toBe(false);
  });
});

describe("rounds", () => {
  it("holds only the missed words in the next round", async () => {
    open();
    press("Verbs");
    expect(stats()).toBe("2 left · 0 / 2 learned");
    await finish(VERBS[0]);
    expect(screen.getByText("Round done")).toBeTruthy();
    press("Next round: 1 missed");
    expect(await finish()).toEqual([VERBS[0]]);
    expect(screen.getByText("All cleared")).toBeTruthy();
  });

  it("calls a first round without misses perfect", async () => {
    open();
    await finish();
    expect(screen.getByText("Perfect round")).toBeTruthy();
    expect(stats()).toBe("5 / 5 learned");
  });

  it("keeps a noun missed under Nouns for the next round under All too", async () => {
    open();
    press("Nouns");
    const missed = onScreen()!;
    await wrong();
    press("All");
    expect(stats()).toBe("4 left · 0 / 5 learned · 1 missed");
    expect(await finish()).not.toContain(missed);
    press("Next round: 1 missed");
    expect(onScreen()).toBe(missed);
  });
});

describe("undo", () => {
  it("goes back card by card to the start of the round", async () => {
    open();
    const first = onScreen();
    await right();
    const second = onScreen();
    await wrong();
    press("Undo last card");
    expect(onScreen()).toBe(second);
    expect(stats()).toBe("4 left · 1 / 5 learned");
    key("z", { ctrlKey: true });
    expect(onScreen()).toBe(first);
    expect(stats()).toBe("5 left · 0 / 5 learned");
    expect(button("Undo last card").disabled).toBe(true);
  });

  it("brings a word back face up and at rest", async () => {
    open();
    const first = onScreen();
    press("Flip");
    await right();
    press("Undo last card");
    expect(onScreen()).toBe(first);
    expect(flipped()).toBe(false);
    expect(flying()).toBe(false);
  });

  it("does nothing while a card flies off", async () => {
    open();
    await right();
    press("← Again");
    press("Undo last card");
    await wait(FLY_OFF);
    expect(stats()).toBe("3 left · 1 / 5 learned · 1 missed");
  });
});

describe("type mode", () => {
  const answer = (text: string) => {
    fireEvent.change(screen.getByRole("textbox"), { target: { value: text } });
    press("Check");
  };

  it("accepts Got it only after an exact answer", async () => {
    open();
    press("Type");
    expect(button("Got it →").disabled).toBe(true);
    answer("fout");
    expect(flipped()).toBe(true);
    expect(button("Got it →").disabled).toBe(true);
    key("ArrowRight");
    press("Next");
    await wait(FLY_OFF);
    expect(stats()).toBe("4 left · 0 / 5 learned · 1 missed");

    expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("");
    answer(onScreen()!.nl);
    expect(button("Got it →").disabled).toBe(false);
    press("Next");
    await wait(FLY_OFF);
    expect(stats()).toBe("3 left · 1 / 5 learned · 1 missed");
    expect(button("Got it →").disabled).toBe(true);
  });

  it("asks again when the direction changes", () => {
    open();
    press("Type");
    answer(onScreen()!.nl);
    press("NL → EN");
    expect(button("Got it →").disabled).toBe(true);
    expect(button("Check")).toBeTruthy();
  });
});

describe("forgetting", () => {
  it("starts over under Nouns without touching the verbs", async () => {
    open();
    press("Verbs");
    await right();
    press("Nouns");
    await finish();
    press("Start over");
    expect(stats()).toBe("3 left · 0 / 3 learned");
    press("Verbs");
    expect(stats()).toBe("1 left · 1 / 2 learned");
  });

  it("resets everything, but only after asking", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    open();
    await right();
    press("Reset progress");
    expect(stats()).toBe("4 left · 1 / 5 learned");
    confirm.mockReturnValue(true);
    press("Reset progress");
    expect(stats()).toBe("5 left · 0 / 5 learned");
  });
});

describe("the account", () => {
  it("is not mentioned without a cloud", () => {
    open();
    expect(screen.queryByRole("button", { name: /sign in/i })).toBeNull();
  });

  it("gets this page's learned words, and gives its round", async () => {
    const page = await openWith({ me: account([VERBS[0]], [NOUNS[0]]) });
    while (onScreen() !== NOUNS[1]) await wrong();
    await right();
    await page.signIn();
    expect(onScreen()).toBe(firstOf(account([VERBS[0], NOUNS[1]], [NOUNS[0]])));
    expect(stats()).toBe("2 left · 2 / 5 learned · 1 missed");
    expect(screen.getByText("Saving to your account…")).toBeTruthy();
    await page.confirmAll();
    expect(screen.getByText("Progress saved to your account")).toBeTruthy();
    expect(page.memory.saved("me")!.marks).toEqual({
      [VERBS[0].id]: { learned: 1 }, [NOUNS[0].id]: { missed: 1 }, [NOUNS[1].id]: { learned: 2 },
    });
  });

  it("can't be reset before its deck has arrived", async () => {
    const page = await openWith({ me: account() });
    press("Sign in with Google");
    await wait();
    expect(screen.getByText("Loading your progress…")).toBeTruthy();
    expect(button("Reset progress").disabled).toBe(true);
    await page.cloud(() => page.memory.arrive());
    expect(button("Reset progress").disabled).toBe(false);
  });

  it("leaves a fresh deck behind on signing out, and brings the progress back", async () => {
    const page = await openWith();
    await page.signIn();
    await right();
    await page.confirmAll();
    const next = onScreen();
    press("Sign out");
    await wait();
    expect(stats()).toBe("5 left · 0 / 5 learned");
    await page.signIn();
    await page.confirmAll();
    expect(stats()).toBe("4 left · 1 / 5 learned");
    expect(onScreen()).toBe(next);
  });

  it("shows what another device did", async () => {
    const page = await openWith({ me: account() });
    await page.signIn();
    const first = onScreen()!;
    expect(first).toBe(firstOf(account()));
    const other = WORDS.find((w) => w !== first)!;
    press("Flip");
    await page.cloud(() => page.memory.saveElsewhere("me", account([other])));
    expect(onScreen()).toBe(first);
    expect(flipped()).toBe(true);
    await page.cloud(() => page.memory.saveElsewhere("me", account([first, other])));
    expect(onScreen()).toBe(firstOf(account([first, other])));
    expect(flipped()).toBe(false);
    expect(stats()).toBe("3 left · 2 / 5 learned");
  });

  it("keeps the page's progress when the server refuses a write", async () => {
    const page = await openWith({ me: account() });
    await page.signIn();
    await right();
    await page.cloud(() => page.memory.refuse());
    expect(screen.getByRole("alert").textContent).toContain("Sync isn't working");
    expect(stats()).toBe("4 left · 1 / 5 learned");
    await right();
    expect(stats()).toBe("3 left · 2 / 5 learned");
  });

  it("keeps the page's progress when signing in fails", async () => {
    const page = await openWith();
    await right();
    page.memory.failSignIn("auth/popup-blocked");
    press("Sign in with Google");
    await wait();
    expect(screen.getByRole("alert").textContent).toContain("Sign-in didn't work");
    expect(stats()).toBe("4 left · 1 / 5 learned");
    page.memory.failSignIn(null);
    press("Try again");
    await wait();
    await page.cloud(() => page.memory.arrive());
    await page.confirmAll();
    expect(screen.getByText("Progress saved to your account")).toBeTruthy();
  });
});

describe("word changes", () => {
  const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const fill = ({ kind, article, nl, en }: { kind?: string; article?: string; nl?: string; en?: string }) => {
    if (kind) press(kind);
    if (article) press(article);
    if (nl !== undefined) type("Dutch", nl);
    if (en !== undefined) type(/^English/, en);
  };
  const alert = () => screen.queryByRole("alert")?.textContent ?? "";
  const rows = () => screen.queryAllByRole("listitem").map((li) => li.querySelector(".nl")!.textContent);
  const row = (nl: string) => screen.getAllByRole("listitem").find((li) => li.querySelector(".nl")!.textContent === nl)!;
  const has = (name: string | RegExp) => screen.queryByRole("button", { name }) !== null;
  const openList = () => press("Word list");
  const back = () => press("Back to practising");

  /** Signed in to an account with these entries, and fully synced. */
  async function signedIn(words: Record<string, WordEntry> = {}, saved: AccountDocument = account()) {
    const page = await openWith({ me: { ...saved, words } });
    await page.signIn();
    await page.confirmAll();
    /** What the account holds for each changed word. */
    const entries = () => page.memory.saved("me")!.words ?? {};
    return { ...page, entries };
  }
  const MOOI: WordEntry = { t: "o", nl: "mooi", en: "beautiful|pretty" };

  describe("adding", () => {
    it("saves several words in a row, which join the round", async () => {
      const page = await signedIn();
      openList();
      press("Add word");
      fill({ kind: "Noun", article: "de", nl: " kaas ", en: "cheese, a slice (thin (or not), cold)" });
      press("Save");
      expect(screen.getByRole("status").textContent).toContain("de kaas");
      expect(screen.getByLabelText<HTMLInputElement>("Dutch").value).toBe("");
      fill({ kind: "Other", nl: "tot ziens", en: "goodbye" });
      press("Save");
      await page.confirmAll();
      expect(Object.values(page.entries())).toEqual(expect.arrayContaining([
        { t: "n", nl: "de kaas", en: "cheese|a slice (thin (or not), cold)", ctx: "", ex: "", exEn: "" },
        { t: "o", nl: "tot ziens", en: "goodbye", ctx: "", ex: "", exEn: "" },
      ]));
      expect(stats()).toBe("7 left · 0 / 7 learned");
      press("Cancel");
      expect(within(row("tot ziens")).getByText("Added")).toBeTruthy();
      back();
      press("Other");
      expect(stats()).toBe("1 left · 0 / 1 learned");
      expect(card()!.textContent).toContain("Other · Dutch");
    });

    it("tells what is missing", async () => {
      const page = await signedIn();
      openList();
      press("Add word");
      press("Save");
      expect(alert()).toMatch(/noun, verb or other.*Dutch.*English/i);
      fill({ kind: "Noun", nl: "|", en: " , (hint)" });
      press("Save");
      expect(alert()).toMatch(/de or het.*Dutch.*English/i);
      fill({ article: "de", nl: "de kaas", en: "cheese" });
      press("Save");
      expect(alert()).toMatch(/leave out/i);
      expect(page.memory.unconfirmed()).toEqual([]);
      fill({ nl: "kaas" });
      press("Save");
      expect(alert()).toBe("");
      expect(page.memory.unconfirmed()).toHaveLength(1);
    });

    it("refuses a duplicate and shows its translation, but takes another article or kind", async () => {
      const page = await signedIn();
      openList();
      press("Add word");
      fill({ kind: "Noun", article: "de", nl: "Fiéts", en: "bike" });
      press("Save");
      expect(alert()).toContain("de fiets");
      expect(alert()).toContain("bicycle");
      expect(page.memory.unconfirmed()).toEqual([]);
      fill({ article: "het" });
      press("Save");
      fill({ kind: "Verb", nl: "fiets", en: "bike" });
      press("Save");
      expect(page.memory.unconfirmed()).toHaveLength(2);
    });

    it("offers to restore a deleted built-in word instead", async () => {
      const page = await signedIn({ "de fiets": "deleted" });
      openList();
      press("Add word");
      fill({ kind: "Noun", article: "de", nl: "fiets", en: "bike" });
      press("Save");
      expect(alert()).toContain("deleted");
      press("Restore de fiets");
      await page.confirmAll();
      expect(page.entries()).toEqual({});
      expect(stats()).toBe("5 left · 0 / 5 learned");
    });

    it("reopens a finished round", async () => {
      await signedIn({}, account(WORDS));
      expect(screen.getByText("Perfect round")).toBeTruthy();
      openList();
      press("Add word");
      fill({ kind: "Verb", nl: "fietsen", en: "to cycle" });
      press("Save");
      press("Cancel");
      back();
      expect(stats()).toBe("1 left · 5 / 6 learned");
      expect(card()!.textContent).toContain("to cycle");
    });

    it("starts from the empty Other filter, with that kind chosen", async () => {
      const page = await signedIn();
      press("Other");
      expect(screen.getByText("No other words yet")).toBeTruthy();
      expect(has("Start over")).toBe(false);
      press("Add word");
      fill({ nl: "mooi", en: "beautiful" });
      press("Save");
      expect(Object.values(page.memory.unconfirmed().at(-1)!.words!)).toEqual([{ t: "o", nl: "mooi", en: "beautiful", ctx: "", ex: "", exEn: "" }]);
      press("Cancel");
      expect(card()!.textContent).toContain("mooi");
    });
  });

  describe("editing", () => {
    it("is offered on the card once it is flipped, and keeps the card and its progress", async () => {
      const page = await signedIn();
      const w = onScreen()!;
      expect(has("Edit")).toBe(false);
      press("Flip");
      press("Edit");
      fill({ en: "something else, more" });
      press("Save");
      expect(flipped()).toBe(true);
      expect(card()!.textContent).toContain("something else");
      await page.confirmAll();
      expect(page.entries()).toEqual({ [w.id]: { t: w.t, nl: w.nl, en: "something else|more", ctx: "", ex: "", exEn: "" } });
      expect(stats()).toBe("5 left · 0 / 5 learned");
    });

    it("is offered in Type mode only after checking, and the answer is judged by the edited word", async () => {
      await signedIn();
      press("Type");
      key(" ");
      expect(flipped()).toBe(true);
      expect(has("Edit")).toBe(false);
      const w = onScreen()!;
      fireEvent.change(screen.getByRole("textbox"), { target: { value: `${w.nl}x` } });
      press("Check");
      expect(button("Got it →").disabled).toBe(true);
      press("Edit");
      const field = screen.getByLabelText<HTMLInputElement>("Dutch");
      fireEvent.change(field, { target: { value: `${field.value}x` } });
      press("Save");
      expect(screen.getByRole("status").textContent).toBe("Correct!");
      expect(button("Got it →").disabled).toBe(false);
      press("Next");
      await wait(FLY_OFF);
      expect(stats()).toBe("4 left · 1 / 5 learned");
    });

    it("keeps a wrong answer wrong after a look at the list", async () => {
      await signedIn();
      press("Type");
      fireEvent.change(screen.getByRole("textbox"), { target: { value: "fout" } });
      press("Check");
      openList();
      back();
      expect(button("Got it →").disabled).toBe(true);
      expect(has("Next")).toBe(true);
    });

    it("keeps the mark of a learned word, and restores its original", async () => {
      const page = await signedIn({}, account([NOUNS[0]]));
      openList();
      press("Edit de fiets");
      expect(button("de").getAttribute("aria-pressed")).toBe("true");
      expect(has("Restore original")).toBe(false);
      fill({ nl: "bakfiets", en: "cargo bike" });
      press("Save");
      expect(within(row("de bakfiets")).getByText("Edited")).toBeTruthy();
      expect(stats()).toBe("4 left · 1 / 5 learned");
      press("Edit de bakfiets");
      press("Restore original");
      expect(rows()).toContain("de fiets");
      await page.confirmAll();
      expect(page.entries()).toEqual({});
      expect(stats()).toBe("4 left · 1 / 5 learned");
    });

    it("refuses a duplicate of another word, but not of itself", async () => {
      const page = await signedIn({ x1: MOOI });
      openList();
      press("Edit mooi");
      expect(screen.getByLabelText<HTMLInputElement>(/^English/).value).toBe("beautiful, pretty");
      fill({ kind: "Verb", nl: "lachen" });
      press("Save");
      expect(alert()).toContain("to laugh");
      fill({ kind: "Other", nl: "Mooi" });
      press("Save");
      await page.confirmAll();
      expect(page.entries()).toEqual({ x1: { t: "o", nl: "Mooi", en: "beautiful|pretty", ctx: "", ex: "", exEn: "" } });
    });

    it("compares a typed answer with added words", async () => {
      await signedIn({
        x1: { t: "v", nl: "loeien", en: "to roar" }, x2: { t: "v", nl: "brullen", en: "to roar" }, zwemmen: "deleted", lachen: "deleted",
      });
      press("Verbs");
      press("Type");
      const other = card()!.querySelector(".back .word")!.textContent === "loeien" ? "brullen" : "loeien";
      fireEvent.change(screen.getByRole("textbox"), { target: { value: other } });
      press("Check");
      expect(screen.getByRole("status").textContent).toContain("Same meaning");
    });
  });

  describe("example sentences", () => {
    const EX = /^Example sentence/;
    const EX_EN = /^Translation of the sentence/;

    it("are saved with a new word and shown on the back of its card only", async () => {
      const page = await signedIn();
      press("Other");
      press("Add word");
      fill({ nl: "mooi", en: "beautiful" });
      type(EX_EN, "What a beautiful day!");
      press("Save");
      expect(alert()).toMatch(/example sentence/i);
      type(EX, " Wat een  mooie dag! ");
      press("Save");
      expect(screen.getByLabelText<HTMLInputElement>(EX).value).toBe("");
      await page.confirmAll();
      expect(Object.values(page.entries())).toEqual([
        { t: "o", nl: "mooi", en: "beautiful", ctx: "", ex: "Wat een mooie dag!", exEn: "What a beautiful day!" },
      ]);
      press("Cancel");
      for (const direction of ["EN → NL", "NL → EN"]) {
        press(direction);
        expect(card()!.querySelector(".back")!.textContent).toContain("Wat een mooie dag!What a beautiful day!");
        expect(card()!.querySelector(".front")!.textContent).not.toContain("dag");
      }
    });

    it("can be added to a word saved without one, changed and cleared", async () => {
      const page = await signedIn({ x1: MOOI });
      const edit = async (ex: string, exEn: string) => {
        press("Edit mooi");
        type(EX, ex);
        type(EX_EN, exEn);
        press("Save");
        await page.confirmAll();
        expect(page.entries()).toEqual({ x1: { t: "o", nl: "mooi", en: "beautiful|pretty", ctx: "", ex, exEn } });
      };
      openList();
      await edit("Mooi zo!", "");
      await edit("Mooi zo!", "Well done!");
      press("Edit mooi");
      expect(screen.getByLabelText<HTMLInputElement>(EX_EN).value).toBe("Well done!");
      press("Cancel");
      await edit("", "");
      back();
      press("Other");
      expect(card()!.querySelector(".example")).toBeNull();
    });
  });

  describe("context", () => {
    const CONTEXT = /^Context/;
    const context = (side: "front" | "back") => card()!.querySelector(`.${side} .context`)?.textContent;

    it("is saved with a new word and shown below the English only", async () => {
      const page = await signedIn();
      press("Other");
      press("Add word");
      fill({ nl: "licht", en: "light, bright" });
      type(CONTEXT, " not  heavy ");
      press("Save");
      expect(screen.getByLabelText<HTMLInputElement>(CONTEXT).value).toBe("");
      await page.confirmAll();
      expect(Object.values(page.entries())).toEqual([{ t: "o", nl: "licht", en: "light|bright", ctx: "not heavy", ex: "", exEn: "" }]);
      press("Cancel");
      press("EN → NL");
      expect([context("front"), context("back")]).toEqual(["not heavy", undefined]);
      press("NL → EN");
      expect([context("front"), context("back")]).toEqual([undefined, "not heavy"]);
    });

    it("can be added to a built-in word and cleared", async () => {
      const page = await signedIn();
      openList();
      for (const ctx of ["on rails", ""]) {
        press("Edit de trein");
        type(CONTEXT, ctx);
        press("Save");
        await page.confirmAll();
        expect(page.entries()).toEqual({ "de trein": { t: "n", nl: "de trein", en: "train", ctx, ex: "", exEn: "" } });
      }
    });
  });

  it("doesn't ask de or het on the card of a noun", () => {
    open();
    press("Nouns");
    press("EN → NL");
    expect(card()!.textContent).not.toContain("de or het");
  });

  describe("deleting and restoring", () => {
    it("deletes an added word for good, but only after asking", async () => {
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
      const page = await signedIn({ x1: MOOI });
      openList();
      press("Edit mooi");
      press("Delete");
      expect(confirm.mock.calls[0][0]).toMatch(/can't get it back/);
      expect(page.memory.unconfirmed()).toEqual([]);
      confirm.mockReturnValue(true);
      press("Delete");
      expect(rows()).not.toContain("mooi");
      await page.confirmAll();
      expect(page.entries()).toEqual({});
      expect(stats()).toBe("5 left · 0 / 5 learned");
    });

    it("deletes a built-in word with its mark, and restores it unlearned in its original form", async () => {
      vi.spyOn(window, "confirm").mockReturnValue(true);
      const page = await signedIn({ "de fiets": { t: "n", nl: "de bakfiets", en: "cargo bike" } }, account([NOUNS[0]]));
      openList();
      press("Edit de bakfiets");
      press("Delete");
      await page.confirmAll();
      expect(page.entries()).toEqual({ "de fiets": "deleted" });
      expect(page.memory.saved("me")!.marks).toEqual({});
      expect(stats()).toBe("4 left · 0 / 4 learned");
      expect(screen.getByRole("heading", { name: "Deleted" })).toBeTruthy();
      // Graded on a device that was offline.
      await page.cloud(() => page.memory.saveElsewhere("me", { ...page.memory.saved("me"), marks: { "de fiets": { learned: 9 } } }));
      expect(stats()).toBe("4 left · 0 / 4 learned");
      press("Restore de fiets");
      await page.confirmAll();
      expect(page.entries()).toEqual({});
      expect(stats()).toBe("5 left · 0 / 5 learned");
      expect(screen.queryByRole("heading", { name: "Deleted" })).toBeNull();
    });

    it("refuses to restore when another word has taken the Dutch", async () => {
      const x1: WordEntry = { t: "n", nl: "de fiets", en: "bike" };
      const page = await signedIn({ "de fiets": "deleted", "het raam": { t: "n", nl: "het glas", en: "glass" }, x1, x2: { t: "n", nl: "het raam", en: "pane" } });
      openList();
      press("Restore de fiets");
      expect(alert()).toContain("bike");
      press("Edit het glas");
      press("Restore original");
      expect(alert()).toContain("pane");
      expect(page.memory.unconfirmed()).toEqual([]);
    });
  });

  describe("the word list", () => {
    it("sorts by the Dutch without the article, and searches both languages", async () => {
      await signedIn({ x1: MOOI, "de trein": "deleted" });
      openList();
      expect(rows()).toEqual(["de fiets", "lachen", "mooi", "het raam", "zwemmen", "de trein"]);
      type("Search", "PRETTY");
      expect(rows()).toEqual(["mooi"]);
      type("Search", "de f");
      expect(rows()).toEqual(["de fiets"]);
      press("Edit de fiets");
      press("Cancel");
      expect(rows()).toEqual(["de fiets"]);
      type("Search", "zzz");
      expect(screen.getByText("No words found")).toBeTruthy();
    });

    it("comes back to the same card, and turns the shortcuts off meanwhile", async () => {
      await signedIn();
      await right();
      const w = onScreen();
      openList();
      expect(card()).toBeNull();
      key("ArrowRight");
      key("z", { ctrlKey: true });
      press("Add word");
      key("ArrowLeft");
      await wait(FLY_OFF);
      expect(stats()).toBe("4 left · 1 / 5 learned");
      press("Cancel");
      back();
      expect(onScreen()).toBe(w);
    });
  });

  describe("and the account", () => {
    it("asks to sign in while signed out", async () => {
      const page = await openWith({ me: account() });
      press("Flip");
      expect(has("Edit")).toBe(false);
      openList();
      expect(rows()).toHaveLength(5);
      expect(has("Add word") || has(/^Edit/)).toBe(false);
      press("Sign in to add words");
      await wait();
      expect(has("Add word")).toBe(false);
      await page.cloud(() => page.memory.arrive());
      expect(has("Add word")).toBe(true);
    });

    it("mentions no word changes without a cloud", () => {
      open();
      press("Flip");
      expect(has("Edit")).toBe(false);
      press("Other");
      expect(has(/add/i)).toBe(false);
      openList();
      expect(rows()).toHaveLength(5);
      expect(has(/add|edit|restore/i)).toBe(false);
    });

    it("turns word changes off when sync stops, also in an open form", async () => {
      const page = await signedIn({ "de trein": "deleted" });
      await right();
      openList();
      press("Edit de fiets");
      await page.cloud(() => page.memory.refuse());
      expect(screen.queryByLabelText("Dutch")).toBeNull();
      expect(has(/add|edit|restore/i)).toBe(false);
      expect(rows()).toContain("de fiets");
    });

    it("takes the last change from two devices as a whole", async () => {
      const page = await signedIn();
      const elsewhere = (entry: WordEntry) =>
        page.cloud(() => page.memory.saveElsewhere("me", { ...page.memory.saved("me"), words: { "de fiets": entry } }));
      openList();
      press("Edit de fiets");
      fill({ en: "bike" });
      await elsewhere("deleted");
      press("Save");
      await page.confirmAll();
      expect(page.entries()).toEqual({ "de fiets": { t: "n", nl: "de fiets", en: "bike", ctx: "", ex: "", exEn: "" } });
      await elsewhere({ t: "o", nl: "fiets", en: "cycle" });
      expect(rows()).toContain("fiets");
      expect(rows()).not.toContain("de fiets");
    });

    it("leaves no search or refused restore behind on signing out", async () => {
      const page = await signedIn({ "de fiets": "deleted", x1: { t: "n", nl: "de fiets", en: "secret" } });
      openList();
      type("Search", "secret");
      type("Search", "fiets");
      press("Restore de fiets");
      expect(alert()).toContain("secret");
      press("Sign out");
      await wait();
      expect(alert()).toBe("");
      expect(screen.getByLabelText<HTMLInputElement>("Search").value).toBe("");
      await page.cloud(() => page.memory.user("you"));
      await page.cloud(() => page.memory.arrive());
      expect(alert()).toBe("");
    });

    it("takes the words along on signing out, with an open form", async () => {
      const page = await signedIn({ x1: MOOI });
      openList();
      press("Edit mooi");
      press("Sign out");
      await wait();
      expect(rows()).toHaveLength(5);
      expect(rows()).not.toContain("mooi");
      await page.cloud(() => page.memory.user("you"));
      await page.cloud(() => page.memory.arrive());
      await page.confirmAll();
      expect(screen.queryByLabelText("Dutch")).toBeNull();
      expect(page.memory.saved("you")).not.toHaveProperty("words");
    });
  });
});
