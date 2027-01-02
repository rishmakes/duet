import { keepFootage } from "../commands/media";
import { canCut, cleanControls } from "./moves";
import { isDerived, syncInstances } from "./components";
import { relayout } from "./layout";
import { openTracks } from "./oldTracks";
import { openedTrack, trackName } from "./tracks";
import { readWords } from "./words";
import { CUT_MOVES, playsFile, readView, slipsInside } from "./types";
import type { Board, Comment, Doc, El, MediaItem } from "./types";

/** Property order inside each element, so Git diffs stay small and stable. */
const EL_KEYS: (keyof El)[] = [
  "id",
  "type",
  "name",
  "parentId",
  "x",
  "y",
  "width",
  "height",
  "fill",
  "stroke",
  "strokeWidth",
  "radius",
  "trim",
  "trimStart",
  "trimEnd",
  "trimOffset",
  "repeat",
  "repeatX",
  "repeatY",
  "repeatTurn",
  "repeatScale",
  "repeatFade",
  "opacity",
  "blend",
  "rotation",
  "anchorX",
  "anchorY",
  "scaleX",
  "scaleY",
  "text",
  "fontSize",
  "fontFamily",
  "fontWeight",
  "textAlign",
  "lineHeight",
  "letterSpacing",
  "textFixed",
  "textStyleId",
  "shadow",
  "gradient",
  "blurBehind",
  "reference",
  "grade",
  "effects",
  "effectMask",
  "effectMaskInvert",
  "layerMask",
  "layerMaskInvert",
  "layerMaskDisabled",
  "link",
  "linkKind",
  "trigger",
  "transition",
  "transitionMs",
  "scroll",
  "src",
  "paint",
  "component",
  "componentId",
  "overrides",
  "mask",
  "maskFeather",
  "maskInvert",
  "maskGrow",
  "locked",
  "hidden",
  "layout",
  "grow",
  "nodes",
  "closed",
  "holes",
  "duration",
  "start",
  "end",
  "keys",
  "shapeKeys",
  "markers",
  "workArea",
  "tracks",
  "builtInMotion",
  "followsFootage",
  "fps",
  "track",
  "clipFrom",
  "volume",
  "onlyHeard",
  "muted",
  "fadeIn",
  "fadeOut",
  "speed",
  "cutIn",
  "spoken",
  "spokenFill",
  "plate",
  "spokenBox",
  "spokenBold",
  "font2",
  "font2Words",
  "breaks",
  "sticker",
  "drawnBox",
  "copies",
  "rainbow",
  "arrive",
  "caps",
  "childIds",
];

const TEXT_ONLY = new Set<keyof El>(["fontFamily", "fontWeight", "textAlign", "lineHeight", "letterSpacing", "textFixed", "textStyleId"]);

/** What can have sound of its own: a clip, a sound, a nested scene, and one taken off its original. */
const holdsSound = (el: El) => slipsInside(el) || (el.type === "frame" && !!el.parentId);

/** Written only when set, so a still design's file stays as it was. */
const TIME_ONLY = new Set<keyof El>(["duration", "start", "end", "clipFrom"]);

const PROTOTYPE_ONLY = new Set<keyof El>(["linkKind", "trigger", "transition", "transitionMs", "scroll"]);

