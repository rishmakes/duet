import { fitText } from "../canvas/text";
import type { ClipPayload } from "../document/clipboard";
import { anchorOf, ancestors, canMask, canTurn, descendants, hasAnchor, keepInPlace, linearOf, pivotOf, tidyAngle, topLevelOnly, turnCentre, turnPoint, worldBounds, worldPos, worldRect } from "../document/geometry";
import { canBeComponent, captureOverrides, detachInstance, isDerived, syncInstances } from "../document/components";
import { orderByPosition, relayout } from "../document/layout";
import { isSound, CUT_MOVES, MOVING, playsFile, restOf, slipsInside } from "../document/types";
import { soundChanged } from "../document/sound";
import { CONTROL_KEYS, CUT_MOVE_MAX, CUT_MOVE_MIN, CUT_MOVE_NAMES, canCut, cleanControls, clipBefore, usualSeconds } from "../document/moves";
import type { ControlsAsked } from "../document/moves";
import type { Blend, Comment, CommentMark, CutMoveKind, Doc, El, ElementType, Key, Layout, Moving, PathNode, ShapeKey, TextStyle, Track, Transcript } from "../document/types";
import { fixWords, withWords, wordsOfEdit } from "../document/words";
import type { WordFix } from "../document/words";
import { CAPTION_LOOKS, CAPTION_STYLE, CAPTIONS_TRACK, SPOKEN_COLOURS, boxedLook, captionChunks, captionMiddle, captionProps, captionRoom, captionText, captionsIn, sizeLook } from "../document/captions";
import type { CaptionLook } from "../document/captions";
import { CURVES, ENTRANCES, FPS_CHOICES, fpsOf, entranceKeys, canNest, fileTimeAt, nestedScene, outlineOf, sceneOf, spanOf, valueAt, withKey, withShapeKey } from "../document/time";
import type { CurveName, Entrance } from "../document/time";
import { canGrade, mergeGrade } from "../document/grade";
import type { GradeChange } from "../document/grade";
import { EFFECT_DEFS, canHaveEffects, defaultEffectValues, newEffectId } from "../document/effects";
import type { Effect, EffectKind } from "../document/effects";
import { TOUCH } from "../document/oneList";
import { canExtract, freeSoundTrack, goesOn, hasRoom, hasSound, keepTracks, nameTrack, newTrackId, ownTracks, settleTracks, soundOff, stepped } from "../document/tracks";
import type { CreatePresetFrameArgs } from "./presets";
import { setPages, setView, addPage, reorderPages } from "./pages";
import { boardsOf, openBoard } from "../document/boards";
import { extractPayload } from "../document/clipboard";
import { addMedia, inside, keepFootage, moveMedia, newFolder, relinkFiles, removeMedia, renameMedia } from "./media";
import type { AddMediaArgs, MoveMediaArgs, NewFolderArgs, RelinkFilesArgs, RemoveMediaArgs, RenameMediaArgs } from "./media";
import { flipElements } from "./flip";
import type { FlipArgs } from "./flip";
import { addBoard, deleteBoard, moveBoard, moveToBoard, openBoardCmd, renameBoard } from "./boards";
import type { AddBoardArgs, DeleteBoardArgs, MoveBoardArgs, MoveToBoardArgs, OpenBoardArgs, RenameBoardArgs } from "./boards";
import { addBrandColour, changeBrandColour, makeBrandKit, removeBrandColour, setBrand } from "./brand";
import type { AddBrandColourArgs, ChangeBrandColourArgs, MakeBrandKitArgs, RemoveBrandColourArgs, SetBrandArgs } from "./brand";
import { changeBrandKit, makeDesignSystem, setDesignSystem, useKit } from "./designSystem";
import type { ChangeBrandKitArgs, MakeDesignSystemArgs, SetDesignSystemArgs, UseKitArgs } from "./designSystem";
import type { SetPagesArgs, SetViewArgs, AddPageArgs, ReorderPagesArgs } from "./pages";

/**
 * Every change to a design goes through one of these named commands.
 * The GUI calls them. Later, the AI calls the very same ones.
 * Each command is a pure function: old document in, new document out.
 */

export type Actor = "you" | "ai";

export interface CommandDef<A> {
  run: (doc: Doc, args: A) => Doc;
  label: (args: A) => string;
}

const clone = (doc: Doc): Doc => structuredClone(doc);

