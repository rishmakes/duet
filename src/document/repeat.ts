import { anchorOf, placement } from "./geometry";
import type { Placement } from "./geometry";
import type { El } from "./types";

/**
 * Copies (#528): a shape or group drawn again and again, each copy moved, turned, grown and faded a step
 * further than the one before, like After Effects' repeater. repeat is how many there are in all (off when
 * left out or below 2); the step is repeatX and repeatY in pixels, repeatTurn in degrees and repeatScale in
 * percent, turned and grown around the anchor point. repeatFade is how much the last copy has faded, in percent.
 */
export const MOST_COPIES = 200;

export const copyCount = (el: Pick<El, "repeat">): number => {
  const n = Math.round(el.repeat ?? 1);
  return Number.isFinite(n) ? Math.min(MOST_COPIES, Math.max(1, n)) : 1;
};

/** The settings a thing gets when Copies is turned on: three in a row with a small gap. */
export const copiesOn = (el: Pick<El, "width">) => ({ repeat: 3, repeatX: Math.round(el.width + 20), repeatY: 0, repeatTurn: 0, repeatScale: 100, repeatFade: 0 });
export const COPIES_OFF = { repeat: undefined, repeatX: undefined, repeatY: undefined, repeatTurn: undefined, repeatScale: undefined, repeatFade: undefined };

const then = (m: Placement, n: Placement): Placement => ({
  a: m.a * n.a + m.c * n.b,
  b: m.b * n.a + m.d * n.b,
  c: m.a * n.c + m.c * n.d,
  d: m.b * n.c + m.d * n.d,
  e: m.a * n.e + m.c * n.f + m.e,
  f: m.b * n.e + m.d * n.f + m.f,
});

/**
 * Where each copy goes and how solid it is, the first being the thing itself. x and y are where its box sits
 * in the same space the matrix is applied in. Read by the canvas and by SVG export alike.
 */
export function copyPlaces(el: El, x: number, y: number): { m: Placement; alpha: number }[] {
  const n = copyCount(el);
  const same: Placement = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  if (n < 2) return [{ m: same, alpha: 1 }];
  const s = (el.repeatScale ?? 100) / 100;
  const turnGrow = placement({ x, y, width: el.width, height: el.height }, el.repeatTurn ?? 0, anchorOf(el), { x: s, y: s });
  const step = then({ ...same, e: el.repeatX ?? 0, f: el.repeatY ?? 0 }, turnGrow);
  const fade = Math.min(100, Math.max(0, el.repeatFade ?? 0)) / 100;
  const out: { m: Placement; alpha: number }[] = [];
  let m = same;
  for (let i = 0; i < n; i++) {
    out.push({ m, alpha: 1 - (fade * i) / (n - 1) });
    m = then(m, step);
  }
  return out;
}
