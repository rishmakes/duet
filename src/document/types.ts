import type { Grade } from "./grade";
import type { Effect } from "./effects";
export type { Effect } from "./effects";
export type ElementType = "frame" | "rect" | "ellipse" | "text" | "image" | "path" | "group" | "instance" | "video" | "sound";

/** One point on a drawn line. All numbers are fractions of the element's box, so resizing just works. */
export interface PathNode {
  x: number;
  y: number;
  /** How far the handle on the way in reaches, from this point. 0 and 0 means none. */
  ix: number;
  iy: number;
  /** How far the handle on the way out reaches, from this point. */
  ox: number;
  oy: number;
}

/** Lines up a frame's children in a row or a column. */
export interface Layout {
  dir: "row" | "column";
  gap: number;
  padX: number;
  padY: number;
  /** Across the direction: start, centre, end, or stretch to fill the frame. */
  align: "start" | "center" | "end" | "stretch";
  /** Along the direction: where the children sit, or spread out with equal space between. */
  justify: "start" | "center" | "end" | "between";
  /** Shrink the frame to fit what is inside it. */
  hug: boolean;
}

export interface Shadow {
  x: number;
  y: number;
  blur: number;
  color: string;
}

/** A box behind text, like the dark pill behind a caption. Pixels. */
export interface Plate {
  fill: string;
  radius: number;
  padX: number;
  padY: number;
  /** One box round each word instead of round each line. */
  each?: boolean;
}

export interface Gradient {
  from: string;
  to: string;
  /** Degrees. 0 runs left to right, 90 runs top to bottom. A round gradient has no direction and keeps it for when it turns back. */
  angle: number;
  /** "radial": round, from the middle (from) out to the corners (to). Left out, it runs in a line at its angle (#15). */
  kind?: "radial";
  /** More colours between the two ends, each at a share of the way from 0 to 1. Left out when there are none (#15). */
  stops?: GradientStop[];
}

/** A colour partway along a gradient. */
export interface GradientStop {
  at: number;
  color: string;
}

/** Every colour of a gradient in order, the two ends included: what the canvas and the SVG draw (#15). */
export function gradientStops(g: Gradient): GradientStop[] {
  const middle = (g.stops ?? []).filter((s) => Number.isFinite(s.at)).map((s) => ({ at: Math.max(0, Math.min(1, s.at)), color: s.color }));
  return [{ at: 0, color: g.from }, ...middle.sort((a, b) => a.at - b.at), { at: 1, color: g.to }];
}

/** The colour a gradient shows partway along, mixed from the colours either side: a new colour added there changes nothing until it is changed (#15). */
export function gradientColourAt(g: Gradient, at: number): string {
  const all = gradientStops(g);
  const k = Math.max(1, all.findIndex((s) => s.at >= at));
  const [a, b] = [all[k - 1], all[k] ?? all[k - 1]];
  const part = b.at > a.at ? (at - a.at) / (b.at - a.at) : 0;
  const read = (c: string) => {
    const h = c.replace("#", "");
    const full = h.length === 3 || h.length === 4 ? [...h].map((d) => d + d).join("") : h;
    return [0, 2, 4, 6].map((i) => (i < full.length ? parseInt(full.slice(i, i + 2), 16) : 255)).map((n) => (Number.isFinite(n) ? n : 0));
  };
  const [ca, cb] = [read(a.color), read(b.color)];
  const mixed = ca.map((v, i) => Math.round(v + (cb[i] - v) * part));
  const hex = mixed.slice(0, 3).map((n) => n.toString(16).padStart(2, "0")).join("");
  return `#${hex}${mixed[3] < 255 ? mixed[3].toString(16).padStart(2, "0") : ""}`;
}

