import { useEffect, useRef, useState, type FormEvent } from "react";
import { KIND_NAMES, type Word, type WordType } from "../data/words";
import type { Clash, Origin } from "../lib/deck";
import { draftOf, meanings, readDraft, type Draft } from "../lib/draft";
import type { WordChanges } from "../lib/useProgress";
import { Segmented } from "./Controls";

/** What the form last had to say. */
type Notice = { problem: string } | { clash: Clash } | { done: string };

const KINDS = (Object.keys(KIND_NAMES) as WordType[]).map((value) => ({ value, label: KIND_NAMES[value] }));

interface Props {
  /** The word to edit, or null to add one. */
  word: Word | null;
  origin: Origin | null;
  /** The kind that a new word starts with, if any. */
  kind: Draft["t"];
  changes: WordChanges;
  onClose: () => void;
}

/** Adds words, one after another, or edits one. */
export function WordForm({ word, origin, kind, changes, onClose }: Props) {
  const [draft, setDraft] = useState(() => draftOf(word, kind));
  const [notice, setNotice] = useState<Notice | null>(null);
  const dutch = useRef<HTMLInputElement>(null);

  useEffect(() => dutch.current?.focus(), []);

  const change = (part: Partial<Draft>) => setDraft((d) => ({ ...d, ...part }));
  /** Ready for the next word. */
  const clear = (done: string) => {
    setNotice({ done });
    setDraft(draftOf(null, kind));
    dutch.current?.focus();
  };

  const save = (e: FormEvent) => {
    e.preventDefault();
    const read = readDraft(draft);
    if ("problems" in read) return setNotice({ problem: read.problems.join(" ") });
    const clash = changes.save(read.entry, word?.id);
    if (clash) setNotice({ clash });
    else if (word) onClose();
    else clear(`Added ${read.entry.nl}.`);
  };

  const restoreDeleted = (deleted: Word) => {
    const clash = changes.restore(deleted.id);
    if (clash) setNotice({ clash });
    else if (word) setNotice({ done: `Restored ${deleted.nl}.` });
    else clear(`Restored ${deleted.nl}.`);
  };

  const restoreOriginal = (id: string) => {
    const clash = changes.restore(id);
    if (clash) setNotice({ clash });
    else onClose();
  };

  const remove = ({ id, nl }: Word) => {
    const consequence = origin === "added"
      ? "You added this word yourself, so you can't get it back."
      : "It leaves the cards and the counts. You can restore the original from the word list.";
    if (!confirm(`Delete "${nl}"? ${consequence}`)) return;
    changes.remove(id);
    onClose();
  };

  const clash = notice && "clash" in notice ? notice.clash : null;

  return (
    <form className="word-form" autoComplete="off" onSubmit={save}>
      <h2>{word ? "Edit word" : "Add word"}</h2>
      <div className="kinds">
        <Segmented<Draft["t"]>
          label="Kind"
          value={draft.t}
          options={KINDS}
          onChange={(t) => change({ t })}
        />
        {draft.t === "n" && (
          <Segmented<Draft["article"]>
            label="Article"
            value={draft.article}
            options={[{ value: "de", label: "de" }, { value: "het", label: "het" }]}
            onChange={(article) => change({ article })}
          />
        )}
      </div>
      <label htmlFor="word-nl">Dutch</label>
      <input
        id="word-nl"
        ref={dutch}
        type="text"
        lang="nl"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        value={draft.nl}
        onChange={(e) => change({ nl: e.target.value })}
      />
      <label htmlFor="word-en">English, with commas between meanings</label>
      <input
        id="word-en"
        type="text"
        autoCapitalize="off"
        value={draft.en}
        onChange={(e) => change({ en: e.target.value })}
      />
      <label htmlFor="word-ctx">Context of the English (optional)</label>
      <input
        id="word-ctx"
        type="text"
        value={draft.ctx}
        onChange={(e) => change({ ctx: e.target.value })}
      />
      <label htmlFor="word-ex">Example sentence (optional)</label>
      <input
        id="word-ex"
        type="text"
        lang="nl"
        autoCorrect="off"
        spellCheck={false}
        value={draft.ex}
        onChange={(e) => change({ ex: e.target.value })}
      />
      <label htmlFor="word-ex-en">Translation of the sentence (optional)</label>
      <input
        id="word-ex-en"
        type="text"
        value={draft.exEn}
        onChange={(e) => change({ exEn: e.target.value })}
      />
      {notice && "problem" in notice && <p className="problem" role="alert">{notice.problem}</p>}
      {clash && (
        <div className="problem" role="alert">
          <p>
            {clash.deleted
              ? `You deleted the built-in word ${clash.word.nl} (${meanings(clash.word)}).`
              : `You already have ${clash.word.nl}: ${meanings(clash.word)}.`}
          </p>
          {clash.deleted && <button type="button" onClick={() => restoreDeleted(clash.word)}>Restore {clash.word.nl}</button>}
        </div>
      )}
      <p className="saved" role="status">{notice && "done" in notice && notice.done}</p>
      <div className="actions">
        <button type="button" onClick={onClose}>Cancel</button>
        <button className="primary" type="submit">Save</button>
      </div>
      {word && (
        <div className="extras">
          {origin === "edited" && <button type="button" onClick={() => restoreOriginal(word.id)}>Restore original</button>}
          <button type="button" onClick={() => remove(word)}>Delete</button>
        </div>
      )}
    </form>
  );
}
