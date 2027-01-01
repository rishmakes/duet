import { describe, expect, it } from "vitest";
import type { El, Track } from "../document/types";
import type { TrackRow } from "../document/tracks";
import { freezeDragRows, keepsGap, letGoInTimeline, onLetGoInTimeline, roomUnder, heldAt, edgeStep, aimAt, clipToFollow, scrollFor } from "./timelineRoom";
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
    expect(roomUnder(el("time-part-in"), false)).toBe("outside");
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

  it("sound goes up and down among the sound tracks only, so it never lands on a picture track (#399)", () => {
    const sounds = spans.slice(2);
    expect(heldAt(sounds, [3], 3, -500)).toEqual({ row: 2, by: -80 });
    expect(heldAt(sounds, [2], 2, -60)).toEqual({ row: 2, by: 0 });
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
    expect(shown([row("t0", item("a")), row("t1", item("b")), row("new", item("m", "sound")), row("t2")])).toEqual(["a", "b", "m"]);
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

describe("zooming the timeline", () => {
  // the page rounds a scroll to whole pixels
  const zoomAlong = (names: number, steps: number[], x = 700) => {
    let [pps, left, aim] = [8, 300, null as ReturnType<typeof aimAt> | null];
    const t = (x + left - names) / pps;
    for (const by of steps) {
      aim = aimAt(aim, x, left, pps, names);
      pps *= by;
      left = Math.round(scrollFor(aim, pps, names));
      aim.seen = { scrolled: left, pps, names };
    }
    return Math.abs(t * pps + names - left - x);
  };
  it("keeps the spot under the mouse, in Edit and in Motion with its wider names, over any number of steps", () => {
    const steps = [...Array(60).fill(1.04), ...Array(40).fill(0.97)];
    for (const names of [150, 270]) expect(zoomAlong(names, steps)).toBeLessThan(1);
  });
  it("aims again once the mouse moved, the timeline was scrolled, or it went from Edit to Motion", () => {
    const first = { ...aimAt(null, 400, 0, 10, 150), seen: { scrolled: 50, pps: 10, names: 150 } };
    expect(aimAt(first, 400, 50, 10, 150).t).toBe(25);
    expect(aimAt(first, 500, 50, 10, 150).t).toBe(40);
    expect(aimAt(first, 400, 90, 10, 150).t).toBe(34);
    expect(aimAt(first, 400, 50, 10, 270).t).toBe(18);
  });
});

describe("clipToFollow: staying in your place between Edit and Motion (#399)", () => {
  // the room is 1000 by 400 beside names of 150, so its middle is at 650, 220
  const view = { left: 150, right: 1150, top: 20, bottom: 420 };
  const bar = (id: string, left: number, right: number, top: number) => ({ id, left, right, top, bottom: top + 60 });
  const bars = [bar("top", 200, 300, 30), bar("middle", 500, 700, 180), bar("low", 900, 1000, 350), bar("below", 500, 700, 900), bar("later", 1400, 1600, 180), bar("under-names", 0, 140, 180)];

  it("a picked clip on screen is the one that stays", () => {
    expect(clipToFollow(bars, ["low"], view)).toBe("low");
  });
  it("of more picked clips, the one nearest the middle", () => {
    expect(clipToFollow(bars, ["top", "low", "below"], view)).toBe("low");
  });
  it("a picked clip that is scrolled away never pulls the timeline back: the one nearest the middle stays", () => {
    for (const id of ["below", "later", "under-names"]) expect(clipToFollow(bars, [id], view)).toBe("middle");
  });
  it("with nothing picked, the one nearest the middle", () => {
    expect(clipToFollow(bars, [], view)).toBe("middle");
  });
  it("with no clip on screen, none: the view opens where it was left", () => {
    expect(clipToFollow(bars.slice(3), ["below"], view)).toBeNull();
  });
});
