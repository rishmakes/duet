import { describe, expect, it } from "vitest";
import { seeThroughScene } from "./render";
import type { El } from "../document/types";

const scene = (fill: string | null, more: Partial<El> = {}) => ({ type: "frame", parentId: null, duration: 5, fill, ...more }) as unknown as El;

// a nested scene is clear, and on the canvas it looked like nothing was there; its swatch in Scene settings already showed checks (#52)
describe("a see-through scene on the canvas", () => {
  it("gets a checkerboard when its background is clear or partly clear", () => {
    expect(seeThroughScene(scene("#00000000"))).toBe(true);
    expect(seeThroughScene(scene("#ff000080"))).toBe(true);
    expect(seeThroughScene(scene(null))).toBe(true);
  });
  it("not when it has a solid background, or is a still frame or a frame inside one", () => {
    expect(seeThroughScene(scene("#1b2a3a"))).toBe(false);
    expect(seeThroughScene(scene("#00000000", { duration: 0 }))).toBe(false);
    expect(seeThroughScene(scene("#00000000", { parentId: "f" }))).toBe(false);
  });
});
