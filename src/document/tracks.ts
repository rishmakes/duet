import { isDerived } from "./components";
import { CAPTIONS_TRACK } from "./captions";
import { clipBefore } from "./moves";
import { fall, listFollows, pastNext, together, tracksFollow, type Lane, type Layer, type Stack } from "./oneList";
import { nestedScene, spanOf } from "./time";
import { isSound, playsFile, type Doc, type El, type Track } from "./types";

/** Whether a thing may be on a track: a sound on a sound track, anything seen on one of the others. */
export const goesOn = (el: Pick<El, "type" | "onlyHeard">, track: Track | undefined) => !!track && !!track.sound === isSound(el);

/** The saved track a thing sits on, if its frame has one for it. */
export function trackOf(doc: Doc, el: El): Track | null {
  if (!el.track || !el.parentId) return null;
  return doc.elements[el.parentId]?.tracks?.find((t) => t.id === el.track) ?? null;
}

/** Whether a thing is hidden, by itself or by its track. */
export const hiddenHere = (doc: Doc, el: El) => !!el.hidden || !!trackOf(doc, el)?.hidden;

/** Whether a clip's own sound is turned off. Files from before 2 Jan 2027 say it with a volume of 0 and no points. */
export const soundOff = (el: El) => !!el.muted || (el.volume <= 0 && !el.keys.volume?.length);

/** Whether a thing has sound to turn off, make louder or fade: a clip, a sound, or a nested scene with any of them inside (#52). */
export function hasSound(doc: Doc, el: El): boolean {
  const inside = (e: El): boolean => e.childIds.some((id) => !!doc.elements[id] && (playsFile(doc.elements[id]) || inside(doc.elements[id])));
  // a nested scene taken off its original is a plain scene in a scene, and keeps its sound as it was
  const nest = nestedScene(doc, el) ?? (el.type === "frame" && el.parentId && el.duration > 0);
  return playsFile(el) || (!!nest && inside(el));
}

/** Whether its sound can be taken off onto its own piece: a clip or a nested scene that is seen, with sound that is on (#430). */
export const canExtract = (doc: Doc, el: El) => !isSound(el) && (el.type === "video" ? !!el.src : !!nestedScene(doc, el) && hasSound(doc, el)) && !soundOff(el);

/** A clip or sound and all it sits in, up to the scene that plays: groups and nested scenes. What the volume, fades and switch of each do adds up: a half inside a half is a quarter. */
export function pathOf(doc: Doc, el: El): El[] {
  const out = [el];
  for (let p = doc.elements[el.parentId ?? ""]; p?.parentId; p = doc.elements[p.parentId]) out.push(p);
  return out;
}

/** How loud the tracks make it: its own, and that of everything around it. Nothing when one of them is off. */
export const trackLoudness = (doc: Doc, el: El) => pathOf(doc, el).reduce((v, p) => v * (trackOf(doc, p)?.silent ? 0 : (trackOf(doc, p)?.volume ?? 1)), 1);

/** Whether a clip or sound can be heard: nothing on the way out is off, not its own sound or track, nor those of a nested scene around it. Playing, export and everything that listens go by this. */
export const canHear = (doc: Doc, el: El) => pathOf(doc, el).every((p) => !soundOff(p) && !trackOf(doc, p)?.silent);

/** How loud a clip or sound is at rest, or at its loudest point, from 0 to 1, with its tracks and the nested scenes around it: nothing when it cannot be heard. Over time, see gainAt. */
export const loudness = (doc: Doc, el: El) =>
  canHear(doc, el) ? pathOf(doc, el).reduce((v, p) => v * (p.keys.volume?.length ? Math.max(...p.keys.volume.map((k) => k.v)) : p.volume), trackLoudness(doc, el)) : 0;

/** One row on a frame's timeline in Edit. A row with no track is one Duet made by itself and has not saved. */
export interface TrackRow {
  /** Its place among the rows, top first. */
  index: number;
  name: string;
  track: Track | null;
  items: El[];
}

/** What a track is called: the name typed for it, or Video or Audio and its place from the top of its part, counted each time so it is always right. */
export const trackName = (tracks: Track[], index: number) => {
  const { name, sound } = tracks[index];
  return name ?? `${sound ? "Audio" : "Video"} ${tracks.slice(0, index + 1).filter((t) => !!t.sound === !!sound).length}`;
};

/** Give a track the name the designer typed. "Video 3", or "Audio 3" for a sound track, is no name of its own: it goes back to being counted. */
export function nameTrack(track: Track, typed: string) {
  delete track.name;
  delete track.typed;
  if (!(track.sound ? /^audio \d+$/i : /^video \d+$/i).test(typed)) Object.assign(track, { name: typed, typed: true });
}

/** A track as a file has it, without a name Duet gave it: its place now, or in older files what it first held. */
export function openedTrack({ name, ...track }: Track): Track {
  return !name || (!track.typed && /^(Video|Audio|Track|Titles|Clips|Sound) \d+$/.test(name)) ? track : { ...track, name };
}

