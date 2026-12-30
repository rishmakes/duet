import { isDerived } from "./components";
import { spanOf } from "./time";
import type { Doc, El, Track } from "./types";

/** What a thing is on the timeline: a video clip, a sound, or a title (text and shapes). Any track holds any of them; it sets how tall a row starts. */
export type TrackKind = "clips" | "sound" | "titles";

/** What kind of thing this is on the timeline. */
export const trackKind = (el: El | undefined): TrackKind | null => (!el ? null : el.type === "video" ? "clips" : el.type === "sound" ? "sound" : "titles");

/** The saved track a thing sits on, if its frame has one for it. */
export function trackOf(doc: Doc, el: El): Track | null {
  if (!el.track || !el.parentId) return null;
  return doc.elements[el.parentId]?.tracks?.find((t) => t.id === el.track) ?? null;
}

/** Whether a thing is hidden, by itself or by its track. */
export const hiddenHere = (doc: Doc, el: El) => !!el.hidden || !!trackOf(doc, el)?.hidden;

/** How loud a clip or sound is at rest, from 0 to 1, with its track: nothing when its track is silent. Over time, see gainAt. */
export const loudness = (doc: Doc, el: El) => (trackOf(doc, el)?.silent ? 0 : (trackOf(doc, el)?.volume ?? 1) * el.volume);

/** Seconds two things on a track may touch by and still count as beside each other, not over each other. */
export const TOUCH = 0.03;

/** Whether two things show at the same time in the frame. */
const overlap = (a: El, b: El, frame: El) => {
  const x = spanOf(a, frame);
  const y = spanOf(b, frame);
  // something as short as a flash is still seen, so it may only touch by half of itself
  const slack = Math.min(TOUCH + 0.0001, (x.end - x.start) / 2, (y.end - y.start) / 2);
  return Math.min(x.end, y.end) - Math.max(x.start, y.start) > slack;
};

/** Whether a thing is seen. A sound is only heard, so it covers nothing, and it may share a track with a clip or a title at the same time. */
const seen = (el: El) => el.type !== "sound";

/**
 * Where things dragged together land, by row number (top is 0): all move by as many rows as the one held
 * moved, only as far as the topmost and bottommost have room, so each stays apart on its own row (#444).
 * With the pointer over no row, they stay where they are.
 */
export function shiftedRows(own: number[], held: number, over: number | null, count: number): number[] {
  const by = over === null ? 0 : Math.max(-Math.min(...own), Math.min(count - 1 - Math.max(...own), over - held));
  return own.map((row) => row + by);
}

/** Sort things into as few rows as they fit in, front first, so none in a row show at the same time. */
export function packRows(list: El[], frame: El): El[][] {
  const rows: El[][] = [];
  for (const el of list) {
    const row = rows.find((r) => !r.some((other) => overlap(el, other, frame)));
    if (row) row.push(el);
    else rows.push([el]);
  }
  return rows;
}

/**
 * What a saved track can show, from its things front first: the ones that do not play at the same time as
 * one behind them that is seen too. The rest go on another row, so a clip is never drawn over and hidden.
 */
function keepApart(list: El[], frame: El): El[] {
  const kept: El[] = [];
  for (const el of [...list].reverse()) if (!kept.some((other) => seen(other) === seen(el) && overlap(el, other, frame))) kept.push(el);
  return kept.reverse();
}

/** One row on a frame's timeline in Edit. A row with no track is one Duet made by itself and has not saved. */
export interface TrackRow {
  /** Its place among the rows, top first. */
  index: number;
  name: string;
  track: Track | null;
  items: El[];
}

export const baseName = (kind: TrackKind) => (kind === "clips" ? "Clips" : kind === "sound" ? "Sound" : "Titles");

/** What a row mostly holds, for how tall it starts: a row with a video clip is a clip row, one with only sound a sound row. An empty row is a clip row. */
export function rowLook(items: El[]): TrackKind {
  if (!items.length || items.some((el) => el.type === "video")) return "clips";
  return items.some((el) => el.type === "sound") ? "sound" : "titles";
}

/** A track as files from before 31 Oct 2026 saved it: each held one kind of thing. */
type KindTrack = Track & { kind?: TrackKind };

