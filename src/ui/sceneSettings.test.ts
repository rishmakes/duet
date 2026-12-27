import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { runCommand } from "../commands";
import { emptyDoc } from "../document/types";
import { SceneFields } from "./SceneSettings";

function scene(fps?: number, follows = false) {
  let doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 1920, height: 1080 });
  doc = runCommand(doc, "set_duration", { id: "f", seconds: 5 });
  if (fps) doc = runCommand(doc, "set_fps", { id: "f", fps });
  if (follows) doc = runCommand(doc, "follow_footage", { id: "f", on: true });
  return doc.elements.f;
}
const show = (el: ReturnType<typeof scene>) => renderToStaticMarkup(createElement(SceneFields, { scene: el, close: () => {} }));

// a scene's size, length and speed were spread over the timeline bar and the right panel, and its speed nowhere (#418)
describe("scene settings", () => {
  it("shows name, size, length, frames a second and background in one box", () => {
    const html = show(scene());
    for (const word of ["Scene settings", "Name", "Length", "Frames a second", "Background"]) expect(html).toContain(word);
    expect(html).toMatch(/class="active"[^>]*data-name="fps-30"/);
  });

  it("says the length is in seconds, not a bare number (#128)", () => {
    expect(show(scene())).toMatch(/Length<\/span><input[^>]*><small class="num-unit">s<\/small>/);
  });

  it("marks the scene's own speed, and says the length follows the footage in Edit", () => {
    expect(show(scene(24))).toMatch(/class="active"[^>]*data-name="fps-24"/);
    expect(show(scene(undefined, true))).toContain("follows the footage");
  });
});
