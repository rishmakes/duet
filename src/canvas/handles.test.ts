import { describe, expect, it } from "vitest";
import { crossedOver } from "./handles";

const box = { x: 0, y: 0, width: 100, height: 60 };

describe("a handle pulled past the other side (#284)", () => {
  it("crosses over only once it passes the opposite side", () => {
    expect(crossedOver(box, "e", -90, 0)).toEqual({ x: false, y: false });
    expect(crossedOver(box, "e", -130, 0)).toEqual({ x: true, y: false });
    expect(crossedOver(box, "w", 130, 0)).toEqual({ x: true, y: false });
    expect(crossedOver(box, "n", 0, 70)).toEqual({ x: false, y: true });
    expect(crossedOver(box, "se", -130, -70)).toEqual({ x: true, y: true });
  });

  it("from the middle with Option, half as far is enough", () => {
    expect(crossedOver(box, "e", -60, 0, true)).toEqual({ x: true, y: false });
    expect(crossedOver(box, "e", -40, 0, true)).toEqual({ x: false, y: false });
  });
});
