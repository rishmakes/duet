import { openTracks } from "./oldTracks";
import { describe, expect, it } from "vitest";
import { runCommand } from "../commands";
import { CUT_CONTROLS, CUT_GROUPS, allControls, clipBefore, controlsHelp, controlsMoved, controlsLine, cutLookAt, cutsIn, holdsStill, moveSpan, seamsIn, shownSpanOf } from "./moves";
import { parseDoc, serializeDoc } from "./serialize";
import { docAt } from "./time";
import { CUT_MOVES, emptyDoc } from "./types";
import type { Doc } from "./types";

/** A 10 s scene with two clips end to end at 4 s on one track, and a third on another track. */
function scene(): Doc {
  let d = emptyDoc();
  d = runCommand(d, "create_element", { id: "s", type: "frame", x: 0, y: 0, width: 100, height: 100 });
  d = runCommand(d, "create_element", { id: "a", type: "video", parentId: "s", x: 0, y: 0, width: 100, height: 100 });
  d = runCommand(d, "create_element", { id: "b", type: "video", parentId: "s", x: 0, y: 0, width: 100, height: 100 });
  d = runCommand(d, "create_element", { id: "c", type: "video", parentId: "s", x: 0, y: 0, width: 100, height: 100 });
  const el = structuredClone(d.elements);
  el.s.duration = 10;
  Object.assign(el.a, { start: 0, end: 4, clipFrom: 1, src: "a.mp4" });
  Object.assign(el.b, { start: 4, end: 10, clipFrom: 2, src: "b.mp4" });
  Object.assign(el.c, { start: 4, end: 10, src: "c.mp4", track: "other" });
  return { ...d, elements: el };
}

const at = (d: Doc, t: number) => docAt(d, "s", t);

