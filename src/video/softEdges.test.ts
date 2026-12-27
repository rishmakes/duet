import { describe, expect, it } from "vitest";
import { EDGE, softEdges } from "./audioClock";

describe("every cut fades for a few thousandths of a second, so it never clicks (#72)", () => {
  it("a sound comes in from silence and goes out to silence", () => {
    expect(softEdges([[0, 0.8]], 2)).toEqual([
      { at: 0, value: 0, ramp: false },
      { at: EDGE, value: 0.8, ramp: true },
      { at: 2 - EDGE, value: 0.8, ramp: false },
      { at: 2, value: 0, ramp: true },
    ]);
  });
  it("its own volume changes stay in the middle", () => {
    const edges = softEdges([[0, 1], [0.5, 0.5], [1, 0.2]], 1.5);
    expect(edges.map((e) => [e.at, e.value])).toEqual([[0, 0], [EDGE, 1], [0.5, 0.5], [1, 0.2], [1.5 - EDGE, 0.2], [1.5, 0]]);
  });
  it("a sound too short to soften is left as it is", () => {
    expect(softEdges([[0, 1]], 0.01)).toEqual([{ at: 0, value: 1, ramp: false }]);
  });
});
