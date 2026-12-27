import { describe, expect, it } from "vitest";
import { emptyDoc } from "../document/types";
import { runCommand } from "../commands";
import { serializeDoc } from "../document/serialize";
import { outline } from "../ai/outline";
import { svgLeavesOut } from "../document/svg";

describe("glass: a shape blurs what is behind it (#14)", () => {
  it("the blur is kept in the file only when it is set", () => {
    let doc = runCommand(emptyDoc(), "create_element", { type: "rect", id: "r", x: 0, y: 0, width: 100, height: 60 });
    expect(serializeDoc(doc)).not.toContain("blurBehind");
    doc = runCommand(doc, "set_props", { ids: ["r"], props: { blurBehind: 24, fill: "#ffffff22" } });
    expect(JSON.parse(serializeDoc(doc)).elements.r.blurBehind).toBe(24);
    expect(outline(doc)).toContain("glass 24px");
  });
  it("SVG export says plainly that it leaves the glass blur out", () => {
    let doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 100, height: 100 });
    doc = runCommand(doc, "create_element", { type: "rect", id: "r", parentId: "f", x: 0, y: 0, width: 50, height: 50 });
    expect(svgLeavesOut(doc, ["f"])).toBeNull();
    doc = runCommand(doc, "set_props", { ids: ["r"], props: { blurBehind: 10 } });
    expect(svgLeavesOut(doc, ["f"])).toContain("leave out the glass blur");
  });
});
