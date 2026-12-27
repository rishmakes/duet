import { describe, expect, it } from "vitest";
import { runCommand } from "./index";
import { emptyDoc } from "../document/types";
import { trackRows } from "../document/tracks";

describe("masking a clip in Edit keeps it in its place (#381)", () => {
  it("the mask group takes the clip's place in the stack and its track, and the footage keeps its timing", () => {
    let doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 1920, height: 1080 });
    doc = runCommand(doc, "set_duration", { id: "f", seconds: 20 });
    doc = runCommand(doc, "create_element", { type: "video", id: "a", parentId: "f", x: 0, y: 0, width: 1920, height: 1080, props: { src: "/a.mp4", start: 0, end: 5 } });
    doc = runCommand(doc, "create_element", { type: "video", id: "b", parentId: "f", x: 0, y: 0, width: 1920, height: 1080, props: { src: "/a.mp4", start: 5, end: 9, clipFrom: 3 } });
    doc = runCommand(doc, "create_element", { type: "text", id: "cap", parentId: "f", x: 0, y: 900, width: 800, height: 60, props: { text: "Hi", start: 0, end: 20 } });
    const clipsTrack = { id: "t1", name: "Clips" };
    const capsTrack = { id: "t2", name: "Captions" };
    doc = { ...doc, elements: { ...doc.elements, f: { ...doc.elements.f, tracks: [capsTrack, clipsTrack] }, a: { ...doc.elements.a, track: "t1" }, b: { ...doc.elements.b, track: "t1" }, cap: { ...doc.elements.cap, track: "t2" } } };
    doc = runCommand(doc, "create_element", { type: "ellipse", id: "e", parentId: "f", x: 200, y: 100, width: 600, height: 600 });
    doc = runCommand(doc, "make_mask", { maskId: "e", ids: ["b"], groupId: "g" });
    const f = doc.elements.f;
    expect(f.childIds).toEqual(["a", "g", "cap"]);
    expect(doc.elements.g.track).toBe("t1");
    expect([doc.elements.g.start, doc.elements.g.end]).toEqual([5, 9]);
    expect([doc.elements.b.start, doc.elements.b.end, doc.elements.b.clipFrom]).toEqual([5, 9, 3]);
    const rows = trackRows(doc, f);
    expect(rows.length).toBe(2);
    expect(rows.find((r) => r.track?.id === "t1")!.items.map((el) => el.id).sort()).toEqual(["a", "g"]);
  });
});
