import { gainAt } from "../document/sound";
import { fileTimeAt, heardSpanOf, spanOf } from "../document/time";
import type { Doc, El } from "../document/types";
import { PEAK_SLICE } from "./faces";

/** One moment of a clip while it plays: how loud its footage says it should be, and how loud it really was. */
export type Heard = { t: number; want: number; got: number };

/** How loud a clip should be at a moment of its frame, from the loudness of its file. Pure. */
export function shouldBe(doc: Doc, scene: El, el: El, loud: Uint8Array | null | undefined, t: number): number {
  const span = heardSpanOf(doc, el, scene);
  if (!loud?.length || t < span.start || t >= span.end) return 0;
  const at = Math.floor(fileTimeAt(el, spanOf(el, scene).start, t) / PEAK_SLICE);
  // the drawn loudness is curved so quiet speech shows (clip_peaks in video.rs); squared, it is the real one
  return ((loud[at] ?? 0) / 255) ** 2 * gainAt(doc, el, scene, t);
}

/** Quieter than this is a pause: nothing is missed there. */
const LEAST = 0.02;
/** Missing for less than this is a moment measured a little early or late, not a hole. */
const HOLE = 0.25;

/** Stretches where a clip's footage has sound and nothing came out, in seconds of the frame. Pure. */
export function holes(list: Heard[]): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  let open: { from: number; to: number } | null = null;
  for (const h of list) {
    if (h.want >= LEAST && h.got < h.want / 10) {
      open ??= { from: h.t, to: h.t };
      open.to = h.t;
      // a pause in the middle of a silent stretch does not end it: only sound that is heard does
    } else if (h.got >= LEAST / 4) {
      if (open) out.push(open);
      open = null;
    }
  }
  if (open) out.push(open);
  return out.filter((h) => h.to - h.from >= HOLE);
}
