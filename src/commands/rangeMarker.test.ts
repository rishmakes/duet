import { describe, expect, it } from "vitest";
import { runCommand } from ".";
import { outline } from "../ai/outline";
import { emptyDoc } from "../document/types";

function scene() {
  const d = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 1920, height: 1080 });
  return runCommand(d, "set_duration", { id: "f", seconds: 20 });
}

describe("range markers (#344)", () => {
  it("marks a stretch of time, kept inside the scene", () => {
    const d = runCommand(scene(), "add_marker", { id: "f", markerId: "m", t: 5, end: 30, name: "Intro" });
    expect(d.elements.f.markers[0]).toEqual({ id: "m", t: 5, end: 20, name: "Intro", color: expect.any(String) });
  });

  it("a single moment has no end, and a range too short to see is a moment", () => {
    expect(runCommand(scene(), "add_marker", { id: "f", t: 5 }).elements.f.markers[0].end).toBeUndefined();
    expect(runCommand(scene(), "add_marker", { id: "f", t: 5, end: 5.05 }).elements.f.markers[0]).not.toHaveProperty("end");
  });

  it("becomes a range and a moment again, and moves whole", () => {
    let d = runCommand(scene(), "add_marker", { id: "f", markerId: "m", t: 2 });
    d = runCommand(d, "update_marker", { id: "f", markerId: "m", end: 6 });
    expect(d.elements.f.markers[0]).toMatchObject({ t: 2, end: 6 });
    const moved = runCommand(d, "update_marker", { id: "f", markerId: "m", t: 10, end: 14 });
    expect(moved.elements.f.markers[0]).toMatchObject({ t: 10, end: 14 });
    // renaming keeps the range
    expect(runCommand(d, "update_marker", { id: "f", markerId: "m", name: "Cut this" }).elements.f.markers[0]).toMatchObject({ end: 6, name: "Cut this" });
    const moment = runCommand(d, "update_marker", { id: "f", markerId: "m", end: null });
    expect(moment.elements.f.markers[0]).not.toHaveProperty("end");
    expect(d.elements.f.markers[0].end).toBe(6);
  });

  it("pulling the start edge keeps the end, and pulling an edge back to nothing makes a moment (#344)", () => {
    let d = runCommand(scene(), "add_marker", { id: "f", markerId: "m", t: 4, end: 9 });
    d = runCommand(d, "update_marker", { id: "f", markerId: "m", t: 2, end: 9 });
    expect(d.elements.f.markers[0]).toMatchObject({ t: 2, end: 9 });
    const pulledBack = runCommand(d, "update_marker", { id: "f", markerId: "m", end: 2 });
    expect(pulledBack.elements.f.markers[0]).not.toHaveProperty("end");
    expect(pulledBack.elements.f.markers[0].t).toBe(2);
    // a moment pulled out becomes a range
    const out = runCommand(pulledBack, "update_marker", { id: "f", markerId: "m", end: 5 });
    expect(out.elements.f.markers[0]).toMatchObject({ t: 2, end: 5 });
  });

  it("the AI reads moments and ranges with their names", () => {
    let d = runCommand(scene(), "add_marker", { id: "f", t: 1, name: "Hook" });
    d = runCommand(d, "add_marker", { id: "f", t: 4, end: 9, name: "Intro" });
    expect(outline(d)).toContain('markers 1s "Hook", 4s to 9s "Intro"');
  });
});
