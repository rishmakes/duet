import type { Doc, El } from "../document/types";

/** Whether two versions of one element are the same in every value. Commands copy the whole design, so being a new object says nothing. */
function sameElement(a: El, b: El, skip?: string): boolean {
  if (a === b) return true;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    if (k === skip) continue;
    const x = (a as unknown as Record<string, unknown>)[k];
    const y = (b as unknown as Record<string, unknown>)[k];
    if (x === y) continue;
    if (typeof x !== "object" || typeof y !== "object" || x === null || y === null || JSON.stringify(x) !== JSON.stringify(y)) return false;
  }
  return true;
}

/**
 * The things really added or changed between two versions of the design, for the AI's working area (#229).
 * A frame or group that only gained or lost something inside it is left out: the box shows the new thing, not the whole frame.
 */
export function changedIds(a: Doc, b: Doc): string[] {
  const out: string[] = [];
  for (const id in b.elements) {
    const was = a.elements[id];
    if (!was || !sameElement(was, b.elements[id], "childIds")) out.push(id);
  }
  return out;
}
