import { describe, expect, it } from "vitest";
// @ts-expect-error type error without @types/node package (as in vite.config.ts); vitest empties CSS imports, so read the file
import { readFileSync } from "node:fs";

// #344: pressing a marker picks it. It never takes the playhead there, and the menu has no "Make it a range": its edge is pulled instead.
const strip: string = readFileSync(new URL("./TimeStrip.tsx", import.meta.url), "utf8");
const menus: string = readFileSync(new URL("./popMenus.ts", import.meta.url), "utf8");

describe("range markers by hand (#344)", () => {
  it("pressing a marker does not move the playhead", () => {
    const at = strip.indexOf("const dragMarker = ");
    const body = strip.slice(at, strip.indexOf("\n  };\n", at));
    expect(body).not.toMatch(/\bseek\(/);
    expect(body).toContain("setMarkerPick(m.id)");
  });
  it("the right-click menu has no range toggle", () => {
    expect(menus).not.toMatch(/Make it a (range|moment)/);
  });
  it("a marker has a grip at each edge to pull", () => {
    expect(strip).toContain('data-name="marker-start"');
    expect(strip).toContain('data-name="marker-end"');
  });
});
