import { gainAt, gainMoves } from "../document/sound";
import { fileTimeAt, heardSpanOf, spanOf } from "../document/time";
import { canHear, pathOf, trackLoudness } from "../document/tracks";
import type { Doc, El } from "../document/types";
import { clipsIn } from "./clips";
import { PEAK_SLICE } from "./faces";

/** The clips and sounds that can be heard in a scene. */
const heardIn = (doc: Doc, scene: El) => clipsIn(doc, scene.id).map((id) => doc.elements[id]).filter((el) => el.src && canHear(doc, el));

/** The files heard in a scene, each once. */
export const filesHeardIn = (doc: Doc, scene: El) => [...new Set(heardIn(doc, scene).map((el) => el.src))];

/** All that decides how a scene sounds, as one text: the same text is the same sound, so its waveform is worked out again only when it changes. */
export const mixKey = (doc: Doc, scene: El) =>
  JSON.stringify([scene.duration, heardIn(doc, scene).map((el) => [el.src, el.clipFrom, el.speed, trackLoudness(doc, el), pathOf(doc, el).map((p) => [p.start, p.end, p.volume, p.fadeIn, p.fadeOut, p.keys.volume])])]);

/**
 * How loud a scene is over its whole length, everything heard in it as one: a value for each slice of time, as `peaksOf` gives for a
 * file. Each sound counts as loud as it is heard there, with its volume, fades and tracks. `peaks` is how loud each file is;
 * a file that is not read yet counts as silent.
 */
export function mixOf(doc: Doc, scene: El, peaks: (src: string) => Uint8Array | null): Uint8Array {
  const power = new Float64Array(Math.ceil(scene.duration / PEAK_SLICE));
  for (const el of heardIn(doc, scene)) {
    const loud = peaks(el.src);
    if (!loud) continue;
    const { start } = spanOf(el, scene);
    const heard = heardSpanOf(doc, el, scene);
    const moves = gainMoves(doc, el);
    const still = gainAt(doc, el, scene, heard.start);
    for (let i = Math.max(0, Math.floor(heard.start / PEAK_SLICE)); i < Math.min(power.length, Math.ceil(heard.end / PEAK_SLICE)); i++) {
      const a = Math.max(heard.start, i * PEAK_SLICE);
      const from = Math.max(0, Math.floor(fileTimeAt(el, start, a) / PEAK_SLICE + 1e-6));
      const to = Math.max(from + 1, Math.floor(fileTimeAt(el, start, Math.min(heard.end, (i + 1) * PEAK_SLICE)) / PEAK_SLICE + 1e-6));
      let top = 0;
      for (let j = from; j < Math.min(loud.length, to); j++) top = Math.max(top, loud[j]);
      // sounds that have nothing to do with each other add up in strength, not in height
      power[i] += (top * (moves ? gainAt(doc, el, scene, a) : still)) ** 2;
    }
  }
  return Uint8Array.from(power, (p) => Math.min(255, Math.round(Math.sqrt(p))));
}
