import { fileTimeAt, spanOf } from "./time";
import { trackRows } from "./tracks";
import type { CutDir, CutMove, CutMoveKind, Doc, El, Wash } from "./types";

/**
 * Transitions at cuts. A transition belongs to the clip coming in: it says how the picture changes from the
 * clip that ends where this one starts, on the same track. It lasts `seconds`, half before the cut and half
 * after, and the clips keep their places on the timeline. A dissolve shows both clips at once for its length,
 * so the clip going out shows on past its end and the clip coming in shows before its start, from the footage
 * past each end of the cut. Where a file has no footage there, its end picture holds still.
 * Nothing here draws; it answers which clips show at a moment, and how.
 */

export const CUT_MOVE_NAMES: Record<CutMoveKind, string> = {
  dissolve: "Dissolve",
  "dissolve-film": "Film Dissolve",
  "dissolve-add": "Additive Dissolve",
  "dip-black": "Dip to Black",
  "dip-white": "Dip to White",
  "dip-color": "Dip to Colour",
  "zoom-in": "Smooth Zoom In",
  "zoom-out": "Smooth Zoom Out",
  "whip-pan": "Whip Pan",
  push: "Push",
  spin: "Smooth Spin",
  "crash-zoom": "Crash Zoom",
  "blur-cut": "Directional Blur",
  flash: "Exposure Flash",
  "light-sweep": "Light Sweep",
  "luma-fade": "Luma Fade",
  "gradient-wipe": "Gradient Wipe",
  "lens-warp": "Lens Warp Zoom",
  "wave-warp": "Wave Warp",
  glitch: "RGB Split Glitch",
  flicker: "Film Flicker",
  "split-panels": "Split Panels",
  elastic: "Elastic Stretch",
  melt: "Liquid Melt",
  "film-roll": "Film Roll",
  static: "Scanline Static",
  circle: "Circle",
  strobe: "Strobe",
};

/** A number control of a transition: its name, its range, its step, its usual value, and how it is shown. */
export interface CutRange {
  name: string;
  min: number;
  max: number;
  step: number;
  usual: number;
  /** "%" shows it times 100 as a percent, "°" in degrees, "/s" a second, "" as a plain number. */
  unit: "%" | "°" | "/s" | "";
  /** What it does, shown on hover and told to the AI. */
  hint: string;
}

/** The controls one kind of transition has, besides its length. A kind not listed has none. */
export interface CutControls {
  strength?: CutRange;
  /** The ways it can go, the usual first, each with its small sign and its name. */
  dir?: [CutDir, string, string][];
  /** Its two ways round: the row's name, the usual way, and the other way. */
  flip?: { name: string; off: string; on: string };
  /** Its usual colour. */
  color?: string;
  soft?: CutRange;
  hold?: CutRange;
  line?: CutRange;
  count?: CutRange;
  angle?: CutRange;
  size?: CutRange;
  zoom?: CutRange;
}

const strength = (hint: string): CutRange => ({ name: "Strength", min: 0, max: 2, step: 0.05, usual: 1, unit: "%", hint });
const FOUR: [CutDir, string, string][] = [
  ["left", "←", "Left"],
  ["right", "→", "Right"],
  ["up", "↑", "Up"],
  ["down", "↓", "Down"],
];
const HOLD: CutRange = { name: "Hold", min: 0, max: 0.8, step: 0.05, usual: 0, unit: "%", hint: "How much of the middle stays all colour" };
const WIPE_SOFT: CutRange = { name: "Softness", min: 0, max: 0.5, step: 0.01, usual: 0.15, unit: "%", hint: "How soft the edge is" };

/**
 * Every transition's controls: the one place the panel, the cut menu, the file, the AI and the picture learn
 * which controls a kind has, their ranges and their usual values. A control left out of a transition is at its
 * usual value, which is the look the transition had before it had controls.
 */
export const CUT_CONTROLS: Partial<Record<CutMoveKind, CutControls>> = {
  "dissolve-add": { strength: strength("How bright the middle gets") },
  "dip-black": { hold: HOLD },
  "dip-white": { hold: HOLD },
  "dip-color": { color: "#ff5a36", hold: HOLD },
  "zoom-in": { strength: strength("How far it zooms") },
  "zoom-out": { strength: strength("How far it zooms") },
  "whip-pan": { dir: FOUR, strength: strength("How much it streaks") },
  push: { dir: FOUR },
  spin: { flip: { name: "Turn", off: "Clockwise", on: "Anticlockwise" }, strength: strength("How far it turns") },
  "crash-zoom": { strength: strength("How hard it punches and shakes") },
  "blur-cut": {
    dir: [
      ["left", "↔", "Sideways"],
      ["up", "↕", "Up and down"],
    ],
    strength: strength("How long the streak is"),
  },
  "lens-warp": { strength: { ...strength("How far it bends"), name: "Bend" }, zoom: { ...strength("How far it zooms"), name: "Zoom" } },
  elastic: { dir: FOUR, strength: strength("How far it pulls and stretches") },
  "film-roll": {
    dir: [
      ["up", "↑", "Up"],
      ["down", "↓", "Down"],
    ],
    line: { name: "Frame line", min: 0, max: 0.2, step: 0.01, usual: 0.06, unit: "%", hint: "How thick the dark line between the two pictures is, 0 for none" },
  },
  flash: { strength: strength("How bright it burns"), color: "#ffffff" },
  "light-sweep": {
    color: "#ffffff",
    angle: { name: "Angle", min: 0, max: 359, step: 1, usual: 30, unit: "°", hint: "Which way the light crosses" },
    soft: { name: "Width", min: 0.05, max: 0.8, step: 0.01, usual: 0.35, unit: "%", hint: "How wide the band of light is" },
  },
  flicker: { strength: strength("How much the light jumps") },
  strobe: { color: "#ffffff", count: { name: "Speed", min: 2, max: 30, step: 1, usual: 15, unit: "/s", hint: "How many flashes a second" } },
  "luma-fade": { soft: WIPE_SOFT, flip: { name: "Order", off: "Bright first", on: "Dark first" } },
  "gradient-wipe": { dir: [FOUR[1], FOUR[0], FOUR[2], FOUR[3]], soft: WIPE_SOFT },
  "split-panels": {
    dir: [
      ["up", "▥", "Upright panels, each from the bottom up"],
      ["right", "▤", "Flat panels, each from the left"],
    ],
    count: { name: "Panels", min: 2, max: 6, step: 1, usual: 3, unit: "", hint: "How many panels" },
  },
  circle: { soft: { ...WIPE_SOFT, usual: 0.01 }, flip: { name: "Circle", off: "Opens", on: "Closes" } },
  "wave-warp": {
    dir: [
      ["left", "↔", "Sways sideways"],
      ["up", "↕", "Sways up and down"],
    ],
    strength: strength("How far it ripples"),
    size: { name: "Ripple size", min: 0.1, max: 1, step: 0.01, usual: 0.33, unit: "%", hint: "How long one ripple is, as a share of the picture" },
    count: { name: "Speed", min: 0, max: 6, step: 1, usual: 2, unit: "", hint: "How many times the ripples roll by" },
  },
  melt: { strength: strength("How far it runs") },
  glitch: { strength: strength("How badly it breaks up"), count: { name: "Slices", min: 4, max: 48, step: 1, usual: 24, unit: "", hint: "How many slices it breaks into" } },
  static: { strength: strength("How thick the static is") },
};

