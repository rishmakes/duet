import { describe, expect, it } from "vitest";
import { handLines, whoseStep } from "./hands";
import type { Hand } from "./hands";

const hand = (at: number, who: Hand["who"]): Hand => ({ at, who, kind: "press", what: "Done" });

// the designer clicked in Duet dev while an agent checked it, and the agent could not tell: history said "you" for both (#52)
describe("whose hand made a step", () => {
  it("is the hand of the press just before it", () => {
    const list = [hand(1000, "designer"), hand(5000, "test tool")];
    expect(whoseStep(1500, list)).toBe("designer");
    expect(whoseStep(5200, list)).toBe("test tool");
  });
  it("is nobody's when no press came close before it", () => {
    expect(whoseStep(9000, [hand(1000, "designer")])).toBe(null);
    expect(whoseStep(500, [hand(1000, "designer")])).toBe(null);
  });
  it("reads as lines that mark the designer's own hand", () => {
    expect(handLines([hand(0, "designer")])).toMatch(/DESIGNER {2}press: Done$/);
    expect(handLines([])).toBe("No presses since then.");
  });
});
