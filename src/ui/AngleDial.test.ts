import { describe, expect, it } from "vitest";
import { angleAt, wrapAngle } from "./AngleDial";

describe("the angle dial (#478)", () => {
  it("reads a point around the centre the way Duet draws angles: 0 right, 90 down", () => {
    expect(angleAt(0, 0, 10, 0)).toBe(0);
    expect(angleAt(0, 0, 0, 10)).toBe(90);
    expect(angleAt(0, 0, -10, 0)).toBe(180);
    expect(angleAt(0, 0, 0, -10)).toBe(270);
    expect(angleAt(0, 0, 10, 10)).toBe(45);
  });

  it("snaps to steps of 15 with Shift, and always stays from 0 to 359", () => {
    expect(angleAt(0, 0, 10, 4, true)).toBe(15);
    expect(angleAt(0, 0, 10, -0.5, true)).toBe(0);
    expect(wrapAngle(360)).toBe(0);
    expect(wrapAngle(-1)).toBe(359);
    expect(wrapAngle(725.4)).toBe(5);
  });
});
