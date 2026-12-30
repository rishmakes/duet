import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { shownSpanOf } from "../document/moves";
import { fileTimeAt, spanOf } from "../document/time";
import { playsFile } from "../document/types";
import type { Doc, El } from "../document/types";
import { logError } from "../errorLog";
import { hiddenHere } from "../document/tracks";
import { gainAt } from "../document/sound";
import { soundLoading, viaClock } from "./audioClock";
import { Frames } from "./frames";

/**
 * What the canvas shows of each video clip. Duet decodes the pictures itself (Frames) and shows the one that belongs to
 * the playhead, which follows the voice. So nothing here plays on its own, and nothing has to be brought back in step.
 *
 * The browser's own player is the backup, for a file Duet cannot decode, until its light copy is made, and for the sound
 * of a clip the voice's clock does not have yet. A light copy is smaller than the file, and quick to jump around in. A
 * video is made from the original files, so nothing is lost in the result.
 */

/** One player for each file, only for questions about the file itself, such as how long it is. */
const players = new Map<string, HTMLMediaElement>();
/** One player for each clip on the canvas. */
const clipPlayers = new Map<string, HTMLMediaElement>();
/** Which file each canvas player plays, so it can be moved over to the file's light copy. */
const fileOf = new Map<HTMLMediaElement, string>();
/** The light copy of each file, once Duet has made it. */
const copies = new Map<string, string>();
/** When each clip's player was last needed, so the ones long out of sight can be let go. */
const lastUsed = new Map<string, number>();
/** How many clip players are kept at most: the ones playing and the one coming next, as editors do. Each holds some of the computer's video decoding. */
const MAX_CLIP_PLAYERS = 3;
/** Players on the original files, used only while a video is being made. One for each clip, so two clips of one file can be at different moments. */
const fullPlayers = new Map<string, HTMLMediaElement>();
/** Files whose light copy has been asked for, so it is asked for once. */
const previewAsked = new Set<string>();
let changed: () => void = () => {};
/** While a video is being made, the players are moved frame by frame and the clock leaves them alone. */
let held = false;

/** Called when a player has a new picture to show, so the canvas can draw again. */
export const onClipPicture = (fn: () => void) => {
  changed = fn;
};

export const holdClips = (on: boolean) => {
  held = on;
  madePictures.clear();
  if (!on) letGoOfOriginals();
};

/** The players on original files can be large and hold the computer's video decoding: let them go when done. */
export function letGoOfOriginals() {
  for (const v of fullPlayers.values()) {
    v.removeAttribute("src");
    v.load();
  }
  fullPlayers.clear();
}

/** A sound file gets a sound player: the system will not play a file with nothing to see in a video player. */
const SOUND_FILE = /\.(mp3|wav|m4a|aac|aiff?|ogg|flac)$/i;

function makePlayer(src: string, into: Map<string, HTMLMediaElement>, key = src): HTMLMediaElement {
  const sound = SOUND_FILE.test(src);
  const v = document.createElement(sound ? "audio" : "video");
  v.crossOrigin = "anonymous";
  v.preload = "auto";
  if (v instanceof HTMLVideoElement) v.playsInline = true;
  v.src = convertFileSrc(src);
  for (const ev of ["loadeddata", "seeked"]) v.addEventListener(ev, () => changed());
  v.addEventListener("seeked", () => seekedNext(v));
  // the light copy may be what failed, so the address it was really playing is named
  v.addEventListener("error", () => logError("clip", new Error(`This clip could not be played (${v.error?.code ?? "?"} ${v.error?.message ?? ""}): ${v.currentSrc || src}`)));
  into.set(key, v);
  return v;
}

/** A player on the light copy of a file, once there is one. */
function lightPlayer(src: string, into: Map<string, HTMLMediaElement>, key: string): HTMLMediaElement {
  const known = into.get(key);
  if (known) return known;
  const v = makePlayer(src, into, key);
  fileOf.set(v, src);
  const copy = copies.get(src);
  if (copy) v.src = convertFileSrc(copy);
  else askPreview(src);
  // a light copy that got damaged is left alone, and the file itself plays
  v.addEventListener("error", () => {
    if (!copies.has(src) || v.src !== convertFileSrc(copies.get(src)!)) return;
    copies.delete(src);
    v.src = convertFileSrc(src);
  });
  return v;
}

