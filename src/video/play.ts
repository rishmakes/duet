import { currentDoc, getState, select, setClock, subscribe } from "../state/store";
import { clipReport, clipsIn, clipsReady, clockFromClip, headStart, onClipPicture, syncClips } from "./clips";
import { clockNow, onSoundReady, syncSound } from "./audioClock";
import { logError } from "../errorLog";
import { getLayout } from "../ui/layout";
import type { El } from "../document/types";

/** Playing a frame that has a length: the clock runs, the canvas follows, and clips keep in step. */

let raf = 0;
let last = 0;
/** How fast the clock runs: 1 is play, 2 to 8 faster, negative backwards. Clips only lead the clock at 1. */
let rate = 1;
/** Playing started inside the work area, so it keeps to it. Started outside, it plays the whole scene from there. */
let inWork = true;
/** Since when playing waits for its first picture, or null once it runs. The voice never sets off without the picture (#531). */
let waitingSince: number | null = null;
/** The longest it waits: a picture that is slower than this comes in on its own. */
const MOST_WAIT = 1000;

function tick(now: number) {
  const s = getState();
  const scene = s.clock.scene ? currentDoc(s).elements[s.clock.scene] : null;
  if (!s.clock.playing || !scene?.duration) {
    raf = 0;
    if (s.clock.playing) setClock({ playing: false });
    return;
  }
  if (waitingSince !== null) {
    last = now;
    if (clipsReady(currentDoc(s), scene.id, s.clock.t) || now - waitingSince > MOST_WAIT) {
      waitingSince = null;
      setClock({});
    }
    raf = requestAnimationFrame(tick);
    return;
  }
  // a playing clip sets the pace; with none, the clock runs on its own
  const own = s.clock.t + (rate * (now - last)) / 1000;
  const heard = rate === 1 ? clockNow() : null;
  const t = heard !== null ? Math.max(s.clock.t, heard) : rate === 1 ? clockFromClip(currentDoc(s), scene.id, s.clock.t) ?? own : own;
  last = now;
  // running backwards, it stops at the start of the work area, or of the frame
  if (rate < 0) {
    const from = inWork ? scene.workArea?.start ?? 0 : 0;
    if (t <= from) {
      raf = 0;
      rate = 1;
      setClock({ t: from, playing: false });
      return;
    }
    setClock({ t });
    raf = requestAnimationFrame(tick);
    return;
  }
  // with a work area, playing stops at its end, unless it started outside it
  const stop = scene.workArea && inWork ? Math.min(scene.workArea.end, scene.duration) : scene.duration;
  if (t >= stop) {
    raf = 0;
    rate = 1;
    setClock({ t: stop, playing: false });
    // with Loop on it starts again, the way pressing Play at the end does, so the sound and the clips start cleanly (#463)
    if (getLayout().loop) requestAnimationFrame(() => play());
    return;
  }
  setClock({ t });
  raf = requestAnimationFrame(tick);
}

/** Notes why pressing play did not play, so a play button that does nothing can be found on any computer. */
function noteStuckPlay(scene: { name: string; duration: number } | null) {
  const s = getState();
  if (!scene?.duration) {
    logError("play did nothing", `no scene open (clock scene ${s.clock.scene ?? "none"}, found ${scene ? `${scene.name}, length ${scene.duration}` : "nothing"})`);
    return;
  }
  const t0 = s.clock.t;
  let frames = 0;
  const count = () => {
    frames++;
    if (frames < 30) requestAnimationFrame(count);
  };
  requestAnimationFrame(count);
  setTimeout(() => {
    const now = getState().clock;
    if (now.playing && Math.abs(now.t - t0) < 0.05) {
      logError("play did nothing", `${scene.name}: still at ${now.t.toFixed(2)} s after ${1 + MOST_WAIT / 1000} s; the window drew ${frames} times; visible ${document.visibilityState}, focused ${document.hasFocus()}; ${clipReport(currentDoc(getState()), scene && s.clock.scene ? s.clock.scene : "", now.t)}`);
    }
  }, 1000 + MOST_WAIT);
}

export function play() {
  const s = getState();
  const scene = s.clock.scene ? currentDoc(s).elements[s.clock.scene] : null;
  if (!scene?.duration || s.clock.playing) {
    if (!s.clock.playing) noteStuckPlay(scene ?? null);
    return;
  }
  noteStuckPlay(scene);
  // pressing play at the end of the work area, or of the scene, starts again from the work area's beginning.
  // With the playhead put outside the work area on purpose, it plays from there to the end of the scene.
  const from = scene.workArea?.start ?? 0;
  const to = scene.workArea ? Math.min(scene.workArea.end, scene.duration) : scene.duration;
  const t = s.clock.t;
  const atEnd = Math.abs(t - to) <= 0.01 || t >= scene.duration - 0.01;
  inWork = atEnd || (t >= from - 0.01 && t < to);
  rate = 1;
  last = performance.now();
  waitingSince = last;
  setClock({ playing: true, t: atEnd ? from : t });
  if (!raf) raf = requestAnimationFrame(tick);
}

