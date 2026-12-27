import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { playsFile } from "../document/types";
import type { El, Moving } from "../document/types";
import { soundChanged } from "../document/sound";
import { cutNow } from "../video/edit";
import { getPickedTrack, pickTrack } from "./pickedTrack";
import { logError } from "../errorLog";
import { copiedOnCanvas, copyPicked, pastePayload } from "../canvas/CanvasView";
import { MARKER_COLORS, newId, sceneTextLook } from "../commands";
import { inkUnder } from "../canvas/ink";
import type { MadeKind } from "../commands";
import { defaultLayout } from "../document/layout";
import { extractPayload } from "../document/clipboard";
import { currentDoc, dispatch, getState, select } from "../state/store";
import { maskChoice, maskSelection, newPaintLayer, paintLayerSpot, traceSelection } from "./actions";
import { getLayout, setLayout } from "./layout";
import { canBeComponent } from "../document/components";
import { canNest, nestedScene } from "../document/time";
import { openNested } from "../video/play";
import { boardsOf, onOpenBoard, openBoard } from "../document/boards";
import { closeMenu, getOpenMenu, openMenu } from "./PopMenu";
import type { MenuEntry } from "./PopMenu";
import type { IconName } from "./Icons";
import { MAC, SHOW_FILE } from "./shortcuts";
import { duplicateLook, removeLook } from "./customLooks";
import type { Recent } from "../project/project";
import { copyProject, duplicateProject, moveProjectTo, removeRecent, TRASH_DAYS, trashProject } from "../project/project";
import { message } from "./dialog";
import { isProjectOpen, leaveProject } from "./ChatHome";

/**
 * What every right-click in Duet shows, place by place (#513). A place calls rightClick with its menu from here;
 * a place with no menu shows nothing, because main.tsx stops the system's own menu everywhere. Items run the
 * same commands as the buttons and keys. To give a place a menu, or a menu a new item, add it here.
 */


/** Open a menu where the pointer is, instead of the system's own. */
export function rightClick(e: { clientX: number; clientY: number; preventDefault(): void; stopPropagation(): void }, entries: MenuEntry[]) {
  e.preventDefault();
  e.stopPropagation();
  openMenu(e.clientX, e.clientY, entries);
}

/** Nest into a scene (#52): the layers become a scene of their own, and the one row that takes their place is picked. */
export function nestPicked(ids: string[]) {
  const row = newId("instance");
  dispatch("nest_into_scene", { ids, sceneId: newId("frame"), rowId: row });
  if (currentDoc().elements[row]) select([row]);
}

