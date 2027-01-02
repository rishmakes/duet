import { soloView } from "./solo";
import { anchorOf, ancestors, hasAnchor, isPlaced, maskOf, outlineIn, pivotOf, placed, placedVector, placementIn, placementOf, worldBounds, worldRect } from "../document/geometry";
import type { Placement } from "../document/geometry";
import { toAbs, trace } from "../document/path";
import type { Blend, Doc, El, Rect } from "../document/types";
import { gradientPlace, gradientStops, isSound } from "../document/types";
import { outlineLength, trimDash } from "../document/trim";
import { copyCount, copyPlaces } from "../document/repeat";
import { seenDoc } from "../state/store";
import type { State } from "../state/store";
import { logError } from "../errorLog";
import { isLooseCopy } from "../document/components";
import { getPicture, isLivePicture, paintKey, pictureOf, pictureSize } from "../project/assets";
import type { Picture } from "../project/assets";
import { clipShownOf, drawingVideoNow, madePicture } from "../video/clips";
import { graded } from "./grade";
import { applyEffects, blurredCopy, cameraPicture, mixInLight } from "./effects";
import { getChat } from "../ai/chat";
import { nameOf } from "../ai/names";
import { HANDLES, typingBox } from "./handles";
import { drawLinks } from "./links";
import { agentColour } from "../ai/colours";
import { RULER, rulerTicks } from "./guides";
import { getLayout } from "../ui/layout";
import { hexToHsva } from "../ui/color";
import { FONT_STACK, faceFor, fontCss, layoutText, lineStep, lineWidth, lineWidths, measureText } from "./text";
import type { TextFace } from "./text";
import { canCut } from "../document/moves";
import { hiddenHere } from "../document/tracks";
import { convertLuminanceToAlpha } from "./layerMask";
import { smallCopy } from "./smallCopy";

/** How far each scrolling screen is scrolled while presenting. Empty in the editor. */
export const presentScroll: Record<string, number> = {};

export const COLORS = {
  bg: "#141417",
  dot: "#2a2a31",
  accent: "#7c5cff",
  guide: "#22d3ee",
  gap: "#ff4d8d",
  ruler: "#1c1c21",
  muted: "#8d8d98",
  white: "#ffffff",
  rulerLine: "#2c2c33",
  rulerTick: "#55555f",
  aiWorkText: "#101014",
  accentSoft: "rgba(124, 92, 255, 0.16)",
  duet: "#ff8a5c",
};

/** Read canvas surround and interface colours from the active theme. */
export function updateCanvasColors() {
  if (typeof document === "undefined" || typeof getComputedStyle === "undefined") return;
  const cs = getComputedStyle(document.documentElement);
  const get = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback;

  COLORS.bg = get("--canvas", COLORS.bg);
  COLORS.dot = get("--canvas-dot", COLORS.dot);
  COLORS.accent = get("--accent", COLORS.accent);
  COLORS.ruler = get("--ruler", COLORS.ruler);
  COLORS.muted = get("--muted", COLORS.muted);
  COLORS.rulerLine = get("--ruler-line", COLORS.rulerLine);
  COLORS.rulerTick = get("--ruler-tick", COLORS.rulerTick);
  COLORS.aiWorkText = get("--ai-pill-text", COLORS.aiWorkText);
  COLORS.accentSoft = get("--accent-soft", COLORS.accentSoft);
  COLORS.duet = get("--duet", COLORS.duet);
}

if (typeof window !== "undefined") {
  window.addEventListener("duet:theme", updateCanvasColors);
}

const toScreen = (s: State, wx: number, wy: number) => ({
  x: wx * s.viewport.zoom + s.viewport.x,
  y: wy * s.viewport.zoom + s.viewport.y,
});

export function screenRect(s: State, r: Rect): Rect {
  const p = toScreen(s, r.x, r.y);
  return { x: p.x, y: p.y, width: r.width * s.viewport.zoom, height: r.height * s.viewport.zoom };
}

/**
 * The anchor point of the one picked layer, in screen pixels, while working in Motion (#60). Dragging it
 * moves the anchor point and leaves the layer where it is, like After Effects' Pan Behind.
 */
export function anchorSpot(s: State, doc: Doc): { x: number; y: number; id: string } | null {
  if (getLayout().mode !== "motion" || s.tool !== "move" || s.selection.length !== 1 || s.editingId || s.overlay.nodeEdit) return null;
  const id = s.selection[0];
  const el = doc.elements[id];
  if (!el || !hasAnchor(doc, id)) return null;
  return { ...pivotOf(screenRect(s, worldRect(doc, id)), anchorOf(el)), id };
}
export const ANCHOR_REACH = 8;

/** What is written above a screen on the canvas. A diamond marks components and their copies. */
export const labelText = (el: El) =>
  el.component ? `◆ ${el.name}` : el.type === "instance" ? `◇ ${el.name}` : el.duration > 0 ? `▶ ${el.name}  ${lengthText(el.duration)}` : el.name;

/** How long a scene plays, as minutes and seconds. */
export const lengthText = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/**
 * A screen's name as it fits over its screen: whole, cut short with "…", or nothing when not even one letter fits.
 * So names of screens side by side never run into one line when zoomed out (#464, #244).
 */
export function fitLabel(text: string, room: number, width: (t: string) => number): string {
  if (width(text) <= room) return text;
  const chars = [...text];
  const cut = (n: number) => chars.slice(0, n).join("").trimEnd() + "…";
  let lo = 0;
  let hi = chars.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (width(cut(mid)) <= room) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? cut(lo) : "";
}

/** The name over a screen, as drawn now. */
const shownLabel = (el: El, sr: Rect) => fitLabel(labelText(el), sr.width, (t) => measureText(t, 12).width);

export function labelRect(s: State, doc: Doc, id: string): Rect {
  const el = doc.elements[id];
  const sr = screenRect(s, worldRect(doc, id));
  const shown = shownLabel(el, sr);
  const w = shown ? measureText(shown, 12).width + 6 : 0;
  return { x: sr.x, y: sr.y - 20, width: w, height: shown ? 18 : 0 };
}

/** Stroke the outline just laid down, only the part Trim Paths keeps (#527). */
function strokeTrimmed(ctx: CanvasRenderingContext2D, el: El) {
  const cut = trimDash(el, outlineLength(el));
  if (cut) {
    ctx.setLineDash(cut.dash);
    ctx.lineDashOffset = cut.offset;
  }
  ctx.stroke();
  if (cut) {
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
  }
}

function roundedPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (rr > 0) ctx.roundRect(x, y, w, h, rr);
  else ctx.rect(x, y, w, h);
}

/** A gradient across a box: in a line at its angle, or round from the middle, through all its colours (#15). */
export function makeGradient(ctx: CanvasRenderingContext2D, g: NonNullable<El["gradient"]>, x: number, y: number, w: number, h: number) {
  const p = gradientPlace(g, x, y, w, h);
  const grad = p.radial ? ctx.createRadialGradient(p.cx, p.cy, 0, p.cx, p.cy, p.r) : ctx.createLinearGradient(p.x1, p.y1, p.x2, p.y2);
  for (const s of gradientStops(g)) grad.addColorStop(s.at, s.color);
  return grad;
}

/** One sheet for glass, reused, so a glass shape does not make a new canvas every time it is drawn. */
let glassSheet: HTMLCanvasElement | null = null;

/**
 * Glass (#14): what is already drawn behind a shape shows through it blurred, inside the shape's current outline.
 * Called with the outline traced and before the fill, so a see-through fill tints the frosted picture.
 */
function blurBehind(ctx: CanvasRenderingContext2D, amount: number, x: number, y: number, w: number, h: number) {
  const m = ctx.getTransform();
  const k = Math.hypot(m.a, m.b);
  const px = amount * k;
  if (!(px > 0.25) || !(w > 0) || !(h > 0)) return;
  const corners = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].map(([cx, cy]) => [m.a * cx + m.c * cy + m.e, m.b * cx + m.d * cy + m.f]);
  // the blur reaches in from around the shape, so read a little more than its box, but never past the canvas
  const pad = Math.ceil(px * 2);
  const left = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[0]))) - pad);
  const top = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[1]))) - pad);
  const right = Math.min(ctx.canvas.width, Math.ceil(Math.max(...corners.map((c) => c[0]))) + pad);
  const bottom = Math.min(ctx.canvas.height, Math.ceil(Math.max(...corners.map((c) => c[1]))) + pad);
  const sw = right - left;
  const sh = bottom - top;
  if (sw <= 0 || sh <= 0) return;
  // a big blur looks the same worked out on a smaller copy, and costs a quarter or less
  const small = px >= 32 ? 0.25 : px >= 8 ? 0.5 : 1;
  const [gw, gh] = [Math.max(1, Math.round(sw * small)), Math.max(1, Math.round(sh * small))];
  glassSheet ??= document.createElement("canvas");
  if (glassSheet.width !== gw || glassSheet.height !== gh) [glassSheet.width, glassSheet.height] = [gw, gh];
  const sctx = glassSheet.getContext("2d");
  if (!sctx) return;
  sctx.clearRect(0, 0, gw, gh);
  sctx.drawImage(ctx.canvas as CanvasImageSource, left, top, sw, sh, 0, 0, gw, gh);
  try {
    const frosted = blurredCopy(glassSheet, px * small);
    ctx.save();
    ctx.clip();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(frosted, left, top, sw, sh);
    ctx.restore();
  } catch (e) {
    logError("glass", e);
  }
}

/** Shadow sizes are in screen pixels, so they follow the zoom, and the direction follows the turn of the shape. */
function castShadow(ctx: CanvasRenderingContext2D, shadow: NonNullable<El["shadow"]>) {
  const m = ctx.getTransform();
  ctx.shadowColor = shadow.color;
  ctx.shadowBlur = shadow.blur * Math.hypot(m.a, m.b);
  ctx.shadowOffsetX = shadow.x * m.a + shadow.y * m.c;
  ctx.shadowOffsetY = shadow.x * m.b + shadow.y * m.d;
}

/** From here on, draw upright and it lands placed: grown and turned around its anchor point. */
const place = (ctx: CanvasRenderingContext2D, m: Placement) => ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f);

