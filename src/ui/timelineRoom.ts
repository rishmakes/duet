import type { El, Track } from "../document/types";
import type { TrackRow } from "../document/tracks";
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
 * mid-drag never flip the target back and forth (#499). Above the top row it is the top row and below the
 * bottom row the bottom one, so a clip dragged past the last track stays there instead of jumping back (#499).
 * Null only when there are no rows.
 */
export function rowAt(spans: RowSpan[], pointerY: number): number | null {
  if (!spans.length) return null;
  for (const s of spans) if (pointerY >= s.top && pointerY < s.bottom) return s.row;
  const top = spans.reduce((a, b) => (b.top < a.top ? b : a));
  const bottom = spans.reduce((a, b) => (b.bottom > a.bottom ? b : a));
  return pointerY < top.top ? top.row : bottom.row;
}

/** A row's key, height and name as frozen when a clip drag begins, so rows never flip or jump mid-drag (#499). */
export type DragRowSnap = { key: string; height: number; name: string };

/**
 * Map live rows onto the row slots frozen when a clip drag started (#499).
 * Keeps row count, keys and heights fixed until drop, and maps items by saved track index when
 * `savedTracks` matches the frozen count so temporary evicted rows from `trackRows()` never appear mid-drag.
 */
export function freezeDragRows(
  snap: DragRowSnap[],
  liveRows: TrackRow[],
  savedTracks: Track[] | undefined,
  items: El[],
): { key: string; name: string; height: number; items: El[]; saved: Track | null }[] {
  if (savedTracks && savedTracks.length === snap.length) {
    const buckets: El[][] = snap.map(() => []);
    const idxByTrackId = new Map(savedTracks.map((t, i) => [t.id, i]));
    const liveIdxByElId = new Map<string, number>();
    liveRows.forEach((r, ri) => {
      for (const el of r.items) liveIdxByElId.set(el.id, ri);
    });
    const maxIdx = snap.length - 1;
    for (const el of items) {
      const savedIdx = el.track ? idxByTrackId.get(el.track) : undefined;
      if (savedIdx !== undefined) {
        buckets[savedIdx].push(el);
      } else if (maxIdx >= 0) {
        const liveIdx = liveIdxByElId.get(el.id) ?? 0;
        buckets[Math.max(0, Math.min(maxIdx, liveIdx))].push(el);
      }
    }
    return snap.map((s, i) => ({
      key: s.key,
      name: s.name,
      height: s.height,
      items: buckets[i],
      saved: savedTracks[i] ?? null,
    }));
  }
  return snap.map((s, i) => ({
    key: s.key,
    name: s.name,
    height: s.height,
    items: liveRows[i]?.items ?? [],
    saved: savedTracks?.[i] ?? null,
  }));
}

/** A click on empty room in a frame's timeline lets go of everything picked there: things, its track, a transition. */
export function letGoInTimeline(frameId: string) {
  if (getState().selection.length) select([]);
  if (getPickedTrack()?.frameId === frameId) pickTrack(null);
  if (getPickedCut()) pickCut(null);
  letGoes.forEach((f) => f());
}

/** What else lets go with a click on empty room, such as a picked gap the timeline keeps itself (#525). */
const letGoes = new Set<() => void>();
export const onLetGoInTimeline = (f: () => void) => {
  letGoes.add(f);
  return () => void letGoes.delete(f);
};

/** What a click may land on and keep a picked gap: the gap itself, its right-click menu, or the bar's Close gap. Anything else lets it go (the creator, 26 Dec). */
const KEEPS_GAP = ".time-gap, .ctx, [data-name='act-close-gap']";
export const keepsGap = (target: Pick<Element, "closest"> | null) => !!target?.closest(KEEPS_GAP);

/**
 * Where a layer goes in its frame when its bar is pulled from row `own` onto row `over` in Layers (#160): pulled up,
 * in front of the layer on that row; pulled down, behind it. `childIds` run from the back, as the frame keeps them;
 * `rowIds` run from the front, as the rows show them. Null when the row holds no layer.
 */
export function layerIndexFor(childIds: readonly string[], rowIds: readonly (string | undefined)[], own: number, over: number): number | null {
  const target = rowIds[over];
  const at = target ? childIds.indexOf(target) : -1;
  if (at < 0 || over === own) return null;
  return over < own ? at + 1 : at;
}

/**
 * How far the timeline scrolls while a clip is held near its edge, in pixels: `push` is how far the pointer is into the
 * edge (minus is left), `ms` the time since the last step, 0 for the first. It goes by time, so a slow computer
 * scrolls as fast as a quick one, in bigger steps (#380).
 */
export const edgeStep = (push: number, ms: number) => Math.sign(push) * Math.min(28, 2 + Math.abs(push) * 0.4) * (ms ? Math.min(ms, 150) / (1000 / 60) : 1);
