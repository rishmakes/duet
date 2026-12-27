import { describe, expect, it } from "vitest";
import { runCommand } from "../commands";
import { emptyDoc } from "../document/types";
import { changedIds } from "./changed";

describe("what the AI changed, for its working area (#229)", () => {
  const start = () => {
    let d = runCommand(emptyDoc(), "create_element", { id: "f1", type: "frame", x: 0, y: 0, width: 300, height: 300 });
    d = runCommand(d, "create_element", { id: "f2", type: "frame", x: 400, y: 0, width: 300, height: 300 });
    return runCommand(d, "create_element", { id: "r1", type: "rect", parentId: "f1", x: 10, y: 10, width: 50, height: 50 });
  };

  it("names only the thing changed, though every command copies the whole design", () => {
    const a = start();
    const b = runCommand(a, "set_props", { ids: ["r1"], props: { fill: "#ff0000" } });
    expect(changedIds(a, b)).toEqual(["r1"]);
  });

  it("names a new thing inside a frame, not the frame it went into", () => {
    const a = start();
    const b = runCommand(a, "create_element", { id: "t1", type: "text", parentId: "f2", x: 0, y: 0, width: 40, height: 20, props: { text: "Hi" } });
    expect(changedIds(a, b)).toEqual(["t1"]);
  });

  it("names nothing when nothing changed", () => {
    const a = start();
    expect(changedIds(a, structuredClone(a))).toEqual([]);
  });
});