/** Draw a thing's own body at its box r as if it were upright, while it is really placed. */
function turned(ctx: CanvasRenderingContext2D, r: Rect, el: El, paint: () => void) {
  if (!isPlaced(el)) return paint();
  ctx.save();
  place(ctx, placementIn(el, r));
  paint();
  ctx.restore();
}

/**
 * Draw an outline or handles around a thing drawn at r on the screen: on its box as you see it, grown
 * but upright, then turned. Lines and handles keep their own size however big the thing is grown.
 * `grow` makes the box a little bigger first, as the typing box is.
 */
function outlined(ctx: CanvasRenderingContext2D, r: Rect, el: El | undefined, paint: (box: Rect) => void, grow?: (box: Rect) => Rect) {
  if (!el) return paint(grow ? grow(r) : r);
  const o = outlineIn(el, r);
  ctx.save();
  place(ctx, o.m);
  paint(grow ? grow(o.box) : o.box);
  ctx.restore();
}

/** A drawn line: filled if it is closed, stroked, with an optional shadow. */
function drawLine(ctx: CanvasRenderingContext2D, el: El, x: number, y: number) {
  const nodes = toAbs(el, x, y);
  if (nodes.length < 2) return;
  ctx.beginPath();
  trace(ctx, nodes, el.closed);
  const holes = el.closed ? (el.holes ?? []) : [];
  // the outlines cut out of it are traced in the same path and filled with the even-odd rule
  for (const h of holes) trace(ctx, toAbs({ ...el, nodes: h }, x, y), true);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const shadow = () => {
    if (el.shadow) castShadow(ctx, el.shadow);
  };
  const noShadow = () => {
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
  };
  if (el.closed) {
    if (el.blurBehind) blurBehind(ctx, el.blurBehind, x, y, el.width, el.height);
    ctx.fillStyle = el.gradient ? makeGradient(ctx, el.gradient, x, y, el.width, el.height) : el.fill;
    shadow();
    if (holes.length) ctx.fill("evenodd");
    else ctx.fill();
    noShadow();
  }
  if (el.stroke && el.strokeWidth > 0) {
    ctx.strokeStyle = el.stroke;
    ctx.lineWidth = el.strokeWidth;
    if (!el.closed) shadow();
    strokeTrimmed(ctx, el);
    noShadow();
  }
}

/** The Before window in Colour draws pictures and clips as they came, without their colour. */
let plain = false;
export const setPlainPictures = (on: boolean) => void (plain = on);
const gradeOf = (el: El) => (plain ? null : el.grade);
/** A picture or clip as it is drawn: with its colour, or as it came in the Before window, and then with its effects. */
const coloured = (pic: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement, el: El, still: string | null): CanvasImageSource => {
  const g = (plain ? pic : graded(pic, el.grade, still)) as HTMLImageElement | HTMLVideoElement | HTMLCanvasElement;
  return applyEffects(g, el.effects, el, still);
};

/** Pictures with rounded corners and a shadow, already cut to shape. Kept so they are not cut again on every repaint. */
const cutSheets = new Map<string, HTMLCanvasElement>();

/** Layer masks turned into see-through sheets (white shows, black hides), by mask file and whether it is inverted. */
const alphaMaskSheets = new Map<string, HTMLCanvasElement>();

/** Masks being painted right now, by layer: the sheet changes with every dab, so it is never kept. */
const liveMasks = new Map<string, HTMLCanvasElement>();
export function setLiveMask(id: string, sheet: HTMLCanvasElement | null) {
  if (sheet) liveMasks.set(id, sheet);
  else liveMasks.delete(id);
}

/** The layer whose mask is shown on its own, in black and white (Alt-click its thumbnail). */
let soloMaskId: string | null = null;
export function setSoloMask(id: string | null) {
  soloMaskId = id;
  if (typeof window !== "undefined") window.dispatchEvent(new Event("duet:repaint"));
}
export const getSoloMask = () => soloMaskId;

/** A freshly painted mask is known before its file has loaded, so the layer never flashes unmasked. */
export function seedAlphaMask(src: string, invert: boolean, sheet: HTMLCanvasElement) {
  alphaMaskSheets.set(`${src}|${invert ? 1 : 0}`, sheet);
}

