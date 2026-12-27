import { describe, expect, it } from "vitest";
import { CUT_MOVES } from "../document/types";
import { CUT_MOVE_NAMES, CUT_MOVE_WORDS, familyOf } from "../document/moves";
import { finds } from "./library";

const found = (q: string) => CUT_MOVES.filter((k) => finds(q, CUT_MOVE_NAMES[k], familyOf(k), ...CUT_MOVE_WORDS[k]));

describe("the Library finds transitions by name, family or a common word (#477)", () => {
  it("black finds Dip to Black; zoom finds every zoom", () => {
    expect(found("black")).toEqual(["dip-black"]);
    expect(found("zoom")).toEqual(expect.arrayContaining(["zoom-in", "zoom-out", "crash-zoom", "lens-warp"]));
  });
  it("a word for what it does: fade finds the dissolves, swipe finds the whip pan", () => {
    expect(found("fade")).toEqual(expect.arrayContaining(["dissolve", "dip-black", "luma-fade"]));
    expect(found("swipe")).toContain("whip-pan");
  });
  it("a family name finds its transitions", () => {
    expect(found("glitches")).toEqual(expect.arrayContaining(["glitch", "static", "melt", "wave-warp"]));
  });
  it("every transition has words and a family", () => {
    for (const k of CUT_MOVES) {
      expect(CUT_MOVE_WORDS[k].length).toBeGreaterThan(0);
      expect(familyOf(k)).not.toBe("");
    }
  });
});