/** The canvas and a layer row: what you can do with what is picked. */
export function selectionMenu(): MenuEntry[] {
  const s = getState();
  const doc = currentDoc(s);
  const els = s.selection.map((i) => doc.elements[i]).filter(Boolean);
  // with nothing picked, the menu still pastes what was copied (#56)
  const copied = copiedOnCanvas();
  const paste: MenuEntry[] = copied ? [{ label: "Paste", hint: "Cmd V", run: () => pastePayload(copied) }] : [];
  if (els.length === 0) return paste;
  const ids = els.map((e) => e.id);
  const one = els.length === 1 ? els[0] : null;
  const out: MenuEntry[] = [];

  out.push({
    label: "Duplicate",
    hint: "Cmd D",
    run: () => {
      const p = extractPayload(doc, ids);
      if (p) pastePayload(p, true);
    },
  });
  out.push({ label: "Copy", hint: "Cmd C", run: () => void copyPicked() }, ...paste);

  // a clip or a sound is kept where it is on the computer, so it can be shown there; pictures are saved inside the file
  if (one && playsFile(one) && one.src) out.push({ label: SHOW_FILE, run: () => void revealItemInDir(one.src).catch((e) => logError("show in finder", e)) });

  if (canBeComponent(one ?? undefined)) {
    out.push({ label: "Make a component", hint: "Cmd Option K", run: () => dispatch("create_component", { id: one!.id }) });
  }
  if (canNest(doc, ids)) out.push({ label: "Nest into a scene", run: () => nestPicked(ids) });
  if (one && nestedScene(doc, one)) out.push({ label: "Open the nested scene", run: () => openNested(one) });
  if (one?.type === "instance") out.push({ label: "Detach from the original", hint: "Cmd Option B", run: () => dispatch("detach_instance", { id: one.id }) });
  if (one?.type === "instance") out.push({ label: "Go to the original", run: () => select([one.componentId]) });

  out.push({ label: "Bring forward", hint: "Cmd ]", run: () => dispatch("arrange_elements", { ids, to: "up" }) });
  out.push({ label: "Bring to front", hint: "Shift Cmd ]", run: () => dispatch("arrange_elements", { ids, to: "top" }) });
  out.push({ label: "Send backward", hint: "Cmd [", run: () => dispatch("arrange_elements", { ids, to: "down" }) });
  out.push({ label: "Send to back", hint: "Shift Cmd [", run: () => dispatch("arrange_elements", { ids, to: "bottom" }) });

  out.push({
    label: "Group",
    hint: "Cmd G",
    run: () => {
      const id = newId("group");
      dispatch("group_elements", { ids, groupId: id });
      if (currentDoc().elements[id]) select([id]);
    },
  });
  if (getLayout().mode === "photo" && paintLayerSpot(doc, els)) out.push({ label: "New paint layer", hint: "Shift Cmd N", run: () => void newPaintLayer() });
  if (one?.type === "image") out.push({ label: "Trace into shapes", run: () => void traceSelection() });
  if (maskChoice(doc, els)) out.push({ label: "Use as mask", hint: "Cmd Option M", run: maskSelection });
  if (els.some((e) => e.type === "group")) {
    out.push({
      label: els.every((e) => e.type === "group" && e.mask) ? "Remove the mask" : "Ungroup",
      hint: "Shift Cmd G",
      run: () => {
        const kids = els.flatMap((e) => (e.type === "group" ? e.childIds : []));
        dispatch("ungroup", { ids });
        if (kids.length) select(kids);
      },
    });
  }

  if (one?.type === "frame") {
    out.push({
      label: one.layout ? "Remove auto layout" : "Add auto layout",
      hint: "Shift A",
      run: () => dispatch("set_layout", { id: one.id, layout: one.layout ? null : defaultLayout() }),
    });
  } else {
    out.push({
      label: "Add auto layout around this",
      hint: "Shift A",
      run: () => {
        const id = newId("frame");
        dispatch("wrap_in_layout", { ids, frameId: id });
        if (currentDoc().elements[id]) select([id]);
      },
    });
  }

  // send what is picked to another board in this file
  const here = onOpenBoard(doc);
  if (doc.boards?.length && ids.every((i) => here.has(i))) {
    for (const b of boardsOf(doc).filter((b) => b.id !== openBoard(doc))) {
      out.push({
        label: `Move to ${b.name}`,
        run: () => {
          dispatch("move_to_board", { ids, board: b.id });
          select([]);
        },
      });
    }
  }

  const locked = els.every((e) => e.locked);
  out.push({ label: locked ? "Unlock" : "Lock", hint: "Shift Cmd L", run: () => dispatch("set_props", { ids, props: { locked: !locked }, label: locked ? "Unlock" : "Lock" }) });
  out.push({
    label: "Delete",
    hint: "Delete",
    run: () => {
      dispatch("delete_elements", { ids });
      select([]);
    },
  });
  return out;
}

/* ---------- the timeline ---------- */

/** What the right-clicked clip changes: all that is picked if it is among them, else just it. */
const withPicked = (el: El) => pickedOnRightClick(getState().selection, el.id);
/** What a right click acts on: everything picked when it lands on one of them, as in every editor; else only what it lands on. */
export const pickedOnRightClick = (selection: string[], id: string) => (selection.includes(id) ? selection : [id]);

/** A keyframe right-clicked on a layer's strip in Motion: what it holds, at its time. */
export interface KeyMark {
  id: string;
  t: number;
  props?: Moving[];
}

