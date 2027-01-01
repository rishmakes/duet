import { describe, expect, it } from "vitest";
import { runCommand } from "../commands";
import { soundsOf } from "../video/scene";
import { extractPayload } from "./clipboard";
import { parseDoc, serializeDoc } from "./serialize";
import { gainAt, soundChanged } from "./sound";
import { loudness, soundOff } from "./tracks";
import { emptyDoc } from "./types";
import type { Doc } from "./types";

/** A scene of 10 s with one clip in it from 0 to 8 s. */
function withClip(props: Record<string, unknown> = {}) {
  let doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 1920, height: 1080 });
  doc = runCommand(doc, "set_duration", { id: "f", seconds: 10 });
  return runCommand(doc, "create_element", { type: "video", id: "a", parentId: "f", x: 0, y: 0, width: 1920, height: 1080, props: { src: "/a.mp4", start: 0, end: 8, ...props } });
}
const turn = (doc: Doc, muted: boolean) => runCommand(doc, "set_props", { ids: ["a"], props: { muted } });
const gain = (doc: Doc, t: number) => gainAt(doc, doc.elements.a, doc.elements.f, t);

describe("a clip's own sound on and off (#399)", () => {
  it("keeps its volume, points and fades: a clip at 25% came back at 100%", () => {
    const points = { volume: [{ t: 1, v: 0.1, ease: "in-out" }, { t: 4, v: 0.6, ease: "in-out" }] };
    const start = withClip({ volume: 0.25, fadeIn: 1, fadeOut: 2, keys: points });
    const off = turn(start, true);
    expect(off.elements.a).toMatchObject({ muted: true, volume: 0.25, fadeIn: 1, fadeOut: 2, keys: points });
    expect(turn(off, false).elements.a).toEqual(start.elements.a);
  });

  it("is not heard while off, in playing or in the export", () => {
    for (const props of [{ volume: 0.25 }, { keys: { volume: [{ t: 1, v: 0.5, ease: "in-out" }] } }]) {
      const on = withClip(props);
      expect(gain(on, 3)).toBeGreaterThan(0);
      expect(soundsOf(on, "f")).toHaveLength(1);
      const off = turn(on, true);
      expect(gain(off, 3)).toBe(0);
      expect(loudness(off, off.elements.a)).toBe(0);
      expect(soundsOf(off, "f")).toHaveLength(0);
    }
  });

  it("with points, playing and the export agree also when the volume under them is 0, as the old switch left it", () => {
    const doc = withClip({ volume: 0, keys: { volume: [{ t: 1, v: 0.5, ease: "in-out" }] } });
    expect(soundOff(doc.elements.a)).toBe(false);
    expect(gain(doc, 3)).toBeCloseTo(0.5);
    expect(soundsOf(doc, "f")).toHaveLength(1);
  });

  it("stays off when its volume is changed", () => {
    const doc = runCommand(turn(withClip(), true), "set_props", { ids: ["a"], props: { volume: 0.5 } });
    expect(soundOff(doc.elements.a)).toBe(true);
    expect(gain(turn(doc, false), 3)).toBe(0.5);
  });

  it("an older file's clip at volume 0 shows as off, is not changed by opening, and comes back at full volume", () => {
    const old = parseDoc(serializeDoc(withClip({ volume: 0 })));
    expect(soundOff(old.elements.a)).toBe(true);
    expect(old.elements.a).toMatchObject({ volume: 0 });
    expect(old.elements.a.muted).toBeUndefined();
    expect(gain(turn(old, false), 3)).toBe(1);
  });

  it("is kept by a split, a copy and the file, and a clip that is heard saves nothing new", () => {
    const off = turn(withClip({ volume: 0.25 }), true);
    const split = runCommand(off, "split_at", { sceneId: "f", t: 4, ids: ["a"] });
    const parts = Object.values(split.elements).filter((el) => el.type === "video");
    expect(parts.map((el) => [el.muted, el.volume])).toEqual([[true, 0.25], [true, 0.25]]);
    const copied = runCommand(off, "paste_elements", { payload: extractPayload(off, ["a"])!, parentId: "f", above: true });
    expect(Object.values(copied.elements).filter((el) => el.type === "video").map((el) => el.muted)).toEqual([true, true]);
    expect(parseDoc(serializeDoc(off)).elements.a).toMatchObject({ muted: true, volume: 0.25 });
    expect(serializeDoc(turn(off, false))).not.toContain("muted");
  });

  it("Reset sound turns it on too", () => {
    const off = turn(withClip(), true);
    expect(soundChanged(off.elements.a)).toBe(true);
    const back = runCommand(off, "reset_sound", { ids: ["a"] });
    expect(back.elements.a.muted).toBeUndefined();
    expect(gain(back, 3)).toBe(1);
  });

  it("only clips and sounds have it", () => {
    const doc = runCommand(withClip(), "create_element", { type: "text", id: "t", parentId: "f", x: 0, y: 0, width: 100, height: 20, props: { text: "Hi" } });
    expect(runCommand(doc, "set_props", { ids: ["t"], props: { muted: true } }).elements.t.muted).toBeUndefined();
  });
});
