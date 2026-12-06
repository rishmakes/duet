import { useLayoutEffect, useRef, useState } from "react";

/** How close a menu may come to the edge of the window, in pixels. */
const EDGE = 8;

/**
 * Where a menu opened at a point (x, y on the window) goes so all of it shows. It opens to the right of and below
 * the point; where that would run past the window's edge, it opens to the left of or above it instead. The menu is
 * measured as it really is, so this works for any menu. Put `ref` on the menu and `style` on it as its place.
 */
export function useOnScreen<T extends HTMLElement>(x: number, y: number) {
  const ref = useRef<T>(null);
  const [place, setPlace] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setPlace({ left: fit(x, width, window.innerWidth), top: fit(y, height, window.innerHeight) });
  }, [x, y]);
  return { ref, style: place };
}

/** Along one side: after the point if it fits, else before it, and never past either edge. */
export function fit(at: number, size: number, room: number): number {
  if (at + size <= room - EDGE) return at;
  return Math.max(EDGE, Math.min(at, room - EDGE) - size);
}
