import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { CUT_GROUPS, CUT_MOVE_NAMES } from "../document/moves";
import { CUT_MOVES } from "../document/types";
import type { CutMoveKind, Doc } from "../document/types";
import { copyCut, getCopiedCut, getPickedCut, pasteCut, putTransition, recentKinds, watchPickedCut } from "./pickedCut";
import { useDismiss } from "./useDismiss";
import { faveOf, useFavourites } from "./favourites";
import { setAssetsChip } from "./assetsFind";
import { setLayout } from "./layout";
import { TransitionControls } from "./TransitionSection";

/** How many of the transitions used last show at the top of the menu, over the families. */
const RECENT = 4;

/**
 * The one menu of a cut, opened from its "+" or badge in Edit or a half of its mark in Motion. One at a time:
 * opening it at another cut moves it there. Named by the clip coming in; y is just under the button that
 * opened it, top just over it.
 */
type Open = { id: string; x: number; y: number; top: number };
let open: Open | null = null;
const watchers = new Set<() => void>();
const tell = () => watchers.forEach((w) => w());

/** Open the menu of the cut before this clip under the button that was clicked, or close it if it is open there. */
export function toggleCutMenu(id: string, button: Element) {
  const r = button.getBoundingClientRect();
  open = open?.id === id ? null : { id, x: r.left + r.width / 2, y: r.bottom + 4, top: r.top - 4 };
  tell();
}

export function closeCutMenu() {
  if (!open) return;
  open = null;
  tell();
}

// the menu belongs to the picked cut: when the cut is let go (Escape, Delete, a click on empty room), it closes
watchPickedCut(() => {
  if (!getPickedCut()) closeCutMenu();
});

const watch = (w: () => void) => {
  watchers.add(w);
  return () => void watchers.delete(w);
};
/** The clip whose cut has its menu open, if any. */
export const getCutMenu = () => open?.id ?? null;
export const useCutMenu = () => useSyncExternalStore(watch, getCutMenu);

/** What opens the menu: clicks on these leave it alone, so a second click on the same one closes it. */
const OPENERS = ".cut-menu, .cut-plus, .cut-badge, .cut-half";

/** The menu itself, on the page over everything: inside the timeline the shade outside the work area lay over it. */
export default function CutMenu({ doc }: { doc: Doc }) {
  const menu = useSyncExternalStore(watch, () => open);
  const [find, setFind] = useState("");
  const card = useRef<HTMLDivElement>(null);
  const [up, setUp] = useState(false);
  const faves = useFavourites();
  useDismiss(!!menu, closeCutMenu, OPENERS);
  // each time the picker opens, its search starts empty
  useEffect(() => setFind(""), [menu?.id]);
  // measured before it is painted, so the card never shows below and then jumps; above when there is no room below
  useLayoutEffect(() => {
    if (!menu || !card.current) return;
    const h = card.current.offsetHeight;
    setUp(menu.y + h > window.innerHeight - 8 && menu.top - h > 8);
  }, [menu, find]);
  const el = menu ? doc.elements[menu.id] : null;
  if (!menu || !el) return null;
  const choose = (kind: CutMoveKind | "cut") => {
    closeCutMenu();
    putTransition(el.id, kind);
  };
  const copied = getCopiedCut();
  const q = find.trim().toLowerCase();
  const fits = (k: CutMoveKind) => CUT_MOVE_NAMES[k].toLowerCase().includes(q);
  const starred = faves.flatMap((f) => CUT_MOVES.filter((k) => fits(k) && faveOf.transition(k) === f));
  // the ones used last on top while nothing is searched, then every family that has a match
  const groups: [string, CutMoveKind[]][] = [
    ...(q ? [] : ([["Recent", recentKinds().slice(0, RECENT)]] as [string, CutMoveKind[]][])),
    ...CUT_GROUPS.map(([g, kinds]): [string, CutMoveKind[]] => [g, kinds.filter(fits)]),
  ].filter(([, kinds]) => kinds.length);
  const row = (kind: CutMoveKind) => (
    <div key={kind} className={`cut-row ${el.cutIn?.kind === kind ? "on" : ""}`} data-name={`cut-choice-${kind}`} onClick={() => choose(kind)}>
      {/* a small picture of the transition, moving: one shot giving way to the next */}
      <span className={`cut-preview cut-preview-${kind}`} aria-hidden="true" />
      {CUT_MOVE_NAMES[kind]}
    </div>
  );
  return createPortal(
    <div
      ref={card}
      className="ctx cut-menu"
      style={up ? { left: Math.max(8, menu.x - 105), bottom: window.innerHeight - menu.top } : { left: Math.max(8, menu.x - 105), top: menu.y }}
      data-name="cut-menu"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <label className="cut-find">
        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="6.5" />
          <path d="M16 16l4 4" />
        </svg>
        <input autoFocus placeholder="Find a transition" value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
      </label>
      {starred.length > 0 && (
        <>
          <div className="cut-list-title">Favourites</div>
          <div className="cut-list" data-name="cut-favourites">
            {starred.map(row)}
          </div>
        </>
      )}
      <div className="cut-list-title">
        Transitions
        <button
          type="button"
          className="cut-all"
          data-name="cut-all"
          title="See every transition in Assets"
          onClick={() => {
            closeCutMenu();
            setAssetsChip("transitions");
            setLayout({ leftTab: "assets", leftHidden: false });
          }}
        >
          All ›
        </button>
      </div>
      <div className="cut-list">
        {groups.map(([g, kinds]) => (
          <div key={g} data-name={`cut-group-${g.toLowerCase()}`}>
            <div className="cut-group-title">{g}</div>
            {kinds.map(row)}
          </div>
        ))}
        {!groups.length && <div className="cut-none">No transition is called that.</div>}
      </div>
      {el.cutIn && (
        <div className="cut-length" data-name="cut-length">
          <TransitionControls el={el} />
        </div>
      )}
      {(el.cutIn || copied) && <div className="ctx-line" />}
      {el.cutIn && (
        <div
          className="ctx-item"
          data-name="cut-copy"
          onClick={() => {
            copyCut(el.id);
            closeCutMenu();
          }}
        >
          Copy transition<kbd>⌘C</kbd>
        </div>
      )}
      {copied && (
        <div
          className="ctx-item"
          data-name="cut-paste"
          onClick={() => {
            closeCutMenu();
            pasteCut(el.id);
          }}
        >
          Paste {CUT_MOVE_NAMES[copied.kind]}, {copied.seconds} s<kbd>⌘V</kbd>
        </div>
      )}
      {el.cutIn && (
        <div className="ctx-item" data-name="cut-remove" onClick={() => choose("cut")}>
          Remove transition<kbd>Delete</kbd>
        </div>
      )}
    </div>,
    document.body,
  );
}
