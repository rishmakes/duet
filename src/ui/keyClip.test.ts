import { describe, expect, it } from "vitest";
import { emptyDoc } from "../document/types";
import type { Doc } from "../document/types";
import { runCommand } from "../commands";
import { copyKeys, keyClipToText, nextKeyTime, pasteKeys, textToKeyClip } from "./keyClip";

/** A frame that plays for 10 seconds, holding two squares; square a fades in from 1s to 3s and moves at 2s. */
function scene(): Doc {
  let d = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 400, height: 300 } as never);
  d = runCommand(d, "set_duration", { id: "f", seconds: 10 });
  d = runCommand(d, "create_element", { type: "rect", id: "a", parentId: "f", x: 0, y: 0, width: 40, height: 40 } as never);
  d = runCommand(d, "create_element", { type: "rect", id: "b", parentId: "f", x: 100, y: 0, width: 40, height: 40 } as never);
  d = runCommand(d, "set_key", { ids: ["a"], prop: "opacity", t: 1, v: 0, ease: "out" });
  d = runCommand(d, "set_key", { ids: ["a"], prop: "opacity", t: 3, v: 1, ease: "in-out" });
  d = runCommand(d, "set_key", { ids: ["a"], prop: "x", t: 2, v: 50 });
  return d;
}

describe("copying and pasting keyframes (#176)", () => {
  it("copies the picked keyframes with their values, easing and spacing", () => {
    const clip = copyKeys(scene(), [{ id: "a", t: 1, props: ["opacity"] }, { id: "a", t: 3, props: ["opacity"] }])!;
    expect(clip.keys).toEqual([
      { from: "a", prop: "opacity", dt: 0, v: 0, ease: "out" },
      { from: "a", prop: "opacity", dt: 2, v: 1, ease: "in-out" },
    ]);
  });

  it("pastes at the playhead onto another thing, in one step", () => {
    const d = scene();
    const clip = copyKeys(d, [{ id: "a", t: 1 }, { id: "a", t: 3 }])!;
    const after = runCommand(d, "add_keys", { keys: pasteKeys(clip, ["b"], 5) });
    expect(after.elements.b.keys.opacity?.map((k) => [k.t, k.v, k.ease])).toEqual([
      [5, 0, "out"],
      [7, 1, "in-out"],
    ]);
    // the copied keyframes stay where they were
    expect(after.elements.a.keys.opacity).toHaveLength(2);
  });

  it("pasted twice on the same thing, adds a second run instead of breaking the first", () => {
    const d = scene();
    const clip = copyKeys(d, [{ id: "a", t: 1, props: ["opacity"] }, { id: "a", t: 3, props: ["opacity"] }])!;
    let after = runCommand(d, "add_keys", { keys: pasteKeys(clip, ["a"], 5) });
    after = runCommand(after, "add_keys", { keys: pasteKeys(clip, ["a"], 8) });
    expect(after.elements.a.keys.opacity?.map((k) => k.t)).toEqual([1, 3, 5, 7, 8, 10]);
  });

  it("keyframes from two things go back onto those two things", () => {
    let d = scene();
    d = runCommand(d, "set_key", { ids: ["b"], prop: "rotation", t: 1, v: 90 });
    const clip = copyKeys(d, [{ id: "a", t: 1, props: ["opacity"] }, { id: "b", t: 1, props: ["rotation"] }])!;
    const to = pasteKeys(clip, ["a"], 4);
    expect(to.map((k) => [k.id, k.prop, k.t])).toEqual([
      ["a", "opacity", 4],
      ["b", "rotation", 4],
    ]);
  });

  it("travels as text, and other text is not keyframes", () => {
    const clip = copyKeys(scene(), [{ id: "a", t: 2 }])!;
    expect(textToKeyClip(keyClipToText(clip))).toEqual(clip);
    expect(textToKeyClip('{"duet":1,"rootIds":[]}')).toBeNull();
    expect(textToKeyClip("hello")).toBeNull();
  });

  it("finds the next and the previous keyframe", () => {
    const d = scene();
    expect(nextKeyTime(d, ["a"], 0, 1)).toBe(1);
    expect(nextKeyTime(d, ["a"], 1, 1)).toBe(2);
    expect(nextKeyTime(d, ["a"], 2.5, -1)).toBe(2);
    expect(nextKeyTime(d, ["a"], 3, 1)).toBeNull();
    expect(nextKeyTime(d, ["b"], 0, 1)).toBeNull();
  });
});