let counter = 0;
export const newId = (type: string): string =>
  `${type}-${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

const defaults: Record<ElementType, Partial<El>> = {
  frame: { fill: "#ffffff", radius: 0 },
  rect: { fill: "#d9d9de", radius: 0 },
  ellipse: { fill: "#d9d9de", radius: 0 },
  text: { fill: "#1b1b1f", radius: 0 },
  image: { fill: "#d9d9de", radius: 0 },
  path: { fill: "#d9d9de", stroke: "#1b1b1f", strokeWidth: 2, radius: 0 },
  group: { fill: "#00000000", radius: 0 },
  instance: { fill: "#ffffff", radius: 0 },
  video: { fill: "#000000", radius: 0 },
  sound: { fill: "#00000000", radius: 0 },
};

export const typeName: Record<ElementType, string> = {
  frame: "Frame",
  rect: "Rectangle",
  ellipse: "Ellipse",
  text: "Text",
  image: "Image",
  path: "Path",
  group: "Group",
  instance: "Component",
  video: "Clip",
  sound: "Sound",
};

function nextName(doc: Doc, type: ElementType): string {
  const n = Object.values(doc.elements).filter((e) => e.type === type).length + 1;
  return `${typeName[type]} ${n}`;
}

/** The first of "base 1", "base 2" and on that nothing in the design is called yet, such as Nested Scene 1 or Solid 2. */
export function numberedName(doc: Doc, base: string): string {
  const taken = new Set(Object.values(doc.elements).map((e) => e.name));
  let i = 1;
  while (taken.has(`${base} ${i}`)) i++;
  return `${base} ${i}`;
}

// ---- create_element ----
export interface CreateArgs {
  type: ElementType;
  x: number;
  y: number;
  width: number;
  height: number;
  parentId?: string | null;
  id?: string;
  props?: Partial<El>;
  /** Put it last among its siblings, in the order it was made, instead of where it sits along an auto layout row or column. */
  keepOrder?: boolean;
}

const createElement: CommandDef<CreateArgs> = {
  label: (a) => `Add ${typeName[a.type].toLowerCase()}`,
  run: (doc, a) => {
    // only frames can hold things, and the inside of a copy is made from its component
    if (a.parentId && (doc.elements[a.parentId]?.type !== "frame" || isDerived(a.parentId))) return doc;
    const next = clone(doc);
    const id = a.id ?? newId(a.type);
    const parentId = a.parentId ?? null;
    const parent = parentId ? doc.elements[parentId] : null;
    const el: El = {
      id,
      type: a.type,
      name: nextName(doc, a.type),
      parentId,
      x: a.x,
      y: a.y,
      width: Math.max(1, a.width),
      height: Math.max(1, a.height),
      fill: "#d9d9de",
      stroke: null,
      strokeWidth: 1,
      radius: 0,
      opacity: 1,
      blend: "normal",
      rotation: 0,
      anchorX: 0.5,
      anchorY: 0.5,
      scaleX: 100,
      scaleY: 100,
      text: a.type === "text" ? "Text" : "",
      fontSize: 16,
      fontFamily: "",
      fontWeight: 400,
      textAlign: "left",
      lineHeight: 0,
      letterSpacing: 0,
      textFixed: false,
      textStyleId: "",
      shadow: null,
      gradient: null,
      grade: null,
      effects: [],
      effectMask: null,
      effectMaskInvert: false,
      paint: {},
      layerMask: null,
      layerMaskInvert: false,
      layerMaskDisabled: false,
      link: null,
      linkKind: "",
      trigger: "",
      transition: "",
      transitionMs: 0,
      scroll: false,
      src: "",
      component: false,
      componentId: "",
      overrides: {},
      mask: false,
      maskFeather: 0,
      maskInvert: false,
      maskGrow: 0,
      locked: false,
      hidden: false,
      layout: null,
      grow: 0,
      nodes: [],
      closed: false,
      duration: 0,
      start: 0,
      end: 0,
      keys: {},
      shapeKeys: [],
      markers: [],
      clipFrom: 0,
      volume: 1,
      fadeIn: 0,
      fadeOut: 0,
      speed: 1,
      childIds: [],
      ...defaults[a.type],
      ...(a.type === "frame" && parent?.layout ? { fill: "#ffffff00" } : {}),
      ...a.props,
    };
    if (el.type === "text" && a.props && TEXT_LOOK.some((k) => k in a.props!)) {
      const m = fitText(el);
      el.width = m.width;
      el.height = m.height;
    }
    // frames and copies of components stay upright
    el.rotation = el.type === "frame" || el.type === "instance" ? 0 : tidyAngle(Number(el.rotation) || 0);
    next.elements[id] = el;
    // new things come in front; a sound in a scene goes under everything, as the music does in Edit
    const list = parentId ? next.elements[parentId].childIds : next.rootIds;
    if (el.type === "sound" && parent && parent.duration > 0) list.unshift(id);
    else list.push(id);
    if (!a.keepOrder) orderByPosition(next, parentId);
    return next;
  },
};

// ---- create_elements ----
export interface CreateManyArgs {
  /** In order: a frame comes before the things inside it. */
  items: CreateArgs[];
}

/** Many new things as one step, such as a whole screen built in one go. */
const createElements: CommandDef<CreateManyArgs> = {
  label: (a) => `Add ${a.items.length} things`,
  run: (doc, a) => {
    let next = doc;
    for (const item of a.items) next = createElement.run(next, item);
    return next;
  },
};

// ---- move_elements ----
export interface MoveArgs {
  ids: string[];
  dx: number;
  dy: number;
}

const moveElements: CommandDef<MoveArgs> = {
  label: (a) => (a.ids.length > 1 ? `Move ${a.ids.length} elements` : "Move element"),
  run: (doc, a) => {
    const next = clone(doc);
    for (const id of a.ids) {
      const el = next.elements[id];
      if (!el) continue;
      el.x += a.dx;
      el.y += a.dy;
    }
    // in an auto layout frame, moving a child past its neighbours changes the order
    for (const pid of new Set(a.ids.map((id) => next.elements[id]?.parentId))) orderByPosition(next, pid ?? null);
    return next;
  },
};

// ---- align_elements ----
/** Line things up with each other or with their frame, space them evenly, or tidy them into rows. */
export type AlignHow = "left" | "centre" | "right" | "top" | "middle" | "bottom" | "space-across" | "space-down" | "tidy";

export interface AlignArgs {
  ids: string[];
  how: AlignHow;
  /** what the edges line up to: each other (left out), or each thing on its own to the frame that holds it. One thing always uses its frame. */
  to?: "each" | "frame";
}

const alignElements: CommandDef<AlignArgs> = {
  label: (a) => ({ left: "Line up left", centre: "Line up centres", right: "Line up right", top: "Line up tops", middle: "Line up middles", bottom: "Line up bottoms", "space-across": "Space evenly across", "space-down": "Space evenly down", tidy: "Tidy up" })[a.how] ?? "Arrange",
  run: (doc, a) => {
    // things inside an auto layout frame are placed by the frame, so they stay where it puts them
    const ids = a.ids.filter((id) => doc.elements[id] && !(doc.elements[id].parentId && doc.elements[doc.elements[id].parentId!]?.layout));
    if (!ids.length) return doc;
    const boxes = new Map(ids.map((id) => [id, worldBounds(doc, id)]));
    const list = ids.map((id) => ({ id, ...boxes.get(id)! }));
    const move = new Map<string, { dx: number; dy: number }>();
    const put = (id: string, dx: number, dy: number) => {
      if (Math.abs(dx) > 0.001 || Math.abs(dy) > 0.001) move.set(id, { dx: round(dx), dy: round(dy) });
    };
    const shared = { x: Math.min(...list.map((b) => b.x)), y: Math.min(...list.map((b) => b.y)), right: Math.max(...list.map((b) => b.x + b.width)), bottom: Math.max(...list.map((b) => b.y + b.height)) };
    const toFrame = a.to === "frame" || list.length === 1;
    // what a thing's edges line up to: its own frame, or the box around everything picked
    const areaOf = (id: string) => {
      const parent = toFrame ? doc.elements[doc.elements[id].parentId ?? ""] : undefined;
      if (!parent) return shared;
      const r = worldRect(doc, parent.id);
      return { x: r.x, y: r.y, right: r.x + r.width, bottom: r.y + r.height };
    };
    const evenly = (axis: "x" | "y") => {
      if (list.length < 3) return;
      const size = axis === "x" ? "width" : "height";
      const sorted = [...list].sort((p, q) => p[axis] + p[size] / 2 - (q[axis] + q[size] / 2));
      const first = sorted[0][axis];
      const last = sorted[sorted.length - 1][axis] + sorted[sorted.length - 1][size];
      const gap = (last - first - sorted.reduce((n, b) => n + b[size], 0)) / (sorted.length - 1);
      let at = first;
      for (const b of sorted) {
        if (axis === "x") put(b.id, at - b.x, 0);
        else put(b.id, 0, at - b.y);
        at += b[size] + gap;
      }
    };
    if (a.how === "left") for (const b of list) put(b.id, areaOf(b.id).x - b.x, 0);
    else if (a.how === "right") for (const b of list) put(b.id, areaOf(b.id).right - (b.x + b.width), 0);
    else if (a.how === "centre") for (const b of list) put(b.id, (areaOf(b.id).x + areaOf(b.id).right) / 2 - (b.x + b.width / 2), 0);
    else if (a.how === "top") for (const b of list) put(b.id, 0, areaOf(b.id).y - b.y);
    else if (a.how === "bottom") for (const b of list) put(b.id, 0, areaOf(b.id).bottom - (b.y + b.height));
    else if (a.how === "middle") for (const b of list) put(b.id, 0, (areaOf(b.id).y + areaOf(b.id).bottom) / 2 - (b.y + b.height / 2));
    else if (a.how === "space-across") evenly("x");
    else if (a.how === "space-down") evenly("y");
    else if (a.how === "tidy" && list.length > 1) {
      // rows: things whose middles are close in height share a row. In a row they sit on one top with an even gap; rows stack with an even gap.
      const byHeight = [...list].sort((p, q) => p.y + p.height / 2 - (q.y + q.height / 2));
      const rows: (typeof list)[] = [];
      for (const b of byHeight) {
        const row = rows[rows.length - 1];
        const mid = b.y + b.height / 2;
        const rowTop = row ? Math.min(...row.map((r) => r.y)) : 0;
        const rowBottom = row ? Math.max(...row.map((r) => r.y + r.height)) : 0;
        if (row && mid <= rowBottom && mid >= rowTop) row.push(b);
        else rows.push([b]);
      }
      const gaps: number[] = [];
      for (const row of rows) {
        row.sort((p, q) => p.x - q.x);
        for (let i = 1; i < row.length; i++) gaps.push(row[i].x - (row[i - 1].x + row[i - 1].width));
      }
      const positive = gaps.filter((g) => g > 0);
      const gap = positive.length ? Math.round(positive.reduce((n, g) => n + g, 0) / positive.length) : 16;
      let y = shared.y;
      for (const row of rows) {
        let x = shared.x;
        const top = Math.min(...row.map((r) => r.y));
        for (const b of row) {
          put(b.id, x - b.x, y - b.y);
          x += b.width + gap;
        }
        y += Math.max(...row.map((r) => r.y + r.height - top)) + gap;
      }
    }
    if (!move.size) return doc;
    const next = clone(doc);
    for (const [id, m] of move) {
      next.elements[id].x += m.dx;
      next.elements[id].y += m.dy;
    }
    for (const pid of new Set(ids.map((id) => next.elements[id].parentId))) orderByPosition(next, pid ?? null);
    return next;
  },
};

// ---- resize_element ----
export interface ResizeArgs {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A group has no size of its own: giving it one scales everything inside it. Changes the document it is given. */
function scaleGroup(doc: Doc, id: string, width: number, height: number) {
  const el = doc.elements[id];
  const sx = Math.max(1, width) / Math.max(1, el.width);
  const sy = Math.max(1, height) / Math.max(1, el.height);
  for (const d of descendants(doc, id).map((c) => doc.elements[c])) {
    d.width = Math.max(1, d.width * sx);
    d.height = Math.max(1, d.height * sy);
    d.x *= sx;
    d.y *= sy;
  }
}

// ---- a rectangle or an ellipse turned into a free shape (#228) ----
export interface MakeEditableArgs {
  id: string;
}

/** How far a curve handle reaches to draw a quarter of a circle, as a share of its radius. */
const QUARTER = 0.5523;

/** The points of a rectangle (rounded or not) or an ellipse, as fractions of its box, going round clockwise from the top. */
export function shapeNodes(el: El): PathNode[] | null {
  const n = (x: number, y: number, ix = 0, iy = 0, ox = 0, oy = 0): PathNode => ({ x, y, ix, iy, ox, oy });
  const r4 = (v: number) => Math.round(v * 10000) / 10000;
  if (el.type === "ellipse") {
    const k = r4(QUARTER / 2);
    return [n(0.5, 0, -k, 0, k, 0), n(1, 0.5, 0, -k, 0, k), n(0.5, 1, k, 0, -k, 0), n(0, 0.5, 0, k, 0, -k)];
  }
  if (el.type !== "rect") return null;
  const r = Math.max(0, Math.min(el.radius || 0, el.width / 2, el.height / 2));
  if (!r) return [n(0, 0), n(1, 0), n(1, 1), n(0, 1)];
  const rx = r4(r / el.width);
  const ry = r4(r / el.height);
  const kx = r4((r / el.width) * QUARTER);
  const ky = r4((r / el.height) * QUARTER);
  return [
    n(rx, 0, -kx, 0, 0, 0),
    n(1 - rx, 0, 0, 0, kx, 0),
    n(1, ry, 0, -ky, 0, 0),
    n(1, 1 - ry, 0, 0, 0, ky),
    n(1 - rx, 1, kx, 0, 0, 0),
    n(rx, 1, 0, 0, -kx, 0),
    n(0, 1 - ry, 0, ky, 0, 0),
    n(0, ry, 0, 0, 0, -ky),
  ];
}

/**
 * A rectangle or an ellipse becomes a free shape whose points can be moved, looking just the same until one moves (#228).
 * Its name, colours, stroke, shadow and place stay; its rounded corners become curves.
 */
const makeEditable: CommandDef<MakeEditableArgs> = {
  label: () => "Make the shape's points movable",
  run: (doc, a) => {
    const el = doc.elements[a.id];
    const nodes = el && !el.locked ? shapeNodes(el) : null;
    if (!nodes) return doc;
    const next = clone(doc);
    const e = next.elements[a.id];
    e.type = "path";
    e.nodes = nodes;
    e.closed = true;
    e.radius = 0;
    return next;
  },
};

const resizeElement: CommandDef<ResizeArgs> = {
  label: () => "Resize element",
  run: (doc, a) => {
    const next = clone(doc);
    const el = next.elements[a.id];
    if (!el) return next;
    if (el.type === "group") {
      scaleGroup(next, a.id, a.width, a.height);
      el.x = a.x;
      el.y = a.y;
      return next;
    }
    el.x = a.x;
    el.y = a.y;
    el.width = Math.max(1, a.width);
    el.height = Math.max(1, a.height);
    if (el.type === "text") {
      // pulling a text box wider or narrower sets its width, and the words wrap inside it
      if (Math.abs(el.width - doc.elements[a.id].width) > 0.5) el.textFixed = true;
      el.height = fitText(el).height;
    }
    // sizing a frame by hand means it no longer hugs its content
    if (el.layout?.hug && (el.width !== doc.elements[a.id].width || el.height !== doc.elements[a.id].height)) el.layout = { ...el.layout, hug: false };
    return next;
  },
};

// ---- set_props ----
export interface SetPropsArgs {
  ids: string[];
  props: Partial<Omit<El, "id" | "type" | "parentId" | "childIds">>;
  label?: string;
}

const TEXT_LOOK = ["text", "fontSize", "fontFamily", "fontWeight", "lineHeight", "letterSpacing", "textFixed", "font2", "font2Words", "caps", "breaks"];

/**
 * Turn a group. A group has no body of its own, so everything inside it is swung around the middle
 * of the group and turned by the same amount.
 */
function turnGroup(doc: Doc, id: string, by: number) {
  const pivot = turnCentre(doc, id);
  for (const d of descendants(doc, id)) {
    const el = doc.elements[d];
    el.rotation = tidyAngle((el.rotation || 0) + by);
    if (el.type === "group") continue;
    // the point it turns around swings with the group, and the thing follows it
    const at = worldPos(doc, d);
    const own = pivotOf({ ...at, width: el.width, height: el.height }, anchorOf(el));
    const to = turnPoint(own.x, own.y, pivot.x, pivot.y, by);
    el.x += to.x - own.x;
    el.y += to.y - own.y;
  }
}

// ---- set_anchor ----
export interface SetAnchorArgs {
  ids: string[];
  /** Where the anchor point goes inside each box, 0 to 1 each way. Left out, that way stays. */
  x?: number;
  y?: number;
}

/**
 * Move a layer's anchor point (#60). What you see stays put: a turned layer's box shifts so the picture
 * does not jump, as After Effects' Pan Behind does. Left out, a way keeps where it was.
 */
function moveAnchor(el: El, to: { x?: number; y?: number }) {
  const was = anchorOf(el);
  const now = { x: Number.isFinite(to.x) ? to.x! : was.x, y: Number.isFinite(to.y) ? to.y! : was.y };
  const box = { x: el.x, y: el.y, width: el.width, height: el.height };
  const kept = keepInPlace(box, box, linearOf(el), now, was);
  const r2 = (v: number) => Math.round(v * 100) / 100;
  Object.assign(el, { anchorX: now.x, anchorY: now.y, x: r2(kept.x), y: r2(kept.y) });
}

/** Move the anchor point of layers. Groups and frames keep their middle for now. */
const setAnchor: CommandDef<SetAnchorArgs> = {
  label: () => "Move anchor point",
  run: (doc, a) => {
    const next = clone(doc);
    for (const id of a.ids) if (next.elements[id] && hasAnchor(next, id)) moveAnchor(next.elements[id], a);
    return next;
  },
};

const setProps: CommandDef<SetPropsArgs> = {
  label: (a) => a.label ?? "Change properties",
  run: (doc, a) => {
    const next = clone(doc);
    for (const id of a.ids) {
      const el = next.elements[id];
      if (!el) continue;
      const was = el.rotation || 0;
      if (el.type === "group" && ("width" in a.props || "height" in a.props)) {
        // a group's size is the box around what is inside: a new size scales the inside
        const { width = el.width, height = el.height } = a.props;
        scaleGroup(next, id, Number(width) || el.width, Number(height) || el.height);
      }
      // the anchor point moves the way set_anchor moves it, before any new turn, so nothing jumps
      const { anchorX, anchorY, ...props } = a.props;
      if ((anchorX !== undefined || anchorY !== undefined) && hasAnchor(next, id)) moveAnchor(el, { x: anchorX, y: anchorY });
      Object.assign(el, props);
      if ("muted" in a.props) {
        if (!a.props.muted || !hasSound(next, el)) delete el.muted;
        // turned on, it is heard: an older file, or a slider pulled all the way down, has it off with a volume of 0
        if (!a.props.muted && hasSound(next, el) && soundOff(el)) el.volume = 1;
      }
      if ("rotation" in a.props) {
        // a rotation that changes over time keeps whole turns: 360 is one full spin, and minus turns the other way
        const turn = Number(a.props.rotation) || 0;
        el.rotation = canTurn(next, id) ? (el.keys.rotation?.length ? Math.round(turn * 100) / 100 : tidyAngle(turn)) : was;
        if (el.type === "group" && el.rotation !== was) turnGroup(next, id, el.rotation - was);
      }
      if (el.type === "text" && !("height" in a.props)) {
        // a width given to text is kept, like pulling the box by hand, and the words wrap inside it
        if ("width" in a.props && !("textFixed" in a.props)) el.textFixed = true;
        // text that changes its width, how it looks or what it says gets the height it needs
        if ("width" in a.props || TEXT_LOOK.some((k) => k in a.props)) {
          const m = fitText(el);
          // text that sizes itself grows from where it is lined up: a centred caption stays centred (#16 of the gaps list)
          if (!el.textFixed && !("x" in a.props) && !("width" in a.props)) {
            if (el.textAlign === "center") el.x = Math.round(el.x + (el.width - m.width) / 2);
            else if (el.textAlign === "right") el.x = Math.round(el.x + el.width - m.width);
          }
          el.width = m.width;
          el.height = m.height;
        }
      }
    }
    return next;
  },
};

// ---- set_grade ----
export interface SetGradeArgs {
  ids: string[];
  /** Only the controls to change. null puts the colour back as it was. */
  grade: GradeChange | null;
  label?: string;
}

const setGrade: CommandDef<SetGradeArgs> = {
  label: (a) => a.label ?? (a.grade ? "Change colour" : "Reset colour"),
  run: (doc, a) => {
    const ids = a.ids.filter((id) => doc.elements[id] && canGrade(doc.elements[id]));
    if (!ids.length) return doc;
    const next = clone(doc);
    for (const id of ids) {
      const el = next.elements[id];
      el.grade = a.grade ? mergeGrade(el.grade, a.grade) : null;
    }
    return next;
  },
};

// ---- add_effect ----
export interface AddEffectArgs {
  ids: string[];
  effect: { id?: string; kind: EffectKind; on?: boolean; values?: Record<string, number> } | EffectKind;
  index?: number;
  label?: string;
}

const addEffect: CommandDef<AddEffectArgs> = {
  label: (a) => {
    const kind = typeof a.effect === "string" ? a.effect : a.effect.kind;
    return a.label ?? `Add ${EFFECT_DEFS[kind]?.label.toLowerCase() ?? "effect"}`;
  },
  run: (doc, a) => {
    const ids = a.ids.filter((id) => doc.elements[id] && canHaveEffects(doc.elements[id]));
    if (!ids.length) return doc;
    const kind = typeof a.effect === "string" ? a.effect : a.effect.kind;
    const next = clone(doc);
    for (const id of ids) {
      const el = next.elements[id];
      if (!el.effects) el.effects = [];
      const effectId = typeof a.effect !== "string" && a.effect.id && ids.length === 1 ? a.effect.id : newEffectId(kind);
      const on = typeof a.effect !== "string" && a.effect.on !== undefined ? a.effect.on : true;
      const values = {
        ...defaultEffectValues(kind),
        ...(typeof a.effect !== "string" && a.effect.values ? a.effect.values : {}),
      };
      const created: Effect = { id: effectId, kind, on, values };
      if (a.index !== undefined && a.index >= 0 && a.index <= el.effects.length) {
        el.effects.splice(a.index, 0, created);
      } else {
        el.effects.push(created);
      }
    }
    return next;
  },
};

// ---- set_effect ----
export interface SetEffectArgs {
  ids: string[];
  effectId: string;
  on?: boolean;
  values?: Record<string, number>;
  label?: string;
}

const setEffect: CommandDef<SetEffectArgs> = {
  label: (a) => a.label ?? (a.on !== undefined ? (a.on ? "Switch on effect" : "Switch off effect") : "Change effect"),
  run: (doc, a) => {
    const ids = a.ids.filter((id) => doc.elements[id] && doc.elements[id].effects?.some((e) => e.id === a.effectId));
    if (!ids.length) return doc;
    const next = clone(doc);
    for (const id of ids) {
      const el = next.elements[id];
      el.effects = (el.effects ?? []).map((e) => {
        if (e.id !== a.effectId) return e;
        return {
          ...e,
          ...(a.on !== undefined ? { on: a.on } : {}),
          ...(a.values !== undefined ? { values: { ...e.values, ...a.values } } : {}),
        };
      });
    }
    return next;
  },
};

// ---- remove_effect ----
export interface RemoveEffectArgs {
  ids: string[];
  effectId: string;
  label?: string;
}

const removeEffect: CommandDef<RemoveEffectArgs> = {
  label: (a) => a.label ?? "Remove effect",
  run: (doc, a) => {
    const ids = a.ids.filter((id) => doc.elements[id] && doc.elements[id].effects?.some((e) => e.id === a.effectId));
    if (!ids.length) return doc;
    const next = clone(doc);
    for (const id of ids) {
      const el = next.elements[id];
      el.effects = (el.effects ?? []).filter((e) => e.id !== a.effectId);
    }
    return next;
  },
};

// ---- move_effect ----
export interface MoveEffectArgs {
  ids: string[];
  effectId: string;
  toIndex?: number;
  direction?: "up" | "down";
  label?: string;
}

const moveEffect: CommandDef<MoveEffectArgs> = {
  label: (a) => a.label ?? "Reorder effects",
  run: (doc, a) => {
    const ids = a.ids.filter((id) => doc.elements[id] && doc.elements[id].effects?.some((e) => e.id === a.effectId));
    if (!ids.length) return doc;
    const next = clone(doc);
    for (const id of ids) {
      const el = next.elements[id];
      const list = [...(el.effects ?? [])];
      const fromIndex = list.findIndex((e) => e.id === a.effectId);
      if (fromIndex === -1) continue;
      let targetIndex = fromIndex;
      if (a.direction === "up") targetIndex = fromIndex - 1;
      else if (a.direction === "down") targetIndex = fromIndex + 1;
      else if (a.toIndex !== undefined) targetIndex = a.toIndex;
      targetIndex = Math.max(0, Math.min(list.length - 1, targetIndex));
      if (targetIndex === fromIndex) continue;
      const [item] = list.splice(fromIndex, 1);
      list.splice(targetIndex, 0, item);
      el.effects = list;
    }
    return next;
  },
};

// ---- set_effect_mask ----
export interface SetEffectMaskArgs {
  ids: string[];
  src: string | null;
  label?: string;
}

const setEffectMask: CommandDef<SetEffectMaskArgs> = {
  label: (a) => a.label ?? (a.src ? "Set effect mask" : "Remove effect mask"),
  run: (doc, a) => {
    const ids = a.ids.filter((id) => doc.elements[id] && canHaveEffects(doc.elements[id]));
    if (!ids.length) return doc;
    const next = clone(doc);
    for (const id of ids) {
      const el = next.elements[id];
      el.effectMask = a.src ?? null;
      if (!a.src) el.effectMaskInvert = false;
    }
    return next;
  },
};

// ---- paint_picture ----
export interface PaintPictureArgs {
  id: string;
  /** The patches a stroke changed, "column,row" to the saved picture of that patch. They replace what was there. */
  tiles: Record<string, string>;
  label?: string;
}

const paintPicture: CommandDef<PaintPictureArgs> = {
  label: (a) => a.label ?? "Paint",
  run: (doc, a) => {
    const el = doc.elements[a.id];
    const keys = Object.keys(a.tiles ?? {}).filter((k) => /^\d+,\d+$/.test(k) && typeof a.tiles[k] === "string" && a.tiles[k]);
    if (!el || el.type !== "image" || !keys.length) return doc;
    const next = clone(doc);
    const paint = { ...(next.elements[a.id].paint ?? {}) };
    for (const k of keys) paint[k] = a.tiles[k];
    next.elements[a.id].paint = paint;
    return next;
  },
};

// ---- add_paint_layer ----
export interface AddPaintLayerArgs {
  id?: string;
  /** The frame it goes in. Painting outside a frame has nowhere to land, unless it goes over a picture. */
  parentId?: string | null;
  /** A picture to lay it straight over: same place, size and turn, just above it in the layers. */
  above?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** A clear picture, as big as the layer, to paint on. */
  src: string;
  label?: string;
}

const addPaintLayer: CommandDef<AddPaintLayerArgs> = {
  label: (a) => a.label ?? "Add paint layer",
  run: (doc, a) => {
    if (!a.src) return doc;
    const under = a.above ? doc.elements[a.above] : null;
    if (a.above && under?.type !== "image") return doc;
    const parentId = under ? under.parentId : (a.parentId ?? null);
    if (!under && doc.elements[parentId ?? ""]?.type !== "frame") return doc;
    const id = a.id ?? newId("image");
    const box = under ? { x: under.x, y: under.y, width: under.width, height: under.height } : { x: a.x, y: a.y, width: a.width, height: a.height };
    const next = createElement.run(doc, { id, type: "image", parentId: parentId ?? undefined, ...box, keepOrder: !!under });
    if (next === doc || !next.elements[id]) return doc;
    const n = Object.values(next.elements).filter((e) => e.type === "image" && e.name.startsWith("Paint")).length;
    next.elements[id] = { ...next.elements[id], src: a.src, name: n ? `Paint ${n + 1}` : "Paint", rotation: under?.rotation ?? 0 };
    if (under) {
      // straight above the picture, not on top of everything
      const list = parentId ? next.elements[parentId].childIds : next.rootIds;
      list.splice(list.indexOf(id), 1);
      list.splice(list.indexOf(under.id) + 1, 0, id);
    }
    return next;
  },
};

// ---- invert_effect_mask ----
export interface InvertEffectMaskArgs {
  ids: string[];
  label?: string;
}

const invertEffectMask: CommandDef<InvertEffectMaskArgs> = {
  label: (a) => a.label ?? "Invert effect mask",
  run: (doc, a) => {
    const ids = a.ids.filter((id) => doc.elements[id] && canHaveEffects(doc.elements[id]) && doc.elements[id].effectMask);
    if (!ids.length) return doc;
    const next = clone(doc);
    for (const id of ids) {
      const el = next.elements[id];
      el.effectMaskInvert = !el.effectMaskInvert;
    }
    return next;
  },
};

// ---- remove_effect_mask ----
export interface RemoveEffectMaskArgs {
  ids: string[];
  label?: string;
}

const removeEffectMask: CommandDef<RemoveEffectMaskArgs> = {
  label: (a) => a.label ?? "Remove effect mask",
  run: (doc, a) => {
    const ids = a.ids.filter((id) => doc.elements[id] && canHaveEffects(doc.elements[id]));
    if (!ids.length) return doc;
    const next = clone(doc);
    for (const id of ids) {
      const el = next.elements[id];
      el.effectMask = null;
      el.effectMaskInvert = false;
    }
    return next;
  },
};

// ---- set_layer_mask ----
export interface SetLayerMaskArgs {
  ids: string[];
  src: string | null;
  invert?: boolean;
  disabled?: boolean;
  label?: string;
}

const setLayerMask: CommandDef<SetLayerMaskArgs> = {
  label: (a) => a.label ?? (a.src ? "Add mask" : "Remove mask"),
  run: (doc, a) => {
    const ids = a.ids.filter((id) => doc.elements[id]);
    if (!ids.length) return doc;
    const next = clone(doc);
    for (const id of ids) {
      const el = next.elements[id];
      el.layerMask = a.src ?? null;
      // painting a mask again keeps it inverted or off as it was
      el.layerMaskInvert = a.src ? (a.invert ?? el.layerMaskInvert) : false;
      el.layerMaskDisabled = a.src ? (a.disabled ?? el.layerMaskDisabled) : false;
    }
    return next;
  },
};

// ---- invert_layer_mask ----
export interface InvertLayerMaskArgs {
  ids: string[];
  label?: string;
}

const invertLayerMask: CommandDef<InvertLayerMaskArgs> = {
  label: (a) => a.label ?? "Swap what the mask hides",
  run: (doc, a) => {
    const ids = a.ids.filter((id) => doc.elements[id] && doc.elements[id].layerMask);
    if (!ids.length) return doc;
    const next = clone(doc);
    for (const id of ids) {
      const el = next.elements[id];
      el.layerMaskInvert = !el.layerMaskInvert;
    }
    return next;
  },
};

// ---- toggle_layer_mask ----
export interface ToggleLayerMaskArgs {
  ids: string[];
  label?: string;
}

const toggleLayerMask: CommandDef<ToggleLayerMaskArgs> = {
  label: (a) => a.label ?? "Turn the mask on or off",
  run: (doc, a) => {
    const ids = a.ids.filter((id) => doc.elements[id] && doc.elements[id].layerMask);
    if (!ids.length) return doc;
    const next = clone(doc);
    for (const id of ids) {
      const el = next.elements[id];
      el.layerMaskDisabled = !el.layerMaskDisabled;
    }
    return next;
  },
};

// ---- delete_elements ----
export interface DeleteArgs {
  ids: string[];
}

const deleteElements: CommandDef<DeleteArgs> = {
  label: (a) => (a.ids.length > 1 ? `Delete ${a.ids.length} elements` : "Delete element"),
  run: (doc, a) => {
    const next = clone(doc);
    for (const id of a.ids) {
      const el = next.elements[id];
      if (!el || isDerived(id)) continue; // the inside of a copy comes from its component
      for (const d of descendants(next, id)) delete next.elements[d];
      if (el.parentId && next.elements[el.parentId]) {
        const p = next.elements[el.parentId];
        p.childIds = p.childIds.filter((c) => c !== id);
      } else {
        next.rootIds = next.rootIds.filter((c) => c !== id);
      }
      delete next.elements[id];
    }
    return next;
  },
};

// ---- reparent_elements ----
export interface ReparentArgs {
  ids: string[];
  /** New parent frame, or null for the page. */
  parentId: string | null;
  /** Position in the new parent's list. Later means in front. Defaults to the front. */
  index?: number;
  /** Keep the order asked for, instead of the order things sit in on an auto layout frame. */
  keepOrder?: boolean;
  label?: string;
}

/** Move elements into another frame, out of a frame, or to a new place in the stack. Keeps them where they look. */
const reparentElements: CommandDef<ReparentArgs> = {
  label: (a) => a.label ?? "Move to another frame",
  run: (doc, a) => {
    if (a.parentId) {
      const target = doc.elements[a.parentId];
      if (!target || target.type !== "frame" || isDerived(target.id)) return doc;
      for (const id of a.ids) {
        if (id === a.parentId || descendants(doc, id).includes(a.parentId)) return doc; // would create a loop
      }
    }
    const next = clone(doc);
    const parentWorld = a.parentId ? worldPos(next, a.parentId) : { x: 0, y: 0 };
    const listOf = (pid: string | null) => (pid ? next.elements[pid].childIds : next.rootIds);
    let index = a.index ?? listOf(a.parentId).length;
    for (const id of a.ids) {
      const el = next.elements[id];
      if (!el) continue;
      const w = worldPos(next, id);
      const oldList = listOf(el.parentId);
      const from = oldList.indexOf(id);
      if (from >= 0) oldList.splice(from, 1);
      const newList = listOf(a.parentId);
      let at = index;
      if (oldList === newList && from >= 0 && from < index) at -= 1;
      at = Math.max(0, Math.min(newList.length, at));
      newList.splice(at, 0, id);
      el.parentId = a.parentId;
      el.x = w.x - parentWorld.x;
      el.y = w.y - parentWorld.y;
      index = at + 1;
    }
    // a place asked for is kept; only a plain drop is put where it sits
    if (a.index === undefined && !a.keepOrder) orderByPosition(next, a.parentId);
    return next;
  },
};

// ---- arrange_elements ----
export interface ArrangeArgs {
  ids: string[];
  /** Up is one step to the front, top is all the way. Down and bottom go back the same way. */
  to: "up" | "down" | "top" | "bottom";
}

/** Move things in front of or behind the others beside them, keeping the order they had among themselves. */
const arrangeElements: CommandDef<ArrangeArgs> = {
  label: (a) => ({ up: "Bring forward", down: "Send backward", top: "Bring to front", bottom: "Send to back" })[a.to],
  run: (doc, a) => {
    const next = clone(doc);
    let changed = false;
    const parents = new Set(a.ids.filter((id) => next.elements[id]).map((id) => next.elements[id].parentId));
    for (const pid of parents) {
      const list = pid ? next.elements[pid].childIds : next.rootIds;
      const moving = new Set(a.ids.filter((id) => next.elements[id]?.parentId === pid));
      const before = list.join();
      if (a.to === "top" || a.to === "bottom") {
        const rest = list.filter((id) => !moving.has(id));
        const mine = list.filter((id) => moving.has(id));
        list.splice(0, list.length, ...(a.to === "top" ? [...rest, ...mine] : [...mine, ...rest]));
      } else if (pid && next.elements[pid].duration > 0) {
        // in a scene, past the next one that is on screen at the same time: going past any other would show nothing
        list.splice(0, list.length, ...stepped(next, next.elements[pid], [...moving], a.to === "up" ? "front" : "back"));
      } else if (a.to === "up") {
        // later in the list is in front: swap each with the one in front of it, front first so they do not leapfrog
        for (let i = list.length - 2; i >= 0; i--) {
          if (moving.has(list[i]) && !moving.has(list[i + 1])) [list[i], list[i + 1]] = [list[i + 1], list[i]];
        }
      } else {
        for (let i = 1; i < list.length; i++) {
          if (moving.has(list[i]) && !moving.has(list[i - 1])) [list[i], list[i - 1]] = [list[i - 1], list[i]];
        }
      }
      if (list.join() !== before) changed = true;
    }
    return changed ? next : doc;
  },
};

// ---- paste_elements ----
export interface PasteArgs {
  payload: ClipPayload;
  /** A frame to paste into, or null for the page. */
  parentId: string | null;
  /** Move the pasted pieces by this much from where they were copied. */
  dx?: number;
  dy?: number;
  /** New ids for the pasted pieces, if the caller needs to know them. */
  idMap?: Record<string, string>;
  /** A duplicate: each copy goes right above the piece it came from, not on top of everything. */
  above?: boolean;
  /** Into a frame that plays: the track the pasted clips go on, and the second the first of them starts at. */
  track?: TrackRef;
  at?: number;
  label?: string;
}

/** Make new copies of copied elements. Links between copied pieces are kept inside the copy. */
const pasteElements: CommandDef<PasteArgs> = {
  label: (a) => a.label ?? (a.payload.rootIds.length > 1 ? `Paste ${a.payload.rootIds.length} elements` : "Paste"),
  run: (doc, a) => {
    if (a.parentId && (doc.elements[a.parentId]?.type !== "frame" || isDerived(a.parentId))) return doc;
    const next = clone(doc);
    const idMap: Record<string, string> = { ...(a.idMap ?? {}) };
    for (const [oldId, el] of Object.entries(a.payload.elements)) if (!isDerived(oldId)) idMap[oldId] ??= newId(el.type);
    const parentWorld = a.parentId ? worldPos(next, a.parentId) : { x: 0, y: 0 };
    const list = a.parentId ? next.elements[a.parentId].childIds : next.rootIds;
    // the track is found before the copies come in, so no row is made just for them
    const track = a.track && a.parentId && next.elements[a.parentId].duration > 0 ? findTrack(next, a.parentId, a.track) : null;
    const roomless: El[] = [];
    for (const [oldId, el] of Object.entries(a.payload.elements)) {
      if (isDerived(oldId)) continue; // a copy of an instance gets its inside from the component
      const copy: El = structuredClone(el);
      copy.id = idMap[oldId];
      copy.childIds = el.type === "instance" ? [] : el.childIds.filter((c) => idMap[c]).map((c) => idMap[c]);
      copy.link = el.link && idMap[el.link] ? idMap[el.link] : el.link && next.elements[el.link] ? el.link : null;
      if (a.payload.rootIds.includes(oldId)) {
        const o = a.payload.origins[oldId];
        copy.parentId = a.parentId;
        // clips pasted onto a track keep their place in the picture, not on the page
        const inPicture = a.track && el.parentId && playsFile(el);
        copy.x = (inPicture ? el.x : o.x - parentWorld.x) + (a.dx ?? 0);
        copy.y = (inPicture ? el.y : o.y - parentWorld.y) + (a.dy ?? 0);
        // a clip copied from another scene names a track that is not here; it goes on the one asked for, when that is of its kind
        if (track && goesOn(copy, track)) copy.track = track.id;
        // on its own track again only when there is room; else it finds one by where it is among the layers
        else if (a.parentId && copy.track) roomless.push(copy);
        const at = a.above ? list.indexOf(oldId) : -1;
        if (at >= 0) list.splice(at + 1, 0, copy.id);
        else list.push(copy.id);
      } else {
        copy.parentId = el.parentId ? idMap[el.parentId] : null;
      }
      next.elements[copy.id] = copy;
    }
    const frame = a.parentId ? next.elements[a.parentId] : null;
    if (frame && frame.duration > 0 && (a.track || a.at !== undefined)) {
      const roots = a.payload.rootIds.filter((id) => !isDerived(id)).map((id) => next.elements[idMap[id]]);
      // the pasted pieces keep their places in time against each other, and the first starts where asked
      if (a.at !== undefined && Number.isFinite(a.at)) {
        const by = round(Math.max(0, a.at) - Math.min(...roots.map((el) => el.start)));
        for (const el of roots) {
          el.start = round(el.start + by);
          if (el.end) el.end = round(el.end + by);
          for (const prop of MOVING) if (el.keys[prop]) el.keys[prop] = el.keys[prop]!.map((k) => ({ ...k, t: round(k.t + by) }));
          el.shapeKeys = el.shapeKeys.map((k) => ({ ...k, t: round(k.t + by) }));
        }
        const last = Math.max(...roots.map((el) => el.end));
        // only a scene that follows its footage grows; Motion keeps its length
        if (frame.followsFootage && last > frame.duration) frame.duration = round(last);
      }
    }
    for (const copy of roomless) {
      if (frame && hasRoom(next, frame, copy)) continue;
      delete copy.track;
      if (frame && frame.duration > 0 && isSound(copy)) copy.track = soundTrackFor(next, frame.id, copy.start, copy.end);
    }
    return next;
  },
};

// ---- tracks ----
/** A track by its place on a frame's timeline: the rows Duet shows, top first. */
export interface TrackRef {
  index: number;
}

/** Save the frame's rows as tracks, then find one. Works on a copy that is being changed. */
function findTrack(doc: Doc, frameId: string, ref: TrackRef) {
  return ownTracks(doc, frameId)[ref.index] ?? null;
}

const scene = (doc: Doc, id: string) => {
  const f = doc.elements[id];
  return f && f.type === "frame" && f.duration > 0 ? f : null;
};

export interface AddTrackArgs {
  /** The frame that plays. */
  id: string;
  /** Its place among the tracks, top first, kept inside its own part. Left out puts it on top, or for sound at the bottom. */
  index?: number;
  /** A track for sound, under the others. */
  sound?: boolean;
  name?: string;
  trackId?: string;
}

/** A new, empty track: for all that is seen, or for sound. */
const addTrack: CommandDef<AddTrackArgs> = {
  label: (a) => (a.sound ? "New audio track" : "New video track"),
  run: (doc, a) => {
    if (!scene(doc, a.id)) return doc;
    const next = clone(doc);
    const f = next.elements[a.id];
    const all = ownTracks(next, a.id);
    const seen = all.filter((t) => !t.sound).length;
    const [first, last] = a.sound ? [seen, all.length] : [0, seen];
    const at = Math.max(first, Math.min(last, Math.floor(a.index ?? (a.sound ? last : first))));
    const track: Track = { id: a.trackId ?? newTrackId(), ...(a.sound ? { sound: true } : {}) };
    if (a.name?.trim()) nameTrack(track, a.name.trim());
    f.tracks = [...all.slice(0, at), track, ...all.slice(at)];
    return next;
  },
};

export interface RenameTrackArgs {
  id: string;
  track: TrackRef;
  name: string;
}

const renameTrack: CommandDef<RenameTrackArgs> = {
  label: () => "Rename track",
  run: (doc, a) => {
    const name = String(a.name ?? "").trim();
    if (!scene(doc, a.id) || !name) return doc;
    const next = clone(doc);
    const track = findTrack(next, a.id, a.track);
    if (!track) return doc;
    const had = track.name;
    nameTrack(track, name);
    if (track.name === had) return doc;
    delete track.auto;
    return next;
  },
};

export interface SetTrackSwitchArgs {
  id: string;
  track: TrackRef;
  hidden?: boolean;
  silent?: boolean;
  /** How loud everything on it is, 0 to 1. */
  volume?: number;
}

/** Hide a track or make it silent, or undo that, or set how loud it is. It holds for everything on it, now and later. */
const setTrackSwitch: CommandDef<SetTrackSwitchArgs> = {
  label: (a) => (a.volume !== undefined ? "Track volume" : a.hidden === true ? "Hide track" : a.hidden === false ? "Show track" : a.silent === true ? "Track sound off" : "Track sound on"),
  run: (doc, a) => {
    if (!scene(doc, a.id) || (a.hidden === undefined && a.silent === undefined && a.volume === undefined)) return doc;
    const next = clone(doc);
    const track = findTrack(next, a.id, a.track);
    if (!track) return doc;
    if (a.hidden !== undefined) {
      if (a.hidden) track.hidden = true;
      else delete track.hidden;
    }
    if (a.silent !== undefined) {
      if (a.silent) track.silent = true;
      else delete track.silent;
    }
    if (a.volume !== undefined && Number.isFinite(a.volume)) {
      const v = Math.round(Math.max(0, Math.min(1, a.volume)) * 10000) / 10000;
      if (v === 1) delete track.volume;
      else track.volume = v;
    }
    return next;
  },
};

export interface DeleteTrackArgs {
  id: string;
  track: TrackRef;
}

/** Take a track away, with every clip on it. */
const deleteTrack: CommandDef<DeleteTrackArgs> = {
  label: () => "Delete track",
  run: (doc, a) => {
    if (!scene(doc, a.id)) return doc;
    const next = clone(doc);
    const track = findTrack(next, a.id, a.track);
    if (!track) return doc;
    const f = next.elements[a.id];
    const gone = f.childIds.filter((id) => next.elements[id]?.track === track.id);
    for (const id of gone) for (const d of [id, ...descendants(next, id)]) delete next.elements[d];
    f.childIds = f.childIds.filter((id) => !gone.includes(id));
    f.tracks = f.tracks!.filter((t) => t.id !== track.id);
    if (!f.tracks.length) delete f.tracks;
    return next;
  },
};

export interface SetTrackArgs {
  /** Clips or sounds in one frame that plays. */
  ids: string[];
  /** One track for all of them, or one each, in the order of ids. */
  track: TrackRef | TrackRef[];
}

/** Move clips, sounds, text or shapes onto other tracks. They keep their time. One that is not of a track's kind stays where it is. */
const setTrack: CommandDef<SetTrackArgs> = {
  label: (a) => (a.ids.length > 1 ? `Move ${a.ids.length} clips to another track` : "Move to another track"),
  run: (doc, a) => {
    const first = doc.elements[a.ids[0]];
    const frameId = first?.parentId;
    if (!frameId || !scene(doc, frameId)) return doc;
    const next = clone(doc);
    // the rows are saved once, and every thing is on its new track before any is checked for covering another:
    // moved one at a time, one could be sent back by a thing that was about to leave (#444)
    const tracks = ownTracks(next, frameId);
    const moved: string[] = [];
    for (const [i, id] of a.ids.entries()) {
      const el = next.elements[id];
      const track = tracks[(Array.isArray(a.track) ? a.track[i] : a.track)?.index];
      if (!el || el.parentId !== frameId || !goesOn(el, track) || el.track === track.id) continue;
      el.track = track.id;
      moved.push(id);
    }
    // already there, it is no step, unless the rows were saved as tracks just now, so each thing keeps its row
    if (!moved.length) return JSON.stringify(next.elements[frameId].tracks) === JSON.stringify(doc.elements[frameId].tracks) ? doc : next;
    return next;
  },
};

// ---- footage onto the timeline ----
/** One clip, sound or picture to put in a scene, already read: how long it runs and how big it is. */
export interface PlaceItem {
  id: string;
  type: "video" | "sound" | "image";
  src: string;
  name: string;
  /** How long it runs. A picture gets its own set length. */
  seconds: number;
  width: number;
  height: number;
  /** A part of a clip or sound: the second in its file where it starts (#322). Left out, from the start. */
  clipFrom?: number;
}

export interface PlaceMediaArgs {
  /** The scene. */
  id: string;
  /** In the order they go, one after another. */
  items: PlaceItem[];
  /** Where the first one starts. */
  at: number;
  /** Edit: the track dropped on. What is not of its kind goes where it would with none: a picture or clip on a new track on top, a sound on a free sound track. */
  track?: TrackRef;
  /** Edit, at the top edge of a track: a new track just above the one dropped on, so nothing is covered. */
  aside?: boolean;
  /** Edit with Cmd: what is later on the track moves along to make room, and a clip dropped inside is cut. Left out, the new ones cover what is under them. */
  push?: boolean;
  /** Motion: the new layers go just above this one. Set, there are no tracks to pick or push. */
  above?: string | null;
  /** Motion with nothing picked: the new layers go on top. */
  layers?: boolean;
}

/** The track a sound goes on when none was picked for it: the lowest sound track free at that time, or a new one at the bottom. Changes the copy it is given. */
function soundTrackFor(next: Doc, sceneId: string, start: number, end: number): string {
  const tracks = keepTracks(next, sceneId);
  const free = freeSoundTrack(next, next.elements[sceneId], start, end);
  if (free) return free.id;
  const made: Track = { id: newTrackId(), sound: true };
  next.elements[sceneId].tracks = [...tracks, made];
  return made.id;
}

/** Move a thing later or earlier in time, with its moving points. Changes the thing it is given. */
function shiftTime(el: El, by: number) {
  el.start = round(el.start + by);
  if (el.end) el.end = round(el.end + by);
  for (const prop of MOVING) if (el.keys[prop]) el.keys[prop] = el.keys[prop]!.map((k) => ({ ...k, t: round(k.t + by) }));
  el.shapeKeys = el.shapeKeys.map((k) => ({ ...k, t: round(k.t + by) }));
}

/**
 * Clips, sounds and pictures put in a scene in one step, one after another from a moment.
 * In Edit, pictures and clips go on the track dropped on, at the moment dropped, and cover what is under them;
 * with push, a drop in the middle of a clip cuts it there and what comes later on that track moves along. Sound does the same on a
 * sound track; dropped anywhere else it lands on one that is free, and a clip or picture dropped on sound gets a track on top, so
 * neither ever cuts the other. In Motion each one is a layer, above the picked layer or on top. An empty scene takes the
 * length of what comes in; otherwise a scene in Edit grows to hold the pictures and clips, a scene in Motion keeps its length, and sounds stop at its end.
 */
const placeMedia: CommandDef<PlaceMediaArgs> = {
  label: (a) => (a.items.length > 1 ? `Add ${a.items.length} clips` : "Add a clip"),
  run: (doc, a) => {
    const frame0 = scene(doc, a.id);
    const items = (a.items ?? []).filter((it) => it.seconds > 0 && !doc.elements[it.id]);
    if (!frame0 || !items.length) return doc;
    const empty = frame0.childIds.length === 0;
    const pictures = items.filter((it) => it.type !== "sound");
    const sounds = items.filter((it) => it.type === "sound");
    const motion = a.layers || a.above !== undefined;
    let next = clone(doc);
    let at = round(Math.max(0, a.at || 0));

    // Edit: the track dropped on, for what is of its kind; with aside, a new one just above it
    const tracks = motion ? [] : ownTracks(next, a.id);
    const over = a.track ? tracks[a.track.index] : undefined;
    const dropped = a.aside && over ? { id: newTrackId(), ...(over.sound ? { sound: true as const } : {}) } : over;
    const mine = (type: PlaceItem["type"]) => (dropped && goesOn({ type }, dropped) ? dropped : undefined);
    if (dropped && dropped !== over && items.some((it) => mine(it.type))) tracks.splice(tracks.indexOf(over!), 0, dropped);
    // the track the pictures and clips go on
    let trackId = mine("video")?.id ?? null;
    if (!motion && pictures.length && !trackId) {
      trackId = newTrackId();
      tracks.unshift({ id: trackId });
    }
    let soundTrack = mine("sound")?.id ?? null;
    if (!motion && sounds.length && !soundTrack) soundTrack = soundTrackFor(next, a.id, at, at + sounds.reduce((sum, it) => sum + it.seconds, 0));

    // where the new layers go in the stack, back to front
    const f = next.elements[a.id];
    const above = a.above && f.childIds.includes(a.above) ? next.elements[a.above] : null;
    // a picture or clip is never under everything because a sound was picked
    let slot = above && !isSound(above) ? f.childIds.indexOf(above.id) + 1 : f.childIds.length;
    const made: string[] = [];
    const put = (it: PlaceItem, start: number, end: number, track: string | null) => {
      const s = next.elements[a.id];
      const k = it.type === "sound" ? 0 : Math.min(s.width / it.width, s.height / it.height);
      const width = it.type === "sound" ? 1 : Math.max(1, Math.round(it.width * k));
      const height = it.type === "sound" ? 1 : Math.max(1, Math.round(it.height * k));
      next = createElement.run(next, {
        type: it.type,
        id: it.id,
        parentId: a.id,
        x: it.type === "sound" ? 0 : Math.round((s.width - width) / 2),
        y: it.type === "sound" ? 0 : Math.round((s.height - height) / 2),
        width,
        height,
        keepOrder: true,
        props: { src: it.src, name: it.name.replace(/\.[^.]+$/, ""), start, end, ...(track ? { track } : {}), ...(it.clipFrom && it.clipFrom > 0 && it.type !== "image" ? { clipFrom: it.clipFrom } : {}) },
      });
      const list = next.elements[a.id].childIds.filter((c) => c !== it.id);
      // a sound goes under everything, unless a sound is picked to put it above
      if (it.type === "sound") list.splice(above && isSound(above) ? list.indexOf(above.id) + 1 : 0, 0, it.id);
      else list.splice(Math.min(slot, list.length), 0, it.id);
      next.elements[a.id].childIds = list;
      slot++;
      made.push(it.id);
    };

    let t = at;
    for (const it of pictures) {
      const end = round(t + it.seconds);
      put(it, t, end, trackId);
      t = end;
    }
    // on a track that was already there, they cover what is under them, or push it along
    if (pictures.length && !a.aside && mine("video")) next = makeRoom.run(next, { ids: pictures.map((it) => it.id), push: a.push });
    const longest = Math.max(t, ...next.elements[a.id].childIds.map((id) => next.elements[id]).filter((el) => el.type !== "sound" && !made.includes(el.id) && el.end > el.start).map((el) => el.end));
    if (empty) next.elements[a.id].duration = round(Math.max(1, pictures.length ? t : at + sounds.reduce((sum, it) => sum + it.seconds, 0)));
    // a scene that follows its footage grows after the change; one that does not (Motion) keeps its length
    else if (frame0.followsFootage && longest > next.elements[a.id].duration) next.elements[a.id].duration = round(longest);
    // in Edit the video is as long as everything on its timeline, sound too (#426); in Motion the length is fixed, so a sound stops where the frame stops
    const grows = !!frame0.followsFootage;
    let u = at;
    for (const it of sounds) {
      const end = round(grows ? u + it.seconds : Math.min(next.elements[a.id].duration, u + it.seconds));
      if (end - u < 0.01) break;
      put(it, u, end, soundTrack);
      u = end;
    }
    if (grows && u > next.elements[a.id].duration) next.elements[a.id].duration = u;
    // sound dropped on a sound track covers the sound under it, or pushes it along, the same way
    if (sounds.length && !a.aside && mine("sound")) next = makeRoom.run(next, { ids: sounds.map((it) => it.id), push: a.push });
    return next;
  },
};

// ---- a text or a solid from the timeline ----
export type MadeKind = "text" | "solid";

export interface AddMadeArgs {
  /** The scene. */
  id: string;
  /** A text, or a solid that fills the scene with one colour. */
  kind: MadeKind;
  /** The new thing's id. */
  newId: string;
  /** Edit: the second it starts and the second it ends, on a track. Left out (Motion): it plays the whole scene, on top of the layers, like a new layer in a comp. */
  start?: number;
  end?: number;
  /** Edit: the track it goes on. Left out, a new track on top. */
  track?: TrackRef;
  /** A text's colour, white or black to read on what is under it (#431). Left out, white. */
  ink?: string;
}

/** How a new text looks in a scene that plays, from the T tool or the timeline alike: bold, a tenth of the scene's height, in the ink that reads on what is under it (#431). */
export const sceneTextLook = (sceneH: number, ink?: string) => ({
  fill: ink && /^#[0-9a-f]{6}$/i.test(ink) ? ink : "#ffffff",
  fontSize: Math.max(12, Math.round(sceneH / 10)),
  fontWeight: 700,
});

/** The colour a new solid takes: a middle grey, so it reads on light and dark alike. */
export const SOLID_FILL = "#7f7f7f";

/**
 * A text or a solid made from a right click on the timeline (#526). It goes in the scene open there, on top
 * of the layers, and shows in Layers and on the timeline at once. In Motion it plays the whole scene; in Edit it plays
 * from start to end on a track, covering what is under it, and a scene that follows its footage grows to hold it.
 */
const addMade: CommandDef<AddMadeArgs> = {
  label: (a) => (a.kind === "text" ? "Add a text" : "Add a solid"),
  run: (doc, a) => {
    const f = scene(doc, a.id);
    if (!f || !a.newId || doc.elements[a.newId] || !["text", "solid"].includes(a.kind)) return doc;
    const edit = a.start !== undefined;
    const start = edit ? round(Math.max(0, a.start!)) : 0;
    const end = edit ? round(Math.max(start + 0.1, a.end ?? start + 5)) : 0;
    let next = clone(doc);
    let track: string | null = null;
    if (edit) {
      const tracks = ownTracks(next, a.id);
      const picked = a.track ? tracks[a.track.index] : undefined;
      track = picked && !picked.sound ? picked.id : newTrackId();
      if (track !== picked?.id) tracks.unshift({ id: track });
    }
    const { width: W, height: H } = f;
    const look =
      a.kind === "solid"
        ? { type: "rect" as const, x: 0, y: 0, width: W, height: H, props: { name: numberedName(next, "Solid"), fill: SOLID_FILL } }
        : { type: "text" as const, x: 0, y: 0, width: 1, height: 1, props: { name: numberedName(next, "Text"), text: "Text", ...sceneTextLook(H, a.ink) } };
    next = createElement.run(next, { ...look, id: a.newId, parentId: a.id, keepOrder: true, props: { ...look.props, start, end, ...(track ? { track } : {}) } });
    const made = next.elements[a.newId];
    // a text takes the size of its words, then sits in the middle
    if (a.kind === "text") {
      made.x = Math.round((W - made.width) / 2);
      made.y = Math.round((H - made.height) / 2);
    }
    if (track) {
      next = makeRoom.run(next, { ids: [a.newId] });
      if (f.followsFootage && end > next.elements[a.id].duration) next.elements[a.id].duration = end;
    }
    return next;
  },
};

// ---- the canvas colour ----
export interface SetBackgroundArgs {
  /** A colour like #f4f1ea, or null for the standard dark one. */
  color: string | null;
}

const setBackground: CommandDef<SetBackgroundArgs> = {
  label: () => "Change the background",
  run: (doc, a) => {
    const color = a.color && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(a.color) ? a.color.toLowerCase() : undefined;
    if (color === doc.background) return doc;
    const next = clone(doc);
    if (color) next.background = color;
    else delete next.background;
    return next;
  },
};

// ---- text styles ----
const TEXT_FACE = ["fontFamily", "fontWeight", "fontSize", "lineHeight", "letterSpacing"] as const;

/** Text that uses this style takes its look again. Changes the document it is given. */
export function restyle(doc: Doc, styleId: string) {
  const st = doc.styles?.[styleId];
  if (!st) return;
  for (const el of Object.values(doc.elements)) {
    if (el.type !== "text" || el.textStyleId !== styleId) continue;
    for (const k of TEXT_FACE) (el as unknown as Record<string, unknown>)[k] = st[k];
    const m = fitText(el);
    el.width = m.width;
    el.height = m.height;
  }
}

export interface CreateTextStyleArgs {
  styleId: string;
  fromId: string;
  name: string;
}

const createTextStyle: CommandDef<CreateTextStyleArgs> = {
  label: (a) => `Save text style ${a.name}`,
  run: (doc, a) => {
    const el = doc.elements[a.fromId];
    if (!el || el.type !== "text") return doc;
    const next = clone(doc);
    const style: TextStyle = { name: a.name.trim() || "Text style", fontFamily: el.fontFamily, fontWeight: el.fontWeight, fontSize: el.fontSize, lineHeight: el.lineHeight, letterSpacing: el.letterSpacing };
    next.styles = { ...(next.styles ?? {}), [a.styleId]: style };
    next.elements[a.fromId].textStyleId = a.styleId;
    return next;
  },
};

export interface ApplyTextStyleArgs {
  ids: string[];
  styleId: string | null;
}

const applyTextStyle: CommandDef<ApplyTextStyleArgs> = {
  label: (a) => (a.styleId ? "Use a text style" : "Detach from the text style"),
  run: (doc, a) => {
    if (a.styleId && !doc.styles?.[a.styleId]) return doc;
    const next = clone(doc);
    for (const id of a.ids) {
      const el = next.elements[id];
      if (el?.type === "text") el.textStyleId = a.styleId ?? "";
    }
    if (a.styleId) restyle(next, a.styleId);
    return next;
  },
};

export interface UpdateTextStyleArgs {
  styleId: string;
  props: Partial<Omit<TextStyle, never>>;
}

const updateTextStyle: CommandDef<UpdateTextStyleArgs> = {
  label: (a) => `Change text style ${a.props.name ?? ""}`.trim(),
  run: (doc, a) => {
    if (!doc.styles?.[a.styleId]) return doc;
    const next = clone(doc);
    next.styles = { ...next.styles, [a.styleId]: { ...next.styles![a.styleId], ...a.props } };
    restyle(next, a.styleId);
    return next;
  },
};

export interface DeleteTextStyleArgs {
  styleId: string;
}

const deleteTextStyle: CommandDef<DeleteTextStyleArgs> = {
  label: () => "Delete text style",
  run: (doc, a) => {
    if (!doc.styles?.[a.styleId]) return doc;
    const next = clone(doc);
    const { [a.styleId]: _gone, ...rest } = next.styles!;
    void _gone;
    next.styles = rest;
    for (const el of Object.values(next.elements)) if (el.textStyleId === a.styleId) el.textStyleId = "";
    return next;
  },
};

// ---- components ----
export interface CreateComponentArgs {
  id: string;
}

const createComponent: CommandDef<CreateComponentArgs> = {
  label: () => "Make a component",
  run: (doc, a) => {
    const el = doc.elements[a.id];
    if (!canBeComponent(el)) return doc;
    const next = clone(doc);
    next.elements[a.id].component = true;
    return next;
  },
};

export interface CreateInstanceArgs {
  componentId: string;
  id: string;
  x: number;
  y: number;
  parentId?: string | null;
}

const createInstance: CommandDef<CreateInstanceArgs> = {
  label: (a) => `Add ${a.componentId ? "a copy of a component" : "an instance"}`,
  run: (doc, a) => {
    const main = doc.elements[a.componentId];
    if (!main || !main.component) return doc;
    if (a.parentId && (doc.elements[a.parentId]?.type !== "frame" || isDerived(a.parentId))) return doc;
    // never put a component inside itself
    let p: string | null | undefined = a.parentId ?? null;
    while (p) {
      if (p === main.id) return doc;
      p = doc.elements[p]?.parentId;
    }
    const next = clone(doc);
    const el: El = {
      ...structuredClone(main),
      id: a.id,
      type: "instance",
      name: main.name,
      parentId: a.parentId ?? null,
      x: a.x,
      y: a.y,
      component: false,
      componentId: main.id,
      overrides: {},
      childIds: [],
      link: null,
      linkKind: "",
      trigger: "",
      transition: "",
      transitionMs: 0,
      scroll: false,
      locked: false,
      hidden: false,
      grow: 0,
    };
    next.elements[a.id] = el;
    if (a.parentId) next.elements[a.parentId].childIds.push(a.id);
    else next.rootIds.push(a.id);
    return next;
  },
};

export interface DetachArgs {
  id: string;
}

const detachCommand: CommandDef<DetachArgs> = {
  label: () => "Detach from component",
  // the sound of a scene on its own is nothing without that scene
  run: (doc, a) => (doc.elements[a.id] && isSound(doc.elements[a.id]) ? doc : detachInstance(doc, a.id)),
};

export interface ResetArgs {
  id: string;
}

const resetOverrides: CommandDef<ResetArgs> = {
  label: () => "Reset to the component",
  run: (doc, a) => {
    if (doc.elements[a.id]?.type !== "instance") return doc;
    const next = clone(doc);
    next.elements[a.id].overrides = {};
    return next;
  },
};

// ---- set_layout ----
export interface SetLayoutArgs {
  id: string;
  layout: Layout | null;
}

const setLayout: CommandDef<SetLayoutArgs> = {
  label: (a) => (a.layout ? "Turn on auto layout" : "Turn off auto layout"),
  run: (doc, a) => {
    if (doc.elements[a.id]?.type !== "frame") return doc;
    const next = clone(doc);
    next.elements[a.id].layout = a.layout;
    orderByPosition(next, a.id); // the children keep the order they sit in
    return next;
  },
};

// ---- wrap_in_layout ----
export interface WrapArgs {
  ids: string[];
  frameId: string;
}

const wrapInLayout: CommandDef<WrapArgs> = {
  label: () => "Add auto layout",
  run: (doc, a) => {
    const els = a.ids.map((id) => doc.elements[id]).filter(Boolean);
    if (els.length === 0) return doc;
    const parentId = els[0].parentId;
    if (!els.every((e) => e.parentId === parentId)) return doc;
    const next = clone(doc);
    const list = parentId ? next.elements[parentId].childIds : next.rootIds;
    const x = Math.min(...els.map((e) => e.x));
    const y = Math.min(...els.map((e) => e.y));
    const w = Math.max(...els.map((e) => e.x + e.width)) - x;
    const h = Math.max(...els.map((e) => e.y + e.height)) - y;
    const at = Math.min(...els.map((e) => list.indexOf(e.id)).filter((i) => i >= 0));
    const frame: El = {
      id: a.frameId,
      type: "frame",
      name: nextName(doc, "frame"),
      parentId,
      x,
      y,
      width: w,
      height: h,
      fill: "#ffffff00",
      stroke: null,
      strokeWidth: 1,
      radius: 0,
      opacity: 1,
      blend: "normal",
      rotation: 0,
      anchorX: 0.5,
      anchorY: 0.5,
      scaleX: 100,
      scaleY: 100,
      text: "",
      fontSize: 16,
      fontFamily: "",
      fontWeight: 400,
      textAlign: "left",
      lineHeight: 0,
      letterSpacing: 0,
      textFixed: false,
      textStyleId: "",
      shadow: null,
      gradient: null,
      grade: null,
      effects: [],
      effectMask: null,
      effectMaskInvert: false,
      paint: {},
      layerMask: null,
      layerMaskInvert: false,
      layerMaskDisabled: false,
      link: null,
      linkKind: "",
      trigger: "",
      transition: "",
      transitionMs: 0,
      scroll: false,
      src: "",
      component: false,
      componentId: "",
      overrides: {},
      mask: false,
      maskFeather: 0,
      maskInvert: false,
      maskGrow: 0,
      locked: false,
      hidden: false,
      layout: { dir: w >= h ? "row" : "column", gap: 12, padX: 0, padY: 0, align: "start", justify: "start", hug: true },
      grow: 0,
      nodes: [],
      closed: false,
      duration: 0,
      start: 0,
      end: 0,
      keys: {},
      shapeKeys: [],
      markers: [],
      clipFrom: 0,
      volume: 1,
      fadeIn: 0,
      fadeOut: 0,
      speed: 1,
      childIds: [],
    };
    next.elements[frame.id] = frame;
    for (const id of a.ids) {
      const i = list.indexOf(id);
      if (i >= 0) list.splice(i, 1);
      const el = next.elements[id];
      el.parentId = frame.id;
      el.x -= x;
      el.y -= y;
      frame.childIds.push(id);
    }
    list.splice(Math.max(0, at), 0, frame.id);
    orderByPosition(next, frame.id);
    return next;
  },
};

// ---- group_elements ----
export interface GroupArgs {
  ids: string[];
  groupId: string;
}

const groupElements: CommandDef<GroupArgs> = {
  label: () => "Group",
  run: (doc, a) => {
    const ids = topLevelOnly(doc, a.ids.filter((id) => doc.elements[id]));
    if (ids.length === 0) return doc;
    // things picked from different places are grouped at the level they share, where they still look the same
    const chains = ids.map((id) => [...ancestors(doc, id), null]);
    const parentId = chains[0].find((p) => chains.every((c) => c.includes(p))) ?? null;
    const base = parentId ? worldPos(doc, parentId) : { x: 0, y: 0 };
    const pos = Object.fromEntries(ids.map((id) => {
      const w = worldPos(doc, id);
      return [id, { x: w.x - base.x, y: w.y - base.y }];
    }));
    const next = clone(doc);
    const list = parentId ? next.elements[parentId].childIds : next.rootIds;
    const els = ids.map((id) => next.elements[id]);
    const x = Math.min(...els.map((e) => pos[e.id].x));
    const y = Math.min(...els.map((e) => pos[e.id].y));
    const w = Math.max(...els.map((e) => pos[e.id].x + e.width)) - x;
    const h = Math.max(...els.map((e) => pos[e.id].y + e.height)) - y;
    // where each picked thing sits in the shared list: itself, or the frame or group that holds it
    const branch = (id: string) => [id, ...ancestors(doc, id)].find((b) => list.includes(b))!;
    const top = ids.reduce((best, id) => (list.indexOf(branch(id)) > list.indexOf(branch(best)) ? id : best), ids[0]);
    const topBranch = branch(top);
    const group: El = {
      id: a.groupId,
      type: "group",
      name: nextName(doc, "group"),
      parentId,
      x,
      y,
      width: w,
      height: h,
      fill: "#00000000",
      stroke: null,
      strokeWidth: 1,
      radius: 0,
      opacity: 1,
      blend: "normal",
      rotation: 0,
      anchorX: 0.5,
      anchorY: 0.5,
      scaleX: 100,
      scaleY: 100,
      text: "",
      fontSize: 16,
      fontFamily: "",
      fontWeight: 400,
      textAlign: "left",
      lineHeight: 0,
      letterSpacing: 0,
      textFixed: false,
      textStyleId: "",
      shadow: null,
      gradient: null,
      grade: null,
      effects: [],
      effectMask: null,
      effectMaskInvert: false,
      paint: {},
      layerMask: null,
      layerMaskInvert: false,
      layerMaskDisabled: false,
      link: null,
      linkKind: "",
      trigger: "",
      transition: "",
      transitionMs: 0,
      scroll: false,
      src: "",
      component: false,
      componentId: "",
      overrides: {},
      mask: false,
      maskFeather: 0,
      maskInvert: false,
      maskGrow: 0,
      locked: false,
      hidden: false,
      layout: null,
      grow: 0,
      nodes: [],
      closed: false,
      duration: 0,
      start: 0,
      end: 0,
      keys: {},
      shapeKeys: [],
      markers: [],
      clipFrom: 0,
      volume: 1,
      fadeIn: 0,
      fadeOut: 0,
      speed: 1,
      childIds: [],
    };
    next.elements[group.id] = group;
    // the group goes just above the highest picked thing, before anything is taken out
    list.splice(list.indexOf(topBranch) + 1, 0, group.id);
    // keep the stacking order they already had on the page
    const order = paintOrder(doc);
    const ordered = [...ids].sort((p, q) => order.indexOf(p) - order.indexOf(q));
    for (const id of ordered) {
      const el = next.elements[id];
      const from = el.parentId ? next.elements[el.parentId].childIds : next.rootIds;
      const i = from.indexOf(id);
      if (i >= 0) from.splice(i, 1);
      dropIfEmptyGroup(next, el.parentId);
      el.parentId = group.id;
      el.x = pos[id].x - x;
      el.y = pos[id].y - y;
      group.childIds.push(id);
    }
    return next;
  },
};

// ---- place_layers ----
/** One layer from a Photoshop file: a picture, or a group of layers, bottom first. Positions are from the file's top left. */
export interface PlacedLayer {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: number;
  blend: Blend;
  hidden: boolean;
  src?: string;
  children?: PlacedLayer[];
  shadow?: El["shadow"];
  grade?: El["grade"];
  effects?: El["effects"];
  effectMask?: El["effectMask"];
  effectMaskInvert?: El["effectMaskInvert"];
  layerMask?: El["layerMask"];
  layerMaskInvert?: El["layerMaskInvert"];
  layerMaskDisabled?: El["layerMaskDisabled"];
}

export interface PlaceLayersArgs {
  frame: { id: string; name: string; x: number; y: number; width: number; height: number };
  layers: PlacedLayer[];
}

/** A Photoshop file as one frame of its size, with its layers and groups inside in the same order. One step. */
const placeLayers: CommandDef<PlaceLayersArgs> = {
  label: (a) => `Open ${a.frame.name}`,
  run: (doc, a) => {
    const f = a.frame;
    let next = createElement.run(doc, { type: "frame", id: f.id, x: f.x, y: f.y, width: f.width, height: f.height, props: { name: f.name, fill: "#ffffff00" }, keepOrder: true });
    const look = (l: PlacedLayer) => ({ name: l.name, opacity: l.opacity, blend: l.blend, hidden: l.hidden });
    // returns the ids that made it onto the page, so a group only takes what is really there
    const place = (layers: PlacedLayer[]): string[] =>
      layers.flatMap((l) => {
        if (!l.children) {
          next = createElement.run(next, {
            type: "image",
            id: l.id,
            parentId: f.id,
            x: l.x,
            y: l.y,
            width: l.width,
            height: l.height,
            props: {
              ...look(l),
              src: l.src ?? "",
              ...(l.shadow ? { shadow: l.shadow } : {}),
              ...(l.grade ? { grade: l.grade } : {}),
              ...(l.effects && l.effects.length ? { effects: l.effects } : {}),
              ...(l.effectMask ? { effectMask: l.effectMask, effectMaskInvert: !!l.effectMaskInvert } : {}),
              ...(l.layerMask ? { layerMask: l.layerMask, layerMaskInvert: !!l.layerMaskInvert, layerMaskDisabled: !!l.layerMaskDisabled } : {}),
            },
            keepOrder: true,
          });
          return next.elements[l.id] ? [l.id] : [];
        }
        const inside = place(l.children);
        if (inside.length === 0) return [];
        next = groupElements.run(next, { ids: inside, groupId: l.id });
        if (!next.elements[l.id]) return [];
        next = clone(next);
        Object.assign(next.elements[l.id], look(l));
        return [l.id];
      });
    place(a.layers);
    return next;
  },
};

// ---- import_svg_layers ----
/** One layer from an SVG file: a shape, words, a picture, or a group (bottom first). Positions are from the frame's top left. */
export interface SvgLayer {
  id: string;
  type: "rect" | "ellipse" | "path" | "text" | "image" | "group";
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  props: Partial<El>;
  children?: SvgLayer[];
  mask?: boolean;
}

export interface ImportSvgArgs {
  frame: { id: string; name: string; x: number; y: number; width: number; height: number; parentId?: string | null };
  layers: SvgLayer[];
}

/** An SVG file as one frame with its shapes, words and pictures inside as separate layers, groups kept. One step. */
const importSvgLayers: CommandDef<ImportSvgArgs> = {
  label: (a) => `Bring in ${a.frame.name}`,
  run: (doc, a) => {
    const f = a.frame;
    let next = createElement.run(doc, { type: "frame", id: f.id, parentId: f.parentId ?? null, x: f.x, y: f.y, width: f.width, height: f.height, props: { name: f.name, fill: "#ffffff00" }, keepOrder: true });
    if (!next.elements[f.id]) return doc;
    const place = (layers: SvgLayer[]): string[] =>
      layers.flatMap((l) => {
        if (l.type !== "group") {
          next = createElement.run(next, { type: l.type, id: l.id, parentId: f.id, x: l.x, y: l.y, width: l.width, height: l.height, props: { ...l.props, name: l.name }, keepOrder: true });
          return next.elements[l.id] ? [l.id] : [];
        }
        const inside = place(l.children ?? []);
        if (inside.length === 0) return [];
        next = groupElements.run(next, { ids: inside, groupId: l.id });
        if (!next.elements[l.id]) return [];
        next = clone(next);
        Object.assign(next.elements[l.id], { ...l.props, name: l.name, ...(l.mask && inside.length > 1 ? { mask: true } : {}) });
        return [l.id];
      });
    place(a.layers);
    return next;
  },
};

/** Every id in the order it is painted, bottom first. */
function paintOrder(doc: Doc): string[] {
  const out: string[] = [];
  const walk = (ids: string[]) => {
    for (const id of ids) {
      out.push(id);
      walk(doc.elements[id]?.childIds ?? []);
    }
  };
  walk(doc.rootIds);
  return out;
}

/** A group left with nothing in it is removed, and so is a group that only held that one. */
function dropIfEmptyGroup(doc: Doc, id: string | null) {
  const g = id ? doc.elements[id] : undefined;
  if (!g || g.type !== "group" || g.childIds.length > 0) return;
  const list = g.parentId ? doc.elements[g.parentId].childIds : doc.rootIds;
  list.splice(list.indexOf(g.id), 1);
  delete doc.elements[g.id];
  dropIfEmptyGroup(doc, g.parentId);
}

// ---- make_mask ----
export interface MaskArgs {
  /** The shape the other things will show through. */
  maskId: string;
  /** The things to show through it. */
  ids: string[];
  groupId: string;
}

/** Put things in a group with a shape, so they show only inside that shape. */
const makeMask: CommandDef<MaskArgs> = {
  label: () => "Use as mask",
  run: (doc, a) => {
    const ids = a.ids.filter((id) => id !== a.maskId && doc.elements[id]);
    if (!canMask(doc.elements[a.maskId]) || ids.length === 0) return doc;
    const next = groupElements.run(doc, { ids: [a.maskId, ...ids], groupId: a.groupId });
    if (next === doc) return doc;
    const g = next.elements[a.groupId];
    // the shape goes to the bottom of the group: that is what marks it as the mask
    g.childIds = [a.maskId, ...g.childIds.filter((c) => c !== a.maskId)];
    g.mask = true;
    // in a scene that plays, the mask lives as long as what it shows, so the timeline bar is still the clip's
    const scene = sceneOf(next, a.groupId);
    if (scene) {
      const spans = ids.map((id) => spanOf(next.elements[id], scene));
      const start = Math.min(...spans.map((s) => s.start));
      const end = Math.max(...spans.map((s) => s.end));
      g.start = start;
      g.end = end < scene.duration - 0.001 ? end : 0;
      // the mask takes the place of what it shows, in the stack and on its track, not the shape's: a clip masked in Edit
      // stays on its own track, with no gap left and no new track on top (#381)
      const list = g.parentId ? next.elements[g.parentId].childIds : next.rootIds;
      const before = g.parentId ? doc.elements[g.parentId].childIds : doc.rootIds;
      const grouped = new Set([a.maskId, ...ids]);
      const front = Math.max(...ids.map((id) => before.indexOf(id)));
      if (front >= 0) {
        const at = before.slice(0, front).filter((id) => !grouped.has(id)).length;
        list.splice(list.indexOf(g.id), 1);
        list.splice(at, 0, g.id);
      }
      const tracks = new Set(ids.map((id) => next.elements[id].track));
      if (tracks.size === 1 && [...tracks][0]) g.track = [...tracks][0];
    }
    g.name = `Mask ${Object.values(doc.elements).filter((e) => e.type === "group" && e.mask).length + 1}`;
    return next;
  },
};

// ---- ungroup ----
export interface UngroupArgs {
  ids: string[];
}

const ungroup: CommandDef<UngroupArgs> = {
  label: () => "Ungroup",
  run: (doc, a) => {
    const groups = a.ids.filter((id) => doc.elements[id]?.type === "group");
    if (groups.length === 0) return doc;
    const next = clone(doc);
    for (const gid of groups) {
      const g = next.elements[gid];
      if (!g) continue;
      const list = g.parentId ? next.elements[g.parentId].childIds : next.rootIds;
      const at = list.indexOf(gid);
      for (const cid of g.childIds) {
        const c = next.elements[cid];
        c.parentId = g.parentId;
        c.x += g.x;
        c.y += g.y;
      }
      list.splice(at, 1, ...g.childIds);
      delete next.elements[gid];
    }
    return next;
  },
};

// ---- set_duration ----
export interface SetDurationArgs {
  id: string;
  /** How long the frame plays, in seconds. 0 makes it a still design again. */
  seconds: number;
}

const round = (n: number) => Math.round(n * 1000) / 1000;

const setDuration: CommandDef<SetDurationArgs> = {
  label: (a) => (a.seconds > 0 ? `Make it play for ${round(a.seconds)} seconds` : "Make it a still design"),
  run: (doc, a) => {
    const el = doc.elements[a.id];
    // only a frame on the page plays: the things in it are what is seen over time
    if (!el || el.type !== "frame" || el.parentId) return doc;
    const seconds = Math.max(0, Math.min(3600, round(Number(a.seconds) || 0)));
    // a scene that follows its footage is as long as what is on it; only making it still again goes through
    if (seconds === el.duration || (el.followsFootage && seconds > 0)) return doc;
    const next = clone(doc);
    next.elements[a.id].duration = seconds;
    return next;
  },
};

// ---- follow_footage ----
export interface FollowFootageArgs {
  id: string;
  /** On: the length follows the footage, as in Edit. Off: the length stays where it is, as in Motion. */
  on: boolean;
}

const followFootage: CommandDef<FollowFootageArgs> = {
  label: (a) => (a.on ? "Length follows the footage" : "Keep the length"),
  run: (doc, a) => {
    const el = doc.elements[a.id];
    if (!el || el.type !== "frame" || el.parentId || !(el.duration > 0) || !!el.followsFootage === a.on) return doc;
    const next = clone(doc);
    if (a.on) next.elements[a.id].followsFootage = true;
    else delete next.elements[a.id].followsFootage;
    return next;
  },
};

// ---- nest_into_scene ----

interface NestArgs {
  /** Layers side by side in one scene. */
  ids: string[];
  /** The new scene's id, and the id of the row that takes the layers' place. */
  sceneId: string;
  rowId: string;
  name?: string;
}

/** Where a new scene goes on the page: to the right of everything there, at the height of the one it came from. */
function placeBeside(doc: Doc, from: El): { x: number; y: number } {
  const right = doc.rootIds.reduce((r, id) => Math.max(r, (doc.elements[id]?.x ?? 0) + (doc.elements[id]?.width ?? 0)), from.x + from.width);
  return { x: Math.round(right + 200), y: from.y };
}

/**
 * Nest into a scene (#52): the picked layers move into a new scene of their own, as long as they last, and one row,
 * a copy of that scene, takes their place in the timeline at the same time and place, so the picture looks the same.
 * The new scene is a component: change it once and every row that uses it changes.
 */
const nestIntoScene: CommandDef<NestArgs> = {
  label: () => "Nest into a scene",
  run: (doc, a) => {
    if (!canNest(doc, a.ids) || doc.elements[a.sceneId] || doc.elements[a.rowId]) return doc;
    const els = a.ids.map((id) => doc.elements[id]);
    const outer = doc.elements[els[0].parentId!];
    const spans = els.map((el) => spanOf(el, outer));
    const from = Math.min(...spans.map((s) => s.start));
    const to = Math.max(...spans.map((s) => s.end));
    if (!(to - from > 0)) return doc;
    const round = (n: number) => Math.round(n * 1000) / 1000;
    const next = clone(doc);
    const name = a.name?.trim() || numberedName(next, "Nested Scene");
    // the new scene: as big as the one the layers came from, as long as they last, see-through so what is under shows
    next.elements[a.sceneId] = {
      ...structuredClone(outer),
      id: a.sceneId,
      name,
      ...placeBeside(doc, outer),
      fill: "#00000000",
      childIds: [],
      duration: round(to - from),
      component: true,
      markers: [],
      keys: {},
      shapeKeys: [],
    };
    // the layers keep the tracks they were on, and only those come along
    const used = new Set(els.map((el) => el.track));
    next.elements[a.sceneId].tracks = (outer.tracks ?? []).filter((t) => used.has(t.id)).map((t) => ({ ...t }));
    delete next.elements[a.sceneId].followsFootage;
    delete next.elements[a.sceneId].workArea;
    next.rootIds.push(a.sceneId);
    // the layers move in, in the same order, and their times move with them so the scene starts where they did
    const order = outer.childIds.filter((id) => a.ids.includes(id));
    for (const id of order) {
      const el = next.elements[id];
      const span = spanOf(doc.elements[id], outer);
      el.parentId = a.sceneId;
      el.start = round(span.start - from);
      el.end = round(span.end - from);
      for (const p of Object.keys(el.keys) as Moving[]) el.keys[p] = el.keys[p]!.map((k) => ({ ...k, t: round(k.t - from) }));
      if (el.shapeKeys?.length) el.shapeKeys = el.shapeKeys.map((k) => ({ ...k, t: round(k.t - from) }));
      next.elements[a.sceneId].childIds.push(id);
    }
    // one row takes their place, where the front one was
    const at = outer.childIds.findIndex((id) => id === order[order.length - 1]);
    const kept = outer.childIds.filter((id) => !a.ids.includes(id));
    const before = outer.childIds.slice(0, at).filter((id) => !a.ids.includes(id)).length;
    kept.splice(before, 0, a.rowId);
    next.elements[outer.id].childIds = kept;
    next.elements[a.rowId] = {
      ...structuredClone(next.elements[a.sceneId]),
      id: a.rowId,
      type: "instance",
      name,
      parentId: outer.id,
      x: 0,
      y: 0,
      component: false,
      componentId: a.sceneId,
      overrides: {},
      childIds: [],
      start: round(from),
      end: round(to),
      clipFrom: 0,
    };
    return next;
  },
};

// ---- set_fps ----

interface SetFpsArgs {
  /** A frame that plays. */
  id: string;
  /** One of FPS_CHOICES. */
  fps: number;
}

/** A scene's frames a second (#418). 30 is left out of the file, so older scenes and new ones read the same. */
const setFps: CommandDef<SetFpsArgs> = {
  label: (a) => `${a.fps} frames a second`,
  run: (doc, a) => {
    const el = doc.elements[a.id];
    if (!el || el.type !== "frame" || el.parentId || !(el.duration > 0)) return doc;
    if (!(FPS_CHOICES as readonly number[]).includes(a.fps) || fpsOf(el) === a.fps) return doc;
    const next = clone(doc);
    if (a.fps === 30) delete next.elements[a.id].fps;
    else next.elements[a.id].fps = a.fps;
    return next;
  },
};

/** Where the last thing in a scene ends. Things that stay to the end do not set it, only where they start. 0 when nothing is timed. */
function footageEnd(doc: Doc, frame: El): number {
  let last = 0;
  const walk = (ids: string[]) => {
    for (const id of ids) {
      const el = doc.elements[id];
      if (!el) continue;
      last = Math.max(last, el.end > el.start ? el.end : el.start);
      walk(el.childIds);
    }
  };
  walk(frame.childIds);
  return round(last);
}

/** Scenes that follow their footage take the length of what is on them, after every change. An empty scene keeps its length. */
function fitFootage(doc: Doc): Doc {
  let out = doc;
  for (const id of doc.rootIds) {
    const f = doc.elements[id];
    if (!f || f.type !== "frame" || !f.followsFootage || !(f.duration > 0)) continue;
    const end = footageEnd(doc, f);
    if (end < 0.1 || end === f.duration) continue;
    const fitted: El = { ...f, duration: end };
    if (fitted.workArea) {
      const wa = { start: Math.min(fitted.workArea.start, end), end: Math.min(fitted.workArea.end, end) };
      if (wa.end - wa.start < 0.1 || (wa.start <= 0.001 && wa.end >= end - 0.001)) delete fitted.workArea;
      else fitted.workArea = wa;
    }
    out = { ...out, elements: { ...out.elements, [id]: fitted } };
  }
  return out;
}

/** How late a thing may reach in its scene: anywhere when the scene grows with its footage, else its length. */
const roomIn = (scene: El) => (scene.followsFootage ? 3600 : scene.duration);

// ---- set_timing ----
export interface SetTimingArgs {
  ids: string[];
  /** The second it appears. */
  start?: number;
  /** The second it leaves. 0 means it stays to the end. */
  end?: number;
  /** A video clip only: the second in its file where playing starts. */
  clipFrom?: number;
  /** A trim: what it does over time stays where it is instead of moving with the start. */
  keepKeys?: boolean;
}

const setTiming: CommandDef<SetTimingArgs> = {
  label: () => "Change when it shows",
  run: (doc, a) => {
    const next = clone(doc);
    let changed = false;
    for (const id of a.ids) {
      const el = next.elements[id];
      const scene = sceneOf(next, id);
      if (!el || !scene || scene.id === id) continue;
      const was = el.start;
      const room = roomIn(scene);
      if (a.start !== undefined) el.start = Math.max(0, Math.min(room, round(Number(a.start) || 0)));
      if (a.end !== undefined) el.end = Math.max(0, Math.min(room, round(Number(a.end) || 0)));
      if (el.end && el.end <= el.start) el.end = Math.min(room, round(el.start + 0.1));
      if (a.clipFrom !== undefined && slipsInside(el)) el.clipFrom = Math.max(0, round(Number(a.clipFrom) || 0));
      // what it does over time moves along with it
      const by = a.keepKeys ? 0 : el.start - was;
      if (by) for (const prop of MOVING) if (el.keys[prop]) el.keys[prop] = el.keys[prop]!.map((k) => ({ ...k, t: round(k.t + by) }));
      if (by) el.shapeKeys = el.shapeKeys.map((k) => ({ ...k, t: round(k.t + by) }));
      changed = true;
    }
    return changed ? next : doc;
  },
};

// ---- stretch_clip ----
export interface StretchClipArgs {
  id: string;
  /** Which end of the bar is being pulled. */
  edge: "start" | "end";
  /** The second of the frame it is pulled to. */
  to: number;
}

/**
 * Pull one end of a clip or sound to make it longer or shorter on the timeline while it still shows the
 * same part of its file: so it plays slower or faster. The other end stays where it is.
 */
const stretchClip: CommandDef<StretchClipArgs> = {
  label: () => "Stretch to change speed",
  run: (doc, a) => {
    const el = doc.elements[a.id];
    const scene = sceneOf(doc, a.id);
    if (!el || !scene || scene.id === a.id || !playsFile(el)) return doc;
    const span = spanOf(el, scene);
    const was = el.speed || 1;
    // the part of the file the bar shows, which stays the same
    const shown = (span.end - span.start) * was;
    const to = a.edge === "end" ? Math.min(roomIn(scene), Number(a.to) || 0) : Math.max(0, Number(a.to) || 0);
    const long = a.edge === "end" ? to - span.start : span.end - to;
    if (long <= 0) return doc;
    const speed = round(Math.max(SPEEDS.min, Math.min(SPEEDS.max, shown / long)));
    if (speed === was && to === (a.edge === "end" ? span.end : span.start)) return doc;
    const next = clone(doc);
    const e = next.elements[a.id];
    // the end lands where it was pulled to, unless that speed is too slow or too fast: then where the limit puts it
    const held = speed <= SPEEDS.min || speed >= SPEEDS.max;
    const length = held ? round(shown / speed) : long;
    if (a.edge === "end") {
      e.end = Math.min(roomIn(scene), round(span.start + length));
    } else {
      e.start = Math.max(0, round(span.end - length));
      e.end = span.end;
    }
    e.speed = speed;
    return next;
  },
};

// ---- ruler guides ----
export interface GuideArgs {
  /** "x" is a vertical line at that page pixel from the left, "y" a horizontal one. */
  axis: "x" | "y";
  at: number;
}

const withGuides = (doc: Doc, axis: "x" | "y", change: (list: number[]) => number[]): Doc => {
  const next = clone(doc);
  const g = { x: [...(next.guides?.x ?? [])], y: [...(next.guides?.y ?? [])] };
  g[axis] = change(g[axis]).sort((a, b) => a - b);
  if (g.x.length || g.y.length) next.guides = g;
  else delete next.guides;
  return next;
};

const addGuide: CommandDef<GuideArgs> = {
  label: () => "Add a guide",
  run: (doc, a) => (!Number.isFinite(a.at) || (doc.guides?.[a.axis] ?? []).some((v) => Math.abs(v - a.at) < 0.01) ? doc : withGuides(doc, a.axis, (l) => [...l, round(a.at)])),
};

export interface MoveGuideArgs extends GuideArgs {
  /** Where it is now. */
  from: number;
}

const moveGuide: CommandDef<MoveGuideArgs> = {
  label: () => "Move a guide",
  run: (doc, a) => (!Number.isFinite(a.at) || !(doc.guides?.[a.axis] ?? []).some((v) => Math.abs(v - a.from) < 0.01) ? doc : withGuides(doc, a.axis, (l) => l.map((v) => (Math.abs(v - a.from) < 0.01 ? round(a.at) : v)))),
};

const removeGuide: CommandDef<GuideArgs> = {
  label: () => "Remove a guide",
  run: (doc, a) => ((doc.guides?.[a.axis] ?? []).some((v) => Math.abs(v - a.at) < 0.01) ? withGuides(doc, a.axis, (l) => l.filter((v) => Math.abs(v - a.at) >= 0.01)) : doc),
};

// ---- comments ----
export interface AddCommentArgs {
  id?: string;
  /** Page pixels. */
  x: number;
  y: number;
  text: string;
  by?: "you" | "ai";
  /** The thing under the pin. */
  on?: string | null;
  /** An optional area or pointer drawn on the canvas with this comment. In page pixels. */
  mark?: CommentMark;
  /** A frame that plays, and the second in it the comment is about. */
  scene?: string | null;
  t?: number;
}

const addComment: CommandDef<AddCommentArgs> = {
  label: (a) => `Comment: ${a.text.trim().slice(0, 40)}`,
  run: (doc, a) => {
    const text = a.text.trim();
    if (!text || !Number.isFinite(a.x) || !Number.isFinite(a.y)) return doc;
    const next = clone(doc);
    const c: Comment = { id: a.id ?? newId("comment"), x: round(a.x), y: round(a.y), text, by: a.by ?? "you" };
    if (a.on && doc.elements[a.on]) c.on = a.on;
    if (doc.boards?.length) c.board = openBoard(doc);
    const scene = a.scene ? doc.elements[a.scene] : undefined;
    if (scene && scene.duration > 0 && Number.isFinite(a.t)) {
      c.scene = scene.id;
      c.t = Math.round(Math.max(0, Math.min(scene.duration, a.t!)) * 100) / 100;
    }
    if (a.mark && ["box", "arrow", "free"].includes(a.mark.kind) && Array.isArray(a.mark.points) && a.mark.points.length >= 2) {
      c.mark = {
        kind: a.mark.kind,
        points: a.mark.points.filter((p) => Number.isFinite(p)).map((p) => round(p)),
      };
    }
    next.comments = [...(next.comments ?? []), c];
    return next;
  },
};

export interface ResolveCommentArgs {
  id: string;
  /** What was done about it. */
  reply?: string;
}

const resolveComment: CommandDef<ResolveCommentArgs> = {
  label: () => "Resolve a comment",
  run: (doc, a) => {
    if (!doc.comments?.some((c) => c.id === a.id && !c.resolved)) return doc;
    const next = clone(doc);
    next.comments = next.comments!.map((c) => (c.id === a.id ? { ...c, resolved: true, ...(a.reply?.trim() ? { reply: a.reply.trim() } : {}) } : c));
    return next;
  },
};

/** A resolved comment made open again (#488): the same words, author, place and what was said about it. */
const reopenComment: CommandDef<{ id: string }> = {
  label: () => "Bring back a comment",
  run: (doc, a) => {
    if (!doc.comments?.some((c) => c.id === a.id && c.resolved)) return doc;
    const next = clone(doc);
    next.comments = next.comments!.map((c) => {
      if (c.id !== a.id) return c;
      const { resolved: _, ...open } = c;
      return open;
    });
    return next;
  },
};

const editComment: CommandDef<{ id: string; text: string }> = {
  label: (a) => `Edit comment: ${a.text.trim().slice(0, 40)}`,
  run: (doc, a) => {
    const text = a.text.trim();
    if (!text || !doc.comments?.some((c) => c.id === a.id && c.text !== text)) return doc;
    const next = clone(doc);
    next.comments = next.comments!.map((c) => (c.id === a.id ? { ...c, text } : c));
    return next;
  },
};

const deleteComment: CommandDef<{ id: string }> = {
  label: () => "Delete a comment",
  run: (doc, a) => {
    if (!doc.comments?.some((c) => c.id === a.id)) return doc;
    const next = clone(doc);
    next.comments = next.comments!.filter((c) => c.id !== a.id);
    if (!next.comments.length) delete next.comments;
    return next;
  },
};

// ---- work area ----
export interface SetWorkAreaArgs {
  /** The frame that plays. */
  id: string;
  start?: number;
  end?: number;
  /** Make the whole scene the work area again. */
  clear?: boolean;
}

/** Mark the part of a scene being worked on. Playing starts and stops inside it. */
const setWorkArea: CommandDef<SetWorkAreaArgs> = {
  label: (a) => (a.clear ? "Clear the work area" : a.start !== undefined && a.end === undefined ? "Start the work area here" : a.end !== undefined && a.start === undefined ? "End the work area here" : "Change the work area"),
  run: (doc, a) => {
    const frame = doc.elements[a.id];
    if (!frame || frame.type !== "frame" || !(frame.duration > 0)) return doc;
    const next = clone(doc);
    const f = next.elements[a.id];
    if (a.clear) {
      if (!f.workArea) return doc;
      delete f.workArea;
      return next;
    }
    const was = f.workArea ?? { start: 0, end: f.duration };
    let start = a.start !== undefined ? Math.max(0, Math.min(f.duration, round(Number(a.start) || 0))) : was.start;
    let end = a.end !== undefined ? Math.max(0, Math.min(f.duration, round(Number(a.end) || 0))) : was.end;
    // a new beginning past the old end makes the rest of the scene the work area; a new end before the beginning starts it from the top
    if (end - start < 0.05) {
      if (a.start !== undefined && a.end === undefined) end = f.duration;
      else if (a.end !== undefined && a.start === undefined) start = 0;
    }
    if (end - start < 0.05) return doc;
    if (start <= 0.001 && end >= f.duration - 0.001) {
      if (!f.workArea) return doc;
      delete f.workArea;
      return next;
    }
    if (f.workArea && f.workArea.start === start && f.workArea.end === end) return doc;
    f.workArea = { start, end };
    return next;
  },
};

// ---- markers ----
export const MARKER_COLORS = ["#ff6b6b", "#ffb347", "#ffd93d", "#4cd98a", "#4cc9f0", "#b68cff"];

export interface AddMarkerArgs {
  /** The frame that plays. */
  id: string;
  t: number;
  /** For a range marker: where its stretch of time ends, after t. */
  end?: number;
  name?: string;
  color?: string;
  markerId?: string;
}

/** A range's end kept inside its scene and after its start; a range shorter than a tenth of a second is a single moment. */
function rangeEnd(t: number, end: number | null | undefined, duration: number): number | undefined {
  if (end === null || end === undefined || !Number.isFinite(end)) return undefined;
  const e = round(Math.min(duration, end));
  return e - t >= 0.1 ? e : undefined;
}

/** Put a marker on a frame's timeline, at a moment or over a stretch of time. */
const addMarker: CommandDef<AddMarkerArgs> = {
  label: () => "Add a marker",
  run: (doc, a) => {
    const frame = doc.elements[a.id];
    if (!frame || frame.type !== "frame" || !(frame.duration > 0) || !Number.isFinite(a.t)) return doc;
    const next = clone(doc);
    const f = next.elements[a.id];
    const t = Math.max(0, Math.min(f.duration, round(a.t)));
    const end = rangeEnd(t, a.end, f.duration);
    const marker = { id: a.markerId ?? newId("marker"), t, ...(end !== undefined ? { end } : {}), name: a.name ?? "", color: a.color ?? MARKER_COLORS[(f.markers ?? []).length % MARKER_COLORS.length] };
    f.markers = [...(f.markers ?? []), marker].sort((x, y) => x.t - y.t);
    return next;
  },
};

export interface UpdateMarkerArgs {
  id: string;
  markerId: string;
  t?: number;
  /** A range's end; null makes it a single moment again. */
  end?: number | null;
  name?: string;
  color?: string;
}

/** Move, rename or recolour a marker, or make it a range or a moment. */
const updateMarker: CommandDef<UpdateMarkerArgs> = {
  label: (a) => (a.name !== undefined ? "Rename a marker" : a.color !== undefined ? "Colour a marker" : a.end === null ? "Make a marker a moment" : a.end !== undefined && a.t === undefined ? "Change a range marker" : "Move a marker"),
  run: (doc, a) => {
    const frame = doc.elements[a.id];
    if (!frame?.markers?.some((m) => m.id === a.markerId)) return doc;
    const next = clone(doc);
    const f = next.elements[a.id];
    f.markers = f.markers
      .map((m) => {
        if (m.id !== a.markerId) return m;
        const t = a.t !== undefined ? Math.max(0, Math.min(f.duration, round(Number(a.t) || 0))) : m.t;
        const { end: _, ...rest } = m;
        const end = rangeEnd(t, a.end === undefined ? m.end : a.end, f.duration);
        return { ...rest, t, ...(end !== undefined ? { end } : {}), ...(a.name !== undefined ? { name: String(a.name) } : {}), ...(a.color !== undefined ? { color: String(a.color) } : {}) };
      })
      .sort((x, y) => x.t - y.t);
    return next;
  },
};

export interface RemoveMarkerArgs {
  id: string;
  markerId: string;
}

const removeMarker: CommandDef<RemoveMarkerArgs> = {
  label: () => "Remove a marker",
  run: (doc, a) => {
    const frame = doc.elements[a.id];
    if (!frame?.markers?.some((m) => m.id === a.markerId)) return doc;
    const next = clone(doc);
    next.elements[a.id].markers = next.elements[a.id].markers.filter((m) => m.id !== a.markerId);
    return next;
  },
};

// ---- set_speed ----
export interface SetSpeedArgs {
  ids: string[];
  /** How fast the file plays: 1 is normal, 2 twice as fast, 0.5 half. */
  speed: number;
}

/** The slowest and fastest a clip can play. */
export const SPEEDS = { min: 0.1, max: 16 };

/** Play a clip or sound faster or slower. It keeps the same part of its file, so its bar gets shorter or longer to match. */
const setSpeed: CommandDef<SetSpeedArgs> = {
  label: (a) => `Speed ${Math.round(a.speed * 100)}%`,
  run: (doc, a) => {
    const speed = round(Math.max(SPEEDS.min, Math.min(SPEEDS.max, Number(a.speed) || 1)));
    const next = clone(doc);
    let changed = false;
    for (const id of a.ids) {
      const el = next.elements[id];
      const scene = sceneOf(next, id);
      if (!el || !scene || scene.id === id || !playsFile(el) || el.speed === speed) continue;
      const span = spanOf(el, scene);
      const was = el.speed || 1;
      // an end of 0 stays to the end of the frame; otherwise the same part of the file is shown
      if (el.end) el.end = Math.min(roomIn(scene), round(span.start + ((span.end - span.start) * was) / speed));
      el.speed = speed;
      changed = true;
    }
    return changed ? next : doc;
  },
};

// ---- set_key ----
export interface SetKeyArgs {
  ids: string[];
  prop: Moving;
  /** Seconds from the start of the frame it plays in. */
  t: number;
  v: number;
  ease?: Key["ease"];
}

const propName: Record<Moving, string> = { x: "position", y: "position", width: "size", height: "size", opacity: "opacity", rotation: "rotation", anchorX: "anchor point", anchorY: "anchor point", scaleX: "scale", scaleY: "scale", volume: "volume", trimStart: "trim start", trimEnd: "trim end", trimOffset: "trim offset", repeat: "copies", repeatX: "copies", repeatY: "copies", repeatTurn: "copies", repeatScale: "copies", repeatFade: "copies" };

const setKey: CommandDef<SetKeyArgs> = {
  label: (a) => `Set ${propName[a.prop] ?? "a value"} at ${round(a.t)}s`,
  run: (doc, a) => {
    if (!MOVING.includes(a.prop) || !Number.isFinite(a.t) || !Number.isFinite(a.v)) return doc;
    const next = clone(doc);
    let changed = false;
    for (const id of a.ids) {
      const el = next.elements[id];
      const scene = sceneOf(next, id);
      if (!el || !scene || scene.id === id) continue;
      el.keys[a.prop] = withKey(el.keys[a.prop] ?? [], { t: Math.max(0, Math.min(scene.duration, round(a.t))), v: a.v, ease: a.ease ?? "in-out" });
      changed = true;
    }
    return changed ? next : doc;
  },
};

// ---- set_keys ----
export interface SetKeysArgs {
  id: string;
  prop: Moving;
  /** Every moment of this property, replacing what was there. An empty list makes it stay as it is. */
  keys: { t: number; v: number; ease?: Key["ease"] }[];
}

const setKeys: CommandDef<SetKeysArgs> = {
  label: (a) => (a.keys.length ? `Change ${propName[a.prop] ?? "a value"} over time` : "Remove a change over time"),
  run: (doc, a) => {
    const scene = sceneOf(doc, a.id);
    if (!MOVING.includes(a.prop) || !doc.elements[a.id] || !scene || scene.id === a.id) return doc;
    const next = clone(doc);
    let keys: Key[] = [];
    for (const k of a.keys) if (Number.isFinite(k.t) && Number.isFinite(k.v)) keys = withKey(keys, { t: Math.max(0, Math.min(scene.duration, round(k.t))), v: k.v, ease: k.ease ?? "in-out" });
    if (keys.length) next.elements[a.id].keys[a.prop] = keys;
    else delete next.elements[a.id].keys[a.prop];
    return next;
  },
};

// ---- add_keys ----
export interface AddKeysArgs {
  /** Keyframes to put down, each on its own thing and property, at its own second. A keyframe already at that second is replaced. */
  keys: { id: string; prop: Moving; t: number; v: number; ease: Key["ease"]; curve?: Key["curve"] }[];
}

/** Paste keyframes: all of them in one step, so one Undo takes the whole paste back (#176). */
const addKeys: CommandDef<AddKeysArgs> = {
  label: (a) => (a.keys.length === 1 ? "Paste a keyframe" : `Paste ${a.keys.length} keyframes`),
  run: (doc, a) => {
    const next = clone(doc);
    let changed = false;
    for (const k of a.keys) {
      const el = next.elements[k.id];
      const scene = sceneOf(next, k.id);
      if (!el || !scene || scene.id === k.id || !MOVING.includes(k.prop) || !Number.isFinite(k.t) || !Number.isFinite(k.v)) continue;
      const key: Key = { t: Math.max(0, Math.min(scene.duration, round(k.t))), v: k.v, ease: k.ease ?? "in-out" };
      if (k.curve) key.curve = [...k.curve] as Key["curve"];
      el.keys[k.prop] = withKey(el.keys[k.prop] ?? [], key);
      changed = true;
    }
    return changed ? next : doc;
  },
};

// ---- set_volume_line ----
export interface SetVolumeLineArgs {
  id: string;
  /** Every volume point of the clip, replacing what was there. `curve` is the shape of the stretch arriving at this point. */
  keys: { t: number; v: number; curve?: [number, number, number, number]; lift?: [number, number] }[];
  /** Its volume when it has no points. */
  volume?: number;
  fadeIn?: number;
  fadeOut?: number;
  label?: string;
}

/** The whole volume line of one clip or sound at once: its points with their shapes, and its fades, as one step to undo. */
const setVolumeLine: CommandDef<SetVolumeLineArgs> = {
  label: (a) => a.label ?? "Change volume",
  run: (doc, a) => {
    const scene = sceneOf(doc, a.id);
    const el = doc.elements[a.id];
    if (!el || !hasSound(doc, el) || !scene || !Array.isArray(a.keys)) return doc;
    const next = clone(doc);
    const n = next.elements[a.id];
    const unit = (x: number) => Math.max(0, Math.min(1, x));
    let keys: Key[] = [];
    for (const k of a.keys) {
      if (!Number.isFinite(k.t) || !Number.isFinite(k.v)) continue;
      const c = k.curve;
      const curve = c && c.length === 4 && c.every(Number.isFinite) ? ([unit(c[0]), Math.min(4, Math.max(-3, c[1])), unit(c[2]), Math.min(4, Math.max(-3, c[3]))].map((x) => Math.round(x * 1000) / 1000) as [number, number, number, number]) : undefined;
      const l = k.lift;
      const lift = l && l.length === 2 && l.every(Number.isFinite) ? (l.map((x) => Math.round(Math.max(-2, Math.min(2, x)) * 1000) / 1000) as [number, number]) : undefined;
      keys = withKey(keys, { t: Math.max(0, Math.min(scene.duration, round(k.t))), v: Math.round(unit(k.v) * 10000) / 10000, ease: "in-out", ...(curve ? { curve } : {}), ...(lift ? { lift } : {}) });
    }
    if (keys.length) n.keys = { ...n.keys, volume: keys };
    else if (n.keys.volume) {
      n.keys = { ...n.keys };
      delete n.keys.volume;
    }
    if (a.volume !== undefined && Number.isFinite(a.volume)) n.volume = unit(a.volume);
    if (a.fadeIn !== undefined && Number.isFinite(a.fadeIn)) n.fadeIn = Math.max(0, a.fadeIn);
    if (a.fadeOut !== undefined && Number.isFinite(a.fadeOut)) n.fadeOut = Math.max(0, a.fadeOut);
    return next;
  },
};

// ---- reset_sound ----
export interface ResetSoundArgs {
  ids: string[];
}

/**
 * The sound of a video clip or a nested scene taken off to work on alone (#430): on a sound track below, at the same moment and
 * with the same trims, speed, volume and fades; the clip keeps its picture and its own sound is turned off. A clip's sound is a
 * sound clip from the same file. A nested scene's is another copy of that scene, only heard, so it follows every change in it.
 * The sound goes on the lowest sound track that is free at that time, or on a new one at the bottom.
 */
const extractAudio: CommandDef<{ ids: string[] }> = {
  label: (a) => (a.ids.length > 1 ? "Extract audio from clips" : "Extract audio"),
  run: (doc, a) => {
    const clips = (a.ids ?? []).map((id) => doc.elements[id]).filter((el) => el && canExtract(doc, el) && el.parentId && scene(doc, el.parentId));
    if (!clips.length) return doc;
    let next = clone(doc);
    for (const c of clips) {
      const sceneId = c.parentId!;
      const { start, end } = spanOf(c, next.elements[sceneId]);
      const track = soundTrackFor(next, sceneId, start, end);
      const keys: El["keys"] = c.keys.volume ? { volume: c.keys.volume } : {};
      const name = `${c.name} sound`;
      if (nestedScene(doc, c)) {
        const id = newId("instance");
        next.elements[id] = { ...structuredClone(c), id, name, onlyHeard: true, x: 0, y: 0, opacity: 1, rotation: 0, hidden: false, locked: false, childIds: [], keys: structuredClone(keys), shapeKeys: [], track };
        next.elements[sceneId].childIds.unshift(id);
      } else
        next = createElement.run(next, {
          type: "sound",
          id: newId("sound"),
          parentId: sceneId,
          x: 0,
          y: 0,
          width: 1,
          height: 1,
          keepOrder: true,
          props: { src: c.src, name, start: c.start, end: c.end, clipFrom: c.clipFrom, volume: c.volume, fadeIn: c.fadeIn, fadeOut: c.fadeOut, speed: c.speed, track, keys },
        });
      next.elements[c.id].muted = true;
    }
    return next;
  },
};

/** Puts the sound of clips back as the file is: on, full volume, no fades, no volume points. One step to undo. */
const resetSound: CommandDef<ResetSoundArgs> = {
  label: () => "Reset sound",
  run: (doc, a) => {
    const ids = a.ids.filter((id) => doc.elements[id] && hasSound(doc, doc.elements[id]) && soundChanged(doc.elements[id]));
    if (!ids.length) return doc;
    const next = clone(doc);
    for (const id of ids) {
      const n = next.elements[id];
      delete n.muted;
      n.volume = 1;
      n.fadeIn = 0;
      n.fadeOut = 0;
      if (n.keys.volume) {
        n.keys = { ...n.keys };
        delete n.keys.volume;
      }
    }
    return next;
  },
};

// ---- set_curve ----
export interface SetCurveArgs {
  ids: string[];
  props: Moving[];
  /** The moment the move arrives at: the speed of the move that ends here is what changes. */
  t: number;
  /** A ready shape, or the two handles. */
  shape: CurveName | [number, number, number, number];
}

const setCurve: CommandDef<SetCurveArgs> = {
  label: () => "Change how a move speeds up and slows down",
  run: (doc, a) => {
    const curve = typeof a.shape === "string" ? (CURVES[a.shape] ? ([...CURVES[a.shape]] as [number, number, number, number]) : null) : a.shape;
    if (!curve || curve.length !== 4 || curve.some((n) => !Number.isFinite(n))) return doc;
    // the first handle of each pair must stay inside the time of the move, or time would run backwards
    const shape: [number, number, number, number] = [Math.min(1, Math.max(0, curve[0])), Math.min(4, Math.max(-3, curve[1])), Math.min(1, Math.max(0, curve[2])), Math.min(4, Math.max(-3, curve[3]))];
    const next = clone(doc);
    let changed = false;
    for (const id of a.ids) {
      const el = next.elements[id];
      if (!el) continue;
      for (const prop of a.props) {
        const key = el.keys[prop]?.find((k, i) => i > 0 && Math.abs(k.t - a.t) <= 0.004);
        if (!key) continue;
        key.curve = shape;
        changed = true;
      }
    }
    return changed ? next : doc;
  },
};

// ---- key_now ----
export interface KeyNowArgs {
  ids: string[];
  props: Moving[];
  /** Seconds from the start of the frame it plays in. */
  t: number;
}

/** Mark the value things have at one moment, so they can be given another value at another moment. */
const keyNow: CommandDef<KeyNowArgs> = {
  label: (a) => `Mark ${propName[a.props[0]] ?? "a value"} at ${round(a.t)}s`,
  run: (doc, a) => {
    const next = clone(doc);
    let changed = false;
    for (const id of a.ids) {
      const el = next.elements[id];
      const scene = sceneOf(next, id);
      if (!el || !scene || scene.id === id) continue;
      const t = Math.max(0, Math.min(scene.duration, round(a.t)));
      for (const prop of a.props) {
        if (!MOVING.includes(prop)) continue;
        const keys = el.keys[prop] ?? [];
        el.keys[prop] = withKey(keys, { t, v: keys.length ? valueAt(keys, t) : restOf(el, prop), ease: "in-out" }, true);
        changed = true;
      }
    }
    return changed ? next : doc;
  },
};

// ---- remove_key ----
export interface RemoveKeyArgs {
  ids: string[];
  /** Leave out to clear every change over time on these things. */
  prop?: Moving;
  /** Several properties at once, instead of prop. */
  props?: Moving[];
  /** Leave out to clear every moment of that property. */
  t?: number;
}

const removeKey: CommandDef<RemoveKeyArgs> = {
  label: () => "Remove a change over time",
  run: (doc, a) => {
    const next = clone(doc);
    for (const id of a.ids) {
      const el = next.elements[id];
      if (!el) continue;
      for (const prop of a.props ?? (a.prop ? [a.prop] : MOVING)) {
        const keys = el.keys[prop];
        if (!keys) continue;
        const left = a.t === undefined ? [] : keys.filter((k) => Math.abs(k.t - a.t!) > 0.004);
        if (left.length) el.keys[prop] = left;
        else delete el.keys[prop];
      }
    }
    return next;
  },
};

// ---- move_key ----
export interface MoveKeyArgs {
  id: string;
  from: number;
  to: number;
  /** Move only these kinds of change. Leave out to move everything marked at that moment. */
  props?: Moving[];
}

const moveKey: CommandDef<MoveKeyArgs> = {
  label: () => "Move a moment",
  run: (doc, a) => {
    if (!Number.isFinite(a.from) || !Number.isFinite(a.to)) return doc;
    const el = doc.elements[a.id];
    const scene = sceneOf(doc, a.id);
    if (!el || !scene) return doc;
    const to = Math.max(0, Math.min(scene.duration, round(a.to)));
    const next = clone(doc);
    let changed = false;
    for (const prop of a.props ?? MOVING) {
      const keys = next.elements[a.id].keys[prop];
      if (!keys) continue;
      const matching = keys.filter((k) => Math.abs(k.t - a.from) <= 0.004);
      if (!matching.length) continue;
      changed = true;
      let left = keys.filter((k) => Math.abs(k.t - a.from) > 0.004);
      for (const k of matching) {
        left = withKey(left, { ...k, t: to });
      }
      next.elements[a.id].keys[prop] = left;
    }
    return changed ? next : doc;
  },
};

// ---- split_at ----
export interface SplitArgs {
  /** The frame that plays. */
  sceneId: string;
  /** The second to cut at. */
  t: number;
  /** The things to cut. Leave out to cut everything that is showing at that second. */
  ids?: string[];
  /** Names for the second halves, by the thing they were cut from. Made up when left out. */
  newIds?: Record<string, string>;
}

/** The things in a frame that are showing at one second, with room on both sides to be cut there. */
export function cuttable(doc: Doc, sceneId: string, t: number, ids?: string[]): string[] {
  const scene = doc.elements[sceneId];
  if (!scene || !(scene.duration > 0)) return [];
  return scene.childIds.filter((id) => {
    const el = doc.elements[id];
    // a nested scene cuts like a clip (#52); other groups and copies do not
    if (!el || (!nestedScene(doc, el) && (el.childIds.length || el.type === "instance")) || (ids && !ids.includes(id))) return false;
    const span = spanOf(el, scene);
    return t > span.start + 0.03 && t < span.end - 0.03;
  });
}

const splitAt: CommandDef<SplitArgs> = {
  label: () => "Cut at the playhead",
  run: (doc, a) => {
    const list = cuttable(doc, a.sceneId, a.t, a.ids);
    if (!list.length) return doc;
    const next = clone(doc);
    const scene = next.elements[a.sceneId];
    const t = round(a.t);
    for (const id of list) {
      const first = next.elements[id];
      const span = spanOf(first, scene);
      const second: El = structuredClone(first);
      second.id = a.newIds?.[id] ?? newId(first.type);
      // a nested row's inside is rebuilt from its scene
      if (first.type === "instance") second.childIds = [];
      second.start = t;
      // one that stayed to the end still does
      second.end = first.end ? span.end : 0;
      if (slipsInside(first)) second.clipFrom = round(fileTimeAt(first, span.start, t));
      first.end = t;
      next.elements[second.id] = second;
      scene.childIds.splice(scene.childIds.indexOf(id) + 1, 0, second.id);
    }
    return next;
  },
};

// ---- make_room ----
export interface MakeRoomArgs {
  /** Things that just landed on their tracks in Edit: dropped in, or dragged there. */
  ids: string[];
  /** Push what is later on their tracks along, cutting a clip they land inside. Left out, they cover what is under them. */
  push?: boolean;
  /**
   * With push, for clips moved along their own track: the second they ended at before the move. What started
   * after that is pushed along ahead of them, and nothing is cut or passed over (#452).
   */
  after?: number;
}

/**
 * Make room on their tracks for things that just landed there, so no two things on one track play at once
 * and nothing is bumped to another track. By default nothing else moves: what they land on is covered, so a
 * clip under them gets shorter, is cut in two, or goes. With push, a clip they land inside is cut there, and
 * what starts later on the track moves along by as much as they now overlap it, with no gap. Sound and picture never cut
 * each other, as they are never on one track.
 */
const makeRoom: CommandDef<MakeRoomArgs> = {
  label: (a) => (a.push ? "Push clips along" : "Cover what is under"),
  run: (doc, a) => {
    const landed = a.ids.map((id) => doc.elements[id]).filter((el): el is El => !!el && !!el.track && !!el.parentId);
    if (!landed.length) return doc;
    const sceneId = landed[0].parentId!;
    const frame0 = scene(doc, sceneId);
    if (!frame0 || !frame0.tracks?.some((t) => t.id === landed[0].track)) return doc;
    const mine = new Set(a.ids);
    let next = doc;
    // the things on the same track as these that did not land
    const groups = new Map<string, El[]>();
    for (const el of landed) {
      if (el.parentId !== sceneId) continue;
      groups.set(el.track!, [...(groups.get(el.track!) ?? []), el]);
    }
    for (const [track, group] of groups) {
      const frame = () => next.elements[sceneId];
      const others = () =>
        frame().childIds.filter((id) => {
          const el = next.elements[id];
          return !!el && !mine.has(id) && el.track === track;
        });
      // where each one lands, past the end of the scene too, since a scene that follows its footage grows to hold it
      const spans = group.map((el) => {
        const sp = spanOf(next.elements[el.id], frame());
        return { start: sp.start, end: el.end > el.start ? el.end : sp.end };
      });
      if (a.push) {
        const from = a.after ?? Math.min(...spans.map((sp) => sp.start));
        // a drop cuts the clip it lands inside; a clip moved along its track pushes what was after it, whole
        if (a.after === undefined) next = splitAt.run(next, { sceneId, t: from, ids: others() });
        next = clone(next);
        const f = frame();
        const later = others().filter((id) => spanOf(next.elements[id], f).start >= from - (a.after === undefined ? 0.001 : TOUCH));
        if (!later.length) continue;
        // only as far as they now overlap the first one after them (#452): a clip moved a little pushes a little,
        // a drop inside a clip (cut there, so the rest starts where it lands) pushes by its whole length
        const first = Math.min(...later.map((id) => spanOf(next.elements[id], f).start));
        const by = round(Math.max(...spans.map((sp) => sp.end)) - first);
        if (by <= 0) continue;
        for (const id of later) {
          const el = next.elements[id];
          const sp = spanOf(el, f);
          // one that ran to the end keeps its length as it moves on
          if (!el.end) el.end = sp.end;
          shiftTime(el, by);
        }
        continue;
      }
      for (const { start, end } of spans) {
        for (const id of others()) {
          const sp = spanOf(next.elements[id], frame());
          if (sp.end <= start + TOUCH || sp.start >= end - TOUCH) continue;
          // all of it is under: it goes
          if (sp.start >= start - TOUCH && sp.end <= end + TOUCH) {
            next = deleteElements.run(next, { ids: [id] });
            continue;
          }
          // it runs on past the far end: what is past it stays, as a clip of its own when the near part stays too
          if (sp.end > end + TOUCH) {
            const el = next.elements[id];
            if (sp.start >= start - TOUCH) {
              next = setTiming.run(next, { ids: [id], start: end, keepKeys: true, ...(playsFile(el) ? { clipFrom: fileTimeAt(el, sp.start, end) } : {}) });
              continue;
            }
            next = splitAt.run(next, { sceneId, t: end, ids: [id] });
          }
          next = setTiming.run(next, { ids: [id], end: start });
        }
      }
    }
    if (next === doc) return doc;
    // a scene that follows its footage grows to hold what was pushed along
    const f = next.elements[sceneId];
    const last = Math.max(...f.childIds.map((id) => next.elements[id].end || spanOf(next.elements[id], f).end));
    if (a.push && frame0.followsFootage && last > f.duration) {
      next = clone(next);
      next.elements[sceneId].duration = round(last);
    }
    return next;
  },
};

// ---- ripple_delete ----
export interface RippleDeleteArgs {
  ids: string[];
  /**
   * In Edit: close the gap only on the tracks they were on, so the other tracks stay where they are (#236).
   * Left out, everything after them in the scene moves back.
   */
  ownTrack?: boolean;
}

const rippleDelete: CommandDef<RippleDeleteArgs> = {
  label: () => "Delete and close the gap",
  run: (doc, a) => {
    // only things that sit straight in a frame that plays have a place in time to close
    const ids = a.ids.filter((id) => doc.elements[id] && sceneOf(doc, id)?.id === doc.elements[id].parentId);
    if (!ids.length) return doc;
    // with ownTrack, each track closes only what was taken from it
    const laneOf = (el: El) => (a.ownTrack && el.track ? el.track : "");
    const scenes = new Map<string, { start: number; end: number; lane: string }[]>();
    for (const id of ids) {
      const scene = sceneOf(doc, id)!;
      scenes.set(scene.id, (scenes.get(scene.id) ?? []).concat({ ...spanOf(doc.elements[id], scene), lane: laneOf(doc.elements[id]) }));
    }
    const next = deleteElements.run(doc, { ids });
    for (const [sceneId, spans] of scenes) {
      const frame = next.elements[sceneId];
      // stretches of time taken out, joined where they touch, so a gap is closed once
      const gapsIn = (lane: string | null) => {
        const gaps: { start: number; end: number }[] = [];
        for (const s of spans.filter((sp) => lane === null || sp.lane === lane).sort((x, y) => x.start - y.start)) {
          const last = gaps[gaps.length - 1];
          if (last && s.start <= last.end + 0.004) last.end = Math.max(last.end, s.end);
          else gaps.push({ start: s.start, end: s.end });
        }
        return gaps;
      };
      const own = a.ownTrack && spans.every((sp) => sp.lane);
      for (const c of frame.childIds) {
        const el = next.elements[c];
        const gaps = gapsIn(own ? laneOf(el) || "-" : null);
        const by = round(gaps.filter((g) => g.end <= el.start + 0.004).reduce((sum, g) => sum + (g.end - g.start), 0));
        if (!by) continue;
        shiftTime(el, -by);
      }
      // a scene that follows its footage takes the length of what is left by itself
      if (own) continue;
      const gaps = gapsIn(null);
      // the video is shorter by what was taken out
      frame.duration = Math.max(0.1, round(frame.duration - gaps.reduce((sum, g) => sum + (g.end - g.start), 0)));
      for (const c of frame.childIds) {
        const el = next.elements[c];
        if (el.end > frame.duration) el.end = frame.duration;
        if (el.start > frame.duration - 0.05) el.start = Math.max(0, round(frame.duration - 0.1));
      }
    }
    return next;
  },
};

// ---- ripple_trim ----
export interface RippleTrimArgs {
  id: string;
  /** Which edge of the clip is dragged. */
  edge: "start" | "end";
  /** Seconds the edge is dragged: plus is later, minus is earlier. */
  by: number;
}

/**
 * Drag a clip's edge in Edit and what comes after it on its track moves with it, so no gap opens and
 * nothing is covered (#236). The end edge makes the clip longer or shorter where it ends. The start edge
 * shows more or less of the start of its file while the clip stays where it starts on the timeline. Other
 * tracks stay where they are. A clip never gets shorter than a tenth of a second or starts before its file.
 */
const rippleTrim: CommandDef<RippleTrimArgs> = {
  label: () => "Trim and move the rest along",
  run: (doc, a) => {
    const el = doc.elements[a.id];
    const scene = el ? sceneOf(doc, a.id) : undefined;
    if (!el || !scene || scene.id !== el.parentId) return doc;
    const span = spanOf(el, scene);
    const speed = el.speed || 1;
    let by = Number(a.by) || 0;
    // the start edge cannot show more than the start of its file
    if (a.edge === "start" && slipsInside(el)) by = Math.max(by, -el.clipFrom / speed);
    // a clip keeps a tenth of a second at least
    by = a.edge === "end" ? Math.max(by, 0.1 - (span.end - span.start)) : Math.min(by, span.end - span.start - 0.1);
    // how much longer the clip is, which is how far the rest moves along
    const grow = round(a.edge === "end" ? by : -by);
    if (!grow) return doc;
    const next = clone(doc);
    const e = next.elements[a.id];
    if (a.edge === "start" && slipsInside(e)) e.clipFrom = Math.max(0, round(e.clipFrom + by * speed));
    e.end = round(span.end + grow);
    for (const id of next.elements[scene.id].childIds) {
      const o = next.elements[id];
      if (id === a.id || o.track !== el.track) continue;
      const sp = spanOf(o, scene);
      if (sp.start < span.end - 0.03) continue;
      // one that ran to the end keeps its length as it moves on
      if (!o.end) o.end = sp.end;
      shiftTime(o, grow);
    }
    return next;
  },
};

// ---- close_gap ----
export interface CloseGapArgs {
  /** The frame that plays. */
  sceneId: string;
  /** The track the gap is on. */
  track: string;
  /** Any second inside the empty room. */
  at: number;
}

/**
 * Close an empty gap on one track in Edit: what comes after it on that track moves back to meet what is
 * before it, or the start (#236). Other tracks stay where they are. No step when there is no gap there.
 */
const closeGap: CommandDef<CloseGapArgs> = {
  label: () => "Close the gap",
  run: (doc, a) => {
    const frame = doc.elements[a.sceneId];
    if (!frame || !(frame.duration > 0)) return doc;
    const mine = frame.childIds.filter((id) => doc.elements[id]?.track === a.track);
    const spans = mine.map((id) => ({ id, ...spanOf(doc.elements[id], frame) }));
    // the room must be empty: nothing on the track plays at that second
    if (spans.some((sp) => sp.start < a.at - 0.001 && sp.end > a.at + 0.001)) return doc;
    const from = Math.max(0, ...spans.filter((sp) => sp.end <= a.at + 0.001).map((sp) => sp.end));
    const after = spans.filter((sp) => sp.start >= a.at - 0.001);
    if (!after.length) return doc;
    const by = round(Math.min(...after.map((sp) => sp.start)) - from);
    if (by <= 0.001) return doc;
    const next = clone(doc);
    for (const sp of after) {
      const el = next.elements[sp.id];
      if (!el.end) el.end = sp.end;
      shiftTime(el, -by);
    }
    return next;
  },
};

// ---- cut_ranges ----
export interface CutRangesArgs {
  /** The frame that plays. */
  sceneId: string;
  /** Stretches of its time to take out, such as the pauses in a voice. Everything showing then goes. */
  ranges: { start: number; end: number }[];
  /** What is cut, for the history: pauses unless it is words. */
  what?: "pauses" | "words";
}

const cutRanges: CommandDef<CutRangesArgs> = {
  label: (a) => (a.what === "words" ? (a.ranges.length === 1 ? "Cut away some words" : `Cut away words in ${a.ranges.length} places`) : a.ranges.length === 1 ? "Cut away one pause" : `Cut away ${a.ranges.length} pauses`),
  run: (doc, a) => {
    const scene = doc.elements[a.sceneId];
    if (!scene || !(scene.duration > 0)) return doc;
    // the last first, so a cut never moves the time of one still to come
    const ranges = a.ranges.filter((r) => r.end - r.start > 0.01).sort((x, y) => y.start - x.start);
    let next = doc;
    for (const r of ranges) {
      next = splitAt.run(next, { sceneId: a.sceneId, t: r.end });
      next = splitAt.run(next, { sceneId: a.sceneId, t: r.start });
      const frame = next.elements[a.sceneId];
      const inside = frame.childIds.filter((id) => {
        const span = spanOf(next.elements[id], frame);
        return span.start >= r.start - 0.004 && span.end <= r.end + 0.004;
      });
      if (inside.length) next = rippleDelete.run(next, { ids: inside });
      next = fadeJoin(next, a.sceneId, r.start);
    }
    return next;
  },
};

/** Seconds of sound fade on each side of a cut, so a join never clicks or pops (#340). */
export const JOIN_FADE = 0.02;

/** The doc with every clip or sound that ends or starts at `t` fading its sound out or in, never less than it did. */
function fadeJoin(doc: Doc, sceneId: string, t: number): Doc {
  const frame = doc.elements[sceneId];
  const ends: string[] = [];
  const starts: string[] = [];
  for (const id of frame.childIds) {
    const el = doc.elements[id];
    if (!playsFile(el)) continue;
    const s = spanOf(el, frame);
    if (Math.abs(s.end - t) < 0.004) ends.push(id);
    else if (Math.abs(s.start - t) < 0.004) starts.push(id);
  }
  if (!ends.length || !starts.length) return doc;
  const elements = { ...doc.elements };
  for (const id of ends) elements[id] = { ...elements[id], fadeOut: Math.max(elements[id].fadeOut || 0, JOIN_FADE) };
  for (const id of starts) elements[id] = { ...elements[id], fadeIn: Math.max(elements[id].fadeIn || 0, JOIN_FADE) };
  return { ...doc, elements };
}

/** A caption as wide as its words, wrapping only when wider than `room`, centred on `centre`. Changes the text it is given. */
function hugCaption(el: El, centre: number, room: number) {
  el.textFixed = false;
  let m = fitText(el);
  if (m.width > room) {
    el.textFixed = true;
    el.width = room;
    m = fitText(el);
  }
  el.width = m.width;
  el.height = m.height;
  el.x = Math.round(centre - el.width / 2);
}

// ---- add_captions ----
export interface AddCaptionsArgs {
  /** The frame that plays. */
  sceneId: string;
  /** Only the words of these clips and sounds. Left out for every one with words. */
  clips?: string[];
  look: CaptionLook;
  /** How many words show at once, 1 to 6. One word always shows one. */
  per: number;
  /** The colour the word being said is lit in, or left out to leave every word alike. */
  spokenFill?: string;
}

/**
 * Captions from the words heard (#71): plain texts on a Captions track at the top, each showing while its
 * words are said. Captions made before for the same stretch are replaced, so making them again with
 * another look or another number of words just works.
 */
const addCaptions: CommandDef<AddCaptionsArgs> = {
  label: () => "Add captions",
  run: (doc, a) => {
    const f0 = scene(doc, a.sceneId);
    if (!f0) return doc;
    const look: CaptionLook = CAPTION_LOOKS.some((l) => l.key === a.look) ? a.look : "bold";
    let words = wordsOfEdit(doc, a.sceneId);
    if (a.clips?.length) words = words.filter((w) => a.clips!.includes(w.clip));
    const chunks = captionChunks(words, look === "one" ? 1 : a.per);
    if (!chunks.length) return doc;
    let next = clone(doc);
    const tracks = keepTracks(next, a.sceneId);
    let track = tracks.find((t) => t.name === CAPTIONS_TRACK);
    if (!track) {
      track = { id: newTrackId(), name: CAPTIONS_TRACK };
      next.elements[a.sceneId].tracks = [track, ...tracks];
    }
    const trackId = track.id;
    // captions already there for this stretch make way for the new ones
    const from = chunks[0].start;
    const to = chunks[chunks.length - 1].end;
    const f = next.elements[a.sceneId];
    const old = f.childIds.filter((id) => {
      const el = next.elements[id];
      if (el.type !== "text" || el.track !== trackId) return false;
      const s = spanOf(el, f);
      return s.start < to && s.end > from;
    });
    if (old.length) next = deleteElements.run(next, { ids: old });
    const props = captionProps(look, f);
    // a boxed look, one that lives by its spoken word like Dim, and a ready style light it in their own
    // colour; a look that lights no word never does
    const info = CAPTION_LOOKS.find((l) => l.key === look);
    const lit = info?.unlit ? undefined : info?.styled ? (info.lit ?? SPOKEN_COLOURS[0]) : boxedLook(look) || look === "dim" ? info?.lit : a.spokenFill;
    const width = captionRoom(f);
    const x = Math.round((f.width - width) / 2);
    const mid = captionMiddle(f);
    const made: string[] = [];
    for (const c of chunks) {
      const id = newId("text");
      const text = captionText(c.text, look);
      next = createElement.run(next, {
        type: "text",
        id,
        parentId: a.sceneId,
        x,
        y: mid,
        width,
        height: 10,
        keepOrder: true,
        props: { ...props, text, name: `Caption: ${text.slice(0, 30)}`, start: c.start, end: c.end, track: trackId, ...(c.spoken.length > 1 && (lit || props.arrive) ? { spoken: c.spoken, ...(lit ? { spokenFill: lit } : {}) } : {}) },
      });
      const el = next.elements[id];
      hugCaption(el, f.width / 2, captionRoom(f));
      el.y = Math.round(mid - el.height / 2);
      made.push(id);
    }
    return next;
  },
};

// ---- split_captions ----
export interface SplitCaptionsArgs {
  /** The frame that plays. */
  sceneId: string;
  /** How many words each caption holds, 1 to 6. */
  per: number;
}

/**
 * Split a video's captions again with another number of words each (#404), from the words heard in the
 * stretch they cover. Their style and height stay; words fixed in the Words panel come along, text typed
 * on a caption by hand goes back to what was heard.
 */
const splitCaptions: CommandDef<SplitCaptionsArgs> = {
  label: (a) => `Captions of ${a.per} word${a.per === 1 ? "" : "s"}`,
  run: (doc, a) => {
    const f0 = scene(doc, a.sceneId);
    const ids = captionsIn(doc, a.sceneId);
    if (!f0 || !ids.length) return doc;
    const old = ids.map((id) => doc.elements[id]);
    const from = Math.min(...old.map((el) => spanOf(el, f0).start));
    const to = Math.max(...old.map((el) => spanOf(el, f0).end));
    const words = wordsOfEdit(doc, a.sceneId).filter((w) => w.s >= from - 0.05 && w.s < to);
    const chunks = captionChunks(words, a.per);
    if (!chunks.length) return doc;
    // the style of a caption that lights its words, so a one-word caption does not lose the spoken colour
    const model = old.find((el) => el.spokenFill) ?? old[0];
    const style: Record<string, unknown> = { textAlign: model.textAlign };
    for (const k of CAPTION_STYLE) style[k] = (model as unknown as Record<string, unknown>)[k];
    const keepMarks = old.some((el) => /[.,;:]/.test(el.text));
    const middle = model.y + model.height / 2;
    const centre = model.x + model.width / 2;
    let next = deleteElements.run(clone(doc), { ids });
    const f = next.elements[a.sceneId];
    const made: string[] = [];
    for (const c of chunks) {
      const id = newId("text");
      const text = keepMarks ? c.text : c.text.replace(/[.,;:]+(?=\s|$)/g, "");
      next = createElement.run(next, { type: "text", id, parentId: a.sceneId, x: 0, y: 0, width: 10, height: 10, keepOrder: true, props: { name: `Caption: ${text.slice(0, 30)}`, text, start: c.start, end: c.end, track: model.track } });
      const el = next.elements[id];
      for (const [k, v] of Object.entries(style)) if (v !== undefined) (el as unknown as Record<string, unknown>)[k] = v;
      if (style.spokenFill || style.arrive) el.spoken = c.spoken;
      else delete el.spokenFill;
      hugCaption(el, centre, captionRoom(f));
      el.y = Math.round(middle - el.height / 2);
      made.push(id);
    }
    return next;
  },
};

// ---- style_captions ----
export interface StyleCaptionsArgs {
  /** Captions or any other text. */
  ids: string[];
  look: CaptionLook;
  /** A look the designer made instead of one of Duet's: its name and style at 1080. `look` is then ignored. */
  custom?: { name: string; props: Partial<El> };
}

/**
 * Give captions, or any text, one of the caption looks. The words stay as they are; a caption keeps the
 * moments its words are said, and a boxed look lights them in its own colour. Each one stays centred
 * where it was.
 */
/** A custom look sized for a frame, on top of the plain caption settings, so nothing of the old look stays behind. */
function customProps(style: Partial<El>, frame: { width: number; height: number }): Partial<El> {
  const sized = sizeLook(structuredClone(style), Math.min(frame.width, frame.height) / 1080) as Record<string, unknown>;
  const out = captionProps("bold", frame) as Record<string, unknown>;
  for (const k of CAPTION_STYLE) out[k] = sized[k];
  return out as Partial<El>;
}

const styleCaptions: CommandDef<StyleCaptionsArgs> = {
  label: (a) => `Captions look: ${a.custom?.name ?? CAPTION_LOOKS.find((l) => l.key === a.look)?.name ?? "changed"}`,
  run: (doc, a) => {
    const found = a.custom ? { key: "bold" as CaptionLook, lit: undefined, unlit: undefined } : CAPTION_LOOKS.find((l) => l.key === a.look);
    const ids = a.ids.filter((id) => doc.elements[id]?.type === "text" && !isDerived(id));
    if (!found || !ids.length) return doc;
    const next = clone(doc);
    for (const id of ids) {
      const el = next.elements[id];
      const parent = el.parentId ? next.elements[el.parentId] : null;
      const frame = parent ?? { width: 1080, height: 1080 };
      const props = a.custom ? customProps(a.custom.props, frame) : captionProps(found.key, frame);
      const middle = el.y + el.height / 2;
      const centre = el.x + el.width / 2;
      for (const [k, v] of Object.entries(props)) {
        if (v === undefined) delete (el as unknown as Record<string, unknown>)[k];
        else (el as unknown as Record<string, unknown>)[k] = v;
      }
      if (a.custom) {
        // a custom look's spoken colour, only on captions that have words to light
        if (!el.spoken?.length) delete el.spokenFill;
      } else if (el.spoken?.length) {
        if (found.lit) el.spokenFill = found.lit;
        else if (!el.spokenFill || CAPTION_LOOKS.some((l) => l.lit === el.spokenFill)) el.spokenFill = SPOKEN_COLOURS[0];
        // a look that lights no word, like one word at a time
        if (found.unlit) delete el.spokenFill;
      } else if (found.key === "dim") {
        // text with no spoken words has nothing to light, so Dim keeps it bright
        el.fill = "#ffffff";
      }
      el.textStyleId = "";
      hugCaption(el, centre, captionRoom(parent ?? { width: Math.max(el.width, 1080) }));
      el.y = Math.round(middle - el.height / 2);
    }
    return next;
  },
};

// ---- set_entrance ----
export interface SetEntranceArgs {
  ids: string[];
  /** How it arrives when it appears, or how it goes when it leaves. */
  when: "in" | "out";
  kind: Entrance;
  /** How long that takes, in seconds. */
  seconds?: number;
}

const setEntrance: CommandDef<SetEntranceArgs> = {
  label: (a) => (a.when === "in" ? "Change how it arrives" : "Change how it leaves"),
  run: (doc, a) => {
    if (!ENTRANCES.includes(a.kind)) return doc;
    const next = clone(doc);
    let changed = false;
    for (const id of a.ids) {
      const el = next.elements[id];
      const scene = sceneOf(next, id);
      if (!el || !scene || scene.id === id) continue;
      el.keys = entranceKeys(el, scene, a.when, a.kind, Math.max(0.05, Number(a.seconds) || 0.4));
      changed = true;
    }
    return changed ? next : doc;
  },
};

// ---- set_transition ----
export interface SetTransitionArgs extends ControlsAsked {
  /** The clips coming in: each has the transition at the cut just before it. */
  ids: string[];
  /** "cut" takes the transition away and leaves a plain cut. */
  kind: CutMoveKind | "cut";
  /** How long it lasts, in seconds. Left out, it keeps its length, or a new one gets the usual length. */
  seconds?: number;
  /** The name of the step in history, when the caller knows a better one (Reset). */
  label?: string;
}

const setTransition: CommandDef<SetTransitionArgs> = {
  label: (a) =>
    a.label ??
    (a.kind === "cut"
      ? "Take the transition away"
      : a.ids.length === 1 && CONTROL_KEYS.some((k) => a[k] !== undefined)
        ? `Change the ${(CUT_MOVE_NAMES[a.kind] ?? "transition").toLowerCase()}`
        : `${CUT_MOVE_NAMES[a.kind] ?? "Transition"} at the cut`),
  run: (doc, a) => {
    if (a.kind !== "cut" && !CUT_MOVES.includes(a.kind)) return doc;
    const next = clone(doc);
    let changed = false;
    for (const id of a.ids) {
      const el = next.elements[id];
      const scene = sceneOf(next, id);
      if (!el || !scene || !canCut(el)) continue;
      if (a.kind === "cut") {
        if (!el.cutIn) continue;
        delete el.cutIn;
        changed = true;
        continue;
      }
      if (!clipBefore(next, el, scene)) continue;
      const asked = Number(a.seconds);
      const seconds = Math.min(CUT_MOVE_MAX, Math.max(CUT_MOVE_MIN, Number.isFinite(asked) && asked > 0 ? asked : (el.cutIn?.seconds ?? usualSeconds(a.kind))));
      // a control left out keeps its value, if the new kind has it too; one given as null goes back to usual
      const controls: ControlsAsked = { ...el.cutIn };
      for (const k of CONTROL_KEYS) if (a[k] !== undefined) (controls as Record<string, unknown>)[k] = a[k];
      el.cutIn = { kind: a.kind, seconds: Math.round(seconds * 100) / 100, ...cleanControls(a.kind, controls) };
      changed = true;
    }
    return changed ? next : doc;
  },
};

const createPresetFrameDef: CommandDef<CreatePresetFrameArgs> = {
  label: (a) => `Add ${a.preset.name.toLowerCase()} frame`,
  run: (doc, a) => {
    const x = a.x ?? (a.center ? Math.round(a.center.x - a.preset.width / 2) : 0);
    const y = a.y ?? (a.center ? Math.round(a.center.y - a.preset.height / 2) : 0);
    return createElement.run(doc, {
      type: "frame",
      id: a.id,
      x,
      y,
      width: a.preset.width,
      height: a.preset.height,
      props: { name: a.preset.name },
    });
  },
};

// ---- set_shape_key ----
export interface SetShapeKeyArgs {
  id: string;
  /** Seconds from the start of the frame it plays in. */
  t: number;
  /** The outline at that moment, in pixels inside the parent. Left out: the outline as it is now. */
  points?: ShapeKey["points"];
  ease?: Key["ease"];
}

/**
 * Make a drawn shape's outline be this at one moment. The first key on a shape also keeps the outline it
 * had until now, at the first moment of its time, so there is something to blend from.
 */
const setShapeKey: CommandDef<SetShapeKeyArgs> = {
  label: () => "Change the shape at this moment",
  run: (doc, a) => {
    const el = doc.elements[a.id];
    const scene = sceneOf(doc, a.id);
    if (!el || el.type !== "path" || !scene || scene.id === a.id) return doc;
    const at = Math.max(0, Math.min(scene.duration, round(Number(a.t) || 0)));
    const next = clone(doc);
    const me = next.elements[a.id];
    const now = a.points ?? outlineOf(el);
    if (!me.shapeKeys.length) {
      const first = spanOf(el, scene).start;
      if (Math.abs(first - at) > 0.004) me.shapeKeys = withShapeKey(me.shapeKeys, { t: first, points: outlineOf(el), ease: "in-out" });
    }
    me.shapeKeys = withShapeKey(me.shapeKeys, { t: at, points: now, ease: a.ease ?? "in-out" });
    return next;
  },
};

// ---- remove_shape_key ----
export interface RemoveShapeKeyArgs {
  id: string;
  t: number;
}

/** Take away the outline kept at one moment. With none left, the shape stays as it was last drawn. */
const removeShapeKey: CommandDef<RemoveShapeKeyArgs> = {
  label: () => "Remove a shape key",
  run: (doc, a) => {
    const el = doc.elements[a.id];
    if (!el || !el.shapeKeys.some((k) => Math.abs(k.t - a.t) <= 0.004)) return doc;
    const next = clone(doc);
    const me = next.elements[a.id];
    me.shapeKeys = me.shapeKeys.filter((k) => Math.abs(k.t - a.t) > 0.004);
    return next;
  },
};

// ---- page view commands ----
const setPagesDef: CommandDef<SetPagesArgs> = {
  label: (a) => (a.on ? "Use pages" : "Use canvas"),
  run: (doc, a) => setPages(doc, a),
};

const setViewDef: CommandDef<SetViewArgs> = {
  label: () => "Switch space",
  run: (doc, a) => setView(doc, a),
};

const addPageDef: CommandDef<AddPageArgs> = {
  label: () => "Add page",
  run: (doc, a) => addPage(doc, a),
};

const reorderPagesDef: CommandDef<ReorderPagesArgs> = {
  label: () => "Reorder pages",
  run: (doc, a) => reorderPages(doc, a),
};

// ---- Voice to text: the words heard in a recording (#340) ----
export interface SetWordsArgs {
  /** Where the recording is on the computer, or several recordings to take the words of at once. */
  src: string | string[];
  /** Its words, or null to take them away. */
  transcript: Transcript | null;
}

const setWordsDef: CommandDef<SetWordsArgs> = {
  label: (a) => (a.transcript ? "Transcribe" : "Remove the words"),
  run: (doc, a) => [a.src].flat().reduce((next, src) => withWords(next, src, a.transcript), doc),
};

// ---- fix_words ----
export interface FixWordsArgs {
  fixes: WordFix[];
}

/** Fix misheard words, or take out words never said, in the transcript only (#397). The video is not cut. */
const fixWordsDef: CommandDef<FixWordsArgs> = {
  label: (a) => (a.fixes.length === 1 ? (a.fixes[0].text.trim() ? `Fix a word: ${a.fixes[0].text.trim()}` : "Remove a word from the words") : "Fix the words"),
  run: (doc, a) => fixWords(doc, a.fixes),
};

// ---- Media: the clips, sounds, pictures and folders a video is made from ----
const addMediaDef: CommandDef<AddMediaArgs> = {
  label: (a) => (a.items.length === 1 ? `Add ${a.items[0].name} to Media` : "Add to Media"),
  run: (doc, a) => addMedia(doc, a),
};

const removeMediaDef: CommandDef<RemoveMediaArgs> = {
  label: (a) => (a.fromVideo ? "Remove from Media and the video" : "Remove from Media"),
  run: (doc, a) => {
    if (!a.fromVideo) return removeMedia(doc, a);
    // take the clips that play these files off the timeline first, unless another place in Media still holds the file
    const media = doc.media ?? [];
    const gone = new Set(a.ids);
    for (const id of a.ids) for (const i of inside(media, id)) gone.add(i);
    const held = new Set(media.filter((m) => !gone.has(m.id)).map((m) => m.src));
    const files = new Set(media.filter((m) => gone.has(m.id) && m.src && !held.has(m.src)).map((m) => m.src));
    const ids = Object.entries(doc.elements)
      .filter(([id, el]) => (el.type === "video" || el.type === "sound") && el.src && files.has(el.src) && !isDerived(id))
      .map(([id]) => id);
    return removeMedia(ids.length ? deleteElements.run(doc, { ids }) : doc, a);
  },
};

const newFolderDef: CommandDef<NewFolderArgs> = {
  label: () => "New folder in Media",
  run: (doc, a) => newFolder(doc, a),
};

const renameMediaDef: CommandDef<RenameMediaArgs> = {
  label: (a) => `Rename to ${a.name}`,
  run: (doc, a) => renameMedia(doc, a),
};

const relinkFilesDef: CommandDef<RelinkFilesArgs> = {
  label: (a) => (a.moves.length === 1 ? "Find a moved file" : `Find ${a.moves.length} moved files`),
  run: (doc, a) => relinkFiles(doc, a),
};

const moveMediaDef: CommandDef<MoveMediaArgs> = {
  label: () => "Move in Media",
  run: (doc, a) => moveMedia(doc, a),
};

// ---- boards: separate canvases in one file ----
const addBoardDef: CommandDef<AddBoardArgs> = {
  label: () => "New board",
  run: (doc, a) => addBoard(doc, a),
};

const openBoardDef: CommandDef<OpenBoardArgs> = {
  label: () => "Open board",
  run: (doc, a) => openBoardCmd(doc, a),
};

const renameBoardDef: CommandDef<RenameBoardArgs> = {
  label: () => "Rename board",
  run: (doc, a) => renameBoard(doc, a),
};

const deleteBoardDef: CommandDef<DeleteBoardArgs> = {
  label: () => "Delete board",
  run: (doc, a) => deleteBoard(doc, a),
};

const moveBoardDef: CommandDef<MoveBoardArgs> = {
  label: () => "Reorder boards",
  run: (doc, a) => moveBoard(doc, a),
};

export interface DuplicateBoardArgs {
  id: string;
  /** The new board's id, made up when left out. */
  newId?: string;
}

/** A copy of a whole board with everything on it, in the same places, right after it and opened (#454). */
const duplicateBoardDef: CommandDef<DuplicateBoardArgs> = {
  label: () => "Duplicate board",
  run: (doc, a) => {
    const boards = boardsOf(doc);
    const source = boards.find((b) => b.id === a.id);
    if (!source) return doc;
    const id = a.newId ?? newId("board");
    let next = addBoard(doc, { id, name: `${source.name} copy` });
    if (next === doc) return doc;
    const payload = extractPayload(doc, source.rootIds.filter((r) => doc.elements[r] && !isDerived(r)));
    if (payload) next = pasteElements.run(next, { payload, parentId: null, dx: 0, dy: 0 });
    return moveBoard(next, { id, toIndex: boards.indexOf(source) + 1 });
  },
};

const flipDef: CommandDef<FlipArgs> = {
  label: (a) => (a.axis === "y" ? "Flip up and down" : "Flip across"),
  run: (doc, a) => flipElements(doc, a),
};

const moveToBoardDef: CommandDef<MoveToBoardArgs> = {
  label: () => "Move to another board",
  run: (doc, a) => moveToBoard(doc, a),
};

// ---- brand kit: the colours, fonts, logo and voice a project keeps to ----
const setBrandDef: CommandDef<SetBrandArgs> = {
  label: (a) => (a.locked === true ? "Lock the brand kit" : a.locked === false ? "Unlock the brand kit" : "Change the brand kit"),
  run: (doc, a) => setBrand(doc, a),
};

const addBrandColourDef: CommandDef<AddBrandColourArgs> = {
  label: (a) => `Add ${a.name || "a colour"} to the brand kit`,
  run: (doc, a) => addBrandColour(doc, a),
};

const changeBrandColourDef: CommandDef<ChangeBrandColourArgs> = {
  label: (a) => (a.hex ? "Change a brand colour" : "Rename a brand colour"),
  run: (doc, a) => changeBrandColour(doc, a),
};

const removeBrandColourDef: CommandDef<RemoveBrandColourArgs> = {
  label: () => "Remove a brand colour",
  run: (doc, a) => removeBrandColour(doc, a),
};

const makeBrandKitDef: CommandDef<MakeBrandKitArgs> = {
  label: () => "Make a brand kit from this design",
  run: (doc, a) => makeBrandKit(doc, a),
};

const changeBrandKitDef: CommandDef<ChangeBrandKitArgs> = {
  label: () => "Change the brand kit",
  run: (doc, a) => changeBrandKit(doc, a),
};

const setDesignSystemDef: CommandDef<SetDesignSystemArgs> = {
  label: () => "Change the design system",
  run: (doc, a) => setDesignSystem(doc, a),
};

const makeDesignSystemDef: CommandDef<MakeDesignSystemArgs> = {
  label: () => "Make a design system from this design",
  run: (doc, a) => makeDesignSystem(doc, a),
};

const useKitDef: CommandDef<UseKitArgs> = {
  label: (a) => `Use the kit ${a.kit?.name ?? ""}`.trim(),
  run: (doc, a) => useKit(doc, a),
};

// ---- registry ----
export const commands = {
  import_svg_layers: importSvgLayers,
  use_kit: useKitDef,
  change_brand_kit: changeBrandKitDef,
  set_design_system: setDesignSystemDef,
  make_design_system: makeDesignSystemDef,
  set_brand: setBrandDef,
  add_brand_colour: addBrandColourDef,
  change_brand_colour: changeBrandColourDef,
  remove_brand_colour: removeBrandColourDef,
  make_brand_kit: makeBrandKitDef,
  add_media: addMediaDef,
  set_words: setWordsDef,
  fix_words: fixWordsDef,
  remove_media: removeMediaDef,
  new_folder: newFolderDef,
  rename_media: renameMediaDef,
  move_media: moveMediaDef,
  relink_files: relinkFilesDef,
  add_board: addBoardDef,
  duplicate_board: duplicateBoardDef,
  flip_elements: flipDef,
  open_board: openBoardDef,
  rename_board: renameBoardDef,
  delete_board: deleteBoardDef,
  move_board: moveBoardDef,
  move_to_board: moveToBoardDef,
  set_pages: setPagesDef,
  set_view: setViewDef,
  add_page: addPageDef,
  reorder_pages: reorderPagesDef,
  create_element: createElement,
  create_elements: createElements,
  create_preset_frame: createPresetFrameDef,
  move_elements: moveElements,
  resize_element: resizeElement,
  set_props: setProps,
  set_anchor: setAnchor,
  set_grade: setGrade,
  add_keys: addKeys,
  add_effect: addEffect,
  set_effect: setEffect,
  remove_effect: removeEffect,
  move_effect: moveEffect,
  set_effect_mask: setEffectMask,
  paint_picture: paintPicture,
  add_paint_layer: addPaintLayer,
  invert_effect_mask: invertEffectMask,
  remove_effect_mask: removeEffectMask,
  set_layer_mask: setLayerMask,
  invert_layer_mask: invertLayerMask,
  toggle_layer_mask: toggleLayerMask,
  set_background: setBackground,
  delete_elements: deleteElements,
  reparent_elements: reparentElements,
  arrange_elements: arrangeElements,
  paste_elements: pasteElements,
  set_layout: setLayout,
  wrap_in_layout: wrapInLayout,
  group_elements: groupElements,
  place_layers: placeLayers,
  make_mask: makeMask,
  ungroup,
  create_text_style: createTextStyle,
  apply_text_style: applyTextStyle,
  update_text_style: updateTextStyle,
  delete_text_style: deleteTextStyle,
  create_component: createComponent,
  create_instance: createInstance,
  detach_instance: detachCommand,
  reset_overrides: resetOverrides,
  set_duration: setDuration,
  follow_footage: followFootage,
  set_fps: setFps,
  nest_into_scene: nestIntoScene,
  add_made: addMade,
  set_timing: setTiming,
  set_speed: setSpeed,
  stretch_clip: stretchClip,
  align_elements: alignElements,
  add_guide: addGuide,
  move_guide: moveGuide,
  remove_guide: removeGuide,
  add_comment: addComment,
  make_editable: makeEditable,
  resolve_comment: resolveComment,
  edit_comment: editComment,
  delete_comment: deleteComment,
  reopen_comment: reopenComment,
  set_work_area: setWorkArea,
  add_marker: addMarker,
  update_marker: updateMarker,
  remove_marker: removeMarker,
  set_shape_key: setShapeKey,
  remove_shape_key: removeShapeKey,
  set_key: setKey,
  set_keys: setKeys,
  set_volume_line: setVolumeLine,
  reset_sound: resetSound,
  extract_audio: extractAudio,
  key_now: keyNow,
  set_curve: setCurve,
  remove_key: removeKey,
  move_key: moveKey,
  set_entrance: setEntrance,
  set_transition: setTransition,
  split_at: splitAt,
  make_room: makeRoom,
  ripple_delete: rippleDelete,
  ripple_trim: rippleTrim,
  close_gap: closeGap,
  cut_ranges: cutRanges,
  add_captions: addCaptions,
  split_captions: splitCaptions,
  style_captions: styleCaptions,
  add_track: addTrack,
  rename_track: renameTrack,
  delete_track: deleteTrack,
  set_track: setTrack,
  place_media: placeMedia,
  set_track_switch: setTrackSwitch,
} as const;

export type CommandName = keyof typeof commands;

type ArgsOf<N extends CommandName> = (typeof commands)[N] extends CommandDef<infer A> ? A : never;

/** Do one command inside runTogether. */
export type RunStep = <N extends CommandName>(doc: Doc, name: N, args: ArgsOf<N>) => Doc;

/**
 * Several commands that are one change to the designer, like a clip dragged to another track and another time, covering
 * what it lands on. Where things end up is looked at once, after the last: halfway, the clip may still be over
 * another one it is only passing.
 */
export function runTogether(doc: Doc, steps: (doc: Doc, run: RunStep) => Doc): Doc {
  // Media keeps all the footage the design plays, before and after every change (#378)
  const before = keepFootage(doc);
  const moved: string[] = [];
  const out = steps(before, (now, name, args) => {
    const { ids } = args as { ids?: unknown };
    if (Array.isArray(ids)) moved.push(...ids);
    return (commands[name] as CommandDef<typeof args>).run(now, args);
  });
  if (out === before) return doc;
  // keep what was changed on a copy, rebuild the copies from their components, then line things up
  return keepFootage(fitFootage(relayout(syncInstances(captureOverrides(before, settleTracks(before, out, moved))))));
}

export function runCommand<N extends CommandName>(doc: Doc, name: N, args: ArgsOf<N>): Doc {
  return runTogether(doc, (now, run) => run(now, name, args));
}

export function commandLabel<N extends CommandName>(name: N, args: ArgsOf<N>): string {
  return (commands[name] as CommandDef<ArgsOf<N>>).label(args);
}

export { FRAME_PRESETS, createPresetFrame } from "./presets";
export type { FramePreset, CreatePresetFrameArgs } from "./presets";
export { setPages, setView, addPage, reorderPages } from "./pages";
export type { SetPagesArgs, SetViewArgs, AddPageArgs, ReorderPagesArgs } from "./pages";

