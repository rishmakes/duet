import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { convertFileSrc } from "@tauri-apps/api/core";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import Icon from "./Icons";
import type { IconName } from "./Icons";
import { lengthText } from "../canvas/render";
import { droppedPaths } from "../canvas/CanvasView";
import { newId } from "../commands";
import { inside as within, usedFiles } from "../commands/media";
import type { Doc, MediaItem } from "../document/types";
import { currentDoc, dispatch, getState, select, useStore } from "../state/store";
import { drawLoudness, peaksOf, stripOf } from "../video/faces";
import { openScene as openOnTimeline } from "../video/play";
import { keepDropped } from "../video/scene";
import { CLIP_DRAG, lengthOf, mediaFrom, mediaKind, pickFolderIntoClips, pickIntoClips, placeFromClips, PICTURE_SECONDS, setDraggedFootage } from "../video/media";
import type { ToPlace } from "../video/media";
import { useDismiss } from "./useDismiss";
import { MAC } from "./shortcuts";
import { noPicks, pick, type PickAct } from "./mediaPick";

/** One thing in Media: a scene of this video, a clip, a sound, a picture, or a folder. */
export type Entry = Omit<MediaItem, "kind"> & { kind: MediaItem["kind"] | "scene" };

type Show = "all" | "scene" | "video" | "sound" | "image";
const SHOWS: [Show, string, IconName][] = [
  ["all", "Everything", "list"],
  ["scene", "Scenes", "scene"],
  ["video", "Video", "film"],
  ["sound", "Sound", "sound"],
  ["image", "Pictures", "image"],
];
const ICON: Record<Entry["kind"], IconName> = { scene: "scene", video: "film", sound: "sound", image: "image", folder: "folder" };

/** The type an item being moved inside Media carries. */
const MOVE = "application/x-duet-clips-move";

const SCENE = "scene:";
const isScene = (m: Entry) => m.kind === "scene";
/** Kept in Media, so it can be moved and removed here; scenes are made and removed on the timeline. */
const isKept = (m: Entry) => !isScene(m);
/** The key that renames what is picked, as each system's file browser does: Enter on a Mac, F2 on Windows. */
export const isRenameKey = (key: string, mac: boolean) => key === (mac ? "Enter" : "F2");

/** Everything Media lists: the scenes of this video first, then the footage. Media keeps all the footage the video plays (#378). */
export function entriesOf(doc: Doc): Entry[] {
  const kept = doc.media ?? [];
  const scenes: Entry[] = doc.rootIds
    .map((id) => doc.elements[id])
    .filter((e) => e && e.type === "frame" && e.duration > 0)
    .map((e) => ({ id: SCENE + e.id, name: e.name, kind: "scene", length: e.duration }));
  return [...scenes, ...kept];
}

/** What shows: each thing that matches, and every folder on the way to one. Folders and order are never changed. */
export function shown(media: Entry[], show: Show, find: string): Set<string> {
  const words = find.trim().toLowerCase();
  const byId = new Map(media.map((m) => [m.id, m]));
  const out = new Set<string>();
  const filtering = show !== "all" || !!words;
  for (const m of media) {
    if (m.kind === "folder") {
      if (!filtering) out.add(m.id);
      else if (words && show === "all" && m.name.toLowerCase().includes(words)) out.add(m.id);
      continue;
    }
    if (show !== "all" && m.kind !== show) continue;
    if (words && !m.name.toLowerCase().includes(words)) continue;
    out.add(m.id);
    for (let f = m.folderId; f && !out.has(f); f = byId.get(f)?.folderId) out.add(f);
  }
  return out;
}

/** A copy with the id switched in or out. Never changes the set it is given. */
const toggled = (set: Set<string>, id: string) => (set.has(id) ? without(set, id) : new Set([...set, id]));
const without = (set: Set<string>, id: string) => new Set([...set].filter((x) => x !== id));

