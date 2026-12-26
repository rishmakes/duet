import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { playsFile } from "../document/types";
import type { El, Moving } from "../document/types";
import { soundChanged } from "../document/sound";
import { cutNow } from "../video/edit";
import { getPickedTrack, pickTrack } from "./pickedTrack";
import { logError } from "../errorLog";
import { pastePayload } from "../canvas/CanvasView";
import { MARKER_COLORS, newId } from "../commands";
import { defaultLayout } from "../document/layout";
import { extractPayload } from "../document/clipboard";
import { currentDoc, dispatch, getState, select } from "../state/store";
import { maskChoice, maskSelection, newPaintLayer, paintLayerSpot, traceSelection } from "./actions";
import { getLayout, setLayout } from "./layout";
import { canBeComponent } from "../document/components";
import { boardsOf, onOpenBoard, openBoard } from "../document/boards";
import { openMenu } from "./PopMenu";
import type { MenuEntry } from "./PopMenu";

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

/** The canvas and a layer row: what you can do with what is picked. */
export function selectionMenu(): MenuEntry[] {
  const s = getState();
  const doc = currentDoc(s);
  const els = s.selection.map((i) => doc.elements[i]).filter(Boolean);
  if (els.length === 0) return [];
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

  // a clip or a sound is kept where it is on the computer, so it can be shown there; pictures are saved inside the file
  if (one && playsFile(one) && one.src) out.push({ label: "Show in Finder", run: () => void revealItemInDir(one.src).catch((e) => logError("show in finder", e)) });

  if (canBeComponent(one ?? undefined)) {
    out.push({ label: "Make a component", hint: "Cmd Option K", run: () => dispatch("create_component", { id: one!.id }) });
  }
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
const withPicked = (el: El) => {
  const sel = getState().selection;
  return sel.includes(el.id) ? sel : [el.id];
};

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
  if (playsFile(el)) {
    // speed and sound live in Properties: these open the panel on them
    const props = () => setLayout({ rightHidden: false, videoTab: "properties" });
    out.push("line", { label: "Speed…", name: "menu-speed", run: props }, { label: "Volume…", name: "menu-volume", run: props });
    if (soundChanged(el)) out.push({ label: "Reset sound", name: "menu-reset-volume", run: () => dispatch("reset_sound", { ids: [el.id] }) });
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
  for (const [props, label, hint] of [
    [["x", "y"], "Keyframe position", "Option Shift P"],
    [["width", "height"], "Keyframe size", "Option Shift S"],
    [["opacity"], "Keyframe opacity", "Option Shift T"],
    [["rotation"], "Keyframe rotation", "Option Shift R"],
  ] as const)
    out.push({ label, hint, run: () => dispatch("key_now", { ids: [el.id], props: [...props], t: t() }) });
  out.push("line", { label: "Remove all keyframes", run: () => dispatch("remove_key", { ids: [el.id] }) });
  return out;
}

/** A marker on the timeline's ruler. */
export function markerMenu(sceneId: string, markerId: string, rename: () => void): MenuEntry[] {
  return [
    { label: "Rename", name: "rename-marker", run: rename },
    { colors: MARKER_COLORS, name: "marker-colour", pick: (color) => dispatch("update_marker", { id: sceneId, markerId, color }) },
    "line",
    { label: "Remove marker", name: "remove-marker", run: () => dispatch("remove_marker", { id: sceneId, markerId }) },
  ];
}

/** The work area's bar on the ruler. */
export function workAreaMenu(sceneId: string): MenuEntry[] {
  return [{ label: "Clear the work area", name: "clear-work-area", run: () => dispatch("set_work_area", { id: sceneId, clear: true }) }];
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
