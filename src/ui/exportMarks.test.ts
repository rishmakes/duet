import { describe, expect, it } from "vitest";
import { screensFrom } from "../project/designExport";
import { sceneFrom } from "../video/scene";

// The Export menu finds its own export by this mark, not by name: a video of "Day 51" running while the
// same frame is open in Design showed as Design's own export.
describe("an export's mark", () => {
  it("tells a video of a scene from pictures of the same frame", () => {
    expect(sceneFrom("frame-1")).not.toBe(screensFrom(["frame-1"]));
  });
  it("tells one set of screens from another", () => {
    expect(screensFrom(["a", "b"])).not.toBe(screensFrom(["a"]));
  });
});
