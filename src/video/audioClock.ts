import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { fileTimeAt, heardSpanOf, spanOf } from "../document/time";
import { gainAt } from "../document/sound";
import type { Doc, El } from "../document/types";
import { logError } from "../errorLog";
import { readPart } from "./readPart";

/**
 * One audio clock for the preview (#439). While playing, every sound is scheduled on one AudioContext to
 * start at an exact moment of its file, and the playhead reads the time from that same clock. So a cut
 * lands where it should, whatever the file: no player has to start late or seek inexactly.
 * The pictures follow this clock. Making a video does not use it.
 */

/**
 * Files longer than this are not held in memory whole. Their sound is prepared once as plain samples (clip_sound)
 * and played in pieces on the same clock (#439); until it is ready they are heard from the browser's player.
 */
const MAX_SECONDS = 600;
const MAX_BYTES = 300e6;
/** A long file's sound is read this many seconds at a time, and this far ahead of what is heard. */
export const PIECE = 20;
const AHEAD = 2 * PIECE;
/** The prepared samples: 16-bit, two channels, 48,000 a second (SOUND_RATE in video.rs). */
const RATE = 48000;
const FRAME_BYTES = 4;
/** How often a changing volume is sampled, in seconds. */
const STEP = 0.03;

let ctx: AudioContext | null = null;
const buffers = new Map<string, AudioBuffer | null>();
const loading = new Map<string, Promise<void>>();
/** Long files whose sound is prepared: where the samples are and how long they last. */
const longs = new Map<string, { path: string; seconds: number }>();
const preparing = new Set<string>();
/** Pieces of long files read so far, by file and number; only the ones near the playhead are kept. */
const pieces = new Map<string, AudioBuffer>();
const reading = new Map<string, Promise<AudioBuffer | null>>();
let onReady: () => void = () => {};

/** Called when a file's sound is ready, so a clip that was waiting can join the clock. */
export const onSoundReady = (fn: () => void) => {
  onReady = fn;
};

function context(): AudioContext | null {
  if (ctx) return ctx;
  if (typeof AudioContext === "undefined") return null;
  // roomy steps: a busy computer drops bits of sound in small ones, and the pictures wait for what is heard anyway (#531)
  ctx = new AudioContext({ latencyHint: "playback" });
  return ctx;
}

/** Start reading a file's sound into memory, once. */
export function loadSound(src: string) {
  if (!src || buffers.has(src) || loading.has(src)) return;
  const c = context();
  if (!c) return;
  const job = (async () => {
    // its size first: asking for the file itself reads all of it into memory, however big (#531)
    const probe = await fetch(convertFileSrc(src), { headers: { Range: "bytes=0-1" } });
    if (!probe.ok) return;
    if (Number(probe.headers.get("content-range")?.split("/")[1] ?? 0) > MAX_BYTES) return prepareLong(src);
    const res = await fetch(convertFileSrc(src));
    // a sound the browser cannot decode is prepared like a long one, by Duet itself (#497)
    const buf = await c.decodeAudioData(await res.arrayBuffer()).catch(() => null);
    if (!buf || buf.duration > MAX_SECONDS) return prepareLong(src);
    buffers.set(src, buf);
  })()
    .catch((e) => logError("audio clock", e))
    .finally(() => {
      if (!buffers.has(src)) buffers.set(src, null);
      loading.delete(src);
      onReady();
    });
  loading.set(src, job);
}

/**
 * The sound a clip is heard from on the clock: its file, or for a clip with changed speed, that file's sound made at
 * that speed with its pitch kept (as Export makes it), where a moment of the file is at that moment over the speed.
 */
export const soundKey = (el: El) => ((el.speed || 1) === 1 ? el.src : `${el.src}@${el.speed}`);
const speedOf = (key: string) => Number(key.split("@").pop()) || 1;
const fileOf = (key: string) => key.replace(/@[\d.]+$/, "");

/** A long file's sound, or a clip's sound at its speed, is prepared once, in the background; while that runs it is heard from the browser's player, then joins the clock. */
function prepareLong(key: string) {
  if (longs.has(key) || preparing.has(key)) return;
  preparing.add(key);
  const speed = speedOf(key);
  invoke<{ path: string; seconds: number }>("clip_sound", { path: fileOf(key), speed: speed === 1 ? null : speed })
    .then((f) => void longs.set(key, f))
    .catch((e) => logError("audio clock", e))
    .finally(() => {
      preparing.delete(key);
      onReady();
    });
}

/** Whether a file's sound is being read right now, which takes a moment. A long file being prepared does not count. */
export const soundLoading = (src: string) => loading.has(src);

