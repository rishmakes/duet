import { useSyncExternalStore } from "react";

/**
 * Favourites (#338): a starred transition waits in the Library's Favourites and in the picker at a cut; a starred
 * caption style sits first in Your styles in Captions (#529). Kept on this computer for every project, as
 * "transition:dissolve" or "style:<id>".
 */
const KEY = "duet.assets.favourites";

export const faveOf = {
  transition: (kind: string) => `transition:${kind}`,
  style: (id: string) => `style:${id}`,
};

/** Stars a thing that is not starred, or takes the star off one that is. New ones come first. */
export const toggleIn = (list: string[], key: string): string[] => (list.includes(key) ? list.filter((k) => k !== key) : [key, ...list]);

/** The list with its starred things first, in the order they were starred, then the rest as they were. */
export function starredFirst<T>(list: T[], faves: string[], keyOf: (t: T) => string): T[] {
  const rank = (t: T) => {
    const i = faves.indexOf(keyOf(t));
    return i < 0 ? faves.length : i;
  };
  return list.map((t, i) => [t, i] as const).sort(([a, i], [b, j]) => rank(a) - rank(b) || i - j).map(([t]) => t);
}

function read(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return [];
  }
}

let faves: string[] | null = null;
const listeners = new Set<() => void>();
const get = (): string[] => (faves ??= read());

export function toggleFavourite(key: string) {
  faves = toggleIn(get(), key);
  try {
    localStorage.setItem(KEY, JSON.stringify(faves));
  } catch {
    /* kept for this session only */
  }
  listeners.forEach((l) => l());
}

export function useFavourites(): string[] {
  return useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, get);
}
