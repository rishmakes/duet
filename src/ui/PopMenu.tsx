import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import Icon from "./Icons";
import type { IconName } from "./Icons";
import { MAC, keyText } from "./shortcuts";

/**
 * Every menu in Duet (#513): one menu open at a time, drawn here, always inside the window. A place opens it with
 * openMenu and what it holds comes from the list in popMenus.ts. It closes on a click outside, Escape, or when the
 * window loses the attention; the arrow keys and Enter work in it.
 */

export interface MenuItem {
  label: string;
  /** The shortcut that does the same, shown on the right, written the Mac way: Windows shows Ctrl and Alt. */
  hint?: string;
  icon?: IconName;
  /** A longer word on what it does, shown when the pointer rests on it. */
  title?: string;
  /** It takes something away. */
  danger?: boolean;
  /** It is the choice in use (a list of choices, like what Media shows). */
  on?: boolean;
  /** A name for the builder tools and tests. */
  name?: string;
  run: () => void;
}

/** A row of colours to pick from, like a marker's colour. */
export interface MenuColors {
  colors: readonly string[];
  pick: (color: string) => void;
  name?: string;
}

/** An item, a row of colours, or "line" between groups of items. Lines at the ends or next to each other are left out. */
export type MenuEntry = MenuItem | MenuColors | "line";

const isItem = (e: MenuEntry): e is MenuItem => typeof e === "object" && "run" in e;

/** How close a menu may come to the edge of the window, in pixels. */
const EDGE = 8;

/** Along one side: after the point if it fits, else before it, and never past either edge. */
export function fit(at: number, size: number, room: number): number {
  if (at + size <= room - EDGE) return at;
  return Math.max(EDGE, Math.min(at, room - EDGE) - size);
}

/** Where a menu of this size opened at (x, y) goes, and how tall it may be: taller than the window, it scrolls. */
export function placeMenu(x: number, y: number, width: number, height: number, roomW: number, roomH: number) {
  const maxHeight = roomH - EDGE * 2;
  return { left: fit(x, width, roomW), top: fit(y, Math.min(height, maxHeight), roomH), maxHeight };
}

/** Lines only between items: none at the start, the end, or twice in a row. */
export function tidy(entries: MenuEntry[]): MenuEntry[] {
  const out: MenuEntry[] = [];
  for (const e of entries) {
    if (e === "line" && (!out.length || out[out.length - 1] === "line")) continue;
    out.push(e);
  }
  while (out[out.length - 1] === "line") out.pop();
  return out;
}

type Open = { x: number; y: number; entries: MenuEntry[]; from?: Element };
let open: Open | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

/**
 * Open a menu at a point on the window. With nothing to show it opens nothing. `from` is the button that opened
 * it, if one did: pressing that button again is left to the button, so a dropdown closes itself.
 */
export function openMenu(x: number, y: number, entries: MenuEntry[], from?: Element) {
  const kept = tidy(entries);
  open = kept.some(isItem) || kept.some((e) => typeof e === "object" && "colors" in e) ? { x, y, entries: kept, from } : null;
  changed();
}

/** The menu open now, outside React. */
export const getOpenMenu = () => open;

export function closeMenu() {
  if (!open) return;
  open = null;
  changed();
}

/** The menu open now, for a dropdown button that shows whether it is open. */
export function useOpenMenu(): Open | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => open,
  );
}

/**
 * Keys go to an open menu before anything else: this listener is added when the app loads, ahead of every page's
 * own (Home's Escape goes back to the project, for one), and an open menu keeps the key to itself.
 */
let menuKeys: ((e: KeyboardEvent) => boolean) | null = null;
if (typeof window !== "undefined")
  window.addEventListener(
    "keydown",
    (e) => {
      if (!open) return;
      if (e.key === "Escape") closeMenu();
      else if (!menuKeys?.(e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );

/** Draws the menu that is open, once, for the whole app. */
export function MenuHost() {
  const m = useOpenMenu();
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
  const [active, setActive] = useState(-1);
  const activeNow = useRef(-1);
  activeNow.current = active;

  // measured as it really is, then put where all of it shows
  useLayoutEffect(() => {
    setActive(-1);
    setPlace(null);
    const el = box.current;
    if (!m || !el) return;
    const { width, height } = el.getBoundingClientRect();
    setPlace(placeMenu(m.x, m.y, width, height, window.innerWidth, window.innerHeight));
  }, [m]);

  useEffect(() => {
    if (!m) return;
    const items = m.entries.filter(isItem);
    const down = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (t?.closest?.(".ctx") || (t && m.from?.contains(t))) return;
      closeMenu();
    };
    menuKeys = (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const step = e.key === "ArrowDown" ? 1 : -1;
        setActive((a) => (a < 0 ? (step > 0 ? 0 : items.length - 1) : (a + step + items.length) % items.length));
        return true;
      }
      const it = e.key === "Enter" ? items[activeNow.current] : undefined;
      if (!it) return false;
      closeMenu();
      it.run();
      return true;
    };
    document.addEventListener("pointerdown", down, true);
    window.addEventListener("blur", closeMenu);
    window.addEventListener("resize", closeMenu);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      menuKeys = null;
      window.removeEventListener("blur", closeMenu);
      window.removeEventListener("resize", closeMenu);
    };
  }, [m]);

  if (!m) return null;
  let n = -1;
  return createPortal(
    <div
      className="ctx"
      role="menu"
      data-name="menu"
      ref={box}
      style={place ? { left: place.left, top: place.top, maxHeight: place.maxHeight } : { left: m.x, top: m.y, visibility: "hidden" }}
    >
      {m.entries.map((e, i) => {
        if (e === "line") return <div key={i} className="ctx-line" />;
        if (!isItem(e))
          return (
            <div key={i} className="ctx-colors">
              {e.colors.map((c) => (
                <button key={c} className="marker-dot" data-name={e.name} style={{ background: c }} title="Colour" onClick={() => (closeMenu(), e.pick(c))} />
              ))}
            </div>
          );
        const me = ++n;
        return (
          <div
            key={i}
            role="menuitem"
            className={`ctx-item${e.danger ? " danger" : ""}${e.on ? " on" : ""}${active === me ? " active" : ""}`}
            data-name={e.name}
            title={e.title}
            onPointerEnter={() => setActive(me)}
            onClick={() => {
              closeMenu();
              e.run();
            }}
          >
            {e.icon && <Icon name={e.icon} size={14} />}
            <span>{e.label}</span>
            {e.hint && <kbd>{keyText(e.hint, MAC)}</kbd>}
          </div>
        );
      })}
    </div>,
    document.body,
  );
}
