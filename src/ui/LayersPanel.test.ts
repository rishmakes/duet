import { describe, expect, it } from "vitest";
import { runCommand } from "../commands";
import { emptyDoc } from "../document/types";
import { idsToUnfoldForSelection, rowsBetween, rowsInOrder, toggleFold, VIDEO_TABS, boardsPlace, leftTabs, shownTab } from "./LayersPanel";

function sampleDoc() {
  let doc = emptyDoc();
  // f1 holds g1 and r1
  doc = runCommand(doc, "create_element", { id: "f1", type: "frame", x: 0, y: 0, width: 300, height: 300 });
  doc = runCommand(doc, "create_element", { id: "r_inner", type: "rect", parentId: "f1", x: 10, y: 10, width: 20, height: 20 });
  doc = runCommand(doc, "create_element", { id: "r1", type: "rect", parentId: "f1", x: 50, y: 50, width: 40, height: 40 });
  doc = runCommand(doc, "group_elements", { ids: ["r_inner"], groupId: "g1" });
  // f2 is another root frame holding r2
  doc = runCommand(doc, "create_element", { id: "f2", type: "frame", x: 400, y: 0, width: 200, height: 200 });
  doc = runCommand(doc, "create_element", { id: "r2", type: "rect", parentId: "f2", x: 10, y: 10, width: 20, height: 20 });
  // root_rect is a plain shape on the page
  doc = runCommand(doc, "create_element", { id: "root_rect", type: "rect", x: 700, y: 0, width: 50, height: 50 });
  return doc;
}

describe("fold layers in the layers panel", () => {
  describe("which ids to unfold for a selection", () => {
    it("returns nothing when nothing is selected", () => {
      const doc = sampleDoc();
      expect(idsToUnfoldForSelection(doc, [])).toEqual(new Set());
    });

    it("returns nothing when only root elements are selected", () => {
      const doc = sampleDoc();
      expect(idsToUnfoldForSelection(doc, ["root_rect"])).toEqual(new Set());
      expect(idsToUnfoldForSelection(doc, ["f1", "f2"])).toEqual(new Set());
    });

    it("unfolds the parent frame when something inside it is selected", () => {
      const doc = sampleDoc();
      expect(idsToUnfoldForSelection(doc, ["r1"])).toEqual(new Set(["f1"]));
    });

    it("unfolds every parent above deeply nested elements", () => {
      const doc = sampleDoc();
      expect(idsToUnfoldForSelection(doc, ["r_inner"])).toEqual(new Set(["g1", "f1"]));
    });

    it("unfolds parents for multiple selected elements across frames", () => {
      const doc = sampleDoc();
      expect(idsToUnfoldForSelection(doc, ["r_inner", "r2"])).toEqual(new Set(["g1", "f1", "f2"]));
    });

    it("filters to only ids that are currently folded when a folded set is given", () => {
      const doc = sampleDoc();
      const folded = new Set(["f1", "f2"]); // g1 is not folded
      expect(idsToUnfoldForSelection(doc, ["r_inner"], folded)).toEqual(new Set(["f1"]));
    });

    it("ignores missing ids cleanly", () => {
      const doc = sampleDoc();
      expect(idsToUnfoldForSelection(doc, ["nonexistent"])).toEqual(new Set());
    });
  });

  describe("toggling fold on an element", () => {
    it("folds an open element and unfolds a folded element", () => {
      const doc = sampleDoc();
      const foldedOnce = toggleFold(new Set(), "f1", false, doc);
      expect(foldedOnce).toEqual(new Set(["f1"]));

      const unfolded = toggleFold(foldedOnce, "f1", false, doc);
      expect(unfolded).toEqual(new Set());
    });

    it("option click folds an element and everything inside it with children", () => {
      const doc = sampleDoc();
      // f1 contains g1 (group with children) and r1, r_inner (leaf shapes)
      const folded = toggleFold(new Set(), "f1", true, doc);
      expect(folded).toEqual(new Set(["f1", "g1"]));
    });

    it("option click unfolds an element and everything inside it", () => {
      const doc = sampleDoc();
      const allFolded = new Set(["f1", "g1"]);
      const unfolded = toggleFold(allFolded, "f1", true, doc);
      expect(unfolded).toEqual(new Set());
    });

    it("option click when only the outer frame is folded still clears all nested folds", () => {
      const doc = sampleDoc();
      const folded = new Set(["f1", "other_unrelated"]);
      const next = toggleFold(folded, "f1", true, doc);
      expect(next).toEqual(new Set(["other_unrelated"]));
    });
  });
});

describe("picking a range of layers", () => {
  it("lists rows front first, skipping what is folded", () => {
    const doc = sampleDoc();
    const all = rowsInOrder(doc, new Set());
    expect(all[0]).toBe("root_rect");
    expect(all).toContain("r_inner");
    expect(rowsInOrder(doc, new Set(["f1"]))).not.toContain("r1");
  });

  it("picks every row between two, in either direction", () => {
    const order = ["a", "b", "c", "d"];
    expect(rowsBetween(order, "b", "d")).toEqual(["b", "c", "d"]);
    expect(rowsBetween(order, "d", "b")).toEqual(["b", "c", "d"]);
    expect(rowsBetween(order, null, "c")).toEqual(["c"]);
  });
});

describe("the tabs in Video (#523)", () => {
  it("read Media, Layers, Library, Components, Words, Captions, as the creator asked (#523, #529)", () => {
    expect(VIDEO_TABS.map((t) => t.name)).toEqual(["Media", "Layers", "Library", "Components", "Words", "Captions"]);
    expect(leftTabs(false).map((t) => t.name)).toEqual(["Layers", "Library", "Components"]);
  });
  it("give every tab its own icon: the Library has books, Components the old Assets icon (#529)", () => {
    const icons = VIDEO_TABS.map((t) => t.icon);
    expect(new Set(icons).size).toBe(icons.length);
    expect(VIDEO_TABS.find((t) => t.name === "Library")?.icon).toBe("library");
    expect(VIDEO_TABS.find((t) => t.name === "Components")?.icon).toBe("assets");
  });
  it("call the ready-made things Library in every space, never Assets, which reads like your own files (#529)", () => {
    for (const video of [false, true]) {
      expect(leftTabs(video).map((t) => t.name)).toContain("Library");
      expect(leftTabs(video).map((t) => t.name)).not.toContain("Assets");
    }
  });
});

describe("where the boards sit (#524)", () => {
  it("on top in Design, below the scenes in Video", () => {
    expect(boardsPlace(false)).toBe("top");
    expect(boardsPlace(true)).toBe("bottom");
  });
});

describe("the folded strip and the panel share one tab list (#523)", () => {
  it("lists the same tabs in the same order, and shows Layers in Design when a Video tab was left open", () => {
    expect(leftTabs(true)).toBe(VIDEO_TABS);
    expect(shownTab("captions", false)).toBe("layers");
    expect(shownTab(null, true)).toBe("clips");
  });
});