/**
 * The rows as Duet showed them when each track held one kind of thing: titles on top, then clips, then sound.
 * A thing with no track yet goes on the first row of its kind it fits on, or a new one under them. Used for a
 * scene with no saved tracks, and once, to open a file saved that way.
 */
function rowsByKind(doc: Doc, frame: El): TrackRow[] {
  const out: TrackRow[] = [];
  for (const kind of ["titles", "clips", "sound"] as const) {
    // front first, the way the timeline lists things
    const items = frame.childIds.map((id) => doc.elements[id]).filter((el): el is El => !!el && trackKind(el) === kind).reverse();
    const saved = ((frame.tracks ?? []) as KindTrack[]).filter((t) => (t.kind ?? "clips") === kind);
    const rows: TrackRow[] = saved.map((track, index) => ({ index, name: track.name, track, items: keepApart(items.filter((el) => el.track === track.id), frame) }));
    const placed = new Set(rows.flatMap((r) => r.items));
    const loose = items.filter((el) => !placed.has(el));
    const extra: El[][] = [];
    for (const el of loose) {
      const fits = (list: El[]) => !list.some((other) => overlap(el, other, frame));
      const row = rows.find((r) => fits(r.items));
      if (row) row.items.push(el);
      else {
        const more = extra.find(fits);
        if (more) more.push(el);
        else extra.push([el]);
      }
    }
    for (const list of extra) rows.push({ index: rows.length, name: `${baseName(kind)} ${rows.length + 1}`, track: null, items: list });
    out.push(...rows);
  }
  return out.map((r, index) => ({ ...r, index }));
}

/** Whether a scene's tracks were saved when each held one kind of thing. */
export const oldTracks = (frame: El) => ((frame.tracks ?? []) as KindTrack[]).some((t) => t.kind);

/** Whether a scene's things have tracks of their own that say where they are. */
const hasTracks = (frame: El) => !!frame.tracks?.length && !oldTracks(frame);

/** A name for a new track that no other track of the frame has. */
export function freshName(tracks: Track[]) {
  let n = tracks.length + 1;
  while (tracks.some((t) => t.name === `Track ${n}`)) n++;
  return `Track ${n}`;
}

/**
 * Rows made from what the picture shows, for a scene whose tracks do not say it all: one that has none yet, or a file
 * from before 31 Dec 2026, when a saved track could disagree with what was in front. Every thing seen in front
 * of another is put on a row above it. It is used once, to make the tracks; from then on the tracks decide (settleTracks).
 */
function rowsAsDrawn(doc: Doc, frame: El): TrackRow[] {
  // front first, the way the timeline lists things
  const items = frame.childIds.map((id) => doc.elements[id]).filter((el): el is El => !!el).reverse();
  const rows: TrackRow[] = hasTracks(frame)
    ? frame.tracks!.map((track, index) => ({ index, name: track.name, track, items: keepApart(items.filter((el) => el.track === track.id), frame) }))
    : rowsByKind(doc, frame);
  const names = rows.map((r) => ({ id: "", name: r.name }));
  const rowOf = new Map<El, TrackRow>();
  for (const row of rows) for (const el of row.items) rowOf.set(el, row);
  // what is drawn is the truth, so a saved row that says otherwise is a mistake: the thing it hurts most goes loose, to be placed again below
  const wrong = (a: El, b: El) => {
    // a is in front of b when it comes first in the list, and it must then sit on a row above
    const [front, back] = items.indexOf(a) < items.indexOf(b) ? [a, b] : [b, a];
    return seen(a) && seen(b) && overlap(a, b, frame) && rows.indexOf(rowOf.get(front)!) > rows.indexOf(rowOf.get(back)!);
  };
  for (;;) {
    const placed = [...rowOf.keys()];
    let worst: El | null = null;
    let most = 0;
    for (const a of placed) {
      const count = placed.filter((b) => b !== a && wrong(a, b)).length;
      // the one with most quarrels moved; at a tie, the one further back
      if (count > most || (count === most && count > 0 && items.indexOf(a) > items.indexOf(worst!))) {
        worst = a;
        most = count;
      }
    }
    if (!worst) break;
    const row = rowOf.get(worst)!;
    row.items = row.items.filter((el) => el !== worst);
    rowOf.delete(worst);
  }
  // the oldest first, so a thing put in later never pushes an earlier one off its row
  for (const el of items.filter((el) => !rowOf.has(el)).reverse()) {
    // a row above every row of what it covers in time and behind it, and below every row of what is in front of it, so Edit and the layers agree
    const at = items.indexOf(el);
    let lo = 0;
    let hi = rows.length;
    for (const [other, row] of rowOf) {
      if (!seen(el) || !seen(other) || !overlap(el, other, frame)) continue;
      const i = rows.indexOf(row);
      if (items.indexOf(other) < at) lo = Math.max(lo, i + 1);
      else hi = Math.min(hi, i);
    }
    hi = Math.max(lo, hi);
    const fits = (r: TrackRow) => !r.items.some((other) => overlap(el, other, frame));
    const row = rows.slice(lo, hi).find(fits);
    if (row) {
      row.items.push(el);
      rowOf.set(el, row);
    } else {
      const name = freshName(names);
      names.push({ id: "", name });
      const made: TrackRow = { index: 0, name, track: null, items: [el] };
      rows.splice(lo, 0, made);
      rowOf.set(el, made);
    }
  }
  // two ways to put right what still disagrees with the picture; the one with fewer rows wins
  const [up, down] = [asPictured(rows, items, frame, true), asPictured(rows, items, frame, false)];
  return (down.length <= up.length ? down : up).map((r, index) => ({ ...r, index }));
}

