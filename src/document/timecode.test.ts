import { describe, expect, it } from "vitest";
import { markerJump, timecode } from "./time";

describe("timecode (#68)", () => {
  it("shows minutes, seconds and frames at the scene's speed", () => {
    expect(timecode(0, 30)).toBe("0:00:00");
    expect(timecode(62 + 5 / 30, 30)).toBe("1:02:05");
    expect(timecode(1 + 23 / 24, 24)).toBe("0:01:23");
    expect(timecode(0.5, 60)).toBe("0:00:30");
  });
});

describe("markerJump (#169)", () => {
  const ms = [{ t: 4 }, { t: 1 }, { t: 9 }];
  it("finds the marker after and before the playhead, in time order", () => {
    expect(markerJump(ms, 0, 1)).toBe(1);
    expect(markerJump(ms, 4, 1)).toBe(9);
    expect(markerJump(ms, 4, -1)).toBe(1);
    expect(markerJump(ms, 5, -1)).toBe(4);
  });
  it("gives null past the last one, or with no markers", () => {
    expect(markerJump(ms, 9, 1)).toBeNull();
    expect(markerJump(ms, 1, -1)).toBeNull();
    expect(markerJump(undefined, 3, 1)).toBeNull();
  });
});
