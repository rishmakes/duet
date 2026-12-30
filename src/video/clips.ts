import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { shownSpanOf } from "../document/moves";
import { fileTimeAt, frameTimeAt, spanOf } from "../document/time";
import { playsFile } from "../document/types";
import type { Doc, El } from "../document/types";
import { logError } from "../errorLog";
import { hiddenHere } from "../document/tracks";
import { gainAt } from "../document/sound";
import { clockNow, clockRunning, viaClock } from "./audioClock";

/**
 * The players behind video clips on the canvas. Each clip has its own hidden player, so the clip coming
 * next can wait on its first picture while the one before it plays, and a cut never stalls. The canvas
 * draws whatever picture a clip's player is on, so a clip is kept in step with the clock from here.
 *
 * On the canvas a player plays a light copy of the file once Duet has made one: smaller, and quick to
 * jump around in. Making a video uses players on the original file, so nothing is lost in the result.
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
    rolling.delete(v);
    setOff.delete(v);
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
      jumpLog.push({ v, why: "moved to light copy", when: performance.now() });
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

/**
 * The picture a clip is on right now, or null while it is not ready. With an id, the clip's player on its
 * original file, once seekClips has moved it. While a video is made, the canvas on screen keeps showing
 * its own light players where they were.
 */
export function clipPicture(src: string, id?: string): HTMLVideoElement | null {
  if (!src) return null;
  const v = id ? fullPlayers.get(id) : player(src);
  return v instanceof HTMLVideoElement && v.readyState >= 2 ? v : null;
}

/** The picture a clip on the canvas is on right now, from its own player, or null while it is not ready. */
export function clipPictureOf(el: { id: string; src: string }): HTMLVideoElement | null {
  if (!el.src) return null;
  const v = clipPlayer(el);
  return v instanceof HTMLVideoElement && v.readyState >= 2 ? v : null;
}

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

/**
 * The picture a clip on the canvas is on right now, from its own player. While it is jumping to another
 * moment, the last picture it showed; null only before it has shown any.
 */
export function clipShownOf(el: { id: string; src: string }): HTMLVideoElement | HTMLCanvasElement | null {
  if (!el.src) return null;
  const v = clipPlayer(el);
  if (!(v instanceof HTMLVideoElement)) return null;
  if (v.readyState >= 2 && !v.seeking && v.videoWidth) {
    // copied only while paused: scrubbing and stills, never on every frame of playing
    if (v.paused) keepPicture(v);
    return v;
  }
  return lastShown.get(v)?.canvas ?? null;
}

// ---- scrubbing: one jump at a time, and only to where the playhead is now ----

/** Every jump a player was told to make, and why, so a test can say what made a picture jump (#531). */
const jumpLog: { v: HTMLMediaElement; why: string; when: number }[] = [];
export const jumpsOf = (el: { id: string }, since: number) => {
  const v = clipPlayers.get(el.id);
  return jumpLog.filter((j) => j.v === v && j.when >= since).map((j) => j.why);
};

/** Where each player should be, and where its jump in flight is heading. */
const wanted = new Map<HTMLMediaElement, number>();
const heading = new Map<HTMLMediaElement, number>();
const settleTimers = new Map<HTMLMediaElement, ReturnType<typeof setTimeout>>();

/**
 * Every jump of a player on the canvas goes through here. Its picture is kept first, so that while the jump
 * is in flight the canvas shows the picture just seen, not an older one kept the last time it was paused (#462).
 */