/** A new track id. */
let made = 0;
export const newTrackId = () => `track-${Date.now().toString(36)}${(made++).toString(36)}`;

/** A thing as the one list sees it: when it plays, and its track. */
export const layerOf = (el: El, frame: El): Layer => ({ id: el.id, ...spanOf(el, frame), track: el.track ?? null });

/** What a track does to all that is on it, as one word: two tracks with the same word treat a thing the same. */
const switchesOf = (t: Track) => [t.hidden && "hidden", t.silent && "silent", t.volume !== undefined && `volume ${t.volume}`].filter(Boolean).join(" ");

/**
 * A scene as the one list, in its two parts: what is seen, then what is only heard. Each has its things, front first, and its
 * tracks, top first. The two never meet, so each is put right by itself.
 */
export function partsOf(doc: Doc, frame: El): [Stack, Stack] {
  const things = frame.childIds.map((id) => doc.elements[id]).filter((el) => !!el);
  // clips joined by a transition, one after another, are one bond
  const joined = new Map<string, string>();
  for (const b of things.filter((el) => el.cutIn).sort((x, y) => spanOf(x, frame).start - spanOf(y, frame).start)) {
    const a = clipBefore(doc, b, frame);
    if (!a) continue;
    if (!joined.has(a.id)) joined.set(a.id, a.id);
    joined.set(b.id, joined.get(a.id)!);
  }
  const part = (sound: boolean): Stack => {
    const tracks = (frame.tracks ?? []).filter((t) => !!t.sound === sound);
    const lanes = tracks.map((t): Lane => ({ id: t.id, ...(switchesOf(t) ? { switches: switchesOf(t) } : {}), ...(t.name === CAPTIONS_TRACK ? { closed: true } : {}), ...(t.auto ? { auto: true } : {}) }));
    const closed = new Map(lanes.map((l) => [l.id, !!l.closed]));
    const list = things.filter((el) => isSound(el) === sound).reverse().map((el): Layer => {
      const layer = layerOf(el, frame);
      if (!closed.has(layer.track ?? "")) return { ...layer, track: null };
      const bond = closed.get(layer.track!) ? "captions" : joined.get(el.id);
      return bond ? { ...layer, bond } : layer;
    });
    return { list, lanes };
  };
  return [part(false), part(true)];
}

/** Whether everything in a scene is on a track of its kind. */
const allOnTracks = (doc: Doc, frame: El) => frame.childIds.every((id) => !doc.elements[id] || goesOn(doc.elements[id], frame.tracks?.find((t) => t.id === doc.elements[id].track)));

/** The rows on a frame's timeline in Edit, top first: each thing on its track, the sound tracks under the others. */
export function trackRows(doc: Doc, frame: El): TrackRow[] {
  if (!allOnTracks(doc, frame)) {
    const settled = settleTracks(doc, doc, []);
    return trackRows(settled, settled.elements[frame.id]);
  }
  const items = frame.childIds.map((id) => doc.elements[id]).filter((el): el is El => !!el).reverse();
  const tracks = frame.tracks ?? [];
  return tracks.map((track, index) => ({ index, name: trackName(tracks, index), track, items: items.filter((el) => el.track === track.id) }));
}

/** The scene's tracks, with every thing on one. Works on a copy of the document that is being changed. */
export function keepTracks(doc: Doc, frameId: string): Track[] {
  const frame = doc.elements[frameId];
  if (!allOnTracks(doc, frame)) takeTracks(doc, frameId, settleTracks(doc, doc, []));
  return (frame.tracks ??= []);
}

/** Give a scene the tracks and the order it has in a settled copy. Changes the document it is given. */
export function takeTracks(doc: Doc, frameId: string, { elements }: Doc) {
  const frame = doc.elements[frameId];
  for (const id of frame.childIds) if (doc.elements[id]) doc.elements[id].track = elements[id].track;
  Object.assign(frame, { tracks: elements[frameId].tracks, childIds: [...elements[frameId].childIds] });
  if (elements[frameId].builtInMotion) frame.builtInMotion = true;
}

/** The same, for a change made in Edit: from now on the tracks are the designer's, and Duet no longer works them out (see `fall`). */
export function ownTracks(doc: Doc, frameId: string): Track[] {
  const tracks = keepTracks(doc, frameId);
  delete doc.elements[frameId].builtInMotion;
  return tracks;
}

/** Whether nothing is on a track from one second to another. `but` is left out of it. */
const freeOn = (doc: Doc, frame: El, track: string, when: { start: number; end: number }, but?: string) =>
  !frame.childIds.some((id) => id !== but && doc.elements[id]?.track === track && together(spanOf(doc.elements[id], frame), when));

/** Whether a thing's own track is one of the frame's, with nothing else on it at that time. */
export const hasRoom = (doc: Doc, frame: El, el: El) => !!frame.tracks?.some((t) => t.id === el.track && goesOn(el, t)) && freeOn(doc, frame, el.track!, spanOf(el, frame), el.id);