const player = (src: string) => lightPlayer(src, players, src);

function clipPlayer(el: { id: string; src: string }): HTMLMediaElement {
  lastUsed.set(el.id, performance.now());
  return lightPlayer(el.src, clipPlayers, el.id);
}

/**
 * Let go of the clip players needed longest ago, keeping the ones in use now. While playing, a player is
 * let go only when far too many are open: taking one down mid-play can stall the picture for a moment.
 */
function letGoOfOldClips(keep: Set<string>, playing: boolean) {
  if (clipPlayers.size <= (playing ? MAX_CLIP_PLAYERS * 2 : MAX_CLIP_PLAYERS)) return;
  const old = [...clipPlayers.keys()].filter((id) => !keep.has(id)).sort((a, b) => (lastUsed.get(a) ?? 0) - (lastUsed.get(b) ?? 0));
  for (const id of old.slice(0, clipPlayers.size - MAX_CLIP_PLAYERS)) {
    const v = clipPlayers.get(id)!;
    v.removeAttribute("src");
    v.load();
    clipPlayers.delete(id);
    lastUsed.delete(id);
    fileOf.delete(v);
    wanted.delete(v);
    heading.delete(v);
    clearTimeout(settleTimers.get(v));
    settleTimers.delete(v);
  }
}

const fullPlayer = (id: string, src: string) => fullPlayers.get(id) ?? makePlayer(src, fullPlayers, id);

/** Point a paused player at the light copy of its file, and put it back where it was. */
function moveToCopy(v: HTMLMediaElement, copy: string) {
  const at = v.currentTime;
  v.addEventListener(
    "loadedmetadata",
    () => {
      v.currentTime = at;
    },
    { once: true },
  );
  v.src = convertFileSrc(copy);
}

/** Have Duet make the light copy in the background, then move every player of the file over to it where it was. */
function askPreview(src: string) {
  // a sound is already light, and has no picture to make smaller
  if (SOUND_FILE.test(src) || previewAsked.has(src) || !("__TAURI_INTERNALS__" in window)) return;
  previewAsked.add(src);
  invoke<string>("clip_preview", { path: src })
    .then((copy) => {
      copies.set(src, copy);
      for (const v of [...players.values(), ...clipPlayers.values()]) {
        if (fileOf.get(v) !== src) continue;
        // swapping a source under a player that is playing makes it start over and play some of the sound twice,
        // so a playing player moves to the light copy when it next pauses
        if (v.paused) moveToCopy(v, copy);
        else
          v.addEventListener(
            "pause",
            () => {
              if (fileOf.get(v) === src) moveToCopy(v, copy);
            },
            { once: true },
          );
      }
    })
    // without a copy the original keeps playing, as before
    .catch((e) => logError("clip preview", e));
}

/**
 * The address to play a file from in a page of its own, like Media's preview (#530): its light copy once Duet has
 * made one, the file itself until then. Asking also starts the light copy.
 */
export function playableUrl(src: string): string {
  const copy = copies.get(src);
  if (!copy) askPreview(src);
  return convertFileSrc(copy ?? src);
}

/** The picture of a clip's original file that seekClips moved to, or null while it is not ready. */
export function clipPicture(id: string): HTMLVideoElement | null {
  const v = fullPlayers.get(id);
  return v instanceof HTMLVideoElement && v.readyState >= 2 ? v : null;
}

// ---- the pictures Duet decodes itself ----

/** What a clip shows, and what takes over from it once the file's light copy is made and has the same picture. */
type Showing = { frames: Frames; coming: Frames | null; at: number; used: number };
const showing = new Map<string, Showing>();
/** The clips at the playhead and near it. Any other clip on the canvas only shows a still. */
let atPlayhead = new Set<string>();
/** How long a clip out of sight keeps its last picture, so scrubbing back to it is never black. */
const KEEP_MS = 10_000;

