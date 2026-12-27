/**
 * Smaller copies of big pictures, for drawing them small (#502). Shrinking a 1024 pixel picture to 80 pixels on
 * every repaint was most of a heavy canvas's redraw time (about 340 ms for 12 pictures, 20 Dec). A picture is
 * halved step by step, once, and the smallest copy still at least as big as it is drawn is used: as sharp, far less work.
 * Only picture files get copies: they never change in place. Painted and coloured pictures are drawn as they are.
 */

/** How many times a picture `sw` by `sh` can be halved and still be at least `tw` by `th`. */
export function halvings(sw: number, sh: number, tw: number, th: number): number {
  let n = 0;
  while (n < 10 && sw / 2 ** (n + 1) >= tw && sh / 2 ** (n + 1) >= th) n++;
  return n;
}

const copies = new WeakMap<HTMLImageElement, HTMLCanvasElement[]>();

/** The picture to draw at `tw` by `th` device pixels: a kept smaller copy when the file is at least twice as big, else the picture itself. */
export function smallCopy(src: CanvasImageSource, tw: number, th: number): CanvasImageSource {
  if (typeof HTMLImageElement === "undefined" || !(src instanceof HTMLImageElement) || !src.complete || !src.naturalWidth) return src;
  const n = halvings(src.naturalWidth, src.naturalHeight, Math.max(1, tw), Math.max(1, th));
  if (n < 1) return src;
  let levels = copies.get(src);
  if (!levels) copies.set(src, (levels = []));
  // levels[i] is the picture halved i + 1 times, each made from the one before so it stays smooth
  for (let i = 0; i < n; i++) {
    if (levels[i]) continue;
    const from: CanvasImageSource = i === 0 ? src : levels[i - 1];
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(src.naturalWidth / 2 ** (i + 1)));
    c.height = Math.max(1, Math.round(src.naturalHeight / 2 ** (i + 1)));
    const g = c.getContext("2d");
    if (!g) return src;
    g.imageSmoothingQuality = "high";
    g.drawImage(from, 0, 0, c.width, c.height);
    levels[i] = c;
  }
  return levels[n - 1];
}
