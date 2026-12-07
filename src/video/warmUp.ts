/**
 * A video that has just loaded can say it is ready on its first picture, paused, and still copy as a
 * see-through frame until it has really played (#484, measured in Duet dev: a jump to the same moment did
 * not help, a muted play of a split second did). So each player is played silently for an instant when its
 * file loads, then paused and put back where it was. A still, such as a project's small picture, waits for it.
 */

/** The parts of a video player the warm-up uses. */
export type Warmable = { paused: boolean; muted: boolean; currentTime: number; play(): Promise<void>; pause(): void };

/** How long a player plays silently to show a real picture, in milliseconds (measured: about 150 is enough). */
export const WARM_MS = 150;

/** Players that have shown a real picture since their file loaded. */
const warm = new WeakSet<Warmable>();
/** Players warming up now, with where they were and whether they were muted. */
const warming = new WeakMap<Warmable, { at: number; muted: boolean }>();

export const isWarm = (v: Warmable) => warm.has(v);
export const isWarming = (v: Warmable) => warming.has(v);

/** A new file is loading in the player: it has to warm up again. */
export function forgetWarmUp(v: Warmable) {
  warm.delete(v);
  warming.delete(v);
}

/** The player is being played for real: the warm-up leaves it playing. */
export function takeOver(v: Warmable) {
  warming.delete(v);
}

/** Play the player silently for an instant, then pause it where it was. One already playing is warm. */
export async function warmUp(v: Warmable, done: () => void = () => {}, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))) {
  if (!v.paused) {
    warm.add(v);
    return;
  }
  const was = { at: v.currentTime, muted: v.muted };
  warming.set(v, was);
  v.muted = true;
  let played = true;
  try {
    await v.play();
    await wait(WARM_MS);
  } catch {
    // not allowed to play: no warm picture, so a still keeps waiting and the old one stays
    played = false;
  }
  if (warming.get(v) !== was) {
    // played for real meanwhile: it stays playing and is warm. A new file meanwhile warms up on its own.
    if (played && !v.paused) warm.add(v);
    return;
  }
  warming.delete(v);
  v.pause();
  v.muted = was.muted;
  v.currentTime = was.at;
  if (played) warm.add(v);
  done();
}