/** Light copies Duet could not decode, such as damaged ones: their clips are read from the file itself. */
const unusable = new Set<string>();

/** What is coming takes over once it has the picture of the moment, so nothing is seen of it. */
function takeOver(s: Showing) {
  if (!s.coming || !(s.coming.failed || s.coming.isReady(s.at))) return;
  if (s.coming.failed && !s.frames.failed) {
    unusable.add(s.coming.path);
    s.coming.close();
    s.coming = null;
    return;
  }
  s.frames.close();
  s.frames = s.coming;
  s.coming = null;
}

/** Put a clip on the picture of a moment of its file. Null when Duet cannot decode this file itself. */
function showPicture(el: El, at: number): Frames | null {
  const copy = copies.get(el.src);
  if (!copy) askPreview(el.src);
  let s = showing.get(el.id);
  if (copy && s?.frames.failed && s.frames.path === copy) unusable.add(copy);
  const path = copy && !unusable.has(copy) ? copy : el.src;
  if (!s) showing.set(el.id, (s = { frames: new Frames(path, () => changed()), coming: null, at, used: 0 }));
  s.used = performance.now();
  s.at = at;
  if (path !== (s.coming ?? s.frames).path) {
    s.coming?.close();
    const mine = s;
    s.coming = new Frames(path, () => {
      takeOver(mine);
      changed();
    });
  }
  s.coming?.show(at);
  takeOver(s);
  s.frames.show(at);
  return s.frames.failed ? null : s.frames;
}

/** Clips out of use let go of the computer's video decoding at once, and of their last picture after a while. */
function restPictures(inUse: Set<string>) {
  atPlayhead = inUse;
  const now = performance.now();
  for (const [id, s] of showing) {
    if (inUse.has(id)) continue;
    s.frames.rest();
    s.coming?.rest();
    if (now - s.used < KEEP_MS) continue;
    s.frames.close();
    s.coming?.close();
    showing.delete(id);
  }
}

// ---- the browser's own player, the backup ----

/**
 * The last picture each paused player showed, kept so that while scrubbing, when the next one is still
 * coming, the canvas keeps the last one instead of going black (#107). Some computers, like the Windows
 * test PC, have no picture to give at all while a jump is in flight.
 */
const lastShown = new WeakMap<HTMLVideoElement, { canvas: HTMLCanvasElement; at: number }>();
const KEEP_SIDE = 960;

function keepPicture(v: HTMLVideoElement) {
  const was = lastShown.get(v);
  if (was && Math.abs(was.at - v.currentTime) < 0.001) return;
  const k = Math.min(1, KEEP_SIDE / Math.max(v.videoWidth, v.videoHeight));
  const w = Math.max(1, Math.round(v.videoWidth * k));
  const h = Math.max(1, Math.round(v.videoHeight * k));
  const canvas = was?.canvas ?? document.createElement("canvas");
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  try {
    canvas.getContext("2d")?.drawImage(v, 0, 0, w, h);
    lastShown.set(v, { canvas, at: v.currentTime });
  } catch {
    /* a picture that cannot be copied is simply not kept */
  }
}

/** The picture a clip on the canvas shows right now: while the next one is coming the last one, and null only before the first. */
export function clipShownOf(el: El): HTMLVideoElement | HTMLCanvasElement | null {
  if (!el.src) return null;
  const s = showing.get(el.id);
  if (s) s.used = performance.now();
  // a clip in a frame that is not on the timeline shows where it begins
  const f = s ? (s.frames.failed ? null : s.frames) : showPicture(el, el.clipFrom);
  if (f && !atPlayhead.has(el.id)) f.rest();
  if (f) return f.at === null ? null : f.canvas;
  const v = clipPlayer(el);
  if (!(v instanceof HTMLVideoElement)) return null;
  if (v.readyState >= 2 && !v.seeking && v.videoWidth) {
    // copied only while paused: scrubbing and stills, never on every frame of playing
    if (v.paused) keepPicture(v);
    return v;
  }
  return lastShown.get(v)?.canvas ?? null;
}