/**
 * Rows that agree with the picture in every case: what is under something it is drawn over goes up, one after another
 * from the back, or what is above something drawn over it goes down, from the front. A row left empty by it goes.
 */
function asPictured(from: TrackRow[], items: El[], frame: El, up: boolean): TrackRow[] {
  const rows = from.map((r) => ({ ...r, items: [...r.items] }));
  const empty = new Set(rows.filter((r) => !r.items.length));
  const rowOf = new Map(rows.flatMap((r) => r.items.map((el) => [el, r] as const)));
  const done: El[] = [];
  const list = items.filter(seen);
  for (const el of up ? list.reverse() : list) {
    // the nearest row, on the way it goes, of what it shows together with
    const met = done.filter((o) => overlap(el, o, frame)).map((o) => rows.indexOf(rowOf.get(o)!));
    const wall = up ? Math.min(rows.length, ...met) : Math.max(-1, ...met);
    done.push(el);
    const own = rowOf.get(el)!;
    if (up ? rows.indexOf(own) < wall : rows.indexOf(own) > wall) continue;
    own.items = own.items.filter((o) => o !== el);
    const beyond = up ? rows.slice(0, wall).reverse() : rows.slice(wall + 1);
    let to = beyond.find((r) => !r.items.some((o) => overlap(el, o, frame)));
    if (!to) {
      to = { index: 0, name: freshName(rows.map((r) => ({ id: "", name: r.name }))), track: null, items: [] };
      rows.splice(up ? wall : wall + 1, 0, to);
    }
    to.items.push(el);
    rowOf.set(el, to);
  }
  return rows.filter((r) => r.items.length || empty.has(r));
}

/**
 * The rows on a frame's timeline in Edit, top first: each thing on the track it was put on, always. Any track holds
 * clips, sounds, text and shapes alike. A scene without saved tracks sorts its things into title, clip and sound rows by itself.
 */
export function trackRows(doc: Doc, frame: El): TrackRow[] {
  if (!hasTracks(frame)) return rowsAsDrawn(doc, frame);
  const onTrack = (el: El | undefined): el is El => !!el && frame.tracks!.some((t) => t.id === el.track);
  if (!frame.childIds.every((id) => !doc.elements[id] || onTrack(doc.elements[id]))) {
    const settled = settleTracks(doc, doc, []);
    return trackRows(settled, settled.elements[frame.id]);
  }
  // front first, the way the timeline lists things
  const items = frame.childIds.map((id) => doc.elements[id]).filter(onTrack).reverse();
  return frame.tracks!.map((track, index) => ({ index, name: track.name, track, items: items.filter((el) => el.track === track.id) }));
}

/** A new track id. */
let made = 0;
export const newTrackId = () => `track-${Date.now().toString(36)}${(made++).toString(36)}`;

