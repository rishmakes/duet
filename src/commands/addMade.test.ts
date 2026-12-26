import { describe, expect, it } from "vitest";
import { runCommand } from "./index";
import { SOLID_FILL, sceneTextLook } from "./index";
import { emptyDoc } from "../document/types";
import { keepTracks } from "../document/tracks";

// the creator: "right-clicking on the timeline does nothing... I want to create a right-click solid layer... and/or text" (#526); New shape went, a plain square added nothing
const sceneDoc = (follows = false) => {
  let doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "s", x: 0, y: 0, width: 1280, height: 720, props: { duration: 6, ...(follows ? { followsFootage: true } : {}) } });
  doc = runCommand(doc, "create_element", { type: "rect", id: "bg", parentId: "s", x: 0, y: 0, width: 1280, height: 720 });
  return doc;
};

describe("a text or a solid from the timeline", () => {
  it("in Motion, a solid fills the scene with one colour, plays the whole scene and sits on top", () => {
    const doc = runCommand(sceneDoc(), "add_made", { id: "s", kind: "solid", newId: "n" });
    const n = doc.elements.n;
    expect([n.type, n.x, n.y, n.width, n.height, n.fill, n.start, n.end, n.name]).toEqual(["rect", 0, 0, 1280, 720, SOLID_FILL, 0, 0, "Solid 1"]);
    expect(doc.elements.s.childIds[doc.elements.s.childIds.length - 1]).toBe("n");
  });

  it("a text sits in the middle, and each is named in turn", () => {
    let doc = runCommand(sceneDoc(), "add_made", { id: "s", kind: "text", newId: "t" });
    doc = runCommand(doc, "add_made", { id: "s", kind: "solid", newId: "a" });
    doc = runCommand(doc, "add_made", { id: "s", kind: "solid", newId: "b" });
    const t = doc.elements.t;
    expect(t.text).toBe("Text");
    expect(Math.abs(t.x + t.width / 2 - 640)).toBeLessThanOrEqual(1);
    expect([doc.elements.a.name, doc.elements.b.name]).toEqual(["Solid 1", "Solid 2"]);
  });

  it("a text is bold, a tenth of the scene's height, in the ink it is given, as the T tool makes it (#431)", () => {
    const doc = runCommand(sceneDoc(), "add_made", { id: "s", kind: "text", newId: "t", ink: "#000000" });
    const t = doc.elements.t;
    expect([t.fill, t.fontSize, t.fontWeight]).toEqual(["#000000", 72, 700]);
    expect(sceneTextLook(720)).toEqual({ fill: "#ffffff", fontSize: 72, fontWeight: 700 });
  });

  it("in Edit, it plays from start to end on the track picked, and a scene that follows its footage grows to hold it", () => {
    const doc = runCommand(sceneDoc(true), "add_made", { id: "s", kind: "text", newId: "t", start: 4, end: 9, track: { index: 0 } });
    const t = doc.elements.t;
    expect([t.start, t.end]).toEqual([4, 9]);
    expect(t.track).toBe(keepTracks(doc, "s")[0].id);
    expect(doc.elements.s.duration).toBe(9);
  });

  it("does nothing outside a scene or with an id already used", () => {
    const doc = sceneDoc();
    expect(runCommand(doc, "add_made", { id: "nope", kind: "text", newId: "t" })).toBe(doc);
    expect(runCommand(doc, "add_made", { id: "s", kind: "text", newId: "bg" })).toBe(doc);
  });
});
