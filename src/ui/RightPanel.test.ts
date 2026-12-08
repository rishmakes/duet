import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import RightPanel from "./RightPanel";

/** Every .tsx file under src, as written. */
const sources = import.meta.glob<string>("/src/**/*.tsx", { query: "?raw", import: "default", eager: true });

// the top bar scrolled away with the panel, so it could not be folded or switched once scrolled (#489)
describe("The right panel", () => {
  const html = renderToStaticMarkup(
    createElement(RightPanel, { top: createElement("div", { className: "panel-kind" }), children: createElement("p", null, "body") }),
  );

  it("keeps the top bar outside the part that scrolls", () => {
    expect(html).toBe('<aside class="right"><div class="panel-kind"></div><div class="right-body"><p>body</p></div></aside>');
  });

  it("is built in one place only, so every right panel scrolls the same way", () => {
    const own = Object.entries(sources).filter(([path, text]) => !path.endsWith("/RightPanel.tsx") && /<aside className=["{`]right\b/.test(text));
    expect(own.map(([path]) => path)).toEqual([]);
  });
});