/** Where a gradient runs across a box: a line from x1,y1 to x2,y2 at its angle, or a circle around cx,cy reaching the far corners. */
export function gradientPlace(g: Gradient, x: number, y: number, w: number, h: number) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  if (g.kind === "radial") return { radial: true as const, cx, cy, r: Math.hypot(w, h) / 2 };
  const a = (g.angle * Math.PI) / 180;
  const dx = Math.cos(a);
  const dy = Math.sin(a);
  const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
  return { radial: false as const, x1: cx - dx * half, y1: cy - dy * half, x2: cx + dx * half, y2: cy + dy * half };
}

/** One moment in a change over time: at this second, the property has this value. */
export interface Key {
  /** Seconds from the start of the frame it plays in. */
  t: number;
  v: number;
  /** How it arrives at this value from the one before: at a steady pace, or easing in, out, or both. */
  ease: "linear" | "in" | "out" | "in-out";
  /**
   * The shape of the speed, if the designer shaped it: a curve from 0,0 to 1,1 with two handles, x1 y1 x2 y2.
   * Up is how far along the move it is, across is time. A handle above 1 or below 0 overshoots. It replaces `ease`.
   */
  curve?: [number, number, number, number];
  /**
   * Volume only: how far above (or below) its point each handle of the stretch arriving here sits, in loudness
   * from 0 to 1, the handle of the point before first. With this, `curve` gives only how far along in time the
   * handles sit, so a curve can bulge even between two points at the same level. [0, 0] is smooth and level.
   */
  lift?: [number, number];
}

/** The ready-made ways the picture can change at a cut. A plain cut has none. */
/** A colour over a clip in a transition: see `El.wash`. */
export interface Wash {
  color: string;
  amount: number;
  band?: { at: number; width: number; angle: number };
}

export const CUT_MOVES = ["dissolve", "dissolve-film", "dissolve-add", "dip-black", "dip-white", "dip-color", "zoom-in", "zoom-out", "whip-pan", "push", "spin", "crash-zoom", "blur-cut", "flash", "light-sweep", "luma-fade", "gradient-wipe", "lens-warp", "wave-warp", "glitch", "flicker", "split-panels", "elastic", "melt", "film-roll", "static", "circle", "strobe"] as const;
export type CutMoveKind = (typeof CUT_MOVES)[number];

/** The way a transition goes: the way its picture moves, its edge travels or its band is laid. */
export type CutDir = "left" | "right" | "up" | "down";

/**
 * A transition at a cut: what kind, and how long it lasts in seconds, half before the cut and half after. The
 * rest are its controls, each left out for the usual look; which ones a kind has is `CUT_CONTROLS` in moves.ts.
 */
export interface CutMove {
  kind: CutMoveKind;
  seconds: number;
  /** How strong, as a share of the usual: 1 is the usual look, 0 none of it, 2 twice as much. */
  strength?: number;
  /** Which way it goes. */
  dir?: CutDir;
  /** How soft its edge is, or how wide a band of light, as a share of the way across. */
  soft?: number;
  /** Its colour, #rrggbb. */
  color?: string;
  /** How much of the middle a dip holds the colour fully, as a share of its length. */
  hold?: number;
  /** How thick the dark line between two film frames is, as a share of the height; 0 is none. */
  line?: number;
  /** How many: panels, slices, or flashes a second. */
  count?: number;
  /** The other way round: dark parts first, a circle closing in, a spin turning back. */
  flip?: boolean;
  /** Which way a band of light crosses, in degrees clockwise from going right. */
  angle?: number;
  /** How big its ripples are, as a share of the picture. */
  size?: number;
  /** How far it zooms, as a share of the usual, apart from how far it bends. */
  zoom?: number;
}

/** A note on the timeline of a frame that plays: a moment with a name and a colour, for the editor. It changes nothing in the picture. */
export interface Marker {
  id: string;
  /** Seconds from the start of the frame it plays in. */
  t: number;
  /** A range marker only (#344): where its stretch of time ends, in seconds, after t. Left out for a single moment. */
  end?: number;
  name: string;
  color: string;
}

