import { describe, expect, it } from "vitest";
import { bestMatch, filesIn, guesses } from "./movedFiles";
import { emptyDoc } from "../document/types";
import { runCommand } from "../commands";

describe("finding moved footage (#314)", () => {
  it("guesses the same folder move for the other files, then beside the found one", () => {
    const found = { from: "/Users/r/content/day-039/Footage/a.mov", to: "/Users/r/content/2026/day-039/Footage/a.mov" };
    expect(guesses(found, "/Users/r/content/day-039/Sound/b.wav")).toEqual(["/Users/r/content/2026/day-039/Sound/b.wav", "/Users/r/content/2026/day-039/Footage/b.wav"]);
    expect(guesses(found, "/elsewhere/c.mov")).toEqual(["/Users/r/content/2026/day-039/Footage/c.mov"]);
  });

  it("works with Windows paths", () => {
    const found = { from: "C:\\Clips\\Shoot\\a.mp4", to: "D:\\Moved\\Shoot\\a.mp4" };
    expect(guesses(found, "C:\\Clips\\Shoot\\b.mp4")).toEqual(["D:\\Moved\\Shoot\\b.mp4"]);
  });

  it("lists the clip and sound files a design plays, not its pictures", () => {
    let d = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 100, height: 100 });
    d = runCommand(d, "create_element", { type: "video", id: "v", parentId: "f", x: 0, y: 0, width: 100, height: 100, props: { src: "/a.mov", start: 0, end: 1 } });
    d = runCommand(d, "add_media", { items: [{ id: "p", name: "p.png", kind: "image", src: "/p.png" }, { id: "s", name: "s.wav", kind: "sound", src: "/s.wav" }] });
    expect(filesIn(d).sort()).toEqual(["/a.mov", "/s.wav"]);
  });

  it("picks the place that keeps most of the old folders, or the one a found file's move points to", () => {
    const from = "/Users/r/content/day-039/Footage/a.mov";
    const places = ["/Users/r/Documents/Duet/Clips/a.mov", "/Users/r/content/2026/day-039/Footage/a.mov"];
    expect(bestMatch(from, places, [])).toBe("/Users/r/content/2026/day-039/Footage/a.mov");
    expect(bestMatch(from, [], [])).toBeUndefined();
    const moved = [{ from: "/Users/r/content/day-039/Footage/b.mov", to: "/Users/r/Documents/Duet/Clips/b.mov" }];
    expect(bestMatch(from, places, moved)).toBe("/Users/r/Documents/Duet/Clips/a.mov");
  });
});