/** A layer mask as a see-through sheet, at most 4096 pixels on its long side. Null while its file loads. */
export function getAlphaMask(src: string, invert: boolean): HTMLCanvasElement | null {
  const key = `${src}|${invert ? 1 : 0}`;
  const have = alphaMaskSheets.get(key);
  if (have) return have;
  const pic = getPicture(src);
  if (!pic || !pic.naturalWidth || !pic.naturalHeight) return null;
  const scale = Math.min(1, 4096 / Math.max(pic.naturalWidth, pic.naturalHeight));
  const nw = Math.max(1, Math.round(pic.naturalWidth * scale));
  const nh = Math.max(1, Math.round(pic.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = nw;
  canvas.height = nh;
  const c = canvas.getContext("2d");
  if (!c) return null;
  c.drawImage(pic, 0, 0, nw, nh);
  try {
    const imgData = c.getImageData(0, 0, nw, nh);
    convertLuminanceToAlpha(imgData.data, invert);
    c.putImageData(imgData, 0, 0);
  } catch (e) {
    logError("convert mask alpha", e);
  }
  if (alphaMaskSheets.size > 50) alphaMaskSheets.clear();
  alphaMaskSheets.set(key, canvas);
  return canvas;
}

/** The picture laid into its box without stretching (the extra is cropped), with the corners cut. */
function layPicture(ctx: CanvasRenderingContext2D, pic: Picture, el: El, x: number, y: number) {
  ctx.save();
  try {
    roundedPath(ctx, x, y, el.width, el.height, el.radius);
    ctx.clip();
    const [pw, ph] = pictureSize(pic);
    const scale = Math.max(el.width / pw, el.height / ph);
    const w = pw * scale;
    const h = ph * scale;
    const source = coloured(pic, el, isLivePicture(el.id) ? null : paintKey(el));
    // a big picture drawn small uses a kept smaller copy (#502); a camera move works on the picture itself
    const m = ctx.getTransform();
    const k = Math.hypot(m.a, m.b) || 1;
    paintFrame(ctx, el.camera || el.reveal ? source : smallCopy(source, w * k, h * k), el, x, y, w, h);
  } finally {
    ctx.restore();
  }
}

/**
 * A picture. Nothing is painted behind it, so the see-through parts of a logo stay see-through,
 * and its shadow follows what is really there instead of the box around it.
 */
function drawImage(ctx: CanvasRenderingContext2D, el: El, x: number, y: number) {
  const pic = pictureOf(el);
  if (!pic) {
    // a quiet box stands in until the picture has loaded
    roundedPath(ctx, x, y, el.width, el.height, el.radius);
    ctx.fillStyle = COLORS.dot;
    ctx.fill();
  } else {
    try {
      // while a stroke is being painted or a transition moves the picture, draw live instead of caching a static sheet
      if (!el.shadow || isLivePicture(el.id) || el.camera || el.reveal) {
        layPicture(ctx, pic, el, x, y);
      } else {
        // A shadow cannot be cast through a cut-out, so the picture is cut to shape on a spare sheet
        // first, at the sharpness it will be seen at, and then laid down with its shadow.
        const m = ctx.getTransform();
        const k = Math.hypot(m.a, m.b) || 1;
        const w = Math.max(1, Math.min(4096, Math.ceil(el.width * k)));
        const h = Math.max(1, Math.min(4096, Math.ceil(el.height * k)));
        const key = `${paintKey(el)}|${el.width}|${el.height}|${el.radius}|${w}x${h}|${gradeOf(el) ? JSON.stringify(el.grade) : ""}|${el.effects?.length ? JSON.stringify(el.effects) : ""}`;
        let sheet = cutSheets.get(key);
        if (!sheet) {
          sheet = document.createElement("canvas");
          sheet.width = w;
          sheet.height = h;
          const c = sheet.getContext("2d");
          if (c) {
            c.scale(w / el.width, h / el.height);
            layPicture(c, pic, el, 0, 0);
          }
          if (cutSheets.size > 40) cutSheets.clear();
          cutSheets.set(key, sheet);
        }
        castShadow(ctx, el.shadow);
        ctx.drawImage(sheet, x, y, el.width, el.height);
        ctx.shadowColor = "transparent";
        ctx.shadowBlur = 0;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
      }
    } catch (e) {
      logError("draw picture", e);
    }
  }
  paintWash(ctx, el, x, y);
  if (el.stroke && el.strokeWidth > 0) {
    roundedPath(ctx, x, y, el.width, el.height, el.radius);
    ctx.strokeStyle = el.stroke;
    ctx.lineWidth = el.strokeWidth;
    ctx.stroke();
  }
}

/** A canvas kept for drawing on again and again, made the size asked (at least one pixel) only when it is not already. */
function sizedSheet(sheet: HTMLCanvasElement, w: number, h: number): HTMLCanvasElement {
  w = Math.max(1, Math.round(w));
  h = Math.max(1, Math.round(h));
  if (sheet.width !== w || sheet.height !== h) {
    sheet.width = w;
    sheet.height = h;
  }
  return sheet;
}

/** Where a clip with a blend is copied before it is drawn. */
let blendSheet: HTMLCanvasElement | null = null;
/** Where a moving clip's picture is fitted to its box before it is moved, and where it is moved without the graphics chip. */
let cameraSheets: [HTMLCanvasElement, HTMLCanvasElement] | null = null;
/** The longest side a picture is worked on at for a transition, in pixels. */
const SHEET_SIDE = 4096;

/**
 * A clip's picture moved inside its box for a camera move at a cut (`el.camera`), or partly shown for a luma fade
 * (`el.reveal`), at the size it shows on screen.
 * The picture is first fitted to the box as it always is (`w` by `h`, in the middle), then moved with its blur by
 * the graphics chip. Where that cannot be done it is moved without the blur, the edges still mirrored, never black.
 */
function movedFrame(ctx: CanvasRenderingContext2D, frame: CanvasImageSource, el: El, w: number, h: number): HTMLCanvasElement | null {
  const cam = el.camera ?? { scale: 1, blur: 0 };
  const { scale } = cam;
  const [sx, sy] = cam.shift ?? [0, 0];
  const m = ctx.getTransform();
  const k = Math.min(Math.hypot(m.a, m.b), SHEET_SIDE / Math.max(1, el.width, el.height));
  const sheets = (cameraSheets ??= [document.createElement("canvas"), document.createElement("canvas")]);
  const fit = sizedSheet(sheets[0], el.width * k, el.height * k);
  const g = fit.getContext("2d");
  if (!g) return null;
  g.setTransform(k, 0, 0, k, 0, 0);
  g.clearRect(0, 0, el.width, el.height);
  g.drawImage(frame, (el.width - w) / 2, (el.height - h) / 2, w, h);
  const done = cameraPicture(fit, cam, el.reveal);
  if (done) return done;
  const plain = sizedSheet(sheets[1], fit.width, fit.height);
  const p = plain.getContext("2d");
  if (!p) return null;
  const tw = fit.width * scale;
  const th = fit.height * scale;
  p.setTransform(1, 0, 0, 1, 0, 0);
  p.clearRect(0, 0, plain.width, plain.height);
  // a luma fade or a wipe without the graphics chip fades the whole picture, about as far as it has got
  p.globalAlpha = el.reveal ? Math.min(1, Math.max(0, 1 - el.reveal.at)) : 1;
  // the picture in the middle, and mirrored copies of it all round for where a small or slid picture leaves the
  // box empty, unless the box is to be see-through there
  const round = cam.clear ? 0 : 1;
  const turned = new DOMMatrix()
    .translate(plain.width / 2, plain.height / 2)
    .rotate(cam.turn ?? 0)
    .translate(-plain.width / 2, -plain.height / 2);
  for (let i = -round; i <= round; i++) {
    for (let j = -round; j <= round; j++) {
      // a flipped copy is drawn from its far side, so it starts one picture further along
      const at = new DOMMatrix([i ? -1 : 1, 0, 0, j ? -1 : 1, (plain.width - tw) / 2 + sx * plain.width + (i + (i ? 1 : 0)) * tw, (plain.height - th) / 2 + sy * plain.height + (j + (j ? 1 : 0)) * th]);
      p.setTransform(turned.multiply(at));
      p.drawImage(fit, 0, 0, tw, th);
    }
  }
  p.setTransform(1, 0, 0, 1, 0, 0);
  p.globalAlpha = 1;
  return plain;
}

/** Draw a fitted picture or clip frame, applying any cut camera move or reveal and copying blended video via a sheet. */
function paintFrame(ctx: CanvasRenderingContext2D, frame: CanvasImageSource, el: El, x: number, y: number, w: number, h: number) {
  // a camera move at a cut moves the picture inside the box, so it comes already fitted to the box
  const zoomed = el.camera || el.reveal ? movedFrame(ctx, frame, el, w, h) : null;
  const [px, py, pw2, ph2] = zoomed ? [0, 0, el.width, el.height] : [(el.width - w) / 2, (el.height - h) / 2, w, h];
  if (ctx.globalCompositeOperation === "source-over" || el.type !== "video") {
    ctx.drawImage(zoomed ?? frame, x + px, y + py, pw2, ph2);
    return;
  }
  // the web view ignores a blend when a video's picture is drawn straight in, so the picture is copied to a canvas first
  const sheet = sizedSheet((blendSheet ??= document.createElement("canvas")), Math.ceil(el.width), Math.ceil(el.height));
  const bctx = sheet.getContext("2d");
  if (!bctx) return;
  bctx.clearRect(0, 0, sheet.width, sheet.height);
  bctx.drawImage(zoomed ?? frame, px, py, pw2, ph2);
  ctx.drawImage(sheet, x, y, el.width, el.height);
}

/** Cover a picture or clip with its transition colour wash (dip or light-sweep), clipped to its corners. */
function paintWash(ctx: CanvasRenderingContext2D, el: El, x: number, y: number) {
  if (!el.wash || el.wash.amount <= 0) return;
  const { amount, color, band } = el.wash;
  ctx.save();
  roundedPath(ctx, x, y, el.width, el.height, el.radius);
  ctx.clip();
  ctx.globalAlpha *= Math.min(1, amount);
  ctx.globalCompositeOperation = "source-over";
  if (band) {
    // a soft band crossing toward its angle: the colour in its middle, fading to nothing at each side. 0 along
    // its way is where it first touches the box, 1 where it leaves it
    const a = (band.angle * Math.PI) / 180;
    const [dx, dy] = [Math.cos(a), Math.sin(a)];
    const reach = (Math.abs(dx) * el.width + Math.abs(dy) * el.height) / 2;
    const along = (u: number) => [x + el.width / 2 + dx * reach * (2 * u - 1), y + el.height / 2 + dy * reach * (2 * u - 1)] as const;
    const g = ctx.createLinearGradient(...along(band.at - band.width), ...along(band.at + band.width));
    // the same colour, see-through, so the fade does not pass through grey (a wash colour is always #rrggbb)
    const clear = `${color}00`;
    g.addColorStop(0, clear);
    g.addColorStop(0.5, color);
    g.addColorStop(1, clear);
    ctx.fillStyle = g;
  } else ctx.fillStyle = color;
  ctx.fillRect(x, y, el.width, el.height);
  ctx.restore();
}

/** A video clip, at the moment its player is on. It fills its box and what does not fit is cut off. */

function drawClip(ctx: CanvasRenderingContext2D, el: El, x: number, y: number) {
  // while a video is made, the picture comes from the export engine, read from the clip's own file
  const pic = drawingVideoNow() ? madePicture(el.id) : clipShownOf(el);
  ctx.save();
  roundedPath(ctx, x, y, el.width, el.height, el.radius);
  ctx.clip();
  const pw = pic instanceof HTMLVideoElement ? pic.videoWidth : (pic?.width ?? 0);
  const ph = pic instanceof HTMLVideoElement ? pic.videoHeight : (pic?.height ?? 0);
  // black only where there is no picture yet: the picture fills the box, and black under a clip that is
  // fading in a dissolve would darken the clip behind it
  if (!(pic && pw && ph)) {
    ctx.fillStyle = "#000000";
    ctx.fillRect(x, y, el.width, el.height);
  }
  if (pic && pw && ph) {
    try {
      const k = Math.max(el.width / pw, el.height / ph);
      paintFrame(ctx, coloured(pic, el, null), el, x, y, pw * k, ph * k);
    } catch (e) {
      logError("draw clip", e);
    }
  }
  paintWash(ctx, el, x, y);
  ctx.restore();
}

/** Draw a picture or a video clip directly, without its mix. */
function drawCutItem(ctx: CanvasRenderingContext2D, el: El, x: number, y: number) {
  if (el.type === "image") drawImage(ctx, el, x, y);
  else drawClip(ctx, el, x, y);
}

/**
 * A clip mixed with the clip behind it in a transition (`el.mix`): both pictures added together, each counting
 * for exactly its share. As the screen shows them, they are added on black, so bright parts can glow past white;
 * mixed as light, the graphics chip does it, and where it cannot, they are added as the screen shows them, which is
 * a plain dissolve. The clip behind is drawn only here.
 */
function drawMix(ctx: CanvasRenderingContext2D, doc: Doc, el: El, x: number, y: number) {
  const mix = el.mix!;
  const back = doc.elements[mix.with];
  if (!back || hiddenHere(doc, back)) return drawCutItem(ctx, el, x, y);
  const bx = x - el.x + back.x;
  const by = y - el.y + back.y;
  if (mix.light && drawInLight(ctx, el, x, y, back, bx, by)) return;
  const alpha = ctx.globalAlpha;
  ctx.save();
  ctx.fillStyle = "#000000";
  for (const [c, cx, cy] of [[back, bx, by], [el, x, y]] as const) {
    roundedPath(ctx, cx, cy, c.width, c.height, c.radius);
    ctx.fill();
  }
  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = alpha * mix.other;
  drawCutItem(ctx, back, bx, by);
  ctx.globalAlpha = alpha * mix.own;
  drawCutItem(ctx, el, x, y);
  ctx.restore();
}

/** The two pictures of a mix as light, each drawn on its own sheet first. */
let lightSheets: [HTMLCanvasElement, HTMLCanvasElement] | null = null;

/** Draw a clip mixed as light with the clip behind it. False when it cannot be done here, to mix them plainly. */
function drawInLight(ctx: CanvasRenderingContext2D, el: El, x: number, y: number, back: El, bx: number, by: number): boolean {
  const m = ctx.getTransform();
  if (m.b || m.c) return false;
  const mix = el.mix!;
  // both pictures are drawn at the size they show on screen, over the box that holds them both
  const ux = Math.min(x, bx);
  const uy = Math.min(y, by);
  const uw = Math.max(x + el.width, bx + back.width) - ux;
  const uh = Math.max(y + el.height, by + back.height) - uy;
  const k = Math.min(1, SHEET_SIDE / Math.max(1, uw * Math.abs(m.a), uh * Math.abs(m.d)));
  const sx = Math.abs(m.a) * k;
  const sy = Math.abs(m.d) * k;
  const sheets = (lightSheets ??= [document.createElement("canvas"), document.createElement("canvas")]);
  for (const [i, c, cx, cy] of [[0, back, bx, by], [1, el, x, y]] as const) {
    const sheet = sizedSheet(sheets[i], uw * sx, uh * sy);
    const { width: w, height: h } = sheet;
    const g = sheet.getContext("2d");
    if (!g) return false;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, w, h);
    g.setTransform(sx, 0, 0, sy, -ux * sx, -uy * sy);
    drawCutItem(g, c, cx, cy);
  }
  const mixed = mixInLight(sheets[0], sheets[1], mix.other, mix.own);
  if (!mixed) return false;
  ctx.drawImage(mixed, ux, uy, uw, uh);
  return true;
}

/**
 * Draw the things inside something, in order, leaving out its mask shape (`skip`) and any clip that another
 * clip's mix already draws. x and y are where their parent sits.
 */
function drawChildren(ctx: CanvasRenderingContext2D, doc: Doc, childIds: string[], x: number, y: number, skip?: El | null) {
  const away = new Set<string>();
  for (const id of childIds) {
    const c = doc.elements[id];
    if (c?.mix && !hiddenHere(doc, c)) away.add(c.mix.with);
  }
  for (const id of childIds) {
    const child = doc.elements[id];
    if (child && child !== skip && !away.has(id)) drawElement(ctx, doc, child, x, y);
  }
}

/** From here on, draw only inside a shape. ox and oy are where the shape's parent sits. */
function clipTo(ctx: CanvasRenderingContext2D, shape: El, ox: number, oy: number) {
  const x = ox + shape.x;
  const y = oy + shape.y;
  // the outline is laid down turned the way the shape is turned, and the drawing carries on upright
  const upright = ctx.getTransform();
  place(ctx, placementOf(shape, x, y));
  if (shape.type === "ellipse") {
    ctx.beginPath();
    ctx.ellipse(x + shape.width / 2, y + shape.height / 2, shape.width / 2, shape.height / 2, 0, 0, Math.PI * 2);
  } else if (shape.type === "path") {
    ctx.beginPath();
    trace(ctx, toAbs(shape, x, y), true);
  } else {
    roundedPath(ctx, x, y, shape.width, shape.height, shape.radius);
  }
  ctx.setTransform(upright);
  ctx.clip();
}

/** Scratch canvases for soft masks, one set per level of masks inside masks, so they are not made again for every picture. */
const scratch: { layer: HTMLCanvasElement; shape: HTMLCanvasElement }[] = [];
let maskDepth = 0;

function scratchAt(depth: number, w: number, h: number) {
  const made = scratch[depth] ?? (scratch[depth] = { layer: document.createElement("canvas"), shape: document.createElement("canvas") });
  for (const c of [made.layer, made.shape]) {
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
  }
  return made;
}

/** Lay down a shape's outline, turned the way the shape is turned, then give it to paint. The drawing carries on upright. */
function withOutline(ctx: CanvasRenderingContext2D, shape: El, ox: number, oy: number, paint: () => void) {
  const x = ox + shape.x;
  const y = oy + shape.y;
  ctx.save();
  place(ctx, placementOf(shape, x, y));
  ctx.beginPath();
  if (shape.type === "ellipse") ctx.ellipse(x + shape.width / 2, y + shape.height / 2, shape.width / 2, shape.height / 2, 0, 0, Math.PI * 2);
  else if (shape.type === "path") trace(ctx, toAbs(shape, x, y), true);
  else roundedPath(ctx, x, y, shape.width, shape.height, shape.radius);
  paint();
  ctx.restore();
}

/** What a mask with a soft edge, a grown or shrunk shape, or turned inside out shows: the group's contents seen through it. */
function drawSoftMask(ctx: CanvasRenderingContext2D, doc: Doc, group: El, mask: El, x: number, y: number) {
  const t = ctx.getTransform();
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const { layer, shape } = scratchAt(maskDepth, w, h);
  const lctx = layer.getContext("2d")!;
  const sctx = shape.getContext("2d")!;
  const depth = maskDepth++;
  try {
    // the contents first: masks inside them use the next level of scratch canvases
    lctx.setTransform(1, 0, 0, 1, 0, 0);
    lctx.clearRect(0, 0, w, h);
    lctx.setTransform(t);
    drawChildren(lctx, doc, group.childIds, x, y, mask);
    // the shape alone, grown or shrunk
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.clearRect(0, 0, w, h);
    sctx.setTransform(t);
    sctx.fillStyle = "#000";
    sctx.strokeStyle = "#000";
    sctx.lineJoin = "round";
    const grow = group.maskGrow;
    withOutline(sctx, mask, x, y, () => {
      sctx.fill();
      if (grow > 0) {
        sctx.lineWidth = grow * 2;
        sctx.stroke();
      } else if (grow < 0) {
        sctx.globalCompositeOperation = "destination-out";
        sctx.lineWidth = -grow * 2;
        sctx.stroke();
        sctx.globalCompositeOperation = "source-over";
      }
    });
    // keep (or throw away) what is under the shape, softened at its edge
    const soft = group.maskFeather * Math.hypot(t.a, t.b);
    lctx.setTransform(1, 0, 0, 1, 0, 0);
    lctx.globalCompositeOperation = group.maskInvert ? "destination-out" : "destination-in";
    lctx.filter = soft > 0.01 ? `blur(${soft}px)` : "none";
    lctx.drawImage(shape, 0, 0);
    lctx.filter = "none";
    lctx.globalCompositeOperation = "source-over";
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(layer, 0, 0);
    ctx.restore();
  } finally {
    maskDepth = depth;
  }
}

/** What each blend mode is called to the canvas. */
const BLEND_OP: Record<Blend, GlobalCompositeOperation> = {
  normal: "source-over",
  multiply: "multiply",
  screen: "screen",
  overlay: "overlay",
  "soft-light": "soft-light",
  darken: "darken",
  lighten: "lighten",
  add: "lighter",
  "hard-light": "hard-light",
  "color-dodge": "color-dodge",
  "color-burn": "color-burn",
  difference: "difference",
  exclusion: "exclusion",
  hue: "hue",
  saturation: "saturation",
  color: "color",
  luminosity: "luminosity",
};

/** The text being typed into right now on the canvas, if any. Set only while the editor's canvas is painted. */
let typingId: string | null = null;

/** The words being typed, so the handles follow them before they are kept (#437). */
let typingWords: string | null = null;
export function setTypingWords(text: string | null) {
  typingWords = text;
  window.dispatchEvent(new Event("duet:repaint"));
}
/** A text's box on the screen while its words are typed: as wide and as tall as the words so far. */
export function typingRect(el: El, r: Rect, zoom: number): Rect {
  if (typingWords === null || el.type !== "text") return r;
  const box = layoutText({ ...el, text: typingWords || " " });
  return { ...r, width: el.textFixed ? r.width : box.width * zoom, height: box.height * zoom };
}

/** How big a word that pops in is drawn, `since` seconds after it is said: from half its size, a touch past full, then settled. */
export function popScale(since: number): number {
  const t = Math.min(1, Math.max(0, since / 0.18));
  if (t >= 1) return 1;
  const c = 1.70158;
  const u = t - 1;
  return 0.5 + 0.5 * (1 + (c + 1) * u * u * u + c * u * u);
}

/** Rainbow caption letters, in order. */
const RAINBOW = ["#ff5a5f", "#ff9f1c", "#ffe14d", "#4cd97b", "#38b6ff", "#a979ff"];

/**
 * A box drawn by hand with a pen round (x0, y0)-(x1, y1): each side a little bowed and running past the
 * corners. The wobble comes from the caption's id, so it holds still from frame to frame.
 */
function penBox(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, color: string, size: number, id: string) {
  let seed = 0;
  for (const ch of id) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296 - 0.5;
  };
  const wob = size * 0.14;
  const over = size * 0.2;
  const side = (ax: number, ay: number, bx: number, by: number) => {
    ctx.moveTo(ax + rand() * wob, ay + rand() * wob);
    ctx.quadraticCurveTo((ax + bx) / 2 + rand() * wob * 2, (ay + by) / 2 + rand() * wob * 2, bx + rand() * wob, by + rand() * wob);
  };
  ctx.save();
  ctx.shadowColor = "transparent";
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, size * 0.09);
  ctx.lineCap = "round";
  ctx.beginPath();
  side(x0 - over, y0, x1 + over * 0.5, y0);
  side(x1, y0 - over * 0.5, x1, y1 + over);
  side(x1 + over * 0.5, y1, x0 - over, y1);
  side(x0, y1 + over * 0.5, x0, y0 - over);
  ctx.stroke();
  ctx.restore();
}