describe("transitions at a cut", () => {
  it("finds the clip on the other side of a cut, only on the same track", () => {
    const d = scene();
    expect(clipBefore(d, d.elements.b, d.elements.s)?.id).toBe("a");
    expect(clipBefore(d, d.elements.c, d.elements.s)).toBeNull();
    expect(clipBefore(d, d.elements.a, d.elements.s)).toBeNull();
    expect(cutsIn(d, d.elements.s)).toEqual(["b"]);
  });

  it("finds each cut once, with its two clips and its moment, and the time its transition takes around it", () => {
    let d = scene();
    const seams = seamsIn(d, d.elements.s);
    expect(seams.map((s) => [s.a.id, s.b.id, s.at])).toEqual([["a", "b", 4]]);
    // asked again for the same design, the same answer, worked out once
    expect(seamsIn(d, d.elements.s)).toBe(seams);
    d = runCommand(d, "set_transition", { ids: ["b"], kind: "dissolve", seconds: 1 });
    const { a, b, at } = seamsIn(d, d.elements.s)[0];
    expect(moveSpan(b.cutIn!, a, b, at, d.elements.s)).toEqual({ from: 3.5, to: 4.5 });
  });

  it("sets and takes away a transition, and only where there is a cut", () => {
    let d = scene();
    d = runCommand(d, "set_transition", { ids: ["b", "c"], kind: "dissolve" });
    expect(d.elements.b.cutIn).toEqual({ kind: "dissolve", seconds: 0.5 });
    expect(d.elements.c.cutIn).toBeUndefined();
    d = runCommand(d, "set_transition", { ids: ["b"], kind: "dip-black" });
    expect(d.elements.b.cutIn).toEqual({ kind: "dip-black", seconds: 0.5 });
    d = runCommand(d, "set_transition", { ids: ["b"], kind: "dip-black", seconds: 9 });
    expect(d.elements.b.cutIn?.seconds).toBe(2);
    const before = d;
    d = runCommand(d, "set_transition", { ids: ["b"], kind: "cut" });
    expect(d.elements.b.cutIn).toBeUndefined();
    expect(before.elements.b.cutIn).toBeDefined();
  });

  it("a dissolve shows both clips around the cut, the front one fading, and keeps the clips in place", () => {
    const d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "dissolve", seconds: 1 });
    expect(shownSpanOf(d, d.elements.a, d.elements.s)).toEqual({ start: 0, end: 4.5 });
    expect(shownSpanOf(d, d.elements.b, d.elements.s)).toEqual({ start: 3.5, end: 10 });
    expect(d.elements.a.end).toBe(4);
    expect(at(d, 3.4).elements.s.childIds).toEqual(["a"]);
    const mid = at(d, 4);
    expect(mid.elements.s.childIds).toEqual(["a", "b", "c"]);
    expect(mid.elements.a.opacity).toBe(1);
    expect(mid.elements.b.opacity).toBeCloseTo(0.5);
    expect(at(d, 3.75).elements.b.opacity).toBeLessThan(0.5);
    expect(at(d, 4.5).elements.s.childIds).toEqual(["b", "c"]);
    expect(at(d, 5).elements.b.opacity).toBe(1);
  });

  it("a file with a layer drawn between two clips of one track opens with their cut split, as it looked, and in Motion a layer now goes past both (#238, #399)", () => {
    let d = scene();
    d = runCommand(d, "set_transition", { ids: ["b"], kind: "dissolve" });
    d = runCommand(d, "create_element", { id: "t", type: "text", parentId: "s", x: 0, y: 0, width: 100, height: 20, props: { text: "Title" } });
    const el = structuredClone(d.elements);
    el.s.tracks = [
      { id: "t1", name: "Track 1" },
      { id: "t2", name: "Track 2" },
    ];
    Object.assign(el.a, { track: "t1" });
    Object.assign(el.b, { track: "t1" });
    Object.assign(el.c, { track: "t1", start: 0, end: 0.1 });
    Object.assign(el.t, { track: "t2", start: 0, end: 10 });
    // drawn over the clip going out and under the one coming in: one track cannot hold both, so Edit splits them
    el.s.childIds = ["a", "t", "b", "c"];
    const split = structuredClone({ ...d, elements: el });
    openTracks(split, "s");
    expect(split.elements.s.childIds.filter((id) => id !== "c")).toEqual(["a", "t", "b"]);
    expect(clipBefore(split, split.elements.b, split.elements.s)).toBeNull();
    expect(cutsIn(split, split.elements.s)).not.toContain("b");
    expect(cutLookAt(split, split.elements.a, split.elements.s, 4.1)).toBeNull();
    // on one track the two stay together: a title sent back goes behind both, and their transition plays on
    const one: Doc = { ...d, elements: { ...el, s: { ...el.s, tracks: [...el.s.tracks!].reverse(), childIds: ["a", "b", "c", "t"] } } };
    const back = runCommand(one, "reparent_elements", { ids: ["t"], parentId: "s", index: 1 });
    expect(back.elements.s.childIds[0]).toBe("t");
    expect(back.elements.a.track).toBe(back.elements.b.track);
    expect(clipBefore(back, back.elements.b, back.elements.s)?.id).toBe("a");
    expect(back.elements.b.cutIn?.kind).toBe("dissolve");
  });

  it("a dissolve is never longer than the shorter clip", () => {
    let d = scene();
    d = { ...d, elements: { ...d.elements, b: { ...d.elements.b, end: 4.6 } } };
    d = runCommand(d, "set_transition", { ids: ["b"], kind: "dissolve", seconds: 2 });
    expect(shownSpanOf(d, d.elements.b, d.elements.s)).toEqual({ start: 3.7, end: 4.6 });
  });

  it("a dip covers the clip going out with colour up to the cut, then uncovers the one coming in", () => {
    const d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "dip-white", seconds: 1 });
    expect(shownSpanOf(d, d.elements.a, d.elements.s)).toEqual({ start: 0, end: 4 });
    expect(at(d, 3).elements.a.wash).toBeUndefined();
    expect(at(d, 3.75).elements.a.wash?.amount).toBeCloseTo(0.5);
    expect(at(d, 3.75).elements.a.wash?.color).toBe("#ffffff");
    expect(at(d, 4).elements.b.wash?.amount).toBeCloseTo(1);
    expect(at(d, 4.25).elements.b.wash?.amount).toBeCloseTo(0.5);
    expect(at(d, 4.6).elements.b.wash).toBeUndefined();
    expect(cutLookAt(d, d.elements.c, d.elements.s, 4)).toBeNull();
  });

  it("an additive dissolve adds the clip coming in onto the one going out, both whole at the cut, then the first sinks away", () => {
    const d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "dissolve-add", seconds: 1 });
    // both clips show around the cut, from the footage past each end, and the clips keep their places
    expect(shownSpanOf(d, d.elements.a, d.elements.s)).toEqual({ start: 0, end: 4.5 });
    expect(shownSpanOf(d, d.elements.b, d.elements.s)).toEqual({ start: 3.5, end: 10 });
    expect(holdsStill(d, d.elements.b, d.elements.s, (src) => (src === "a.mp4" ? 5.2 : 20))).toBe(true);
    // b is in front, so b carries the mix and draws a with it; a carries nothing and never fades on its own
    const mixAt = (t: number) => at(d, t).elements.b.mix;
    expect(mixAt(3.5)).toEqual({ with: "a", own: 0, other: 1 });
    expect(mixAt(3.75)).toEqual({ with: "a", own: 0.5, other: 1 });
    expect(mixAt(4)).toEqual({ with: "a", own: 1, other: 1 });
    expect(mixAt(4.25)?.other).toBeCloseTo(0.5);
    expect(mixAt(4.25)?.own).toBe(1);
    expect(mixAt(4.499)?.other).toBeCloseTo(0, 3);
    // past the transition a plain picture again; neither clip ever dims through its opacity
    expect(mixAt(4.5)).toBeUndefined();
    expect(mixAt(3.4)).toBeUndefined();
    for (const t of [3.5, 3.75, 4, 4.25]) {
      expect(at(d, t).elements.a.mix).toBeUndefined();
      expect(at(d, t).elements.a.opacity).toBe(1);
      expect(at(d, t).elements.b.opacity).toBe(1);
    }
  });

  it("in an additive dissolve the clip in front carries the mix, whichever side of the cut it is", () => {
    let d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "dissolve-add", seconds: 1 });
    d = { ...d, elements: { ...d.elements, s: { ...d.elements.s, childIds: ["b", "a", "c"] } } };
    expect(at(d, 3.75).elements.a.mix).toEqual({ with: "b", own: 1, other: 0.5 });
    expect(at(d, 3.75).elements.b.mix).toBeUndefined();
  });

  it("a film dissolve mixes the two clips as light, by shares that always add up to the whole picture", () => {
    const d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "dissolve-film", seconds: 1 });
    expect(shownSpanOf(d, d.elements.a, d.elements.s)).toEqual({ start: 0, end: 4.5 });
    expect(shownSpanOf(d, d.elements.b, d.elements.s)).toEqual({ start: 3.5, end: 10 });
    const mixAt = (t: number) => at(d, t).elements.b.mix;
    expect(mixAt(3.5)).toEqual({ with: "a", own: 0, other: 1, light: true });
    expect(mixAt(4)).toEqual({ with: "a", own: 0.5, other: 0.5, light: true });
    // the same easing as a dissolve: slow at both ends
    expect(mixAt(3.75)?.own).toBeLessThan(0.25);
    for (const t of [3.6, 3.75, 4.1, 4.4]) {
      const m = mixAt(t)!;
      expect(m.own + m.other).toBeCloseTo(1);
      expect(at(d, t).elements.a.mix).toBeUndefined();
      expect(at(d, t).elements.b.opacity).toBe(1);
    }
    expect(mixAt(4.5)).toBeUndefined();
  });

  it("a smooth zoom in is one zoom through the cut: the first clip grows into a blur, the next carries on from small and settles", () => {
    const d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "zoom-in" });
    // a new one lasts the usual 0.4 s, and it is a cut in the middle, so neither clip shows past its own end
    expect(d.elements.b.cutIn).toEqual({ kind: "zoom-in", seconds: 0.4 });
    expect(shownSpanOf(d, d.elements.a, d.elements.s)).toEqual({ start: 0, end: 4 });
    expect(shownSpanOf(d, d.elements.b, d.elements.s)).toEqual({ start: 4, end: 10 });
    const zoomOf = (id: string, t: number) => at(d, t).elements[id]?.camera;
    // whole and sharp where it starts; the clip coming in has no zoom before the cut
    expect(zoomOf("a", 3.801)!.scale).toBeCloseTo(1, 4);
    expect(zoomOf("a", 3.801)!.blur).toBeCloseTo(0, 4);
    expect(zoomOf("a", 3.79)).toBeUndefined();
    expect(zoomOf("b", 3.9)).toBeUndefined();
    // the first clip grows faster and faster: each step bigger than the last, blur rising with the speed
    const out = [3.85, 3.9, 3.95, 3.999].map((t) => zoomOf("a", t)!);
    for (let i = 1; i < out.length; i++) {
      expect(out[i].scale).toBeGreaterThan(out[i - 1].scale);
      expect(out[i].blur).toBeGreaterThan(out[i - 1].blur);
    }
    expect(out[3].scale).toBeCloseTo(2.5, 1);
    // the next clip picks up the same zoom, small, at its fastest, then slows and settles whole and sharp
    const cut = zoomOf("b", 4)!;
    expect(cut.scale).toBeCloseTo(0.4);
    expect(cut.blur).toBeCloseTo(out[3].blur, 2);
    expect(cut.blur).toBeGreaterThan(0.3);
    expect(cut.blur).toBeLessThan(0.45);
    expect(zoomOf("b", 4.1)!.scale).toBeGreaterThan(cut.scale);
    expect(zoomOf("b", 4.1)!.blur).toBeLessThan(cut.blur);
    expect(zoomOf("b", 4.199)!.scale).toBeCloseTo(1, 3);
    // past the transition a plain picture again, never dimmed
    expect(zoomOf("b", 4.2)).toBeUndefined();
    for (const t of [3.9, 4, 4.1]) expect(at(d, t).elements.b.opacity).toBe(1);
  });

  it("a smooth zoom out is the same zoom the other way: the first clip shrinks into a blur, the next comes in big and settles", () => {
    const d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "zoom-out" });
    expect(d.elements.b.cutIn).toEqual({ kind: "zoom-out", seconds: 0.4 });
    expect(shownSpanOf(d, d.elements.a, d.elements.s)).toEqual({ start: 0, end: 4 });
    const zoomOf = (id: string, t: number) => at(d, t).elements[id]?.camera;
    const inward = runCommand(scene(), "set_transition", { ids: ["b"], kind: "zoom-in" });
    for (const [id, t] of [["a", 3.9], ["a", 3.999], ["b", 4], ["b", 4.1]] as const) {
      const z = zoomOf(id, t)!;
      const mirror = at(inward, t).elements[id].camera!;
      // exactly the zoom in turned round: one over its size, and its smear pointing outward
      expect(z.scale).toBeCloseTo(1 / mirror.scale, 6);
      expect(Math.log(1 - z.blur)).toBeCloseTo(-Math.log(1 - mirror.blur), 6);
      expect(z.blur).toBeLessThan(0);
    }
    expect(zoomOf("a", 3.999)!.scale).toBeCloseTo(0.4, 1);
    expect(zoomOf("b", 4)!.scale).toBeCloseTo(2.5);
    expect(zoomOf("b", 4.199)!.scale).toBeCloseTo(1, 3);
    expect(zoomOf("b", 4.2)).toBeUndefined();
  });

  it("a whip pan slides the first clip off to the left in a streak and the next one in from the right, settling sharp", () => {
    const d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "whip-pan" });
    expect(d.elements.b.cutIn).toEqual({ kind: "whip-pan", seconds: 0.4 });
    expect(shownSpanOf(d, d.elements.a, d.elements.s)).toEqual({ start: 0, end: 4 });
    const camOf = (id: string, t: number) => at(d, t).elements[id]?.camera;
    const shiftOf = (id: string, t: number) => camOf(id, t)!.shift![0];
    const smearOf = (id: string, t: number) => camOf(id, t)!.smear![0];
    // still and sharp where it starts, never zoomed
    expect(shiftOf("a", 3.801)).toBeCloseTo(0, 4);
    expect(smearOf("a", 3.801)).toBeCloseTo(0, 4);
    expect(camOf("a", 3.9)!.scale).toBe(1);
    expect(camOf("b", 3.9)).toBeUndefined();
    // leaves to the left faster and faster, the streak growing with the speed
    const out = [3.85, 3.9, 3.95, 3.999];
    for (let i = 1; i < out.length; i++) {
      expect(shiftOf("a", out[i])).toBeLessThan(shiftOf("a", out[i - 1]));
      expect(smearOf("a", out[i])).toBeLessThan(smearOf("a", out[i - 1]));
    }
    expect(shiftOf("a", 3.999)).toBeCloseTo(-1, 1);
    // the next clip arrives a width to the right, streaking the same at the cut, then slows into place
    expect(shiftOf("b", 4)).toBeCloseTo(1);
    expect(smearOf("b", 4)).toBeCloseTo(smearOf("a", 3.999), 2);
    expect(smearOf("b", 4)).toBeLessThan(-0.4);
    expect(shiftOf("b", 4.1)).toBeLessThan(shiftOf("b", 4));
    expect(shiftOf("b", 4.1)).toBeGreaterThan(0);
    expect(shiftOf("b", 4.199)).toBeCloseTo(0, 3);
    expect(camOf("b", 4.2)).toBeUndefined();
    for (const t of [3.9, 4, 4.1]) expect(at(d, t).elements.b.opacity).toBe(1);
  });

  it("a push slides both clips left together, side by side, the next one pushing the first away", () => {
    const d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "push" });
    expect(d.elements.b.cutIn).toEqual({ kind: "push", seconds: 0.5 });
    // both clips show for the whole push, from the footage past each end of the cut
    expect(shownSpanOf(d, d.elements.a, d.elements.s)).toEqual({ start: 0, end: 4.25 });
    expect(shownSpanOf(d, d.elements.b, d.elements.s)).toEqual({ start: 3.75, end: 10 });
    const camOf = (id: string, t: number) => at(d, t).elements[id]!.camera!;
    for (const t of [3.76, 3.9, 4, 4.1, 4.24]) {
      const a = camOf("a", t);
      const b = camOf("b", t);
      // always exactly one width apart, see-through past each picture, so the two make one strip
      expect(b.shift![0] - a.shift![0]).toBeCloseTo(1, 6);
      expect(a.clear && b.clear).toBe(true);
      expect(a.smear).toEqual(b.smear);
    }
    expect(camOf("a", 3.751).shift![0]).toBeCloseTo(0, 3);
    expect(camOf("a", 4).shift![0]).toBeCloseTo(-0.5, 6);
    expect(camOf("b", 4.249).shift![0]).toBeCloseTo(0, 3);
    // quickest, and most streaked, with the seam in the middle
    expect(camOf("a", 4).smear![0]).toBeLessThan(camOf("a", 3.85).smear![0]);
    expect(camOf("a", 4).smear![0]).toBeLessThan(camOf("a", 4.15).smear![0]);
    expect(at(d, 4.25).elements.b.camera).toBeUndefined();
  });

  it("a smooth spin is one clockwise turn through the cut, growing a little toward it, settling upright", () => {
    const d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "spin" });
    expect(d.elements.b.cutIn).toEqual({ kind: "spin", seconds: 0.4 });
    expect(shownSpanOf(d, d.elements.a, d.elements.s)).toEqual({ start: 0, end: 4 });
    const camOf = (id: string, t: number) => at(d, t).elements[id]?.camera;
    expect(camOf("a", 3.801)!.turn).toBeCloseTo(0, 3);
    expect(camOf("a", 3.801)!.scale).toBeCloseTo(1, 3);
    expect(camOf("b", 3.9)).toBeUndefined();
    const out = [3.85, 3.9, 3.95, 3.999].map((t) => camOf("a", t)!);
    for (let i = 1; i < out.length; i++) {
      expect(out[i].turn!).toBeGreaterThan(out[i - 1].turn!);
      expect(out[i].spin!).toBeGreaterThan(out[i - 1].spin!);
      expect(out[i].scale).toBeGreaterThan(out[i - 1].scale);
    }
    expect(out[3].turn!).toBeGreaterThan(88);
    expect(out[3].scale).toBeCloseTo(1.15, 2);
    // the next clip carries on clockwise from a quarter turn back, at the same speed, and comes upright
    const cut = camOf("b", 4)!;
    expect(cut.turn!).toBeCloseTo(-90);
    expect(cut.spin!).toBeCloseTo(out[3].spin!, -1);
    expect(camOf("b", 4.1)!.turn!).toBeGreaterThan(cut.turn!);
    expect(camOf("b", 4.199)!.turn!).toBeCloseTo(0, 1);
    expect(camOf("b", 4.199)!.scale).toBeCloseTo(1, 3);
    expect(camOf("b", 4.2)).toBeUndefined();
  });

  it("a crash zoom punches the first clip in hard, and the next lands with a short shake that dies away", () => {
    const d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "crash-zoom" });
    expect(d.elements.b.cutIn).toEqual({ kind: "crash-zoom", seconds: 0.4 });
    const camOf = (id: string, t: number) => at(d, t).elements[id]?.camera;
    // harder than a smooth zoom in
    const smooth = runCommand(scene(), "set_transition", { ids: ["b"], kind: "zoom-in" });
    expect(camOf("a", 3.99)!.scale).toBeGreaterThan(at(smooth, 3.99).elements.a.camera!.scale);
    expect(camOf("a", 3.999)!.scale).toBeGreaterThan(3.5);
    // lands a touch big and off centre, shakes both ways, and ends still, whole and in place
    const land = [4, 4.03, 4.06, 4.09, 4.12, 4.15, 4.18].map((t) => camOf("b", t)!);
    expect(land[0].scale).toBeCloseTo(1.08);
    const xs = land.map((c) => c.shift![0]);
    expect(Math.max(...xs)).toBeGreaterThan(0.01);
    expect(Math.min(...xs)).toBeLessThan(-0.005);
    const last = camOf("b", 4.199)!;
    expect(Math.abs(last.shift![0])).toBeLessThan(0.001);
    expect(last.scale).toBeCloseTo(1, 3);
    expect(camOf("b", 4.2)).toBeUndefined();
  });

  it("a directional blur streaks both clips sideways into and out of the cut without moving them", () => {
    const d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "blur-cut" });
    expect(d.elements.b.cutIn).toEqual({ kind: "blur-cut", seconds: 0.4 });
    const camOf = (id: string, t: number) => at(d, t).elements[id]?.camera;
    for (const [id, t] of [["a", 3.85], ["a", 3.999], ["b", 4], ["b", 4.15]] as const) {
      const c = camOf(id, t)!;
      // smeared evenly both ways, so the middle of the streak is where the picture always is
      expect(c.shift![0]).toBeCloseTo(c.smear![0] / 2, 9);
      expect(c.scale).toBe(1);
    }
    expect(camOf("a", 3.801)!.smear![0]).toBeCloseTo(0, 4);
    expect(camOf("a", 3.999)!.smear![0]).toBeGreaterThan(camOf("a", 3.9)!.smear![0]);
    expect(camOf("b", 4)!.smear![0]).toBeCloseTo(0.25, 2);
    expect(camOf("b", 4.199)!.smear![0]).toBeCloseTo(0, 4);
    expect(camOf("b", 4.2)).toBeUndefined();
  });

  it("an exposure flash burns the first clip up to white fast and brings the next back out of it slower, on its own colour", () => {
    let d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "flash" });
    expect(d.elements.b.cutIn).toEqual({ kind: "flash", seconds: 0.4 });
    expect(shownSpanOf(d, d.elements.a, d.elements.s)).toEqual({ start: 0, end: 4 });
    const expOf = (dd: typeof d, id: string, t: number) => at(dd, t).elements[id]?.grade?.exposure;
    // untouched before it starts and after it ends
    expect(expOf(d, "a", 3.79)).toBeUndefined();
    expect(expOf(d, "b", 4.2)).toBeUndefined();
    // rises faster and faster to five stops on the cut, then falls back
    const up = [3.85, 3.9, 3.95, 3.999].map((t) => expOf(d, "a", t)!);
    for (let i = 1; i < up.length; i++) expect(up[i]).toBeGreaterThan(up[i - 1]);
    expect(up[0]).toBeLessThan(0.2);
    expect(up[3]).toBeGreaterThan(4.8);
    expect(expOf(d, "b", 4)).toBeCloseTo(5);
    // and the cut itself is pure white, the white gone again soon after
    expect(at(d, 4).elements.b.wash).toEqual({ color: "#ffffff", amount: 1 });
    expect(at(d, 4.1).elements.b.wash!.amount).toBeLessThan(0.1);
    // the fade is slower than the rise: a quarter of the way out it is brighter than a quarter of the way in
    expect(expOf(d, "b", 4.05)!).toBeGreaterThan(expOf(d, "a", 3.95)!);
    expect(expOf(d, "b", 4.199)!).toBeLessThan(0.01);
    // never dimmed, and a clip's own colour is kept under the flash
    expect(at(d, 4.1).elements.b.opacity).toBe(1);
    d = runCommand(d, "set_grade", { ids: ["b"], grade: { exposure: 1, contrast: 20 } });
    expect(at(d, 4.1).elements.b.grade!.exposure).toBeCloseTo(1 + expOf(runCommand(scene(), "set_transition", { ids: ["b"], kind: "flash" }), "b", 4.1)!);
    expect(at(d, 4.1).elements.b.grade!.contrast).toBe(20);
    expect(d.elements.b.grade!.exposure).toBe(1);
  });

  it("a light sweep carries a soft band of light across both clips, brightest over the cut", () => {
    const d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "light-sweep" });
    expect(d.elements.b.cutIn).toEqual({ kind: "light-sweep", seconds: 0.5 });
    expect(shownSpanOf(d, d.elements.a, d.elements.s)).toEqual({ start: 0, end: 4 });
    const washOf = (id: string, t: number) => at(d, t).elements[id]?.wash;
    expect(washOf("b", 3.9)).toBeUndefined();
    // the band crosses from the top left to the bottom right without stopping
    const marks = [["a", 3.8], ["a", 3.9], ["a", 3.999], ["b", 4], ["b", 4.1], ["b", 4.2]] as const;
    const ats = marks.map(([id, t]) => washOf(id, t)!.band!.at);
    for (let i = 1; i < ats.length; i++) expect(ats[i]).toBeGreaterThanOrEqual(ats[i - 1]);
    expect(washOf("a", 3.751)!.band!.at).toBeLessThan(0);
    expect(washOf("b", 4.249)!.band!.at).toBeGreaterThan(1);
    // over the middle, and at its brightest, on the cut, where the whole picture is brighter too
    expect(washOf("b", 4)!.band!.at).toBeCloseTo(0.5);
    expect(washOf("b", 4)!.amount).toBeCloseTo(0.9);
    expect(washOf("b", 4)!.amount).toBeGreaterThan(washOf("b", 4.15)!.amount);
    expect(at(d, 4).elements.b.grade!.exposure).toBeCloseTo(1);
    expect(washOf("b", 4.25)).toBeUndefined();
  });

  it("a luma fade brings the next clip in by its brightness, brightest parts first, over the first clip", () => {
    const d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "luma-fade" });
    // a new one lasts a second, and like a dissolve both clips show for all of it
    expect(d.elements.b.cutIn).toEqual({ kind: "luma-fade", seconds: 1 });
    expect(shownSpanOf(d, d.elements.a, d.elements.s)).toEqual({ start: 0, end: 4.5 });
    expect(shownSpanOf(d, d.elements.b, d.elements.s)).toEqual({ start: 3.5, end: 10 });
    const revealOf = (id: string, t: number) => at(d, t).elements[id]?.reveal;
    // the clip behind stays whole
    for (const t of [3.6, 4, 4.4]) expect(revealOf("a", t)).toBeUndefined();
    // at the start nothing of the next clip shows, not even white; at the end all of it, even black
    expect(revealOf("b", 3.5001)!.at).toBeGreaterThan(1 + 0.15 - 0.01);
    expect(revealOf("b", 4.4999)!.at).toBeLessThan(-0.15 + 0.01);
    expect(revealOf("b", 4)!.at).toBeCloseTo(0.5);
    const ats = [3.6, 3.8, 4, 4.2, 4.4].map((t) => revealOf("b", t)!.at);
    for (let i = 1; i < ats.length; i++) expect(ats[i]).toBeLessThan(ats[i - 1]);
    // never faded as a whole, so the picture never dims in the middle
    expect(at(d, 4).elements.b.opacity).toBe(1);
    expect(revealOf("b", 4.5)).toBeUndefined();
  });

  it("a gradient wipe brings the next clip in from the left with a soft edge, measured across it", () => {
    const d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "gradient-wipe" });
    expect(d.elements.b.cutIn).toEqual({ kind: "gradient-wipe", seconds: 1 });
    expect(shownSpanOf(d, d.elements.b, d.elements.s)).toEqual({ start: 3.5, end: 10 });
    const r = at(d, 4).elements.b.reveal!;
    // counted from 1 at the left edge, so the left shows first, and halfway across in the middle of the wipe
    expect(r.by).toBe("across");
    expect(r.flip).toBeUndefined();
    expect(r.toward).toEqual([1, 0]);
    expect(at(d, 4).elements.b.reveal!.soft).toBeCloseTo(0.15);
    expect(r.at).toBeCloseTo(0.5);
    const luma = runCommand(scene(), "set_transition", { ids: ["b"], kind: "luma-fade" });
    for (const t of [3.6, 4, 4.4]) expect(at(d, t).elements.b.reveal!.at).toBeCloseTo(at(luma, t).elements.b.reveal!.at, 9);
    expect(at(luma, 4).elements.b.reveal!.by).toBeUndefined();
    expect(at(d, 4).elements.a.reveal).toBeUndefined();
  });

  it("a lens warp zoom is the smooth zoom in, bending like a fisheye into the cut and flat again at its ends", () => {
    const d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "lens-warp" });
    expect(d.elements.b.cutIn).toEqual({ kind: "lens-warp", seconds: 0.4 });
    const zoom = runCommand(scene(), "set_transition", { ids: ["b"], kind: "zoom-in" });
    const camOf = (dd: typeof d, id: string, t: number) => at(dd, t).elements[id]?.camera;
    for (const [id, t] of [["a", 3.9], ["b", 4], ["b", 4.1]] as const) {
      expect(camOf(d, id, t)!.scale).toBeCloseTo(camOf(zoom, id, t)!.scale, 9);
      expect(camOf(d, id, t)!.blur).toBeCloseTo(camOf(zoom, id, t)!.blur, 9);
    }
    expect(camOf(d, "a", 3.801)!.warp).toBeCloseTo(0, 3);
    expect(camOf(d, "a", 3.95)!.warp!).toBeGreaterThan(camOf(d, "a", 3.9)!.warp!);
    expect(camOf(d, "b", 4)!.warp).toBeCloseTo(1);
    expect(camOf(d, "b", 4.199)!.warp).toBeCloseTo(0, 3);
  });

  it("a wave warp ripples both clips together and dissolves quickly inside the ripples", () => {
    const d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "wave-warp" });
    expect(d.elements.b.cutIn).toEqual({ kind: "wave-warp", seconds: 0.7 });
    expect(shownSpanOf(d, d.elements.a, d.elements.s)).toEqual({ start: 0, end: 4.35 });
    const waveOf = (id: string, t: number) => at(d, t).elements[id]!.camera!.wave!;
    // both clips ripple the same at the same moment, swelling to the fullest in the middle
    for (const t of [3.7, 3.9, 4, 4.2]) expect(waveOf("a", t)).toEqual(waveOf("b", t));
    expect(waveOf("a", 3.6501).amount).toBeCloseTo(0, 4);
    expect(waveOf("b", 4).amount).toBeCloseTo(0.04);
    expect(waveOf("b", 4.3499).amount).toBeCloseTo(0, 4);
    expect(waveOf("b", 4.1).phase).toBeGreaterThan(waveOf("b", 4).phase);
    // the next clip only shows in the middle quarter, then is whole
    expect(at(d, 3.9).elements.b.opacity).toBeCloseTo(0);
    expect(at(d, 4).elements.b.opacity).toBeCloseTo(0.5);
    expect(at(d, 4.1).elements.b.opacity).toBeCloseTo(1);
    expect(at(d, 4).elements.a.opacity).toBe(1);
  });

  it("an RGB split glitch breaks the first clip up in jumps into the cut, and the next snaps back together", () => {
    const d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "glitch" });
    expect(d.elements.b.cutIn).toEqual({ kind: "glitch", seconds: 0.4 });
    expect(shownSpanOf(d, d.elements.a, d.elements.s)).toEqual({ start: 0, end: 4 });
    const gOf = (id: string, t: number) => at(d, t).elements[id]?.camera;
    expect(gOf("a", 3.801)!.glitch).toBeLessThan(0.01);
    expect(gOf("a", 3.999)!.glitch).toBeGreaterThan(0.65);
    expect(gOf("b", 4)!.glitch).toBeGreaterThan(0.65);
    expect(gOf("b", 4.199)!.glitch).toBeLessThan(0.01);
    expect(gOf("b", 4.2)).toBeUndefined();
    // it holds a pattern for two pictures, then jumps to a new one
    expect(gOf("b", 4.001)!.seed).toBe(gOf("b", 4.03)!.seed);
    expect(gOf("b", 4.1)!.seed).not.toBe(gOf("b", 4.001)!.seed);
    // the light flickers with it, and the clips never fade
    expect(at(d, 4).elements.b.grade?.exposure).not.toBe(0);
    expect(at(d, 4).elements.b.opacity).toBe(1);
  });

  it("a film flicker changes the light and jolts the picture on every frame, strongest on the cut", () => {
    const d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "flicker" });
    expect(d.elements.b.cutIn).toEqual({ kind: "flicker", seconds: 0.3 });
    expect(shownSpanOf(d, d.elements.a, d.elements.s)).toEqual({ start: 0, end: 4 });
    const lights = [3.86, 3.9, 3.93, 3.96, 4.0, 4.03, 4.06, 4.1].map((t, i) => at(d, t).elements[i < 4 ? "a" : "b"].grade?.exposure ?? 0);
    // both brighter and darker, a new value each frame, never more than the most
    expect(Math.max(...lights)).toBeGreaterThan(0.05);
    expect(Math.min(...lights)).toBeLessThan(-0.05);
    expect(new Set(lights.map((l) => l.toFixed(4))).size).toBeGreaterThan(5);
    for (const l of lights) expect(Math.abs(l)).toBeLessThanOrEqual(1.2);
    // only a small jolt up or down, and none at the ends
    for (const t of [3.9, 4, 4.1]) {
      const c = at(d, t).elements[t < 4 ? "a" : "b"].camera!;
      expect(c.shift![0]).toBe(0);
      expect(Math.abs(c.shift![1])).toBeLessThanOrEqual(0.012);
    }
    expect(Math.abs(at(d, 3.8501).elements.a.camera!.shift![1])).toBeLessThan(0.001);
    expect(at(d, 4.15).elements.b.camera).toBeUndefined();
  });

  it("the moment of the cut always belongs to the clip coming in, whatever the length", () => {
    // halving some lengths lands a hair before the cut, which once left the cut's own picture with no transition at all
    for (const seconds of [0.3, 0.7, 0.9, 1.1]) {
      for (const kind of ["flicker", "zoom-in", "flash", "dip-black"] as const) {
        const d = runCommand(scene(), "set_transition", { ids: ["b"], kind, seconds });
        const b = at(d, 4).elements.b;
        expect(b.camera ?? b.wash ?? b.grade).toBeDefined();
      }
    }
  });

  it("split panels bring the next clip in as crisp panels, timed like the other wipes", () => {
    const d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "split-panels" });
    expect(d.elements.b.cutIn).toEqual({ kind: "split-panels", seconds: 0.8 });
    expect(shownSpanOf(d, d.elements.b, d.elements.s)).toEqual({ start: 3.6, end: 10 });
    const r = at(d, 4).elements.b.reveal!;
    expect(r).toEqual({ at: expect.closeTo(0.5), soft: 0.01, by: "panels", toward: [0, -1], pieces: 3 });
    expect(at(d, 3.6001).elements.b.reveal!.at).toBeGreaterThan(1);
    expect(at(d, 4.3999).elements.b.reveal!.at).toBeLessThan(0);
    expect(at(d, 4).elements.a.reveal).toBeUndefined();
  });

  it("an elastic stretch pulls the first clip off wide to the left, and the next snaps in, springs past and settles", () => {
    const d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "elastic" });
    expect(d.elements.b.cutIn).toEqual({ kind: "elastic", seconds: 0.4 });
    const camOf = (id: string, t: number) => at(d, t).elements[id]!.camera!;
    expect(camOf("a", 3.801).stretch![0]).toBeCloseTo(1, 3);
    expect(camOf("a", 3.999).stretch![0]).toBeGreaterThan(2.4);
    expect(camOf("a", 3.999).stretch![1]).toBe(1);
    expect(camOf("a", 3.999).shift![0]).toBeCloseTo(-0.6, 1);
    expect(camOf("a", 3.95).shift![0]).toBeLessThan(camOf("a", 3.9).shift![0]);
    // comes in from the right, wide, then springs past its place to the left before settling
    expect(camOf("b", 4).shift![0]).toBeCloseTo(0.6);
    expect(camOf("b", 4).stretch![0]).toBeCloseTo(2.5);
    const xs = [4.05, 4.1, 4.13, 4.16, 4.19].map((t) => camOf("b", t).shift![0]);
    expect(Math.min(...xs)).toBeLessThan(-0.01);
    expect(Math.abs(camOf("b", 4.1999).shift![0])).toBeLessThan(0.001);
    expect(camOf("b", 4.1999).stretch![0]).toBeCloseTo(1, 3);
  });

  it("a liquid melt runs both clips down in drips and dissolves inside them, timed like the wave warp", () => {
    const d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "melt", seconds: 0.7 });
    const wave = runCommand(scene(), "set_transition", { ids: ["b"], kind: "wave-warp" });
    expect(runCommand(scene(), "set_transition", { ids: ["b"], kind: "melt" }).elements.b.cutIn).toEqual({ kind: "melt", seconds: 0.8 });
    for (const t of [3.7, 3.9, 4, 4.2]) {
      const m = at(d, t).elements.b;
      const w = at(wave, t).elements.b;
      expect(m.opacity).toBeCloseTo(w.opacity, 9);
      expect(m.camera!.melt! / 0.3).toBeCloseTo(w.camera!.wave!.amount / 0.04, 9);
      expect(at(d, t).elements.a.camera!.melt).toBe(m.camera!.melt);
    }
    expect(at(d, 4).elements.b.camera!.melt).toBeCloseTo(0.3);
  });

  it("a film roll is a push upward, with a dark frame line between the two pictures", () => {
    const d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "film-roll" });
    expect(d.elements.b.cutIn).toEqual({ kind: "film-roll", seconds: 0.5 });
    expect(shownSpanOf(d, d.elements.b, d.elements.s)).toEqual({ start: 3.75, end: 10 });
    for (const t of [3.8, 4, 4.2]) {
      const a = at(d, t).elements.a.camera!;
      const b = at(d, t).elements.b.camera!;
      expect(a.shift![0]).toBe(0);
      // the next picture sits one height and the frame line below the first, both moving up together
      expect(b.shift![1] - a.shift![1]).toBeCloseTo(1.06, 9);
      expect(a.smear).toEqual(b.smear);
      expect(a.smear![1]).toBeLessThan(0);
    }
    expect(at(d, 4.2499).elements.b.camera!.shift![1]).toBeCloseTo(0, 3);
  });

  it("a scanline static rises into the cut and clears after it, with new snow on every picture", () => {
    const d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "static" });
    expect(d.elements.b.cutIn).toEqual({ kind: "static", seconds: 0.4 });
    const camOf = (id: string, t: number) => at(d, t).elements[id]?.camera;
    expect(camOf("a", 3.801)!.snow).toBeLessThan(0.01);
    expect(camOf("a", 3.95)!.snow!).toBeGreaterThan(camOf("a", 3.9)!.snow!);
    expect(camOf("b", 4)!.snow).toBeCloseTo(1);
    expect(camOf("b", 4.199)!.snow).toBeLessThan(0.01);
    expect(camOf("b", 4.001)!.seed).not.toBe(camOf("b", 4.04)!.seed);
    // only static: never moved, turned or broken into slices
    expect(camOf("b", 4)!.shift).toBeUndefined();
    expect(camOf("b", 4)!.glitch).toBeUndefined();
  });

  it("a circle opens the next clip from the middle with a crisp edge, timed like the other wipes", () => {
    const d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "circle" });
    expect(d.elements.b.cutIn).toEqual({ kind: "circle", seconds: 0.7 });
    expect(at(d, 4).elements.b.reveal).toEqual({ at: expect.closeTo(0.5), soft: 0.01, by: "circle" });
    expect(at(d, 3.6501).elements.b.reveal!.at).toBeGreaterThan(1);
    expect(at(d, 4.3499).elements.b.reveal!.at).toBeLessThan(0);
  });

  it("a strobe snaps between the two clips under white flashes, more and more often the next one", () => {
    const d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "strobe" });
    expect(d.elements.b.cutIn).toEqual({ kind: "strobe", seconds: 0.6 });
    expect(shownSpanOf(d, d.elements.b, d.elements.s)).toEqual({ start: 3.7, end: 10 });
    // one picture at a time, every 30th of a second, across the strobe
    const frames = Array.from({ length: 18 }, (_, i) => 3.7 + (i + 0.5) / 30);
    const next = frames.map((t) => at(d, t).elements.b.opacity);
    for (const o of next) expect([0, 1]).toContain(o);
    const firstHalf = next.slice(0, 9).reduce((a, b) => a + b, 0);
    const secondHalf = next.slice(9).reduce((a, b) => a + b, 0);
    expect(secondHalf).toBeGreaterThan(firstHalf);
    // it switches back and forth, not just once
    let switches = 0;
    for (let i = 1; i < next.length; i++) if (next[i] !== next[i - 1]) switches++;
    expect(switches).toBeGreaterThan(2);
    // flashes on every other picture in the middle
    const flashes = frames.filter((t) => (at(d, t).elements.b.wash?.amount ?? 0) > 0.3).length;
    expect(flashes).toBeGreaterThan(3);
    expect(flashes).toBeLessThan(12);
    expect(at(d, 4.3).elements.b.wash).toBeUndefined();
    expect(at(d, 4.3).elements.b.opacity).toBe(1);
  });

  it("the mix of a moment is never saved", () => {
    const d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "dissolve-add", seconds: 1 });
    const back = parseDoc(serializeDoc(at(d, 4)));
    expect(back.elements.b.mix).toBeUndefined();
    expect(back.elements.b.cutIn).toEqual({ kind: "dissolve-add", seconds: 1 });
  });

  it("a transition whose clips no longer touch does nothing", () => {
    let d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "dissolve" });
    d = { ...d, elements: { ...d.elements, b: { ...d.elements.b, start: 5 } } };
    expect(shownSpanOf(d, d.elements.a, d.elements.s)).toEqual({ start: 0, end: 4 });
    expect(at(d, 4.2).elements.s.childIds).toEqual(["c"]);
  });

  it("says when a dissolve holds a still picture because a file has no footage past the cut", () => {
    const d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "dissolve", seconds: 1 });
    // a.mp4 is used from 1 s to 5 s; b.mp4 starts at 2 s, so there is room before it
    expect(holdsStill(d, d.elements.b, d.elements.s, () => 20)).toBe(false);
    expect(holdsStill(d, d.elements.b, d.elements.s, (src) => (src === "a.mp4" ? 5.2 : 20))).toBe(true);
  });

  it("saves the transition, and old files and unknown ones open as plain cuts", () => {
    const d = runCommand(scene(), "set_transition", { ids: ["b"], kind: "dip-black", seconds: 0.8 });
    const back = parseDoc(serializeDoc(d));
    expect(back.elements.b.cutIn).toEqual({ kind: "dip-black", seconds: 0.8 });
    expect(serializeDoc(scene())).not.toContain("cutIn");
    const raw = JSON.parse(serializeDoc(d));
    raw.elements.b.cutIn = { kind: "page-curl", seconds: 1 };
    expect(parseDoc(JSON.stringify(raw)).elements.b.cutIn).toBeUndefined();
  });
});