/** A row on a frame's timeline in Edit: for all that is seen, a higher one in front, or for sound. The sound tracks are under the others. */
export interface Track {
  id: string;
  /** It is for sound, and holds nothing else. Left out, it holds anything that is seen: clips, pictures, text and shapes. */
  sound?: true;
  /** Only a name the designer typed, or Captions. Without one it is called by its place, see `trackName`. */
  name?: string;
  /** The designer typed the name, so it stays also when it reads like one Duet used to give. */
  typed?: true;
  /** Nothing on it is drawn, played or exported, including things put on it later. */
  hidden?: true;
  /** Nothing on it is heard, in playing or in export, including things put on it later. */
  silent?: true;
  /** How loud everything on it is, from 0 to 1, on top of each clip's own volume. Left out when 1. */
  volume?: number;
  /** Duet made it by itself, to hold something. It goes when it is empty; naming it makes it the designer's own. */
  auto?: true;
}

/** One moment in the changing outline of a drawn shape: where every point and its handles are, in pixels inside the parent. */
export interface ShapeKey {
  /** Seconds from the start of the frame it plays in. */
  t: number;
  points: { x: number; y: number; ix: number; iy: number; ox: number; oy: number }[];
  /** How the outline arrives here from the key before, the same words as for any other key. */
  ease: Key["ease"];
  curve?: [number, number, number, number];
}

/** A thing that plays a file: a video clip, or a sound with nothing to see. */
export const playsFile = (el: { type: ElementType }) => el.type === "video" || el.type === "sound";
/** Whether a thing is only heard: a sound, or the sound of a nested scene on its own (#430). Edit has two parts: what is seen on top, sound under it, and a track holds one or the other (#399). */
export const isSound = (el: { type: ElementType; onlyHeard?: boolean }) => el.type === "sound" || !!el.onlyHeard;
/** What shows its inside from a moment of its own that trimming its start moves on: a clip's file, or a nested scene (#52). */
export const slipsInside = (el: { type: ElementType }) => playsFile(el) || el.type === "instance";

/** The properties that can change over time. */
/** Every blend a designer knows from Photoshop and After Effects, in their groups: darken, lighten, contrast, difference, colour (#133). */
export const BLENDS = ["normal", "darken", "multiply", "color-burn", "lighten", "screen", "color-dodge", "add", "overlay", "soft-light", "hard-light", "difference", "exclusion", "hue", "saturation", "color", "luminosity"] as const;
export type Blend = (typeof BLENDS)[number];
/** The blends in their groups, as the Blend list shows them: what darkens, what lightens, contrast, comparing, and colour (#133). */
export const BLEND_GROUPS: { label: string; blends: Blend[] }[] = [
  { label: "", blends: ["normal"] },
  { label: "Darker", blends: ["darken", "multiply", "color-burn"] },
  { label: "Lighter", blends: ["lighten", "screen", "color-dodge", "add"] },
  { label: "Contrast", blends: ["overlay", "soft-light", "hard-light"] },
  { label: "Compare", blends: ["difference", "exclusion"] },
  { label: "Colour", blends: ["hue", "saturation", "color", "luminosity"] },
];

export const MOVING = ["x", "y", "width", "height", "opacity", "rotation", "anchorX", "anchorY", "scaleX", "scaleY", "volume", "trimStart", "trimEnd", "trimOffset", "repeat", "repeatX", "repeatY", "repeatTurn", "repeatScale", "repeatFade"] as const;
export type Moving = (typeof MOVING)[number];

/** What a property that can change over time is at rest. Trim's and Copies' settings are left out on a thing that never used them. */
export const restOf = (el: El, p: Moving): number => el[p] ?? (p === "trimEnd" || p === "repeatScale" ? 100 : p === "repeat" ? 1 : 0);

/** How many picture pixels one painted patch covers on each side. */
export const PAINT_TILE = 256;