/** Draw an element's body (fill, stroke, media, text, or children). */
function drawElementBody(ctx: CanvasRenderingContext2D, doc: Doc, el: El, x: number, y: number) {
  if (el.type === "text") {
    // while its words are being typed, the typing box shows them instead
    if (el.id === typingId) return;
    ctx.fillStyle = el.fill;
    ctx.font = fontCss(el);
    ctx.textBaseline = "top";
    const { lines } = layoutText(el);
    const step = lineStep(el);
    // an outline round the letters, as captions have, so the words read on any footage: drawn first and twice
    // as wide, so the fill covers its inner half and the letters keep their shape
    const edge = el.stroke && el.strokeWidth > 0 ? el.strokeWidth : 0;
    // a pass of the words in one flat colour behind the real ones, for a sticker edge or depth copies; null for the words themselves
    let ghost: { color: string; edge: number } | null = null;
    // rainbow letters: each letter the next colour, counted across the whole caption
    let letter = 0;
    const write = (text: string, sx: number, sy: number) => {
      const width = ghost ? ghost.edge : edge;
      if (width) {
        ctx.save();
        ctx.strokeStyle = ghost ? ghost.color : el.stroke!;
        ctx.lineWidth = width * 2;
        ctx.lineJoin = "round";
        ctx.miterLimit = 2;
        ctx.strokeText(text, sx, sy);
        ctx.restore();
        // the shadow falls once, behind the outline, not again from the fill
        ctx.save();
        ctx.shadowColor = "transparent";
        ctx.fillText(text, sx, sy);
        ctx.restore();
        return;
      }
      ctx.fillText(text, sx, sy);
    };
    const run = (text: string, sx: number, sy: number, rainbow = false) => {
      if (!el.letterSpacing && !rainbow) {
        write(text, sx, sy);
        return;
      }
      // letter by letter, so the spacing shows on every computer
      let cx = sx;
      for (const ch of text) {
        if (rainbow && ch.trim()) ctx.fillStyle = RAINBOW[letter++ % RAINBOW.length];
        write(ch, cx, sy);
        cx += ctx.measureText(ch).width + el.letterSpacing;
      }
    };
    const lit = el.lit !== undefined && el.spokenFill ? el.lit : -1;
    // words that arrive as they are said: the last one shown is the one being said
    const upTo = el.arrive && el.lit !== undefined ? el.lit : Infinity;
    // where each word of each line sits, for boxes behind them and for lighting the one being said
    // each word in its own face: some captions set a few words in a second font
    const widths = lineWidths(lines, el);
    const lastWord = lines.reduce((c, l) => c + l.split(/\s+/).filter(Boolean).length, 0) - 1;
    let wordNo = 0;
    const placed = lines.map((line, li) => {
      const w = widths[li];
      const dx = el.textAlign === "center" ? (el.width - w) / 2 : el.textAlign === "right" ? el.width - w : 0;
      const words: { text: string; at: number; width: number; face: TextFace }[] = [];
      let px = 0;
      for (const part of line.split(/(\s+)/)) {
        if (!part) continue;
        const space = /^\s+$/.test(part);
        const face = space ? el : faceFor(part, wordNo++, lastWord, el);
        const pw = lineWidth(part, face);
        if (!space) words.push({ text: part, at: dx + px, width: pw, face });
        px += pw + (el.letterSpacing || 0);
      }
      return { line, dx, w, words };
    });
    const twoFaces = !!el.font2 && !!el.font2Words;
    const box = (bx: number, by: number, bw: number, bh: number, r: number) => {
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, Math.min(r, bh / 2, bw / 2));
      ctx.fill();
    };
    const tall = el.fontSize * 1.15;
    const top = (i: number) => y + i * step;
    let shown = 0;
    if (el.plate) {
      const p = el.plate;
      ctx.fillStyle = p.fill;
      placed.forEach((l, i) => {
        if (!l.words.length) return;
        if (p.each) for (const wd of l.words) if (shown++ <= upTo) box(x + wd.at - p.padX, top(i) - p.padY, wd.width + p.padX * 2, tall + p.padY * 2, p.radius);
        else box(x + l.dx - p.padX, top(i) - p.padY, l.w + p.padX * 2, tall + p.padY * 2, p.radius);
      });
    }
    if (el.spokenBox && lit >= 0) {
      let n = 0;
      ctx.fillStyle = el.spokenFill!;
      const pad = el.fontSize * 0.12;
      placed.forEach((l, i) =>
        l.words.forEach((wd) => {
          if (n++ !== lit) return;
          // a word that pops in brings its box with it
          const grow = el.arrive === "pop" ? popScale(el.litSince ?? 1) : 1;
          const bw = (wd.width + pad * 2) * grow;
          const bh = (tall + pad * 1.2) * grow;
          box(x + wd.at + wd.width / 2 - bw / 2, top(i) + tall / 2 - bh / 2, bw, bh, el.plate?.radius ?? pad);
        }),
      );
    }
    if (el.drawnBox) {
      // the box holds only the words shown so far, so it grows as they arrive
      let n = 0;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      placed.forEach((l, i) =>
        l.words.forEach((wd) => {
          if (n++ > upTo) return;
          x0 = Math.min(x0, x + wd.at);
          x1 = Math.max(x1, x + wd.at + wd.width);
          y0 = Math.min(y0, top(i));
          y1 = Math.max(y1, top(i) + tall);
        }),
      );
      if (x1 > x0) penBox(ctx, x0 - el.fontSize * 0.35, y0 - el.fontSize * 0.25, x1 + el.fontSize * 0.35, y1 + el.fontSize * 0.2, el.drawnBox, el.fontSize, el.id);
    }
    if (el.shadow) castShadow(ctx, el.shadow);
    // a caption: word by word, the one being said in its own colour, or bold, and words not said yet hidden
    const tinted = lit >= 0 && !el.spokenBox && !el.spokenBold;
    const bold = lit >= 0 && !!el.spokenBold;
    const words = (ox: number, oy: number) => {
      let n = 0;
      letter = 0;
      placed.forEach((l, i) => {
        const ly = y + oy + i * step;
        if (!tinted && !bold && !twoFaces && upTo === Infinity) {
          ctx.fillStyle = ghost ? ghost.color : el.fill;
          run(l.line, x + ox + l.dx, ly, !ghost && !!el.rainbow);
          return;
        }
        for (const wd of l.words) {
          const at = n++;
          if (at > upTo) continue;
          const on = at === lit;
          ctx.fillStyle = ghost ? ghost.color : on && tinted ? el.spokenFill! : el.fill;
          let wx = x + ox + wd.at;
          const face = on && bold ? { ...wd.face, fontWeight: 900 } : wd.face;
          if (face !== el) ctx.font = fontCss(face);
          // bolder, kept centred on its own place so the words beside it stay where they are
          if (on && bold) wx += (wd.width - lineWidth(wd.text, face)) / 2;
          // the word being said keeps its own colour; the rest go round the rainbow
          const rainbow = !ghost && !!el.rainbow && !(on && tinted);
          const grow = el.arrive === "pop" && at === upTo ? popScale(el.litSince ?? 1) : 1;
          if (grow !== 1) {
            const cx = x + ox + wd.at + wd.width / 2;
            const cy = ly + tall / 2;
            ctx.save();
            ctx.translate(cx, cy);
            ctx.scale(grow, grow);
            ctx.translate(-cx, -cy);
            run(wd.text, wx, ly, rainbow);
            ctx.restore();
          } else run(wd.text, wx, ly, rainbow);
          if (face !== el) ctx.font = fontCss(el);
          // a rainbow word still counts its letters, so the colours keep their places as words change
          if (!rainbow && !ghost && el.rainbow) letter += wd.text.replace(/\s/g, "").length;
        }
      });
    };
    // behind the words: copies stacked down and to the right for depth, then a sticker's thick edge;
    // the shadow falls once, from whatever is furthest back
    const back: { color: string; edge: number; at: number }[] = [];
    const deep = el.fontSize * 0.06;
    if (el.copies) for (let c = Math.min(3, Math.max(1, el.copies.n)); c >= 1; c--) back.push({ color: el.copies.color, edge: edge + (el.sticker ? el.fontSize * 0.14 : 0), at: c * deep });
    if (el.sticker) back.push({ color: el.sticker, edge: edge + el.fontSize * 0.14, at: 0 });
    for (const b of back) {
      ghost = b;
      words(b.at, b.at);
      ctx.shadowColor = "transparent";
    }
    ghost = null;
    words(0, 0);
    return;
  }

  // a mask shows what is in the group only inside its shape, and the shape itself is not drawn
  const mask = maskOf(doc, el);
  if (el.type === "group" || mask || isLooseCopy(doc, el)) {
    if (mask && (el.maskFeather || el.maskInvert || el.maskGrow)) {
      drawSoftMask(ctx, doc, el, mask, x, y);
      return;
    }
    if (mask) clipTo(ctx, mask, x, y);
    drawChildren(ctx, doc, el.childIds, x, y, mask);
    return;
  }

  if (el.type === "path") {
    drawLine(ctx, el, x, y);
    return;
  }

  if (canCut(el)) {
    if (el.mix) drawMix(ctx, doc, el, x, y);
    else drawCutItem(ctx, el, x, y);
    if (el.reference && onCanvas) markReference(ctx, el, x, y);
    return;
  }

  if (el.type === "ellipse") {
    ctx.beginPath();
    ctx.ellipse(x + el.width / 2, y + el.height / 2, el.width / 2, el.height / 2, 0, 0, Math.PI * 2);
  } else {
    roundedPath(ctx, x, y, el.width, el.height, el.radius);
  }
  if (el.blurBehind) blurBehind(ctx, el.blurBehind, x, y, el.width, el.height);
  ctx.fillStyle = el.gradient ? makeGradient(ctx, el.gradient, x, y, el.width, el.height) : el.fill;
  if (el.shadow) castShadow(ctx, el.shadow);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  if (el.stroke && el.strokeWidth > 0) {
    ctx.strokeStyle = el.stroke;
    ctx.lineWidth = el.strokeWidth;
    strokeTrimmed(ctx, el);
  }

  if (el.childIds.length) {
    ctx.save();
    if (el.type === "ellipse") {
      ctx.beginPath();
      ctx.ellipse(x + el.width / 2, y + el.height / 2, el.width / 2, el.height / 2, 0, 0, Math.PI * 2);
    } else {
      roundedPath(ctx, x, y, el.width, el.height, el.radius);
    }
    ctx.clip();
    const scrolled = presentScroll[el.id] ?? 0;
    if (scrolled) ctx.translate(0, -scrolled);
    drawChildren(ctx, doc, el.childIds, x, y);
    ctx.restore();
  }
}

