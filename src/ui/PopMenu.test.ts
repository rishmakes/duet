import { describe, expect, it } from "vitest";
import { fit, placeMenu, tidy } from "./PopMenu";

describe("a menu stays inside the window (#513)", () => {
  it("opens after the point where it fits", () => {
    expect(fit(100, 200, 1000)).toBe(100);
  });
  it("opens before the point where it would run past the edge", () => {
    expect(fit(900, 200, 1000)).toBe(700);
  });
  it("never goes past the far edge, even from a point outside the window", () => {
    expect(fit(1200, 200, 1000)).toBe(792);
  });
  it("never goes past the near edge when it is bigger than the room before the point", () => {
    expect(fit(150, 300, 400)).toBe(8);
  });
  it("opens upward near the bottom, as the keyframe menu needed", () => {
    expect(placeMenu(1100, 1300, 420, 900, 1950, 1440)).toEqual({ left: 1100, top: 1300 - 900, maxHeight: 1424 });
  });
  it("scrolls instead of running off when taller than the window", () => {
    const p = placeMenu(100, 500, 220, 2000, 1000, 800);
    expect(p).toEqual({ left: 100, top: 8, maxHeight: 784 });
  });
});

describe("lines in a menu", () => {
  const item = (label: string) => ({ label, run: () => {} });
  it("only stand between items", () => {
    const out = tidy(["line", item("a"), "line", "line", item("b"), "line"]);
    expect(out.map((e) => (e === "line" ? "-" : "label" in e ? e.label : "?"))).toEqual(["a", "-", "b"]);
  });
});
