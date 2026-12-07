import { describe, expect, it } from "vitest";
import { runCommand } from "../commands";
import { emptyDoc } from "../document/types";
import { outOfView } from "./render";

const view = { x: 0, y: 0, width: 1000, height: 800 };

describe("skipping what is off screen (#329: a big page froze on every redraw)", () => {
  it("skips a frame wholly off screen and draws one that is partly on it", () => {
    let doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "far", x: 5000, y: 0, width: 400, height: 400 });
    doc = runCommand(doc, "create_element", { type: "frame", id: "edge", x: 900, y: 700, width: 400, height: 400 });
    expect(outOfView(doc, doc.elements.far, view)).toBe(true);
    expect(outOfView(doc, doc.elements.edge, view)).toBe(false);
  });

  it("keeps a frame whose shadow still reaches the screen", () => {
    let doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 1010, y: 0, width: 200, height: 200 });
    doc = runCommand(doc, "set_props", { ids: ["f"], props: { shadow: { color: "#000", blur: 20, x: -10, y: 0 } } });
    expect(outOfView(doc, doc.elements.f, view)).toBe(false);
  });

  it("always draws a group, which can reach past its box", () => {
    let doc = runCommand(emptyDoc(), "create_element", { type: "group", id: "g", x: 5000, y: 0, width: 10, height: 10 });
    expect(outOfView(doc, doc.elements.g, view)).toBe(false);
  });
});