/** The names of a transition's controls, as they are kept on it. */
export const CONTROL_KEYS = ["strength", "dir", "soft", "color", "hold", "line", "count", "flip", "angle", "size", "zoom"] as const;
/** The controls that are numbers, each set with the one transition slider. */
export const NUMBER_KEYS = ["strength", "zoom", "size", "soft", "hold", "line", "count", "angle"] as const;
export type NumberKey = (typeof NUMBER_KEYS)[number];
export type ControlKey = (typeof CONTROL_KEYS)[number];

/** A transition's controls as asked for: each one a value, or null to put it back to usual. */
export type ControlsAsked = { [K in ControlKey]?: CutMove[K] | null };

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * Only the controls this kind has, each checked and kept in its range; a value at its usual is left out, so a
 * transition keeps only what was changed. The one way controls are made safe: by the command, and when a file opens.
 */
export function cleanControls(kind: CutMoveKind, asked: ControlsAsked): Partial<CutMove> {
  const c = CUT_CONTROLS[kind] ?? {};
  const out: Partial<CutMove> = {};
  for (const key of NUMBER_KEYS) {
    const range = c[key];
    const v = Number(asked[key]);
    if (!range || asked[key] == null || !Number.isFinite(v)) continue;
    const step = range.step >= 1 ? Math.round(v) : Math.round(v * 100) / 100;
    const kept = key === "angle" ? ((step % 360) + 360) % 360 : Math.min(range.max, Math.max(range.min, step));
    if (kept !== range.usual) out[key] = kept;
  }
  if (c.dir && c.dir.some(([d]) => d === asked.dir) && asked.dir !== c.dir[0][0]) out.dir = asked.dir!;
  if (c.flip && asked.flip === true) out.flip = true;
  if (c.color && typeof asked.color === "string" && HEX.test(asked.color) && asked.color.toLowerCase() !== c.color) out.color = asked.color.toLowerCase();
  return out;
}

/** Every control of a transition, null where it is at its usual: to put exactly these on another cut. */
export const allControls = (move: CutMove): ControlsAsked => Object.fromEntries(CONTROL_KEYS.map((k) => [k, move[k] ?? null]));

/** Whether any control of a transition is away from its usual. Only changed controls are kept, so any kept one counts. */
export const controlsMoved = (move: CutMove) => CONTROL_KEYS.some((k) => move[k] != null);

/** The value of a number control on a transition: its own, or the usual. */
export const controlOf = (move: CutMove, key: NumberKey, fallback = 1): number =>
  move[key] ?? CUT_CONTROLS[move.kind]?.[key]?.usual ?? fallback;

/** The way a transition goes: its own, or the usual. */
export const dirOf = (move: CutMove): CutDir => move.dir ?? CUT_CONTROLS[move.kind]?.dir?.[0][0] ?? "left";

/** The colour of a transition: its own, or the usual. */
export const colorOf = (move: CutMove): string => move.color ?? CUT_CONTROLS[move.kind]?.color ?? "#000000";

/** A short line of a transition's changed controls, in words, for the AI's outline: "strength 150%, dir up". Empty when all are usual. */
export function controlsLine(move: CutMove): string {
  const c = CUT_CONTROLS[move.kind] ?? {};
  return CONTROL_KEYS.filter((k) => move[k] !== undefined)
    .map((k) => {
      const range = (c as Record<string, unknown>)[k] as CutRange | undefined;
      const v = move[k];
      if (k === "flip") return c.flip?.on.toLowerCase() ?? "flip";
      if (typeof v === "number" && range) return `${k} ${range.unit === "%" ? `${Math.round(v * 100)}%` : `${v}${range.unit === "/s" ? " a second" : range.unit}`}`;
      return `${k} ${v}`;
    })
    .join(", ");
}

/** Every kind's controls in words, for the AI: which it has, what each does and its range. Made from `CUT_CONTROLS`, so it never goes out of date. */
export function controlsHelp(): string {
  const said = (k: ControlKey, r: CutRange) =>
    `${k} (${r.hint.toLowerCase()}, ${r.min} to ${r.max}${r.unit === "%" ? ` where ${r.usual} is usual` : `, usually ${r.usual}`}${r.unit === "°" ? " degrees" : r.unit === "/s" ? " a second" : ""})`;
  return (Object.entries(CUT_CONTROLS) as [CutMoveKind, CutControls][])
    .map(([kind, c]) => {
      const bits: string[] = [];
      if (c.dir) bits.push(`dir (${c.dir.map(([d, , name]) => `${d}: ${name.toLowerCase()}`).join(", ")}; usually ${c.dir[0][0]})`);
      if (c.flip) bits.push(`flip (true: ${c.flip.on.toLowerCase()}; usually ${c.flip.off.toLowerCase()})`);
      if (c.color) bits.push(`color (#rrggbb, usually ${c.color})`);
      for (const k of NUMBER_KEYS) if (c[k]) bits.push(said(k, c[k]!));
      return `${kind}: ${bits.join(", ")}`;
    })
    .join("; ");
}

/** The transitions in families, in the order the cut menu and the Kind list show them. Every kind is in one. */
export const CUT_GROUPS: [string, CutMoveKind[]][] = [
  ["Dissolves", ["dissolve", "dissolve-film", "dissolve-add", "dip-black", "dip-white", "dip-color"]],
  ["Camera", ["zoom-in", "zoom-out", "whip-pan", "push", "spin", "crash-zoom", "blur-cut", "lens-warp", "elastic", "film-roll"]],
  ["Light", ["flash", "light-sweep", "flicker", "strobe"]],
  ["Wipes", ["luma-fade", "gradient-wipe", "split-panels", "circle"]],
  ["Warps and glitches", ["wave-warp", "melt", "glitch", "static"]],
];