function jump(v: HTMLMediaElement, at: number, quick: boolean, why = "scrub") {
  jumpLog.push({ v, why, when: performance.now() });
  if (jumpLog.length > 500) jumpLog.splice(0, 250);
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

/** What a clip's player is doing, in words. For checking Duet itself. */
export function clipState(src: string, id?: string): string {
  const v = (id && clipPlayers.get(id)) || players.get(src);
  if (!v) return "no player";
  if (v.error) return `failed (${v.error.code})`;
  // the same test clipShownOf makes: when it fails, the canvas shows the last picture it kept
  const live = !(v instanceof HTMLVideoElement) || (v.readyState >= 2 && !v.seeking && v.videoWidth > 0);
  const kept = v instanceof HTMLVideoElement ? lastShown.get(v)?.at : undefined;
  return `${v.paused ? "paused" : "playing"} at ${Math.round(v.currentTime * 100) / 100}s, ready ${v.readyState}${v.seeking ? ", jumping" : ""}${live ? "" : kept === undefined ? ", shows nothing" : `, shows kept picture from ${Math.round(kept * 100) / 100}s`}`;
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

/** How far ahead of the playhead a clip coming next is put on its first picture, in seconds. */
const LOOK_AHEAD = 2;
/**
 * How much of a clip coming next plays before its cut, silent and out of sight, in seconds: it is already moving, and
 * in step with the voice, when the playhead reaches it.
 */
const ROLL_IN = 0.7;
/** How far behind the clock a clip may be and still set its pace, in seconds: about two pictures. */
const LATE = 0.07;
/** Players of clips coming next that are already rolling silently towards their cut. */
const rolling = new Set<HTMLMediaElement>();

/** Put every clip of a frame on the picture that belongs to this moment, and play or hold it. */
export function syncClips(doc: Doc, sceneId: string | null, t: number, playing: boolean) {
  if (held) return;
  const live = new Set<string>();
  const scene = sceneId ? doc.elements[sceneId] : null;
  if (scene?.duration) {
    for (const id of clipsIn(doc, scene.id)) {
      const el = doc.elements[id];
      const { start, end } = spanOf(el, scene);
      const shown = shownSpanOf(doc, el, scene);
      if (t < shown.start || t >= shown.end) continue;
      live.add(id);
      const v = clipPlayer(el);
      const at = fileTimeAt(el, start, t);
      // shown past its ends in a dissolve, it is not heard there: transitions change only the picture
      v.volume = t >= start && t < end ? gainAt(doc, el, scene, t) : 0;
      // heard through the audio clock: the player only gives the picture, and a sound has nothing to show
      const clocked = playing && clockRunning() && viaClock(el);
      v.muted = clocked;
      if (clocked && el.type === "sound") {
        rolling.delete(v);
        if (!v.paused) v.pause();
        continue;
      }
      // in a dissolve past where its file has footage, a clip holds its end picture still
      const last = Number.isFinite(v.duration) && v.duration > 0 ? v.duration - 0.04 : Infinity;
      if ((t < start || t >= end) && (at < 0 || at > last)) {
        rolling.delete(v);
        if (!v.paused) v.pause();
        const hold = at < 0 ? 0 : last;
        if (Math.abs(v.currentTime - hold) > 0.02) seekTo(v, hold);
        continue;
      }
      if (playing) {
        rolling.delete(v);
        paceOf(v, el.speed || 1);
        const heard = clocked ? clockNow() : null;
        if (heard !== null) {
          follow(v, fileTimeAt(el, start, heard), el.speed || 1);
          continue;
        }
        // heard from its own player, the clip leads the clock (see clockFromClip); only a big gap means a jump.
        // A player already on its picture is not moved again, or it would stall to find the same spot.
        const gap = Math.abs(v.currentTime - at);
        if (gap > 1 || (v.paused && gap > 0.05)) {
          letGoOfScrub(v);
          jump(v, at, false, "far off");
        }
        if (v.paused) void v.play().catch((e) => logError("clip", e));
      } else {
        paceOf(v, el.speed || 1);
        if (!v.paused) v.pause();
        if (Math.abs(v.currentTime - at) > 0.02) seekTo(v, at);
      }
    }
    // a clip coming up next waits on its first picture, so it starts the moment the playhead reaches it
    if (playing) {
      for (const id of clipsIn(doc, scene.id)) {
        const el = doc.elements[id];
        const real = spanOf(el, scene).start;
        const start = shownSpanOf(doc, el, scene).start;
        if (start <= t || start > t + LOOK_AHEAD || live.has(id)) continue;
        live.add(id);
        const v = clipPlayer(el);
        const rate = el.speed || 1;
        const wait = waitPlace(el, real, start);
        v.volume = 0;
        const voice = fileTimeAt(el, real, clockNow() ?? t);
        // it waits a little before its cut, and sets off as the voice gets there, so nothing has to jump at the cut
        if (voice > wait - startLag * rate || !v.paused) {
          paceOf(v, rate);
          rolling.add(v);
          follow(v, voice, rate);
        } else if (!v.seeking && v.readyState >= 1 && Math.abs(v.currentTime - wait) > 0.02) {
          wanted.set(v, wait);
          jump(v, wait, false, "waiting before its cut");
        }
      }
    }
  }
  // a clip waiting to come next is held on its first picture, not played
  for (const [id, v] of clipPlayers) {
    const el = doc.elements[id];
    if (live.has(id) && el && scene && (t >= shownSpanOf(doc, el, scene).start || (playing && rolling.has(v)))) continue;
    rolling.delete(v);
    if (!v.paused) v.pause();
  }
  for (const v of players.values()) if (!v.paused) v.pause();
  if (playing || !scene?.duration) clearTimeout(nextTimer);
  else getNextReady(doc, scene.id, t);
  letGoOfOldClips(live, playing);
}

/** Where in its file a clip coming next waits: a little before its cut, or on its first picture when that is all its file has. */
const waitPlace = (el: El, real: number, shown: number) => Math.max(0, fileTimeAt(el, real, shown) - ROLL_IN * (el.speed || 1));

let nextTimer: ReturnType<typeof setTimeout> | undefined;
/** Once the playhead rests, the clips just after it get ready too, so a cut right after Play is not late (#531). */
function getNextReady(doc: Doc, sceneId: string, t: number) {
  clearTimeout(nextTimer);
  nextTimer = setTimeout(() => {
    const scene = doc.elements[sceneId];
    const next = clipsIn(doc, sceneId)
      .map((id) => ({ el: doc.elements[id], shown: shownSpanOf(doc, doc.elements[id], scene).start }))
      .filter(({ el, shown }) => el.type === "video" && shown > t && shown <= t + LOOK_AHEAD)
      .sort((a, b) => a.shown - b.shown)
      .slice(0, MAX_CLIP_PLAYERS - 1);
    for (const { el, shown } of next) {
      const v = clipPlayer(el);
      const wait = waitPlace(el, spanOf(el, scene).start, shown);
      if (v.paused && Math.abs(v.currentTime - wait) > 0.02) seekTo(v, wait);
    }
  }, 250);
}

/** Whether every clip at this moment is on its exact picture, with more to play. */
export function clipsReady(doc: Doc, sceneId: string, t: number): boolean {
  const scene = doc.elements[sceneId];
  return clipsIn(doc, sceneId).every((id) => {
    const el = doc.elements[id];
    const { start, end } = spanOf(el, scene);
    if (el.type !== "video" || t < start || t >= end) return true;
    const v = clipPlayers.get(id);
    const at = fileTimeAt(el, start, t);
    if (v?.error || (v && at > v.duration - 0.05)) return true;
    return !!v && !v.seeking && v.readyState >= 3 && Math.abs(v.currentTime - at) <= 0.03;
  });
}

/** What each clip at this moment is doing, for a note when playing gets stuck. */
export function clipReport(doc: Doc, sceneId: string, t: number): string {
  const scene = doc.elements[sceneId];
  if (!scene) return "no scene";
  const out: string[] = [];
  for (const id of clipsIn(doc, sceneId)) {
    const el = doc.elements[id];
    const { start, end } = spanOf(el, scene);
    if (t < start || t >= end) continue;
    const v = clipPlayers.get(id);
    out.push(v ? `${el.name}: at ${v.currentTime.toFixed(2)}, ready ${v.readyState}, paused ${v.paused}, seeking ${v.seeking}, error ${v.error?.code ?? "none"}` : `${el.name}: no player`);
  }
  return out.join("; ") || "no clip here";
}

/**
 * Keeping a picture on the voice (#531). A player that jumps while it plays lands late by a different amount each time,
 * and on a Mac a change of its pace freezes it for about a quarter of a second (webkit.org/b/163433), so neither is ever
 * used to catch up. Instead a player waits, paused, on a picture a little ahead, and sets off as the voice gets there.
 * What it needs to get going is nearly the same every time, and Duet learns it from each start.
 */
let startLag = 0.2;
/** How long the voice should hold back after Play for its picture to be moving when it is heard. */
export const headStart = () => startLag + 0.05;
/** Players that set off a moment ago, and when, so how well they landed can be read once. */
const setOff = new Map<HTMLMediaElement, number>();
/** How far ahead of the voice a player last went to wait for it: more each time the voice got there first. */
const waitAhead = new WeakMap<HTMLMediaElement, number>();

/** How well the last players landed, so a test can say it. */
const landings: { off: number; when: number }[] = [];
export const landingsSince = (when: number) => landings.filter((l) => l.when >= when).map((l) => Math.round(l.off * 1000));

/** What a player does about the voice, by how far ahead of it its picture is, in seconds of the frame. */
export function step(ahead: number, paused: boolean, lag: number): "play on" | "wait" | "set off" | "go ahead and wait" {
  if (!paused) return Math.abs(ahead) > 1 ? "go ahead and wait" : "play on";
  if (ahead > 2.5 || ahead < lag - 0.06) return "go ahead and wait";
  return ahead > lag ? "wait" : "set off";
}

/** How long a player takes to get going, learned half from the last guess and half from where it landed. One that landed far off had another reason and teaches nothing. */
export const nextStartLag = (old: number, landedAhead: number): number => (Math.abs(landedAhead) > 0.25 ? old : Math.min(0.4, Math.max(0, old - landedAhead / 2)));

/** Keep a player's picture on the voice, which is at `voice` in its file. */
function follow(v: HTMLMediaElement, voice: number, rate: number) {
  if (v.seeking || v.readyState < 2) return;
  const ahead = (v.currentTime - voice) / rate;
  const want = wanted.get(v);
  letGoOfScrub(v);
  // Play pressed right after scrubbing: the player is still on the nearest quick picture, so it goes to the exact one first
  if (v.paused && want !== undefined && Math.abs(v.currentTime - want) > 0.01 && want > voice) return jump(v, want, false, "exact picture before playing");
  const now = performance.now();
  const next = step(ahead, v.paused, startLag);
  if (next === "set off") {
    setOff.set(v, now);
    void v.play().catch((e) => logError("clip", e));
  } else if (next === "go ahead and wait") {
    // the voice was already past where it waited: it goes further ahead this time
    const far = Math.min(1.5, (waitAhead.get(v) ?? 0.25) + 0.25);
    waitAhead.set(v, far);
    if (!v.paused) v.pause();
    jump(v, voice + far * rate, false, "ahead of the voice");
  } else if (next === "play on" && now - (setOff.get(v) ?? now) > 300) {
    setOff.delete(v);
    waitAhead.delete(v);
    landings.push({ off: ahead, when: now });
    if (landings.length > 100) landings.shift();
    startLag = nextStartLag(startLag, ahead);
  }
}

/** Forget where scrubbing last wanted a player, so a late jump of it never lands in the middle of playing. */
function letGoOfScrub(v: HTMLMediaElement) {
  wanted.delete(v);
  clearTimeout(settleTimers.get(v));
}

/** A player's pace, set only when it really changes. */
function paceOf(v: HTMLMediaElement, rate: number) {
  if (Math.abs(v.playbackRate - rate) > 0.001) v.playbackRate = rate;
}

/**
 * The time a clip puts the clock at, or null when it should not lead. A clip that is late, has not started yet
 * or has run out does not hold the clock: the clock runs on and another clip, or its own timer, sets the pace.
 */
export function clockLead(at: number, t: number): number | null {
  if (at < t - LATE || at > t + 1) return null;
  return Math.max(t, at);
}

/**
 * While a frame plays, the clock follows the clip that is playing, so the clip never has to jump to
 * catch the clock. Returns the frame time the clip is at, or null when no clip is playing.
 */
export function clockFromClip(doc: Doc, sceneId: string, t: number): number | null {
  const scene = doc.elements[sceneId];
  if (!scene?.duration) return null;
  for (const id of clipsIn(doc, sceneId)) {
    const el = doc.elements[id];
    const { start, end } = spanOf(el, scene);
    if (t < start || t >= end) continue;
    const v = clipPlayers.get(id);
    if (!v) continue;
    // with the audio clock running the clips never set the pace
    if (clockRunning()) return null;
    // a clip that is late does not hold the clock: the clock runs on, as in any editor
    if (v.paused || v.seeking || v.readyState < 3) continue;
    const at = frameTimeAt(el, start, v.currentTime);
    const lead = clockLead(at, t);
    if (lead === null) continue;
    return lead;
  }
  return null;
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
