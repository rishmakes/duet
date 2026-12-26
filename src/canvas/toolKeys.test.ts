import { describe, expect, it } from "vitest";
import { toolForKey } from "./toolKeys";

const plain = { shift: false, alt: false, mod: false };

describe("tool letters", () => {
  it("a plain letter picks its tool", () => {
    expect(toolForKey("p", plain, false)).toBe("pen");
    expect(toolForKey("T", plain, false)).toBe("text");
    expect(toolForKey("v", plain, false)).toBe("move");
  });

  it("Shift, Option, Command or Control with the letter picks no tool (#69: Shift P gave the pen)", () => {
    expect(toolForKey("P", { ...plain, shift: true }, false)).toBeNull();
    expect(toolForKey("p", { ...plain, alt: true }, false)).toBeNull();
    expect(toolForKey("r", { ...plain, mod: true }, false)).toBeNull();
  });

  it("brush and eraser only in Photo", () => {
    expect(toolForKey("b", plain, false)).toBeNull();
    expect(toolForKey("b", plain, true)).toBe("brush");
    expect(toolForKey("e", plain, true)).toBe("eraser");
  });
});
