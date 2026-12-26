import { describe, expect, it, vi } from "vitest";
import { lastChoice, rememberExport } from "../video/exportPrefs";
import { runCommand } from ".";
import { parseDoc, serializeDoc } from "../document/serialize";
import { emptyDoc } from "../document/types";
import { fpsOf, nearestFps, speedFromFootage, stepFrames } from "../document/time";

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

// stepping one frame always moved 1/30 of a second, whatever the scene's speed (#418, #68)
describe("stepping by frames", () => {
  it("moves by the scene's own frames and lands on one", () => {
    const at24 = runCommand(scene(), "set_fps", { id: "f", fps: 24 }).elements.f;
    const at60 = runCommand(scene(), "set_fps", { id: "f", fps: 60 }).elements.f;
    expect(stepFrames(at24, 0, 1)).toBeCloseTo(1 / 24);
    expect(stepFrames(at60, 1, 1)).toBeCloseTo(61 / 60);
    expect(stepFrames(scene().elements.f, 0.5, 10)).toBeCloseTo(25 / 30);
    // between frames it lands on the nearest one first, and never before the start
    expect(stepFrames(at24, 0.03, 1)).toBeCloseTo(2 / 24);
    expect(stepFrames(at24, 0, -1)).toBe(0);
  });
});

// Export started at the last video's frame rate, or 30, whatever the scene worked at (#418)
describe("export starts at the scene's speed", () => {
  it("a 24 scene starts at 24 even after a 60 video was made", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
    try {
      rememberExport(null, { longSide: 0, fps: 60, quality: 20 });
      const at24 = runCommand(scene(), "set_fps", { id: "f", fps: 24 }).elements.f;
      expect(lastChoice(null, at24).fps).toBe(24);
      expect(lastChoice(null, scene().elements.f).fps).toBe(30);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
