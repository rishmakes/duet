import { describe, expect, it } from "vitest";
import type { El, Track } from "../document/types";
import type { TrackRow } from "../document/tracks";
import { freezeDragRows, keepsGap, layerIndexFor, letGoInTimeline, onLetGoInTimeline, roomUnder, rowAt, edgeStep } from "./timelineRoom";
import type { DragRowSnap } from "./timelineRoom";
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
  it("a click anywhere but the gap, its menu or Close gap lets go of a picked gap: it stayed after a click in Assets (#525)", () => {
    const on = (sel: string) => ({ closest: ((q: string) => (q.split(", ").includes(sel) ? {} : null)) as Element["closest"] });
    expect(keepsGap(on(".time-gap"))).toBe(true);
    expect(keepsGap(on(".ctx"))).toBe(true);
    expect(keepsGap(on("[data-name='act-close-gap']"))).toBe(true);
    expect(keepsGap(on(".asset-tiles"))).toBe(false);
    expect(keepsGap(null)).toBe(false);
  });
  it("lets go of a picked gap too: it stayed striped after a click on blank room (#525)", () => {
    let gone = false;
    const stop = onLetGoInTimeline(() => (gone = true));
    letGoInTimeline("frame");
    stop();
    expect(gone).toBe(true);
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

  it("past the top or bottom track it stays on that track, so a clip never jumps back (#499)", () => {
    expect(rowAt(spans, 99.9)).toBe(0);
    expect(rowAt(spans, -500)).toBe(0);
    expect(rowAt(spans, 208)).toBe(1);
    expect(rowAt(spans, 900)).toBe(1);
  });

  it("returns null only when there are no rows", () => {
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

describe("freezeDragRows (#499)", () => {
  const item = (id: string, track?: string): El => ({ id, name: id, track }) as El;
  const track = (id: string, name: string): Track => ({ id, name });
  const row = (index: number, name: string, t: Track | null, items: El[]): TrackRow => ({ index, name, track: t, items });
  const snap: DragRowSnap[] = [
    { key: "row-0", height: 65, name: "Titles 1" },
    { key: "row-1", height: 65, name: "Titles 2" },
    { key: "row-2", height: 80, name: "Clips 1" },
  ];

  it("keeps frozen keys, count and heights when unsaved rows become saved tracks", () => {
    const t0 = track("track-0", "Titles 1");
    const t1 = track("track-1", "Titles 2");
    const t2 = track("track-2", "Clips 1");
    const group = item("group", "track-0");
    const rect = item("rect", "track-1");
    const clip = item("clip", "track-1");
    const live = [row(0, "Titles 1", t0, [group]), row(1, "Titles 2", t1, [clip, rect]), row(2, "Clips 1", t2, [])];

    const out = freezeDragRows(snap, live, [t0, t1, t2], [clip, rect, group]);

    expect(out.map((r) => ({ key: r.key, height: r.height, name: r.name }))).toEqual(snap);
    expect(out.map((r) => r.items.map((el) => el.id))).toEqual([["group"], ["clip", "rect"], []]);
    expect(out.map((r) => r.saved)).toEqual([t0, t1, t2]);
  });

  it("suppresses a temporary evicted phantom row from trackRows() and keeps the clip on its saved row", () => {
    const t0 = track("track-0", "Titles 1");
    const t1 = track("track-1", "Titles 2");
    const t2 = track("track-2", "Clips 1");
    const group = item("group", "track-0");
    const rect = item("rect", "track-1");
    const clip = item("clip", "track-2");
    // trackRows() evicted clip and spliced a phantom row-0 at index 0
    const liveWithPhantom = [
      row(0, "Track 4", null, [clip]),
      row(1, "Titles 1", t0, [group]),
      row(2, "Titles 2", t1, [rect]),
      row(3, "Clips 1", t2, []),
    ];

    const out = freezeDragRows(snap, liveWithPhantom, [t0, t1, t2], [clip, rect, group]);

    expect(out).toHaveLength(3);
    expect(out.map((r) => r.key)).toEqual(["row-0", "row-1", "row-2"]);
    expect(out.map((r) => r.height)).toEqual([65, 65, 80]);
    expect(out.map((r) => r.items.map((el) => el.id))).toEqual([["group"], ["rect"], ["clip"]]);
  });

  it("keeps an emptied row alive at its frozen index and height", () => {
    const t0 = track("track-0", "Titles 1");
    const t1 = track("track-1", "Titles 2");
    const t2 = track("track-2", "Clips 1");
    const group = item("group", "track-0");
    const clip = item("clip", "track-1");
    const live = [row(0, "Titles 1", t0, [group]), row(1, "Titles 2", t1, [clip]), row(2, "Clips 1", t2, [])];

    const out = freezeDragRows(snap, live, [t0, t1, t2], [clip, group]);

    expect(out).toHaveLength(3);
    expect(out[2]).toMatchObject({ key: "row-2", height: 80, name: "Clips 1", items: [], saved: t2 });
  });

  it("falls back to index mapping and pads/clamps to snap length when savedTracks is missing or mismatched", () => {
    const group = item("group");
    const rect = item("rect");
    const liveShort = [row(0, "Titles 1", null, [group]), row(1, "Titles 2", null, [rect])];

    const noSaved = freezeDragRows(snap, liveShort, undefined, [rect, group]);
    expect(noSaved).toHaveLength(3);
    expect(noSaved.map((r) => r.height)).toEqual([65, 65, 80]);
    expect(noSaved.map((r) => r.items.map((el) => el.id))).toEqual([["group"], ["rect"], []]);
    expect(noSaved.map((r) => r.saved)).toEqual([null, null, null]);

    const t0 = track("track-0", "Titles 1");
    const t1 = track("track-1", "Titles 2");
    const clip = item("clip");
    const liveLong = [
      row(0, "Titles 1", t0, [group]),
      row(1, "Titles 2", t1, [rect]),
      row(2, "Clips 1", null, [clip]),
      row(3, "Extra", null, [item("extra")]),
    ];

    const mismatched = freezeDragRows(snap, liveLong, [t0, t1], [clip, rect, group]);
    expect(mismatched).toHaveLength(3);
    expect(mismatched.map((r) => r.key)).toEqual(["row-0", "row-1", "row-2"]);
    expect(mismatched.map((r) => r.items.map((el) => el.id))).toEqual([["group"], ["rect"], ["clip"]]);
    expect(mismatched.map((r) => r.saved)).toEqual([t0, t1, null]);
  });

  it("falls back to the clamped liveRows index for elements with missing or unknown track ids", () => {
    const t0 = track("track-0", "Titles 1");
    const t1 = track("track-1", "Titles 2");
    const t2 = track("track-2", "Clips 1");
    const group = item("group", "track-0");
    const missing = item("missing");
    const unknown = item("unknown", "nope");
    const live = [
      row(0, "Titles 1", t0, [group]),
      row(1, "Titles 2", t1, [missing]),
      row(2, "Clips 1", t2, []),
      row(3, "Overflow", null, [unknown]),
    ];

    const out = freezeDragRows(snap, live, [t0, t1, t2], [unknown, missing, group]);

    expect(out).toHaveLength(3);
    expect(out.map((r) => r.items.map((el) => el.id))).toEqual([["group"], ["missing"], ["unknown"]]);
  });
});

// in Layers a clip's bar pulled up or down puts its layer on that row, as pulling its name does (#160)
describe("layerIndexFor", () => {
  // the frame keeps a (back), b, c (front); the rows show c, b, a
  const kids = ["a", "b", "c"];
  const rows = ["c", "b", "a"];
  it("pulled up onto a row, the layer goes in front of the one there", () => {
    expect(layerIndexFor(kids, rows, 2, 0)).toBe(3); // a in front of c
    expect(layerIndexFor(kids, rows, 2, 1)).toBe(2); // a in front of b
  });
  it("pulled down onto a row, it goes behind the one there", () => {
    expect(layerIndexFor(kids, rows, 0, 2)).toBe(0); // c behind a
    expect(layerIndexFor(kids, rows, 0, 1)).toBe(1); // c behind b
  });
  it("on its own row, or a row with no layer, nothing moves", () => {
    expect(layerIndexFor(kids, rows, 1, 1)).toBeNull();
    expect(layerIndexFor(kids, [...rows, undefined], 1, 3)).toBeNull();
  });
});

describe("holding a clip at the timeline's edge (#380)", () => {
  const second = (hz: number) => Array.from({ length: hz }, () => edgeStep(42, 1000 / hz)).reduce((a, b) => a + b, 0);
  it("scrolls as far in a second on a slow computer as on a quick one", () => {
    expect(second(13)).toBeCloseTo(second(60), 0);
  });
  it("goes the way of the edge, faster the nearer it is, and never leaps after a long stop", () => {
    expect(edgeStep(-42, 16)).toBeLessThan(0);
    expect(edgeStep(42, 16)).toBeGreaterThan(edgeStep(5, 16));
    expect(edgeStep(42, 5000)).toBe(edgeStep(42, 150));
  });
});
