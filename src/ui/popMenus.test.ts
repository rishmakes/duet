import { describe, expect, it } from "vitest";
import { boardMenu, choiceMenu, gapMenu, markerMenu, mediaMenu, newMenu, pickedOnRightClick, selectionMenu, styleMenu, trackMenu, workAreaMenu } from "./popMenus";
import { copyPicked } from "../canvas/CanvasView";
import { runCommand } from "../commands";
import { emptyDoc } from "../document/types";
import { loadDoc, resetStore, select } from "../state/store";
import type { MenuEntry } from "./PopMenu";

/** A menu as words: labels, "-" for a line, "colours" for a row of colours. */
const words = (m: MenuEntry[]) => m.map((e) => (e === "line" ? "-" : "label" in e ? e.label : "colours"));
const none = () => {};

describe("every place's menu (#513)", () => {
  it("the canvas menu copies, and pastes once something was copied (#56)", () => {
    resetStore();
    loadDoc(runCommand(emptyDoc(), "create_element", { type: "rect", id: "r", x: 0, y: 0, width: 10, height: 10 }), "Start");
    select([]);
    expect(selectionMenu()).toEqual([]);
    select(["r"]);
    expect(words(selectionMenu()).slice(0, 2)).toEqual(["Duplicate", "Copy"]);
    copyPicked();
    expect(words(selectionMenu()).slice(0, 3)).toEqual(["Duplicate", "Copy", "Paste"]);
    select([]);
    expect(words(selectionMenu())).toEqual(["Paste"]);
  });
  it("a board can move only where there is room", () => {
    expect(words(boardMenu("a", 0, 3, none, none))).toEqual(["Rename", "Duplicate", "Move down", "-", "Delete board"]);
    expect(words(boardMenu("c", 2, 3, none, none))).toEqual(["Rename", "Duplicate", "Move up", "-", "Delete board"]);
  });
  it("a track says what goes with it before it goes", () => {
    expect(words(trackMenu("s", 0, 2, none)).slice(-1)[0]).toBe("Delete track and its 2 clips");
    expect(words(trackMenu("s", 0, 1, none)).slice(-1)[0]).toBe("Delete track and its 1 clip");
    expect(words(trackMenu("s", 0, 0, none)).slice(-1)[0]).toBe("Delete track");
  });
  it("a marker, the work area and a gap", () => {
    expect(words(markerMenu("s", "m", none))).toEqual(["Rename", "colours", "-", "Remove marker"]);
    expect(words(workAreaMenu("s"))).toEqual(["Clear the work area"]);
    expect(words(gapMenu(none))).toEqual(["Close the gap"]);
  });
  it("Media offers what fits the thing", () => {
    const act = { open: none, rename: none, toTimeline: none, addInto: none, remove: none };
    expect(words(mediaMenu({ id: "s", kind: "scene", scene: true, kept: false }, act))).toEqual(["Open on the timeline", "Rename"]);
    expect(words(mediaMenu({ id: "f", kind: "folder", scene: false, kept: true }, act))).toEqual(["Rename", "Add to the timeline", "Add clips into this folder", "-", "Remove folder from Media"]);
    expect(words(mediaMenu({ id: "v", kind: "video", src: "/a.mov", folderId: "f", scene: false, kept: true }, act))).toEqual(["Rename", "Add to the timeline", "Show in Finder", "Move to the top", "-", "Remove from Media"]);
  });
  it("a list of choices marks the one in use", () => {
    const m = choiceMenu([["a", "All", "list"], ["b", "Video", "film"]], "b", none);
    expect(m.map((e) => typeof e === "object" && "on" in e && e.on)).toEqual([false, true]);
  });
  it("a caption style", () => {
    expect(words(styleMenu("x", none))).toEqual(["Rename", "Duplicate", "Delete"]);
  });
});

// a right click on one of two picked clips, or on a keyframe of one, picked only that one, so Delete or Nest from its menu left the other (#52)
describe("a right click on a clip", () => {
  it("keeps everything picked when it lands on one of them", () => {
    expect(pickedOnRightClick(["a", "b"], "b")).toEqual(["a", "b"]);
  });
  it("picks only what it lands on when that was not picked", () => {
    expect(pickedOnRightClick(["a", "b"], "c")).toEqual(["c"]);
  });
});

describe("empty room on the timeline (#526)", () => {
  it("offers a new text and a solid; a plain square added nothing, so New shape went (the creator, 26 Dec)", () => {
    expect(words(newMenu("s"))).toEqual(["New text", "New solid"]);
  });
});
