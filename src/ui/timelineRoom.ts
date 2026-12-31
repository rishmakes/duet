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

/** How much of the way from one track to the next a held clip stays caught on the one it is at, half of it on each side (#505). */
const CATCH = 0.2;

/**
 * Where a clip held on row `held` is once the hand has gone `d` pixels down (minus is up): how far down it shows, and the
 * row it lands on when let go. It goes along with the hand, and only near a track it lines up with it, a light catch; halfway
 * to the next track it is the next one's. `own` are the rows of all that is held, which go together: none past the top or
 * bottom track. The spans are those from the start, so rows changing height mid-drag never flip it (#499).
 */
export function heldAt(spans: RowSpan[], own: number[], held: number, d: number): { row: number; by: number } {
  const middle = new Map(spans.map((s) => [s.row, (s.top + s.bottom) / 2]));
  const from = middle.get(held);
  if (from === undefined) return { row: held, by: 0 };
  const rests = [...middle]
    .filter(([row]) => middle.has(Math.min(...own) + row - held) && middle.has(Math.max(...own) + row - held))
    .map(([row, y]) => ({ row, by: y - from }))
    .sort((a, b) => a.by - b.by);
  const below = rests.findIndex((r) => r.by > d);
  if (below === 0) return rests[0];
  if (below < 0) return rests[rests.length - 1];
  const [a, b] = [rests[below - 1], rests[below]];
  const along = (d - a.by) / (b.by - a.by);
  const shown = Math.max(0, Math.min(1, (along - CATCH / 2) / (1 - CATCH)));
  return { row: along < 0.5 ? a.row : b.row, by: a.by + shown * (b.by - a.by) };
}

/** A track's row as it was when a clip drag began: its track id as key, its height, name and switches, so rows never flip or jump mid-drag (#499). */
export type DragRowSnap = { key: string; height: number; name: string; saved: Track | null };

/**
 * The rows to show during a clip drag: the ones there were when it started, each with what is on its track now (#499).
 * A track Duet makes or takes away on the way changes no row until the drop. A thing on a new one shows on the row it was
 * dropped on: the one under it, or for a sound the one above.
 */
export function freezeDragRows(snap: DragRowSnap[], live: TrackRow[]): { key: string; name: string; height: number; items: El[]; saved: Track | null }[] {
  const slot = new Map(snap.map((s, i) => [s.key, i]));
  const items: El[][] = snap.map(() => []);
  live.forEach((row, at) => {
    const own = slot.get(row.track?.id ?? "");
    for (const el of row.items) {
      const known = (rows: TrackRow[]) => rows.map((r) => slot.get(r.track?.id ?? "")).find((i) => i !== undefined);
      const under = () => known(live.slice(at + 1));
      const above = () => known(live.slice(0, at).reverse());
      const to = own ?? (el.type === "sound" ? (above() ?? under()) : (under() ?? above()));
      if (to !== undefined) items[to].push(el);
    }
  });
  return snap.map((s, i) => ({ ...s, items: items[i], saved: live.find((r) => r.track?.id === s.key)?.track ?? s.saved }));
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
