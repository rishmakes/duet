import { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { getRecents } from "../project/project";
import { currentDoc } from "../state/store";
import { menuList } from "./menuList";
import type { MenuEntry, MenuGroup } from "./menuList";
import { useDismiss } from "./useDismiss";
import { ctrlItems, keysLabel, matchesKeys, startsMenuMode, windowsMenu } from "./winMenu";
import DuetMark from "./DuetMark";

/**
 * On Windows, Duet's top bar is the window's title bar (#433): the menu on the left, and minimise,
 * maximise and close on the right, in Duet's own colours. The empty parts of the bar drag the window.
 */

const win = () => getCurrentWindow();
const actions = {
  exit: () => void win().close(),
  minimize: () => void win().minimize(),
  maximize: () => void win().toggleMaximize(),
  fullscreen: () => void win().isFullscreen().then((on) => win().setFullscreen(!on)),
};

/** The menu as it is right now: recent projects and whether Present can run are read each time it opens. */
function drawnMenu(): MenuGroup[] {
  const hasFrames = Object.values(currentDoc().elements).some((e) => e.type === "frame" || e.type === "instance");
  return windowsMenu(menuList(getRecents().slice(0, 10), hasFrames), actions);
}

const NAMES = ["File", "Edit", "Design", "View", "Window", "Help"];

let caught = false;
/**
 * The Ctrl shortcuts that the system menu used to catch, such as Ctrl = to zoom in. Most are Duet's own
 * already; this runs one only when nothing else in Duet took the key, so nothing runs twice.
 */
export function catchMenuKeys() {
  if (caught) return;
  caught = true;
  // Duet's own menu opens with a click, so Windows' menu mode is never wanted
  const noMenuMode = (e: KeyboardEvent) => {
    if (startsMenuMode(e)) e.preventDefault();
  };
  window.addEventListener("keydown", noMenuMode);
  window.addEventListener("keyup", noMenuMode);
  window.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.repeat) return;
    const on = (e.target as HTMLElement | null) ?? null;
    if (on && (on.tagName === "INPUT" || on.tagName === "TEXTAREA" || on.isContentEditable)) return;
    const hit = ctrlItems(drawnMenu()).find((it) => it.keys && matchesKeys(it.keys, e));
    if (!hit || hit.enabled === false) return;
    // every other key handler has had its turn once this runs; one that took the key marked it
    setTimeout(() => {
      if (!e.defaultPrevented) hit.run();
    }, 0);
  });
}

/** One list of a menu, and the list beside an item that holds more (Open recent). */
function MenuList({ items, x, y, done }: { items: MenuEntry[]; x: number; y: number; done: () => void }) {
  const [sub, setSub] = useState<{ i: number; x: number; y: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ x, y });
  // kept inside the window
  useEffect(() => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    setAt({ x: Math.max(4, Math.min(x, window.innerWidth - r.width - 4)), y: Math.max(4, Math.min(y, window.innerHeight - r.height - 4)) });
  }, [x, y]);
  return (
    <div ref={box} className="ctx win-menu-pop" style={{ left: at.x, top: at.y }} onMouseDown={(e) => e.preventDefault()}>
      {items.map((e, i) => {
        if (e.kind === "line") return <div key={i} className="ctx-line" />;
        if (e.kind === "system") return null;
        if (e.kind === "list")
          return (
            <button
              type="button"
              key={i}
              className={`ctx-item win-menu-more ${sub?.i === i ? "on" : ""}`}
              onPointerEnter={(ev) => {
                const r = ev.currentTarget.getBoundingClientRect();
                setSub({ i, x: r.right + 6, y: r.top - 6 });
              }}
              onClick={(ev) => {
                const r = ev.currentTarget.getBoundingClientRect();
                setSub({ i, x: r.right + 6, y: r.top - 6 });
              }}
            >
              <span>{e.text}</span>
              <kbd>›</kbd>
            </button>
          );
        return (
          <button
            type="button"
            key={i}
            className={`ctx-item ${e.enabled === false ? "off" : ""}`}
            disabled={e.enabled === false}
            onPointerEnter={() => setSub(null)}
            onClick={() => {
              done();
              e.run();
            }}
          >
            <span>{e.text}</span>
            {(e.keys ?? e.shows) && <kbd>{keysLabel(e.keys ?? e.shows ?? "")}</kbd>}
          </button>
        );
      })}
      {sub && items[sub.i]?.kind === "list" && <MenuList items={(items[sub.i] as Extract<MenuEntry, { kind: "list" }>).items} x={sub.x} y={sub.y} done={done} />}
    </div>
  );
}

/** File, Edit and the rest, as words in the bar; on a narrow window, one button that holds them all. */
export function WinMenu() {
  const [open, setOpen] = useState<{ i: number; x: number; y: number } | null>(null);
  useDismiss(!!open, () => setOpen(null), ".win-menu, .win-menu-pop");
  const show = (i: number, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setOpen({ i, x: r.left, y: r.bottom + 1 });
  };
  const groups = open ? drawnMenu() : [];
  const items: MenuEntry[] = open ? groups[open.i]?.items ?? [] : [];
  return (
    <nav className="win-menu" data-name="win-menu">
      {NAMES.map((name, i) => (
        <button
          key={name}
          className={`win-menu-name ${open?.i === i ? "on" : ""}`}
          onClick={(e) => (open?.i === i ? setOpen(null) : show(i, e.currentTarget))}
          onPointerEnter={(e) => open && open.i !== i && show(i, e.currentTarget)}
        >
          {name}
        </button>
      ))}
      {open && <MenuList key={open.i} items={items} x={open.x} y={open.y} done={() => setOpen(null)} />}
    </nav>
  );
}

/** Minimise, maximise or restore, and close, at the right edge of the bar. */
export function WinButtons() {
  const [max, setMax] = useState(false);
  useEffect(() => {
    const w = win();
    const check = () => void w.isMaximized().then(setMax).catch(() => undefined);
    check();
    const stop = w.onResized(check);
    return () => void stop.then((f) => f());
  }, []);
  return (
    <div className="win-buttons" data-name="win-buttons">
      <button className="win-btn" title="Minimise" aria-label="Minimise" onClick={actions.minimize}>
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M0 5.5h10" stroke="currentColor" />
        </svg>
      </button>
      <button className="win-btn" title={max ? "Restore" : "Maximise"} aria-label={max ? "Restore" : "Maximise"} onClick={actions.maximize}>
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" fill="none" stroke="currentColor">
          {max ? <path d="M2.5 2.5V.5h7v7h-2M.5 2.5h7v7h-7z" /> : <rect x=".5" y=".5" width="9" height="9" />}
        </svg>
      </button>
      <button className="win-btn close" title="Close" aria-label="Close" onClick={actions.exit}>
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M.5.5l9 9M9.5.5l-9 9" stroke="currentColor" />
        </svg>
      </button>
    </div>
  );
}

/** Windows: Duet's own title bar, thin, across the very top, like Photoshop's: Duet's mark and the menu on the left, the window buttons on the right, and room between them to drag the window by (#433). */
export function WinTitleBar() {
  return (
    <header className="win-titlebar" data-name="win-titlebar" data-tauri-drag-region>
      <span className="win-titlebar-mark" data-tauri-drag-region>
        <DuetMark />
      </span>
      <WinMenu />
      <span className="win-titlebar-room" data-tauri-drag-region />
      <WinButtons />
    </header>
  );
}