/**
 * The scene's own tracks. One that has none yet gets them from the rows it shows, so everything stays put from now on.
 * Works on a copy of the document that is being changed.
 */
export function keepTracks(doc: Doc, frameId: string): Track[] {
  const frame = doc.elements[frameId];
  return hasTracks(frame) ? frame.tracks! : saveRows(doc, frame, trackRows(doc, frame));
}

/** Make rows the scene's own tracks. Changes the document it is given. */
function saveRows(doc: Doc, frame: El, rows: TrackRow[]): Track[] {
  const tracks: Track[] = [];
  for (const row of rows) {
    const { kind: _, ...track }: KindTrack = row.track ?? { id: newTrackId(), name: row.name };
    tracks.push(track);
    for (const el of row.items) doc.elements[el.id].track = track.id;
  }
  frame.tracks = tracks;
  return tracks;
}

/** Things seen, back to front, put in the order of their tracks: a higher track is in front. On one track they keep the order they had. */
const byTrack = (list: El[], row: (el: El) => number) => list.map((el, i) => ({ el, i })).sort((a, b) => row(b.el) - row(a.el) || a.i - b.i).map((x) => x.el);

/** The frame's list with the things seen in a new order. A sound stays right after the thing it came after. */
function reordered(doc: Doc, frame: El, order: El[]): string[] {
  const after = new Map<string, string[]>([["", []]]);
  let last = "";
  for (const id of frame.childIds) {
    if (doc.elements[id] && seen(doc.elements[id])) after.set((last = id), []);
    else after.get(last)!.push(id);
  }
  return [...after.get("")!, ...order.flatMap((el) => [el.id, ...after.get(el.id)!])];
}

/**
 * A scene from a file, made ready: every thing has its track, and what is in front follows from the tracks. A file
 * where the two say different things gets its tracks from the picture, once, so it looks as it did when it was saved.
 * Changes the document it is given.
 */
export function openTracks(doc: Doc, frameId: string) {
  const frame = doc.elements[frameId];
  const things = frame.childIds.map((id) => doc.elements[id]).filter((el) => !!el);
  if (!things.length) return;
  const row = (el: El) => (frame.tracks ?? []).findIndex((t) => t.id === el.track);
  const right = (a: El, b: El) => !overlap(a, b, frame) || (seen(a) && seen(b) ? row(a) > row(b) : seen(a) !== seen(b) || row(a) !== row(b));
  const agree = hasTracks(frame) && things.every((a, i) => row(a) >= 0 && things.slice(i + 1).every((b) => right(a, b)));
  if (!agree) saveRows(doc, frame, rowsAsDrawn(doc, frame));
  frame.childIds = reordered(doc, frame, byTrack(things.filter(seen), row));
}

/**
 * The one place that decides where things are on the tracks, after every change (31 Dec 2026). A thing stays on the track
 * it was put on, and a higher track is in front. Only what the change touched may go to another track by itself, and only when:
 * it is new here and no track was asked for; its new time covers something on its own track; or it was brought forward or sent back among
 * the layers, and its track no longer fits that. It then goes on the nearest track that fits, or on a new one.
 * `moved` names what the change was asked to move.
 */
export function settleTracks(before: Doc, after: Doc, moved: string[]): Doc {
  let out = after;
  for (const frame of Object.values(after.elements)) if (frame.type === "frame" && hasTracks(frame) && !isDerived(frame.id)) out = settleScene(before, out, frame, moved);
  return out;
}

