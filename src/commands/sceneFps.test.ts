import { describe, expect, it } from "vitest";
import { runCommand } from ".";
import { parseDoc, serializeDoc } from "../document/serialize";
import { emptyDoc } from "../document/types";
import { fpsOf, nearestFps, speedFromFootage } from "../document/time";

/** A frame that plays for 5 seconds. */
function scene() {
  const doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 1920, height: 1080 });
  return runCommand(doc, "set_duration", { id: "f", seconds: 5 });
}

// there was no way to say what speed a video works at: frames a second only existed at export (#418)
describe("set_fps", () => {
  it("a scene works at 30 until it is given another speed", () => {
    expect(fpsOf(scene().elements.f)).toBe(30);
    const doc = runCommand(scene(), "set_fps", { id: "f", fps: 24 });
    expect(fpsOf(doc.elements.f)).toBe(24);
    expect(fpsOf(runCommand(doc, "set_fps", { id: "f", fps: 30 }).elements.f)).toBe(30);
    expect(runCommand(doc, "set_fps", { id: "f", fps: 30 }).elements.f.fps).toBeUndefined();
  });

  it("takes only 24, 25, 30 or 60, and only on a frame that plays", () => {
    const doc = scene();
    expect(runCommand(doc, "set_fps", { id: "f", fps: 29 })).toBe(doc);
    expect(runCommand(doc, "set_fps", { id: "f", fps: 30 })).toBe(doc);
    const still = runCommand(emptyDoc(), "create_element", { type: "frame", id: "s", x: 0, y: 0, width: 100, height: 100 });
    expect(runCommand(still, "set_fps", { id: "s", fps: 60 })).toBe(still);
    expect(fpsOf(runCommand(doc, "set_fps", { id: "f", fps: 60 }).elements.f)).toBe(60);
    expect(fpsOf(runCommand(doc, "set_fps", { id: "f", fps: 25 }).elements.f)).toBe(25);
  });

  it("is saved with the design; older files and 30 write nothing new", () => {
    const doc = runCommand(scene(), "set_fps", { id: "f", fps: 60 });
    expect(fpsOf(parseDoc(serializeDoc(doc)).elements.f)).toBe(60);
    expect(serializeDoc(scene())).not.toContain('"fps"');
    expect(fpsOf(parseDoc(serializeDoc(scene())).elements.f)).toBe(30);
  });

  it("never changes the design it was given", () => {
    const doc = scene();
    const before = JSON.stringify(doc);
    runCommand(doc, "set_fps", { id: "f", fps: 24 });
    expect(JSON.stringify(doc)).toBe(before);
  });
});

// a scene made from 24 or 60 fps footage still worked at 30 (#418)
describe("the first clip sets a scene's speed", () => {
  const clip = { type: "video" as const, id: "v", parentId: "f", x: 0, y: 0, width: 1920, height: 1080, props: { src: "/m/v.mp4", name: "v", start: 0, end: 4 } };
  it("goes to the nearest of 24, 25, 30 and 60", () => {
    expect(nearestFps(23.976)).toBe(24);
    expect(nearestFps(29.97)).toBe(30);
    expect(nearestFps(59.94)).toBe(60);
    expect(nearestFps(25)).toBe(25);
  });

  it("only for a scene with no clip and no speed of its own", () => {
    expect(speedFromFootage(scene(), "f", 23.976)).toBe(24);
    expect(speedFromFootage(scene(), "f", 29.97)).toBe(null);
    expect(speedFromFootage(scene(), "f", 0)).toBe(null);
    expect(speedFromFootage(runCommand(scene(), "set_fps", { id: "f", fps: 25 }), "f", 60)).toBe(null);
    expect(speedFromFootage(runCommand(scene(), "create_element", clip), "f", 60)).toBe(null);
  });
});
