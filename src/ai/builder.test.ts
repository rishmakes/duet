import { describe, expect, it } from "vitest";
import { BUILDER_TOOLS, isBuilderTool, ON_SCREEN, lineText, pick, sampleDoc, summarizeDragTrace } from "./builder";
import { TOOLS } from "./tools";

const lines = [
  { kind: "button", name: "New" },
  { kind: "row", name: "Frame 1" },
  { kind: "thing", name: "Fold" },
  { kind: "row", name: "Group 1" },
  { kind: "thing", name: "Fold" },
  { kind: "text", name: "New here? Draw a frame." },
];

describe("builder tools", () => {
  it("picks the one thing with that exact name, whatever the capitals", () => {
    expect(pick(lines, "new")).toBe(0);
    expect(pick(lines, "Frame 1")).toBe(1);
  });

  it("falls back to a name that holds the words", () => {
    expect(pick(lines, "Group")).toBe(3);
  });

  it("never picks plain text", () => {
    expect(pick(lines, "Draw a frame")).toMatch(/Nothing on the screen/);
  });

  it("asks which one when several share a name, and takes nth", () => {
    expect(pick(lines, "Fold")).toMatch(/2 things.*lines 3, 5/);
    expect(pick(lines, "Fold", 2)).toBe(4);
    expect(pick(lines, "Fold", 3)).toMatch(/only 2/);
  });

  it("says so when no name is given", () => {
    expect(pick(lines, " ")).toMatch(/give n or name/);
  });

  it("writes a line with its number, marks and depth", () => {
    expect(lineText(4, { kind: "thing", name: "Fold", marks: ["fold-arrow", "folded"], depth: 1 })).toBe('  4 thing "Fold" [fold-arrow, folded]');
    expect(lineText(1, { kind: "button", name: "New", marks: [], depth: 0 })).toBe('1 button "New"');
  });

  it("starts a sample with a frame that holds a shape and a group, and a plain shape", () => {
    const doc = sampleDoc();
    expect(doc.rootIds).toEqual(["test-frame", "test-plain"]);
    expect(doc.elements["test-frame"].childIds).toContain("test-inner");
    expect(doc.elements["test-frame"].childIds).toContain("test-group");
    expect(doc.elements["test-group"].childIds).toEqual(["test-grouped"]);
  });

  it("keeps its names apart from the design tools", () => {
    for (const t of BUILDER_TOOLS) {
      expect(t.name.startsWith("dev_")).toBe(true);
      expect(TOOLS.some((d) => d.name === t.name)).toBe(false);
    }
    expect(isBuilderTool("dev_press")).toBe(true);
    expect(isBuilderTool("delete_elements")).toBe(false);
  });

  it("summarises steady drag traces with parked seam check (#499)", () => {
    const out = summarizeDragTrace(
      [
        { x: 100, y: 150, heights: [28, 80], track: 1 },
        { x: 110, y: 128, heights: [28, 80], track: 0, behind: -4 },
        { x: 110, y: 128, heights: [28, 80], track: 0, behind: 2 },
        { x: 110, y: 128, heights: [28, 80], track: 0 },
      ],
      128,
      3,
    );
    expect(out).toEqual({
      moves: 4,
      heightChanges: 0,
      trackChanges: 1,
      startHeights: [28, 80],
      endHeights: [28, 80],
      startTrack: 1,
      endTrack: 0,
      parkedOnSeam: true,
      mostBehind: 4,
    });
  });

  it("counts height and track flips and detects leaving the seam (#499)", () => {
    const out = summarizeDragTrace(
      [
        { x: 100, y: 128, heights: [28, 80], track: 1 },
        { x: 100, y: 128, heights: [80, 28], track: 0 },
        { x: 100, y: 128, heights: [28, 80], track: 1 },
        { x: 100, y: 140, heights: [28, 80], track: 1 },
      ],
      128,
      2,
    );
    expect(out.heightChanges).toBe(2);
    expect(out.trackChanges).toBe(2);
    expect(out.parkedOnSeam).toBe(false);
  });
});

describe("a check of a project is on screen (the creator watches it)", () => {
  it("leaves Home for tools that act in a project, not for reading or pressing Home itself", () => {
    for (const t of ["dev_video", "dev_drag_clip", "dev_drop_footage", "dev_drop_transition", "dev_drag"]) expect(ON_SCREEN.test(t)).toBe(true);
    for (const t of ["dev_press", "dev_read_interface", "dev_look_at_window", "dev_reload"]) expect(ON_SCREEN.test(t)).toBe(false);
  });
});