export interface El {
  id: string;
  type: ElementType;
  name: string;
  parentId: string | null;
  /** Position relative to the parent frame, or to the page when parentId is null. */
  x: number;
  y: number;
  width: number;
  height: number;
  fill: string;
  stroke: string | null;
  strokeWidth: number;
  radius: number;
  /**
   * Trim Paths (#527): the outline is drawn only from trimStart to trimEnd, percent of the way round it, slid
   * round by trimOffset (percent too). Off, the whole outline shows. Each can change over time, so a line draws itself on.
   */
  trim?: boolean;
  trimStart?: number;
  trimEnd?: number;
  trimOffset?: number;
  /** Copies (#528): how many in all, and each one's step from the one before; see src/document/repeat.ts. Left out when off. */
  repeat?: number;
  repeatX?: number;
  repeatY?: number;
  repeatTurn?: number;
  repeatScale?: number;
  repeatFade?: number;
  opacity: number;
  /** How it mixes with what is under it. Screen makes black clear, so a black and white mist clip can sit over a scene. */
  blend: Blend;
  /** How far it is turned, in degrees, clockwise, around its anchor point. Frames and copies of components stay upright. A group turns what is inside it and only remembers the angle. */
  rotation: number;
  /** The anchor point (#60): the spot it turns around, inside its own box, 0 to 1 each way. 0.5 and 0.5 is the middle. Moving it keeps the thing where it is on screen. */
  anchorX: number;
  anchorY: number;
  /** Scale (#514), in percent each way, around the anchor point: 100 is as it is, minus flips. It grows everything about it, stroke, corners and words too, as in After Effects. Its size stays its own. */
  scaleX: number;
  scaleY: number;
  text: string;
  fontSize: number;
  /** Text only. Empty means the system font. Any font installed on the computer works. */
  fontFamily: string;
  /** Text only. 400 is regular, 700 is bold. */
  fontWeight: number;
  textAlign: "left" | "center" | "right";
  /** Text only. A multiple of the font size. 0 means the default. */
  lineHeight: number;
  /** Text only. Extra space between letters, in pixels. */
  letterSpacing: number;
  /** Text only. True when the box has a set width and words wrap inside it. */
  textFixed: boolean;
  /** Text only. A saved text style this text follows, or an empty string. */
  textStyleId: string;
  /** Text only, a caption: the second each of its words starts being said, counted from when it appears. The word being said is drawn in spokenFill. Left out for other text. */
  spoken?: number[];
  spokenFill?: string;
  /** Drawing only, never saved: which of its words is being said at this moment. */
  lit?: number;
  /** Text only: a box drawn behind the words, round each line, or round each word when `each`. Left out for none. */
  plate?: Plate;
  /** Text only, a caption: the word being said gets a box of spokenFill behind it, instead of turning that colour. */
  spokenBox?: boolean;
  /** Text only, a caption: the word being said turns bold, in the caption's own colour. */
  spokenBold?: boolean;
  /** Text only, a caption: a second font for some of its words, the last one or the short ones. */
  font2?: string;
  font2Words?: "last" | "short";
  /** Text only, a caption: its words in two even lines ("two"), or one word under another ("stack"). Left out to wrap only when it runs out of room. */
  breaks?: "two" | "stack";
  /** Text only, a caption: a thick edge of this colour round the letters, like a cut-out sticker. */
  sticker?: string;
  /** Text only, a caption: a box drawn by hand in this colour round the words shown, growing as they arrive. */
  drawnBox?: string;
  /** Text only, a caption: 1 to 3 copies of the words stacked behind them, down and to the right, for depth. */
  copies?: { n: number; color: string };
  /** Text only, a caption: each letter in its own colour, round the rainbow. */
  rainbow?: boolean;
  /** Text only, a caption: its words show as they are said, one by one ("word") or each with a small pop ("pop"). Left out for all at once. */
  arrive?: "word" | "pop";
  /** Drawing only, never saved: the seconds since the word being said started. */
  litSince?: number;
  /** Text only: shown in capitals, while the words stay as they were typed. */
  caps?: boolean;
  /** A drop shadow behind the shape, or null for none. */
  shadow: Shadow | null;
  /** A linear gradient used instead of the solid fill, or null. */
  gradient: Gradient | null;
  /** A picture kept beside the work to check it against: shown on the canvas only, left out of every export, Present and frame picture, and named as a reference to the AI (#19). */
  reference?: true;
  /** Glass: how far what sits behind a shape or frame is blurred through it, in pixels. Left out or 0: no blur (#14). */
  blurBehind?: number;
  /** Pictures and video clips only: how their colour is changed, or null to leave it as it is. */
  grade: Grade | null;
  /** Pictures and video clips: live effects drawn on top (blur, sharpen, grain, glow, pixelate). */
  effects: Effect[];
  /** For pictures with effects: one mask picture (white = effects show, black = effects hidden), or null. */
  effectMask: string | null;
  /** Whether the effect mask is turned inside out. */
  effectMaskInvert: boolean;
  /** For any element: one mask picture asset (white = shown, black = hidden), or null. */
  layerMask: string | null;
  /** Whether the layer mask is turned inside out. */
  layerMaskInvert: boolean;
  /** Whether the layer mask is turned off without removing it. */
  layerMaskDisabled: boolean;
  /** For images: where the picture file lives inside the project, like assets/3fa9c1.png. */
  src: string;
  /** Pictures only: what has been painted on it, as square patches of PAINT_TILE pixels of the picture file, each keyed "column,row" and saved as its own picture. A patch replaces that square of the file entirely. Empty when nothing has been painted, and the file itself is never changed. */
  paint: Record<string, string>;
  /** A frame or group that other things are copied from. */
  component: boolean;
  /** For an instance: the component it is a live copy of. */
  componentId: string;
  /** For an instance: what was changed on this copy, by part of the component and then property. "$root" is the copy itself. */
  overrides: Record<string, Record<string, unknown>>;
  /** A group only: its bottom thing is a shape, and everything else in the group shows only inside that shape. The shape itself is not drawn. */
  mask: boolean;
  /** A mask only: how many pixels its edge is softened over. 0 is a hard edge. */
  maskFeather: number;
  /** A mask only: show what is outside the shape instead of what is inside. */
  maskInvert: boolean;
  /** A mask only: pixels the shape is made bigger by, or smaller when below 0. */
  maskGrow: number;
  /** Locked things cannot be picked on the canvas, so you can select what is behind or inside them. */
  locked: boolean;
  /** Hidden things are not drawn, not picked on the canvas and not exported. */
  hidden: boolean;
  /** For frames: auto layout, or null to place children by hand. */
  layout: Layout | null;
  /** Inside an auto layout frame: 1 to grow and fill the free space along the direction, 0 to keep its size. */
  grow: number;
  /** For drawn lines: the points, and whether the line joins back to its start. */
  nodes: PathNode[];
  closed: boolean;
  /** A closed path only: more outlines cut out of it (the hole in a ring), points as fractions of the same box. Left out when there are none. */
  holes?: PathNode[][];
  /** In Present mode, clicking this takes you to the frame with this id. */
  link: string | null;
  /** What a click does: go to the screen (empty), open it on top as an overlay, or go back. */
  linkKind: "" | "overlay" | "back";
  /** When it happens: on a click (empty), or while the pointer is over it (hover), like a menu that drops down. */
  trigger: "" | "hover";
  /** How the next screen arrives: empty for straight away, or dissolve, push-left, push-right, push-up, push-down. */
  transition: string;
  /** How long that takes, in milliseconds. 0 means the default of 300. */
  transitionMs: number;
  /** Screens only: in Present mode, what is below the bottom edge can be scrolled into view. */
  scroll: boolean;
  /** A frame only: how long it plays, in seconds. 0 means it is a still design, not a video. */
  duration: number;
  /** Inside a frame that plays: the second this appears, and the second it leaves. An end of 0 means it stays to the end. */
  start: number;
  end: number;
  /** Changes over time, by property. Each list is in order of time. Empty for something that stays as it is. */
  keys: Partial<Record<Moving, Key[]>>;
  /** A drawn shape only: its outline at moments in time. Between two with the same number of points it blends; empty when the outline stays as it is. */
  shapeKeys: ShapeKey[];
  /** A frame that plays only: the markers on its timeline, in order of time. */
  markers: Marker[];
  /** A frame that plays only: the part being worked on, from its start to its end. Playing begins and stops there; the rest is dimmed. Left out when the whole scene is the work area. */
  workArea?: { start: number; end: number };
  /** A frame that plays only: its tracks, top first. Everything in it is on one. */
  tracks?: Track[];
  /** A frame that plays only: built in Motion and not yet changed in Edit, so Duet works its tracks out from the layers. The first change in Edit takes this off. */
  builtInMotion?: true;
  /** A frame that plays only: its length follows its footage, ending where the last thing on it ends. On while it is worked on in Edit; Motion keeps a fixed length. */
  followsFootage?: boolean;
  /** A frame that plays only: its frames a second, one of FPS_CHOICES. Left out for 30, so older scenes read as 30 (#418). */
  fps?: number;
  /** Anything in a frame that plays: the track it sits on in Edit, in its frame's tracks. */
  track?: string;
  /** A video clip or a sound only: the second in its file where playing starts, and how loud it is from 0 to 1. For these, src is where the file is on the computer. A sound has no place on the canvas: it is only heard. */
  clipFrom: number;
  volume: number;
  /** A copy of a scene only: it is heard and never seen, as Extract audio makes it. It follows the scene like any other copy. Ask `isSound`. */
  onlyHeard?: true;
  /** A clip, a sound or a nested scene: its sound is turned off, and its volume, points and fades wait for it to be on again. Left out when it is heard. Ask `soundOff`, which also knows older files. */
  muted?: boolean;
  /** A clip, a sound or a nested scene: seconds its sound takes to rise at its start, and to die away at its end. They stay with the ends when it is trimmed. */
  fadeIn: number;
  fadeOut: number;
  /** A video clip or a sound only: how fast its file plays. 1 is normal, 2 is twice as fast, 0.5 is half. The clip's bar is as long as it takes. */
  speed: number;
  /** A video clip only: how the picture changes from the clip that ends where this one starts, on the same track. Left out for a plain cut. */
  cutIn?: CutMove;
  /**
   * Never saved: set only on the design as it looks at one moment, while a transition covers a clip with a colour,
   * from 0 (none) to 1 (all colour). With `band`, only a soft band across the clip is covered, crossing it toward
   * `angle` (degrees clockwise from going right): `at` is where the middle of the band is along that way (0 is
   * where it first touches the clip, 1 where it leaves), and `width` how far it fades out to each side.
   */
  wash?: Wash;
  /**
   * Never saved: set only on the design as it looks at one moment, on the clip in front while a transition mixes
   * it with the clip behind (`with`). Both pictures are added together, the one behind at `other` and this one at
   * `own`: as the screen shows them, or with `light`, as amounts of light, the way light mixes on film.
   */
  mix?: { with: string; own: number; other: number; light?: boolean };
  /**
   * Never saved: set only on the design as it looks at one moment, while a transition moves a clip's picture
   * inside its box the way a quick camera move would, its edges mirrored. `scale` is how big the picture is
   * (1 is as it is), around its middle. `blur` is how far the zoom moves while one picture is taken, as a share
   * of the scale: the picture is smeared from `scale` to `scale * (1 - blur)`, toward its middle while it grows,
   * and outward (blur below 0) while it shrinks. `shift` slides the picture, as shares of the box's width and
   * height (right and down), and `smear` is how far that slide moves while one picture is taken, back toward
   * where it came from. `turn` turns the picture around its middle, in degrees clockwise, and `spin` is how far
   * that turn moves while one picture is taken, back the way it came. `warp` bends the picture like a fisheye
   * lens: 0 is flat, and more pushes its edges further out, the corners most. `stretch` pulls it wider and taller
   * from its middle (1 is as it is, 2 twice as wide or tall). `wave` ripples it like water:
   * `amount` is how far, as a share of the box, `phase` moves the ripples along, `size` is how long one ripple
   * is as a share of the box (a third if left out), and `upright` sways them up and down instead of sideways. `melt` runs it downward in
   * uneven drips, the longest `melt` of the box's height. `glitch` breaks the picture up like a bad signal: from 0
   * (none) to 1, it tears it into `pieces` sideways-shifted slices (24 if left out) and pulls its red and blue apart. `snow` lays an old
   * television's static over it, from 0 to 1: dark scanlines, snow, and lines that jitter sideways. Both change
   * their pattern with `seed`. With `clear`, the box is see-through past the picture instead of mirrored, for a move
   * where the other clip shows there.
   */
  camera?: { scale: number; blur: number; shift?: [number, number]; smear?: [number, number]; turn?: number; spin?: number; warp?: number; stretch?: [number, number]; wave?: { amount: number; phase: number; size?: number; upright?: boolean }; melt?: number; glitch?: number; pieces?: number; snow?: number; seed?: number; clear?: boolean };
  /**
   * Never saved: set only on the design as it looks at one moment, while a luma fade shows a clip only where its
   * picture is brighter than `at` (0 is black, 1 is white), fading over `soft` to each side, so it goes or comes
   * by its brightness instead of all at once. With `by`, it measures by place instead of brightness, counting
   * what comes first as 1: "across" from the edge it travels away from, toward `toward` (a gradient wipe), "panels"
   * `pieces` panels, each filling toward `toward` (upright panels the left one first, flat ones the top one first),
   * "circle" a circle from the middle out to the corners. `flip` turns the count round.
   */
  reveal?: { at: number; soft: number; by?: "across" | "panels" | "circle"; flip?: boolean; toward?: [number, number]; pieces?: number };
  childIds: string[];
}