/** True only while the canvas itself is drawn: reference pictures show there and nowhere else (#19). */
let onCanvas = false;

/** A reference picture wears a dashed edge and a small tag on the canvas, so it is never taken for part of the design (#19). */
function markReference(ctx: CanvasRenderingContext2D, el: El, x: number, y: number) {
  const m = ctx.getTransform();
  // the same size on screen at any zoom: the canvas is drawn at the screen's pixel density as well as the zoom
  const k = Math.hypot(m.a, m.b) / (window.devicePixelRatio || 1) || 1;
  ctx.save();
  ctx.strokeStyle = COLORS.accent;
  ctx.lineWidth = 1.5 / k;
  ctx.setLineDash([6 / k, 4 / k]);
  ctx.strokeRect(x, y, el.width, el.height);
  ctx.setLineDash([]);
  ctx.font = `600 ${11 / k}px system-ui, sans-serif`;
  const words = "Reference";
  const pad = 4 / k;
  const tw = ctx.measureText(words).width;
  ctx.fillStyle = COLORS.accent;
  ctx.fillRect(x, y, tw + pad * 2, 16 / k);
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "middle";
  ctx.fillText(words, x + pad, y + 8 / k);
  ctx.restore();
}

/** Draw an element and everything inside it. ox and oy are where its parent sits. */
export function drawElement(ctx: CanvasRenderingContext2D, doc: Doc, el: El, ox: number, oy: number) {
  // a sound is only heard, and a hidden thing is not drawn anywhere; a reference picture only on the canvas
  if (isSound(el) || hiddenHere(doc, el) || (el.reference && !onCanvas)) return;
  const x = ox + el.x;
  const y = oy + el.y;
  // Copies (#528): the thing again and again, each a step further than the one before
  if (copyCount(el) > 1) {
    for (const c of copyPlaces(el, x, y)) {
      ctx.save();
      ctx.transform(c.m.a, c.m.b, c.m.c, c.m.d, c.m.e, c.m.f);
      ctx.globalAlpha *= c.alpha;
      drawOnce(ctx, doc, el, x, y);
      ctx.restore();
    }
    return;
  }
  drawOnce(ctx, doc, el, x, y);
}

