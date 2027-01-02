/** How dark a pixel still counts as plain black. Real footage in the dark is noisier than this. */
const BLACK = 8;

/**
 * The part of a picture inside its plain black or see-through edges, such as the strips above and below a wide clip
 * in a vertical video. The whole picture when next to nothing would be left, as in a shot that is almost all dark.
 */
export function insideBlack(rgba: ArrayLike<number>, width: number, height: number) {
  const seen = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    return rgba[i + 3] > BLACK && Math.max(rgba[i], rgba[i + 1], rgba[i + 2]) > BLACK;
  };
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (seen(x, y)) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = y;
      }
  const box = { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
  return box.width < width / 5 || box.height < height / 5 ? { x: 0, y: 0, width, height } : box;
}
