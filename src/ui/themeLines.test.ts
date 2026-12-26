import { describe, expect, it } from "vitest";
// @ts-expect-error type error without @types/node package (as in vite.config.ts); vitest empties CSS imports, so read the file
import { readFileSync } from "node:fs";

// #448: parts of Duet are told apart by shade and space, not outlines. These checks keep it that way.
const css: string = readFileSync(new URL("../styles.css", import.meta.url), "utf8");

/** Every rule whose selector is exactly `selector`, as its body text. */
function rulesFor(selector: string): string[] {
  const out: string[] = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (m[1].trim().split("\n").pop()!.trim() === selector) out.push(m[2]);
  }
  return out;
}

/** The custom properties set in the first rule whose selector starts with `start`. */
function tokens(start: string): Record<string, string> {
  const m = css.match(new RegExp(`${start.replace(/[[\]().:"=]/g, "\\$&")}[^{]*\\{([^}]*)\\}`));
  const out: Record<string, string> = {};
  for (const t of m?.[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g) ?? []) out[t[1]] = t[2].trim();
  return out;
}

describe("fewer lines (#448)", () => {
  it("reads the style sheet", () => {
    expect(css.length).toBeGreaterThan(10000);
  });

  it("both looks set the seam and the edge", () => {
    for (const look of [":root {", ':root[data-theme="light"]']) {
      const t = tokens(look);
      expect(t["--seam"], look).toMatch(/^#[0-9a-f]{6}$/);
      expect(t["--seam"], look).not.toBe(t["--line"]);
      expect(t["--edge"], look).toBe("transparent");
    }
  });

  // the main regions of the window: none of them draws a full-strength line
  const regions = [".top", ".hist", ".home-bar", ".left", ".right", ".right-stack", ".toolbar", ".time", ".studio-bar", ".projects-side", ".win-titlebar"];
  it.each(regions)("%s is set apart by shade, not a line", (sel) => {
    const bodies = rulesFor(sel);
    expect(bodies.length, sel).toBeGreaterThan(0);
    for (const b of bodies) expect(b, sel).not.toMatch(/border[\w-]*\s*:[^;]*var\(--line\)/);
  });

  // the frame and the panel headers are marked by the faint seam, never a full line
  const seamed = [".top", ".hist", ".tabs", ".time-bar", ".panel-kind"];
  it.each(seamed)("%s is marked by the faint seam", (sel) => {
    expect(rulesFor(sel).join("\n"), sel).toMatch(/border-(top|bottom):\s*1px solid var\(--seam\)/);
  });

  // section dividers inside panels: space and headings do the job
  const sections = [".sec", ".panel-title", ".panel-switch-wrap", ".boards", ".time-bar", ".time-actions", ".panel-kind", ".chead", ".tabs"];
  it.each(sections)("%s has no divider line", (sel) => {
    for (const b of rulesFor(sel)) expect(b, sel).not.toMatch(/border-(top|bottom)\s*:[^;]*var\(--line\)/);
  });

  it("both panel tops share one header shade, set in both looks", () => {
    for (const look of [":root {", ':root[data-theme="light"]']) expect(tokens(look)["--panel-head"], look).toMatch(/color-mix/);
    for (const sel of [".tabs", ".panel-kind"]) expect(rulesFor(sel).join("\n"), sel).toMatch(/background:\s*var\(--panel-head\)/);
  });

  it("both looks set the track strip", () => {
    for (const look of [":root {", ':root[data-theme="light"]']) expect(tokens(look)["--track"], look).toMatch(/^rgba\(/);
  });

  it("the timeline sets tracks apart by shade: names a step off, each track a strip", () => {
    expect(rulesFor(".time-name").join("\n")).toMatch(/background:\s*var\(--panel-2\)/);
    expect(rulesFor(".time-row:not(.ruler):not(.time-fill) > .time-lane").join("\n")).toMatch(/var\(--track\)/);
  });

  it("Home's page is a step from its bar", () => {
    expect(rulesFor(".home-screen").join("\n")).toMatch(/background:\s*var\(--canvas\)/);
    for (const b of rulesFor(".home-content")) expect(b).not.toMatch(/background/);
    for (const b of rulesFor(".home-bar")) expect(b).not.toMatch(/background:\s*var\(--canvas\)/);
  });

  it("nothing animates while the look changes, so no part stops half-way in the old colours", () => {
    expect(rulesFor(":root[data-theme-switching] *::after").join("\n")).toMatch(/transition:\s*none\s*!important/);
  });

  // controls carry their own fill, so their outline stays out of sight
  const controls = [".f", ".mini", ".pill", ".chip", ".seg2", ".mode"];
  it.each(controls)("%s is filled, with no visible outline", (sel) => {
    const b = rulesFor(sel).join("\n");
    expect(b, sel).toMatch(/background:\s*var\(--panel-2\)/);
    expect(b, sel).not.toMatch(/border\s*:[^;]*var\(--line\)/);
  });
});

describe("a picked gap (#525)", () => {
  it("never wears a clip's colour", () => {
    const body = rulesFor(".time-gap").join("");
    expect(body).toContain("dashed");
    expect(body).not.toMatch(/--accent/);
  });
});

describe("Windows' own top bar is slim (#433)", () => {
  it("small words, one height shared by the bar and the room under it", () => {
    const bar = css.match(/\n\.win-titlebar \{([^}]*)\}/)?.[1] ?? "";
    const name = css.match(/\n\.win-menu-name \{([^}]*)\}/)?.[1] ?? "";
    expect(bar).toContain("height: var(--win-bar)");
    expect(name).toContain("font-size: 11px");
    expect(css).not.toMatch(/\.app\.win[^{]*\{[^}]*26px/);
  });
});

describe("the bar under the timeline (#335)", () => {
  it("the bar under the timeline is thin, and a full row scrolls sideways", () => {
    const bar = css.match(/\n\.time-actions \{([^}]*)\}/)?.[1] ?? "";
    const act = css.match(/\n\.time-act \{([^}]*)\}/)?.[1] ?? "";
    expect(bar).toContain("overflow-x: auto");
    expect(act).toContain("font-size: 10px");
    expect(act).toContain("padding: 2px 6px");
  });
});