function settleScene(before: Doc, after: Doc, frame: El, moved: string[]): Doc {
  const things = frame.childIds.map((id) => after.elements[id]).filter((el) => !!el);
  let tracks = frame.tracks!;
  const trackIds = new Map(things.map((el) => [el, el.track]));
  let rows = new Map(tracks.map((t, i) => [t.id, i]));
  const row = (el: El) => rows.get(trackIds.get(el) ?? "") ?? -1;

  // what the change touched, and of that, what has to find a track
  const was = before.elements[frame.id];
  const here = (el: El) => before.elements[el.id]?.parentId === frame.id;
  const stack = (doc: Doc, ids: string[]) => ids.filter((id) => doc.elements[id] && seen(doc.elements[id]) && before.elements[id]?.parentId === frame.id && after.elements[id]?.parentId === frame.id).join();
  const restacked = !!was && was !== frame && stack(before, was.childIds) !== stack(after, frame.childIds);
  const touched = (el: El) => {
    const old = before.elements[el.id];
    return !old || !here(el) || old.start !== el.start || old.end !== el.end || old.track !== el.track;
  };
  const loose = new Set<El>();
  for (const el of things) {
    const old = before.elements[el.id];
    if (row(el) < 0 || (old && !here(el)) || (restacked && seen(el) && moved.includes(el.id) && old?.track === el.track)) loose.add(el);
  }
  const still = things.filter((el) => !loose.has(el) && !touched(el));
  for (const el of things) {
    if (loose.has(el) || !touched(el)) continue;
    if (still.some((o) => row(o) === row(el) && seen(o) === seen(el) && overlap(o, el, frame))) loose.add(el);
    else still.push(el);
  }

  // the rest go in the order of their tracks, around the ones that have to find one
  const stackNow = things.filter(seen);
  const rest = byTrack(stackNow.filter((el) => !loose.has(el)), row);
  let n = 0;
  const order = stackNow.map((el) => (loose.has(el) ? el : rest[n++]));

  const placed = things.filter((el) => !loose.has(el));
  for (const el of things) {
    if (!loose.has(el)) continue;
    // below what is in front of it and above what is behind it: on the same track only when the two never show together
    const own = row(el);
    const near = placed.filter((o) => seen(el) && seen(o)).map((o) => ({ row: row(o), apart: overlap(el, o, frame) ? 1 : 0, front: order.indexOf(o) > order.indexOf(el) }));
    const under = (list: typeof near) => Math.max(0, ...list.filter((o) => o.front).map((o) => o.row + o.apart));
    const over = (list: typeof near) => Math.min(tracks.length - 1, ...list.filter((o) => !o.front).map((o) => o.row - o.apart));
    let lo = under(near);
    let hi = over(near);
    // asked to go between two things that share a track: it goes past both, the way it was going, as neither of them moves
    const between = near.some((o) => o.front && near.some((b) => !b.front && b.row === o.row && b.apart + o.apart > 0));
    if (between && lo > hi) {
      if (own >= 0 && own <= hi) hi = over(near.filter((o) => o.row >= lo));
      else lo = under(near.filter((o) => o.row <= hi));
    }
    const free = (r: number) => !placed.some((o) => row(o) === r && (r !== own || seen(o) === seen(el)) && overlap(o, el, frame));
    const fits = tracks.map((_, r) => r).filter((r) => r >= lo && r <= hi && free(r));
    // the nearest to where it was; something new goes as high as it can
    if (own >= 0) fits.sort((a, b) => Math.abs(a - own) - Math.abs(b - own) || a - b);
    if (fits.length) trackIds.set(el, tracks[fits[0]].id);
    else {
      const made: Track = { id: newTrackId(), name: freshName(tracks), auto: true };
      const at = lo > hi ? hi + 1 : lo;
      tracks = [...tracks.slice(0, at), made, ...tracks.slice(at)];
      rows = new Map(tracks.map((t, i) => [t.id, i]));
      trackIds.set(el, made.id);
    }
    placed.push(el);
  }

  // a track Duet made by itself goes when what was on it has left the scene, so none is left behind empty
  const left = new Set((was?.childIds ?? []).filter((id) => !frame.childIds.includes(id)).map((id) => before.elements[id]?.track));
  if (tracks.some((t) => t.auto && left.has(t.id) && !things.some((el) => trackIds.get(el) === t.id))) {
    tracks = tracks.filter((t) => !(t.auto && left.has(t.id) && !things.some((el) => trackIds.get(el) === t.id)));
    rows = new Map(tracks.map((t, i) => [t.id, i]));
  }

  const childIds = reordered(after, frame, byTrack(order, row));
  const changed = things.filter((el) => trackIds.get(el) !== el.track);
  if (!changed.length && tracks === frame.tracks && childIds.join() === frame.childIds.join()) return after;
  const elements = { ...after.elements, [frame.id]: { ...frame, tracks, childIds } };
  for (const el of changed) elements[el.id] = { ...el, track: trackIds.get(el) };
  return { ...after, elements };
}
