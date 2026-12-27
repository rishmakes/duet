import { describe, expect, it } from "vitest";
import { fitLabel } from "./render";

// every letter 6 wide, "…" too
const w = (t: string) => [...t].length * 6;

describe("screen names zoomed out (#464, #244)", () => {
  it("keeps a name that fits", () => expect(fitLabel("Home", 100, w)).toBe("Home"));
  it("cuts a long name short with … to fit over its screen", () => {
    const shown = fitLabel("Checkout screen", 48, w);
    expect(shown).toBe("Checkou…");
    expect(w(shown)).toBeLessThanOrEqual(48);
  });
  it("leaves no space before the …", () => expect(fitLabel("My home page", 24, w)).toBe("My…"));
  it("shows nothing when not even a letter fits", () => expect(fitLabel("Home", 8, w)).toBe(""));
});
