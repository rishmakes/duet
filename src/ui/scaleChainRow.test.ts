import { describe, expect, it } from "vitest";
import tsx from "./TimeStrip.tsx?raw";

// Scale's chain after X and Y pushed them out of line with the other rows' numbers (#519)
describe("Scale's row in the timeline", () => {
  it("puts the chain before X and Y", () => {
    expect(tsx).toMatch(/className="time-vals"[^>]*>\s*\{\/\*[^*]*\*\/\}\s*\{g\.name === "Scale" && <ScaleChain \/>\}\s*\{\(g\.props/);
  });
});
