import { heardSpanOf, spanOf } from "../document/time";
import type { Doc, El } from "../document/types";
import { clipsIn } from "./clips";

/** A stretch of a scene in which one clip is the one you see: from and to are seconds of the scene, `start` is when the clip begins there. */
export interface Shot {
  el: El;
  start: number;
  from: number;
  to: number;
}

/** The clips you see in a scene one after another, each while it is the front one: where a clip lies over another, the other is not seen. What has no clip is left out (#52). */
export function shotsIn(doc: Doc, scene: El): Shot[] {
  const clips = clipsIn(doc, scene.id)
    .map((id) => doc.elements[id])
    .filter((el) => el.type === "video" && el.src)
    .map((el) => {
      const { start: from, end: to } = heardSpanOf(doc, el, scene);
      return { el, start: spanOf(el, scene).start, from, to };
    })
    .reverse();
  const out: Shot[] = [];
  const edges = [...new Set(clips.flatMap((c) => [c.from, c.to]))].sort((a, b) => a - b);
  for (let i = 1; i < edges.length; i++) {
    const [from, to] = [edges[i - 1], edges[i]];
    const front = clips.find((c) => c.from <= from && c.to >= to);
    if (!front) continue;
    const last = out[out.length - 1];
    if (last?.el === front.el && last.to === from) last.to = to;
    else out.push({ ...front, from, to });
  }
  return out;
}

/** All that decides which pictures a scene shows, as one text. */
export const shotsKey = (shots: Shot[]) => JSON.stringify(shots.map(({ el, start, from, to }) => [el.src, el.clipFrom, el.speed, start, from, to]));
