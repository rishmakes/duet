import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import SidePanel from "./SidePanel";

/** Every .tsx file under src, as written. */
const sources = import.meta.glob<string>("/src/**/*.tsx", { query: "?raw", import: "default", eager: true });

// the top bar scrolled away with the panel, so it could not be folded or switched once scrolled (#489)
describe("A side panel", () => {
  const html = renderToStaticMarkup(
    createElement(SidePanel, { side: "right", top: createElement("div", { className: "panel-kind" }), children: createElement("p", null, "body") }),
  );

  it("keeps the top outside the part that scrolls", () => {
    expect(html).toBe('<aside class="right"><div class="panel-kind"></div><div class="side-body"><p>body</p></div></aside>');
  });

  // the left panel's scroll bar ran up beside its tabs the same way (#447)
  it("puts the left panel's tabs outside the part that scrolls too", () => {
    const left = renderToStaticMarkup(createElement(SidePanel, { side: "left", top: createElement("div", { className: "tabs" }), children: "list" }));
    expect(left).toBe('<aside class="left"><div class="tabs"></div><div class="side-body">list</div></aside>');
  });

  it("is built in one place only, so both side panels scroll the same way", () => {
    const own = Object.entries(sources).filter(([path, text]) => !path.endsWith("/SidePanel.tsx") && /<aside className=["{`](left|right)\b/.test(text));
    expect(own.map(([path]) => path)).toEqual([]);
  });
});
