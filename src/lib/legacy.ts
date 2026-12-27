import type { Deck, Mark, Settings, TypeFilter } from "./deck";

interface OldRound {
  known: string[];
  missed: string[];
}

/** What earlier versions saved: the learned words, and lists for each filter's round. Only the fields still needed. */
export interface OldDeck {
  position: Settings & OldRound & { parked?: Partial<Record<TypeFilter, OldRound>> };
  learned?: string[];
}

/** The same progress as marks. Every round started at 1: what was learned or missed during one gets 2, the rest 1. */
export function convert({ position, learned = [] }: OldDeck, seed: number): Deck {
  const { dir, type, mode, parked = {} } = position;
  const rounds = [position, ...Object.values(parked)];
  const known = new Set(rounds.flatMap((r) => r.known));
  const marks: Record<string, Mark> = {};
  for (const id of rounds.flatMap((r) => r.missed)) marks[id] = { missed: 2 };
  // After the missed words, since learned wins.
  for (const id of learned) marks[id] = { learned: known.has(id) ? 2 : 1 };
  return {
    seed,
    settings: { dir, type, mode },
    rounds: Object.fromEntries([type, ...Object.keys(parked)].map((filter) => [filter, 1])),
    marks,
    words: {},
  };
}
