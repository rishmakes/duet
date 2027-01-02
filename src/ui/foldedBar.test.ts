import { expect, it } from "vitest";
// @ts-expect-error type error without @types/node package (as in vite.config.ts); vitest empties CSS imports, so read the file
import { readFileSync } from "node:fs";

const css: string = readFileSync(new URL("../styles.css", import.meta.url), "utf8");

// 2 Jan: a tall picture stretched its row in the folded projects bar, so only its top showed
it("a project's picture in the folded bar is laid on its square, never stretching it", () => {
  const rule = css.match(/\n\.projects-strip-item img \{([^}]*)\}/)?.[1];
  for (const line of ["position: absolute", "height: 100%", "object-fit: cover"]) expect(rule).toContain(line);
});
