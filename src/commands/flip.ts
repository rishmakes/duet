import { anchorOf, hasAnchor, topLevelOnly } from "../document/geometry";
import type { Doc, El, Key } from "../document/types";

export interface FlipArgs {
  ids: string[];
  /** x flips across, left to right; y flips up and down. */
  axis: "x" | "y";
}

/**
 * Flip things (#284). Anything with an anchor point flips around it, as a scale of -100 does in After Effects:
 * its scale that way turns negative and its turn goes the other way. A group flips what is inside it around
 * its middle. Frames and copies of components stay as they are. Changes over time flip with them. Never mutates.
 */
export function flipElements(doc: Doc, a: FlipArgs): Doc {
  const across = a.axis !== "y";
  const ids = topLevelOnly(doc, a.ids).filter((id) => doc.elements[id] && (hasAnchor(doc, id) || doc.elements[id].type === "group"));
  if (!ids.length) return doc;
  const elements = { ...doc.elements };
  const edit = (id: string): El => (elements[id] = { ...elements[id], keys: { ...elements[id].keys } });
  const turnBack = (el: El) => {
    el.rotation = -(el.rotation || 0) || 0;
    if (el.keys.rotation) el.keys.rotation = el.keys.rotation.map((k) => ({ ...k, v: -k.v || 0 }));
  };
  // in place: around its own anchor point
  const flipOwn = (id: string) => {
    const el = edit(id);
    turnBack(el);
    const p = across ? "scaleX" : "scaleY";
    el[p] = -(el[p] ?? 100);
    if (el.keys[p]) el.keys[p] = el.keys[p]!.map((k) => ({ ...k, v: -k.v }));
  };
  // a thing inside a group, mirrored across the group's middle line at `mid`, then flipped itself
  const mirror = (id: string, mid: number) => {
    const el = edit(id);
    const pos = across ? "x" : "y";
    const size = across ? el.width : el.height;
    // its anchor lands where the mirror puts it, so it flips around that spot and the whole reads mirrored
    const a = el.type === "group" ? 0.5 : across ? anchorOf(el).x : anchorOf(el).y;
    const to = (v: number) => 2 * mid - v - 2 * a * size;
    el[pos] = to(el[pos]);
    if (el.keys[pos]) el.keys[pos] = el.keys[pos]!.map((k: Key) => ({ ...k, v: to(k.v) }));
    flip(id);
  };
  const flip = (id: string) => {
    const el = elements[id];
    if (el.type === "group") {
      turnBack(edit(id));
      const mid = (across ? el.width : el.height) / 2;
      for (const c of el.childIds) if (elements[c]) mirror(c, mid);
    } else if (hasAnchor({ ...doc, elements }, id)) flipOwn(id);
  };
  for (const id of ids) flip(id);
  return { ...doc, elements };
}
