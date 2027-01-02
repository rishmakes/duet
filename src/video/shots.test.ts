import { describe, expect, it } from "vitest";
import { runCommand } from "../commands";
import { emptyDoc } from "../document/types";
import type { Doc } from "../document/types";
import { coverTime, shotsIn, shotsKey } from "./shots";

/** A 10 second scene with clips by [id, start, end], the first at the back. */
function scene(...clips: [string, number, number][]): Doc {
  let d = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 1920, height: 1080 });
  d = runCommand(d, "set_duration", { id: "f", seconds: 10 });
  for (const [id, start, end] of clips) d = runCommand(d, "create_element", { type: "video", id, parentId: "f", x: 0, y: 0, width: 1920, height: 1080, props: { src: `/m/${id}.mp4`, start, end } });
  return d;
}
const seen = (d: Doc, id = "f") => shotsIn(d, d.elements[id]).map((s) => [s.el.src.slice(3, -4), s.from, s.to, s.start]);

// a nested scene's bar had only a waveform, so it looked like an audio clip (#399)
describe("the clips seen in a scene, for the pictures on its bar", () => {
  it("is one after another, and nothing where there is no clip", () => {
    expect(seen(scene(["a", 0, 3], ["b", 3, 5], ["c", 7, 9]))).toEqual([["a", 0, 3, 0], ["b", 3, 5, 3], ["c", 7, 9, 7]]);
  });

  it("is the front one where clips lie over each other, and the back one goes on after it", () => {
    expect(seen(scene(["back", 0, 9], ["front", 3, 5]))).toEqual([["back", 0, 3, 0], ["front", 3, 5, 3], ["back", 5, 9, 0]]);
    expect(seen(scene(["front", 3, 5], ["back", 0, 9]))).toEqual([["back", 0, 9, 0]]);
  });

  it("leaves out what is hidden", () => {
    const d = scene(["back", 0, 9], ["front", 3, 5]);
    expect(seen(runCommand(d, "set_props", { ids: ["front"], props: { hidden: true } }))).toEqual([["back", 0, 9, 0]]);
  });

  it("sees into a scene in the scene, and only while that is there", () => {
    let d = runCommand(scene(["a", 2, 8], ["b", 0, 1]), "nest_into_scene", { ids: ["a"], sceneId: "n", rowId: "row" });
    expect(seen(d)).toEqual([["b", 0, 1, 0], ["a", 2, 8, 2]]);
    d = runCommand(d, "set_props", { ids: ["row"], props: { end: 5 } });
    expect(seen(d)).toEqual([["b", 0, 1, 0], ["a", 2, 5, 2]]);
  });

  it("has another text when the pictures change, and the same when only the sound does", () => {
    const d = scene(["a", 0, 3]);
    const key = (x: Doc) => shotsKey(shotsIn(x, x.elements.f));
    expect(key(runCommand(d, "set_props", { ids: ["a"], props: { clipFrom: 1 } }))).not.toBe(key(d));
    expect(key(runCommand(d, "set_props", { ids: ["a"], props: { volume: 0.5, muted: true } }))).toBe(key(d));
  });

  // the tile in Media of a scene that holds only a nested scene was black: it looked for clips straight in the scene only
  it("has the nested scene's clip first when there is no other, for the scene's tile in Media", () => {
    const d = runCommand(scene(["b", 3, 5], ["a", 1, 3]), "nest_into_scene", { ids: ["a", "b"], sceneId: "n", rowId: "row" });
    expect(shotsIn(d, d.elements.f)[0].el.src).toBe("/m/a.mp4");
  });

  it("leaves out a scene that is only heard", () => {
    let d = runCommand(scene(["a", 2, 8]), "nest_into_scene", { ids: ["a"], sceneId: "n", rowId: "row" });
    d = runCommand(d, "extract_audio", { ids: ["row"] });
    d = runCommand(d, "delete_elements", { ids: ["row"] });
    expect(seen(d)).toEqual([]);
  });
});

describe("the moment a scene is pictured at", () => {
  const at = (d: Doc) => coverTime(d, d.elements.f);

  it("is the first, or when the first clip or image comes", () => {
    expect(at(scene())).toBe(0);
    expect(at(scene(["a", 0, 3], ["b", 3, 5]))).toBe(0);
    const late = scene(["a", 4, 6]);
    expect(at(late)).toBe(4);
    expect(at(runCommand(late, "create_element", { type: "image", id: "i", parentId: "f", x: 0, y: 0, width: 10, height: 10, props: { src: "/m/i.png", start: 2, end: 3 } }))).toBe(2);
  });

  it("does not count what is hidden, and sees into a nested scene", () => {
    const d = scene(["a", 1, 2], ["b", 3, 5]);
    expect(at(runCommand(d, "set_props", { ids: ["a"], props: { hidden: true } }))).toBe(3);
    expect(at(runCommand(d, "nest_into_scene", { ids: ["a", "b"], sceneId: "n", rowId: "row" }))).toBe(1);
  });

  it("waits for a clip that fades in from nothing", () => {
    const d = scene(["a", 1, 5]);
    const el = { ...d.elements.a, keys: { opacity: [{ t: 1, v: 0, ease: "linear" as const }, { t: 2, v: 1, ease: "linear" as const }] } };
    expect(at({ ...d, elements: { ...d.elements, a: el } })).toBe(2);
  });
});