/** Flat store: one record per element, keyed by id. Keeps Git diffs small. */
/** A saved look for text, shared by every text that uses it. */
export interface TextStyle {
  name: string;
  fontFamily: string;
  fontWeight: number;
  fontSize: number;
  lineHeight: number;
  letterSpacing: number;
}

export type CommentMarkKind = "box" | "arrow" | "free";

export interface CommentMark {
  kind: CommentMarkKind;
  /** box: x1,y1,x2,y2; arrow: from x,y to x,y; free: x,y pairs */
  points: number[];
}

/** A note pinned to a spot on the canvas, for the AI or for later. Not part of the design: never drawn in an export. */
export interface Comment {
  id: string;
  /** Page pixels, where the pin points. */
  x: number;
  y: number;
  text: string;
  by: "you" | "ai";
  /** The thing under the pin when it was placed, if any. */
  on?: string;
  /** An optional area or pointer drawn on the canvas with this comment. In page pixels. */
  mark?: CommentMark;
  /** On a frame that plays: the scene, and the second in it the comment is about. It shows as a marker on the timeline. */
  scene?: string;
  t?: number;
  /** The board it was pinned on, in a file with boards. Left out means the first board the file had. */
  board?: string;
  /** Dealt with: the pin goes away. */
  resolved?: boolean;
  /** What was done about it, said when it was resolved. */
  reply?: string;
}