/** A clip in Edit or a layer in Motion; with `mark`, a keyframe on it, which comes first. */
export function clipMenu(el: El, opt: { mark?: KeyMark; unpick: () => void; transcribe: () => void }): MenuEntry[] {
  const t = () => getState().clock.t;
  const out: MenuEntry[] = [];
  const m = opt.mark;
  if (m)
    out.push(
      {
        label: "Remove this keyframe",
        hint: "Delete",
        name: "remove-this-mark",
        run: () => {
          opt.unpick();
          dispatch("remove_key", { ids: [m.id], props: m.props, t: m.t });
        },
      },
      "line",
    );
  out.push(
    {
      label: "Split",
      hint: "S",
      run: () => {
        const sceneId = getState().clock.scene;
        if (sceneId) dispatch("split_at", { sceneId, t: t(), ids: [el.id] });
      },
    },
    { label: "Delete", hint: "Delete", name: "menu-delete", run: () => dispatch("delete_elements", { ids: withPicked(el) }) },
    { label: "Delete and close the gap", hint: "D", name: "menu-ripple-delete", run: () => dispatch("ripple_delete", { ids: withPicked(el), ownTrack: true }) },
    { label: "Cut away what comes before", name: "menu-cut-before", run: () => cutNow("before") },
    { label: "Cut away what comes after", name: "menu-cut-after", run: () => cutNow("after") },
  );
  const doc = currentDoc();
  const picked = withPicked(el);
  if (nestedScene(doc, el)) out.push("line", { label: "Open the nested scene", name: "menu-open-nest", run: () => openNested(el) });
  else if (canNest(doc, picked)) out.push("line", { label: "Nest into a scene", name: "menu-nest", run: () => nestPicked(picked) });
  if (playsFile(el)) {
    // speed and sound live in Properties: these open the panel on them
    const props = () => setLayout({ rightHidden: false, videoTab: "properties" });
    out.push("line", { label: "Speed…", name: "menu-speed", run: props }, { label: "Volume…", name: "menu-volume", run: props });
    if (soundChanged(el)) out.push({ label: "Reset sound", name: "menu-reset-volume", run: () => dispatch("reset_sound", { ids: [el.id] }) });
    // the sound comes off onto its own clip, to cut and move on its own (#430)
    if (el.type === "video" && el.volume > 0) out.push({ label: "Take the sound off", name: "menu-take-sound-off", run: () => dispatch("take_sound_off", { ids: withPicked(el) }) });
    out.push({
      label: "Transcribe…",
      name: "menu-transcribe",
      run: () => {
        select([el.id]);
        opt.transcribe();
      },
    });
  }
  out.push("line");
  for (const [to, label, hint] of [
    ["up", "Bring forward", "Cmd ]"],
    ["top", "Bring to front", "Shift Cmd ]"],
    ["down", "Send backward", "Cmd ["],
    ["bottom", "Send to back", "Shift Cmd ["],
  ] as const)
    out.push({ label, hint, run: () => dispatch("arrange_elements", { ids: withPicked(el), to }) });
  out.push("line");
  for (const [props, label] of [
    [["x", "y"], "Keyframe position"],
    [["width", "height"], "Keyframe size"],
    [["opacity"], "Keyframe opacity"],
    [["rotation"], "Keyframe rotation"],
  ] as const)
    out.push({ label, run: () => dispatch("key_now", { ids: [el.id], props: [...props], t: t() }) });
  out.push("line", { label: "Remove all keyframes", run: () => dispatch("remove_key", { ids: [el.id] }) });
  return out;
}

/** A marker on the timeline's ruler. */
export function markerMenu(sceneId: string, markerId: string, rename: () => void): MenuEntry[] {
  const scene = currentDoc().elements[sceneId];
  const m = scene?.markers?.find((k) => k.id === markerId);
  // a marker can mark a stretch of time (#344): to the playhead when it is later, or two seconds
  const now = getState().clock.t;
  const range: MenuEntry[] = !m
    ? []
    : m.end === undefined
      ? [{ label: "Make it a range", name: "marker-range", run: () => dispatch("update_marker", { id: sceneId, markerId, end: now > m.t + 0.1 ? now : m.t + 2 }) }]
      : [{ label: "Make it a moment", name: "marker-moment", run: () => dispatch("update_marker", { id: sceneId, markerId, end: null }) }];
  return [
    { label: "Rename", name: "rename-marker", run: rename },
    ...range,
    { colors: MARKER_COLORS, name: "marker-colour", pick: (color) => dispatch("update_marker", { id: sceneId, markerId, color }) },
    "line",
    { label: "Remove marker", name: "remove-marker", run: () => dispatch("remove_marker", { id: sceneId, markerId }) },
  ];
}

