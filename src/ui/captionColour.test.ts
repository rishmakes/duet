import { describe, expect, it } from "vitest";
// @ts-expect-error type error without @types/node package (as in vite.config.ts); read the source to guard one rule
import { readFileSync } from "node:fs";

const panel: string = readFileSync(new URL("./PropertiesPanel.tsx", import.meta.url), "utf8");

describe("the right panel while working on captions", () => {
  it("keeps the Properties and Colour buttons, and lets Colour open", () => {
    expect(panel).toMatch(/if \(tab !== "color" && .*captionsTab\)\) \{\s*return <CaptionCustomize top=\{switchElement\} \/>;/);
  });
});
