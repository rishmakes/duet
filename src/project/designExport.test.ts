import { describe, expect, it } from "vitest";
import { runCommand } from "../commands";
import { emptyDoc } from "../document/types";
import { countFiles, designFileName, kindGroups, plannedFiles, readingOrder, standardEnding } from "./designExport";
import { pickedTargets, screensByBoard, videoTarget } from "./exporter";

function screens() {
  let d = runCommand(emptyDoc(), "create_element", { id: "a", type: "frame", x: 0, y: 0, width: 100, height: 100 });
  d = runCommand(d, "create_element", { id: "b", type: "frame", x: 200, y: 0, width: 100, height: 100 });
  d = runCommand(d, "create_element", { id: "r", type: "rect", x: 400, y: 0, width: 50, height: 50 });
  const named = (id: string, name: string) => ({ ...d.elements[id], name });
  return { ...d, elements: { ...d.elements, a: named("a", "Home"), b: named("b", "Home"), r: named("r", "Logo") } };
}

describe("design export files", () => {
  it("makes one file per screen, with the ending after the name and no two names alike", () => {
    const files = plannedFiles(screens(), ["a", "b"], { kind: "png", scale: 2, ending: "@2x" }, "/out", "Site");
    expect(files.map((f) => f.path)).toEqual(["/out/Home@2x.png", "/out/Home 2@2x.png"]);
  });

  it("keeps every screen in one PDF, named after the project", () => {
    const files = plannedFiles(screens(), ["a", "b"], { kind: "pdf", scale: 1, ending: "" }, "/out", "Site");
    expect(files).toEqual([{ ids: ["a", "b"], path: "/out/Site.pdf" }]);
  });

  it("puts a PDF's pages in reading order: top row first, each row left to right, whatever order the screens were made in (#458)", () => {
    let d = emptyDoc();
    const add = (id: string, x: number, y: number) => (d = runCommand(d, "create_element", { id, type: "frame", x, y, width: 100, height: 100 }));
    add("late-left", 0, 4); // made last but sits first, a little lower than its row
    add("second-row", 0, 200);
    add("right", 400, 0);
    add("middle", 200, -3);
    expect(readingOrder(d, ["second-row", "right", "middle", "late-left"])).toEqual(["late-left", "middle", "right", "second-row"]);
    expect(plannedFiles(d, ["right", "late-left"], { kind: "pdf", scale: 1, ending: "" }, "/out", "Site")[0].ids).toEqual(["late-left", "right"]);
  });

  it("makes a Photoshop file only from a frame", () => {
    const doc = screens();
    expect(plannedFiles(doc, ["a", "r"], { kind: "psd", scale: 1, ending: "" }, "/out", "Site").map((f) => f.path)).toEqual(["/out/Home.psd"]);
    expect(countFiles(doc, ["r"], [{ kind: "psd", scale: 1, ending: "" }])).toBe(0);
  });

  it("counts files across kinds", () => {
    expect(countFiles(screens(), ["a", "b", "r"], [{ kind: "png", scale: 1, ending: "" }, { kind: "pdf", scale: 1, ending: "" }])).toBe(4);
  });

  it("never lets an ending reach into another folder", () => {
    expect(plannedFiles(screens(), ["a"], { kind: "svg", scale: 1, ending: "/../x" }, "/out", "Site")[0].path).toBe("/out/Home-..-x.svg");
  });

  it("names sizes only for pictures made of pixels", () => {
    expect(standardEnding({ kind: "jpg", scale: 3 })).toBe("@3x");
    expect(standardEnding({ kind: "svg", scale: 3 })).toBe("");
    expect(designFileName({ kind: "png", scale: 2 })).toBe("PNG 2x");
    expect(designFileName({ kind: "psd", scale: 2 })).toBe("Photoshop");
  });
});

describe("kindGroups", () => {
  it("sorts file types into Picture, Vector and Document, with Layered only in Photo", () => {
    expect(kindGroups(false).map((g) => g.name)).toEqual(["Picture", "Vector", "Document"]);
    expect(kindGroups(true).map((g) => g.name)).toEqual(["Picture", "Vector", "Document", "Layered"]);
    expect(kindGroups(false).flatMap((g) => g.kinds)).toEqual(["png", "jpg", "svg", "pdf"]);
  });
});

describe("screensByBoard and pickedTargets", () => {
  it("lists screens board by board, and picks only what is selected", () => {
    const d = screens();
    const withBoards = { ...d, boards: [{ id: "b1", name: "One" }, { id: "b2", name: "Two", rootIds: ["b"] }], board: "b1", rootIds: ["a"] };
    expect(screensByBoard(withBoards)).toEqual([
      { id: "b1", name: "One", open: true, screens: ["a"] },
      { id: "b2", name: "Two", open: false, screens: ["b"] },
    ]);
    expect(screensByBoard(d)[0].screens).toEqual(["a", "b"]);
    expect(pickedTargets(d, [])).toEqual([]);
    expect(pickedTargets(d, ["b"])).toEqual(["b"]);
  });

  it("makes a video of a picked scene in any view, and design files of a picked screen (#467)", () => {
    const d = screens();
    const withScene = { ...d, elements: { ...d.elements, b: { ...d.elements.b, duration: 5 } } };
    // in Design, picking the scene gives the video rows, not the design rows
    expect(videoTarget(withScene, ["b"])).toBe("b");
    expect(videoTarget(withScene, ["a"])).toBeNull();
    // two picked: design files of both
    expect(videoTarget(withScene, ["a", "b"])).toBeNull();
    // nothing picked without an open scene is nothing (#494)
    expect(videoTarget(withScene, [])).toBeNull();
    // nothing picked with an open scene (Video mode) uses that open scene
    expect(videoTarget(withScene, [], "b")).toBe("b");
    // a non-scene or missing open scene falls back to nothing
    expect(videoTarget(withScene, [], "a")).toBeNull();
    expect(videoTarget(withScene, [], "missing")).toBeNull();
    // picking a design frame overrides the open scene so selection still wins
    expect(videoTarget(withScene, ["a"], "b")).toBeNull();
    // a picked clip inside a scene makes that scene's video
    const withClip = { ...withScene, elements: { ...withScene.elements, c: { ...withScene.elements.a, id: "c", parentId: "b", duration: 3 } } };
    expect(videoTarget(withClip, ["c"])).toBe("b");
  });
});
