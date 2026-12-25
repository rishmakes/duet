import { useSyncExternalStore } from "react";
import { updateCanvasColors } from "../canvas/render";

export type Theme = "dark" | "light";

let currentTheme: Theme = "dark";
const listeners = new Set<() => void>();

export function getTheme(): Theme {
  return currentTheme;
}

export function setTheme(theme: Theme) {
  if (theme === currentTheme) return;
  currentTheme = theme;
  try {
    localStorage.setItem("duet.theme", theme);
  } catch {
    /* localStorage disabled or restricted */
  }
  applyTheme(theme);
  for (const fn of listeners) fn();
}

export function toggleTheme() {
  setTheme(currentTheme === "light" ? "dark" : "light");
}

/** Set while the look changes: every animation waits, so no part is caught half-way between the old and new colours (#448). */
export const SWITCHING = "data-theme-switching";

export function applyTheme(theme: Theme) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.setAttribute(SWITCHING, "");
  if (theme === "light") {
    root.setAttribute("data-theme", "light");
  } else {
    root.removeAttribute("data-theme");
  }
  updateCanvasColors();
  if (typeof window !== "undefined") {
    // the new colours are worked out now, with animations off, so they land at once
    void window.getComputedStyle(root).color;
    window.dispatchEvent(new CustomEvent("duet:theme", { detail: theme }));
    window.dispatchEvent(new CustomEvent("duet:repaint"));
  }
  // a timer, not an animation frame: a window out of sight gets no frames
  setTimeout(() => root.removeAttribute(SWITCHING), 0);
}

export function initTheme() {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem("duet.theme");
  } catch {
    /* ignore */
  }
  currentTheme = saved === "light" ? "light" : "dark";
  applyTheme(currentTheme);
}

export function useTheme(): [Theme, (theme: Theme) => void] {
  const theme = useSyncExternalStore<Theme>(
    (onStoreChange) => {
      listeners.add(onStoreChange);
      return () => listeners.delete(onStoreChange);
    },
    () => currentTheme,
    () => "dark"
  );
  return [theme, setTheme];
}
