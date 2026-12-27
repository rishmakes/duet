import { describe, expect, it } from "vitest";
import { factsOf } from "./mediaFacts";

describe("the details beside Media's preview (#530)", () => {
  it("shows a video's size, length, frame rate, file kind, uses and folder", () => {
    const facts = factsOf({ kind: "video", src: "/clips/Shot 1.mp4" }, { width: 1920, height: 1080, fps: 29.97, length: 48 }, 5, "Day 51");
    expect(facts.map(([k]) => k)).toEqual(["Size", "Length", "Frame rate", "File", "In your video", "Folder"]);
    expect(Object.fromEntries(facts)).toMatchObject({ Size: "1920 × 1080", "Frame rate": "29.97 fps", File: "MP4", "In your video": "5 times", Folder: "Day 51" });
  });

  it("shows only what is known: a picture has no length, a scene has no file or uses", () => {
    expect(factsOf({ kind: "image", src: "C:\\pics\\logo.png" }, { width: 800, height: 600 }, 0, null)).toEqual([
      ["Size", "800 × 600"],
      ["File", "PNG"],
      ["In your video", "Not yet"],
    ]);
    expect(factsOf({ kind: "scene", length: 8 }, { width: 1080, height: 1920, length: 8 }, 0, null).map(([k]) => k)).toEqual(["Size", "Length"]);
  });
});
