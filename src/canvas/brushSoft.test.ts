import { describe, expect, it } from "vitest";
import { dabAlpha, dabSpacing, strokeAlpha } from "./brush";

/** How covered a spot is at distance d beside a straight stroke, with dabs laid the way the brush lays them. */
function across(d: number, radius: number, softness: number) {
  const step = dabSpacing(radius * 2);
  let clear = 1;
  for (let x = -3 * radius; x <= 3 * radius; x += step) clear *= 1 - strokeAlpha(dabAlpha(Math.hypot(x, d), radius, softness));
  return 1 - clear;
}

describe("a soft brush stroke has a soft edge (#438)", () => {
  it("at Soft 100 the stroke fades from the middle out, the way one dab does", () => {
    expect(across(0, 50, 1)).toBeGreaterThan(0.9);
    expect(across(12.5, 50, 1)).toBeGreaterThan(0.7);
    // halfway out it is about half covered; before, it was 90% and the edge looked hard
    expect(across(25, 50, 1)).toBeGreaterThan(0.35);
    expect(across(25, 50, 1)).toBeLessThan(0.65);
    expect(across(37.5, 50, 1)).toBeLessThan(0.25);
  });

  it("a hard brush still covers fully right to its edge", () => {
    expect(across(45, 50, 0)).toBe(1);
    expect(across(0, 50, 0.5)).toBe(1);
  });

  it("leaves solid and empty alone", () => {
    expect(strokeAlpha(1)).toBe(1);
    expect(strokeAlpha(0)).toBe(0);
  });
});
