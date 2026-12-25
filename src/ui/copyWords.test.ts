import { describe, expect, it } from "vitest";
import { plainWords } from "./copyWords";

describe("plainWords", () => {
  it("keeps the words and their lines as they are", () => {
    expect(plainWords("Made the title bigger.\n• Moved the button\n• Changed the colour")).toBe("Made the title bigger.\n• Moved the button\n• Changed the colour");
  });
  it("drops hard spaces, hidden marks and spaces at line ends", () => {
    expect(plainWords("  Hello\u00a0there  \nsecond\u200b line\t\n")).toBe("Hello there\nsecond line");
  });
});