/** Read one piece of a long file's prepared sound, once. Null when it cannot be read. */
function readPiece(src: string, n: number): Promise<AudioBuffer | null> {
  const key = `${src}#${n}`;
  const had = pieces.get(key);
  if (had) return Promise.resolve(had);
  const busy = reading.get(key);
  if (busy) return busy;
  const long = longs.get(src);
  if (!long || !ctx) return Promise.resolve(null);
  const c = ctx;
  const first = n * PIECE * RATE * FRAME_BYTES;
  const end = Math.min(Math.round(long.seconds * RATE) * FRAME_BYTES, (n + 1) * PIECE * RATE * FRAME_BYTES);
  const job = readPart(convertFileSrc(long.path), first, end)
    .then((data) => {
      // sound that is missing is never passed over in silence
      if (data.length < end - first) logError("audio clock", new Error(`only ${data.length} of ${end - first} bytes of this sound could be read: ${src}`));
      const samples = new Int16Array(data.buffer, 0, Math.floor(data.length / 2));
      const frames = Math.floor(samples.length / 2);
      if (!frames) return null;
      const buf = c.createBuffer(2, frames, RATE);
      const left = buf.getChannelData(0);
      const right = buf.getChannelData(1);
      for (let i = 0; i < frames; i++) {
        left[i] = samples[2 * i] / 32768;
        right[i] = samples[2 * i + 1] / 32768;
      }
      pieces.set(key, buf);
      return buf;
    })
    .catch((e) => {
      logError("audio clock", e);
      return null;
    })
    .finally(() => void reading.delete(key));
  reading.set(key, job);
  return job;
}

/** Where a long file's pieces lie in a part of it: each piece's number, where in it to begin, how much of it, and when after the part begins. Pure. */
export function piecesOf(offset: number, length: number): { n: number; from: number; length: number; after: number }[] {
  const out: { n: number; from: number; length: number; after: number }[] = [];
  const end = offset + length;
  for (let n = Math.floor(offset / PIECE); n * PIECE < end - 1e-6; n++) {
    const a = Math.max(offset, n * PIECE);
    const b = Math.min(end, (n + 1) * PIECE);
    if (b - a > 1e-6) out.push({ n, from: a - n * PIECE, length: b - a, after: a - offset });
  }
  return out;
}

/** Whether a clip is heard through the audio clock: its sound is in memory, or prepared in pieces (at its speed, when changed). */
export const viaClock = (el: El) => ((el.speed || 1) === 1 ? !!buffers.get(el.src) || longs.has(el.src) : longs.has(soundKey(el)));
const fileSeconds = (src: string) => buffers.get(src)?.duration ?? longs.get(src)?.seconds ?? 0;

export type Planned = {
  id: string;
  src: string;
  /** Seconds after the moment planned from that it begins: 0 or more. */
  after: number;
  /** Where in the file it begins. */
  offset: number;
  /** How long it plays, in seconds. */
  length: number;
  /** Volume at moments after it begins: [seconds, gain]. */
  gains: [number, number][];
};

/** What has to sound from moment `t` of a frame onwards, for the clips that can use the clock. Pure, so it can be checked. */
export function planSounds(doc: Doc, scene: El, t: number, ids: string[], ready: (el: El) => boolean, fileLength: (src: string) => number): Planned[] {
  const out: Planned[] = [];
  for (const id of ids) {
    const el = doc.elements[id];
    if (!el || !ready(el)) continue;
    // a sound in a nested scene or a group is heard only while that shows
    const { start } = spanOf(el, scene);
    const heard = heardSpanOf(doc, el, scene);
    const end = heard.end;
    if (end <= t || end <= heard.start) continue;
    const from = Math.max(heard.start, t);
    // in a sound made at the clip's speed, a moment of the file sits at that moment over the speed
    const offset = fileTimeAt(el, start, from) / (el.speed || 1);
    const key = soundKey(el);
    const length = Math.min(end - from, fileLength(key) - offset);
    if (length <= 0.001) continue;
    const gains: [number, number][] = [];
    const moving = el.keys.volume?.length || el.fadeIn || el.fadeOut;
    if (!moving) gains.push([0, gainAt(doc, el, scene, from)]);
    else for (let s = 0; s < length + STEP; s += STEP) gains.push([s, gainAt(doc, el, scene, from + Math.min(s, length))]);
    out.push({ id: el.id, src: key, after: from - t, offset, length, gains });
  }
  return out;
}

/** How long every sound takes to come in and to go out, in seconds: short enough not to be heard, long enough that a cut never clicks (#72). */
export const EDGE = 0.005;

/**
 * The volume of a planned sound over time with its edges softened (#72): from silence up to its first volume over EDGE,
 * its own changes in the middle, and down to silence over EDGE at its end. Times are seconds after it begins; a ramp glides
 * to its value, a step jumps there. A sound too short to soften keeps its volumes as they are.
 */
