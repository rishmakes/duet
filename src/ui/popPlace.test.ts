import { describe, expect, it } from "vitest";
import { popPlace } from "./popPlace";

describe("the boxes that open from the bar under the timeline (#535)", () => {
  it("sit over their button, a little above it", () => {
    expect(popPlace({ left: 300, top: 900 }, 1600, 1000)).toEqual({ left: 300, bottom: 106 });
  });
  it("stay inside the window at its right edge", () => {
    expect(popPlace({ left: 1500, top: 900 }, 1600, 1000).left).toBe(1600 - 320 - 8);
  });
  it("are all drawn by ActPop, outside the row that scrolls, never inside it", () => {
    // a box written inline in the bar is cut off by the row's sideways scroll: the bug came back this way
    const files = import.meta.glob<string>("./{TimeStrip,Transcribe,AutoCaptions}.tsx", { query: "?raw", import: "default", eager: true });
    expect(Object.keys(files)).toHaveLength(3);
    for (const source of Object.values(files)) expect(source).not.toMatch(/className="export-pop[^"]*act-pop/);
  });
});
