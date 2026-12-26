import { describe, expect, it } from "vitest";
import { runCommand } from ".";
import { docAt, nestedScene } from "../document/time";
import { parseDoc, serializeDoc } from "../document/serialize";
import { emptyDoc } from "../document/types";
import type { Doc } from "../document/types";
import { soundsOf } from "../video/scene";

/** A 10 second scene: a title from 2 to 6 that fades in from 2 to 3 and moves, a box from 3 to 5, and a background all along. */
function scene(): Doc {
  let doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 1920, height: 1080 });
  doc = runCommand(doc, "set_duration", { id: "f", seconds: 10 });
  doc = runCommand(doc, "create_element", { type: "rect", id: "bg", parentId: "f", x: 0, y: 0, width: 1920, height: 1080 });
  doc = runCommand(doc, "create_element", { type: "text", id: "title", parentId: "f", x: 100, y: 100, width: 400, height: 80, props: { text: "Hello", start: 2, end: 6 } });
  doc = runCommand(doc, "create_element", { type: "rect", id: "box", parentId: "f", x: 300, y: 500, width: 200, height: 200, props: { start: 3, end: 5 } });
  doc = runCommand(doc, "set_keys", { id: "title", prop: "opacity", keys: [{ t: 2, v: 0 }, { t: 3, v: 1 }] });
  doc = runCommand(doc, "set_keys", { id: "title", prop: "x", keys: [{ t: 2, v: 100 }, { t: 6, v: 500 }] });
  return doc;
}
const nest = (doc: Doc) => runCommand(doc, "nest_into_scene", { ids: ["title", "box"], sceneId: "n", rowId: "row" });

/** What shows at a moment, as plain values, so a nested design can be compared with the one before. */
function shown(doc: Doc, t: number, id: string, inRow = false) {
  const at = docAt(doc, "f", t);
  const el = at.elements[inRow ? `row::${id}` : id];
  const parent = at.elements[inRow ? "row" : "f"];
  const visible = !!el && parent.childIds.includes(el.id) && (!inRow || at.elements.f.childIds.includes("row"));
  return visible ? { x: Math.round(el.x * 100) / 100, opacity: Math.round(el.opacity * 100) / 100 } : null;
}

// a video with many titles became one crowded scene: there was no way to build a title once, on its own (#52)
describe("nest into a scene", () => {
  it("moves the layers into a new scene, as long as they last, and one row takes their place", () => {
    const doc = nest(scene());
    expect(doc.elements.n.duration).toBe(4);
    expect(doc.elements.n.name).toBe("Nested Scene 1");
    expect(doc.elements.n.component).toBe(true);
    expect(doc.elements.n.childIds).toEqual(["title", "box"]);
    expect(doc.elements.f.childIds).toEqual(["bg", "row"]);
    expect(doc.elements.row.type).toBe("instance");
    expect([doc.elements.row.start, doc.elements.row.end]).toEqual([2, 6]);
    expect(nestedScene(doc, doc.elements.row)?.id).toBe("n");
    // inside, times start where the layers did
    expect([doc.elements.title.start, doc.elements.title.end, doc.elements.box.start, doc.elements.box.end]).toEqual([0, 4, 1, 3]);
    expect(doc.elements.title.keys.opacity!.map((k) => k.t)).toEqual([0, 1]);
  });

  it("looks exactly the same at every moment", () => {
    const before = scene();
    const after = nest(before);
    for (let t = 0; t <= 10; t += 0.25) {
      expect(shown(after, t, "title", true)).toEqual(shown(before, t, "title"));
      expect(shown(after, t, "box", true)).toEqual(shown(before, t, "box"));
    }
  });

  it("changing the nested scene changes the row", () => {
    let doc = nest(scene());
    doc = runCommand(doc, "set_props", { ids: ["box"], props: { x: 900 } });
    expect(docAt(doc, "f", 4).elements["row::box"].x).toBe(900);
  });

  it("is saved with the design and read back the same", () => {
    const doc = nest(scene());
    const back = parseDoc(serializeDoc(doc));
    expect(shown(back, 2.5, "title", true)).toEqual(shown(doc, 2.5, "title", true));
  });

  it("only layers side by side in one scene, never twice", () => {
    const doc = scene();
    expect(runCommand(doc, "nest_into_scene", { ids: ["title", "nope"], sceneId: "n", rowId: "row" })).toBe(doc);
    const nested = nest(doc);
    expect(runCommand(nested, "nest_into_scene", { ids: ["bg"], sceneId: "n", rowId: "row2" })).toBe(nested);
    const before = JSON.stringify(doc);
    nest(doc);
    expect(JSON.stringify(doc)).toBe(before);
  });
});

describe("a nested row on the timeline", () => {
  it("trimmed from its start shows its scene from later on, like a clip", () => {
    let doc = nest(scene());
    // the timeline's start trim: the row starts later and shows its scene from later on
    doc = runCommand(doc, "set_timing", { ids: ["row"], start: 3, keepKeys: true, clipFrom: 1 });
    expect(doc.elements.row.start).toBe(3);
    expect(doc.elements.row.clipFrom).toBe(1);
    // at 3 s the title shows as it did at 3 s before nesting: faded in
    expect(shown(doc, 3, "title", true)?.opacity).toBe(1);
  });
  it("split in two, the second half carries on where the first stopped", () => {
    let doc = nest(scene());
    doc = runCommand(doc, "split_at", { sceneId: "f", ids: ["row"], t: 4, newIds: { row: "row2" } });
    expect(doc.elements.row2.clipFrom).toBe(2);
    expect(docAt(doc, "f", 5).elements["row2::title"].x).toBeCloseTo(docAt(scene(), "f", 5).elements.title.x);
  });
});

describe("a nested scene's sound", () => {
  it("is heard where the row plays, from the right second of its file, and a trim skips into it", () => {
    let doc = scene();
    doc = runCommand(doc, "create_element", { type: "sound", id: "s", parentId: "f", x: 0, y: 0, width: 1, height: 1, props: { src: "/a.m4a", start: 2, end: 6, clipFrom: 10 } });
    doc = runCommand(doc, "nest_into_scene", { ids: ["title", "s"], sceneId: "n", rowId: "row" });
    expect(soundsOf(doc, "f").map((s) => [s.from, s.at, s.length])).toEqual([[10, 2, 4]]);
    doc = runCommand(doc, "set_timing", { ids: ["row"], start: 3, keepKeys: true, clipFrom: 1 });
    expect(soundsOf(doc, "f").map((s) => [s.from, s.at, s.length])).toEqual([[11, 3, 3]]);
  });
});

describe("one nested scene used in many places", () => {
  it("a second row plays it again later, and a change to the scene shows in both", () => {
    let doc = nest(scene());
    doc = runCommand(doc, "create_instance", { componentId: "n", id: "row2", parentId: "f", x: 0, y: 0 });
    doc = runCommand(doc, "set_timing", { ids: ["row2"], start: 6, end: 10, keepKeys: true });
    doc = runCommand(doc, "set_props", { ids: ["box"], props: { fill: "#ff0000" } });
    // the box shows 1 to 3 s into the scene: 3 to 5 s in the first row, 7 to 9 s in the second
    expect(docAt(doc, "f", 4).elements["row::box"].fill).toBe("#ff0000");
    expect(docAt(doc, "f", 8).elements["row2::box"].fill).toBe("#ff0000");
    expect(docAt(doc, "f", 8).elements.row2.childIds).toContain("row2::box");
    expect(docAt(doc, "f", 6.5).elements.row2.childIds).not.toContain("row2::box");
  });
});