export function softEdges(gains: [number, number][], length: number): { at: number; value: number; ramp: boolean }[] {
  const steps = gains.map(([at, value]) => ({ at, value, ramp: false }));
  if (length < EDGE * 4 || !gains.length) return steps;
  const valueAt = (s: number) => [...gains].reverse().find(([at]) => at <= s)?.[1] ?? gains[0][1];
  return [
    { at: 0, value: 0, ramp: false },
    { at: EDGE, value: valueAt(EDGE), ramp: true },
    ...steps.filter((g) => g.at > EDGE && g.at < length - EDGE),
    { at: length - EDGE, value: valueAt(length - EDGE), ramp: false },
    { at: length, value: 0, ramp: true },
  ];
}

// ---- playing ----

type Running = { source: AudioBufferSourceNode; gain: GainNode };
let running: Running[] = [];
/** Parts of long files being heard: their pieces are sounded on the clock a little ahead of time, as the playhead nears them. */
type LongPart = { plan: Planned; when: number; gain: GainNode; sounded: Set<number> };
let longParts: LongPart[] = [];
/** The frame moment that was at context time `c0`. While playing, frame time = t0 + (context time - c0). */
let t0 = 0;
let c0 = 0;
let on = false;
let scheduledFor: Doc | null = null;
let scheduledScene: string | null = null;
/** How many files had their sound ready when it was last sounded, so a file that finishes loading joins in. */
let scheduledReady = 0;
const readyCount = () => [...buffers.values()].filter(Boolean).length + longs.size;
/** Seconds between the clock reaching the speakers and the sound being heard, so the picture is not ahead of it. */
const lag = () => (ctx ? (ctx.outputLatency || 0) + ctx.baseLatency : 0);

/**
 * Wake the computer's sound, which takes a moment the first time and after sleep. True once it runs, or when there is
 * none: playing starts then.
 */
export function soundAwake(): boolean {
  const c = context();
  if (!c || c.state === "running") return true;
  void c.resume().catch((e) => logError("audio clock", e));
  return false;
}

/** The moment of the frame it is now, from the audio clock, or null when it is not running, so the playhead never waits for a sound that went away. */
export function clockNow(): number | null {
  if (!on || ctx?.state !== "running") return null;
  return t0 + (ctx.currentTime - c0) - lag();
}

/** Stop what sounds, going out over EDGE like every cut does, so nothing clicks. */
function stopAll() {
  const now = ctx?.currentTime ?? 0;
  for (const { source, gain } of running) {
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(0, now + EDGE);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    try {
      source.stop(now + EDGE);
    } catch {
      /* already ended */
    }
  }
  running = [];
  for (const l of longParts) if (!l.sounded.size) l.gain.disconnect();
  longParts = [];
}

/** Sound the pieces of long files that begin within AHEAD seconds, reading them first; let go of pieces already heard. */
function feedLong() {
  const c = ctx;
  if (!c || !on) return;
  const now = c.currentTime;
  const wanted = new Set<string>();
  for (const l of longParts) {
    for (const p of piecesOf(l.plan.offset, l.plan.length)) {
      const at = l.when + p.after;
      const ends = at + p.length;
      if (ends <= now) continue;
      wanted.add(`${l.plan.src}#${p.n}`);
      if (l.sounded.has(p.n) || at > now + AHEAD) continue;
      const buf = pieces.get(`${l.plan.src}#${p.n}`);
      if (!buf) {
        void readPiece(l.plan.src, p.n).then(() => feedLong());
        continue;
      }
      l.sounded.add(p.n);
      const source = c.createBufferSource();
      source.buffer = buf;
      source.connect(l.gain);
      // a piece read late starts at its own place in the file, so the sound stays in step
      const late = Math.max(0, now - at);
      source.start(at + late, p.from + late, p.length - late);
      // a piece heard to its end lets go of itself, so an hour of pieces never piles up
      source.onended = () => {
        running = running.filter((r) => r.source !== source);
        source.disconnect();
      };
      running.push({ source, gain: l.gain });
    }
  }
  for (const key of pieces.keys()) if (!wanted.has(key)) pieces.delete(key);
}

