import { describe, expect, it } from "vitest";
import { BLENDS } from "./types";

// the full set a designer knows from Photoshop and After Effects, on any layer (#133)
describe("blend modes", () => {
  it("has every blend from Photoshop and After Effects", () => {
    for (const b of ["multiply", "screen", "overlay", "soft-light", "hard-light", "color-dodge", "color-burn", "darken", "lighten", "difference", "exclusion", "hue", "saturation", "color", "luminosity"]) expect(BLENDS).toContain(b);
  });
});
