// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import type { Word } from "./data/words";
import { memoryCloud } from "./lib/memoryCloud";
import type { AccountDocument } from "./lib/cloud";
import { createRules, type Mark } from "./lib/deck";

const word = (t: Word["t"], nl: string, en: string): Word => ({ id: nl, t, topic: "", nl, en });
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
const firstOf = (saved: ReturnType<typeof account>) => createRules(WORDS).read({ rounds: {}, ...saved }).word;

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