const FALLBACK: Omit<El, "id" | "type"> = {
  name: "Untitled",
  parentId: null,
  x: 0,
  y: 0,
  width: 100,
  height: 100,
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

/** Stable, human-readable JSON: elements sorted by id, properties in a fixed order. */
export function serializeDoc(doc: Doc): string {
  const elements: Record<string, unknown> = {};
  for (const id of Object.keys(doc.elements).sort()) {
    if (isDerived(id)) continue; // the inside of a copy is rebuilt from its component
    const el = doc.elements[id];
    const ordered: Record<string, unknown> = {};
    for (const k of EL_KEYS) if (TEXT_ONLY.has(k) && (el.type !== "text" || el[k] === (FALLBACK as Record<string, unknown>)[k])) continue;
    else if (k === "childIds" && el.type === "instance") ordered[k] = [];
    else if ((k !== "component" || el.component) && ((k !== "componentId" && k !== "overrides") || el.type === "instance") && (!PROTOTYPE_ONLY.has(k) || el[k] !== (FALLBACK as Record<string, unknown>)[k]) && (k !== "locked" || el.locked) && (k !== "hidden" || el.hidden) && (k !== "grade" || el.grade) && (k !== "effects" || (el.effects && el.effects.length > 0)) && (k !== "effectMask" || el.effectMask) && (k !== "effectMaskInvert" || el.effectMaskInvert) && (k !== "layerMask" || el.layerMask) && (k !== "layerMaskInvert" || el.layerMaskInvert) && (k !== "layerMaskDisabled" || el.layerMaskDisabled) && (k !== "mask" || el.mask) && ((k !== "maskFeather" && k !== "maskInvert" && k !== "maskGrow") || el.mask && el[k]) && (k !== "layout" || el.layout) && (k !== "grow" || el.grow) && ((k !== "trim" && k !== "trimStart" && k !== "trimEnd" && k !== "trimOffset") || el.trim) && (k !== "blend" || el.blend !== "normal") && (k !== "blurBehind" || el.blurBehind) && (k !== "reference" || el.reference) && (k !== "rotation" || el.rotation) && ((k !== "anchorX" && k !== "anchorY") || (el[k] ?? 0.5) !== 0.5) && ((k !== "scaleX" && k !== "scaleY") || (el[k] ?? 100) !== 100) && (k !== "src" || el.type === "image" || playsFile(el)) && (k !== "paint" || (el.type === "image" && Object.keys(el.paint ?? {}).length)) && (!TIME_ONLY.has(k) || el[k]) && (k !== "keys" || Object.keys(el.keys).length) && (k !== "shapeKeys" || el.shapeKeys.length) && (k !== "markers" || el.markers?.length) && (k !== "workArea" || el.workArea) && (k !== "tracks" || el.tracks?.length) && (k !== "builtInMotion" || el.builtInMotion) && (k !== "followsFootage" || el.followsFootage) && (k !== "fps" || (el.fps && el.fps !== 30)) &&(k !== "track" || el.track) && (k !== "volume" || playsFile(el) || (holdsSound(el) && el.volume !== 1)) && ((k !== "onlyHeard" && k !== "muted" && k !== "fadeIn" && k !== "fadeOut") || (holdsSound(el) && el[k])) && (k !== "speed" || (playsFile(el) && el.speed !== 1)) && (k !== "cutIn" || (canCut(el) && !!el.cutIn)) && ((k !== "nodes" && k !== "closed") || el.type === "path") && (k !== "holes" || (el.type === "path" && el.holes && el.holes.length > 0)) && ((k !== "spoken" && k !== "spokenFill") || (el.type === "text" && !!el.spoken?.length)) && ((k !== "plate" && k !== "spokenBox" && k !== "spokenBold" && k !== "arrive" && k !== "font2" && k !== "font2Words" && k !== "breaks" && k !== "sticker" && k !== "drawnBox" && k !== "copies" && k !== "rainbow" && k !== "caps") || (el.type === "text" && !!el[k]))) ordered[k] = el[k];
    // a copy of Duet from before 31 Dec 2026 needs a name on every track, so the counted ones are written too
    if (el.tracks?.length) ordered.tracks = el.tracks.map(({ id: track, ...rest }, i) => ({ id: track, ...rest, name: trackName(el.tracks!, i) }));
    elements[id] = ordered;
  }
  const out: Record<string, unknown> = { version: doc.version, rootIds: doc.rootIds, elements };
  if (doc.background) out.background = doc.background;
  if (doc.styles && Object.keys(doc.styles).length) out.styles = doc.styles;
  if (doc.brand) out.brand = doc.brand;
  if (doc.system) out.system = doc.system;
  if (doc.guides && (doc.guides.x.length || doc.guides.y.length)) out.guides = { x: [...doc.guides.x].sort((a, b) => a - b), y: [...doc.guides.y].sort((a, b) => a - b) };
  if (doc.comments?.length) out.comments = doc.comments;
  if (doc.pages) out.pages = true;
  if (doc.view) out.view = { space: doc.view.space, ...(doc.view.mode ? { mode: doc.view.mode } : {}) };
  if (doc.media?.length) out.media = doc.media;
  if (doc.words && Object.keys(doc.words).length) out.words = doc.words;
  if (doc.boards && doc.boards.length > 1) {
    // the open board's things are the rootIds above, so they are not written twice
    out.boards = doc.boards.map((b) => (b.id === doc.board ? { id: b.id, name: b.name } : { id: b.id, name: b.name, rootIds: b.rootIds ?? [] }));
    out.board = doc.board;
  }
  return JSON.stringify(out, null, 2) + "\n";
}

export class DesignFileError extends Error {}

const MEDIA_KINDS = new Set(["video", "sound", "image", "folder"]);

/** The Clips list as saved. Anything unreadable is left out, and a thing whose folder is gone sits at the top. */
function readMedia(raw: unknown): MediaItem[] {
  if (!Array.isArray(raw)) return [];
  const list = raw.filter((m): m is MediaItem => !!m && typeof m.id === "string" && typeof m.name === "string" && MEDIA_KINDS.has(m.kind) && (m.kind === "folder" || typeof m.src === "string"));
  const folders = new Set(list.filter((m) => m.kind === "folder").map((m) => m.id));
  const byId = new Map(list.map((m) => [m.id, m]));
  // a folder that ends up inside itself would never show: it goes back to the top
  const loops = (m: MediaItem) => {
    const seen = new Set([m.id]);
    for (let f = m.folderId; f; f = byId.get(f)?.folderId) {
      if (seen.has(f)) return true;
      seen.add(f);
    }
    return false;
  };
  return list.map((m) => {
    const out: MediaItem = { id: m.id, name: m.name, kind: m.kind };
    if (m.kind !== "folder") out.src = m.src;
    if (typeof m.length === "number" && Number.isFinite(m.length)) out.length = m.length;
    if (typeof m.folderId === "string" && folders.has(m.folderId) && !loops(m)) out.folderId = m.folderId;
    return out;
  });
}

const TYPES = new Set(["frame", "rect", "ellipse", "text", "image", "path", "group", "instance", "video", "sound"]);

/** Parse and check a design file. Fills in missing properties so older files still open. */
export function parseDoc(text: string): Doc {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new DesignFileError("This file is not valid JSON.");
  }
  const r = raw as Partial<Doc> | null;
  if (!r || typeof r !== "object" || r.version !== 1) throw new DesignFileError("This is not a Duet design file (version 1).");
  if (!Array.isArray(r.rootIds) || !r.elements || typeof r.elements !== "object") {
    throw new DesignFileError("The design file is missing its elements.");
  }
  const elements: Record<string, El> = {};
  for (const [id, value] of Object.entries(r.elements)) {
    const v = value as Partial<El>;
    if (!v || !TYPES.has(v.type as string)) throw new DesignFileError(`Element ${id} has an unknown type.`);
    // its own copy of the empty lists, so a change to one thing's keys or children never reaches another's
    elements[id] = { ...structuredClone(FALLBACK), ...v, id, type: v.type as El["type"] };
    // a transition this version does not know, or with no length, is read as a plain cut
    const move = elements[id].cutIn;
    if (move !== undefined && !(move && (CUT_MOVES as readonly string[]).includes(move.kind) && Number.isFinite(move.seconds) && move.seconds > 0)) delete elements[id].cutIn;
    // its controls checked the same way the command checks them: a bad or unknown one is read as the usual
    else if (move) elements[id].cutIn = { kind: move.kind, seconds: move.seconds, ...cleanControls(move.kind, move) };
    delete elements[id].wash;
    delete elements[id].mix;
  }
  for (const id of r.rootIds) if (!elements[id]) throw new DesignFileError(`Page lists ${id}, but it does not exist.`);
  for (const el of Object.values(elements)) {
    for (const c of el.childIds) if (!elements[c]) throw new DesignFileError(`${el.name} lists a missing child ${c}.`);
  }
  // boards: separate canvases in one file. A board that is not open lists its own tops; each thing sits on one board only
  let boards: Board[] | undefined;
  let board: string | undefined;
  if (Array.isArray(r.boards) && r.boards.length > 1) {
    const list = r.boards as Partial<Board>[];
    if (list.some((b) => !b || typeof b.id !== "string" || typeof b.name !== "string")) throw new DesignFileError("A board in this file has no name.");
    board = typeof r.board === "string" && list.some((b) => b.id === r.board) ? r.board : (list[0].id as string);
    const seen = new Set<string>(r.rootIds);
    boards = list.map((b) => {
      if (b.id === board) return { id: b.id as string, name: b.name as string };
      const tops = Array.isArray(b.rootIds) ? b.rootIds.filter((id): id is string => typeof id === "string" && !!elements[id] && !seen.has(id)) : [];
      tops.forEach((id) => seen.add(id));
      return { id: b.id as string, name: b.name as string, rootIds: tops };
    });
  }
  const styles = r.styles && typeof r.styles === "object" ? (r.styles as Doc["styles"]) : undefined;
  const media = readMedia(r.media);
  const words = readWords(r.words);
  const brand = readBrand(r.brand);
  const system = readSystem(r.system);
  const background = typeof r.background === "string" && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(r.background) ? r.background : undefined;
  const g = (r as { guides?: { x?: unknown; y?: unknown } }).guides;
  const nums = (v: unknown) => (Array.isArray(v) ? v.filter((n): n is number => typeof n === "number" && Number.isFinite(n)) : []);
  const guides = g && typeof g === "object" && (nums(g.x).length || nums(g.y).length) ? { x: nums(g.x), y: nums(g.y) } : undefined;
  const comments = Array.isArray(r.comments)
    ? r.comments.filter((c): c is Comment => !!c && typeof c.id === "string" && typeof c.text === "string" && Number.isFinite(c.x) && Number.isFinite(c.y)).map((c) => ({ ...c, by: c.by === "ai" ? "ai" : "you" }) as Comment)
    : [];
  for (const el of Object.values(elements)) if (el.tracks) el.tracks = el.tracks.map(openedTrack);
  // every thing in a scene has its track, and the list and the tracks say the same
  for (const el of Object.values(elements)) if (el.type === "frame" && el.duration > 0) openTracks({ version: 1, rootIds: [], elements }, el.id);
  const view = readView(r.view);
  // Media keeps all the footage: clips an older file only had on the timeline are listed in Media too (#378)
  return keepFootage(relayout(syncInstances({ version: 1, rootIds: r.rootIds as string[], elements, ...(background ? { background } : {}), ...(styles ? { styles } : {}), ...(brand ? { brand } : {}), ...(system ? { system } : {}), ...(guides ? { guides } : {}), ...(comments.length ? { comments } : {}), ...(r.pages === true ? { pages: true as const } : {}), ...(view ? { view } : {}), ...(media.length ? { media } : {}), ...(words ? { words } : {}), ...(boards ? { boards, board } : {}) })));
}