/** The work area's bar on the ruler. */
export function workAreaMenu(sceneId: string): MenuEntry[] {
  return [{ label: "Clear the work area", name: "clear-work-area", run: () => dispatch("set_work_area", { id: sceneId, clear: true }) }];
}

/**
 * Empty room on the timeline: make a text or a solid in the scene open there, and pick it (#526). In Edit
 * `place` says when it plays and on which track; left out (Motion), it plays the whole scene on top of the layers.
 */
export function newMenu(sceneId: string, place?: { start: number; end: number; track?: { index: number } }): MenuEntry[] {
  const make = (kind: MadeKind) => () => {
    const id = newId(kind === "text" ? "text" : "rect");
    // a text reads on what the scene shows in its middle, where it lands (#431)
    const s = currentDoc().elements[sceneId];
    const size = s ? sceneTextLook(s.height).fontSize : 0;
    const ink = kind === "text" && s ? inkUnder({ x: s.x + s.width / 2 - size * 1.3, y: s.y + s.height / 2 - size * 0.625, width: size * 2.6, height: size * 1.25 }) : undefined;
    dispatch("add_made", { id: sceneId, kind, newId: id, ...place, ink });
    if (currentDoc().elements[id]) select([id]);
  };
  return [
    { label: "New text", name: "menu-new-text", run: make("text") },
    { label: "New solid", name: "menu-new-solid", run: make("solid") },
  ];
}

/** An empty gap picked on a track in Edit (#236). */
export function gapMenu(closeGap: () => void): MenuEntry[] {
  return [{ label: "Close the gap", hint: "D", name: "menu-close-gap", run: closeGap }];
}

/** A track's name in Edit. `clips` is how many go with it if it is deleted, so the menu says so first (#399). */
export function trackMenu(sceneId: string, index: number, clips: number, rename: () => void): MenuEntry[] {
  const add = (by: 0 | 1) => () => {
    dispatch("add_track", { id: sceneId, index: index + by });
    pickTrack({ frameId: sceneId, index: index + by });
    select([sceneId]);
  };
  return [
    { label: "Rename", run: rename },
    { label: "New track above", run: add(0) },
    { label: "New track below", run: add(1) },
    "line",
    {
      label: clips ? `Delete track and its ${clips} ${clips === 1 ? "clip" : "clips"}` : "Delete track",
      danger: true,
      run: () => {
        dispatch("delete_track", { id: sceneId, track: { index } });
        // the picked track keeps pointing at the same one
        const was = getPickedTrack();
        if (was?.frameId === sceneId) pickTrack(was.index === index ? null : was.index > index ? { ...was, index: was.index - 1 } : was);
      },
    },
  ];
}

/* ---------- Layers ---------- */

/** A board in the boards list. `remove` asks first when things are on it. */
export function boardMenu(id: string, index: number, count: number, rename: () => void, remove: () => void): MenuEntry[] {
  const out: MenuEntry[] = [{ label: "Rename", run: rename }, { label: "Duplicate", run: () => dispatch("duplicate_board", { id }) }];
  if (index > 0) out.push({ label: "Move up", run: () => dispatch("move_board", { id, toIndex: index - 1 }) });
  if (index < count - 1) out.push({ label: "Move down", run: () => dispatch("move_board", { id, toIndex: index + 1 }) });
  out.push("line", { label: "Delete board", danger: true, run: remove });
  return out;
}

/* ---------- Media ---------- */

