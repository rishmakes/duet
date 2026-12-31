import { isDerived } from "./components";
import { CAPTIONS_TRACK } from "./captions";
import { clipBefore } from "./moves";
import { fall, listFollows, pastNext, together, tracksFollow, type Lane, type Layer, type Stack } from "./oneList";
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

/**
 * Where things dragged together land, by row number (top is 0): all move by as many rows as the one held
 * moved, only as far as the topmost and bottommost have room, so each stays apart on its own row (#444).
 * With the pointer over no row, they stay where they are.
 */
export function shiftedRows(own: number[], held: number, over: number | null, count: number): number[] {
  const by = over === null ? 0 : Math.max(-Math.min(...own), Math.min(count - 1 - Math.max(...own), over - held));
  return own.map((row) => row + by);
}

/** One row on a frame's timeline in Edit. A row with no track is one Duet made by itself and has not saved. */
export interface TrackRow {
  /** Its place among the rows, top first. */
  index: number;
  name: string;
  track: Track | null;
  items: El[];
}

/** What a row mostly holds, for how tall it starts: a row with a video clip is a clip row, one with only sound a sound row. An empty row is a clip row. */
export function rowLook(items: El[]): TrackKind {
  if (!items.length || items.some((el) => el.type === "video")) return "clips";
  return items.some((el) => el.type === "sound") ? "sound" : "titles";
}

/** What a track is called: the name typed for it, or Track and its place from the top, counted each time so it is always right. */
export const trackName = (tracks: Track[], index: number) => tracks[index].name ?? `Track ${index + 1}`;

/** Give a track the name the designer typed. "Track 3" is no name of its own: it goes back to being counted. */
export function nameTrack(track: Track, typed: string) {
  delete track.name;
  delete track.typed;
  if (!/^track \d+$/i.test(typed)) Object.assign(track, { name: typed, typed: true });
}

/** A track as a file has it, without a name Duet gave it: its place now, or in older files what it first held. */
export function openedTrack({ name, ...track }: Track): Track {
  return !name || (!track.typed && /^(Track|Titles|Clips|Sound) \d+$/.test(name)) ? track : { ...track, name };
}

/** A new track id. */
let made = 0;
export const newTrackId = () => `track-${Date.now().toString(36)}${(made++).toString(36)}`;

/** A thing as the one list sees it: when it plays, and its track. */
export const layerOf = (el: El, frame: El): Layer => ({ id: el.id, ...spanOf(el, frame), track: el.track ?? null, ...(el.type === "sound" ? { sound: true } : {}) });

/** What a track does to all that is on it, as one word: two tracks with the same word treat a thing the same. */
const switchesOf = (t: Track) => [t.hidden && "hidden", t.silent && "silent", t.volume !== undefined && `volume ${t.volume}`].filter(Boolean).join(" ");

/** A scene as the one list: its things, front first, and its tracks, top first. */
export function stackOf(doc: Doc, frame: El): Stack {
  const lanes = (frame.tracks ?? []).map((t): Lane => ({ id: t.id, ...(switchesOf(t) ? { switches: switchesOf(t) } : {}), ...(t.name === CAPTIONS_TRACK ? { closed: true } : {}), ...(t.auto ? { auto: true } : {}) }));
  const on = new Set(lanes.map((l) => l.id));
  const things = frame.childIds.map((id) => doc.elements[id]).filter((el) => !!el);
  const captions = new Set(lanes.filter((l) => l.closed).map((l) => l.id));
  // clips joined by a transition, one after another, are one bond
  const joined = new Map<string, string>();
  for (const b of things.filter((el) => el.cutIn).sort((x, y) => spanOf(x, frame).start - spanOf(y, frame).start)) {
    const a = clipBefore(doc, b, frame);
    if (!a) continue;
    if (!joined.has(a.id)) joined.set(a.id, a.id);
    joined.set(b.id, joined.get(a.id)!);
  }
  const list = things.reverse().map((el): Layer => {
    const layer = layerOf(el, frame);
    if (!on.has(layer.track ?? "")) return { ...layer, track: null };
    const bond = captions.has(layer.track!) ? "captions" : joined.get(el.id);
    return bond ? { ...layer, bond } : layer;
  });
  return { list, lanes };
}