/** The track a sound goes on by itself: the lowest sound track with nothing on it then. None when they are all taken. */
export const freeSoundTrack = (doc: Doc, frame: El, start: number, end: number) => [...(frame.tracks ?? [])].reverse().find((t) => t.sound && freeOn(doc, frame, t.id, { start, end }));

/** A frame's things, back to front, with some brought one step forward or sent one step back: past the next that plays at the same time, and in a scene with the designer's tracks past what shares its track. */
export const stepped = (doc: Doc, frame: El, ids: string[], way: "front" | "back") => partsOf(doc, frame).flatMap(({ list }) => pastNext(list, ids, way, !frame.builtInMotion)).map((l) => l.id).reverse();

/**
 * The one place that decides where things are, after every change (#399). A scene is one list (oneList.ts): Motion shows it as
 * layers, Edit as tracks. What the change touched is put right, and nothing else moves:
 * - put on a track, or moved in time while the scene is worked on in Edit: the track is as asked, and the list follows;
 * - moved among the layers, new without a track, or moved in time in Motion: the list is as asked, and the track follows.
 * A scene built in Motion has no tracks of the designer's yet, so all of them are worked out from the list, until the first change in Edit.
 * Sound is always under what is seen, in the list and on the tracks, whatever the change asked: the two parts are settled apart.
 * `moved` names what the change was asked to move.
 */
export function settleTracks(before: Doc, after: Doc, moved: string[]): Doc {
  let out = after;
  for (const frame of Object.values(after.elements)) if (frame.type === "frame" && frame.duration > 0 && !isDerived(frame.id)) out = settleScene(before, out, frame, moved);
  return out;
}

function settleScene(before: Doc, after: Doc, frame: El, moved: string[]): Doc {
  const was = before.elements[frame.id];
  const edit = !!frame.followsFootage;
  const here = (id: string) => (before.elements[id]?.parentId === frame.id ? before.elements[id] : null);
  // what was there before and still is, in order, front first
  const order = (doc: Doc, f: El) => [...f.childIds].reverse().filter((id) => doc.elements[id] && here(id) && after.elements[id]?.parentId === frame.id);
  const [all, allNow] = [was ? order(before, was) : [], order(after, frame)];

  const parts = partsOf(after, frame).map((stack) => {
    const mine = new Set(stack.list.map((l) => l.id));
    // what the change moved among the layers: only that, not what came or went around it
    const [old, now] = [all, allNow].map((ids) => ids.filter((id) => mine.has(id)));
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
    const first = restacked[0];
    return { stack, onTrack, inList, way: first && now.indexOf(first) > old.indexOf(first) ? ("back" as const) : ("front" as const) };
  });

  const touched = parts.some((p) => p.onTrack.length + p.inList.length > 0);
  const fresh = parts.some((p) => p.stack.list.length > 0) && !frame.tracks?.length && !edit;
  const falls = fresh || (!!frame.builtInMotion && !(edit && touched));
  const settled = parts.map(({ stack, onTrack, inList, way }, i) => {
    let out = stack;
    if (onTrack.length) {
      // the ones that follow the list wait beside what they were in front of, until the tracks are right
      const waiting = new Set(inList);
      const put = listFollows(was ? partsOf(before, was)[i] : { list: [], lanes: [] }, { ...stack, list: stack.list.filter((l) => !waiting.has(l.id)) }, onTrack);
      const list = [...put.list];
      [...stack.list].reverse().forEach((l, at, back) => {
        if (waiting.has(l.id)) list.splice(at ? list.findIndex((o) => o.id === back[at - 1].id) : list.length, 0, l);
      });
      out = { ...put, list };
    }
    if (inList.length) out = tracksFollow(out, inList, way);
    // a track Duet made goes when its things have left
    const used = new Set(out.list.map((l) => l.track));
    out = { ...out, lanes: out.lanes.filter((l) => !l.auto || used.has(l.id)) };
    return falls && (touched || all.length !== was?.childIds.length) ? fall(out) : out;
  });
  return withParts(after, frame, settled, falls);
}

/** The document with the list and tracks of a scene's two parts as given, or the same one when nothing changed. */
export function withParts(doc: Doc, frame: El, parts: Stack[], falls: boolean): Doc {
  const list = parts.flatMap((p) => p.list);
  const had = new Map((frame.tracks ?? []).map((t) => [t.id, t]));
  const ids = new Map<string, string>();
  const tracks: Track[] = [];
  for (const [i, lane] of parts.flatMap((p, i) => p.lanes.map((lane) => [i, lane] as const))) {
    let track = had.get(lane.id);
    if (!track) {
      const { hidden, silent, volume } = had.get(lane.like ?? "") ?? ({} as Track);
      track = { id: newTrackId(), auto: true, ...(i === 1 ? { sound: true } : {}), ...(hidden ? { hidden } : {}), ...(silent ? { silent } : {}), ...(volume !== undefined ? { volume } : {}) };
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