/** A thing in Media: a scene, a clip, a sound, a picture or a folder. What it can do is worked out by Media and passed in. */
export function mediaMenu(
  m: { id: string; kind: string; src?: string; folderId?: string | null; scene: boolean; kept: boolean },
  act: { open: () => void; rename: () => void; toTimeline: () => void; addInto: () => void; remove: () => void },
): MenuEntry[] {
  const out: MenuEntry[] = [];
  if (m.scene) out.push({ label: "Open on the timeline", run: act.open });
  out.push({ label: "Rename", hint: MAC ? "Enter" : "F2", run: act.rename });
  if (!m.scene && (m.src || m.kind === "folder")) out.push({ label: "Add to the timeline", run: act.toTimeline });
  if (m.kind === "folder") out.push({ label: "Add clips into this folder", run: act.addInto });
  const src = m.src;
  if (src) out.push({ label: SHOW_FILE, run: () => void revealItemInDir(src).catch((e) => logError("show in finder", e)) });
  if (m.folderId && m.kept) out.push({ label: "Move to the top", run: () => dispatch("move_media", { ids: [m.id], folderId: null }) });
  if (m.kept) out.push("line", { label: m.kind === "folder" ? "Remove folder from Media" : "Remove from Media", danger: true, run: act.remove });
  return out;
}

/** Media's "show" button: a list of what it can show, the one in use marked. */
export function choiceMenu<K extends string>(choices: [K, string, IconName][], now: K, pick: (k: K) => void): MenuEntry[] {
  return choices.map(([k, label, icon]) => ({ label, icon, on: k === now, run: () => pick(k) }));
}

/** A menu dropped from a button, under it; pressing the button again closes it. */
export function dropFrom(button: Element, entries: MenuEntry[]) {
  if (getOpenMenu()?.from === button) return closeMenu();
  const r = button.getBoundingClientRect();
  openMenu(r.left, r.bottom + 4, entries, button);
}

/* ---------- Home and Kitchen ---------- */

/** A project on Home or in Kitchen's list. */
export function projectMenu(r: Recent, onRename?: (path: string) => void): MenuEntry[] {
  const warn = (title: string) => (why: string | null) => void (why && message(why, { title, kind: "warning" }));
  const out: MenuEntry[] = [{ label: SHOW_FILE, icon: "folder", run: () => void revealItemInDir(r.path) }];
  if (onRename) out.push({ label: "Rename", icon: "pen", run: () => onRename(r.path) });
  out.push(
    { label: "Move to…", icon: "move-to", title: "Move the file to another folder. Its history and conversation go with it.", run: () => void moveProjectTo(r.path).then(warn("Move to")) },
    { label: "Duplicate", icon: "copy", title: "Make a copy beside this one, with its history. This one stays as it is.", run: () => void duplicateProject(r.path).then(warn("Duplicate")) },
    { label: "Save a copy…", icon: "file", title: "Save a second file somewhere else. This one stays as it is.", run: () => void copyProject(r.path).then(warn("Save a copy")) },
  );
  if (isProjectOpen(r.path)) out.push({ label: "Close", icon: "close", title: "Your work is saved.", run: () => void leaveProject(r.path) });
  out.push(
    { label: "Remove from list", icon: "unlist", title: "Takes it off this list. The file is not deleted.", run: () => removeRecent(r.path) },
    {
      label: "Move to Trash",
      icon: "trash",
      title: `Kept ${TRASH_DAYS} days in the Trash, then cleared out.`,
      run: async () => {
        if (isProjectOpen(r.path) && !(await leaveProject(r.path))) return;
        await trashProject(r.path).catch((e) => message(`“${r.name}” could not be moved to the Trash. ${String(e)}`, { title: "Move to Trash", kind: "warning" }));
      },
    },
  );
  return out;
}

/* ---------- Captions and Assets ---------- */

/** One of your caption styles, from the ⋯ on its tile. */
export function styleMenu(id: string, rename: () => void): MenuEntry[] {
  return [
    { label: "Rename", name: "style-rename", run: rename },
    { label: "Duplicate", name: "style-duplicate", run: () => duplicateLook(id) },
    { label: "Delete", name: "style-delete", danger: true, run: () => removeLook(id) },
  ];
}
