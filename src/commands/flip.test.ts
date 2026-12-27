import { describe, expect, it } from "vitest";
import { runCommand } from "./index";
import { emptyDoc } from "../document/types";

const shapes = () => {
  let d = runCommand(emptyDoc(), "create_element", { id: "r", type: "rect", x: 0, y: 0, width: 100, height: 40 });
  d = runCommand(d, "create_element", { id: "e", type: "ellipse", x: 200, y: 0, width: 50, height: 50 });
  return d;
};

describe("flip (#284)", () => {
  it("flips a thing in place around its anchor point: scale goes negative that way, its turn goes the other way", () => {
    let d = runCommand(shapes(), "set_props", { ids: ["r"], props: { rotation: 30 } });
    d = runCommand(d, "flip_elements", { ids: ["r"], axis: "x" });
    expect(d.elements.r).toMatchObject({ x: 0, y: 0, scaleX: -100, scaleY: 100, rotation: -30 });
    d = runCommand(d, "flip_elements", { ids: ["r"], axis: "y" });
    expect(d.elements.r).toMatchObject({ scaleX: -100, scaleY: -100, rotation: 30 });
    // twice across is as it was
    d = runCommand(d, "flip_elements", { ids: ["r"], axis: "x" });
    expect(d.elements.r).toMatchObject({ scaleX: 100, rotation: -30 });
  });

  it("flips a group across its middle: what is inside swaps sides and flips too", () => {
    let d = runCommand(shapes(), "group_elements", { ids: ["r", "e"], groupId: "g" });
    const g = d.elements.g;
    const before = { r: d.elements.r.x, e: d.elements.e.x };
    d = runCommand(d, "flip_elements", { ids: ["g"], axis: "x" });
    // the rectangle was at the left edge of the group and is now at the right, the ellipse the other way round
    expect(d.elements.r.x).toBeCloseTo(g.width - before.r - 100);
    expect(d.elements.e.x).toBeCloseTo(g.width - before.e - 50);
    expect(d.elements.r.scaleX).toBe(-100);
    expect(d.elements.g.width).toBe(g.width);
  });

  it("flips its changes over time with it, and leaves frames alone", () => {
    let d = runCommand(emptyDoc(), "create_element", { id: "f", type: "frame", x: 0, y: 0, width: 400, height: 300 });
    d = runCommand(d, "create_element", { id: "r", type: "rect", x: 10, y: 10, width: 50, height: 50, parentId: "f" });
    d = { ...d, elements: { ...d.elements, r: { ...d.elements.r, keys: { rotation: [{ t: 0, v: 0, ease: "linear" }, { t: 1, v: 90, ease: "linear" }] } } } };
    const after = runCommand(d, "flip_elements", { ids: ["r"], axis: "x" });
    expect(after.elements.r.keys.rotation?.map((k) => k.v)).toEqual([0, -90]);
    expect(after.elements.f).toEqual(d.elements.f);
    expect(runCommand(d, "flip_elements", { ids: ["f"], axis: "x" })).toBe(d);
  });
});
