import { describe, expect, it } from "vitest";
import { letGoInTimeline, roomUnder, rowAt } from "./timelineRoom";
import { getPickedCut, pickCut } from "./pickedCut";

const el = (cls: string, inside: string[] = []) => ({
  classList: { contains: (c: string) => cls.split(" ").includes(c) } as DOMTokenList,
  closest: ((sel: string) => (inside.includes(sel) ? {} : null)) as Element["closest"],
});

describe("empty room in the timeline", () => {
  it("below the tracks is room a box can start from (#159)", () => {
    expect(roomUnder(el("time-row time-fill"), false)).toBe("outside");
    expect(roomUnder(el("time-inner"), false)).toBe("outside");
    expect(roomUnder(el("time-lanes"), true)).toBe("outside");
    expect(roomUnder(el("time-name", [".track-add-row"]), false)).toBe("outside");
  });

  it("inside a track the lane answers for itself", () => {
    expect(roomUnder(el("time-lane"), false)).toBe("lane");
  });

  it("the ruler, a clip and a track's name are not room", () => {
    expect(roomUnder(el("time-lane", [".ruler"]), false)).toBeNull();
    expect(roomUnder(el("time-row ruler", [".ruler"]), false)).toBeNull();
    expect(roomUnder(el("time-span"), false)).toBeNull();
    expect(roomUnder(el("time-name"), false)).toBeNull();
  });
});

describe("a click on empty room", () => {
  it("lets go of a picked transition too, in Edit and in Motion (#238)", () => {
    pickCut("clip-b");
    letGoInTimeline("frame");
    expect(getPickedCut()).toBeNull();
  });
});

describe("rowAt (#499)", () => {
  // top row is tall (80px clip row), bottom row is short (28px title/still row)
  const spans = [
    { row: 0, top: 100, bottom: 180 },
    { row: 1, top: 180, bottom: 208 },
  ];

  it("finds the row containing pointerY, treating the seam as the lower row", () => {
    expect(rowAt(spans, 100)).toBe(0);
    expect(rowAt(spans, 179.9)).toBe(0);
    expect(rowAt(spans, 180)).toBe(1);
    expect(rowAt(spans, 207.9)).toBe(1);
  });

  it("returns null outside every row or when there are no rows", () => {
    expect(rowAt(spans, 99.9)).toBeNull();
    expect(rowAt(spans, 208)).toBeNull();
    expect(rowAt([], 150)).toBeNull();
  });

  it("keeps the same target at the 80px/28px seam because spans are frozen at drag start", () => {
    // even if a clip moving from row 0 to row 1 would have shrunk row 0 to 28px live,
    // repeated lookups against the start spans never flip back and forth
    expect(rowAt(spans, 150)).toBe(0);
    expect(rowAt(spans, 185)).toBe(1);
    expect(rowAt(spans, 185)).toBe(1);
  });
});