describe("a part filling the window by ~ (#385)", () => {
  it("tiles keep their size, so a wider panel shows more of them, never bigger ones", () => {
    const rule = css.match(/\.media-grid,\s*\.brand-palette,\s*\.asset-tiles,\s*\.captions-tiles\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(rule).toContain("repeat(auto-fill, minmax(var(--tile), 1fr))");
    for (const sel of [".media-grid", ".brand-palette", ".asset-tiles", ".captions-tiles"]) {
      expect(css).not.toMatch(new RegExp(`\\n\\${sel} \\{[^}]*repeat\\(\\d`)); // no fixed count of columns left
    }
  });
  it("has no tool row, for the timeline, the picture or a panel", () => {
    const hidden = css.match(/([^{}]+)\{\s*display: none;\s*\}/g)?.find((r) => r.includes(".app.canvas-max .studio-bar")) ?? "";
    for (const sel of [".app.time-max .studio-bar", ".app.panel-max .studio-bar"]) expect(hidden).toContain(sel);
  });
  it("the preview alone hides the side panels and the chat, which floated onto its corner and covered Back", () => {
    const hidden = css.match(/([^{}]+)\{\s*display: none;\s*\}/g)?.find((r) => r.includes(".app.canvas-max .right-stack")) ?? "";
    for (const sel of [".app.canvas-max .left", ".app.canvas-max .right", ".app.canvas-max .panel-strip", ".app.canvas-max .chat"]) expect(hidden).toContain(sel);
  });
  it("a side panel alone hides the other parts, so none opens empty room", () => {
    const hidden = css.match(/([^{}]+)\{\s*display: none;\s*\}/g)?.find((r) => r.includes(".app.panel-max-right .left")) ?? "";
    for (const sel of [".app.panel-max main.canvas", ".app.panel-max .time", ".app.panel-max .panel-strip", ".app.panel-max-left .right-stack"]) expect(hidden).toContain(sel);
  });
});

describe("the timeline full window (#385)", () => {
  it("hides every part placed in a side or the canvas, which have no place there and made empty room (folded strips, the right panel with its chat)", () => {
    const hidden = css.match(/([^{}]+)\{\s*display: none;\s*\}/g)?.find((r) => r.includes(".app.time-max main.canvas")) ?? "";
    const placed = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((m) => /grid-area:\s*(left|right|canvas|tabs);/.test(m[2]))
      .map((m) => m[1].trim().split("\n").pop()!.trim())
      .filter((sel) => !sel.startsWith(".app.swapped") && !sel.includes(" > ") && sel !== ".canvas");
    expect(placed.length).toBeGreaterThan(4);
    for (const sel of placed) expect(hidden, sel).toContain(`.app.time-max ${sel.split(".").filter(Boolean)[0] === "panel-strip" ? ".panel-strip" : sel}`);
  });
});