/** One thing drawn once, its box at x and y. */
function drawOnce(ctx: CanvasRenderingContext2D, doc: Doc, el: El, x: number, y: number) {
  ctx.save();
  ctx.globalAlpha *= el.opacity;
  if (el.blend && el.blend !== "normal") ctx.globalCompositeOperation = BLEND_OP[el.blend];
  place(ctx, placementOf(el, x, y));

  // Alt-click on the mask's thumbnail: only the mask, in black and white
  if (soloMaskId === el.id && el.layerMask) {
    const maskPic = getPicture(el.layerMask);
    if (maskPic) ctx.drawImage(maskPic, x, y, el.width, el.height);
    ctx.restore();
    return;
  }

  // a layer mask: the layer and everything in it is drawn on a sheet of its own, then shown only where the mask is white
  const alphaMask = liveMasks.get(el.id) ?? (el.layerMask && !el.layerMaskDisabled ? getAlphaMask(el.layerMask, el.layerMaskInvert) : null);
  if (alphaMask) {
    const t = ctx.getTransform();
    const cw = ctx.canvas.width;
    const ch = ctx.canvas.height;
    const { layer } = scratchAt(maskDepth, cw, ch);
    const lctx = layer.getContext("2d")!;
    const depth = maskDepth++;
    try {
      lctx.setTransform(1, 0, 0, 1, 0, 0);
      lctx.clearRect(0, 0, cw, ch);
      lctx.setTransform(t);
      drawElementBody(lctx, doc, el, x, y);
      lctx.globalCompositeOperation = "destination-in";
      lctx.drawImage(alphaMask, x, y, el.width, el.height);
      lctx.globalCompositeOperation = "source-over";
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(layer, 0, 0);
      ctx.restore();
    } finally {
      maskDepth = depth;
    }
    ctx.restore();
    return;
  }

  drawElementBody(ctx, doc, el, x, y);
  ctx.restore();
}

/** Dots that show up on the canvas colour, lighter on dark and darker on light. */
function dotColour(bg?: string): string {
  if (!bg) return COLORS.dot;
  const hex = bg.length === 4 ? bg.replace(/[0-9a-f]/gi, (c) => c + c).slice(1) : bg.slice(1);
  const n = parseInt(hex, 16);
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.5 ? "rgba(0,0,0,0.14)" : "rgba(255,255,255,0.14)";
}

export function drawGrid(ctx: CanvasRenderingContext2D, s: State, w: number, h: number, bg?: string) {
  const { zoom, x, y } = s.viewport;
  // a zoom of nothing or less has no grid; the spacing below would never grow and the canvas would freeze (#518)
  if (!(zoom > 0)) return;
  let step = 24;
  while (step * zoom < 14) step *= 2;
  const sp = step * zoom;
  const startX = ((x % sp) + sp) % sp;
  const startY = ((y % sp) + sp) % sp;
  ctx.fillStyle = dotColour(bg);
  for (let px = startX; px < w; px += sp) {
    for (let py = startY; py < h; py += sp) ctx.fillRect(Math.round(px), Math.round(py), 1.5, 1.5);
  }
}

function pill(ctx: CanvasRenderingContext2D, text: string, cx: number, y: number) {
  ctx.font = `600 11px ${FONT_STACK}`;
  const w = ctx.measureText(text).width + 12;
  ctx.fillStyle = COLORS.accent;
  ctx.beginPath();
  ctx.roundRect(cx - w / 2, y, w, 18, 5);
  ctx.fill();
  ctx.fillStyle = COLORS.white;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.fillText(text, cx, y + 9.5);
  ctx.textAlign = "left";
}

/** A small label on the canvas, like the one that shows the size of what is being drawn. */
function tag(ctx: CanvasRenderingContext2D, text: string, cx: number, y: number, colour: string) {
  ctx.font = `600 10px ${FONT_STACK}`;
  const w = ctx.measureText(text).width + 8;
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.roundRect(cx - w / 2, y - 2, w, 14, 4);
  ctx.fill();
  ctx.fillStyle = COLORS.white;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.fillText(text, cx, y + 5.5);
  ctx.textAlign = "left";
}

/** The rulers along the top and the left, the ruler guides across the canvas, and the number on a guide being pulled. */
function drawRulers(ctx: CanvasRenderingContext2D, s: State, doc: Doc, w: number, h: number) {
  const z = s.viewport.zoom;
  // guides first, so the rulers sit on top of their ends
  ctx.lineWidth = 1;
  ctx.strokeStyle = COLORS.gap;
  for (const gx of doc.guides?.x ?? []) {
    const sx = Math.round(gx * z + s.viewport.x) + 0.5;
    ctx.beginPath();
    ctx.moveTo(sx, RULER);
    ctx.lineTo(sx, h);
    ctx.stroke();
  }
  for (const gy of doc.guides?.y ?? []) {
    const sy = Math.round(gy * z + s.viewport.y) + 0.5;
    ctx.beginPath();
    ctx.moveTo(RULER, sy);
    ctx.lineTo(w, sy);
    ctx.stroke();
  }
  // the strips
  ctx.fillStyle = COLORS.ruler;
  ctx.fillRect(0, 0, w, RULER);
  ctx.fillRect(0, 0, RULER, h);
  ctx.strokeStyle = COLORS.rulerLine;
  ctx.beginPath();
  ctx.moveTo(0, RULER + 0.5);
  ctx.lineTo(w, RULER + 0.5);
  ctx.moveTo(RULER + 0.5, 0);
  ctx.lineTo(RULER + 0.5, h);
  ctx.stroke();
  ctx.fillStyle = COLORS.muted;
  ctx.strokeStyle = COLORS.rulerTick;
  ctx.font = `500 9px ${FONT_STACK}`;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  for (const t of rulerTicks((RULER - s.viewport.x) / z, (w - s.viewport.x) / z, z)) {
    const sx = Math.round(t.at * z + s.viewport.x) + 0.5;
    if (sx < RULER) continue;
    ctx.beginPath();
    ctx.moveTo(sx, RULER);
    ctx.lineTo(sx, t.major ? 6 : RULER - 4);
    ctx.stroke();
    if (t.major) ctx.fillText(String(Math.round(t.at)), sx + 3, 10);
  }
  for (const t of rulerTicks((RULER - s.viewport.y) / z, (h - s.viewport.y) / z, z)) {
    const sy = Math.round(t.at * z + s.viewport.y) + 0.5;
    if (sy < RULER) continue;
    ctx.beginPath();
    ctx.moveTo(RULER, sy);
    ctx.lineTo(t.major ? 6 : RULER - 4, sy);
    ctx.stroke();
    if (t.major) {
      ctx.save();
      ctx.translate(10, sy + 3);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(String(Math.round(t.at)), 0, 0);
      ctx.restore();
    }
  }
  ctx.fillStyle = COLORS.ruler;
  ctx.fillRect(0, 0, RULER, RULER);
  // while a guide is pulled, its place
  const now = s.overlay.guideNow;
  if (now) {
    const p = now.axis === "x" ? now.at * z + s.viewport.x : now.at * z + s.viewport.y;
    if (now.axis === "x") tag(ctx, String(Math.round(now.at)), p, RULER + 4, COLORS.gap);
    else tag(ctx, String(Math.round(now.at)), RULER + 22, p - 7, COLORS.gap);
  }
}

/** Beside the chat the canvas only looks, so it does not tell you to draw. */
let quiet = false;
export const setQuietCanvas = (on: boolean) => void (quiet = on);

/** Beside the chat you can look at one frame alone: only it is drawn, and only it can be picked. */
let only: string | null = null;
export const setOnlyFrame = (id: string | null) => void (only = id);

/** In Motion the scene being made is all there is: nothing around it is drawn or picked. */
let sceneOnly: string | null = null;
export const setSceneOnly = (id: string | null) => void (sceneOnly = id);
const alone = (doc: Doc) => (sceneOnly && doc.elements[sceneOnly] ? sceneOnly : only && doc.elements[only] ? only : null);

/** Whether a thing is on show: everything, or the one frame being looked at and what is inside it. */
export function shownOn(doc: Doc, id: string): boolean {
  const one = alone(doc);
  if (!one) return true;
  return id === one || ancestors(doc, id).includes(one);
}
const shownRoots = (doc: Doc) => {
  const one = alone(doc);
  return one ? [one] : doc.rootIds;
};

/** Kinds that never paint past their box: what is inside them is cut to it. */
const BOXED = new Set<El["type"]>(["frame", "rect", "ellipse", "image", "video"]);

/**
 * True when a top-level thing is wholly off screen, so a big page only pays for what can be seen.
 * Groups, words, paths and copies can reach past their box, so they are always drawn.
 */
export function outOfView(doc: Doc, el: El, view: Rect): boolean {
  if (!BOXED.has(el.type)) return false;
  const r = worldBounds(doc, el.id);
  const sh = el.shadow;
  const pad = (el.strokeWidth || 0) + (sh ? sh.blur + Math.abs(sh.x) + Math.abs(sh.y) : 0);
  return r.x + r.width + pad < view.x || r.y + r.height + pad < view.y || r.x - pad > view.x + view.width || r.y - pad > view.y + view.height;
}

/** How far down the canvas a label sits at least, so the bar floating along its top does not cover it. */
const LABEL_CLEAR = 64;

let checkTile: HTMLCanvasElement | null = null;

/** A scene with a see-through background (a nested scene's is clear, #52): on the canvas it shows a checkerboard, as its swatch in Scene settings does. */
export const seeThroughScene = (el: El) => el.type === "frame" && !el.parentId && el.duration > 0 && (!el.fill || hexToHsva(el.fill).a < 1);

