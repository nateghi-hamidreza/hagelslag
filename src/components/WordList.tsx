import { useMemo, useState, type ReactNode } from "react";
import { KIND_NAMES, type Word } from "../data/words";
import { normalize } from "../lib/check";
import type { Clash, Origin } from "../lib/deck";
import { meanings, withoutArticle } from "../lib/draft";
import type { WordChanges } from "../lib/useProgress";

interface Props {
  words: Word[];
  /** The originals of the deleted words. */
  deleted: Word[];
  originOf: (id: string) => Origin;
  /** Null while words can't be changed. */
  changes: WordChanges | null;
  /** The way to add a word, if there is one. */
  add: ReactNode;
  query: string;
  onQuery: (query: string) => void;
  onEdit: (word: Word) => void;
  onBack: () => void;
}

const { compare } = new Intl.Collator("nl");
const sorted = (words: Word[]) => [...words].sort((a, b) => compare(withoutArticle(a), withoutArticle(b)));

/** Every word, with a search in both languages. */
export function WordList({ words, deleted, originOf, changes, add, query, onQuery, onEdit, onBack }: Props) {
  const [refused, setRefused] = useState<{ word: Word; clash: Clash } | null>(null);
  // It names a word of the account, which may be leaving.
  if (refused && !changes) setRefused(null);
  const all = useMemo(() => sorted(words), [words]);
  const allDeleted = useMemo(() => sorted(deleted), [deleted]);

  const wanted = normalize(query);
  const matches = (w: Word) => normalize(w.nl).includes(wanted) || normalize(meanings(w)).includes(wanted);
  const found = all.filter(matches);
  const foundDeleted = allDeleted.filter(matches);

  const restore = (word: Word) => {
    const clash = changes?.restore(word.id);
    setRefused(clash ? { word, clash } : null);
  };

  const describe = (w: Word) => (
    <div className="text">
      <span className="nl" lang="nl">{w.nl}</span>
      <span className="en">{meanings(w)}</span>
    </div>
  );

  return (
    <section className="word-list" aria-label="Word list">
      <div className="row">
        <button onClick={onBack}>Back to practising</button>
        {add}
      </div>
      <input type="search" aria-label="Search" placeholder="Search Dutch or English" value={query} onChange={(e) => onQuery(e.target.value)} />
      {refused && (
        <p className="problem" role="alert">
          {`Can't restore ${refused.word.nl}: you already have ${refused.clash.word.nl} (${meanings(refused.clash.word)}).`}
        </p>
      )}
      <div className="scroll">
        {found.length + foundDeleted.length === 0 && <p>No words found</p>}
        <ul>
          {found.map((w) => {
            const origin = originOf(w.id);
            return (
              <li key={w.id}>
                {describe(w)}
                {origin !== "builtIn" && <span className="label">{origin === "added" ? "Added" : "Edited"}</span>}
                <span className="kind">{KIND_NAMES[w.t]}</span>
                {changes && <button aria-label={`Edit ${w.nl}`} onClick={() => onEdit(w)}>Edit</button>}
              </li>
            );
          })}
        </ul>
        {foundDeleted.length > 0 && (
          <>
            <h2>Deleted</h2>
            <ul>
              {foundDeleted.map((w) => (
                <li key={w.id}>
                  {describe(w)}
                  <span className="kind">{KIND_NAMES[w.t]}</span>
                  {changes && <button aria-label={`Restore ${w.nl}`} onClick={() => restore(w)}>Restore</button>}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
