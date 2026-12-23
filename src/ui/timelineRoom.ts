import { getState, select } from "../state/store";
import { getPickedCut, pickCut } from "./pickedCut";
import { getPickedTrack, pickTrack } from "./pickedTrack";

/** As much of the thing under the pointer as it takes to tell whether it is empty room. */
export type Under = Pick<Element, "classList" | "closest">;

/**
 * What a press in the timeline landed on. "lane" is empty room inside a track or the ruler, which answers
 * the press itself. "outside" is empty room anywhere else: the space itself, below the tracks, or beside
 * + New track. null is something that is not room, such as a clip, a name or a button.
 */
export function roomUnder(t: Under, isSpace: boolean): "lane" | "outside" | null {
  if (t.classList.contains("time-lane")) return t.closest(".ruler") ? null : "lane";
  const outside = isSpace || t.classList.contains("time-inner") || t.classList.contains("time-row") || (t.classList.contains("time-name") && !!t.closest(".track-add-row"));
  return outside && !t.closest(".ruler") ? "outside" : null;
}

/** A row's number and vertical span as measured when a drag began. */
export type RowSpan = { row: number; top: number; bottom: number };

/**
 * The row under pointerY using the spans measured when the drag started, so rows changing height
 * mid-drag never flip the target back and forth (#499). Returns null when outside every row.
 */
export function rowAt(spans: RowSpan[], pointerY: number): number | null {
  for (const s of spans) if (pointerY >= s.top && pointerY < s.bottom) return s.row;
  return null;
}

/** A click on empty room in a frame's timeline lets go of everything picked there: things, its track, a transition. */
export function letGoInTimeline(frameId: string) {
  if (getState().selection.length) select([]);
  if (getPickedTrack()?.frameId === frameId) pickTrack(null);
  if (getPickedCut()) pickCut(null);
}