/** In Photo, a checkerboard under each frame and picture, so the see-through parts read as see-through. A see-through scene gets one in every space. Never exported. */
function drawChecks(ctx: CanvasRenderingContext2D, el: El, zoom: number) {
  if (el.hidden || (el.type !== "frame" && el.type !== "image")) return;
  if (!checkTile) {
    checkTile = document.createElement("canvas");
    checkTile.width = checkTile.height = 16;
    const c = checkTile.getContext("2d");
    if (!c) return;
    c.fillStyle = "#ffffff";
    c.fillRect(0, 0, 16, 16);
    c.fillStyle = "#d9d9de";
    c.fillRect(0, 0, 8, 8);
    c.fillRect(8, 8, 8, 8);
  }
  const checks = ctx.createPattern(checkTile, "repeat");
  if (!checks) return;
  // the squares stay the same size on screen at any zoom
  checks.setTransform(new DOMMatrix().translate(el.x, el.y).scale(1 / zoom));
  turned(ctx, el, el, () => {
    roundedPath(ctx, el.x, el.y, el.width, el.height, el.radius);
    ctx.fillStyle = checks;
    ctx.fill();
  });
}

export function draw(ctx: CanvasRenderingContext2D, s: State, w: number, h: number, dpr: number) {
  onCanvas = true;
  try {
    drawCanvas(ctx, s, w, h, dpr);
  } finally {
    onCanvas = false;
  }
}

