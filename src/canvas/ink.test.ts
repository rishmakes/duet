import { describe, expect, it } from "vitest";
import { inkOn, lightness } from "./ink";

const fill = (r: number, g: number, b: number, a = 255, n = 50) => new Uint8ClampedArray(Array.from({ length: n }, () => [r, g, b, a]).flat());

describe("a new text's ink reads on what is under it (#431)", () => {
  it("black on white or a light picture, white on black or a dark one", () => {
    expect(inkOn(lightness(fill(255, 255, 255)))).toBe("#000000");
    expect(inkOn(lightness(fill(240, 220, 120)))).toBe("#000000");
    expect(inkOn(lightness(fill(0, 0, 0)))).toBe("#ffffff");
    expect(inkOn(lightness(fill(36, 73, 107)))).toBe("#ffffff");
  });
  it("leaves see-through pixels out, and says white when nothing shows", () => {
    const half = new Uint8ClampedArray([...fill(255, 255, 255, 255, 10), ...fill(0, 0, 0, 0, 40)]);
    expect(inkOn(lightness(half))).toBe("#000000");
    expect(lightness(fill(0, 0, 0, 0))).toBeNull();
    expect(inkOn(null)).toBe("#ffffff");
  });
});