describe("transition controls (#446)", () => {
  const put = (d: Doc, args: Record<string, unknown>) => runCommand(d, "set_transition", { ids: ["b"], ...args } as never);

  it("keeps only the controls a kind has, in range, and leaves out the usual ones", () => {
    const d = put(scene(), { kind: "push", dir: "up", strength: 1.5, color: "#123456" });
    expect(d.elements.b.cutIn).toEqual({ kind: "push", seconds: 0.5, dir: "up" });
    const z = put(scene(), { kind: "zoom-in", strength: 9 });
    expect(z.elements.b.cutIn?.strength).toBe(2);
    expect(put(scene(), { kind: "zoom-in", strength: 1 }).elements.b.cutIn).toEqual({ kind: "zoom-in", seconds: 0.4 });
    expect(put(scene(), { kind: "split-panels", count: 4.4 }).elements.b.cutIn?.count).toBe(4);
    expect(put(scene(), { kind: "light-sweep", angle: 400 }).elements.b.cutIn?.angle).toBe(40);
    expect(put(scene(), { kind: "dip-color", color: "not a colour" }).elements.b.cutIn?.color).toBeUndefined();
    expect(put(scene(), { kind: "gradient-wipe", dir: "sideways" }).elements.b.cutIn?.dir).toBeUndefined();
  });

  it("a control left out keeps its value, and null puts it back to usual", () => {
    const d = put(scene(), { kind: "elastic", dir: "down", strength: 0.5 });
    const longer = put(d, { kind: "elastic", seconds: 1 });
    expect(longer.elements.b.cutIn).toEqual({ kind: "elastic", seconds: 1, dir: "down", strength: 0.5 });
    expect(put(longer, { kind: "elastic", strength: null }).elements.b.cutIn).toEqual({ kind: "elastic", seconds: 1, dir: "down" });
  });

  it("changing the kind keeps the controls the new kind shares, and drops the rest", () => {
    const d = put(scene(), { kind: "whip-pan", dir: "up", strength: 1.5 });
    expect(put(d, { kind: "push" }).elements.b.cutIn).toEqual({ kind: "push", seconds: 0.4, dir: "up" });
    expect(put(d, { kind: "crash-zoom" }).elements.b.cutIn).toEqual({ kind: "crash-zoom", seconds: 0.4, strength: 1.5 });
    expect(put(d, { kind: "dissolve" }).elements.b.cutIn).toEqual({ kind: "dissolve", seconds: 0.4 });
  });

  it("copy, paste and Apply to all put exactly the same controls on, the usual ones too", () => {
    const from = put(scene(), { kind: "spin", flip: true, strength: 0.5 }).elements.b.cutIn!;
    const target = put(scene(), { kind: "spin", strength: 1.8 });
    const pasted = put(target, { kind: from.kind, seconds: from.seconds, ...allControls(from) });
    expect(pasted.elements.b.cutIn).toEqual(from);
    const plain = put(scene(), { kind: "spin" }).elements.b.cutIn!;
    expect(put(pasted, { kind: "spin", ...allControls(plain) }).elements.b.cutIn).toEqual(plain);
  });

  it("Reset puts every control back to its usual in one step, keeps the length, and names the step", () => {
    const d = put(scene(), { kind: "light-sweep", seconds: 1, color: "#d4a017", angle: 80, strength: 1.5 });
    expect(controlsMoved(d.elements.b.cutIn!)).toBe(true);
    const reset = put(d, { kind: "light-sweep", ...allControls({ kind: "light-sweep", seconds: 1 }), label: "Reset the light sweep" });
    expect(reset.elements.b.cutIn).toEqual({ kind: "light-sweep", seconds: 1 });
    expect(controlsMoved(reset.elements.b.cutIn!)).toBe(false);
  });

  it("saves the controls, and a file with a bad one opens with it at its usual", () => {
    const d = put(scene(), { kind: "film-roll", dir: "down", line: 0 });
    expect(parseDoc(serializeDoc(d)).elements.b.cutIn).toEqual({ kind: "film-roll", seconds: 0.5, dir: "down", line: 0 });
    const raw = JSON.parse(serializeDoc(d));
    raw.elements.b.cutIn = { kind: "film-roll", seconds: 0.5, dir: "sideways", line: 5, strength: 2 };
    expect(parseDoc(JSON.stringify(raw)).elements.b.cutIn).toEqual({ kind: "film-roll", seconds: 0.5, line: 0.2 });
  });

  it("every control's usual value sits inside its range, and the AI is told about each kind", () => {
    for (const [kind, c] of Object.entries(CUT_CONTROLS)) {
      for (const r of [c.strength, c.soft, c.hold, c.line, c.count, c.angle, c.size, c.zoom]) if (r) expect(r.usual >= r.min && r.usual <= r.max, kind).toBe(true);
      expect(controlsHelp()).toContain(`${kind}:`);
    }
    expect(controlsLine({ kind: "spin", seconds: 0.4, flip: true, strength: 1.5 })).toBe("strength 150%, anticlockwise");
    expect(controlsLine({ kind: "lens-warp", seconds: 0.4, zoom: 0.5 })).toBe("zoom 50%");
  });

  it("a dip to colour covers the cut with its colour, and Hold keeps it full over the middle", () => {
    const d = put(scene(), { kind: "dip-color", seconds: 1, color: "#2244ff", hold: 0.5 });
    // the first half of the half before the cut ramps up, the rest holds
    expect(at(d, 3.8).elements.a.wash).toEqual({ color: "#2244ff", amount: 1 });
    expect(at(d, 4.2).elements.b.wash).toEqual({ color: "#2244ff", amount: 1 });
    expect(at(d, 3.6).elements.a.wash?.amount).toBeLessThan(1);
    expect(at(d, 4.4).elements.b.wash?.amount).toBeLessThan(1);
    // the usual dip has no hold: only the cut itself is all colour
    const usual = put(scene(), { kind: "dip-black", seconds: 1 });
    expect(at(usual, 3.7).elements.a.wash?.amount).toBeLessThan(1);
  });

  const cam = (d: Doc, id: string, t: number) => at(d, t).elements[id].camera!;

  it("Strength makes a move less or more than usual, and 0 leaves the pictures still", () => {
    const zoom = (strength: number) => cam(put(scene(), { kind: "zoom-in", strength }), "a", 3.99).scale;
    expect(zoom(0)).toBeCloseTo(1);
    expect(zoom(0.5)).toBeLessThan(zoom(1));
    expect(zoom(2)).toBeGreaterThan(zoom(1));
    for (const kind of ["crash-zoom", "lens-warp", "elastic", "whip-pan", "blur-cut", "static", "glitch"]) {
      const none = cam(put(scene(), { kind, strength: 0 }), "a", 3.95);
      expect(none.warp ?? 0, kind).toBeCloseTo(0);
      expect(none.snow ?? 0, kind).toBeCloseTo(0);
      expect(none.glitch ?? 0, kind).toBeCloseTo(0);
      expect(Math.abs(none.smear?.[0] ?? 0) + Math.abs(none.smear?.[1] ?? 0), kind).toBeCloseTo(0);
    }
    const sway = (strength: number) => cam(put(scene(), { kind: "wave-warp", strength }), "a", 4).wave!.amount;
    expect(sway(0.5)).toBeCloseTo(sway(1) / 2);
    expect(sway(2)).toBeCloseTo(2 * sway(1));
    expect(cam(put(scene(), { kind: "melt", strength: 0 }), "a", 4).melt).toBe(0);
    expect(cam(put(scene(), { kind: "flicker", strength: 0 }), "b", 4.05).shift![1]).toBeCloseTo(0);
    expect(cam(put(scene(), { kind: "spin", strength: 0.5 }), "b", 4).turn).toBeCloseTo(cam(put(scene(), { kind: "spin" }), "b", 4).turn! / 2);
  });

  it("an additive dissolve at 0 strength is a plain dissolve, and stronger is brighter in the middle", () => {
    const sum = (strength: number) => {
      const m = at(put(scene(), { kind: "dissolve-add", strength }), 4).elements.b.mix!;
      return m.own + m.other;
    };
    expect(sum(0)).toBeCloseTo(1);
    expect(sum(1)).toBeCloseTo(2);
    expect(sum(2)).toBeGreaterThan(2);
  });

  it("each move goes its own way: a push up, a whip pan right, a film roll down, an elastic up, a blur up and down", () => {
    const push = cam(put(scene(), { kind: "push", dir: "up" }), "a", 4.1).shift!;
    expect(push[0]).toBe(0);
    expect(push[1]).toBeLessThan(-0.5);
    expect(cam(put(scene(), { kind: "whip-pan", dir: "right" }), "a", 3.9).shift![0]).toBeGreaterThan(0);
    expect(cam(put(scene(), { kind: "film-roll", dir: "down" }), "a", 4.1).shift![1]).toBeGreaterThan(0.5);
    const up = cam(put(scene(), { kind: "elastic", dir: "up" }), "a", 3.999);
    expect(up.stretch![0]).toBe(1);
    expect(up.stretch![1]).toBeGreaterThan(2.4);
    expect(up.shift![1]).toBeCloseTo(-0.6, 1);
    const blur = cam(put(scene(), { kind: "blur-cut", dir: "up" }), "a", 3.95);
    expect(blur.smear![0]).toBe(0);
    expect(blur.smear![1]).toBeGreaterThan(0);
    expect(cam(put(scene(), { kind: "spin", flip: true }), "a", 3.9).turn).toBeLessThan(0);
  });

  it("a film roll's frame line can be thicker or gone", () => {
    // as the roll starts, the clip coming in waits one picture and one frame line below
    const below = (args: Record<string, unknown>) => cam(put(scene(), { kind: "film-roll", ...args }), "b", 3.7501).shift![1];
    expect(below({ line: 0 })).toBeCloseTo(1, 3);
    expect(below({})).toBeCloseTo(1.06, 3);
    expect(below({ line: 0.2 })).toBeCloseTo(1.2, 3);
  });

  it("a flash, a strobe and a light sweep take their colour, a strobe its speed, a sweep its angle and width", () => {
    expect(at(put(scene(), { kind: "flash", color: "#ffcc00" }), 3.99).elements.a.wash!.color).toBe("#ffcc00");
    const flashes = (count?: number) => {
      const d = put(scene(), { kind: "strobe", seconds: 1, ...(count ? { count } : {}) });
      let n = 0;
      let lit = false;
      for (let t = 3.5; t < 4.5; t += 1 / 240) {
        const on = !!at(d, t).elements.b.wash || !!at(d, t).elements.a.wash;
        if (on && !lit) n++;
        lit = on;
      }
      return n;
    };
    expect(flashes(4)).toBeLessThan(flashes());
    expect(at(put(scene(), { kind: "strobe", color: "#00ff00" }), 4).elements.b.wash?.color ?? "#00ff00").toBe("#00ff00");
    const band = at(put(scene(), { kind: "light-sweep", angle: 90, soft: 0.2 }), 4).elements.b.wash!.band!;
    expect(band.angle).toBe(90);
    expect(band.width).toBe(0.2);
    expect(at(put(scene(), { kind: "light-sweep" }), 4).elements.b.wash!.band!.angle).toBe(30);
  });

  it("wipes go their way, split panels take their count, and luma fades and circles turn round", () => {
    expect(at(put(scene(), { kind: "gradient-wipe", dir: "up", soft: 0.3 }), 4).elements.b.reveal).toMatchObject({ by: "across", toward: [0, -1], soft: 0.3 });
    expect(at(put(scene(), { kind: "split-panels", dir: "right", count: 5 }), 4).elements.b.reveal).toMatchObject({ by: "panels", toward: [1, 0], pieces: 5 });
    expect(at(put(scene(), { kind: "luma-fade", flip: true }), 4).elements.b.reveal!.flip).toBe(true);
    expect(at(put(scene(), { kind: "circle", flip: true }), 4).elements.b.reveal!.flip).toBe(true);
    expect(at(put(scene(), { kind: "circle", soft: 0 }), 4).elements.b.reveal!.soft).toBeGreaterThan(0);
    expect(cam(put(scene(), { kind: "glitch", count: 8 }), "a", 3.95).pieces).toBe(8);
  });

  it("every transition is in exactly one family", () => {
    const all = CUT_GROUPS.flatMap(([, kinds]) => kinds);
    expect([...all].sort()).toEqual([...CUT_MOVES].sort());
  });

  it("a wave warp sways its way, with its ripple size and speed; a lens warp zooms and bends apart", () => {
    const wave = (args: Record<string, unknown>) => cam(put(scene(), { kind: "wave-warp", seconds: 1, ...args }), "a", 4).wave!;
    expect(wave({}).upright).toBeUndefined();
    expect(wave({ dir: "up" }).upright).toBe(true);
    expect(wave({ size: 0.5 }).size).toBe(0.5);
    expect(wave({}).size).toBe(0.33);
    // at the middle, twice the speed has rolled twice as far
    expect(wave({ count: 4 }).phase).toBeCloseTo(2 * wave({}).phase);
    const lens = (args: Record<string, unknown>) => cam(put(scene(), { kind: "lens-warp", ...args }), "a", 3.95);
    expect(lens({ zoom: 0 }).scale).toBeCloseTo(1);
    expect(lens({ zoom: 0 }).warp).toBeCloseTo(lens({}).warp!);
    expect(lens({ strength: 0 }).warp).toBeCloseTo(0);
    expect(lens({ strength: 0 }).scale).toBeCloseTo(lens({}).scale);
  });

  it("pictures on a track take transitions between two pictures and with a video clip (#493)", () => {
    let d = emptyDoc();
    d = runCommand(d, "create_element", { id: "s", type: "frame", x: 0, y: 0, width: 100, height: 100 });
    d = runCommand(d, "create_element", { id: "p1", type: "image", parentId: "s", x: 0, y: 0, width: 100, height: 100, props: { src: "one.png" } });
    d = runCommand(d, "create_element", { id: "p2", type: "image", parentId: "s", x: 0, y: 0, width: 100, height: 100, props: { src: "two.png" } });
    d = runCommand(d, "create_element", { id: "v", type: "video", parentId: "s", x: 0, y: 0, width: 100, height: 100, props: { src: "v.mp4" } });
    d = runCommand(d, "create_element", { id: "p3", type: "image", parentId: "s", x: 0, y: 0, width: 100, height: 100, props: { src: "other.png" } });
    const el = structuredClone(d.elements);
    el.s.duration = 12;
    Object.assign(el.p1, { start: 0, end: 4 });
    Object.assign(el.p2, { start: 4, end: 8 });
    Object.assign(el.v, { start: 8, end: 12, clipFrom: 0 });
    Object.assign(el.p3, { start: 4, end: 8, track: "other" });
    d = { ...d, elements: el };

    expect(seamsIn(d, d.elements.s).map((s) => [s.a.id, s.b.id, s.at])).toEqual([
      ["p1", "p2", 4],
      ["p2", "v", 8],
    ]);

    d = runCommand(d, "set_transition", { ids: ["p2", "v", "p3"], kind: "dissolve", seconds: 1 });
    expect(d.elements.p2.cutIn).toEqual({ kind: "dissolve", seconds: 1 });
    expect(d.elements.v.cutIn).toEqual({ kind: "dissolve", seconds: 1 });
    expect(d.elements.p3.cutIn).toBeUndefined();

    // frame at the cut between two pictures mixes both
    const mid = at(d, 4);
    expect(mid.elements.s.childIds).toEqual(["p1", "p2", "p3"]);
    expect(mid.elements.p1.opacity).toBe(1);
    expect(mid.elements.p2.opacity).toBeCloseTo(0.5);

    // still pictures never warn of missing footage, whereas an un-trimmed video after a picture still does
    expect(holdsStill(d, d.elements.p2, d.elements.s, () => 0)).toBe(false);
    expect(holdsStill(d, d.elements.v, d.elements.s, () => 20)).toBe(true);

    // saving and reopening keeps cutIn on an image
    const saved = parseDoc(serializeDoc(d));
    expect(saved.elements.p2.cutIn).toEqual({ kind: "dissolve", seconds: 1 });
  });
});
