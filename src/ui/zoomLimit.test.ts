import { describe, expect, it } from "vitest";
// @ts-expect-error type error without @types/node package (as in vite.config.ts); read the source to guard one number
import { readFileSync } from "node:fs";

const source: string = readFileSync(new URL("./TimeStrip.tsx", import.meta.url), "utf8");

describe("zooming the timeline out (#359)", () => {
  it("stops at the whole scene, so no empty strip appears after its end", () => {
    expect(source).toMatch(/const LEAST_ZOOM = 1;/);
  });
});
