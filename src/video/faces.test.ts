import { describe, expect, it } from "vitest";
import { frameAt, middleAt, type Strip } from "./faces";

describe("the small pictures on a clip's bar", () => {
  it("shows the middle of a clip whose bar is narrower than one picture, not what is past its end", () => {
    // 5.25 seconds on a bar 20 wide, where a picture is 150 wide: it was the last picture, which was black
    const strip: Strip = { path: "", step: 1, count: 6, width: 84, height: 48 };
    expect(frameAt(strip, (middleAt(0, 150, 20) / 20) * 5.25)).toBe(2);
  });
  it("never asks for a moment past the end of the bar", () => {
    for (const wide of [20, 150, 151, 400]) for (let x = 0; x < wide; x += 150) expect(middleAt(x, 150, wide)).toBeLessThan(wide);
    expect(middleAt(150, 150, 400)).toBe(225);
  });
});
