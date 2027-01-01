import type { El, Track } from "../document/types";
import type { TrackRow } from "../document/tracks";
import { getState, select } from "../state/store";
import { getPickedCut, pickCut } from "./pickedCut";
import { getPickedTrack, pickTrack } from "./pickedTrack";

/** As much of the thing under the pointer as it takes to tell whether it is empty room. */
export type Under = Pick<Element, "classList" | "closest">;

/**
 * What a press in the timeline landed on. "lane" is empty room inside a track or the ruler, which answers
 * the press itself. "outside" is empty room anywhere else: the space itself, or below the tracks. null is something that is not room, such as a clip, a name or a button.
 */
export function roomUnder(t: Under, isSpace: boolean): "lane" | "outside" | null {
  if (t.classList.contains("time-lane")) return t.closest(".ruler") ? null : "lane";
  const outside = isSpace || ["time-inner", "time-row", "time-part-in"].some((c) => t.classList.contains(c));
  return outside && !t.closest(".ruler") ? "outside" : null;
}

/** A row's number and vertical span as measured when a drag began. */
export type RowSpan = { row: number; top: number; bottom: number };

/** How much of the way from one track to the next a held clip stays caught on the one it is at, half of it on each side, and the most that may be in pixels (#505). */
const CATCH = 0.2;
const CATCH_MOST = 8;

/**
 * Where a clip held on row `held` is once the hand has gone `d` pixels down (minus is up): how far down it shows, and the
 * row it lands on when let go. It goes along with the hand, and only near a track it lines up with it, a light catch; halfway
 * to the next track it is the next one's. `own` are the rows of all that is held, which go together: none past the top or
 * bottom track. The spans are those from the start of the drag (#499), of the tracks it may land on: sound stays among sound (#399).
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
  const way = b.by - a.by;
  const caught = Math.min((CATCH / 2) * way, CATCH_MOST);
  const shown = Math.max(0, Math.min(1, (d - a.by - caught) / (way - 2 * caught)));
  return { row: d - a.by <= way / 2 ? a.row : b.row, by: a.by + shown * way };
}

/** A track's row as it was when a clip drag began: its track id as key, its height, name and switches, so rows never flip or jump mid-drag (#499). */
export type DragRowSnap = { key: string; height: number; name: string; saved: Track | null };

/**
 * The rows to show during a clip drag: the ones there were when it started, each with what is on its track now (#499).
 * A track Duet makes or takes away on the way changes no row until the drop. What is held (`held`, with the row each came from)
 * stays drawn in its own row all the way, one piece in one size, and is only shown elsewhere; `target` marks the rows it
 * lands on. A thing on a new track counts for the row it was dropped on, the one under it.
 */
export function freezeDragRows(snap: DragRowSnap[], live: TrackRow[], held: Map<string, number>): { key: string; name: string; height: number; items: El[]; saved: Track | null; target: boolean }[] {
  const slot = new Map(snap.map((s, i) => [s.key, i]));
  const items: El[][] = snap.map(() => []);
  const targets = new Set<number>();
  live.forEach((row, at) => {
    const own = slot.get(row.track?.id ?? "");
    for (const el of row.items) {
      const known = (rows: TrackRow[]) => rows.map((r) => slot.get(r.track?.id ?? "")).find((i) => i !== undefined);
      const under = () => known(live.slice(at + 1));
      const above = () => known(live.slice(0, at).reverse());
      const to = own ?? under() ?? above();
      if (to === undefined) continue;
      if (held.has(el.id)) targets.add(to);
      items[held.get(el.id) ?? to].push(el);
    }
  });
  return snap.map((s, i) => ({ ...s, items: items[i], saved: live.find((r) => r.track?.id === s.key)?.track ?? s.saved, target: targets.has(i) }));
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
 * How far the timeline scrolls while a clip is held near its edge, in pixels: `push` is how far the pointer is into the
 * edge (minus is left), `ms` the time since the last step, 0 for the first. It goes by time, so a slow computer
 * scrolls as fast as a quick one, in bigger steps (#380).
 */
export const edgeStep = (push: number, ms: number) => Math.sign(push) * Math.min(28, 2 + Math.abs(push) * 0.4) * (ms ? Math.min(ms, 150) / (1000 / 60) : 1);

/** What a zoom holds in place: the time `t` that is `x` pixels from the left of the timeline. `seen` is how the timeline stood with it, null until it is on screen. */
export interface Aim {
  x: number;
  t: number;
  seen: { scrolled: number; pps: number; names: number } | null;
}

/** How far along the timeline is scrolled when the aim is in its place. */
export const scrollFor = (aim: Aim, pps: number, names: number) => Math.max(0, aim.t * pps + names - aim.x);

/**
 * The aim of the next zoom step at `x`. Steps at one spot keep the time they began with, or the rounding of each would make it drift;
 * moved, scrolled or changed since, like from Edit to Motion, it is what is there now. Steps can come faster than the screen, so then it is measured from where the last one is going.
 */
export function aimAt(was: Aim | null, x: number, scrolled: number, pps: number, names: number): Aim {
  const seen = was?.seen;
  if (was && was.x === x && (!seen || (seen.scrolled === scrolled && seen.pps === pps && seen.names === names))) return { ...was, seen: null };
  const from = was && !seen ? scrollFor(was, pps, names) : scrolled;
  return { x, t: (x + from - names) / pps, seen: null };
}

/** A place on the screen, in pixels. */
export type Box = { left: number; right: number; top: number; bottom: number };

/**
 * Which clip stays in sight when the timeline goes between Edit and Motion (#399): one that is picked and on screen, else the
 * one nearest the middle of what is on screen, so a picked clip that was scrolled away from never pulls the timeline back to it.
 * Null when no clip is on screen. `view` is the room the clips show in, beside the names and under the ruler.
 */
export function clipToFollow(bars: (Box & { id: string })[], picked: string[], view: Box): string | null {
  const [x, y] = [(view.left + view.right) / 2, (view.top + view.bottom) / 2];
  const away = (b: Box) => Math.hypot(Math.max(b.left - x, 0, x - b.right), Math.max(b.top - y, 0, y - b.bottom));
  const seen = bars.filter((b) => b.right > view.left && b.left < view.right && b.bottom > view.top && b.top < view.bottom).sort((a, b) => away(a) - away(b));
  return (seen.find((b) => picked.includes(b.id)) ?? seen[0])?.id ?? null;
}
