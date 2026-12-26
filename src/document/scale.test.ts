import { describe, expect, it } from "vitest";
import { runCommand } from "../commands";
import { resizeTurned } from "../canvas/handles";
import { hitTest, outlineIn, placed, placementOf, scaleOf, worldBounds, worldPos } from "./geometry";
import { parseDoc, serializeDoc } from "./serialize";
import { toSvg } from "./svg";
import { elAt } from "./time";
import { emptyDoc } from "./types";
import type { Doc } from "./types";

/** A 100 by 40 box at 200, 100. */
function box(props: Record<string, unknown> = {}): Doc {
  const doc = runCommand(emptyDoc(), "create_element", { type: "rect", id: "r", x: 200, y: 100, width: 100, height: 40 });
  return runCommand(doc, "set_props", { ids: ["r"], props });
}

/** Where the four corners of a thing are drawn on the page, to a thousandth. */
function corners(doc: Doc, id = "r") {
  const el = doc.elements[id];
  const at = worldPos(doc, id);
  const m = placementOf(el, at.x, at.y);
  return [
    [0, 0],
    [el.width, 0],
    [0, el.height],
    [el.width, el.height],
  ].map(([u, v]) => Object.values(placed(m, at.x + u, at.y + v)).map((n) => Math.round(n * 1000) / 1000));
}

const rounded = (r: { x: number; y: number; width: number; height: number }) => [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 1000) / 1000);

describe("scale (#514)", () => {
  it("is 100% when a thing has none, so old files look the same", () => {
    expect(scaleOf(box().elements.r)).toEqual({ x: 1, y: 1 });
    expect(rounded(worldBounds(box(), "r"))).toEqual([200, 100, 100, 40]);
  });

  it("grows a thing around its anchor point", () => {
    // around the middle: twice as big, on the same middle
    expect(rounded(worldBounds(box({ scaleX: 200, scaleY: 200 }), "r"))).toEqual([150, 80, 200, 80]);
    // around the top left corner: that corner stays
    const corner = box({ anchorX: 0, anchorY: 0, scaleX: 200, scaleY: 50 });
    expect(corners(corner)[0]).toEqual([200, 100]);
    expect(corners(corner)[3]).toEqual([400, 120]);
  });

  it("flips with a minus scale", () => {
    expect(corners(box({ scaleX: -100 }))[0]).toEqual([300, 100]);
  });

  it("hits the thing where it is drawn, grown", () => {
    const doc = box({ scaleX: 200, scaleY: 200 });
    expect(hitTest(doc, 160, 85)).toBe("r");
    expect(hitTest(doc, 140, 85)).toBe(null);
  });

  it("draws its outline on the grown box, so lines and handles keep their size", () => {
    const doc = box({ scaleX: 200, scaleY: 50, rotation: 30 });
    const o = outlineIn(doc.elements.r, { x: 200, y: 100, width: 100, height: 40 });
    expect(rounded(o.box)).toEqual([150, 110, 200, 20]);
    // only the turn is left to place it
    expect(Math.hypot(o.m.a, o.m.b)).toBeCloseTo(1);
  });

  it("moving the anchor point of a grown, turned thing keeps it where it is", () => {
    const before = box({ scaleX: 150, scaleY: 80, rotation: 25 });
    const after = runCommand(before, "set_anchor", { ids: ["r"], x: 0, y: 1 });
    corners(after).forEach(([x, y], i) => {
      expect(Math.abs(x - corners(before)[i][0])).toBeLessThan(0.01);
      expect(Math.abs(y - corners(before)[i][1])).toBeLessThan(0.01);
    });
  });

  it("resizing a grown thing by a handle keeps the other side where it is", () => {
    const orig = { x: 0, y: 0, width: 100, height: 40 };
    const sc = { x: 2, y: 2 };
    // pulling the right side 40 pixels on screen is 20 pixels of its own size, grown twice
    const r = resizeTurned(orig, 0, "e", 40, 0, {}, { x: 0.5, y: 0.5 }, sc);
    expect(r.width).toBeCloseTo(120);
    const before = placementOf({ ...box().elements.r, ...orig, scaleX: 200, scaleY: 200 }, 0, 0);
    const after = placementOf({ ...box().elements.r, ...r, scaleX: 200, scaleY: 200 }, r.x, r.y);
    expect(placed(after, r.x, r.y).x).toBeCloseTo(placed(before, 0, 0).x);
  });

  it("is saved only when it is not 100%, and comes back", () => {
    expect(serializeDoc(box())).not.toContain("scaleX");
    const back = parseDoc(serializeDoc(box({ scaleX: 120, scaleY: -50 })));
    expect([back.elements.r.scaleX, back.elements.r.scaleY]).toEqual([120, -50]);
  });

  it("can be keyed", () => {
    const el = { ...box().elements.r, keys: { scaleX: [{ t: 0, v: 100, ease: "linear" as const }, { t: 2, v: 300, ease: "linear" as const }] } };
    expect(elAt(el, 1).scaleX).toBe(200);
  });

  it("is exported grown", () => {
    let doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 400, height: 400 });
    doc = runCommand(doc, "create_element", { type: "rect", id: "r", parentId: "f", x: 10, y: 10, width: 80, height: 30, props: { scaleX: 200 } });
    expect(toSvg(doc, "f")).toContain('transform="matrix(2 0 0 1 -50 0)"');
  });
});
