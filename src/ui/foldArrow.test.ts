import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FoldButton } from "./PanelStrip";

// a typed "›" sits on the line of text, so the arrow beside Properties looked low in its box (#520)
describe("the arrow that folds a panel", () => {
  it("is drawn in the middle of its box, not typed", () => {
    for (const side of ["l", "r"] as const) {
      const html = renderToStaticMarkup(createElement(FoldButton, { side, folding: true, title: "Fold", onClick: () => {} }));
      expect(html).toContain('viewBox="0 0 10 10"');
      expect(html).not.toMatch(/[‹›]/);
    }
  });
});
