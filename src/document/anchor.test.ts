import { describe, expect, it } from "vitest";
import { runCommand } from "../commands";
import { anchorOf, hitTest, keepInPlace, linear, placed, placement, placementOf, turnCentre, turnedBox, unplaced, worldBounds, worldPos } from "./geometry";
import { parseDoc, serializeDoc } from "./serialize";
import { elAt } from "./time";
import { emptyDoc } from "./types";
import type { Doc } from "./types";

/** A 100 by 40 box at 200, 100, turned 90 degrees. */
function turnedBoxDoc(rotation = 90): Doc {
  const doc = runCommand(emptyDoc(), "create_element", { type: "rect", id: "r", x: 200, y: 100, width: 100, height: 40 });
  return runCommand(doc, "set_props", { ids: ["r"], props: { rotation } });
}

/** Where the four corners of a thing are drawn on the page. */
function corners(doc: Doc, id: string) {
  const el = doc.elements[id];
  const at = worldPos(doc, id);
  const m = placementOf(el, at.x, at.y);
  return [
    [0, 0],
    [el.width, 0],
    [0, el.height],
    [el.width, el.height],
  ].map(([u, v]) => {
    const p = placed(m, at.x + u, at.y + v);
    return [Math.round(p.x * 1000) / 1000, Math.round(p.y * 1000) / 1000];
  });
}