/** Common words a designer might search for, beside each transition's name and family (#477). */
export const CUT_MOVE_WORDS: Record<CutMoveKind, string[]> = {
  dissolve: ["fade", "cross", "mix", "blend"],
  "dissolve-film": ["fade", "cross", "film"],
  "dissolve-add": ["fade", "bright", "light", "add"],
  "dip-black": ["fade", "black", "dark"],
  "dip-white": ["fade", "white", "bright"],
  "dip-color": ["fade", "colour", "color"],
  "zoom-in": ["zoom", "scale", "punch in", "grow"],
  "zoom-out": ["zoom", "scale", "shrink"],
  "whip-pan": ["swipe", "swish", "fast", "pan", "blur", "slide"],
  push: ["slide", "swipe", "move", "pan"],
  spin: ["rotate", "turn", "roll", "twist"],
  "crash-zoom": ["zoom", "punch in", "fast", "impact"],
  "blur-cut": ["blur", "motion", "smear", "fast"],
  flash: ["flash", "bright", "white", "light"],
  "light-sweep": ["light", "shine", "sweep", "glare", "glint"],
  "luma-fade": ["fade", "brightness", "light", "dark"],
  "gradient-wipe": ["wipe", "gradient", "reveal", "fade"],
  "lens-warp": ["warp", "lens", "zoom", "distort", "bulge"],
  "wave-warp": ["wave", "ripple", "water", "distort"],
  glitch: ["glitch", "rgb", "digital", "error", "chromatic"],
  flicker: ["flicker", "film", "old", "vintage", "flash"],
  "split-panels": ["split", "panels", "slide", "blinds"],
  elastic: ["stretch", "squash", "bounce", "rubber"],
  melt: ["melt", "liquid", "drip", "distort"],
  "film-roll": ["roll", "film", "slide", "scroll", "vertical"],
  static: ["static", "noise", "tv", "vhs", "scanline"],
  circle: ["circle", "iris", "round", "reveal"],
  strobe: ["strobe", "flash", "blink"],
};

/** The family a transition is in, by name. */
export const familyOf = (kind: CutMoveKind): string => CUT_GROUPS.find(([, kinds]) => kinds.includes(kind))?.[0] ?? "";

/** Whether a transition shows both clips at once, using the footage past each end of the cut. */
export const showsBoth = (kind: CutMoveKind): boolean => kind === "dissolve" || kind === "dissolve-film" || kind === "dissolve-add" || kind === "push" || kind === "film-roll" || kind === "luma-fade" || kind === "gradient-wipe" || kind === "split-panels" || kind === "circle" || kind === "strobe" || kind === "wave-warp" || kind === "melt";
/** How long a new transition lasts, and the shortest and longest it can be, in seconds. */
export const CUT_MOVE_SECONDS = 0.5;
/** How long a new transition lasts where it is not the usual 0.5 s, in seconds. */
const USUAL_SECONDS: Partial<Record<CutMoveKind, number>> = { "light-sweep": 0.5, flicker: 0.3, "luma-fade": 1, "gradient-wipe": 1, "split-panels": 0.8, circle: 0.7, strobe: 0.6, "wave-warp": 0.7, melt: 0.8 };
/** How long a new transition of this kind lasts: moves are quicker than dissolves, about 12 pictures at 30 a second. */
export const usualSeconds = (kind: CutMoveKind): number => USUAL_SECONDS[kind] ?? (kind in STRAIGHT ? 0.4 : CUT_MOVE_SECONDS);
export const CUT_MOVE_MIN = 0.1;
export const CUT_MOVE_MAX = 2;

/** How close the end of one clip and the start of the next must be to count as a cut, in seconds: under a picture. */
const TOUCH = 0.02;

const rowCache = new WeakMap<Doc, Map<string, Map<string, number>>>();

/**
 * The row each thing of a frame with tracks sits on in Edit. Edit moves a clip off its saved track when the
 * layers say it is drawn on the other side of something (#238), so the rows Edit shows, not the saved
 * track, say which clips share a track. Null for a frame without tracks.
 */
function editRows(doc: Doc, parent: El): Map<string, number> | null {
  if (!parent.tracks?.length) return null;
  let byParent = rowCache.get(doc);
  if (!byParent) rowCache.set(doc, (byParent = new Map()));
  let rows = byParent.get(parent.id);
  if (!rows) {
    rows = new Map(trackRows(doc, parent).flatMap((row, i) => row.items.map((it) => [it.id, i] as const)));
    byParent.set(parent.id, rows);
  }
  return rows;
}

/** Things that can sit on either side of a cut with a transition. */
export const canCut = (el: { type: string }) => el.type === "video" || el.type === "image";

/** The clip that ends where this one starts, on the same track as Edit shows it: the other side of its cut. */
export function clipBefore(doc: Doc, el: El, scene: El): El | null {
  if (!canCut(el) || !el.parentId) return null;
  const parent = doc.elements[el.parentId];
  if (!parent) return null;
  const rows = editRows(doc, parent);
  const sameTrack = (o: El) => (rows ? rows.get(o.id) === rows.get(el.id) : (o.track ?? "") === (el.track ?? ""));
  const at = spanOf(el, scene).start;
  let best: El | null = null;
  let gap = TOUCH;
  for (const id of parent.childIds) {
    const o = doc.elements[id];
    if (!o || o.id === el.id || !canCut(o) || !sameTrack(o)) continue;
    const s = spanOf(o, scene);
    if (s.start >= at) continue;
    const d = Math.abs(s.end - at);
    if (d <= gap) {
      best = o;
      gap = d;
    }
  }
  return best;
}

/** A cut: the clip going out, the clip coming in, and the moment between them in its frame. */
export interface Seam {
  a: El;
  b: El;
  at: number;
}

const seamCache = new WeakMap<Doc, Map<string, Seam[]>>();

/**
 * Every cut in a frame, in the order the clips coming in are listed. The one way cuts are found: the
 * timeline in both views, the settings panel and the picture all ask here. Worked out once for each design.
 */