/** A separate canvas inside one file, like New design, Old website or Ideas. */
export interface Board {
  id: string;
  name: string;
  /** What sits at the top of this board, back to front. Left out for the open board: its things are the design's rootIds. */
  rootIds?: string[];
}

/** A named colour the brand uses. */
export interface BrandColour {
  id: string;
  name: string;
  /** Like #1f6feb. */
  hex: string;
}

/** The project's brand kit: what every design in it, and the AI, keeps to. */
export interface Brand {
  colours: BrandColour[];
  /** Font names the brand uses. Empty means any font. */
  fonts: string[];
  /** The thing on the canvas that is the logo, or left out. */
  logoId?: string;
  /** One line on how the brand speaks. */
  voice?: string;
  /** True when the AI may only use the kit's colours and fonts. */
  locked?: true;
  /** Brand assets used in everything, like lower thirds, a logo intro or a post frame: ids of components. */
  assets?: string[];
}

/** How a UI is built, on top of the brand kit. Its text styles are the file's styles. */
export interface DesignSystem {
  /** Spacing steps in pixels, smallest first, like 4, 8, 16, 32. */
  spacing?: number[];
  /** Corner sizes in pixels, smallest first. */
  corners?: number[];
  /** UI components the screens are built from, like buttons, cards and headers: ids of components. */
  components?: string[];
}

