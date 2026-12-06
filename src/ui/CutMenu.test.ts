import { describe, expect, it } from "vitest";
import { getCutMenu, toggleCutMenu } from "./CutMenu";
import { pickCut } from "./pickedCut";

const button = { getBoundingClientRect: () => ({ left: 0, right: 10, top: 0, bottom: 10, width: 10, height: 10 }) } as Element;

describe("the menu of a cut", () => {
  it("closes when its cut is let go, as when Delete takes the transition away (#238)", () => {
    pickCut("clip-b");
    toggleCutMenu("clip-b", button);
    expect(getCutMenu()).toBe("clip-b");
    pickCut(null);
    expect(getCutMenu()).toBeNull();
  });

  it("moves to another cut instead of opening a second one", () => {
    pickCut("clip-b");
    toggleCutMenu("clip-b", button);
    pickCut("clip-d");
    toggleCutMenu("clip-d", button);
    expect(getCutMenu()).toBe("clip-d");
    toggleCutMenu("clip-d", button);
    expect(getCutMenu()).toBeNull();
  });
});