/** A brand kit read from a file, keeping only what makes sense. */
function readBrand(v: unknown): Doc["brand"] {
  if (!v || typeof v !== "object") return undefined;
  const b = v as Record<string, unknown>;
  const hex = (h: unknown) => typeof h === "string" && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(h);
  const colours = Array.isArray(b.colours)
    ? b.colours.filter((c): c is { id: string; name: string; hex: string } => !!c && typeof c.id === "string" && typeof c.name === "string" && hex(c.hex)).map((c) => ({ id: c.id, name: c.name, hex: c.hex }))
    : [];
  const fonts = Array.isArray(b.fonts) ? b.fonts.filter((f): f is string => typeof f === "string" && !!f.trim()) : [];
  const assets = ids(b.assets);
  return {
    colours,
    fonts,
    ...(typeof b.logoId === "string" ? { logoId: b.logoId } : {}),
    ...(typeof b.voice === "string" && b.voice.trim() ? { voice: b.voice } : {}),
    ...(b.locked === true ? { locked: true as const } : {}),
    ...(assets.length ? { assets } : {}),
  };
}

const nums = (l: unknown) => (Array.isArray(l) ? l.filter((n): n is number => typeof n === "number" && Number.isFinite(n) && n > 0) : []);
const ids = (l: unknown) => (Array.isArray(l) ? l.filter((id): id is string => typeof id === "string") : []);

/** A design system read from a file, keeping only what makes sense. */
function readSystem(v: unknown): Doc["system"] {
  if (!v || typeof v !== "object") return undefined;
  const s = v as Record<string, unknown>;
  const spacing = nums(s.spacing);
  const corners = nums(s.corners);
  const components = ids(s.components);
  if (!spacing.length && !corners.length && !components.length) return undefined;
  return { ...(spacing.length ? { spacing } : {}), ...(corners.length ? { corners } : {}), ...(components.length ? { components } : {}) };
}
