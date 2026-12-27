import { describe, expect, it } from "vitest";
import { partToPlace, placeMark, sourceTime } from "./sourceView";

const clip = { src: "/talk.mp4", kind: "video" as const, name: "talk.mp4", seconds: 20 };

describe("marking a part of a clip before it goes on the timeline (#322)", () => {
  it("keeps the marks inside the clip and apart", () => {
    expect(placeMark("in", -3, 0, 20, 20)).toBe(0);
    expect(placeMark("out", 25, 0, 20, 20)).toBe(20);
    expect(placeMark("in", 9.95, 0, 10, 20)).toBeCloseTo(9.9);
    expect(placeMark("out", 2, 5, 20, 20)).toBeCloseTo(5.1);
  });
  it("places only the marked part, from where it starts in the file", () => {
    expect(partToPlace(clip, 2, 5.5, 20)).toEqual({ src: "/talk.mp4", kind: "video", name: "talk.mp4", seconds: 3.5, from: 2 });
  });
  it("places the whole clip when nothing is marked", () => {
    expect(partToPlace(clip, 0, 20, 20)).toEqual({ src: "/talk.mp4", kind: "video", name: "talk.mp4", seconds: 20 });
  });
  it("says times in minutes, seconds and tenths", () => {
    expect(sourceTime(65.25)).toBe("1:05.3");
    expect(sourceTime(3)).toBe("0:03.0");
  });
});
