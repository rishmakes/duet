import { describe, expect, it } from "vitest";
import { copyStep, rememberCopy } from "./copyStep";
import { runCommand } from "../commands";
import { emptyDoc } from "../document/types";

const two = () => {
  let doc = runCommand(emptyDoc(), "create_element", { type: "rect", id: "a", x: 10, y: 20, width: 50, height: 50 });
  doc = runCommand(doc, "create_element", { type: "rect", id: "b", x: 110, y: 50, width: 50, height: 50 });
  return doc;
};

describe("Duplicate again (#283)", () => {
  it("steps the next copy the way the last copy was moved", () => {
    rememberCopy(["a"], ["b"]);
    expect(copyStep(two(), ["b"])).toEqual({ dx: 100, dy: 30 });
  });

  it("nudges as usual when something else is picked, or the copy never moved", () => {
    rememberCopy(["a"], ["b"]);
    expect(copyStep(two(), ["a"])).toBeNull();
    const still = runCommand(two(), "move_elements", { ids: ["b"], dx: -100, dy: -30 });
    expect(copyStep(still, ["b"])).toBeNull();
    rememberCopy([], []);
    expect(copyStep(two(), ["b"])).toBeNull();
  });
});