/** The rows on a frame's timeline in Edit, top first: each thing on its track. Any track holds clips, sounds, text and shapes alike. */
export function trackRows(doc: Doc, frame: El): TrackRow[] {
  const items = frame.childIds.map((id) => doc.elements[id]).filter((el): el is El => !!el).reverse();
  const tracks = frame.tracks ?? [];
  if (items.some((el) => !tracks.some((t) => t.id === el.track))) {
    const settled = settleTracks(doc, doc, []);
    return trackRows(settled, settled.elements[frame.id]);
  }
  return tracks.map((track, index) => ({ index, name: trackName(tracks, index), track, items: items.filter((el) => el.track === track.id) }));
}

/** The scene's tracks, with every thing on one. Works on a copy of the document that is being changed. */
export function keepTracks(doc: Doc, frameId: string): Track[] {
  const frame = doc.elements[frameId];
  if (frame.childIds.some((id) => doc.elements[id] && !frame.tracks?.some((t) => t.id === doc.elements[id].track))) {
    const settled = settleTracks(doc, doc, []).elements;
    for (const id of frame.childIds) if (doc.elements[id]) doc.elements[id].track = settled[id].track;
    Object.assign(frame, { tracks: settled[frameId].tracks, childIds: [...settled[frameId].childIds] });
    if (settled[frameId].builtInMotion) frame.builtInMotion = true;
  }
  return (frame.tracks ??= []);
}

/** The same, for a change made in Edit: from now on the tracks are the designer's, and Duet no longer works them out (see `fall`). */
export function ownTracks(doc: Doc, frameId: string): Track[] {
  const tracks = keepTracks(doc, frameId);
  delete doc.elements[frameId].builtInMotion;
  return tracks;
}

/** Whether a thing's own track is one of the frame's, with nothing else on it at that time. */
export function hasRoom(doc: Doc, frame: El, el: El): boolean {
  const me = layerOf(el, frame);
  return !!frame.tracks?.some((t) => t.id === el.track) && !frame.childIds.some((id) => id !== el.id && doc.elements[id]?.track === el.track && together(layerOf(doc.elements[id], frame), me));
}

/** A frame's things, back to front, with some brought one step forward or sent one step back: past the next that plays at the same time, and in a scene with the designer's tracks past what shares its track. */
export const stepped = (doc: Doc, frame: El, ids: string[], way: "front" | "back") => pastNext(stackOf(doc, frame).list, ids, way, !frame.builtInMotion).map((l) => l.id).reverse();

/**
 * The one place that decides where things are, after every change (#399). A scene is one list (oneList.ts): Motion shows it as
 * layers, Edit as tracks. What the change touched is put right, and nothing else moves:
 * - put on a track, or moved in time while the scene is worked on in Edit: the track is as asked, and the list follows;
 * - moved among the layers, new without a track, or moved in time in Motion: the list is as asked, and the track follows.
 * A scene built in Motion has no tracks of the designer's yet, so all of them are worked out from the list, until the first change in Edit.
 * `moved` names what the change was asked to move.
 */
export function settleTracks(before: Doc, after: Doc, moved: string[]): Doc {
  let out = after;
  for (const frame of Object.values(after.elements)) if (frame.type === "frame" && frame.duration > 0 && !isDerived(frame.id)) out = settleScene(before, out, frame, moved);
  return out;
}

