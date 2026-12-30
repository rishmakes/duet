import { describe, expect, it } from "vitest";
import { nextStartLag, step } from "./clips";

describe("keeping a picture on the voice (#531)", () => {
  it("never jumps a playing picture for a small gap: jumping again and again froze it", () => {
    for (const off of [-0.9, -0.3, -0.05, 0, 0.05, 0.3, 0.9]) expect(step(off, false, 0.1)).toBe("play on");
    expect(step(-1.2, false, 0.1)).toBe("go ahead and wait");
  });
  it("waits ahead of the voice, then sets off just before it gets there", () => {
    expect(step(0.5, true, 0.1)).toBe("wait");
    expect(step(0.09, true, 0.1)).toBe("set off");
  });
  it("goes further ahead when the voice got there first", () => {
    expect(step(-0.2, true, 0.1)).toBe("go ahead and wait");
  });
  it("learns how long a player takes to get going", () => {
    expect(nextStartLag(0.1, -0.06)).toBeCloseTo(0.13);
    expect(nextStartLag(0.1, 0.06)).toBeCloseTo(0.07);
    expect(nextStartLag(0.05, 0.2)).toBe(0);
    expect(nextStartLag(0.05, 0.9)).toBe(0.05);
  });
});