export function seamsIn(doc: Doc, scene: El): Seam[] {
  let byScene = seamCache.get(doc);
  if (!byScene) seamCache.set(doc, (byScene = new Map()));
  const known = byScene.get(scene.id);
  if (known) return known;
  const out: Seam[] = [];
  const walk = (id: string) => {
    for (const c of doc.elements[id]?.childIds ?? []) {
      const b = doc.elements[c];
      if (!b) continue;
      const a = clipBefore(doc, b, scene);
      if (a) out.push({ a, b, at: spanOf(b, scene).start });
      walk(c);
    }
  };
  walk(scene.id);
  byScene.set(scene.id, out);
  return out;
}

/** The clips in a frame that have a cut just before them, in the order they are listed. */
export const cutsIn = (doc: Doc, scene: El): string[] => seamsIn(doc, scene).map((s) => s.b.id);

/** How long a transition really lasts: never longer than either clip, so each half fits inside its clip. */
export function moveLength(move: CutMove, before: El, after: El, scene: El): number {
  const a = spanOf(before, scene);
  const b = spanOf(after, scene);
  return Math.max(0, Math.min(move.seconds, a.end - a.start, b.end - b.start));
}

/** The time a transition takes in its frame: half before the cut and half after. */
export function moveSpan(move: CutMove, a: El, b: El, at: number, scene: El): { from: number; to: number } {
  const half = moveLength(move, a, b, scene) / 2;
  return { from: at - half, to: at + half };
}

/** One clip's part in one transition. */
interface Part {
  kind: CutMoveKind;
  /** The transition itself, with its controls. */
  move: CutMove;
  /** The clip going out, or the clip coming in. */
  role: "out" | "in";
  /** Whether this clip is drawn over the other one. */
  front: boolean;
  /** The clip on the other side of the cut. */
  other: string;
  from: number;
  to: number;
  /** The moment of the cut itself, where the clip going out ends and the clip coming in starts. */
  cut: number;
}

/** Each clip in a transition: the time it shows, from before its start to past its end, and its parts. */
interface Shown {
  start: number;
  end: number;
  parts: Part[];
}

const plans = new WeakMap<Doc, Map<string, Map<string, Shown>>>();

/** Every clip of a frame that is in a transition. Worked out once for each design, as it is asked for at every picture. */
function planOf(doc: Doc, scene: El): Map<string, Shown> {
  let byScene = plans.get(doc);
  if (!byScene) plans.set(doc, (byScene = new Map()));
  const known = byScene.get(scene.id);
  if (known) return known;
  const plan = new Map<string, Shown>();
  const entry = (el: El) => {
    let s = plan.get(el.id);
    if (!s) {
      const span = spanOf(el, scene);
      plan.set(el.id, (s = { start: span.start, end: span.end, parts: [] }));
    }
    return s;
  };
  for (const { a, b, at } of seamsIn(doc, scene)) {
    const move = b.cutIn;
    if (!move) continue;
    const { from, to } = moveSpan(move, a, b, at, scene);
    if (to - from < 0.02) continue;
    const siblings = doc.elements[b.parentId ?? ""]?.childIds ?? [];
    // what comes later in the list is drawn over what comes before
    const bFront = siblings.indexOf(b.id) > siblings.indexOf(a.id);
    const kind = move.kind;
    const sa = entry(a);
    const sb = entry(b);
    sa.parts.push({ kind, move, role: "out", front: !bFront, other: b.id, from, to, cut: at });
    sb.parts.push({ kind, move, role: "in", front: bFront, other: a.id, from, to, cut: at });
    if (showsBoth(kind)) {
      sa.end = Math.max(sa.end, to);
      sb.start = Math.min(sb.start, from);
    }
  }
  byScene.set(scene.id, plan);
  return plan;
}

/** The time a thing shows in its frame: its own span, widened where a transition shows it past its ends. */
export function shownSpanOf(doc: Doc, el: El, scene: El): { start: number; end: number } {
  const s = canCut(el) ? planOf(doc, scene).get(el.id) : undefined;
  return s ? { start: s.start, end: s.end } : spanOf(el, scene);
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
/** The way a direction points, as shares of the box: right and down are plus. */
const unitOf = (d: CutDir): [number, number] => (d === "left" ? [-1, 0] : d === "right" ? [1, 0] : d === "up" ? [0, -1] : [0, 1]);
/** How strong a transition is, as a share of its usual look. */
const strengthOf = (move: CutMove) => controlOf(move, "strength");
/** Slow at both ends, quick through the middle. */
const smooth = (p: number) => p * p * (3 - 2 * p);

/**
 * In an additive dissolve, how much of a clip is added in at `p` (0 to 1 through the transition): the clip coming
 * in rises to full over the first half while the one going out stays whole, then the one going out sinks away.
 * Both are whole at the middle, which is the bright flash.
 */
function addedAmount(role: "out" | "in", p: number, strength = 1): number {
  const added = role === "in" ? (p < 0.5 ? smooth(clamp01(p * 2)) : 1) : p < 0.5 ? 1 : smooth(clamp01(2 - p * 2));
  // less strong leans toward a plain dissolve, whose two shares always make one whole picture; stronger adds more light in the middle
  const plain = role === "in" ? smooth(p) : 1 - smooth(p);
  const s = Math.min(1, strength);
  return plain + (added - plain) * s + Math.max(0, strength - 1) * Math.sin(Math.PI * p) * 0.5;
}

/** How big a smooth zoom makes the clip going out at the cut; the clip coming in starts at one over this. */
const ZOOM_REACH = 2.5;
/** How long one picture is taken for, in seconds: the zoom blur is the zoom during it. Half of a picture at 30 a second would look too clean for a move this quick. */
const SHUTTER = 1 / 30;
/** Slow to start, then quicker and quicker up to the middle, then slowing the same way: speed peaks at three times the average, on the cut. */
const rush = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - 4 * (1 - p) ** 3);
const rushSpeed = (p: number) => 12 * Math.min(p, 1 - p) ** 2;

/**
 * In a smooth zoom, how big a clip's picture is, and how much it smears, `p` of the way (0 to 1) through the
 * transition. One zoom runs through the cut. Zooming in, the clip going out grows from whole to ZOOM_REACH, and the
 * clip coming in carries on from one over ZOOM_REACH back to whole; zooming out runs the other way. It counts in
 * steps of size, not of pixels, so each picture changes by the same share, as a camera pushing in or pulling out does.
 * `grow` is how big the clip going out gets at the cut.
 */
