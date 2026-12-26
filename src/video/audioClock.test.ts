import { describe, expect, it } from "vitest";
import { PIECE, piecesOf, planSounds } from "./audioClock";
import type { Doc, El } from "../document/types";

const el = (o: Partial<El>) => ({ type: "sound", src: "a.mp3", clipFrom: 0, speed: 1, volume: 1, keys: {}, fadeIn: 0, fadeOut: 0, start: 0, end: 0, ...o }) as unknown as El;
const scene = el({ id: "s", type: "frame", duration: 10 });
const doc = (...els: El[]) => ({ elements: Object.fromEntries([scene, ...els].map((e) => [e.id, e])) }) as unknown as Doc;
const ready = () => true;
const len = () => 30;

describe("planSounds", () => {
  it("a cut clip's two halves meet exactly: the second begins at the file moment the first ends", () => {
    const d = doc(el({ id: "a", start: 0, end: 4 }), el({ id: "b", start: 4, end: 10, clipFrom: 4 }));
    const [a, b] = planSounds(d, scene, 0, ["a", "b"], ready, len);
    expect(a.after).toBe(0);
    expect(b.after).toBe(4);
    expect(a.offset + a.length).toBe(b.offset);
  });
  it("playing from the middle of a clip starts it at its place in the file", () => {
    const d = doc(el({ id: "a", start: 2, end: 8, clipFrom: 5 }));
    const [a] = planSounds(d, scene, 3, ["a"], ready, len);
    expect(a.after).toBe(0);
    expect(a.offset).toBe(6);
    expect(a.length).toBe(5);
  });
  it("leaves out what is already over, and stops at the end of the file", () => {
    const d = doc(el({ id: "a", start: 0, end: 2 }), el({ id: "b", start: 0, end: 10, clipFrom: 25 }));
    const plan = planSounds(d, scene, 3, ["a", "b"], ready, len);
    expect(plan.map((p) => p.id)).toEqual(["b"]);
    expect(plan[0].length).toBe(2);
  });
});

// files over 10 minutes or 300 MB played outside the one clock, so their cuts could slip (#439)
describe("a long file in pieces", () => {
  it("covers a part of the file with no gap and no overlap, piece by piece", () => {
    const parts = piecesOf(35, 50);
    expect(parts.map((p) => p.n)).toEqual([1, 2, 3, 4]);
    expect(parts[0]).toEqual({ n: 1, from: 15, length: 5, after: 0 });
    let sum = 0;
    for (const p of parts) {
      expect(p.after).toBeCloseTo(sum);
      sum += p.length;
    }
    expect(sum).toBeCloseTo(50);
    expect(parts[3]).toEqual({ n: 4, from: 0, length: 5, after: 45 });
  });

  it("a part inside one piece is one piece; an hour is 180 of them", () => {
    expect(piecesOf(PIECE * 2 + 1, 3)).toEqual([{ n: 2, from: 1, length: 3, after: 0 }]);
    expect(piecesOf(0, 3600)).toHaveLength(3600 / PIECE);
  });
});

// a clip with changed speed played outside the one clock (#439)
describe("a clip with changed speed on the clock", () => {
  it("is heard from its sound made at that speed, a moment of the file at that moment over the speed", () => {
    const doc = {
      elements: {
        f: { id: "f", type: "frame", duration: 20, childIds: ["s"], parentId: null },
        s: { id: "s", type: "sound", src: "/a.m4a", speed: 2, clipFrom: 10, start: 0, end: 5, parentId: "f", keys: {}, fadeIn: 0, fadeOut: 0, volume: 1 },
      },
    } as unknown as Doc;
    const [p] = planSounds(doc, doc.elements.f as El, 1, ["s"], () => true, () => 100);
    // one second in, the file is at 10 + 2 = 12 s, which sits at 6 s of the sound made at double speed
    expect(p.src).toBe("/a.m4a@2");
    expect(p.offset).toBeCloseTo(6);
    expect(p.length).toBeCloseTo(4);
  });
});
