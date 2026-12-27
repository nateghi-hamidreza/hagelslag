import { expect, it } from "vitest";
import { convert } from "./legacy";

const settings = { dir: "nl-en", type: "n", mode: "type" } as const;

it("turns the learned words and the lists of every round into marks", () => {
  const position = {
    ...settings, known: ["dag"], missed: ["huis"],
    parked: { all: { known: ["eten"], missed: ["huis", "lopen"] } },
  };
  expect(convert({ position, learned: ["dag", "eten", "boek"] }, 7)).toEqual({
    seed: 7,
    settings,
    rounds: { n: 1, all: 1 },
    marks: { dag: { learned: 2 }, eten: { learned: 2 }, boek: { learned: 1 }, huis: { missed: 2 }, lopen: { missed: 2 } },
    words: {},
  });
});

it("lets learned win from missed, and does not trust a known word that isn't learned", () => {
  const position = { ...settings, known: ["dag"], missed: ["huis"], parked: {} };
  expect(convert({ position, learned: ["huis"] }, 7).marks).toEqual({ huis: { learned: 1 } });
});

it("handles a deck where nothing happened yet", () => {
  expect(convert({ position: { ...settings, known: [], missed: [] } }, 7)).toEqual({ seed: 7, settings, rounds: { n: 1 }, marks: {}, words: {} });
});