function zoomAt(dir: 1 | -1, role: "out" | "in", p: number, len: number, grow = ZOOM_REACH): NonNullable<El["camera"]> {
  const reach = 2 * Math.log(grow);
  const k = dir * (reach * rush(p) - (role === "in" ? reach : 0));
  const speed = (reach * rushSpeed(p)) / len;
  return { scale: Math.exp(k), blur: 1 - Math.exp(-dir * speed * SHUTTER) };
}

/** The dark line between two pictures of a film roll, as a share of the height, like the gap between frames on film. */
const FILM_GAP = 0.06;

/**
 * In a push or a film roll, where a clip's picture has slid to (its way and its frame line from its controls), and how much it streaks, `p` of the way (0 to 1)
 * through the transition. The two clips sit side by side, or one under the other with a dark line between them
 * for a film roll, and slide together, slow at both ends and quickest as the seam between them crosses the
 * middle, so the clip coming in pushes the one going out away: to the left for a push, up for a film roll.
 */
function slideAt(move: CutMove, role: "out" | "in", p: number, len: number): NonNullable<El["camera"]> {
  const reach = move.kind === "film-roll" ? 1 + controlOf(move, "line", FILM_GAP) : 1;
  const d = reach * smooth(p) - (role === "in" ? reach : 0);
  const speed = (reach * 6 * p * (1 - p)) / len;
  const [ux, uy] = unitOf(dirOf(move));
  return { scale: 1, blur: 0, shift: [ux * d, uy * d], smear: [ux * speed * SHUTTER, uy * speed * SHUTTER], clear: true };
}

/** How big a crash zoom punches the clip going out at the cut: harder than a smooth zoom. */
const CRASH_REACH = 4;
/** How far the picture shakes as a crash zoom lands, as a share of the box, and how many times it shakes. */
const SHAKE = 0.05;
const SHAKES = 3;

/** Where a landing shake has the picture `q` of the way (0 to 1) through it: quick wiggles that die away. */
function shakeAt(q: number): [number, number] {
  const fade = (1 - q) ** 2;
  const w = 2 * Math.PI * SHAKES * q;
  return [SHAKE * fade * Math.sin(w), SHAKE * 0.6 * fade * Math.sin(w * 1.3 + 1.1)];
}

/**
 * In a crash zoom, how a clip's picture looks `p` of the way (0 to 1) through the transition. The clip going out
 * punches in hard, faster and faster into a zoom blur. The clip coming in lands with a jolt: a touch big, shaking
 * for a moment, then still and whole.
 */
function crashAt(role: "out" | "in", p: number, len: number, strength: number): NonNullable<El["camera"]> {
  if (role === "out") return zoomAt(1, "out", p, len, CRASH_REACH ** strength);
  const q = clamp01(p * 2 - 1);
  const [sx, sy] = shakeAt(q);
  // the shake's move during one picture, so each jolt smears a little the way it moved
  const [wx, wy] = shakeAt(Math.max(0, q - (2 * SHUTTER) / len));
  return { scale: 1 + 0.08 * strength * (1 - q) ** 2, blur: 0, shift: [sx * strength, sy * strength], smear: [(sx - wx) * strength, (sy - wy) * strength] };
}

/** How far a lens warp zoom bends the pictures at the cut: the corners reach out to about twice as far. */
const WARP = 1;

/**
 * In a lens warp zoom, a smooth zoom in whose pictures also bend like a fisheye, `p` of the way (0 to 1) through
 * the transition: the bend grows with the zoom into the cut and unwinds with it after, so both clips are flat at
 * their ends.
 */
function warpAt(role: "out" | "in", p: number, len: number, move: CutMove): NonNullable<El["camera"]> {
  return { ...zoomAt(1, role, p, len, ZOOM_REACH ** controlOf(move, "zoom")), warp: WARP * strengthOf(move) * 2 * (role === "out" ? rush(p) : 1 - rush(p)) };
}

/** How far a wave warp ripples the pictures at the cut, as a share of the box, and how many times the ripples roll by. */
const WAVE = 0.04;
const WAVE_ROLLS = 2;
/** The middle part of a wave warp, as a share of it, where one clip quickly dissolves into the other. */
const WAVE_MIX = 0.25;

/** How far a liquid melt runs the pictures down at the middle, as a share of the height, at the longest drip. */
const MELT = 0.3;

/**
 * How much of the clip in front shows `p` of the way (0 to 1) through a transition that dissolves quickly in its
 * middle quarter, hidden in what happens to both pictures there, and how strong that is: from nothing at the ends
 * to the fullest in the middle.
 */
function midMix(role: "out" | "in", front: boolean, p: number): { show: number; swell: number } {
  const k = smooth(clamp01((p - (1 - WAVE_MIX) / 2) / WAVE_MIX));
  return { show: front ? (role === "in" ? k : 1 - k) : 1, swell: 0.5 - 0.5 * Math.cos(2 * Math.PI * p) };
}

/**
 * In a wave warp, how both clips ripple `p` of the way (0 to 1) through the transition, and how much of the clip in
 * front shows. The ripples swell from nothing to their fullest in the middle and die away, rolling on all the
 * while, and the two clips ripple together, so the quick dissolve in the middle hides inside the water. A liquid
 * melt is the same, with the pictures running down in drips instead of rippling.
 */
function liquidAt(move: CutMove, role: "out" | "in", front: boolean, p: number): { camera: NonNullable<El["camera"]>; show: number } {
  const kind = move.kind;
  const mid = midMix(role, front, p);
  const show = mid.show;
  const swell = mid.swell * strengthOf(move);
  const camera: NonNullable<El["camera"]> =
    kind === "melt"
      ? { scale: 1, blur: 0, melt: MELT * swell }
      : // smaller ripples sway less, in step with their size, so a ripple keeps its shape at any size
        { scale: 1, blur: 0, wave: { amount: WAVE * swell * (controlOf(move, "size") / (CUT_CONTROLS["wave-warp"]!.size!.usual)), phase: 2 * Math.PI * controlOf(move, "count", WAVE_ROLLS) * p, size: controlOf(move, "size"), ...(dirOf(move) === "up" ? { upright: true } : {}) } };
  return { camera, show };
}

/** How many times a second a glitch jumps to a new pattern: every other picture, so it stutters instead of flowing. */
const GLITCH_STEPS = 15;
/** How many stops a glitch's flicker brightens or darkens the picture at most. */
const GLITCH_FLICKER = 0.6;

