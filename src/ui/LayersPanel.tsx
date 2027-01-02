import { lengthText } from "../canvas/render";
import AssetsPanel from "./AssetsPanel";
import CaptionsPanel from "./CaptionLooks";
import WordsPanel from "./WordsPanel";
import ClipsPanel from "./ClipsPanel";
import { setLayout, useLayout } from "./layout";
import { FoldButton } from "./PanelStrip";
import Icon, { type IconName } from "./Icons";
import { useEffect, useRef, useState } from "react";
import { ancestors, descendants, topLevelOnly } from "../document/geometry";
import { isSound } from "../document/types";
import type { Doc, El } from "../document/types";
import { currentDoc, dispatch, getState, select, useStore } from "../state/store";
import { boardsOf, openBoard } from "../document/boards";
import { newId } from "../commands";
import { LAYER_DRAG, layerPictures, setDraggedFootage } from "../video/media";
import { ask } from "./dialog";
import { boardMenu, rightClick, selectionMenu } from "./popMenus";
import SidePanel from "./SidePanel";
import { keyWords } from "./shortcuts";

export type LeftTab = "clips" | "captions" | "words" | "layers" | "assets" | "components";
/** The left panel's tabs, the same in every space: Video adds what a video is made from and what is said in it. */
export const ALL_TABS: { key: LeftTab; name: string; icon: IconName }[] = [
  { key: "layers", name: "Layers", icon: "layers" },
  { key: "assets", name: "Library", icon: "library" },
  // what this design is built from, apart from what is ready-made: "Library is library" (#529)
  { key: "components", name: "Components", icon: "assets" },
];
/** In Video: what it is made from, what is inside the open scene, what can be dropped in, then what is said (#523). */
export const VIDEO_TABS: typeof ALL_TABS = [
  { key: "clips", name: "Media", icon: "media" },
  ...ALL_TABS,
  { key: "words", name: "Words", icon: "words" },
  { key: "captions", name: "Captions", icon: "captions" },
];

/** The tabs for this space, open or folded into a strip: one list, so both read the same. */
export const leftTabs = (video: boolean) => (video ? VIDEO_TABS : ALL_TABS);

/** The tab shown: a video opens on its clips; Media, Captions and Words are only there in Video. */
export const shownTab = (leftTab: LeftTab | null | undefined, video: boolean): LeftTab =>
  (leftTab === "clips" || leftTab === "captions" || leftTab === "words") && !video ? "layers" : leftTab ?? (video ? "clips" : "layers");

/** Where the boards sit in Layers: on top in Design, at the foot of the panel in Video, so the scenes come first (#524). */
export const boardsPlace = (video: boolean): "top" | "bottom" => (video ? "bottom" : "top");

/**
 * The boards in this file, on top of the layers (below them in Video): separate canvases, like New design, Old website and Ideas.
 * Click one to open it, double click to rename, drag to reorder, right click for more. Drop layers on a board to move them there.
 */
