import { getState } from "../state/store";

type Box = { x: number; y: number; width: number; height: number };

const linear = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

/** How light what is drawn looks, 0 black to 1 white, from canvas bytes (RGBA); see-through pixels are left out. Null when nothing shows. */
export function lightness(px: Uint8ClampedArray): number | null {
  const step = Math.max(1, Math.floor(px.length / 4 / 4000)) * 4; // a few thousand points are plenty
  let sum = 0;
  let n = 0;
  for (let i = 0; i < px.length; i += step) {
    if (px[i + 3] < 128) continue;
    sum += 0.2126 * linear(px[i]) + 0.7152 * linear(px[i + 1]) + 0.0722 * linear(px[i + 2]);
    n++;
  }
  return n ? sum / n : null;
}

/** White or black, whichever stands out more on that lightness: the contrast rule for reading text (#431). */
export const inkOn = (light: number | null) => (light !== null && light > 0.179 ? "#000000" : "#ffffff");

/**
 * The ink a new text needs to read on what the canvas shows under a box, in design units (#431).
 * It reads the picture already drawn, so every layer, blend and effect counts. White when it cannot tell.
 */
export function inkUnder(box: Box): string {
  const c = document.querySelector<HTMLCanvasElement>("canvas[data-canvas='design']");
  if (!c || !c.clientWidth) return inkOn(null);
  const { zoom, x, y } = getState().viewport;
  const k = c.width / c.clientWidth;
  const left = Math.max(0, Math.floor((box.x * zoom + x) * k));
  const top = Math.max(0, Math.floor((box.y * zoom + y) * k));
  const right = Math.min(c.width, Math.ceil(((box.x + box.width) * zoom + x) * k));
  const bottom = Math.min(c.height, Math.ceil(((box.y + box.height) * zoom + y) * k));
  if (right - left < 1 || bottom - top < 1) return inkOn(null);
  try {
    return inkOn(lightness(c.getContext("2d")!.getImageData(left, top, right - left, bottom - top).data));
  } catch {
    return inkOn(null); // a canvas that cannot be read
  }
}