/** A number from 0 to 1 that looks random but is always the same for the same `n`. */
const noise = (n: number) => {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

/**
 * In an RGB split glitch, how a clip breaks up `p` of the way (0 to 1) through the transition: a straight cut on the
 * worst of it. The clip going out breaks up more and more, the clip coming in snaps back together quickly, and the
 * pattern and a flicker of light jump to new values in steps rather than flowing.
 */
function glitchAt(role: "out" | "in", p: number, len: number, move: CutMove): { camera: NonNullable<El["camera"]>; lift: number } {
  const step = Math.floor(p * len * GLITCH_STEPS);
  const amount = role === "out" ? clamp01(p * 2) ** 2 : (1 - clamp01(p * 2 - 1)) ** 3;
  // jagged, not smooth: each step is a little stronger or weaker than the even rise or fall
  const jag = amount * (0.7 + 0.3 * noise(step + 7)) * strengthOf(move);
  return { camera: { scale: 1, blur: 0, glitch: jag, seed: step, pieces: controlOf(move, "count") }, lift: GLITCH_FLICKER * jag * (noise(step + 3) * 2 - 1) };
}

/**
 * In a scanline static, how a clip looks `p` of the way (0 to 1) through the transition: a straight cut hidden in
 * an old television's static. The snow and scanlines rise into the cut and clear after it, the snow new on every
 * picture, as a gentler kind of glitch.
 */
function staticAt(role: "out" | "in", p: number, len: number, strength: number): NonNullable<El["camera"]> {
  const amount = (role === "out" ? clamp01(p * 2) ** 2 : (1 - clamp01(p * 2 - 1)) ** 2) * strength;
  return { scale: 1, blur: 0, snow: amount, seed: Math.floor(p * len * FLICKER_STEPS) };
}

/** How many stops a film flicker brightens or darkens a picture at most, and how far it jolts it up or down, as a share of the box. */
const FLICKER_STOPS = 1.2;
const FLICKER_JOLT = 0.012;
/** How many times a second a film flicker changes: every picture at 30 a second, like a film gate. */
const FLICKER_STEPS = 30;

/**
 * In a film flicker, how a clip looks `p` of the way (0 to 1) through the transition: a straight cut hidden in an old
 * projector's flicker. Each picture is a little brighter or darker than the last and jolts up or down a touch,
 * strongest on the cut, never enough to lose a face.
 */
function flickerAt(p: number, len: number, amount: number): Straight {
  const step = Math.floor(p * len * FLICKER_STEPS);
  const strength = Math.sin(Math.PI * p) * amount;
  return {
    lift: FLICKER_STOPS * strength * (noise(step + 11) * 2 - 1),
    camera: { scale: 1, blur: 0, shift: [0, FLICKER_JOLT * strength * (noise(step + 19) * 2 - 1)] },
  };
}

/** How far an elastic stretch pulls each clip to the side at the cut, as a share of the width, and how much wider it gets. */
const ELASTIC_PULL = 0.6;
const ELASTIC_STRETCH = 1.5;
/** How far past its place the clip coming in springs before it settles, as a share of the pull. */
const ELASTIC_BOUNCE = 1.7;

/** Quick at first, a little past the end, then back: the snap of something elastic letting go. */
const springOut = (q: number) => 1 + (ELASTIC_BOUNCE + 1) * (q - 1) ** 3 + ELASTIC_BOUNCE * (q - 1) ** 2;

/**
 * In an elastic stretch, how a clip looks `p` of the way (0 to 1) through the transition: a straight cut in the
 * middle. The clip going out is pulled off its way (to the left, usually), stretching wider faster and faster, and the clip coming in
 * snaps in from the right, wide at first, springing a touch past its place and back as it shrinks to its own shape.
 */
function elasticAt(role: "out" | "in", p: number, len: number, move: CutMove): NonNullable<El["camera"]> {
  const [ux, uy] = unitOf(dirOf(move));
  const pull = ELASTIC_PULL * strengthOf(move);
  // stretched along the way it is pulled, so an upward pull makes it taller
  const along = (k: number): [number, number] => (ux ? [1 + ELASTIC_STRETCH * strengthOf(move) * k, 1] : [1, 1 + ELASTIC_STRETCH * strengthOf(move) * k]);
  if (role === "out") {
    const q = clamp01(p * 2) ** 3;
    const speed = (3 * clamp01(p * 2) ** 2 * 2 * pull) / len;
    return { scale: 1, blur: 0, shift: [ux * pull * q, uy * pull * q], smear: [ux * speed * SHUTTER, uy * speed * SHUTTER], stretch: along(q) };
  }
  const q = clamp01(p * 2 - 1);
  const back = pull * (1 - springOut(q));
  return { scale: 1, blur: 0, shift: [-ux * back, -uy * back], stretch: along((1 - q) ** 3) };
}

/** How bright a strobe's flashes are at their brightest, as a share of white. */
const STROBE_FLASH = 0.75;

/**
 * In a strobe, how a clip looks `p` of the way (0 to 1) through a transition `len` seconds long: the picture snaps
 * between the two clips on every picture, more and more often the clip coming in, under flashes of white on every
 * other picture that are brightest in the middle. Both clips are there the whole time; the one in front shows or
 * hides.
 */
function strobeAt(role: "out" | "in", front: boolean, p: number, len: number, move: CutMove): { show: number; wash?: Wash } {
  // two pictures to each flash: one lit, one not
  const step = Math.floor(p * len * controlOf(move, "count") * 2);
  const next = noise(step + 5) < p * 1.4 - 0.2;
  const show = !front ? 1 : (role === "in") === next ? 1 : 0;
  const glow = Math.sin(Math.PI * p);
  return { show, ...(step % 2 === 0 && glow > 0.3 ? { wash: { color: colorOf(move), amount: STROBE_FLASH * glow } } : {}) };
}

/** How wide a directional blur's streak is at the cut, as a share of the box's width. */
const STREAK = 0.25;

/**
 * In a directional blur, how a clip's picture streaks `p` of the way (0 to 1) through the transition: sideways,
 * both ways evenly, so the picture stays where it is. The streak grows into the cut and fades after it.
 */
function streakAt(p: number, move: CutMove): NonNullable<El["camera"]> {
  const w = (STREAK * strengthOf(move) * rushSpeed(p)) / 3;
  return dirOf(move) === "up" ? { scale: 1, blur: 0, shift: [0, w / 2], smear: [0, w] } : { scale: 1, blur: 0, shift: [w / 2, 0], smear: [w, 0] };
}

/** How much an exposure flash brightens the clips at the cut, in stops of light: enough to burn the picture to white. */
const FLASH_STOPS = 5;

/**
 * In an exposure flash, how much a clip is brightened, in stops, `p` of the way (0 to 1) through the transition.
 * A straight cut on the brightest moment: the clip going out burns up to white quickly, like a camera flash
 * going off, and the clip coming in comes back out of the white more slowly, the way a flash fades.
 */
function flashAt(role: "out" | "in", p: number): number {
  return FLASH_STOPS * (role === "out" ? clamp01(p * 2) ** 3 : (1 - clamp01(p * 2 - 1)) ** 2);
}

/** How much a light sweep's band whitens the picture, and how many stops it brightens all of it, at the cut. */
const SWEEP_PEAK = 0.9;
const SWEEP_STOPS = 1;

/**
 * In a light sweep, the band of light over a clip and how much it brightens the whole picture, `p` of the way
 * (0 to 1) through the transition. A soft band of light (white, usually) crosses the clip at its angle,
 * brightest as it crosses the middle, where the straight cut hides under it.
 */
function sweepAt(p: number, move: CutMove): { wash: Wash; lift: number } {
  const glow = Math.sin(Math.PI * p);
  const width = controlOf(move, "soft");
  return { wash: { color: colorOf(move), amount: SWEEP_PEAK * glow, band: { at: -width + (1 + 2 * width) * smooth(p), width, angle: controlOf(move, "angle") } }, lift: SWEEP_STOPS * glow };
}

/** How soft the edges of split panels are: nearly crisp, as shapes are cut, not faded. */
const PANEL_SOFT = 0.01;

/**
 * In a luma fade, the brightness above which the clip in front shows, `p` of the way (0 to 1) through the
 * transition. Going out, its darkest parts go first and its brightest last; coming in, its brightest parts come
 * first and its darkest last. A gradient wipe goes the same way across the clip instead, with a soft edge
 * moving from left to right, split panels in three upright panels, left first, each from the bottom up, and a
 * circle growing from the middle, both with crisp edges. A clip going out goes in the same order as a clip coming
 * in would come.
 */
function revealAt(role: "out" | "in", p: number, move: CutMove, by?: NonNullable<El["reveal"]>["by"]): NonNullable<El["reveal"]> {
  // never quite 0, so even a hard edge is still an edge
  const soft = Math.max(0.002, CUT_CONTROLS[move.kind]?.soft ? controlOf(move, "soft") : PANEL_SOFT);
  const k = smooth(p);
  const at = role === "out" ? -soft + (1 + 2 * soft) * k : 1 + soft - (1 + 2 * soft) * k;
  // a shape goes out in the order it would come in, so the clip going out counts the other way; flip turns both round
  const flip = (by !== undefined && role === "out") !== !!move.flip;
  const way = by === "across" || by === "panels" ? { toward: unitOf(dirOf(move)), ...(by === "panels" ? { pieces: controlOf(move, "count") } : {}) } : {};
  return { at, soft, ...(by ? { by } : {}), ...(flip ? { flip } : {}), ...way };
}

/** How far a smooth spin turns the pictures in all, in degrees: each clip a quarter turn on its side of the cut. */
const SPIN_TURN = 180;
/** How much bigger a smooth spin makes the pictures at the cut, so the turned corners show less of the mirrored edges. */
const SPIN_GROW = 0.15;

/**
 * In a smooth spin, how far a clip's picture has turned, and how much it smears, `p` of the way (0 to 1) through
 * the transition. One spin runs clockwise through the cut: the clip going out turns faster and faster, and the
 * clip coming in carries on from a quarter turn back, slowing until it is upright. Both grow a little toward the cut.
 */
function spinAt(role: "out" | "in", p: number, len: number, move: CutMove): NonNullable<El["camera"]> {
  const all = SPIN_TURN * strengthOf(move) * (move.flip ? -1 : 1);
  const turn = all * rush(p) - (role === "in" ? all : 0);
  const speed = (all * rushSpeed(p)) / len;
  const grow = role === "out" ? rush(p) : 1 - rush(p);
  return { scale: 1 + 2 * SPIN_GROW * grow, blur: 0, turn, spin: speed * SHUTTER };
}

/** How far a whip pan slides the pictures in all, in widths of the box: each clip slides one width on its side of the cut. */
const PAN_TRAVEL = 2;

/**
 * In a whip pan, where a clip's picture has slid to, and how much it streaks, `p` of the way (0 to 1) through the
 * transition. The camera whips one way, so the pictures slide the other (to the left, usually): the clip going out leaves
 * faster and faster, and the clip coming in arrives from the right at the same speed and slows into place.
 */
function panAt(role: "out" | "in", p: number, len: number, move: CutMove): NonNullable<El["camera"]> {
  const [ux, uy] = unitOf(dirOf(move));
  const d = PAN_TRAVEL * rush(p) - (role === "in" ? PAN_TRAVEL : 0);
  // strength is how much it streaks: the slide itself always leaves the picture
  const streak = ((PAN_TRAVEL * rushSpeed(p)) / len) * SHUTTER * strengthOf(move);
  return { scale: 1, blur: 0, shift: [ux * d, uy * d], smear: [ux * streak, uy * streak] };
}

/** How a clip looks in a transition that is a straight cut in the middle, on its own side of the cut. */
interface Straight {
  camera?: NonNullable<El["camera"]>;
  lift?: number;
  wash?: Wash;
}

/**
 * The transitions that are a straight cut in the middle, hidden by what happens around it, and how a clip looks
 * in each, `p` of the way (0 to 1) through a transition `len` seconds long. Neither clip shows past its own end.
 */
const STRAIGHT: Partial<Record<CutMoveKind, (role: "out" | "in", p: number, len: number, move: CutMove) => Straight>> = {
  "zoom-in": (role, p, len, m) => ({ camera: zoomAt(1, role, p, len, ZOOM_REACH ** strengthOf(m)) }),
  "zoom-out": (role, p, len, m) => ({ camera: zoomAt(-1, role, p, len, ZOOM_REACH ** strengthOf(m)) }),
  "whip-pan": (role, p, len, m) => ({ camera: panAt(role, p, len, m) }),
  spin: (role, p, len, m) => ({ camera: spinAt(role, p, len, m) }),
  "crash-zoom": (role, p, len, m) => ({ camera: crashAt(role, p, len, strengthOf(m)) }),
  "blur-cut": (_, p, __, m) => ({ camera: streakAt(p, m) }),
  "lens-warp": (role, p, len, m) => ({ camera: warpAt(role, p, len, m) }),
  glitch: (role, p, len, m) => glitchAt(role, p, len, m),
  flash: (role, p, _, m) => {
    const burn = flashAt(role, p);
    // the brightest moments burn right through to its colour (white, usually), as a dip covers a clip
    return { lift: burn * strengthOf(m), wash: { color: colorOf(m), amount: (burn / FLASH_STOPS) ** 4 * Math.min(1, strengthOf(m)) } };
  },
  "light-sweep": (_, p, __, m) => sweepAt(p, m),
  flicker: (_, p, len, m) => flickerAt(p, len, strengthOf(m)),
  elastic: (role, p, len, m) => ({ camera: elasticAt(role, p, len, m) }),
  static: (role, p, len, m) => ({ camera: staticAt(role, p, len, strengthOf(m)) }),
};

/**
 * How a clip looks at one moment because of its transitions: how much of it shows (1 is all), how much a dip
 * covers it with colour, on the clip in front, how it mixes with the clip behind, how a move shifts its
 * picture, which parts of it a luma fade shows, and how many stops a flash brightens it (`lift`). Null when no transition touches it then.
 */
export function cutLookAt(
  doc: Doc,
  el: El,
  scene: El,
  t: number,
): { show: number; wash?: Wash; mix?: NonNullable<El["mix"]>; camera?: NonNullable<El["camera"]>; reveal?: NonNullable<El["reveal"]>; lift?: number } | null {
  if (!canCut(el)) return null;
  const s = planOf(doc, scene).get(el.id);
  if (!s) return null;
  let show = 1;
  let wash: Wash | undefined;
  let mix: El["mix"];
  let camera: El["camera"];
  let lift = 0;
  let reveal: El["reveal"];
  for (const p of s.parts) {
    if (t < p.from || t >= p.to) continue;
    const len = p.to - p.from;
    // each clip's own side of the cut, told by the cut itself, so the moment of the cut is never on neither side
    const ownSide = p.role === "out" ? t < p.cut : t >= p.cut;
    const straight = STRAIGHT[p.kind];
    if (straight) {
      // a straight cut in the middle, so each clip changes only on its own side of the cut
      const k = (t - p.from) / len;
      if (ownSide) {
        const look = straight(p.role, k, len, p.move);
        if (look.camera) camera = look.camera;
        lift += look.lift ?? 0;
        if (look.wash && look.wash.amount > (wash?.amount ?? 0)) wash = look.wash;
      }
    } else if (p.kind === "strobe") {
      const s = strobeAt(p.role, p.front, clamp01((t - p.from) / len), len, p.move);
      show *= s.show;
      if (s.wash && s.wash.amount > (wash?.amount ?? 0)) wash = s.wash;
    } else if (p.kind === "wave-warp" || p.kind === "melt") {
      const w = liquidAt(p.move, p.role, p.front, clamp01((t - p.from) / len));
      camera = w.camera;
      show *= w.show;
    } else if (p.kind === "luma-fade" || p.kind === "gradient-wipe" || p.kind === "split-panels" || p.kind === "circle") {
      // only the clip in front goes or comes, by its brightness or across it; the one behind stays whole, as in a dissolve
      const by = p.kind === "gradient-wipe" ? "across" : p.kind === "split-panels" ? "panels" : p.kind === "circle" ? "circle" : undefined;
      if (p.front) reveal = revealAt(p.role, clamp01((t - p.from) / len), p.move, by);
    } else if (p.kind === "push" || p.kind === "film-roll") {
      // both clips show for the whole slide, side by side
      camera = slideAt(p.move, p.role, clamp01((t - p.from) / len), len);
    } else if (p.kind === "dissolve") {
      // only the clip in front fades; the one behind stays whole, so the picture never dims in the middle
      const k = smooth(clamp01((t - p.from) / len));
      if (p.front) show *= p.role === "in" ? k : 1 - k;
    } else if (p.kind === "dissolve-film") {
      // as a dissolve, but the two pictures are mixed as light, so the middle stays bright instead of going muddy
      const k = smooth(clamp01((t - p.from) / len));
      const own = p.role === "in" ? k : 1 - k;
      if (p.front) mix = { with: p.other, own, other: 1 - own, light: true };
    } else if (p.kind === "dissolve-add") {
      // the clip in front carries the mix and draws the one behind with it
      const k = (t - p.from) / len;
      if (p.front) mix = { with: p.other, own: addedAmount(p.role, k, strengthOf(p.move)), other: addedAmount(p.role === "in" ? "out" : "in", k, strengthOf(p.move)) };
    } else {
      // a dip: the colour rises to the cut and falls after it, holding full over the middle `hold` of its length
      const half = len / 2;
      const held = half * controlOf(p.move, "hold", 0);
      const ramp = Math.max(0.001, half - held);
      const amount = !ownSide ? 0 : p.role === "out" ? smooth(clamp01((t - p.from) / ramp)) : smooth(clamp01(1 - (t - p.cut - held) / ramp));
      if (amount > (wash?.amount ?? 0)) wash = { color: p.kind === "dip-white" ? "#ffffff" : p.kind === "dip-color" ? colorOf(p.move) : "#000000", amount };
    }
  }
  return { show, ...(wash ? { wash } : {}), ...(mix ? { mix } : {}), ...(camera ? { camera } : {}), ...(reveal ? { reveal } : {}), ...(lift ? { lift } : {}) };
}

/**
 * Whether a transition has to hold a still picture because a file has no footage past the cut, given the
 * files' lengths in seconds. Used to tell the designer; the picture itself just holds.
 */
export function holdsStill(doc: Doc, after: El, scene: El, fileLength: (src: string) => number): boolean {
  const before = clipBefore(doc, after, scene);
  if (!before || !after.cutIn || !showsBoth(after.cutIn.kind)) return false;
  const half = moveLength(after.cutIn, before, after, scene) / 2;
  const a = spanOf(before, scene);
  const afterA = before.type === "video" ? (fileLength(before.src) - fileTimeAt(before, a.start, a.end)) / (before.speed || 1) : Infinity;
  const beforeB = after.type === "video" ? after.clipFrom / (after.speed || 1) : Infinity;
  return afterA < half - 0.01 || beforeB < half - 0.01;
}