export const pause = () => {
  rate = 1;
  setClock({ playing: false });
};

/** Whether playing is running at normal speed forwards, which is the only time the clips play on their own. */
export const clipsLead = () => rate === 1;

/**
 * J and L, as in Premiere: each press runs backwards or forwards, and pressing again in the same direction
 * doubles the speed, up to eight times. Pressing the other way goes back to normal speed in that direction.
 */
export function shuttle(dir: 1 | -1) {
  const s = getState();
  const scene = s.clock.scene ? currentDoc(s).elements[s.clock.scene] : null;
  if (!scene?.duration) return;
  if (s.clock.playing && Math.sign(rate) === dir) {
    rate = dir * Math.min(8, Math.abs(rate) * 2);
    setClock({});
    return;
  }
  if (dir === 1) {
    if (s.clock.playing) {
      rate = 1;
      setClock({});
    } else play();
    return;
  }
  const from = scene.workArea?.start ?? 0;
  const to = scene.workArea ? Math.min(scene.workArea.end, scene.duration) : scene.duration;
  inWork = s.clock.t >= from - 0.01 && s.clock.t <= to + 0.01;
  if (s.clock.t <= (inWork ? from : 0) + 0.01) return;
  rate = -1;
  waitingSince = null;
  last = performance.now();
  setClock({ playing: true });
  if (!raf) raf = requestAnimationFrame(tick);
}
export const togglePlay = () => (getState().clock.playing ? pause() : play());

/** Jump to a moment. */
export function seek(t: number) {
  const s = getState();
  const scene = s.clock.scene ? currentDoc(s).elements[s.clock.scene] : null;
  if (!scene) {
    logError("playhead did not move", `no scene open (clock scene ${s.clock.scene ?? "none"})`);
    return;
  }
  setClock({ t: Math.max(0, Math.min(scene.duration, t)) });
}

/** Open a frame that plays on the clock, or close the clock with null. */
export function openScene(id: string | null) {
  const s = getState();
  if (s.clock.scene === id) return;
  setClock({ scene: id, t: 0, playing: false });
}

/** The scene a nested scene was opened from, and the moment there, for the way back out (#52). */
let outside: { scene: string; t: number } | null = null;
/** Go into a nested scene from its row, at the moment of it under the playhead. */
export function openNested(row: El) {
  const s = getState();
  const from = s.clock.scene;
  if (!from || !row.componentId) return;
  outside = { scene: from, t: s.clock.t };
  const at = row.clipFrom + Math.max(0, s.clock.t - row.start);
  // the timeline shows the scene of what is picked, so the nested scene is picked, as Media opens a scene
  select([row.componentId]);
  setClock({ scene: row.componentId, t: Math.max(0, at), playing: false });
}
/** The scene to go back out to from the scene open now, if it was opened from a nested row. */
export const outsideOf = (scene: string | null) => (outside && scene && outside.scene !== scene ? outside.scene : null);
/** Back out to the scene the nested one was opened from, at the moment it was left. */
export function backOut() {
  if (!outside) return;
  const { scene, t } = outside;
  outside = null;
  select([scene]);
  setClock({ scene, t, playing: false });
}

let wired = false;
/** Keep the clips in step with the clock from now on. Called once when the app starts. */
export function wireClips() {
  if (wired) return;
  wired = true;
  let was = "";
  subscribe(() => {
    const s = getState();
    const doc = currentDoc(s);
    const lead = s.clock.playing && clipsLead() && waitingSince === null;
    const now = `${s.clock.scene}|${s.clock.t}|${lead}`;
    const same = now === was && doc === lastDoc;
    // in the moment between Play and the voice the playhead rests, but the picture has to set off
    if (same && !(lead && (clockNow() ?? Infinity) < s.clock.t)) return;
    was = now;
    lastDoc = doc;
    // sound first: it decides whether the clips only give the picture
    if (!same) syncSound(doc, s.clock.scene, s.clock.t, lead, s.clock.scene && doc.elements[s.clock.scene]?.duration ? clipsIn(doc, s.clock.scene) : [], headStart());
    syncClips(doc, s.clock.scene, s.clock.t, lead);
  });
  // a file's sound finished loading: run the sync again so a clip waiting for it joins the clock
  onSoundReady(() => setClock({}));
  // a new picture from a clip means the canvas has to draw again
  onClipPicture(() => setClock({}));
}
let lastDoc: unknown = null;