type View = "list" | "grid";
const VIEW_KEY = "duet.media.view";
export const savedView = (): View => {
  try {
    // the clips show as tiles, three across, unless the designer picked the list
    return localStorage.getItem(VIEW_KEY) === "list" ? "list" : "grid";
  } catch {
    return "grid";
  }
};

export type TilePreview =
  | { kind: "image"; url: string }
  | { kind: "video"; src: string }
  | { kind: "sound"; src: string }
  | null;

const fileUrl = (src: string) =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window ? convertFileSrc(src) : src;

/** What a grid tile previews before falling back to its kind icon: a picture's own file, a video's strip first frame, or a sound's loudness bars. */
export function tilePreviewOf(m: Pick<Entry, "kind" | "src">): TilePreview {
  if (!m.src) return null;
  if (m.kind === "image") return { kind: "image", url: fileUrl(m.src) };
  if (m.kind === "video") return { kind: "video", src: m.src };
  if (m.kind === "sound") return { kind: "sound", src: m.src };
  return null;
}

/** Real preview inside a Media grid tile, keeping the kind icon visible until the preview is ready (or if it fails). */
function TilePreviewFace({ item }: { item: Entry }) {
  const preview = tilePreviewOf(item);
  const imgRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const key = preview ? `${preview.kind}:${"url" in preview ? preview.url : preview.src}` : "";

  useEffect(() => {
    setReady(false);
    setFailed(false);
    if (!preview) return;
    if (preview.kind === "image") {
      if (imgRef.current?.complete && imgRef.current.naturalWidth > 0) setReady(true);
      return;
    }
    let live = true;
    if (preview.kind === "video") {
      void stripOf(preview.src).then((s) => {
        if (!live || !s) return;
        const img = new Image();
        img.onload = () => {
          const c = canvasRef.current;
          const g = c?.getContext("2d");
          if (!live || !c || !g) return;
          c.width = s.width;
          c.height = s.height;
          g.drawImage(img, 0, 0, s.width, s.height, 0, 0, s.width, s.height);
          setReady(true);
        };
        img.onerror = () => live && setFailed(true);
        img.src = convertFileSrc(s.path);
      });
    } else if (preview.kind === "sound") {
      void peaksOf(preview.src).then((loud) => {
        const c = canvasRef.current;
        const g = c?.getContext("2d");
        if (!live || !c || !g || !loud || !loud.length) return;
        const w = 96;
        const h = 60;
        c.width = w;
        c.height = h;
        g.clearRect(0, 0, w, h);
        const band = h - 10;
        g.fillStyle = getComputedStyle(c).color || "#e5a93c";
        // the whole file across the tile
        drawLoudness(g, loud, w, h / 2, band, (x) => {
          const a = Math.floor((x * loud.length) / w);
          return [a, Math.max(a + 1, Math.floor(((x + 1) * loud.length) / w))];
        });
        setReady(true);
      });
    }
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const showImg = preview?.kind === "image" && !failed;
  const showCanvas = (preview?.kind === "video" || preview?.kind === "sound") && !failed;

  return (
    <>
      {!ready && <Icon name={ICON[item.kind]} size={22} />}
      {showImg && (
        <img
          ref={imgRef}
          className={`media-tile-preview ${ready ? "ready" : ""}`}
          src={preview.url}
          alt=""
          loading="lazy"
          draggable={false}
          onLoad={() => setReady(true)}
          onError={() => {
            setReady(false);
            setFailed(true);
          }}
        />
      )}
      {showCanvas && (
        <canvas
          ref={canvasRef}
          className={`media-tile-preview ${preview.kind === "sound" ? "wave" : ""} ${ready ? "ready" : ""}`}
          aria-hidden
        />
      )}
    </>
  );
}

/**
 * Media: the scenes of this video, and the clips, sounds and pictures it is made from, in folders you keep.
 * As a list, folders open in place. As a grid, double-click a folder to go inside it, and Back to come out.
 */
export default function ClipsPanel() {
  useStore((s) => s.timeline[s.cursor]);
  const openScene = useStore((s) => s.clock.scene);
  const doc = currentDoc();
  const media = useMemo(() => entriesOf(doc), [doc]);
  const [show, setShow] = useState<Show>("all");
  const [find, setFind] = useState("");
  const [view, setViewState] = useState<View>(savedView);
  const [at, setAt] = useState<string | null>(null);
  const [shut, setShut] = useState<Set<string>>(() => new Set());
  const [renaming, setRenaming] = useState<string | null>(null);
  // what is picked in Media: its own selection, apart from the canvas. The rules live in mediaPick.ts.
  const [picks, setPicks] = useState(noPicks);
  // the order things show in, for Shift-click and Cmd-A
  const order_ = useRef<string[]>([]);
  const act = (a: PickAct) => setPicks((s) => pick(s, a, order_.current));
  const picked = useMemo(() => new Set(picks.ids), [picks.ids]);
  const several = picks.ids.length > 1;
  // the box to tick answers its own press, before the row can start a drag
  const tickPress = (id: string) => ({
    draggable: false,
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      act({ type: "tick", id });
    },
    onClick: (e: React.MouseEvent) => e.stopPropagation(),
    onDoubleClick: (e: React.MouseEvent) => e.stopPropagation(),
  });
  const [over, setOver] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [showMenu, setShowMenu] = useState<{ x: number; y: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  /** Footage the video plays, asked about before it goes: how many clips would leave the timeline with it. */
  const [ask, setAsk] = useState<{ ids: string[]; clips: number } | null>(null);
  const used = useMemo(() => usedFiles(doc), [doc]);
  /** How many clips on the timeline play what these take out of Media, folders counted with what is in them. */
  const clipsUsing = (ids: string[]) => {
    const kept = doc.media ?? [];
    const gone = new Set(ids);
    for (const id of ids) for (const i of within(kept, id)) gone.add(i);
    const held = new Set(kept.filter((m) => !gone.has(m.id)).map((m) => m.src));
    const files = new Set(kept.filter((m) => gone.has(m.id) && m.src && !held.has(m.src)).map((m) => m.src!));
    return [...files].reduce((n, f) => n + (used.get(f) ?? 0), 0);
  };
  /** Take out of Media; footage the video still plays is asked about first. */
  const remove = (ids: string[]) => {
    const clips = clipsUsing(ids);
    if (clips) setAsk({ ids, clips });
    else dispatch("remove_media", { ids });
  };
  /** A small mark on footage the video plays, so it shows before anything is removed. */
  const inVideo = (m: Entry) => {
    const n = m.kind !== "folder" && "src" in m && m.src ? (used.get(m.src) ?? 0) : 0;
    return n ? <span className="media-used" data-name="media-used" title={n === 1 ? "In your video once" : `In your video ${n} times`} /> : null;
  };
  const [, redraw] = useState(0);
  useDismiss(!!menu, () => setMenu(null), ".ctx");
  useDismiss(!!showMenu, () => setShowMenu(null), ".ctx");

  const setView = (v: View) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      // only a convenience
    }
  };

  const byId = useMemo(() => new Map(media.map((m) => [m.id, m])), [media]);
  const visible = useMemo(() => shown(media, show, find), [media, show, find]);
  const filtering = show !== "all" || !!find.trim();
  // the folder the grid is inside; gone if the folder was removed
  const inside = at && byId.get(at)?.kind === "folder" ? at : null;

  const bring = async (e: React.DragEvent, into?: string) => {
    const files = Array.from(e.dataTransfer.files);
    let paths = droppedPaths(e.dataTransfer);
    // the system did not say where the files are: keep a copy beside the projects, as the timeline does
    if (!paths.length && files.length) paths = await keepDropped(files.filter((f) => mediaKind(f.name)));
    const items = await mediaFrom(paths, into);
    if (items.length) dispatch("add_media", { items });
    else if (paths.length || files.length) setNote("Media holds video, sound and pictures. Those files are none of these.");
  };

  const onDropHere = (e: React.DragEvent, into: string | null) => {
    setOver(null);
    const moving = e.dataTransfer.getData(MOVE);
    if (moving) {
      e.preventDefault();
      e.stopPropagation();
      const m = byId.get(moving);
      if (!m || isScene(m)) return;
      dispatch("move_media", { ids: [moving], folderId: into });
      if (into) setShut((s) => without(s, into));
      return;
    }
    if (!Array.from(e.dataTransfer.types).includes("Files")) return;
    e.preventDefault();
    e.stopPropagation();
    void bring(e, into ?? undefined);
  };

  const canTake = (e: React.DragEvent) => Array.from(e.dataTransfer.types).some((t) => t === "Files" || t === MOVE);

  /**
   * What goes onto the timeline for a drag or the menu on one thing: everything picked if it is picked, else
   * just it. In Media's order; a folder brings everything inside it, folders inside it too. Scenes stay out.
   */
  const footageFor = (m: Entry): ToPlace[] => {
    const ids = picked.has(m.id) ? picks.ids : [m.id];
    const out: ToPlace[] = [];
    const seen = new Set<string>();
    const take = (e: Entry) => {
      if (e.kind === "folder") for (const c of order(media.filter((x) => x.folderId === e.id))) take(c);
      else if (e.src && !isScene(e) && !seen.has(e.src)) {
        seen.add(e.src);
        const kind = e.kind as MediaItem["kind"];
        const seconds = kind === "image" ? PICTURE_SECONDS : (lengthOf({ ...e, kind }, () => {}) ?? 0);
        out.push({ src: e.src, kind, name: e.name, seconds });
      }
    };
    const walk = (folderId: string | undefined) => {
      for (const e of order(media.filter((x) => x.folderId === folderId))) {
        if (ids.includes(e.id)) take(e);
        else if (e.kind === "folder") walk(e.id);
      }
    };
    walk(undefined);
    return out;
  };

  // at the playhead of the scene that is open
  const toTimeline = async (m: Entry) => {
    const { scene, t } = getState().clock;
    const list = footageFor(m);
    if (!scene || !list.length) return setNote("Open a scene first, then add clips to its timeline.");
    const problems = await placeFromClips(scene, list, t);
    if (problems.length) setNote(problems.join(" "));
  };

  const rename = (m: Entry, value: string) => {
    setRenaming(null);
    if (isScene(m)) {
      const name = value.trim();
      if (name) dispatch("set_props", { ids: [m.id.slice(SCENE.length)], props: { name }, label: "Rename scene" });
    } else dispatch("rename_media", { id: m.id, name: value });
  };

  const openSceneOf = (m: Entry) => {
    const id = m.id.slice(SCENE.length);
    select([id]);
    openOnTimeline(id);
  };

  /** What a click, a double-click and a drag do on one thing. */
  const handlers = (m: Entry) => {
    const folder = m.kind === "folder";
    return {
      draggable: renaming !== m.id && !isScene(m),
      onDragStart: (e: React.DragEvent) => {
        act({ type: "drag", id: m.id });
        e.dataTransfer.setData(MOVE, m.id);
        const list = footageFor(m);
        setDraggedFootage(list);
        if (list.length) e.dataTransfer.setData(CLIP_DRAG, JSON.stringify(list));
        e.dataTransfer.effectAllowed = "copyMove";
      },
      onDragOver: (e: React.DragEvent) => {
        if (!folder || !canTake(e)) return;
        e.preventDefault();
        e.stopPropagation();
        setOver(m.id);
      },
      onDragLeave: () => setOver((o) => (o === m.id ? null : o)),
      onDrop: (e: React.DragEvent) => folder && onDropHere(e, m.id),
      // the press picks, so a press that turns into a drag drags what is picked
      onPointerDown: (e: React.PointerEvent) => {
        if (e.button !== 0 || renaming === m.id) return;
        act({ type: "press", id: m.id, shift: e.shiftKey, toggle: e.metaKey || e.ctrlKey });
      },
      onDragEnd: () => (act({ type: "dragEnd" }), setOver(null), setDraggedFootage([])),
      onClick: (e: React.MouseEvent) => {
        if (renaming === m.id) return;
        act({ type: "click", id: m.id });
        if (e.shiftKey || e.metaKey || e.ctrlKey) return;
        if (isScene(m)) openSceneOf(m);
        else if (folder && view === "list") setShut((s) => toggled(s, m.id));
      },
      onDoubleClick: () => {
        if (folder && view === "grid") return (setAt(m.id), setFind(""));
      },
      onContextMenu: (e: React.MouseEvent) => {
        e.preventDefault();
        act({ type: "menu", id: m.id });
        setMenu({ id: m.id, x: e.clientX, y: e.clientY });
      },
      title: isScene(m) ? `${m.name}. Click to open it on the timeline.` : folder ? (view === "grid" ? `${m.name}. Double-click to go inside.` : undefined) : `${m.name}. Drag onto the timeline to use it.`,
    };
  };

  const nameOrBox = (m: Entry) =>
    renaming === m.id ? (
      <input
        className="rename"
        autoFocus
        defaultValue={m.name}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={(e) => rename(m, e.currentTarget.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") setRenaming(null);
        }}
      />
    ) : (
      // a double-click on the name renames; on the picture it still opens the scene or goes into the folder
      <span
        className="name"
        title="Double-click to rename"
        onDoubleClick={(e) => {
          e.stopPropagation();
          setRenaming(m.id);
        }}
      >
        {m.name}
      </span>
    );

  const lengthOfEntry = (m: Entry) => (isScene(m) ? (m.length ?? null) : lengthOf(m as MediaItem, () => redraw((n) => n + 1)));
  const order = (list: Entry[]) => [...list.filter((x) => x.kind === "scene"), ...list.filter((x) => x.kind === "folder"), ...list.filter((x) => x.kind !== "folder" && x.kind !== "scene")];

  // the list: folders open in place
  const rows: React.ReactNode[] = [];
  const walk = (folderId: string | undefined, depth: number) => {
    const here = order(media.filter((m) => m.folderId === folderId && visible.has(m.id)));
    for (const m of here) {
      listOrder.push(m.id);
      const folder = m.kind === "folder";
      const open = folder && (filtering || !shut.has(m.id));
      const length = lengthOfEntry(m);
      rows.push(
        <div
          key={m.id}
          className={`row clip-row ${folder ? "clip-folder" : ""} ${over === m.id ? "drop-inside" : ""} ${picked.has(m.id) ? "sel" : ""}`}
          style={{ paddingLeft: 8 + depth * 14 }}
          data-name={isScene(m) ? "media-scene" : "clip"}
          {...handlers(m)}
        >
          <span className="media-tick" title="Tick to pick several" {...tickPress(m.id)}>
            <span className={`media-check ${picked.has(m.id) ? "on" : ""}`} />
          </span>
          {folder ? (
            <span className={`fold-arrow ${open ? "" : "folded"}`}>
              <Icon name="arrow" size={10} />
            </span>
          ) : (
            <span className="fold-arrow-gap" />
          )}
          <Icon name={ICON[m.kind]} size={14} className="ico" />
          {nameOrBox(m)}
          {inVideo(m)}
          {isScene(m) && m.id === SCENE + openScene && <i className="media-open" title="Open on the timeline">▶</i>}
          <span className="media-end">
            {length !== null && <span className="clip-length">{lengthText(length)}</span>}
            {!several && isKept(m) && (
              <button className="media-row-bin" title={folder ? "Remove this folder and what is in it from Media. The files stay on your computer." : "Remove from Media. The file stays on your computer."} onClick={(e) => (e.stopPropagation(), remove([m.id]))}>
                <Icon name="trash" size={12} />
              </button>
            )}
          </span>
        </div>,
      );
      if (open) walk(m.id, depth + 1);
    }
  };

  // the grid: one folder at a time; while finding, everything that matches
  const tiles = filtering ? order(media.filter((m) => m.kind !== "folder" && visible.has(m.id))) : order(media.filter((m) => (m.folderId ?? null) === inside));
  const trail: Entry[] = [];
  for (let f = inside ? byId.get(inside) : undefined; f; f = f.folderId ? byId.get(f.folderId) : undefined) trail.unshift(f);

  const listOrder: string[] = [];
  if (view === "list") walk(undefined, 0);
  const nothing = view === "list" ? !rows.length : !tiles.length;
  const hasFiles = media.some((m) => !isScene(m));
  const welcome = (
    <div className="clips-welcome">
      <Icon name="film" size={26} />
      <button className="clips-add-big" data-name="clips-add" onClick={() => void pickIntoClips()}>
        Add clips, music, pictures
      </button>
      <div className="clips-welcome-sub">or drop files or a whole folder here</div>
      <button className="linkish" onClick={() => void pickFolderIntoClips()}>
        Add a folder
      </button>
    </div>
  );
  order_.current = view === "list" ? listOrder : tiles.map((m) => m.id);
  // what is no longer shown (another view, a filter, a closed folder, removed) is no longer picked
  const shownKey = order_.current.join("\n");
  useEffect(() => act({ type: "shown" }), [shownKey]);

  // Cmd-A picks everything in Media, and Escape lets go, once you have clicked in Media; a click anywhere else hands the keys back
  const panel = useRef<HTMLDivElement | null>(null);
  const active = useRef(false);
  const menuOpen = useRef(false);
  menuOpen.current = !!menu || !!showMenu;
  // the one thing picked, if it can take a new name, for the rename key
  const toRename = useRef<string | null>(null);
  const one = picks.ids.length === 1 ? byId.get(picks.ids[0]) : undefined;
  toRename.current = one ? one.id : null;
  useEffect(() => {
    const down = (e: PointerEvent) => (active.current = !!panel.current?.contains(e.target as Node));
    const key = (e: KeyboardEvent) => {
      if (!active.current) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        e.stopImmediatePropagation();
        act({ type: "all" });
      } else if (isRenameKey(e.key, MAC) && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
        if (menuOpen.current || !toRename.current) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        setRenaming(toRename.current);
      } else if (e.key === "Escape") {
        // an open menu closes first; the picks stay
        if (menuOpen.current) return;
        e.stopImmediatePropagation();
        act({ type: "none" });
      }
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    return () => (window.removeEventListener("pointerdown", down, true), window.removeEventListener("keydown", key, true));
  }, []);

  const menuOn = menu ? byId.get(menu.id) : undefined;
  const removable = picks.ids.filter((id) => byId.get(id) && isKept(byId.get(id)!));
  const current = SHOWS.find(([k]) => k === show)!;

  return (
    <div
      ref={panel}
      className={`clips ${picks.ids.length ? "picking" : ""} ${several ? "several" : ""} ${over === "top" ? "drop-top" : ""}`}
      data-name="media-panel"
      // a press on any empty part of Media lets go of what is picked
      onPointerDown={(e) => {
        if (e.button === 0 && !(e.target as HTMLElement).closest(".clip-row, .media-tile, button, input, label, .ctx, .media-foot")) act({ type: "none" });
      }}
      onDragOver={(e) => {
        if (!canTake(e)) return;
        e.preventDefault();
        setOver("top");
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null);
      }}
      onDrop={(e) => onDropHere(e, view === "grid" ? inside : null)}
    >
      {media.length === 0 ? (
        <div className="media-scroll">{welcome}</div>
      ) : (
        <>
          <div className="clips-actions">
            <label className="clips-find">
              <Icon name="search" size={12} />
              <input value={find} placeholder="Find" onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => (e.stopPropagation(), e.key === "Escape" && setFind(""))} />
            </label>
            <button
              className={`clips-btn media-show ${show !== "all" ? "on" : ""}`}
              data-name="media-show"
              title={`Showing: ${current[1]}. Click to choose what to show.`}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setShowMenu({ x: r.left, y: r.bottom + 4 });
              }}
            >
              {show === "all" ? "All" : current[1]}
              <Icon name="arrow" size={9} className="media-show-caret" />
            </button>
            <button className="clips-btn" title="Add clips, music, pictures" onClick={() => void pickIntoClips(view === "grid" ? (inside ?? undefined) : undefined)}>
              <Icon name="plus" size={13} />
            </button>
            <button
              className="clips-btn"
              title="New folder"
              onClick={() => {
                const id = newId("folder");
                dispatch("new_folder", { id, folderId: view === "grid" ? inside : null });
                setRenaming(id);
              }}
            >
              <Icon name="folder" size={13} />
            </button>
          </div>
          {view === "grid" && inside && !filtering && (
            <div
              className={`row clip-row media-back ${over === "back" ? "drop-inside" : ""}`}
              data-name="media-back"
              title="Back out of this folder. Drop here to move a thing out."
              onClick={() => setAt(byId.get(inside)?.folderId ?? null)}
              onDragOver={(e) => {
                if (!canTake(e)) return;
                e.preventDefault();
                e.stopPropagation();
                setOver("back");
              }}
              onDragLeave={() => setOver((o) => (o === "back" ? null : o))}
              onDrop={(e) => onDropHere(e, byId.get(inside)?.folderId ?? null)}
            >
              <span className="media-back-arrow">
                <Icon name="arrow" size={10} />
              </span>
              <span className="name">
                <span className="media-trail" onClick={(e) => (e.stopPropagation(), setAt(null))}>
                  Media
                </span>
                {trail.map((f) => (
                  <span key={f.id}>
                    {" / "}
                    <span className="media-trail" onClick={(e) => (e.stopPropagation(), setAt(f.id))}>
                      {f.name}
                    </span>
                  </span>
                ))}
              </span>
            </div>
          )}
          <div className="media-scroll">
            {view === "list" ? (
              <div className="clips-list">
                {rows}
              </div>
            ) : (
              <div className="media-grid">
                {tiles.map((m) => {
                  const length = lengthOfEntry(m);
                  return (
                    <div
                      key={m.id}
                      className={`media-tile ${over === m.id ? "drop-inside" : ""} ${picked.has(m.id) ? "sel" : ""}`}
                      data-name={isScene(m) ? "media-scene" : "clip"}
                      {...handlers(m)}
                    >
                      <div className={`media-tile-face kind-${m.kind}`}>
                        <TilePreviewFace item={m} />
                        <span className="media-tile-tick" title="Tick to pick several" {...tickPress(m.id)}>
                          <span className={`media-check ${picked.has(m.id) ? "on" : ""}`} />
                        </span>
                        {!several && isKept(m) && (
                          <button className="media-row-bin media-tile-bin" title="Remove from Media. The file stays on your computer." onClick={(e) => (e.stopPropagation(), remove([m.id]))}>
                            <Icon name="trash" size={12} />
                          </button>
                        )}
                        {inVideo(m)}
                        {isScene(m) && m.id === SCENE + openScene && <i className="media-open media-tile-open" title="Open on the timeline">▶</i>}
                        {length !== null && <span className="media-tile-length">{lengthText(length)}</span>}
                      </div>
                      {nameOrBox(m)}
                    </div>
                  );
                })}
              </div>
            )}
            {/* the scene shows here too, so until a first clip comes in, the big way to add one stays under it */}
            {!hasFiles && !filtering && welcome}
            {!nothing && hasFiles && <div className="media-hint">Drag a clip onto the timeline to use it.</div>}
            {nothing && <div className="empty pad">{filtering ? "Nothing here matches." : "This folder is empty. Drop clips here."}</div>}
          </div>
          <div className="media-foot">
            {several && (
              <>
                <span className="media-foot-count">{picks.ids.length} picked</span>
                {removable.length > 0 && (
                  <button
                    className="media-remove"
                    data-name="media-remove"
                    title={removable.length < picks.ids.length ? "Remove from Media. The files stay on your computer. Scenes stay." : "Remove from Media. The files stay on your computer."}
                    onClick={() => (remove(removable), act({ type: "none" }))}
                  >
                    <Icon name="trash" size={12} />
                    Remove
                  </button>
                )}
                <button className="media-select" title="Let go of everything (Esc)" onClick={() => act({ type: "none" })}>
                  Cancel
                </button>
              </>
            )}
            <span className="media-foot-gap" />
            <div className="media-views">
              <button className={`clips-btn ${view === "list" ? "on" : ""}`} data-name="media-view-list" title="List: folders open in place" onClick={() => setView("list")}>
                <Icon name="list" size={13} />
              </button>
              <button className={`clips-btn ${view === "grid" ? "on" : ""}`} data-name="media-view-grid" title="Grid: double-click a folder to go inside" onClick={() => setView("grid")}>
                <Icon name="grid" size={13} />
              </button>
            </div>
          </div>
        </>
      )}
      {ask && (
        <div className="clips-note media-ask" data-name="media-ask">
          <span>{ask.clips === 1 ? "This is in your video. Remove it from the video too?" : `This is in your video ${ask.clips} times. Remove it from the video too?`}</span>
          <span className="media-ask-buttons">
            <button className="media-select" data-name="media-ask-keep" onClick={() => setAsk(null)}>
              Keep
            </button>
            <button className="media-remove" data-name="media-ask-remove" onClick={() => (dispatch("remove_media", { ids: ask.ids, fromVideo: true }), setAsk(null))}>
              Remove from both
            </button>
          </span>
        </div>
      )}
      {note && (
        <div className="clips-note" onClick={() => setNote(null)}>
          {note}
        </div>
      )}
      {showMenu &&
        createPortal(
          <div className="ctx" style={{ left: Math.min(showMenu.x, window.innerWidth - 200), top: showMenu.y }}>
            {SHOWS.map(([k, label, icon]) => (
              <div key={k} className={`ctx-item ${show === k ? "on" : ""}`} onClick={() => (setShowMenu(null), setShow(k))}>
                <Icon name={icon} size={13} />
                <span>{label}</span>
              </div>
            ))}
          </div>,
          document.body,
        )}
      {menu &&
        menuOn &&
        createPortal(
          <div className="ctx" style={{ left: Math.min(menu.x, window.innerWidth - 230), top: Math.min(menu.y, window.innerHeight - 200) }}>
            {isScene(menuOn) && (
              <div className="ctx-item" onClick={() => (setMenu(null), openSceneOf(menuOn))}>
                <span>Open on the timeline</span>
              </div>
            )}
            {(
              <div className="ctx-item" onClick={() => (setMenu(null), setRenaming(menuOn.id))}>
                <span>Rename</span>
                <kbd>{MAC ? "Enter" : "F2"}</kbd>
              </div>
            )}
            {!isScene(menuOn) && (menuOn.src || menuOn.kind === "folder") && (
              <div className="ctx-item" onClick={() => (setMenu(null), void toTimeline(menuOn))}>
                <span>Add to the timeline</span>
              </div>
            )}
            {menuOn.kind === "folder" && (
              <div className="ctx-item" onClick={() => (setMenu(null), void pickIntoClips(menuOn.id))}>
                <span>Add clips into this folder</span>
              </div>
            )}
            {menuOn.src && (
              <div className="ctx-item" onClick={() => (setMenu(null), void revealItemInDir(menuOn.src!))}>
                <span>Show in Finder</span>
              </div>
            )}
            {menuOn.folderId && isKept(menuOn) && (
              <div className="ctx-item" onClick={() => (setMenu(null), dispatch("move_media", { ids: [menuOn.id], folderId: null }))}>
                <span>Move to the top</span>
              </div>
            )}
            {isKept(menuOn) && (
              <>
                <div className="ctx-line" />
                <div className="ctx-item danger" onClick={() => (setMenu(null), remove([menuOn.id]))}>
                  <span>{menuOn.kind === "folder" ? "Remove folder from Media" : "Remove from Media"}</span>
                </div>
              </>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