describe("the anchor point (#60)", () => {
  it("is the middle when a thing has none, so old files look the same", () => {
    expect(anchorOf(emptyDoc().elements.x ?? ({} as never))).toEqual({ x: 0.5, y: 0.5 });
    const doc = turnedBoxDoc();
    expect(turnCentre(doc, "r")).toEqual({ x: 250, y: 120 });
    // turned 90 around its middle, a 100 by 40 box stands 40 wide and 100 high, on the same middle
    const b = worldBounds(doc, "r");
    expect([b.x, b.y, b.width, b.height].map((v) => Math.round(v * 1000) / 1000)).toEqual([230, 70, 40, 100]);
  });

  it("turns a thing around its anchor point", () => {
    const doc = runCommand(turnedBoxDoc(0), "set_props", { ids: ["r"], props: { anchorX: 0, anchorY: 0, rotation: 90 } });
    // around its top left corner: that corner stays, and the box swings down and to the left
    expect(corners(doc, "r")[0]).toEqual([200, 100]);
    const b = worldBounds(doc, "r");
    expect([b.x, b.y, b.width, b.height].map(Math.round)).toEqual([160, 100, 40, 100]);
    expect(turnCentre(doc, "r")).toEqual({ x: 200, y: 100 });
  });

  it("moving the anchor point keeps a turned thing where it is on screen", () => {
    const before = turnedBoxDoc(37);
    const after = runCommand(before, "set_anchor", { ids: ["r"], x: 0.1, y: 0.9 });
    expect(anchorOf(after.elements.r)).toEqual({ x: 0.1, y: 0.9 });
    // to the hundredth of a pixel, as a box's place is kept
    corners(after, "r").forEach(([x, y], i) => {
      expect(Math.abs(x - corners(before, "r")[i][0])).toBeLessThan(0.01);
      expect(Math.abs(y - corners(before, "r")[i][1])).toBeLessThan(0.01);
    });
    // its box moved to make up for it
    expect(after.elements.r.x).not.toBe(before.elements.r.x);
  });

  it("an upright thing does not move at all", () => {
    const doc = runCommand(turnedBoxDoc(0), "set_anchor", { ids: ["r"], x: 0 });
    expect([doc.elements.r.x, doc.elements.r.y, doc.elements.r.anchorX, doc.elements.r.anchorY]).toEqual([200, 100, 0, 0.5]);
  });

  it("a frame or a group keeps its middle", () => {
    let doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 400, height: 400 });
    doc = runCommand(doc, "set_anchor", { ids: ["f"], x: 0, y: 0 });
    expect(anchorOf(doc.elements.f)).toEqual({ x: 0.5, y: 0.5 });
  });

  it("hits the thing where it is drawn", () => {
    const doc = runCommand(turnedBoxDoc(0), "set_props", { ids: ["r"], props: { anchorX: 0, anchorY: 0, rotation: 90 } });
    expect(hitTest(doc, 180, 150)).toBe("r");
    // where it would be, turned around its middle
    expect(hitTest(doc, 250, 165)).toBe(null);
  });

  it("resizing a turned thing keeps the side you are not dragging, around any anchor", () => {
    const before = { x: 0, y: 0, width: 100, height: 40 };
    const after = { x: 0, y: 0, width: 160, height: 40 };
    const an = { x: 0.2, y: 0.7 };
    const kept = keepInPlace(before, after, linear(30), an);
    // the left edge, which was not dragged, is drawn where it was
    const was = placement(before, 30, an);
    const now = placement(kept, 30, an);
    const a = placed(was, 0, 20);
    const b = placed(now, kept.x, kept.y + 20);
    expect(b.x).toBeCloseTo(a.x);
    expect(b.y).toBeCloseTo(a.y);
  });

  it("placing and taking back are opposites", () => {
    const m = placement({ x: 10, y: 20, width: 50, height: 30 }, 63, { x: 0.3, y: 1 });
    const p = unplaced(m, ...(Object.values(placed(m, 17, 41)) as [number, number]));
    expect(p.x).toBeCloseTo(17);
    expect(p.y).toBeCloseTo(41);
  });

  it("measures the turned box around the anchor", () => {
    const b = turnedBox({ x: 0, y: 0, width: 100, height: 40 }, 180, { x: 0, y: 0 });
    [b.x, b.y, b.width, b.height].forEach((v, i) => expect(v).toBeCloseTo([-100, -40, 100, 40][i]));
  });

  it("is saved only when it is not the middle, and comes back", () => {
    const plain = serializeDoc(turnedBoxDoc());
    expect(plain).not.toContain("anchorX");
    const moved = runCommand(turnedBoxDoc(), "set_anchor", { ids: ["r"], x: 0.25, y: 0 });
    const back = parseDoc(serializeDoc(moved));
    expect(anchorOf(back.elements.r)).toEqual({ x: 0.25, y: 0 });
    // an old file with no anchor point opens with it in the middle
    expect(anchorOf(parseDoc(plain).elements.r)).toEqual({ x: 0.5, y: 0.5 });
  });

  it("can be keyed like any other property", () => {
    const doc = turnedBoxDoc();
    const el = { ...doc.elements.r, keys: { anchorX: [{ t: 0, v: 0, ease: "linear" as const }, { t: 2, v: 1, ease: "linear" as const }] } };
    expect(elAt(el, 1).anchorX).toBe(0.5);
    expect(elAt(el, 2).anchorX).toBe(1);
  });

  it("turning a group swings each thing around its own anchor point's path", () => {
    let doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 400, height: 400 });
    doc = runCommand(doc, "create_element", { type: "rect", id: "a", parentId: "f", x: 10, y: 10, width: 50, height: 40 });
    doc = runCommand(doc, "create_element", { type: "rect", id: "b", parentId: "f", x: 100, y: 10, width: 50, height: 40 });
    doc = runCommand(doc, "set_anchor", { ids: ["a"], x: 0, y: 0 });
    doc = runCommand(doc, "group_elements", { ids: ["a", "b"], groupId: "g" });
    const before = corners(doc, "a");
    const turned = runCommand(doc, "set_props", { ids: ["g"], props: { rotation: 90 } });
    const after = corners(turned, "a");
    // the whole picture turned 90 around the group's middle: every corner moved by that same turn
    const g = turnCentre(doc, "g");
    before.forEach(([x, y], i) => {
      expect(after[i][0]).toBeCloseTo(g.x - (y - g.y));
      expect(after[i][1]).toBeCloseTo(g.y + (x - g.x));
    });
  });

  it("set_props moves it the same way, so an AI's change never makes a layer jump", () => {
    const before = turnedBoxDoc(37);
    const a = runCommand(before, "set_anchor", { ids: ["r"], x: 0.1, y: 0.9 });
    const b = runCommand(before, "set_props", { ids: ["r"], props: { anchorX: 0.1, anchorY: 0.9 } });
    expect([b.elements.r.x, b.elements.r.y, b.elements.r.anchorX, b.elements.r.anchorY]).toEqual([a.elements.r.x, a.elements.r.y, 0.1, 0.9]);
  });

  it("set_props leaves a frame's middle alone", () => {
    let doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 400, height: 400 });
    doc = runCommand(doc, "set_props", { ids: ["f"], props: { anchorX: 0 } });
    expect(anchorOf(doc.elements.f)).toEqual({ x: 0.5, y: 0.5 });
  });
});