function Boards({ doc, dragging, onDropped, below }: { doc: Doc; dragging: React.MutableRefObject<string[]>; onDropped: () => void; below?: boolean }) {
  const boards = boardsOf(doc);
  const open = openBoard(doc);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  // a board being dragged to a new place in the list, and where it would land
  const moving = useRef<string | null>(null);
  const [gap, setGap] = useState<{ id: string; after: boolean } | null>(null);

  const rename = (id: string, value: string) => {
    setRenaming(null);
    const name = value.trim();
    const b = boards.find((x) => x.id === id);
    if (!name || !b || name === b.name) return;
    // a file with one canvas becomes boards when its board is named
    if (!doc.boards?.length) return;
    dispatch("rename_board", { id, name });
  };
  const remove = async (id: string) => {
    const b = boards.find((x) => x.id === id);
    if (!b) return;
    const things = b.rootIds.length;
    if (things && !(await ask(`Delete the board "${b.name}" and the ${things === 1 ? "thing" : `${things} things`} on it? Undo brings it back.`, { title: "Delete board", okLabel: "Delete", cancelLabel: "Keep" }))) return;
    dispatch("delete_board", { id });
  };

  return (
    <div className={`boards ${below ? "below" : ""}`}>
      <div className="boards-head">
        <span>Boards</span>
        <button className="boards-add" title="New board" onClick={() => dispatch("add_board", { id: newId("board") })}>
          <Icon name="plus" size={13} />
        </button>
      </div>
      {boards.map((b) => (
        <div
          key={b.id}
          className={`row board-row ${b.id === open ? "sel" : ""} ${over === b.id ? "drop-inside" : ""} ${gap?.id === b.id ? (gap.after ? "drop-after" : "drop-before") : ""}`}
          draggable={!!doc.boards?.length && renaming !== b.id}
          onDragStart={(e) => {
            moving.current = b.id;
            e.dataTransfer.effectAllowed = "move";
          }}
          onDragEnd={() => ((moving.current = null), setGap(null))}
          title={b.id === open ? undefined : "Open this board. Drop layers here to move them to it."}
          onClick={() => b.id !== open && dispatch("open_board", { id: b.id })}
          onDoubleClick={() => doc.boards?.length && setRenaming(b.id)}
          onContextMenu={(e) => {
            if (doc.boards?.length) rightClick(e, boardMenu(b.id, boards.indexOf(b), boards.length, () => setRenaming(b.id), () => void remove(b.id)));
          }}
          onDragOver={(e) => {
            if (moving.current) {
              e.preventDefault();
              const r = e.currentTarget.getBoundingClientRect();
              setGap({ id: b.id, after: e.clientY > r.top + r.height / 2 });
              return;
            }
            if (b.id === open || !dragging.current.length) return;
            e.preventDefault();
            setOver(b.id);
          }}
          onDragLeave={() => (setOver(null), setGap(null))}
          onDrop={(e) => {
            e.preventDefault();
            setOver(null);
            if (moving.current) {
              const from = boards.findIndex((x) => x.id === moving.current);
              const at = boards.findIndex((x) => x.id === b.id) + (gap?.id === b.id && gap.after ? 1 : 0);
              const id = moving.current;
              moving.current = null;
              setGap(null);
              dispatch("move_board", { id, toIndex: at > from ? at - 1 : at });
              return;
            }
            if (b.id === open || !dragging.current.length) return;
            dispatch("move_to_board", { ids: dragging.current, board: b.id });
            select([]);
            onDropped();
          }}
        >
          <Icon name="grid" size={13} className="ico" />
          {renaming === b.id ? (
            <input
              className="rename"
              autoFocus
              defaultValue={b.name}
              onFocus={(e) => e.currentTarget.select()}
              onBlur={(e) => rename(b.id, e.currentTarget.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") setRenaming(null);
              }}
            />
          ) : (
            <span className="name">{b.name}</span>
          )}
          <span className="board-count">{b.rootIds.length || ""}</span>
        </div>
      ))}
    </div>
  );
}

/** Which parent IDs are currently folded and need to be unfolded for this selection. */
export function idsToUnfoldForSelection(
  doc: Doc,
  selection: readonly string[],
  folded?: ReadonlySet<string>,
): Set<string> {
  const out = new Set<string>();
  for (const id of selection) {
    for (const a of ancestors(doc, id)) {
      if (!folded || folded.has(a)) {
        out.add(a);
      }
    }
  }
  return out;
}

/** Fold or unfold an element, optionally including all its descendants (e.g. Option click). */
export function toggleFold(
  folded: ReadonlySet<string>,
  id: string,
  deep: boolean,
  doc: Doc,
): Set<string> {
  const next = new Set(folded);
  const isFolded = folded.has(id);
  const targets = deep ? [id, ...descendants(doc, id)] : [id];

  if (isFolded) {
    for (const t of targets) next.delete(t);
  } else {
    for (const t of targets) {
      if ((doc.elements[t]?.childIds.length ?? 0) > 0) {
        next.add(t);
      }
    }
  }
  return next;
}

/** Every row in the order the list shows it, front first, leaving out what sits inside a folded one. */
export function rowsInOrder(doc: Doc, folded: ReadonlySet<string>): string[] {
  const out: string[] = [];
  const walk = (ids: string[]) => {
    for (const id of [...ids].reverse()) {
      const el = doc.elements[id];
      if (!el) continue;
      out.push(id);
      if (!folded.has(id)) walk(el.childIds);
    }
  };
  walk(doc.rootIds);
  return out;
}

