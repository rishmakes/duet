import { useSyncExternalStore } from "react";
import type { Doc, El } from "../document/types";

/**
 * Solo (#509): the layers of a scene picked to be seen by themselves while animating. It is only a way of
 * looking, like zoom: never a step in history, never saved, and the exported video still has every layer.
 */
let soloed: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

function changed() {
  listeners.forEach((l) => l());
  if (typeof window !== "undefined") window.dispatchEvent(new Event("duet:repaint"));
}

export const getSolo = () => soloed;

/** Solo these layers, or take them out of solo when they all are already. Others stay as they are, so several can be soloed. */
export function toggleSolo(ids: string[]) {
  const next = new Set(soloed);
  const on = ids.every((id) => next.has(id));
  for (const id of ids) on ? next.delete(id) : next.add(id);
  soloed = next;
  changed();
}

export function clearSolo() {
  if (!soloed.size) return;
  soloed = new Set();
  changed();
}

export function useSolo(): ReadonlySet<string> {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => soloed,
  );
}

/** Whether these layers are left out of solo: something else in their scene is soloed and they are not. */
export function leftOut(scene: El | null | undefined, ids: string[], solo: ReadonlySet<string> = soloed): boolean {
  return !!scene && ids.length > 0 && scene.childIds.some((id) => solo.has(id)) && !ids.every((id) => solo.has(id));
}

let cache: { doc: Doc; solo: ReadonlySet<string>; out: Doc } | null = null;

/** The design as the canvas shows it: in a scene with soloed layers, only those layers. */
export function soloView(doc: Doc, solo: ReadonlySet<string> = soloed): Doc {
  if (!solo.size) return doc;
  if (cache && cache.doc === doc && cache.solo === solo) return cache.out;
  let elements: Doc["elements"] | null = null;
  for (const el of Object.values(doc.elements)) {
    if (el.type !== "frame" || !(el.duration > 0) || !el.childIds.some((id) => solo.has(id))) continue;
    elements ??= { ...doc.elements };
    elements[el.id] = { ...el, childIds: el.childIds.filter((id) => solo.has(id)) };
  }
  const out = elements ? { ...doc, elements } : doc;
  cache = { doc, solo, out };
  return out;
}
