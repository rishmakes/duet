import { describe, expect, it } from "vitest";
import { runCommand } from "../commands";
import { placed, placementOf, worldPos, worldRect } from "../document/geometry";
import { emptyDoc } from "../document/types";
import type { Doc } from "../document/types";
import { resizeTurned, scaleDrag, scaleReading, toPercent } from "./handles";
import type { HandleKey } from "./handles";

/** A 100 by 40 box at 200, 100, anchor point in the middle (250, 120) unless props move it. */
function box(props: Record<string, unknown> = {}): Doc {
  const doc = runCommand(emptyDoc(), "create_element", { type: "rect", id: "r", x: 200, y: 100, width: 100, height: 40 });
  return runCommand(doc, "set_props", { ids: ["r"], props });
}

/** Drag a handle in Motion the way the canvas does, and keep the new Scale. */
function drag(doc: Doc, key: HandleKey, dx: number, dy: number, keepRatio = false): Doc {
  const props = scaleDrag(doc.elements.r, worldRect(doc, "r"), key, dx, dy, keepRatio);
  return runCommand(doc, "set_props", { ids: ["r"], props });
}

/** Where a point of the box's own (upright, unscaled) shape is drawn on the page. */
function at(doc: Doc, u: number, v: number) {
  const el = doc.elements.r;
  const p = worldPos(doc, "r");
  const q = placed(placementOf(el, p.x, p.y), p.x + u * el.width, p.y + v * el.height);
  return [Math.round(q.x * 1000) / 1000, Math.round(q.y * 1000) / 1000];
}

const scale = (doc: Doc) => [doc.elements.r.scaleX, doc.elements.r.scaleY];

describe("in Motion the handles change Scale (#517)", () => {
  it("a side grows only its own way, around the anchor point, and the edge follows the pointer", () => {
    const doc = drag(box(), "e", 50, 0);
    expect(scale(doc)).toEqual([200, 100]);
    expect(at(doc, 1, 0.5)).toEqual([350, 120]);
    expect(at(doc, 0, 0.5)).toEqual([150, 120]);
    // size stays its own
    expect([doc.elements.r.width, doc.elements.r.height]).toEqual([100, 40]);
  });

  it("a corner grows both ways, and Shift keeps the ratio", () => {
    expect(scale(drag(box(), "se", 50, 10))).toEqual([200, 150]);
    expect(scale(drag(box(), "se", 50, 10, true))).toEqual([200, 200]);
    // a side with Shift grows the other way the same
    expect(scale(drag(box(), "s", 0, 20, true))).toEqual([200, 200]);
  });

  it("dragging past the anchor point flips it", () => {
    const doc = drag(box(), "e", -100, 0);
    expect(scale(doc)).toEqual([-100, 100]);
    expect(at(doc, 1, 0.5)).toEqual([200, 120]);
  });

  it("grows around an anchor point that is not in the middle; a handle on the anchor point's side cannot grow that way", () => {
    const doc = drag(box({ anchorX: 0 }), "e", 100, 0);
    expect(scale(doc)).toEqual([200, 100]);
    expect(at(doc, 0, 0.5)).toEqual([200, 120]);
    expect(at(doc, 1, 0.5)).toEqual([400, 120]);
    expect(scale(drag(box({ anchorX: 0 }), "w", -30, 0))).toEqual([100, 100]);
  });

  it("reads the pointer along a turned layer's own sides", () => {
    // turned a quarter clockwise, its right side faces down
    const doc = drag(box({ rotation: 90 }), "e", 0, 50);
    expect(scale(doc)).toEqual([200, 100]);
  });

  it("works on what is already grown or flipped, the handle staying under the pointer", () => {
    // at 200% the right edge is drawn at 350
    const grown = drag(box({ scaleX: 200 }), "e", 50, 0);
    expect(scale(grown)).toEqual([300, 100]);
    expect(at(grown, 1, 0.5)).toEqual([400, 120]);
    // flipped, the handle on the right is the box's own left side
    const flipped = drag(box({ scaleX: -100 }), "e", 50, 0);
    expect(scale(flipped)).toEqual([-200, 100]);
    expect(at(flipped, 0, 0.5)).toEqual([350, 120]);
  });

  it("never reaches nothing, so it can still be grabbed and grown back", () => {
    expect(scale(drag(box(), "e", -50, 0))).toEqual([0.1, 100]);
    expect(toPercent(-0.0001)).toBe(-0.1);
  });

  it("says the scale under the handles: one number when both ways are the same", () => {
    expect(scaleReading(150, 150)).toBe("150%");
    expect(scaleReading(120.25, 80)).toBe("120.3% × 80%");
  });

  it("Design keeps changing Size: the same handle maths as before", () => {
    const r = resizeTurned({ x: 200, y: 100, width: 100, height: 40 }, 0, "e", 50, 0);
    expect(r).toEqual({ x: 200, y: 100, width: 150, height: 40 });
  });
});
