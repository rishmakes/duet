import { describe, expect, it } from "vitest";
import { runCommand } from "./index";
import { emptyDoc } from "../document/types";
import { partOf } from "../video/media";

describe("only the marked part of a clip lands on the timeline (#322)", () => {
  it("starts the clip where the part starts in its file and runs for the part's length", () => {
    let doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 1920, height: 1080 });
    doc = runCommand(doc, "set_duration", { id: "f", seconds: 10 });
    doc = runCommand(doc, "place_media", { id: "f", at: 0, items: [{ id: "v", type: "video", src: "/talk.mp4", name: "talk.mp4", seconds: 3.5, width: 1920, height: 1080, clipFrom: 2 }] });
    const v = doc.elements.v;
    expect(v.clipFrom).toBe(2);
    expect(v.end - v.start).toBeCloseTo(3.5);
  });
  it("keeps a part inside its file, and takes all of it when nothing is marked", () => {
    expect(partOf({ src: "/a.mp4", kind: "video", name: "a", seconds: 3.5, from: 2 }, 20)).toEqual({ seconds: 3.5, clipFrom: 2 });
    expect(partOf({ src: "/a.mp4", kind: "video", name: "a", seconds: 30, from: 15 }, 20)).toEqual({ seconds: 5, clipFrom: 15 });
    expect(partOf({ src: "/a.mp4", kind: "video", name: "a", seconds: 12 }, 20)).toEqual({ seconds: 20 });
    expect(partOf({ src: "/a.mp4", kind: "video", name: "a", seconds: 4, from: 0 }, 20)).toEqual({ seconds: 4 });
  });
});
