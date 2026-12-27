import { describe, expect, it } from "vitest";
import { runCommand, shapeNodes } from "./index";
import { emptyDoc } from "../document/types";
import { toAbs } from "../document/path";

describe("a rectangle or an ellipse turned into a free shape (#228)", () => {
  it("a rectangle keeps its box and gets four corners to move", () => {
    let doc = runCommand(emptyDoc(), "create_element", { type: "rect", id: "r", x: 10, y: 20, width: 200, height: 100, props: { fill: "#ff0000" } });
    doc = runCommand(doc, "make_editable", { id: "r" });
    const r = doc.elements.r;
    expect(r.type).toBe("path");
    expect(r.closed).toBe(true);
    expect([r.x, r.y, r.width, r.height, r.fill]).toEqual([10, 20, 200, 100, "#ff0000"]);
    expect(toAbs(r, r.x, r.y).map((n) => [n.x, n.y])).toEqual([[10, 20], [210, 20], [210, 120], [10, 120]]);
  });
  it("rounded corners become curves of the same size", () => {
    const doc = runCommand(emptyDoc(), "create_element", { type: "rect", id: "r", x: 0, y: 0, width: 200, height: 100, props: { radius: 20 } });
    const nodes = shapeNodes(doc.elements.r)!;
    expect(nodes).toHaveLength(8);
    expect(nodes[0]).toMatchObject({ x: 0.1, y: 0 });
    expect(nodes[2]).toMatchObject({ x: 1, y: 0.2 });
    expect(nodes[1].ox).toBeCloseTo(0.1 * 0.5523, 3);
  });
  it("an ellipse gets four points with curve handles", () => {
    const doc = runCommand(emptyDoc(), "create_element", { type: "ellipse", id: "e", x: 0, y: 0, width: 100, height: 100 });
    const nodes = shapeNodes(doc.elements.e)!;
    expect(nodes.map((n) => [n.x, n.y])).toEqual([[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]);
    expect(nodes[0].ox).toBeCloseTo(0.276, 3);
  });
  it("leaves other things and locked shapes alone", () => {
    let doc = runCommand(emptyDoc(), "create_element", { type: "text", id: "t", x: 0, y: 0, width: 100, height: 20, props: { text: "Hi" } });
    expect(runCommand(doc, "make_editable", { id: "t" })).toBe(doc);
    doc = runCommand(doc, "create_element", { type: "rect", id: "r", x: 0, y: 0, width: 10, height: 10, props: { locked: true } });
    expect(runCommand(doc, "make_editable", { id: "r" })).toBe(doc);
  });
});
