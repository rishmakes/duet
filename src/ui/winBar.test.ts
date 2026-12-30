import { expect, it } from "vitest";
// @ts-expect-error type error without @types/node package (as in vite.config.ts); vitest empties CSS imports, so read the file
import { readFileSync } from "node:fs";

const css: string = readFileSync(new URL("../styles.css", import.meta.url), "utf8");

// Windows only: Duet's own thin bar lies over the very top (#433). Seen on the PC, 31 Dec: Present's Close was half under it.
it("what sits at the top of a page over the whole window starts below the Windows bar", () => {
  const rule = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find((m) => m[1].includes(".app.win .home-screen"));
  for (const page of [".home-screen", ".vc-screen", ".present-bar"]) expect(rule?.[1]).toContain(`.app.win ${page}`);
  expect(rule?.[2]).toContain("top: var(--win-bar)");
});
