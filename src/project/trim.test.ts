import { expect, it } from "vitest";
import { insideBlack } from "./trim";

/** A black picture with a grey box in it. */
function picture(w: number, h: number, box: { x: number; y: number; width: number; height: number }, alpha = 255) {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const on = x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height;
      px.set(on ? [120, 120, 120, 255] : [0, 0, 0, alpha], (y * w + x) * 4);
    }
  return px;
}

// 2 Jan: a wide clip in a vertical video showed on the left with black strips, or mostly black when the bar was folded
it("cuts the strips above and below a wide clip, black or see-through", () => {
  const clip = { x: 0, y: 12, width: 20, height: 11 };
  expect(insideBlack(picture(20, 36, clip), 20, 36)).toEqual(clip);
  expect(insideBlack(picture(20, 36, clip, 0), 20, 36)).toEqual(clip);
});

it("cuts the strips at the sides of a tall clip", () => {
  const clip = { x: 12, y: 0, width: 11, height: 20 };
  expect(insideBlack(picture(36, 20, clip), 36, 20)).toEqual(clip);
});

it("keeps a picture that is full, all black, or almost all dark", () => {
  const whole = { x: 0, y: 0, width: 20, height: 36 };
  expect(insideBlack(picture(20, 36, whole), 20, 36)).toEqual(whole);
  expect(insideBlack(picture(20, 36, { x: 0, y: 0, width: 0, height: 0 }), 20, 36)).toEqual(whole);
  expect(insideBlack(picture(20, 36, { x: 4, y: 4, width: 2, height: 2 }), 20, 36)).toEqual(whole);
});
