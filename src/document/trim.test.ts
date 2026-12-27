import { describe, expect, it } from "vitest";
import { outlineLength, trimDash } from "./trim";
import { runCommand } from "../commands";
import { emptyDoc } from "./types";
import { elAt } from "./time";
import { parseDoc, serializeDoc } from "./serialize";

const on = (trimStart: number, trimEnd: number, trimOffset = 0) => ({ trim: true, trimStart, trimEnd, trimOffset });

describe("Trim Paths (#527)", () => {
  it("measures the outline of a box, a rounded box, an ellipse and a drawn line", () => {
    expect(outlineLength({ type: "rect", width: 100, height: 50, radius: 0, nodes: [], closed: false })).toBeCloseTo(300);
    expect(outlineLength({ type: "rect", width: 100, height: 100, radius: 50, nodes: [], closed: false })).toBeCloseTo(Math.PI * 100);
    expect(outlineLength({ type: "ellipse", width: 100, height: 100, radius: 0, nodes: [], closed: false })).toBeCloseTo(Math.PI * 100);
    const line = { type: "path" as const, width: 100, height: 100, radius: 0, closed: false, nodes: [{ x: 0, y: 0, ix: 0, iy: 0, ox: 0, oy: 0 }, { x: 1, y: 0, ix: 0, iy: 0, ox: 0, oy: 0 }, { x: 1, y: 1, ix: 0, iy: 0, ox: 0, oy: 0 }] };
    expect(outlineLength(line)).toBeCloseTo(200);
    expect(outlineLength({ ...line, closed: true })).toBeCloseTo(200 + Math.SQRT2 * 100);
  });

  it("draws only the part from start to end, slid by the offset, and all of it when off", () => {
    expect(trimDash({ ...on(0, 100) }, 400)).toBeNull();
    expect(trimDash({ ...on(0, 40), trim: false }, 400)).toBeNull();
    expect(trimDash(on(0, 25), 400)).toEqual({ dash: [100, 300], offset: -0 });
    expect(trimDash(on(25, 75), 400)).toEqual({ dash: [200, 200], offset: -100 });
    // the offset wraps round the outline
    expect(trimDash(on(50, 75, 75), 400)).toEqual({ dash: [100, 300], offset: -100 });
    // start and end the wrong way round still mean the part between them; nothing between them draws nothing
    expect(trimDash(on(75, 25), 400)).toEqual({ dash: [200, 200], offset: -100 });
    expect(trimDash(on(30, 30), 400)?.dash[0]).toBe(0);
  });

  it("is off on a new shape, and its end can be animated so the line draws itself on", () => {
    let doc = runCommand(emptyDoc(), "create_element", { type: "rect", id: "r", x: 0, y: 0, width: 100, height: 100 });
    expect(doc.elements.r.trim).toBeFalsy();
    expect(trimDash(doc.elements.r, 400)).toBeNull();
    doc = runCommand(doc, "set_props", { ids: ["r"], props: { trim: true } });
    expect(doc.elements.r.trim).toBe(true);
    const drawing = { ...doc.elements.r, keys: { trimEnd: [{ t: 0, v: 0, ease: "linear" as const }, { t: 1, v: 100, ease: "linear" as const }] } };
    expect(elAt(drawing, 0.5).trimEnd).toBeCloseTo(50);
  });

  it("saves only when on, and opens again the same", () => {
    let doc = runCommand(emptyDoc(), "create_element", { type: "ellipse", id: "e", x: 0, y: 0, width: 80, height: 80 });
    expect(serializeDoc(doc)).not.toContain("trim");
    doc = runCommand(doc, "set_props", { ids: ["e"], props: { trim: true, trimStart: 10, trimEnd: 60, trimOffset: 25 } });
    const back = parseDoc(serializeDoc(doc)).elements.e;
    expect(back).toMatchObject({ trim: true, trimStart: 10, trimEnd: 60, trimOffset: 25 });
  });
});
