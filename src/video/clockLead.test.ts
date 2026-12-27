import { describe, expect, it } from "vitest";
import { clockLead, nextLandBias } from "./clips";

describe("clockLead", () => {
  it("lets a clip on time or ahead set the clock", () => {
    expect(clockLead(52.5, 52.5)).toBe(52.5);
    expect(clockLead(52.8, 52.5)).toBe(52.8);
  });
  it("never lets a clip move the clock back", () => {
    expect(clockLead(52.46, 52.5)).toBe(52.5);
  });
  it("lets a late clip go, so the clock does not wait for it (the 52 s stall in day 041)", () => {
    expect(clockLead(52.2, 52.5)).toBeNull();
  });
  it("lets a clip far ahead go too", () => {
    expect(clockLead(54, 52.5)).toBeNull();
  });
});

describe("nextLandBias (#531)", () => {
  it("learns how far behind a jump lands, half from the last guess and half from what was seen", () => {
    expect(nextLandBias(0, -0.12)).toBeCloseTo(-0.06);
    expect(nextLandBias(-0.06, -0.1)).toBeCloseTo(-0.08);
  });
  it("never learns more than 0.25 s either way, under the 0.3 s that counts as far off, so an aimed jump is never sent again and again", () => {
    expect(nextLandBias(-0.25, -3)).toBe(-0.25);
    expect(nextLandBias(0.25, 2)).toBe(0.25);
  });
});