/** The rows from the one clicked before to this one, both included. */
export function rowsBetween(order: string[], from: string | null, to: string): string[] {
  const a = from ? order.indexOf(from) : -1;
  const b = order.indexOf(to);
  if (a < 0 || b < 0) return [to];
  return order.slice(Math.min(a, b), Math.max(a, b) + 1);
}

/** The row a Shift click counts from: the last one clicked without Shift. */
let anchor: string | null = null;

type Zone = "before" | "after" | "inside";
interface Drop {
  id: string | null; // null means the empty space at the bottom of the list
  zone: Zone;
}

function LayerIcon({ el }: { el: El }) {
  const type = el.type;
  const name = el.component ? "component" : isSound(el) ? "sound" : type === "instance" ? "instance" : type === "text" ? "text" : type === "group" ? (el.mask ? "mask" : "group") : type === "image" ? "image" : type === "path" ? "pen" : type === "video" ? "film" : type === "frame" ? (el.duration > 0 ? "scene" : "frame") : type === "ellipse" ? "ellipse" : "rect";
  return <Icon name={name} size={14} className="ico" />;
}

interface DndProps {
  drop: Drop | null;
  setDrop: (d: Drop | null) => void;
  onStart: (id: string) => void;
  onDropOn: (d: Drop) => void;
  canDrop: (targetId: string) => boolean;
}

interface RowProps {
  doc: Doc;
  id: string;
  depth: number;
  dnd: DndProps;
  folded: ReadonlySet<string>;
  onToggleFold: (id: string, deep: boolean) => void;
}

function Row({ doc, id, depth, dnd, folded, onToggleFold }: RowProps) {
  const el = doc.elements[id];
  const selection = useStore((s) => s.selection);
  const [renaming, setRenaming] = useState(false);
  if (!el) return null;
  const selected = selection.includes(id);
  const over = dnd.drop?.id === id ? dnd.drop.zone : null;
  const hasChildren = el.childIds.length > 0;
  const isFolded = folded.has(id);

  const commitName = (value: string) => {
    setRenaming(false);
    const name = value.trim();
    if (name && name !== el.name) dispatch("set_props", { ids: [id], props: { name }, label: "Rename" });
  };

  const zoneFor = (e: React.DragEvent<HTMLDivElement>): Zone => {
    const r = e.currentTarget.getBoundingClientRect();
    const t = (e.clientY - r.top) / r.height;
    if (el.type === "frame") return t < 0.25 ? "before" : t > 0.75 ? "after" : "inside";
    return t < 0.5 ? "before" : "after";
  };

  return (
    <>
      <div
        className={`row ${selected ? "sel" : ""} ${el.hidden ? "is-hidden" : ""} ${over ? `drop-${over}` : ""}`}
        style={{ paddingLeft: 8 + depth * 14 }}
        draggable={!renaming}
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = "copyMove";
          e.dataTransfer.setData("text/plain", id);
          dnd.onStart(id);
          // pictures can also be let go on the timeline, where they become clips
          const picked = getState().selection.includes(id) ? getState().selection : [id];
          const pictures = layerPictures(picked);
          if (pictures.length) {
            e.dataTransfer.setData(LAYER_DRAG, JSON.stringify(picked));
            setDraggedFootage(pictures);
          }
        }}
        onDragOver={(e) => {
          if (!dnd.canDrop(id)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          const zone = zoneFor(e);
          if (dnd.drop?.id !== id || dnd.drop.zone !== zone) dnd.setDrop({ id, zone });
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          dnd.onDropOn({ id, zone: zoneFor(e) });
        }}
        onClick={(e) => {
          // Cmd adds or takes away one, Shift picks every row from the last one clicked to this one
          if (e.metaKey || e.ctrlKey) {
            anchor = id;
            select(selected ? selection.filter((i) => i !== id) : [...selection, id]);
          } else if (e.shiftKey) select(rowsBetween(rowsInOrder(doc, folded), anchor, id));
          else {
            anchor = id;
            select([id]);
            window.dispatchEvent(new CustomEvent("duet:reveal", { detail: [id] }));
          }
        }}
        onDoubleClick={() => setRenaming(true)}
        onContextMenu={(e) => {
          if (!selected) select([id]);
          rightClick(e, selectionMenu());
        }}
      >
        {hasChildren ? (
          <span
            className={`fold-arrow ${isFolded ? "folded" : ""}`}
            title={isFolded ? "Unfold" : "Fold"}
            draggable={false}
            onDragStart={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onToggleFold(id, e.altKey);
            }}
          >
            <Icon name="arrow" size={12} />
          </span>
        ) : (
          <span className="fold-arrow-gap" />
        )}
        <LayerIcon el={el} />
        {renaming ? (
          <input
            className="rename"
            autoFocus
            defaultValue={el.name}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={(e) => commitName(e.currentTarget.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") setRenaming(false);
            }}
          />
        ) : (
          <span className="name">
            {el.name}
            {el.duration > 0 && (
              <i className="scene-mark" title="A scene: this frame plays">
                ▶ {lengthText(el.duration)}
              </i>
            )}
          </span>
        )}
        <span
          className={`lockbtn eyebtn ${el.hidden ? "on" : ""}`}
          title={el.hidden ? "Show" : "Hide, so it is not drawn, picked or exported"}
          onClick={(e) => {
            e.stopPropagation();
            dispatch("set_props", { ids: [id], props: { hidden: !el.hidden }, label: el.hidden ? "Show" : "Hide" });
          }}
        >
          <Icon name={el.hidden ? "eye-off" : "eye"} size={13} />
        </span>
        <span
          className={`lockbtn ${el.locked ? "on" : ""}`}
          title={el.locked ? "Unlock" : `Lock, so it cannot be picked on the canvas (${keyWords("Shift Cmd L")})`}
          onClick={(e) => {
            e.stopPropagation();
            dispatch("set_props", { ids: [id], props: { locked: !el.locked }, label: el.locked ? "Unlock" : "Lock" });
          }}
        >
          <Icon name={el.locked ? "lock" : "unlock"} size={13} />
        </span>
      </div>
      {!isFolded &&
        [...el.childIds].reverse().map((c) => (
          <Row
            key={c}
            doc={doc}
            id={c}
            depth={depth + 1}
            dnd={dnd}
            folded={folded}
            onToggleFold={onToggleFold}
          />
        ))}
    </>
  );
}

