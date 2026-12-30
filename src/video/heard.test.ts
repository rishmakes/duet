import { describe, expect, it } from "vitest";
import type { Doc, El } from "../document/types";
import { holes, shouldBe } from "./heard";
import type { Heard } from "./heard";

const play = (loud: (t: number) => [number, number]): Heard[] => Array.from({ length: 400 }, (_, i) => ({ t: i / 20, want: loud(i / 20)[0], got: loud(i / 20)[1] }));

// 31 Dec: a clip went silent 5.3 s in while the picture ran on, and every check passed, as none of them listened (#439)
describe("a sound that stops while the picture plays on is found", () => {
  it("a voice that is heard has no holes", () => {
    expect(holes(play(() => [0.3, 0.28]))).toEqual([]);
  });
  it("a voice cut off at 5.3 s and back at 15 s is one hole, over its pauses", () => {
    const [h, ...more] = holes(play((t) => (t > 9 && t < 10 ? [0, 0] : [0.3, t < 5.3 || t >= 15 ? 0.3 : 0])));
    expect(more).toEqual([]);
    expect(h.from).toBeCloseTo(5.35, 1);
    expect(h.to).toBeCloseTo(14.95, 1);
  });
  it("a pause in the footage, or a moment measured a little late, is no hole", () => {
    expect(holes(play((t) => (t > 5 ? [0, 0] : [0.3, 0.3])))).toEqual([]);
    expect(holes(play((t) => [0.3, t > 5 && t < 5.15 ? 0 : 0.3]))).toEqual([]);
  });
  it("what should be heard follows where the clip was cut from and its volume", () => {
    const el = (o: Partial<El>) => ({ type: "video", src: "a.mov", name: "a", clipFrom: 0, speed: 1, volume: 1, keys: {}, fadeIn: 0, fadeOut: 0, ...o }) as unknown as El;
    const scene = el({ id: "s", type: "frame", duration: 10 });
    const d = { elements: { s: scene, a: el({ id: "a", parentId: "s", start: 2, end: 6, clipFrom: 1, volume: 0.5 }) } } as unknown as Doc;
    const loud = new Uint8Array(100);
    loud[40] = 255; // 2 s into the file, which plays at 3 s
    const at = (t: number) => shouldBe(d, scene, d.elements.a, loud, t);
    expect(at(3.01)).toBeCloseTo(0.5);
    expect(at(3.1)).toBe(0);
    expect(at(1)).toBe(0);
  });
});