/** Where in its file the picture on the canvas is, or null while there is none. */
export function clipMoment(id: string): number | null {
  const f = showing.get(id)?.frames;
  if (f && !f.failed) return f.at;
  const v = clipPlayers.get(id);
  return v && v.readyState >= 2 && !v.seeking ? v.currentTime : null;
}

// scrubbing a player: one jump at a time, and only to where the playhead is now

/** Where each player should be, and where its jump in flight is heading. */
const wanted = new Map<HTMLMediaElement, number>();
const heading = new Map<HTMLMediaElement, number>();
const settleTimers = new Map<HTMLMediaElement, ReturnType<typeof setTimeout>>();

/**
 * Every jump of a player on the canvas goes through here. Its picture is kept first, so that while the jump
 * is in flight the canvas shows the picture just seen, not an older one kept the last time it was paused (#462).
 */
function jump(v: HTMLMediaElement, at: number, quick: boolean) {
  if (v instanceof HTMLVideoElement && v.readyState >= 2 && !v.seeking && v.videoWidth) keepPicture(v);
  heading.set(v, at);
  // a quick jump lands on the nearest picture that is fast to show; the exact one follows when the hand stops
  // (a player still opening its file forgets a quick jump and stays at the file's beginning)
  if (quick && v.readyState >= 2 && typeof v.fastSeek === "function") v.fastSeek(at);
  else v.currentTime = at;
}

function seekedNext(v: HTMLMediaElement) {
  const want = wanted.get(v);
  if (want === undefined || want === heading.get(v)) return;
  jump(v, want, true);
}

/** Move a paused player to a moment. Called on every move of the playhead while scrubbing. */
function seekTo(v: HTMLMediaElement, at: number) {
  wanted.set(v, at);
  if (!v.seeking) jump(v, at, true);
  clearTimeout(settleTimers.get(v));
  settleTimers.set(
    v,
    setTimeout(() => {
      if (Math.abs(v.currentTime - at) <= 0.01 || wanted.get(v) !== at) return;
      if (v.seeking) v.addEventListener("seeked", () => wanted.get(v) === at && jump(v, at, false), { once: true });
      else jump(v, at, false);
    }, 150),
  );
}

/** How long a sound or video file is, in seconds. Waits until the file has said so. */
export function fileLength(src: string): Promise<number> {
  const v = player(src);
  if (v.duration > 0 && Number.isFinite(v.duration)) return Promise.resolve(v.duration);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => done(false), 8000);
    function done(ok: boolean) {
      clearTimeout(timer);
      v.removeEventListener("loadedmetadata", yes);
      v.removeEventListener("error", no);
      if (ok && v.duration > 0 && Number.isFinite(v.duration)) resolve(v.duration);
      else {
        players.delete(src);
        reject(new Error("That file could not be played."));
      }
    }
    const yes = () => done(true);
    const no = () => done(false);
    v.addEventListener("loadedmetadata", yes);
    v.addEventListener("error", no);
  });
}

/** What a clip is doing, in words. For checking Duet itself. */
export function clipState(id: string): string {
  const s = showing.get(id);
  const v = clipPlayers.get(id);
  const player = v ? `${v.error ? `player failed (${v.error.code})` : `player ${v.paused ? "paused" : "playing"}`} at ${v.currentTime.toFixed(2)} s, ready ${v.readyState}${v.seeking ? ", jumping" : ""}` : "no player";
  const copy = s?.coming ? `, light copy coming (${s.coming.state()})` : "";
  if (!s || s.frames.failed) return `${player}${s ? `, ${s.frames.state()}` : ""}${copy}`;
  return `${s.frames.state()}${copy}${v && !v.paused ? `, heard from its own ${player}` : ""}`;
}

/** How long a clip's file is, in seconds, or 0 while that is not known yet. */
export const clipLength = (src: string) => (src ? player(src).duration || 0 : 0);

