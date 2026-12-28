import { describe, expect, it } from "vitest";
// @ts-expect-error type error without @types/node package (as in vite.config.ts); vitest empties CSS imports, so read the file
import { readFileSync } from "node:fs";

const styles: string = readFileSync(new URL("../styles.css", import.meta.url), "utf8");

describe("the bar above the timeline (#534)", () => {
  it("never wraps its words onto a second line", () => {
    expect(styles).toMatch(/\.time-bar > \*,\s*\.time-bar button \{\s*white-space: nowrap;/);
  });
  it("drops what matters least before it runs out of room: length, then zoom, then the scene name", () => {
    const widthOf = (item: string) => Number(styles.match(new RegExp(`@container time \\(max-width: (\\d+)px\\) \\{\\s*\\.time-bar \\.${item} \\{\\s*display: none;`))?.[1]);
    expect(widthOf("time-length")).toBeGreaterThan(widthOf("time-zoom"));
    expect(widthOf("time-zoom")).toBeGreaterThan(widthOf("time-scene"));
  });
});
