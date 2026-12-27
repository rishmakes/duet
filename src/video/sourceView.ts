import type { ToPlace } from "./media";

/**
 * A clip opened from Media to watch, and to mark the part of it that goes on the timeline (#322). It shows over the
 * preview; Escape or Back to the video closes it. Only one at a time.
 */
export interface Source {
  src: string;
  kind: "video" | "sound";
  name: string;
  /** How long the file runs, when Media knows. The player says it again once the file loads. */
  seconds: number;
}

/** The shortest part that can be marked, in seconds. */
export const SHORTEST_PART = 0.1;

let open: Source | null = null;
const listeners = new Set<() => void>();

export const getSource = () => open;
export function openSource(s: Source | null) {
  open = s;
  for (const f of listeners) f();
}
export function onSource(f: () => void): () => void {
  listeners.add(f);
  return () => void listeners.delete(f);
}

/** A mark moved to `t`, kept inside the clip and at least the shortest part away from the other mark. */
export function placeMark(which: "in" | "out", t: number, inAt: number, outAt: number, length: number): number {
  const at = Math.max(0, Math.min(length, t));
  return which === "in" ? Math.min(at, Math.max(0, outAt - SHORTEST_PART)) : Math.max(at, Math.min(length, inAt + SHORTEST_PART));
}

/** The marked part as footage to place: only that part lands on the timeline. The whole clip when nothing is marked. */
export function partToPlace(s: Source, inAt: number, outAt: number, length: number): ToPlace {
  const whole = inAt <= 0 && outAt >= length;
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return whole ? { src: s.src, kind: s.kind, name: s.name, seconds: length } : { src: s.src, kind: s.kind, name: s.name, seconds: round(outAt - inAt), from: round(inAt) };
}

/** A time as the preview shows it: minutes, seconds and tenths. */
export function sourceTime(t: number): string {
  const s = Math.max(0, t);
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, "0")}`;
}
