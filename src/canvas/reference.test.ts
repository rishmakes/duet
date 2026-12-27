import { describe, expect, it } from "vitest";
import { emptyDoc } from "../document/types";
import { runCommand } from "../commands";
import { serializeDoc } from "../document/serialize";
import { outline } from "../ai/outline";

describe("a reference picture is kept to check against, never exported (#19)", () => {
  it("the mark is saved only when set, and the AI reads it as a reference", () => {
    let doc = runCommand(emptyDoc(), "create_element", { type: "image", id: "p", x: 0, y: 0, width: 100, height: 60, props: { src: "assets/heart.png" } });
    expect(serializeDoc(doc)).not.toContain("reference");
    doc = runCommand(doc, "set_props", { ids: ["p"], props: { reference: true } });
    expect(JSON.parse(serializeDoc(doc)).elements.p.reference).toBe(true);
    expect(outline(doc)).toContain("reference picture assets/heart.png (only for checking the design against");
  });
});
