import type { Doc } from "../document/types";

/**
 * Duplicate again (#283): after a copy is made, by Cmd D or by dragging with Alt, and moved, Cmd D on it
 * makes the next copy the same distance and direction away, as in Illustrator. Only the last copy is
 * remembered, and only while those very copies are what is picked.
 */
let last: { from: string[]; to: string[] } | null = null;

export function rememberCopy(from: string[], to: string[]) {
  last = from.length && from.length === to.length ? { from, to } : null;
}

/** How far the next copy goes from the picked things, or null for the usual small nudge. */
export function copyStep(doc: Doc, picked: string[]): { dx: number; dy: number } | null {
  if (!last || picked.length !== last.to.length || !picked.every((id) => last!.to.includes(id))) return null;
  const a = doc.elements[last.from[0]];
  const b = doc.elements[last.to[0]];
  if (!a || !b || (a.parentId ?? null) !== (b.parentId ?? null)) return null;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return dx || dy ? { dx, dy } : null;
}