function schedule(doc: Doc, scene: El, t: number, ids: string[], now: number) {
  const c = ctx!;
  stopAll();
  const plan = planSounds(doc, scene, t, ids, viaClock, fileSeconds);
  // t is the moment at now; sounds that begin later wait on the clock, sounds already begun start at their place in the file
  for (const p of plan) {
    const gain = c.createGain();
    gain.connect(c.destination);
    if (ears) gain.connect(earOf(p.id, c));
    const when = now + p.after;
    // every piece comes in and goes out over a few thousandths of a second, so no cut clicks (#72)
    const edges = softEdges(p.gains, p.length);
    gain.gain.setValueAtTime(edges[0]?.value ?? 1, now);
    for (const e of edges) {
      if (e.ramp) gain.gain.linearRampToValueAtTime(e.value, when + e.at);
      else gain.gain.setValueAtTime(e.value, when + e.at);
    }
    const buf = buffers.get(p.src);
    if (!buf) {
      longParts.push({ plan: p, when, gain, sounded: new Set() });
      continue;
    }
    const source = c.createBufferSource();
    source.buffer = buf;
    source.connect(gain);
    source.start(when, p.offset, p.length);
    running.push({ source, gain });
  }
  feedLong();
}

/** Start the clock at a moment of a frame, and sound everything from there. */
function begin(doc: Doc, scene: El, t: number, ids: string[]) {
  const c = context();
  if (!c) return;
  c0 = c.currentTime;
  t0 = t;
  on = true;
  scheduledFor = doc;
  scheduledScene = scene.id;
  scheduledReady = readyCount();
  schedule(doc, scene, t, ids, c0);
}

/**
 * Keep the sound in step with the playhead. Called whenever the clock or the document changes. Playing
 * normally forwards starts it, a change to the design or a jump of the playhead sounds everything again
 * from the new place, and anything else stops it.
 */
export function syncSound(doc: Doc, sceneId: string | null, t: number, playing: boolean, ids: string[]) {
  const scene = sceneId ? doc.elements[sceneId] : null;
  for (const id of ids) {
    const el = doc.elements[id];
    if (!el?.src) continue;
    loadSound(el.src);
    if ((el.speed || 1) !== 1 && context()) prepareLong(soundKey(el));
  }
  if (!playing || !scene?.duration || !soundAwake() || !ctx) {
    if (on) {
      on = false;
      stopAll();
    }
    return;
  }
  const mine = clockNow();
  if (!on) return begin(doc, scene, t, ids);
  feedLong();
  // the playhead was moved by hand: sound it all from there
  if (sceneId !== scheduledScene || Math.abs((mine ?? t) - t) > 0.1) return begin(doc, scene, t, ids);
  if (doc === scheduledFor && readyCount() === scheduledReady) return;
  // the design changed while it plays: the clock runs on, and the new sounds take over at the very moment being sounded.
  // Starting the clock again from the playhead repeated the last bit of sound at every change (#531)
  scheduledFor = doc;
  scheduledReady = readyCount();
  const now = ctx.currentTime;
  schedule(doc, scene, t0 + (now - c0), ids, now);
}

/** While Duet is being checked: an ear on each clip, by its id, on what it sends to the speakers. */
let ears: Map<string, AnalyserNode> | null = null;
let hearing: (() => void)[] = [];
function earOf(id: string, c: AudioContext): AnalyserNode {
  const known = ears!.get(id);
  if (known) return known;
  const ear = c.createAnalyser();
  ear.fftSize = 2048;
  // an ear with nothing coming in would stop and keep repeating the last it heard: steady silence keeps it measuring
  const silence = c.createConstantSource();
  silence.offset.value = 0;
  silence.connect(ear);
  silence.start();
  // on its way to the speakers it is muted, as the clip is already heard without it
  const mute = c.createGain();
  mute.gain.value = 0;
  ear.connect(mute).connect(c.destination);
  hearing.push(() => (silence.stop(), mute.disconnect()));
  ears!.set(id, ear);
  return ear;
}

/**
 * Listen to each clip on its own from the next play on, so music never hides a voice that went silent (#439). `now`
 * says which moment of the frame it is and how loud a clip is, from 0 to 1, or null while nothing plays on the clock.
 */
export function listenIn(): { now: () => { t: number; loud: (id: string) => number } | null; stop: () => void } {
  ears = new Map();
  const samples = new Float32Array(2048);
  return {
    now: () => {
      if (!on || ctx?.state !== "running") return null;
      return {
        t: t0 + (ctx.currentTime - c0),
        loud: (id) => {
          const ear = ears?.get(id);
          if (!ear) return 0;
          ear.getFloatTimeDomainData(samples);
          return samples.reduce((most, x) => Math.max(most, Math.abs(x)), 0);
        },
      };
    },
    stop: () => {
      hearing.forEach((end) => end());
      hearing = [];
      ears = null;
    },
  };
}

/** The audio clock in words. For checking Duet itself. */
export const soundState = () => `audio ${ctx?.state ?? "none"}, ${running.length} sounds scheduled, ${readyCount()} files ready (${longs.size} long, in pieces; ${pieces.size} pieces held), ${loading.size + preparing.size} loading, clock ${on ? (clockNow() ?? 0).toFixed(3) : "off"}, lag ${lag().toFixed(3)}`;
