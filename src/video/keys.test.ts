import { describe, expect, it } from "vitest";
import { runCommand } from "../commands";
import { emptyDoc } from "../document/types";
import { currentDoc, loadDoc, resetStore, setClock, select } from "../state/store";
import { getLayout, setLayout } from "../ui/layout";
import { nextReveal, wireKeys } from "./keys";

let press: (e: object) => void = () => {};
(globalThis as any).window = { addEventListener: (_: string, f: (e: object) => void) => (press = f) };

const key = (code: string, shiftKey = false) => ({ code, altKey: true, shiftKey, metaKey: false, ctrlKey: false, preventDefault() {}, stopPropagation() {} });

function scene() {
  let doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 1920, height: 1080 });
  for (const id of ["a", "b"]) doc = runCommand(doc, "create_element", { type: "rect", id, parentId: "f", x: 0, y: 0, width: 10, height: 10 });
  doc = runCommand(doc, "set_duration", { id: "f", seconds: 10 });
  resetStore();
  loadDoc(doc);
  setLayout({ keyReveal: null });
  setClock({ scene: "f", t: 5 });
  wireKeys();
}

describe("Option and a letter (#69)", () => {
  it("shows only that kind of change for the picked layer, and hides it when pressed again, without a keyframe", () => {
    scene();
    select(["b"]);
    press(key("KeyS"));
    expect(getLayout().keyReveal).toEqual({ groups: ["Scale"], ids: ["b"] });
    expect(currentDoc().elements.b.keys).toEqual({});
    press(key("KeyS"));
    expect(getLayout().keyReveal).toBeNull();
  });

  it("Option Shift adds a second kind, as Shift does in After Effects, and never makes a keyframe", () => {
    scene();
    select(["b"]);
    press(key("KeyS"));
    press(key("KeyR", true));
    expect(getLayout().keyReveal).toEqual({ groups: ["Scale", "Rotation"], ids: ["b"] });
    press(key("KeyP", true));
    expect(getLayout().keyReveal).toEqual({ groups: ["Scale", "Rotation", "Position"], ids: ["b"] });
    expect(currentDoc().elements.b.keys).toEqual({});
  });

  it("Option and a letter alone goes back to only that kind", () => {
    scene();
    press(key("KeyS"));
    press(key("KeyR", true));
    press(key("KeyT"));
    expect(getLayout().keyReveal).toEqual({ groups: ["Opacity"], ids: null });
  });
});

describe("what shows next", () => {
  it("Option Shift on a kind already showing takes it away, and the last one away shows everything again", () => {
    const both = { groups: ["Scale", "Rotation"], ids: null };
    expect(nextReveal(both, "Scale", [], true)).toEqual({ groups: ["Rotation"], ids: null });
    expect(nextReveal({ groups: ["Rotation"], ids: null }, "Rotation", [], true)).toBeNull();
  });

  it("Option Shift with nothing showing, or on other layers, starts fresh", () => {
    expect(nextReveal(null, "Position", ["a"], true)).toEqual({ groups: ["Position"], ids: ["a"] });
    expect(nextReveal({ groups: ["Scale"], ids: ["b"] }, "Position", ["a"], true)).toEqual({ groups: ["Position"], ids: ["a"] });
  });
});

describe("Option A (#60)", () => {
  it("shows only the anchor point, as A does in After Effects", () => {
    scene();
    select(["a"]);
    press(key("KeyA"));
    expect(getLayout().keyReveal).toEqual({ groups: ["Anchor point"], ids: ["a"] });
    press(key("KeyP", true));
    expect(getLayout().keyReveal?.groups).toEqual(["Anchor point", "Position"]);
  });
});
