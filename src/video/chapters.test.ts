import { describe, expect, it } from "vitest";
import { chaptersOf } from "./scene";

describe("markers become chapters in the exported video (#533)", () => {
  it("each marker starts a chapter that runs to the next one or the end", () => {
    expect(chaptersOf([{ t: 20, name: "Two" }, { t: 0, name: "One" }], 0, 45)).toEqual([
      { start: 0, end: 20, name: "One" },
      { start: 20, end: 45, name: "Two" },
    ]);
  });
  it("with a work area, only markers inside it count, timed from its start", () => {
    expect(chaptersOf([{ t: 2, name: "Before" }, { t: 12, name: "In" }, { t: 40, name: "After" }], 10, 30)).toEqual([
      { start: 0, end: 2, name: "Start" },
      { start: 2, end: 20, name: "In" },
    ]);
  });
  it("a marker with no name is named by its time", () => {
    expect(chaptersOf([{ t: 75, name: " " }], 0, 90).map((c) => c.name)).toEqual(["Start", "Chapter at 1:15"]);
  });
  it("no markers, no chapters", () => {
    expect(chaptersOf([], 0, 30)).toEqual([]);
  });
});