function settleScene(before: Doc, after: Doc, frame: El, moved: string[]): Doc {
  const stack = stackOf(after, frame);
  const was = before.elements[frame.id];
  const edit = !!frame.followsFootage;
  const here = (id: string) => (before.elements[id]?.parentId === frame.id ? before.elements[id] : null);

  // what the change moved among the layers: only that, not what came or went around it
  const order = (doc: Doc, f: El) => [...f.childIds].reverse().filter((id) => doc.elements[id] && here(id) && after.elements[id]?.parentId === frame.id);
  const [old, now] = [was ? order(before, was) : [], order(after, frame)];
  const restacked = old.join() === now.join() ? [] : moved.filter((id) => now.includes(id));

  const onTrack: string[] = [];
  const inList: string[] = [];
  for (const l of stack.list) {
    const o = here(l.id);
    const from = o && was ? spanOf(o, was) : null;
    if (!l.track) inList.push(l.id);
    else if (!o || !from || o.track !== l.track) onTrack.push(l.id);
    else if (restacked.includes(l.id)) inList.push(l.id);
    else if (from.start !== l.start || from.end !== l.end) (edit ? onTrack : inList).push(l.id);
  }

  const touched = onTrack.length + inList.length > 0;
  const fresh = stack.list.length > 0 && !stack.lanes.length && !edit;
  const falls = fresh || (!!frame.builtInMotion && !(edit && touched));
  let out = stack;
  if (onTrack.length) {
    // the ones that follow the list wait beside what they were in front of, until the tracks are right
    const waiting = new Set(inList);
    const put = listFollows(was ? stackOf(before, was) : { list: [], lanes: [] }, { ...stack, list: stack.list.filter((l) => !waiting.has(l.id)) }, onTrack);
    const list = [...put.list];
    [...stack.list].reverse().forEach((l, i, back) => {
      if (waiting.has(l.id)) list.splice(i ? list.findIndex((o) => o.id === back[i - 1].id) : list.length, 0, l);
    });
    out = { ...put, list };
  }
  if (inList.length) {
    const first = restacked[0];
    out = tracksFollow(out, inList, first && now.indexOf(first) > old.indexOf(first) ? "back" : "front");
  }
  // a track Duet made goes when its things have left
  const used = new Set(out.list.map((l) => l.track));
  out = { ...out, lanes: out.lanes.filter((l) => !l.auto || used.has(l.id)) };
  if (falls && (touched || old.length !== was?.childIds.length)) out = fall(out);
  return write(after, frame, out, falls);
}

/** The document with a scene's list and tracks as given, or the same one when nothing changed. */
function write(doc: Doc, frame: El, { list, lanes }: Stack, falls: boolean): Doc {
  const had = new Map((frame.tracks ?? []).map((t) => [t.id, t]));
  const ids = new Map<string, string>();
  const tracks: Track[] = [];
  for (const lane of lanes) {
    let track = had.get(lane.id);
    if (!track) {
      const { hidden, silent, volume } = had.get(lane.like ?? "") ?? ({} as Track);
      track = { id: newTrackId(), auto: true, ...(hidden ? { hidden } : {}), ...(silent ? { silent } : {}), ...(volume !== undefined ? { volume } : {}) };
    }
    ids.set(lane.id, track.id);
    tracks.push(track);
  }
  const childIds = list.map((l) => l.id).reverse();
  const changed = list.filter((l) => doc.elements[l.id].track !== ids.get(l.track!));
  const sameTracks = tracks.length === (frame.tracks ?? []).length && tracks.every((t, i) => t === frame.tracks![i]);
  if (!changed.length && sameTracks && childIds.join() === frame.childIds.join() && !!frame.builtInMotion === falls) return doc;
  const { builtInMotion: _, ...rest } = frame;
  const elements = { ...doc.elements, [frame.id]: { ...rest, tracks, childIds, ...(falls ? { builtInMotion: true as const } : {}) } };
  for (const l of changed) elements[l.id] = { ...doc.elements[l.id], track: ids.get(l.track!)! };
  return { ...doc, elements };
}
