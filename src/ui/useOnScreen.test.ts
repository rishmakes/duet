import { describe, expect, it } from "vitest";
import { fit } from "./useOnScreen";

describe("a menu stays inside the window", () => {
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
});
