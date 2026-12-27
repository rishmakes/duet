import type { El } from "./types";
import { toAbs, trace } from "./path";

/**
 * Trim Paths (#527): an outline drawn only from one point along it to another, so a line can draw itself on.
 * Start and end are percent of the way round the outline, and offset slides both along it, wrapping round,
 * as in After Effects. With Trim off, or 0 to 100, the whole outline is drawn.
 */
export const TRIM = { start: 0, end: 100, offset: 0 };

/** How long a shape's outline is, in pixels, the way it is stroked. */
export function outlineLength(el: Pick<El, "type" | "width" | "height" | "radius" | "nodes" | "closed">): number {
  const w = Math.max(0, el.width);
  const h = Math.max(0, el.height);
  if (el.type === "ellipse") {
    // Ramanujan's close guess for the length round an ellipse
    const a = w / 2;
    const b = h / 2;
    return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
  }
  if (el.type === "path") {
    let length = 0;
    let at = { x: 0, y: 0 };
    let first = at;
    const to = (x: number, y: number) => {
      length += Math.hypot(x - at.x, y - at.y);
      at = { x, y };
    };
    trace(
      {
        moveTo: (x, y) => (at = first = { x, y }),
        lineTo: to,
        bezierCurveTo: (ax, ay, bx, by, x, y) => {
          // a curve measured as 24 short straight steps: close enough for a dash
          const p0 = at;
          for (let i = 1; i <= 24; i++) {
            const t = i / 24;
            const u = 1 - t;
            to(u * u * u * p0.x + 3 * u * u * t * ax + 3 * u * t * t * bx + t * t * t * x, u * u * u * p0.y + 3 * u * u * t * ay + 3 * u * t * t * by + t * t * t * y);
          }
        },
        closePath: () => to(first.x, first.y),
      },
      toAbs(el as El, 0, 0),
      !!el.closed,
    );
    return length;
  }
  const r = Math.max(0, Math.min(el.radius || 0, w / 2, h / 2));
  return 2 * (w + h) - 8 * r + 2 * Math.PI * r;
}

/**
 * The dash that draws only the trimmed part of an outline `length` long: give it to setLineDash and
 * lineDashOffset, or to stroke-dasharray and stroke-dashoffset. Null when the whole outline shows.
 */
export function trimDash(el: Pick<El, "trim" | "trimStart" | "trimEnd" | "trimOffset">, length: number): { dash: [number, number]; offset: number } | null {
  if (!el.trim || length <= 0) return null;
  const clamp = (v: number) => Math.min(100, Math.max(0, Number.isFinite(v) ? v : 0));
  const from0 = el.trimStart ?? TRIM.start;
  const to0 = el.trimEnd ?? TRIM.end;
  const s = clamp(Math.min(from0, to0)) / 100;
  const e = clamp(Math.max(from0, to0)) / 100;
  const shown = (e - s) * length;
  if (shown >= length - 1e-6) return null;
  if (shown <= 1e-6) return { dash: [0, length + 1], offset: 0 };
  const from = ((((s + (el.trimOffset || 0) / 100) % 1) + 1) % 1) * length;
  return { dash: [shown, length - shown], offset: -from };
}
