import { describe, expect, it } from "vitest";
import type { El, Track } from "../document/types";
import type { TrackRow } from "../document/tracks";
import { freezeDragRows, keepsGap, letGoInTimeline, onLetGoInTimeline, roomUnder, heldAt, edgeStep } from "./timelineRoom";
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

describe("heldAt: a clip pulled up or down (#505)", () => {
  // four tracks as they were when the drag began: tall, short, tall, tall. Their middles: 40, 94, 148, 228
  const spans = [[0, 80], [80, 108], [108, 188], [188, 268]].map(([top, bottom], row) => ({ row, top, bottom }));
  const one = (held: number, d: number) => heldAt(spans, [held], held, d);

  it("goes with the hand: never more than a tenth of the way to the next track behind it, and never a jump", () => {
    let last = one(0, 0).by;
    for (let d = 0; d <= 188; d += 0.5) {
      const { by } = one(0, d);
      expect(Math.abs(by - d)).toBeLessThanOrEqual(8.01);
      expect(by - last).toBeGreaterThanOrEqual(0);
      expect(by - last).toBeLessThanOrEqual(0.7);
      last = by;
    }
  });

  it("lines up with a track when it is near it, for a fifth of the way in all", () => {
    for (const d of [-7, 0, 7]) expect(one(3, d).by).toBeCloseTo(0);
    for (const d of [-85, -80, -73]) expect(one(3, d).by).toBeCloseTo(-80);
    expect(one(3, -20).by).toBeCloseTo(-15);
    expect(one(3, -40).by).toBeCloseTo(-40);
  });

  it("is the next track's from halfway, wherever the hand holds it", () => {
    expect([26, 28, 80, 82, 147, 149].map((d) => one(0, d).row)).toEqual([0, 1, 1, 2, 2, 3]);
    expect([-39, -41].map((d) => one(3, d).row)).toEqual([3, 2]);
  });

  it("past the top or bottom track it stays on that track (#499)", () => {
    expect(one(1, -500)).toEqual({ row: 0, by: -54 });
    expect(one(1, 900)).toEqual({ row: 3, by: 134 });
  });

  it("a track where it cannot be is passed over: it lands above or below, whichever it leans to", () => {
    // from the bottom track up, with music on the one above it (80 up); the next is 134 up, so halfway is 67
    const free = (rows: number) => rows !== -1;
    expect([-60, -66, -68].map((d) => heldAt(spans, [3], 3, d, free).row)).toEqual([3, 3, 1]);
    // it goes with the hand over it, and is never more than 8 pixels behind
    for (let d = -130; d <= 0; d += 1) expect(Math.abs(heldAt(spans, [3], 3, d, free).by - d)).toBeLessThanOrEqual(8.01);
    expect(heldAt(spans, [3], 3, -80, free).by).not.toBeCloseTo(-80, 5);
    // right in the middle it goes up; with no room anywhere it behaves as if there were, and the drop makes a track
    expect(heldAt(spans, [1], 1, 0, (rows) => rows !== 0).row).toBe(0);
    expect(heldAt(spans, [3], 3, -80, () => false).row).toBe(2);
  });

  it("clips held together go as many tracks, only as far as there is room for all (#444)", () => {
    expect(heldAt(spans, [1, 2], 1, -500)).toEqual({ row: 0, by: -54 });
    expect(heldAt(spans, [1, 2], 2, -500)).toEqual({ row: 1, by: -54 });
    expect(heldAt(spans, [0, 3], 3, -500)).toEqual({ row: 3, by: 0 });
    expect(heldAt([], [0], 0, 50)).toEqual({ row: 0, by: 0 });
  });
});

describe("freezeDragRows (#499)", () => {
  const item = (id: string, type = "video"): El => ({ id, name: id, type }) as El;
  const track = (id: string): Track => ({ id, name: id });
  const row = (id: string, ...items: El[]): TrackRow => ({ index: 0, name: id, track: track(id), items });
  const snap: DragRowSnap[] = [65, 65, 80].map((height, i) => ({ key: `t${i}`, height, name: `Track ${i + 1}`, saved: track(`t${i}`) }));
  const shown = (live: TrackRow[], held = new Map<string, number>()) => freezeDragRows(snap, live, held).map((r) => r.items.map((el) => el.id).join(" "));

  it("keeps every row, its height and its name, also when it is empty", () => {
    const out = freezeDragRows(snap, [row("t0", item("a")), row("t1", item("b"), item("c")), row("t2")], new Map());
    expect(out.map(({ key, height, name, saved }) => ({ key, height, name, saved }))).toEqual(snap);
    expect(out.map((r) => r.items.map((el) => el.id))).toEqual([["a"], ["b", "c"], []]);
  });

  it("a track that goes on the way leaves its row there, empty, and the rest on their own", () => {
    expect(shown([row("t0", item("a")), row("t2", item("b"), item("c"))])).toEqual(["a", "", "b c"]);
  });

  it("a track made on the way shows no row: what is on it shows where it was dropped", () => {
    expect(shown([row("t0", item("a")), row("new", item("x")), row("t1", item("b")), row("t2")])).toEqual(["a", "x b", ""]);
    expect(shown([row("t0", item("a")), row("t1", item("b")), row("new", item("m", "sound")), row("t2")])).toEqual(["a", "b m", ""]);
    expect(shown([row("t0"), row("t1"), row("t2"), row("new", item("x"))])).toEqual(["", "", "x"]);
  });

  it("what is held stays in its own row, one piece, and the row it lands on is marked", () => {
    const live = [row("t0", item("x"), item("a")), row("t1", item("b")), row("t2")];
    const held = new Map([["x", 2]]);
    expect(shown(live, held)).toEqual(["a", "b", "x"]);
    expect(freezeDragRows(snap, live, held).map((r) => r.target)).toEqual([true, false, false]);
    // on a track made on the way: the row it was dropped on
    expect(freezeDragRows(snap, [row("t0"), row("new", item("x")), row("t1", item("b")), row("t2")], held).map((r) => r.target)).toEqual([false, true, false]);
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