export const clipsIn = (doc: Doc, sceneId: string) => {
  const out: string[] = [];
  const walk = (id: string) => {
    for (const c of doc.elements[id]?.childIds ?? []) {
      const el = doc.elements[c];
      if (!el || hiddenHere(doc, el)) continue;
      if (playsFile(el)) out.push(c);
      walk(c);
    }
  };
  walk(sceneId);
  return out;
};

/** Clips this near the playhead, in seconds, are put on the picture they will show, so a cut is never late. */
const LOOK_AHEAD = 2;
/** How many of them at most: each one decodes. */
const MOST_NEXT = 2;
/** How far a player may be from the playhead while it plays, in seconds. Below that it is left alone: every jump of a playing player is seen and heard. */
const FAR = 0.5;

/** Put every clip of a frame on the picture that belongs to this moment. */
export function syncClips(doc: Doc, sceneId: string | null, t: number, playing: boolean) {
  if (held) return;
  const scene = sceneId ? doc.elements[sceneId] : null;
  const pictures = new Set<string>();
  /** The browser's players in use, and the ones of them that may be playing. */
  const own = new Set<string>();
  const ownPlaying = new Set<string>();
  if (scene?.duration) {
    const near: { el: El; at: number; away: number }[] = [];
    for (const id of clipsIn(doc, scene.id)) {
      const el = doc.elements[id];
      const { start, end } = spanOf(el, scene);
      const shown = shownSpanOf(doc, el, scene);
      if (t < shown.start || t >= shown.end) {
        // playing only looks ahead; a hand on the playhead may go either way
        const away = t < shown.start ? shown.start - t : playing ? Infinity : t - shown.end;
        if (el.type === "video" && away <= LOOK_AHEAD) near.push({ el, away, at: fileTimeAt(el, start, t < shown.start ? shown.start : shown.end - 0.001) });
        continue;
      }
      const at = fileTimeAt(el, start, t);
      const frames = el.type === "video" ? showPicture(el, at) : null;
      if (frames) pictures.add(id);
      const clocked = viaClock(el);
      // with its picture from Duet and its sound on the voice's clock, a clip needs no player
      const silent = !playing || clocked || (frames !== null && !frames.hasSound);
      if (silent && (frames || el.type === "sound")) continue;
      own.add(id);
      ownPlaying.add(id);
      const v = clipPlayer(el);
      v.muted = clocked;
      // shown past its ends in a dissolve, it is not heard there: transitions change only the picture
      v.volume = t >= start && t < end ? gainAt(doc, el, scene, t) : 0;
      movePlayer(v, at, el.speed || 1, playing);
    }
    near.sort((a, b) => a.away - b.away);
    for (const { el, at } of near.slice(0, MOST_NEXT)) {
      if (showPicture(el, at)) {
        pictures.add(el.id);
        continue;
      }
      own.add(el.id);
      const v = clipPlayer(el);
      if (v.paused && Math.abs(v.currentTime - at) > 0.02) seekTo(v, Math.max(0, at));
    }
  }
  for (const [id, v] of clipPlayers) if (!ownPlaying.has(id) && !v.paused) v.pause();
  restPictures(pictures);
  letGoOfOldClips(own, playing);
}

/** Bring a player to a moment of its file, and play or hold it there. */
function movePlayer(v: HTMLMediaElement, at: number, rate: number, playing: boolean) {
  if (Math.abs(v.playbackRate - rate) > 0.001) v.playbackRate = rate;
  // in a dissolve past where its file has footage, a clip holds its end picture still
  const last = v.duration > 0 && Number.isFinite(v.duration) ? v.duration - 0.04 : Infinity;
  const to = Math.max(0, Math.min(at, last));
  if (!playing || to !== at) {
    if (!v.paused) v.pause();
    if (Math.abs(v.currentTime - to) > 0.02) seekTo(v, to);
    return;
  }
  // where scrubbing last wanted it is over: a late jump would land in the middle of playing
  wanted.delete(v);
  clearTimeout(settleTimers.get(v));
  const gap = Math.abs(v.currentTime - at);
  if (!v.seeking && (gap > FAR || (v.paused && gap > 0.05))) jump(v, at, false);
  // a file that is gone, or cannot be played, has said so once
  if (v.paused && !v.error) void v.play().catch((e) => logError("clip", e));
}