export default function LayersPanel() {
  useStore((s) => s.timeline[s.cursor]);
  useStore((s) => s.transientDoc);
  const selection = useStore((s) => s.selection);
  const doc = currentDoc();
  const [drop, setDrop] = useState<Drop | null>(null);
  const video = useLayout((d) => d.mode === "motion");
  const leftTab = useLayout((d) => d.leftTab);
  const swapped = useLayout((d) => d.swapped);
  // a video opens on its clips; Clips is only there in Video. The tab is kept in the layout so the folded strip can pick it too.
  const tab = shownTab(leftTab, video);
  const setTab = (t: LeftTab) => setLayout({ leftTab: t });
  // only when the kind of work changes after the panel is open: opening it from the strip on Assets must stay on Assets
  const lastVideo = useRef(video);
  useEffect(() => {
    if (lastVideo.current === video) return;
    lastVideo.current = video;
    setLayout({ leftTab: null });
  }, [video]);
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  const dragging = useRef<string[]>([]);

  useEffect(() => {
    if (selection.length === 0) return;
    setFolded((prev) => {
      const toUnfold = idsToUnfoldForSelection(doc, selection, prev);
      if (toUnfold.size === 0) return prev;
      const next = new Set(prev);
      for (const id of toUnfold) next.delete(id);
      return next;
    });
  }, [selection, doc]);

  const onToggleFold = (id: string, deep: boolean) => {
    setFolded((prev) => toggleFold(prev, id, deep, doc));
  };

  const end = () => {
    dragging.current = [];
    setDrop(null);
  };

  /** Where would things land? Translate a visual drop target into a parent and a position. */
  const apply = (d: Drop) => {
    const ids = dragging.current;
    end();
    if (ids.length === 0) return;
    let parentId: string | null = null;
    let index: number | undefined;
    let label = "Reorder layers";

    if (d.id === null) {
      parentId = null; // bottom of the list: back to the page, in front
    } else {
      const target = doc.elements[d.id];
      if (d.zone === "inside" && target.type === "frame") {
        parentId = target.id;
        label = `Move into ${target.name}`;
      } else {
        parentId = target.parentId;
        const siblings = parentId ? doc.elements[parentId].childIds : doc.rootIds;
        const at = siblings.indexOf(target.id);
        // The list is shown front to back, so "above" a row means later in the array.
        index = d.zone === "before" ? at + 1 : at;
        label = parentId ? `Move into ${doc.elements[parentId].name}` : "Move out of frame";
        if (ids.every((i) => (doc.elements[i].parentId ?? null) === parentId)) label = "Reorder layers";
      }
    }
    dispatch("reparent_elements", { ids, parentId, index, label });
  };

  const dnd: DndProps = {
    drop,
    setDrop,
    onStart: (id) => {
      const selection = getState().selection;
      // Dragging a selected layer drags the whole selection, keeping its stacking order.
      if (selection.includes(id)) {
        const picked = new Set(topLevelOnly(currentDoc(), selection));
        const order: string[] = [];
        const walk = (ids: string[]) =>
          ids.forEach((i) => {
            if (picked.has(i)) order.push(i);
            walk(currentDoc().elements[i]?.childIds ?? []);
          });
        walk(currentDoc().rootIds);
        dragging.current = order;
      } else {
        dragging.current = [id];
      }
    },
    onDropOn: apply,
    canDrop: (targetId) => {
      const ids = dragging.current;
      if (ids.length === 0) return false;
      return !ids.some((i) => i === targetId || descendants(doc, i).includes(targetId));
    },
  };

  return (
    <SidePanel
      side="left"
      className={tab === "words" && video ? "words-tab" : undefined}
      // the Words tab scrolls its own list, under its title
      // the Library and Components scroll their tree and what is picked each on their own (#529)
      scrolls={!((tab === "words" && video) || tab === "assets" || tab === "components")}
      // in Video the boards stay at the foot of the panel, however few layers there are (#524)
      bottom={tab === "layers" && boardsPlace(video) === "bottom" ? <Boards doc={doc} dragging={dragging} onDropped={end} below /> : undefined}
      top={
        // the tabs and the hint stay put while the list under them scrolls
        <div>
      <div className="tabs">
        {leftTabs(video).map((t) => (
          <button key={t.key} type="button" className={`tab ${tab === t.key ? "on" : ""}`} data-name={`tab-${t.name.toLowerCase()}`} aria-pressed={tab === t.key} onClick={() => setTab(t.key)}>
            <Icon name={t.icon} size={18} />
            <span>{t.name}</span>
          </button>
        ))}
        <FoldButton side={swapped ? "r" : "l"} folding title="Put the layers panel away" onClick={() => setLayout({ leftHidden: true })} />
      </div>
      {tab === "layers" && boardsPlace(video) === "top" && <Boards doc={doc} dragging={dragging} onDropped={end} />}
      {tab === "layers" && <div className="tip-line">Click a layer to find it. {keyWords("Cmd")} click to zoom to it.</div>}
        </div>
      }
    >
      {tab === "assets" && <AssetsPanel panel="library" />}
      {tab === "components" && <AssetsPanel panel="components" />}
      {tab === "clips" && video && <ClipsPanel />}
      {tab === "captions" && video && <CaptionsPanel />}
      {tab === "words" && video && <WordsPanel />}
      <div
        className="layers"
        hidden={tab !== "layers"}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrop(null);
        }}
        onDragEnd={end}
      >
        {doc.rootIds.length === 0 && <div className="empty">Nothing here yet.</div>}
        {[...doc.rootIds].reverse().map((id) => (
          <Row
            key={id}
            doc={doc}
            id={id}
            depth={0}
            dnd={dnd}
            folded={folded}
            onToggleFold={onToggleFold}
          />
        ))}
        <div
          className={`tail ${drop?.id === null && drop ? "drop-end" : ""}`}
          onDragOver={(e) => {
            if (dragging.current.length === 0) return;
            e.preventDefault();
            setDrop({ id: null, zone: "after" });
          }}
          onDrop={(e) => {
            e.preventDefault();
            apply({ id: null, zone: "after" });
          }}
        />
      </div>
    </SidePanel>
  );
}
