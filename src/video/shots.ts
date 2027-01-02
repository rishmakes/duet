import { heardSpanOf, spanOf, valueAt } from "../document/time";
import { hiddenHere } from "../document/tracks";
import { isSound } from "../document/types";
import type { Doc, El } from "../document/types";

/** A stretch of a scene in which one clip is the one you see: from and to are seconds of the scene, `start` is when the clip begins there. */
export interface Shot {
  el: El;
  start: number;
  from: number;
  to: number;
}

/** The clips and images in a scene that can be seen, also in groups and nested scenes, the back one first. What is hidden or only heard is left out. */
export function seenIn(doc: Doc, id: string): El[] {
  return (doc.elements[id]?.childIds ?? []).flatMap((c) => {
    const el = doc.elements[c];
    if (!el || hiddenHere(doc, el) || isSound(el)) return [];
    return [...((el.type === "video" || el.type === "image") && el.src ? [el] : []), ...seenIn(doc, c)];
  });
}

/**
 * The moment a scene is pictured at, on the project's card and in the Export menu: its first, or, when it starts with no clip or image
 * to see, when the first of them comes. One that fades in is there once it is half in. Without any it is the first moment.
 */
export function coverTime(doc: Doc, scene: El): number {
  const times = seenIn(doc, scene.id).flatMap((el) => {
    const { start, end } = heardSpanOf(doc, el, scene);
    const fade = el.keys.opacity ?? [];
    const t = !fade.length || valueAt(fade, start) >= 0.5 ? start : fade.find((k) => k.t > start && k.v >= 0.5)?.t;
    return t !== undefined && t < end ? [t] : [];
  });
  return times.length ? Math.min(...times) : 0;
}

/** The clips you see in a scene one after another, each while it is the front one: where a clip lies over another, the other is not seen. What has no clip is left out (#52). */
export function shotsIn(doc: Doc, scene: El): Shot[] {
  const clips = seenIn(doc, scene.id)
    .filter((el) => el.type === "video")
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
