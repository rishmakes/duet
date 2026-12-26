import { describe, expect, it } from "vitest";
import { runCommand } from "../commands";
import { emptyDoc } from "../document/types";
import { clearSolo, getSolo, leftOut, soloView, toggleSolo } from "./solo";

function scene() {
  let doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 1920, height: 1080 });
  for (const id of ["a", "b", "c"]) doc = runCommand(doc, "create_element", { type: "rect", id, parentId: "f", x: 0, y: 0, width: 10, height: 10 });
  return runCommand(doc, "set_duration", { id: "f", seconds: 10 });
}

describe("solo (#509)", () => {
  it("shows only the soloed layers of a scene, without changing the design", () => {
    const doc = scene();
    const seen = soloView(doc, new Set(["b", "c"]));
    expect(seen.elements.f.childIds).toEqual(["b", "c"]);
    expect(doc.elements.f.childIds).toEqual(["a", "b", "c"]);
  });

  it("changes nothing when nothing in the scene is soloed", () => {
    const doc = scene();
    expect(soloView(doc, new Set())).toBe(doc);
    expect(soloView(doc, new Set(["elsewhere"]))).toBe(doc);
  });

  it("turns a layer on and off, and keeps others soloed", () => {
    clearSolo();
    toggleSolo(["a"]);
    toggleSolo(["b"]);
    expect([...getSolo()]).toEqual(["a", "b"]);
    toggleSolo(["a"]);
    expect([...getSolo()]).toEqual(["b"]);
    clearSolo();
    expect(getSolo().size).toBe(0);
  });

  it("dims in the timeline only the layers left out of solo", () => {
    const f = scene().elements.f;
    expect(leftOut(f, ["a"], new Set(["b"]))).toBe(true);
    expect(leftOut(f, ["b"], new Set(["b"]))).toBe(false);
    expect(leftOut(f, ["a"], new Set())).toBe(false);
    expect(leftOut(f, ["a"], new Set(["elsewhere"]))).toBe(false);
  });
});
