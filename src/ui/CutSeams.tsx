import { useState } from "react";
import { CUT_MOVE_NAMES, moveLength, seamsIn } from "../document/moves";
import type { Doc, El } from "../document/types";
import { TRANSITION_DRAG, draggedKind, pickCut, putTransition, usePickedCut } from "./pickedCut";
import { closeCutMenu, toggleCutMenu, useCutMenu } from "./CutMenu";

/** The mark of a transition: two arrows meeting at the cut. Edit shows it whole; Motion shows one half on each clip. */
export function MoveMark({ half }: { half?: "out" | "in" }) {
  return (
    <svg viewBox={half === "in" ? "6 0 6 8" : half === "out" ? "0 0 6 8" : "0 0 12 8"} width={half ? 6 : 12} height="8" aria-hidden="true">
      <path d={half === "in" ? "M11 1 6 4 11 7Z" : half === "out" ? "M1 1 6 4 1 7Z" : "M1 1 6 4 1 7Z M11 1 6 4 11 7Z"} fill="currentColor" />
    </svg>
  );
}

/**
 * The cuts on one track in Edit: where one clip ends and the next starts. A cut with no transition shows a
 * "+" while the pointer is over the track; one with a transition shows a badge as long as the transition.
 */
export default function CutSeams({ doc, frame, items, pps }: { doc: Doc; frame: El; items: El[]; pps: number }) {
  const menu = useCutMenu();
  const picked = usePickedCut();
  // the cut a transition tile from Assets is over. Every hook stays above the early return below: the first cut on a
  // track (a split) would otherwise add a hook and blank the screen (#423)
  const [over, setOver] = useState<string | null>(null);
  const here = new Set(items.map((el) => el.id));
  const seams = seamsIn(doc, frame).filter((s) => here.has(s.a.id) && here.has(s.b.id));
  if (!seams.length) return null;
  // a transition tile from Assets lets go on a cut: the "+" or the badge there takes it
  const takes = (id: string) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes(TRANSITION_DRAG)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "copy";
      setOver(id);
    },
    onDragLeave: () => setOver((o) => (o === id ? null : o)),
    onDrop: (e: React.DragEvent) => {
      const kind = draggedKind(Array.from(e.dataTransfer.types), (t) => e.dataTransfer.getData(t));
      setOver(null);
      if (!kind) return;
      e.preventDefault();
      e.stopPropagation();
      closeCutMenu();
      putTransition(id, kind);
    },
  });
  // one click picks the cut, so its settings show on the right and Cmd+V pastes onto it, and opens its choices here
  const click = (id: string) => (e: React.MouseEvent) => {
    e.stopPropagation();
    pickCut(id);
    toggleCutMenu(id, e.currentTarget);
  };
  return (
    <>
      {seams.map(({ a, b, at }) => {
        const move = b.cutIn;
        if (!move) {
          return (
            <button
              key={b.id}
              className={`cut-plus ${menu === b.id ? "open" : ""} ${picked === b.id ? "picked" : ""} ${over === b.id ? "drop" : ""}`}
              {...takes(b.id)}
              data-name={`cut-plus-${b.name}`}
              style={{ left: at * pps }}
              title="Add a transition at this cut"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={click(b.id)}
            >
              +
            </button>
          );
        }
        const len = moveLength(move, a, b, frame);
        const w = Math.max(18, len * pps);
        return (
          <button
            key={b.id}
            className={`cut-badge ${move.kind} ${picked === b.id ? "picked" : ""} ${over === b.id ? "drop" : ""}`}
            {...takes(b.id)}
            data-name={`cut-badge-${b.name}`}
            style={{ left: at * pps - w / 2, width: w }}
            title={`${CUT_MOVE_NAMES[move.kind]}, ${Math.round(len * 100) / 100} s. Click to change or remove it`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={click(b.id)}
          >
            <MoveMark />
          </button>
        );
      })}
    </>
  );
}
