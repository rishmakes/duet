import { describe, expect, it } from "vitest";

/** Every .tsx file's words, read by Vite. */
const sources = import.meta.glob<string>("/src/**/*.tsx", { query: "?raw", import: "default", eager: true });

describe("components handed in as props", () => {
  // #507: the Skin sliders were handed in as `Slider={({ k }) => <Slider ... />}`, a new component on every
  // redraw, so React swapped the slider mid-drag, the let-go never landed and the value went back.
  it("are never made fresh inside a prop", () => {
    const inline = /\b[A-Z]\w*=\{\s*\(\{[^}]*\}\)\s*=>/;
    expect(Object.keys(sources).length).toBeGreaterThan(50);
    expect(Object.keys(sources).filter((f) => inline.test(sources[f]))).toEqual([]);
  });
});
