import { describe, expect, it } from "vitest";
import { halvings } from "./smallCopy";

describe("small copies of big pictures (#502)", () => {
  it("halves as often as the picture stays at least as big as it is drawn", () => {
    expect(halvings(1024, 1024, 80, 80)).toBe(3); // 128 is the smallest copy still over 80
    expect(halvings(1024, 768, 300, 300)).toBe(1); // 512 by 384
    expect(halvings(1024, 1024, 600, 600)).toBe(0); // drawn more than half size: the file itself
    expect(halvings(4000, 1000, 100, 100)).toBe(3); // the short side decides: 1000 halved 3 times is 125
  });
});
