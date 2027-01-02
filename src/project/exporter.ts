import { sceneOf } from "../document/time";
import { drawElement } from "../canvas/render";
import { boundsOf, topLevelOnly } from "../document/geometry";
import type { Doc } from "../document/types";
import { makePdf } from "./pdf";
import { insideBlack } from "./trim";

/** Every screen on the page: the frames and copies at the top. */
export const screensOf = (doc: Doc): string[] => doc.rootIds.filter((i) => doc.elements[i]?.type === "frame" || doc.elements[i]?.type === "instance");

/** What would be exported: the selection, or every screen when nothing is selected. */
export function exportTargets(doc: Doc, selection: string[]): string[] {
  const picked = pickedTargets(doc, selection);
  return picked.length ? picked : screensOf(doc);
}

/** Only what is picked on the canvas, each thing once (not things inside a picked frame). Nothing picked is nothing. */
export const pickedTargets = (doc: Doc, selection: string[]): string[] => topLevelOnly(doc, selection.filter((i) => doc.elements[i]));

/**
 * The scene the menu makes a video of: the scene everything picked belongs to (the scene itself or things in it).
 * When nothing is picked and an open scene is given (Video mode), uses that open scene.
 */
export function videoTarget(doc: Doc, selection: string[], openScene: string | null = null): string | null {
  const picked = pickedTargets(doc, selection);
  if (!picked.length) return openScene && sceneOf(doc, openScene)?.id === openScene ? openScene : null;
  const scenes = new Set(picked.map((id) => sceneOf(doc, id)?.id ?? ""));
  const [only] = [...scenes];
  return scenes.size === 1 && only ? only : null;
}

/** The screens on every board, board by board, the open one with its own things. A file with one canvas is one group with no name. */
export function screensByBoard(doc: Doc): { id: string; name: string; open: boolean; screens: string[] }[] {
  const isScreen = (i: string) => doc.elements[i]?.type === "frame" || doc.elements[i]?.type === "instance";
  if (!doc.boards?.length) return [{ id: "", name: "", open: true, screens: screensOf(doc) }];
  return doc.boards.map((b) => {
    const open = b.id === (doc.board ?? doc.boards?.[0].id);
    return { id: b.id, name: b.name, open, screens: (open ? doc.rootIds : (b.rootIds ?? [])).filter(isScreen) };
  });
}

/** Draw one element to a PNG at the given scale. Returns base64 text. */
export function renderPng(doc: Doc, id: string, scale: number): string {
  return drawPicture(doc, id, scale, "image/png").data;
}

/** The same without plain black edges, for a small picture that fills its box. */
export function renderPngTrimmed(doc: Doc, id: string, scale: number): string {
  const { canvas } = drawOn(doc, id, scale, "image/png");
  const keep = insideBlack(canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
  const cut = document.createElement("canvas");
  cut.width = keep.width;
  cut.height = keep.height;
  cut.getContext("2d")!.drawImage(canvas, -keep.x, -keep.y);
  return cut.toDataURL("image/png").split(",")[1];
}

export function drawPicture(doc: Doc, id: string, scale: number, kind: "image/png" | "image/jpeg") {
  const { canvas, box } = drawOn(doc, id, scale, kind);
  return { data: canvas.toDataURL(kind, 0.92).split(",")[1], box, pixelWidth: canvas.width, pixelHeight: canvas.height };
}

function drawOn(doc: Doc, id: string, scale: number, kind: "image/png" | "image/jpeg") {
  const el = doc.elements[id];
  // a turned thing needs a picture big enough to hold all of it
  const box = boundsOf(el, { x: 0, y: 0, width: el.width, height: el.height });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(box.width * scale));
  canvas.height = Math.max(1, Math.round(box.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not draw the picture.");
  if (kind === "image/jpeg") {
    // a JPEG has no see-through, so see-through parts print as white paper
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.scale(scale, scale);
  drawElement(ctx, doc, { ...el, x: 0 - box.x, y: 0 - box.y }, 0, 0);
  return { canvas, box };
}

const fromBase64 = (b: string) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Every exported thing as one page of a PDF, drawn sharp at 3x. Returns base64 text. */
export function renderPdf(doc: Doc, ids: string[]): string {
  const pages = ids.map((id) => {
    const p = drawPicture(doc, id, 3, "image/jpeg");
    return { width: p.box.width, height: p.box.height, jpeg: fromBase64(p.data), pixelWidth: p.pixelWidth, pixelHeight: p.pixelHeight };
  });
  return toBase64(makePdf(pages));
}

export const safe = (name: string) => name.replace(/[\\/:*?"<>|]+/g, "-").trim() || "Untitled";

/** Names that never collide, like "Home", "Home 2". */
export function uniqueNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((n) => {
    const k = safe(n);
    const c = (seen.get(k) ?? 0) + 1;
    seen.set(k, c);
    return c === 1 ? k : `${k} ${c}`;
  });
}
