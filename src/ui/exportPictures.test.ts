import { expect, it } from "vitest";
// @ts-expect-error type error without @types/node package (as in vite.config.ts); vitest empties CSS imports, so read the file
import { readFileSync } from "node:fs";

const read = (file: string): string => readFileSync(new URL(file, import.meta.url), "utf8");

// a vertical nested scene is see-through around its footage: the Export page showed only the strip of footage on grey, but the file is the whole shape with black (#399)
it("a video's pictures in Export have the black behind them that the file has", () => {
  const rule = [...read("../styles.css").matchAll(/([^{}]+)\{([^{}]*)\}/g)].find((m) => m[1].includes(".x-thumb.film img"));
  expect(rule?.[1]).toContain(".export-picture canvas");
  expect(rule?.[2]).toContain("background: #000");
  // only a video: a PNG keeps what is see-through
  expect(read("./ExportMenu.tsx").match(/<Head[^>]*\sfilm\s/g)).toHaveLength(1);
});
