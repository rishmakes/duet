import { describe, expect, it } from "vitest";
import { copyCount, copyPlaces } from "./repeat";
import { runCommand } from "../commands";
import { emptyDoc } from "./types";
import type { El } from "./types";
import { elAt } from "./time";
import { parseDoc, serializeDoc } from "./serialize";

const box = (props: Partial<El>): El => {
  const doc = runCommand(emptyDoc(), "create_element", { type: "rect", id: "r", x: 0, y: 0, width: 100, height: 50 });
  return { ...doc.elements.r, ...props };
};
const where = (p: { m: { a: number; b: number; c: number; d: number; e: number; f: number } }, x: number, y: number) => ({ x: p.m.a * x + p.m.c * y + p.m.e, y: p.m.b * x + p.m.d * y + p.m.f });

describe("Copies (#528)", () => {
  it("is off on a new shape and draws it once", () => {
    const el = box({});
    expect(copyCount(el)).toBe(1);
    expect(copyPlaces(el, 0, 0)).toHaveLength(1);
  });

  it("moves each copy one step further, and fades toward the last", () => {
    const places = copyPlaces(box({ repeat: 3, repeatX: 120, repeatY: 10, repeatFade: 50 }), 0, 0);
    expect(places.map((p) => where(p, 0, 0))).toEqual([
      { x: 0, y: 0 },
      { x: 120, y: 10 },
      { x: 240, y: 20 },
    ]);
    expect(places.map((p) => p.alpha)).toEqual([1, 0.75, 0.5]);
  });

  it("turns and grows each copy around the anchor point, adding up", () => {
    // turned a quarter each time around its middle (50, 25): the middle stays put
    const turned = copyPlaces(box({ repeat: 3, repeatTurn: 90 }), 0, 0);
    for (const p of turned) {
      const mid = where(p, 50, 25);
      expect(mid.x).toBeCloseTo(50);
      expect(mid.y).toBeCloseTo(25);
    }
    expect(where(turned[2], 100, 25).x).toBeCloseTo(0); // two quarter turns face the other way
    const grown = copyPlaces(box({ repeat: 3, repeatScale: 50 }), 0, 0);
    expect(grown[2].m.a).toBeCloseTo(0.25);
  });

  it("keeps the count between 1 and 200, and whole", () => {
    expect(copyCount({ repeat: 0 })).toBe(1);
    expect(copyCount({ repeat: 3.6 })).toBe(4);
    expect(copyCount({ repeat: 5000 })).toBe(200);
  });

  it("can be animated, saves only when on, and opens again the same", () => {
    const moving = box({ repeat: 2, keys: { repeatTurn: [{ t: 0, v: 0, ease: "linear" }, { t: 1, v: 30, ease: "linear" }] } });
    expect(elAt(moving, 0.5).repeatTurn).toBeCloseTo(15);
    let doc = runCommand(emptyDoc(), "create_element", { type: "ellipse", id: "e", x: 0, y: 0, width: 40, height: 40 });
    expect(serializeDoc(doc)).not.toContain("repeat");
    doc = runCommand(doc, "set_props", { ids: ["e"], props: { repeat: 5, repeatX: 50, repeatScale: 90, repeatFade: 80 } });
    expect(parseDoc(serializeDoc(doc)).elements.e).toMatchObject({ repeat: 5, repeatX: 50, repeatScale: 90, repeatFade: 80 });
  });
});
