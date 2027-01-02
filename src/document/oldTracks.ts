import { CAPTIONS_TRACK } from "./captions";
import { agrees, listFollows, together } from "./oneList";
import { isSound } from "./types";
import { layerOf, newTrackId, partsOf, takeTracks, withParts, type TrackRow } from "./tracks";
import type { Doc, El, Track } from "./types";

/**
 * Files from before the one list (31 Dec 2026), and from before sound had its own place (1 Jan 2027), made ready once, when they are
 * opened. The picture stays as it was and nothing sounds different; from then on settleTracks decides, and nothing else in Duet
 * knows how it used to be.
 */

const overlap = (a: El, b: El, frame: El) => together(layerOf(a, frame), layerOf(b, frame));

/** Whether a thing is seen. A sound is only heard, so in an old file it says nothing about what is in front. */
const seen = (el: El) => !isSound(el);

/** What a thing was on the timeline then: a video clip, a sound, or a title (text and shapes). */
type TrackKind = "clips" | "sound" | "titles";
const trackKind = (el: El): TrackKind => (el.type === "video" ? "clips" : isSound(el) ? "sound" : "titles");

/** A track as files from before 31 Oct 2026 saved it: each held one kind of thing. */
type KindTrack = Track & { kind?: TrackKind };

type Row = Pick<TrackRow, "track" | "items">;

/** Whether a scene's things have tracks that say where they are, not saved when each track held one kind of thing. */
const hasTracks = (frame: El) => !!frame.tracks?.length && !(frame.tracks as KindTrack[]).some((t) => t.kind);

/**
 * What a saved track can show, from its things front first: the ones that do not play at the same time as
 * one behind them that is seen too. The rest go on another row, so a clip is never drawn over and hidden.
 */
function keepApart(list: El[], frame: El): El[] {
  const kept: El[] = [];
  for (const el of [...list].reverse()) if (!kept.some((other) => seen(other) === seen(el) && overlap(el, other, frame))) kept.push(el);
  return kept.reverse();
}

/**
 * The rows as Duet showed them when each track held one kind of thing: titles on top, then clips, then sound.
 * A thing with no track yet goes on the first row of its kind it fits on, or a new one under them. Used for a
 * scene with no saved tracks, and once, to open a file saved that way.
 */
function rowsByKind(doc: Doc, frame: El): Row[] {
  const out: Row[] = [];
  for (const kind of ["titles", "clips", "sound"] as const) {
    // front first, the way the timeline lists things
    const items = frame.childIds.map((id) => doc.elements[id]).filter((el): el is El => !!el && trackKind(el) === kind).reverse();
    const saved = ((frame.tracks ?? []) as KindTrack[]).filter((t) => (t.kind ?? "clips") === kind);
    const rows: Row[] = saved.map((track) => ({ track, items: keepApart(items.filter((el) => el.track === track.id), frame) }));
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
    for (const list of extra) rows.push({ track: null, items: list });
    out.push(...rows);
  }
  return out;
}

/**
 * Rows made from what the picture shows, for a scene whose tracks do not say it all: one that has none yet, or a file
 * from before 31 Dec 2026, when a saved track could disagree with what was in front. Every thing seen in front
 * of another is put on a row above it. It is used once, to make the tracks.
 */
function rowsAsDrawn(doc: Doc, frame: El): Row[] {
  // front first, the way the timeline lists things
  const items = frame.childIds.map((id) => doc.elements[id]).filter((el): el is El => !!el).reverse();
  const rows: Row[] = hasTracks(frame)
    ? frame.tracks!.map((track) => ({ track, items: keepApart(items.filter((el) => el.track === track.id), frame) }))
    : rowsByKind(doc, frame);
  const rowOf = new Map<El, Row>();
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
    const fits = (r: Row) => !r.items.some((other) => overlap(el, other, frame));
    const row = rows.slice(lo, hi).find(fits);
    if (row) {
      row.items.push(el);
      rowOf.set(el, row);
    } else {
      const made: Row = { track: null, items: [el] };
      rows.splice(lo, 0, made);
      rowOf.set(el, made);
    }
  }
  // two ways to put right what still disagrees with the picture; the one with fewer rows wins
  const [up, down] = [asPictured(rows, items, frame, true), asPictured(rows, items, frame, false)];
  return down.length <= up.length ? down : up;
}

/**
 * Rows that agree with the picture in every case: what is under something it is drawn over goes up, one after another
 * from the back, or what is above something drawn over it goes down, from the front. A row left empty by it goes.
 */
function asPictured(from: Row[], items: El[], frame: El, up: boolean): Row[] {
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
      to = { track: null, items: [] };
      rows.splice(up ? wall : wall + 1, 0, to);
    }
    to.items.push(el);
    rowOf.set(el, to);
  }
  return rows.filter((r) => r.items.length || empty.has(r));
}

/**
 * Sound in its own place, under all that is seen (#399). A track that held both becomes two, one for each, with the same switches, so
 * nothing is heard or hidden that was not. An empty track goes with the one above it. Changes the document it is given.
 */
function soundApart(doc: Doc, frame: El) {
  const things = frame.childIds.map((id) => doc.elements[id]).filter((el) => !!el);
  const parts: [Track[], Track[]] = [[], []];
  let last = false;
  for (const { sound, ...track } of frame.tracks ?? []) {
    const heard = things.filter((el) => el.track === track.id && isSound(el));
    const both = heard.length > 0 && things.some((el) => el.track === track.id && seen(el));
    if (both) {
      parts[0].push(track);
      const { name, typed, ...switches } = track;
      const own: Track = { ...switches, ...(name && name !== CAPTIONS_TRACK ? { name, ...(typed ? { typed } : {}) } : {}), id: newTrackId(), sound: true };
      parts[1].push(own);
      for (const el of heard) el.track = own.id;
      last = false;
      continue;
    }
    last = heard.length > 0 || (!things.some((el) => el.track === track.id) && (!!sound || last));
    parts[last ? 1 : 0].push(last ? { ...track, sound: true } : track);
  }
  frame.tracks = parts.flat();
  frame.childIds = [...things.filter(isSound), ...things.filter(seen)].map((el) => el.id);
}

/**
 * A scene from a file, made ready: every thing has its track, and the list and the tracks say the same. A file where the picture and
 * the tracks disagree gets its tracks from the picture. A sound that Motion listed away from its track goes beside it.
 * Changes the document it is given.
 */
export function openTracks(doc: Doc, frameId: string) {
  const frame = doc.elements[frameId];
  const things = frame.childIds.map((id) => doc.elements[id]).filter((el) => !!el);
  if (!things.length) return;
  // as the file has them: which tracks are for sound is looked at after
  const plain = { ...frame, tracks: frame.tracks?.map(({ sound: _, ...t }) => t) };
  const placed = hasTracks(frame) && things.every((el) => frame.tracks!.some((t) => t.id === el.track));
  if (!placed || !agrees(partsOf(doc, plain)[0])) {
    const tracks: Track[] = [];
    for (const row of rowsAsDrawn(doc, frame)) {
      const { kind: _, ...track }: KindTrack = row.track ?? { id: newTrackId() };
      tracks.push(track);
      for (const el of row.items) doc.elements[el.id].track = track.id;
    }
    frame.tracks = tracks;
  }
  soundApart(doc, frame);
  const [picture, sound] = partsOf(doc, frame);
  if (agrees(sound)) return;
  takeTracks(doc, frameId, withParts(doc, frame, [picture, listFollows({ ...sound, list: [] }, sound, sound.list.map((l) => l.id))], !!frame.builtInMotion));
}
