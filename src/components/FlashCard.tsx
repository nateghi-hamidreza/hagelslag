import { useRef, useState, type PointerEvent } from "react";
import { KIND_NAMES, type Word } from "../data/words";
import { forms, type Direction } from "../lib/check";

export type Exit = "yes" | "no" | null;

interface Props {
  word: Word;
  dir: Direction;
  flipped: boolean;
  /** Set by the parent while the card flies off screen. */
  exit: Exit;
  onFlip: () => void;
  onSwipe: (ok: boolean) => void;
}

/** Drag distance (px) that counts as a swipe. */
const SWIPE_AT = 100;
/** Moves smaller than this (px) count as a tap. */
const TAP_UNDER = 6;

function faces(w: Word, dir: Direction) {
  const en = forms(w.en);
  const nl = forms(w.nl);
  return dir === "en-nl"
    ? {
        front: { tag: `${KIND_NAMES[w.t]} · English`, word: en[0], hint: en.length > 1 ? `also: ${en.slice(1).join(", ")}` : w.t === "n" ? "de or het?" : "" },
        back: { tag: `${KIND_NAMES[w.t]} · Dutch`, word: nl[0], hint: "" },
      }
    : {
        front: { tag: `${KIND_NAMES[w.t]} · Dutch`, word: nl[0], hint: "" },
        back: { tag: `${KIND_NAMES[w.t]} · English`, word: en[0], hint: en.length > 1 ? `also: ${en.slice(1).join(", ")}` : "" },
      };
}

export function FlashCard({ word, dir, flipped, exit, onFlip, onSwipe }: Props) {
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startX = useRef<number | null>(null);

  const f = faces(word, dir);

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (exit) return;
    startX.current = e.clientX;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (startX.current !== null) setDx(e.clientX - startX.current);
  };
  const up = () => {
    if (startX.current === null) return;
    startX.current = null;
    setDragging(false);
    if (Math.abs(dx) > SWIPE_AT) onSwipe(dx > 0);
    else if (Math.abs(dx) < TAP_UNDER) onFlip();
    setDx(0);
  };

  const x = exit ? (exit === "yes" ? "140%" : "-140%") : `${dx}px`;
  const rot = exit ? (exit === "yes" ? 18 : -18) : dx / 18;
  const yes = exit === "yes" ? 1 : Math.max(0, Math.min(1, dx / SWIPE_AT));
  const no = exit === "no" ? 1 : Math.max(0, Math.min(1, -dx / SWIPE_AT));

  return (
    <div
      className={`card flash${flipped ? " flipped" : ""}${dragging ? " dragging" : ""}`}
      tabIndex={0}
      aria-label={`Flashcard: ${flipped ? f.back.word : f.front.word}. Tap to flip.`}
      style={{
        transform: `translateX(${x}) rotate(${rot}deg)`,
        transition: dragging ? "none" : exit ? "transform .28s ease-in" : "transform .25s ease-out",
      }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    >
      <div className="inner">
        {(["front", "back"] as const).map((side) => (
          <div key={side} className={`face ${side}`}>
            <span className="tag">{f[side].tag}</span>
            <p className="word">{f[side].word}</p>
            {f[side].hint && <span className="hint">{f[side].hint}</span>}
            {side === "back" && word.ex && (
              <div className="example">
                <p lang="nl">{word.ex}</p>
                {word.exEn && <p className="en">{word.exEn}</p>}
              </div>
            )}
          </div>
        ))}
      </div>
      <span className="stamp yes" style={{ opacity: yes }}>Got it</span>
      <span className="stamp no" style={{ opacity: no }}>Again</span>
    </div>
  );
}