/** Whether playing can start at this moment: every clip is on its picture with more to come, and no sound is still being read. */
export function clipsReady(doc: Doc, sceneId: string, t: number): boolean {
  const scene = doc.elements[sceneId];
  return clipsIn(doc, sceneId).every((id) => {
    const el = doc.elements[id];
    const { start, end } = spanOf(el, scene);
    if (t < start || t >= end) return true;
    if (soundLoading(el.src)) return false;
    if (el.type !== "video") return true;
    const at = fileTimeAt(el, start, t);
    const f = showing.get(id)?.frames;
    if (f && !f.failed) return f.isReady(at);
    const v = clipPlayers.get(id);
    return !!v && (!!v.error || at > v.duration - 0.05 || (!v.seeking && v.readyState >= 3 && Math.abs(v.currentTime - at) <= 0.03));
  });
}

/** What each clip at this moment is doing, for a note when playing gets stuck. */
export function clipReport(doc: Doc, sceneId: string, t: number): string {
  const scene = doc.elements[sceneId];
  if (!scene) return "no scene";
  const here = clipsIn(doc, sceneId).filter((id) => {
    const { start, end } = spanOf(doc.elements[id], scene);
    return t >= start && t < end;
  });
  return here.map((id) => `${doc.elements[id].name}: ${clipState(id)}`).join("; ") || "no clip here";
}

/** Move every clip of a frame to one moment and wait until its picture is there. */
export async function seekClips(doc: Doc, sceneId: string, t: number) {
  const scene = doc.elements[sceneId];
  const waits: Promise<void>[] = [];
  for (const id of clipsIn(doc, sceneId)) {
    const el = doc.elements[id];
    const { start } = spanOf(el, scene);
    const shown = shownSpanOf(doc, el, scene);
    if (el.type !== "video" || t < shown.start || t >= shown.end) continue;
    const v = fullPlayer(id, el.src);
    v.pause();
    const at = Math.max(0, Math.min(fileTimeAt(el, start, t), (v.duration || Infinity) - 0.001));
    waits.push(
      new Promise<void>((resolve) => {
        const ready = () => v.readyState >= 2 && !v.seeking && Math.abs(v.currentTime - at) < 0.001;
        if (ready()) return resolve();
        const timer = setTimeout(finish, 4000);
        function finish() {
          clearTimeout(timer);
          v.removeEventListener("seeked", finish);
          v.removeEventListener("loadeddata", onLoad);
          resolve();
        }
        function onLoad() {
          v.currentTime = at;
        }
        v.addEventListener("seeked", finish);
        if (v.readyState >= 1) v.currentTime = at;
        else v.addEventListener("loadeddata", onLoad);
      }),
    );
  }
  await Promise.all(waits);
}

/** While a video is made: each clip's picture for the moment being made, read from its file by the export engine. */
const madePictures = new Map<string, HTMLCanvasElement>();

/** True only while a picture of the video is being drawn, so the canvas on screen keeps its own players. */
let drawingVideo = false;

/** Draw one picture of the video with the clips' pictures from the export engine. */
export function drawingMade(draw: () => void) {
  drawingVideo = true;
  try {
    draw();
  } finally {
    drawingVideo = false;
  }
}

/** Whether a picture of the video is being drawn right now. */
export const drawingVideoNow = () => drawingVideo;

/** The picture the export engine read for this clip, while a picture of the video is drawn. */
export const madePicture = (id: string): HTMLCanvasElement | null => (drawingVideo ? (madePictures.get(id) ?? null) : null);

/** Keep the picture the export engine read for a clip, or forget it when the clip has none at this moment. */
export function setMadePicture(id: string, w: number, h: number, rgba: Uint8ClampedArray<ArrayBuffer> | null) {
  if (!rgba) return void madePictures.delete(id);
  let c = madePictures.get(id);
  if (!c) madePictures.set(id, (c = document.createElement("canvas")));
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  c.getContext("2d")?.putImageData(new ImageData(rgba, w, h), 0, 0);
}