/** A thing in the Clips panel: a clip, a sound, a picture, or a folder that holds them. */
export interface MediaItem {
  id: string;
  name: string;
  kind: "video" | "sound" | "image" | "folder";
  /** Where the file is on the computer. Left out for a folder. */
  src?: string;
  /** How long it plays, in seconds, when known. */
  length?: number;
  /** The folder it sits in. Left out at the top. */
  folderId?: string;
}

/** One word heard in a recording: what was said, and the seconds of the file it starts and ends. */
export interface Word {
  w: string;
  s: number;
  e: number;
}

/** The words of one recording, made once by Voice to text (#340). */
export interface Transcript {
  /** The language picked when it was heard: hi-en for Hinglish, bn-en for Banglish, or a code like en. */
  language: string;
  /** The size of speech model that heard it: small, medium or large. */
  model: string;
  words: Word[];
}

/**
 * Where a file was left: Kitchen or Studio, and in Studio, Design, Video or Photo (#451). A file an AI
 * made has only its space, Kitchen, so it opens there the first time and picks Design, Video or
 * Photo by what is in it (#461). The first switch writes both.
 */
export interface FileView {
  space: "kitchen" | "studio";
  mode?: "design" | "video" | "photo";
}

/** A file's view as written, or null when it is missing or not one Duet knows, so an odd file opens the old way. */
export function readView(v: unknown): FileView | null {
  if (!v || typeof v !== "object") return null;
  const { space, mode } = v as Record<string, unknown>;
  if (space !== "kitchen" && space !== "studio") return null;
  if (mode === undefined) return { space };
  if (mode !== "design" && mode !== "video" && mode !== "photo") return null;
  return { space, mode };
}