function drawCanvas(ctx: CanvasRenderingContext2D, s: State, w: number, h: number, dpr: number) {
  const doc = seenDoc(s);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = doc.background ?? COLORS.bg;
  ctx.fillRect(0, 0, w, h);
  drawGrid(ctx, s, w, h, doc.background);

  // world space
  ctx.save();
  ctx.translate(s.viewport.x, s.viewport.y);
  ctx.scale(s.viewport.zoom, s.viewport.zoom);
  typingId = s.editingId;
  try {
    const checks = getLayout().mode === "photo";
    const z = s.viewport.zoom;
    const view = { x: -s.viewport.x / z, y: -s.viewport.y / z, width: w / z, height: h / z };
    // soloed layers are seen by themselves, on the canvas only (#509)
    const seen = soloView(doc);
    for (const id of shownRoots(seen)) {
      const el = seen.elements[id];
      if (!el || outOfView(seen, el, view)) continue;
      if (checks || seeThroughScene(el)) drawChecks(ctx, el, s.viewport.zoom);
      drawElement(ctx, seen, el, 0, 0);
    }
  } finally {
    typingId = null;
  }
  ctx.restore();

  // screen space from here
  ctx.lineWidth = 1;

  // in Motion and Colour the scene being worked on stands out and the rest of the board goes quiet
  const open = s.clock.scene ? doc.elements[s.clock.scene] : null;
  if (open) {
    const r = screenRect(s, worldRect(doc, open.id));
    ctx.save();
    ctx.fillStyle = COLORS.bg;
    ctx.globalAlpha = 0.78;
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.rect(r.x, r.y, r.width, r.height);
    ctx.fill("evenodd");
    ctx.restore();
  }

  // frame names
  ctx.font = `500 12px ${FONT_STACK}`;
  ctx.textBaseline = "alphabetic";
  for (const id of shownRoots(doc)) {
    const el = doc.elements[id];
    if (!el || (el.type !== "frame" && el.type !== "instance")) continue;
    const sr = screenRect(s, worldRect(doc, id));
    const shown = shownLabel(el, sr);
    if (!shown) continue;
    ctx.fillStyle = s.selection.includes(id) || el.component ? COLORS.accent : COLORS.muted;
    ctx.fillText(shown, sr.x, sr.y - 7);
  }

  // hover outline
  const hover = s.overlay.hoverId;
  if (hover && doc.elements[hover] && !s.selection.includes(hover) && !s.overlay.draft) {
    const r = screenRect(s, worldRect(doc, hover));
    ctx.strokeStyle = COLORS.accent;
    ctx.lineWidth = 1;
    outlined(ctx, r, doc.elements[hover], (b) => ctx.strokeRect(b.x + 0.5, b.y + 0.5, b.width, b.height));
  }

  // selection
  const sel = s.selection.filter((id) => doc.elements[id]);
  ctx.strokeStyle = COLORS.accent;
  ctx.lineWidth = 1.5;
  for (const id of sel) {
    // the words being typed have their own outline, the typing box: one box, not two
    if (id === s.editingId) continue;
    const r = screenRect(s, worldRect(doc, id));
    outlined(ctx, r, doc.elements[id], (b) => ctx.strokeRect(b.x, b.y, b.width, b.height));
  }
  // where the AI has been pointed: a dashed outline and a small label, so it is plain what it is looking at
  const focused = s.focus.filter((id) => doc.elements[id]);
  if (focused.length) {
    ctx.save();
    ctx.strokeStyle = COLORS.accent;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    for (const id of focused) {
      const r = screenRect(s, worldBounds(doc, id));
      ctx.strokeRect(r.x - 4, r.y - 4, r.width + 8, r.height + 8);
    }
    ctx.restore();
    const boxes = focused.map((id) => screenRect(s, worldBounds(doc, id)));
    pill(ctx, "AI focus", (Math.min(...boxes.map((r) => r.x)) + Math.max(...boxes.map((r) => r.x + r.width))) / 2, Math.min(...boxes.map((r) => r.y)) - 30);
  }
  // where an AI is working right now: a faint rectangle in its colour, so the designer can work elsewhere
  const working = s.aiWork?.ids.filter((id) => doc.elements[id]) ?? [];
  const claimed = s.aiWork?.area;
  if (working.length || claimed) {
    const boxes = working.map((id) => screenRect(s, worldBounds(doc, id)));
    if (claimed) boxes.push(screenRect(s, claimed));
    // roomy and tinted, so it reads as "the AI is busy here" and people leave it be; nothing is locked
    const pad = 48;
    const x = Math.min(...boxes.map((r) => r.x)) - pad;
    const y = Math.min(...boxes.map((r) => r.y)) - pad;
    const w = Math.max(...boxes.map((r) => r.x + r.width)) + pad - x;
    const h = Math.max(...boxes.map((r) => r.y + r.height)) + pad - y;
    const by = s.aiWork?.by;
    const colour = by ? agentColour(by) : COLORS.duet;
    ctx.save();
    ctx.fillStyle = colour;
    ctx.globalAlpha = 0.15;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 16);
    ctx.fill();
    ctx.globalAlpha = 0.45;
    ctx.strokeStyle = colour;
    ctx.lineWidth = 2;
    ctx.stroke();
    // a flat glass shine, one wide band and one thin, sweeps across now and then while the AI works
    const cycle = 3200;
    const run = (Date.now() % cycle) / cycle;
    if (run < 0.6) {
      const slant = h * 0.18;
      const travel = w + slant + 160;
      const left = x - slant - 120 + (run / 0.6) * travel;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 14);
      ctx.clip();
      ctx.fillStyle = "#ffffff";
      ctx.globalAlpha = 0.16;
      const band = (from: number, width: number) => {
        ctx.beginPath();
        ctx.moveTo(from + slant, y);
        ctx.lineTo(from + slant + width, y);
        ctx.lineTo(from + width, y + h);
        ctx.lineTo(from, y + h);
        ctx.closePath();
        ctx.fill();
      };
      band(left, 70);
      band(left + 92, 18);
      ctx.restore();
    }
    ctx.fillStyle = colour;
    // the label sits on the top edge, in the AI's colour
    const label = `${by ? nameOf(by, getChat().names) : "Duet"} ${working.length ? "is working here" : "is getting ready"}`;
    ctx.globalAlpha = 1;
    ctx.font = `600 12px ${FONT_STACK}`;
    const lw = ctx.measureText(label).width + 16;
    // the bar along the top of the canvas would hide it there, so it slides down the box, never out of it
    const ly = Math.max(y, Math.min(LABEL_CLEAR, y + h - 12));
    ctx.beginPath();
    ctx.roundRect(x + 14, ly - 11, lw, 22, 11);
    ctx.fill();
    ctx.fillStyle = COLORS.aiWorkText;
    ctx.textBaseline = "middle";
    ctx.fillText(label, x + 22, ly + 0.5);
    ctx.restore();
  }
  if (sel.length === 1 && !s.overlay.nodeEdit) {
    const whole = screenRect(s, worldRect(doc, sel[0]));
    const rect = sel[0] === s.editingId ? typingRect(doc.elements[sel[0]], whole, s.viewport.zoom) : whole;
    const paintHandles = (r: Rect) => {
      for (const hd of HANDLES) {
        const hx = r.x + r.width * hd.fx;
        const hy = r.y + r.height * hd.fy;
        ctx.fillStyle = COLORS.white;
        ctx.strokeStyle = COLORS.accent;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.rect(hx - 4, hy - 4, 8, 8);
        ctx.fill();
        ctx.stroke();
      }
    };
    // while its words are typed, the handles sit on the typing box, a little outside the words' own box
    outlined(ctx, rect, doc.elements[sel[0]], paintHandles, sel[0] === s.editingId ? typingBox : undefined);
  }
  const spot = anchorSpot(s, doc);
  if (spot) {
    // a ring with a cross through it, the way motion designers know the anchor point
    ctx.strokeStyle = COLORS.accent;
    ctx.fillStyle = COLORS.white;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(spot.x, spot.y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(spot.x - 9, spot.y);
    ctx.lineTo(spot.x + 9, spot.y);
    ctx.moveTo(spot.x, spot.y - 9);
    ctx.lineTo(spot.x, spot.y + 9);
    ctx.stroke();
  }
  if (sel.length > 1 && !s.overlay.nodeEdit) {
    // several picked things share one set of handles, on the box around them all
    const boxes = sel.map((id) => screenRect(s, worldBounds(doc, id)));
    const bx = Math.min(...boxes.map((r) => r.x));
    const by = Math.min(...boxes.map((r) => r.y));
    const r = { x: bx, y: by, width: Math.max(...boxes.map((b) => b.x + b.width)) - bx, height: Math.max(...boxes.map((b) => b.y + b.height)) - by };
    ctx.strokeStyle = COLORS.accent;
    ctx.lineWidth = 1;
    ctx.strokeRect(r.x, r.y, r.width, r.height);
    for (const hd of HANDLES) {
      const hx = r.x + r.width * hd.fx;
      const hy = r.y + r.height * hd.fy;
      ctx.fillStyle = COLORS.white;
      ctx.strokeStyle = COLORS.accent;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.rect(hx - 4, hy - 4, 8, 8);
      ctx.fill();
      ctx.stroke();
    }
  }
  if (sel.length > 0 && !(sel.length === 1 && sel[0] === s.editingId)) {
    const rects = sel.map((id) => screenRect(s, worldBounds(doc, id)));
    const x1 = Math.min(...rects.map((r) => r.x));
    const x2 = Math.max(...rects.map((r) => r.x + r.width));
    const y2 = Math.max(...rects.map((r) => r.y + r.height));
    // one thing shows its own size, however it is turned; several show the box around them all
    const wr = sel.map((id) => (sel.length === 1 ? worldRect(doc, id) : worldBounds(doc, id)));
    const ww = Math.max(...wr.map((r) => r.x + r.width)) - Math.min(...wr.map((r) => r.x));
    const wh = Math.max(...wr.map((r) => r.y + r.height)) - Math.min(...wr.map((r) => r.y));
    // while something is being turned or scaled, show the angle or the scale instead of the size
    pill(ctx, s.overlay.reading ?? `${Math.round(ww)} × ${Math.round(wh)}`, (x1 + x2) / 2, y2 + 10);
  }

  // where the selected thing leads when presenting: an arrow to that screen
  for (const id of s.selection) {
    const el = doc.elements[id];
    const target = el?.link ? doc.elements[el.link] : null;
    if (!el || !target || target.type !== "frame") continue;
    const a = screenRect(s, worldRect(doc, id));
    const b = screenRect(s, worldRect(doc, target.id));
    const from = { x: a.x + a.width / 2, y: a.y + a.height / 2 };
    const goesRight = b.x > a.x + a.width / 2;
    const to = { x: goesRight ? b.x : b.x + b.width, y: Math.max(b.y + 24, Math.min(b.y + b.height - 24, from.y)) };
    const bend = Math.max(40, Math.abs(to.x - from.x) / 2);
    ctx.strokeStyle = COLORS.accent;
    ctx.fillStyle = COLORS.accent;
    ctx.lineWidth = 2;
    ctx.setLineDash(el.linkKind === "overlay" ? [6, 5] : []);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.bezierCurveTo(from.x + (goesRight ? bend : -bend), from.y, to.x + (goesRight ? -bend : bend), to.y, to.x, to.y);
    ctx.stroke();
    ctx.setLineDash([]);
    const dir = goesRight ? 1 : -1;
    ctx.beginPath();
    ctx.moveTo(to.x, to.y);
    ctx.lineTo(to.x - dir * 9, to.y - 5);
    ctx.lineTo(to.x - dir * 9, to.y + 5);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(from.x, from.y, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  // the points of a line being edited
  const ne = s.overlay.nodeEdit;
  if (ne && doc.elements[ne.id]?.type === "path") {
    const el = doc.elements[ne.id];
    const at = worldRect(doc, ne.id);
    const m = placementOf(el, at.x, at.y);
    const nodes = toAbs(el, at.x, at.y).map((n) => {
      // the points follow the turn of the shape
      const p = placed(m, n.x, n.y);
      const a = toScreen(s, p.x, p.y);
      const z = s.viewport.zoom;
      const i = placedVector(m, n.ix, n.iy);
      const o = placedVector(m, n.ox, n.oy);
      return { x: a.x, y: a.y, ix: i.x * z, iy: i.y * z, ox: o.x * z, oy: o.y * z };
    });
    nodes.forEach((n, i) => {
      const chosen = ne.selected.includes(i);
      if (chosen && (n.ox || n.oy || n.ix || n.iy)) {
        ctx.strokeStyle = COLORS.accent;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(n.x + n.ix, n.y + n.iy);
        ctx.lineTo(n.x, n.y);
        ctx.lineTo(n.x + n.ox, n.y + n.oy);
        ctx.stroke();
        for (const [hx, hy, on] of [[n.x + n.ix, n.y + n.iy, n.ix || n.iy], [n.x + n.ox, n.y + n.oy, n.ox || n.oy]] as const) {
          if (!on) continue;
          ctx.fillStyle = COLORS.white;
          ctx.strokeStyle = COLORS.accent;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(hx, hy, 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
      ctx.fillStyle = chosen ? COLORS.accent : COLORS.white;
      ctx.strokeStyle = COLORS.accent;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.rect(n.x - 4, n.y - 4, 8, 8);
      ctx.fill();
      ctx.stroke();
    });
  }

  // the line being drawn with the pen
  const pen = s.overlay.pen;
  if (pen && pen.nodes.length) {
    const nodes = pen.nodes.map((n) => {
      const a = toScreen(s, n.x, n.y);
      return { x: a.x, y: a.y, ix: n.ix * s.viewport.zoom, iy: n.iy * s.viewport.zoom, ox: n.ox * s.viewport.zoom, oy: n.oy * s.viewport.zoom };
    });
    ctx.strokeStyle = COLORS.accent;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    trace(ctx, nodes, false);
    ctx.stroke();
    if (pen.cursor) {
      // the next piece, from the last point to the pointer
      const last = nodes[nodes.length - 1];
      const c = toScreen(s, pen.cursor.x, pen.cursor.y);
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(last.x, last.y);
      if (last.ox || last.oy) ctx.bezierCurveTo(last.x + last.ox, last.y + last.oy, c.x, c.y, c.x, c.y);
      else ctx.lineTo(c.x, c.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    nodes.forEach((n, i) => {
      if (n.ox || n.oy) {
        ctx.strokeStyle = COLORS.accent;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(n.x + n.ix, n.y + n.iy);
        ctx.lineTo(n.x + n.ox, n.y + n.oy);
        ctx.stroke();
        for (const [hx, hy] of [[n.x + n.ix, n.y + n.iy], [n.x + n.ox, n.y + n.oy]]) {
          ctx.fillStyle = COLORS.accent;
          ctx.beginPath();
          ctx.arc(hx, hy, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.fillStyle = i === 0 && nodes.length >= 2 ? COLORS.accent : COLORS.white;
      ctx.strokeStyle = COLORS.accent;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.rect(n.x - 4, n.y - 4, 8, 8);
      ctx.fill();
      ctx.stroke();
    });
  }

  // draft shape
  // prototype connections, and the dot to drag a new one from
  drawLinks(ctx, s, doc, COLORS.accent);

  if (s.overlay.draft) {
    const r = screenRect(s, s.overlay.draft.rect);
    ctx.strokeStyle = COLORS.accent;
    ctx.lineWidth = 1.5;
    if (s.overlay.draft.type === "ellipse") {
      ctx.beginPath();
      ctx.ellipse(r.x + r.width / 2, r.y + r.height / 2, r.width / 2, r.height / 2, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.strokeRect(r.x, r.y, r.width, r.height);
    }
    pill(ctx, `${Math.round(s.overlay.draft.rect.width)} × ${Math.round(s.overlay.draft.rect.height)}`, r.x + r.width / 2, r.y + r.height + 10);
  }

  // marquee
  if (s.overlay.marquee) {
    const r = screenRect(s, s.overlay.marquee);
    ctx.fillStyle = COLORS.accentSoft;
    ctx.fillRect(r.x, r.y, r.width, r.height);
    ctx.strokeStyle = COLORS.accent;
    ctx.lineWidth = 1;
    ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.width, r.height);
  }

  // snapping guides
  ctx.strokeStyle = COLORS.guide;
  ctx.lineWidth = 1;
  for (const gx of s.overlay.guidesX) {
    const sx = Math.round(toScreen(s, gx, 0).x) + 0.5;
    ctx.beginPath();
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, h);
    ctx.stroke();
  }
  for (const gy of s.overlay.guidesY) {
    const sy = Math.round(toScreen(s, 0, gy).y) + 0.5;
    ctx.beginPath();
    ctx.moveTo(0, sy);
    ctx.lineTo(w, sy);
    ctx.stroke();
  }

  // measured gaps while something moves: a line across each space with its size
  for (const g of s.overlay.gaps) {
    const a = g.axis === "x" ? toScreen(s, g.from, g.at) : toScreen(s, g.at, g.from);
    const b = g.axis === "x" ? toScreen(s, g.to, g.at) : toScreen(s, g.at, g.to);
    ctx.strokeStyle = COLORS.gap;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(Math.round(a.x) + 0.5, Math.round(a.y) + 0.5);
    ctx.lineTo(Math.round(b.x) + 0.5, Math.round(b.y) + 0.5);
    const cap = 3;
    if (g.axis === "x") {
      ctx.moveTo(Math.round(a.x) + 0.5, a.y - cap);
      ctx.lineTo(Math.round(a.x) + 0.5, a.y + cap);
      ctx.moveTo(Math.round(b.x) + 0.5, b.y - cap);
      ctx.lineTo(Math.round(b.x) + 0.5, b.y + cap);
    } else {
      ctx.moveTo(a.x - cap, Math.round(a.y) + 0.5);
      ctx.lineTo(a.x + cap, Math.round(a.y) + 0.5);
      ctx.moveTo(b.x - cap, Math.round(b.y) + 0.5);
      ctx.lineTo(b.x + cap, Math.round(b.y) + 0.5);
    }
    ctx.stroke();
    tag(ctx, String(Math.round(g.to - g.from)), (a.x + b.x) / 2, (a.y + b.y) / 2 - (g.axis === "x" ? 16 : 0), COLORS.gap);
  }

  if (getLayout().rulers && !quiet) drawRulers(ctx, s, doc, w, h);

  // empty hint, but not while an AI is at work: the canvas is about to fill
  if (doc.rootIds.length === 0 && !s.overlay.draft && !s.aiWork && !quiet) {
    ctx.fillStyle = COLORS.muted;
    ctx.font = `500 14px ${FONT_STACK}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText("Press F, then drag to draw your first frame", w / 2, h / 2 - 8);
    ctx.font = `400 12px ${FONT_STACK}`;
    ctx.fillText("R rectangle   O ellipse   T text   V move   Space + drag to pan", w / 2, h / 2 + 14);
    ctx.textAlign = "left";
  }
}
