import { invoke } from "@tauri-apps/api/core";
import { logError } from "../errorLog";

/** What a clip looks like along its bar on the timeline: small frames of its picture, and how loud its sound is. */
export type Strip = { path: string; step: number; count: number; width: number; height: number };

/** Seconds of a file each loudness value stands for. Matches the Rust side. */
export const PEAK_SLICE = 0.05;

const strips = new Map<string, Promise<Strip | null>>();
const peaks = new Map<string, Promise<Uint8Array | null>>();
const inApp = () => "__TAURI_INTERNALS__" in window;

/** Asked once for each file. Null when it cannot be made, and the bar stays plain. */
export function stripOf(src: string): Promise<Strip | null> {
  if (!src || !inApp()) return Promise.resolve(null);
  let p = strips.get(src);
  if (!p) {
    p = invoke<Strip>("clip_strip", { path: src }).catch((e) => {
      logError("clip frames", e);
      return null;
    });
    strips.set(src, p);
  }
  return p;
}

/**
 * Loudness bars across a canvas, one column at a time, each as tall as the loudest slice it covers, around the
 * line `mid`, at most `band` tall. `slices` says which loudness values column x covers. Shared by a clip's bar on
 * the timeline and a sound's tile in Media.
 */
export function drawLoudness(g: CanvasRenderingContext2D, loud: Uint8Array, columns: number, mid: number, band: number, slices: (x: number) => [number, number]) {
  for (let x = 0; x < columns; x++) {
    const [a, b] = slices(x);
    let top = 0;
    for (let i = Math.max(0, Math.min(a, b)); i < Math.min(loud.length, Math.max(a, b)); i++) top = Math.max(top, loud[i]);
    const h = Math.max(1, (top / 255) * band);
    g.fillRect(x, mid - h / 2, 1, h);
  }
}

/** How loud each file is, once it has been read, kept for as long as Duet is open. */
const readyPeaks = new Map<string, Uint8Array>();
/** How loud a file is when that is known already. */
export const peaksNow = (src: string) => readyPeaks.get(src) ?? null;

export function peaksOf(src: string): Promise<Uint8Array | null> {
  if (!src || !inApp()) return Promise.resolve(null);
  let p = peaks.get(src);
  if (!p) {
    p = invoke<number[]>("clip_peaks", { path: src })
      .then((a) => {
        readyPeaks.set(src, new Uint8Array(a));
        return peaksNow(src);
      })
      .catch((e) => {
        logError("clip loudness", e);
        return null;
      });
    peaks.set(src, p);
  }
  return p;
}

const speech = new Map<string, Promise<[number, number][] | null>>();

/** Where someone speaks in a file, [start, end] in seconds, from the voice finder (#148). Null when it cannot be found. */
export function speechOf(src: string): Promise<[number, number][] | null> {
  if (!src || !inApp()) return Promise.resolve(null);
  let p = speech.get(src);
  if (!p) {
    p = invoke<{ speech: [number, number][] }>("voice_speech", { path: src })
      .then((a) => a.speech)
      .catch((e) => {
        logError("voice finder", e);
        // asked again next time: the finder may be fetched once the computer is online
        speech.delete(src);
        return null;
      });
    speech.set(src, p);
  }
  return p;
}

/** The middle of what shows of a frame drawn at `x`, `tile` wide, on a bar `wide` wide: a bar's end cuts its last frame off. */
export const middleAt = (x: number, tile: number, wide: number) => x + Math.min(tile, wide - x) / 2;

/** Which frame of a strip shows a second of the file. */
export const frameAt = (s: Strip, fileTime: number) => Math.max(0, Math.min(s.count - 1, Math.floor(fileTime / s.step)));