export interface Doc {
  version: 1;
  /** The colour of the canvas behind the design, like #141417. Left out means the standard dark one. */
  background?: string;
  /** Saved text styles, by id. */
  styles?: Record<string, TextStyle>;
  /** The brand kit, or left out when there is none. */
  brand?: Brand;
  /** The design system for UI, or left out when there is none. */
  system?: DesignSystem;
  /** Ruler guides pulled out from the rulers: the page pixel each runs through. Left out when there are none. */
  guides?: { x: number[]; y: number[] };
  /** Comments pinned on the canvas, oldest first. Left out when there are none. */
  comments?: Comment[];
  /** True when the design was started from a size, so it opens one page at a time. Left out for the open canvas. */
  pages?: true;
  /** Where the file was left, Kitchen or Studio and Design, Video or Photo, so it opens there on any computer. Never a step in history. Left out until the file is first saved or switched (#451). */
  view?: FileView;
  /** Every board in the file, in order. Left out for a file with one canvas. */
  boards?: Board[];
  /** The board that is open. Its things are in rootIds. */
  board?: string;
  /** The clips, sounds, pictures and folders in the Clips panel, in order. Left out when there are none. */
  media?: MediaItem[];
  /** The words heard in each recording, keyed by where the file is on the computer. They belong to the recording, not to a clip, so every clip cut from one file reads the same words. Left out when there are none. */
  words?: Record<string, Transcript>;
  /** What sits at the top of the open board, back to front. */
  rootIds: string[];
  elements: Record<string, El>;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const emptyDoc = (): Doc => ({ version: 1, rootIds: [], elements: {} });
