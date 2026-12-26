import { describe, expect, it } from "vitest";
import { runCommand } from "../commands";
import { emptyDoc } from "../document/types";
import { currentDoc, dragCancel, loadDoc, resetStore, setClock, workDoc } from "../state/store";
import { fieldValue, setField, setScaleLinked } from "./NumField";

/** A scene with one square that fades out over its first two seconds, the clock at one second. */
function fading() {
  let doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 1920, height: 1080 });
  doc = runCommand(doc, "create_element", { type: "rect", id: "a", parentId: "f", x: 100, y: 100, width: 50, height: 50 });
  doc = runCommand(doc, "set_duration", { id: "f", seconds: 10 });
  doc = runCommand(doc, "set_keys", { id: "a", prop: "opacity", keys: [{ t: 0, v: 1, ease: "linear" }, { t: 2, v: 0, ease: "linear" }] });
  resetStore();
  loadDoc(doc);
  setClock({ scene: "f", t: 1 });
}

describe("the numbers beside each kind of change in the timeline (#503)", () => {
  it("read the value where the playhead is", () => {
    fading();
    expect(fieldValue(workDoc().elements.a, "opacity")).toBe(50);
    expect(fieldValue(workDoc().elements.a, "x")).toBe(100);
  });

  it("key a property that already changes over time at the playhead", () => {
    fading();
    setField(["a"], workDoc().elements.a, "opacity", 80);
    const keys = currentDoc().elements.a.keys.opacity!;
    expect(keys.map((k) => [k.t, k.v])).toEqual([[0, 1], [1, 0.8], [2, 0]]);
  });

  it("move a thing by its number", () => {
    fading();
    setField(["a"], workDoc().elements.a, "x", 300);
    expect(currentDoc().elements.a.x).toBe(300);
  });

  it("show a move or a size at once while its number is dragged, and each step counts from where it began", () => {
    fading();
    setField(["a"], workDoc().elements.a, "x", 120, true);
    expect(workDoc().elements.a.x).toBe(120);
    // the panel hands back what it sees, already moved: the next step still lands where the number says
    setField(["a"], workDoc().elements.a, "x", 140, true);
    expect(workDoc().elements.a.x).toBe(140);
    setField(["a"], workDoc().elements.a, "width", 80, true);
    expect(workDoc().elements.a.width).toBe(80);
    dragCancel();
    expect(currentDoc().elements.a.x).toBe(100);
  });
});

describe("the Scale numbers (#514)", () => {
  it("change X and Y together while the chain is on, keeping their share", () => {
    fading();
    setScaleLinked(true);
    setField(["a"], workDoc().elements.a, "scaleX", 200);
    expect([currentDoc().elements.a.scaleX, currentDoc().elements.a.scaleY]).toEqual([200, 200]);
    setScaleLinked(false);
    setField(["a"], workDoc().elements.a, "scaleY", 50);
    setScaleLinked(true);
    setField(["a"], workDoc().elements.a, "scaleX", 100);
    expect([currentDoc().elements.a.scaleX, currentDoc().elements.a.scaleY]).toEqual([100, 25]);
  });

  it("change them apart with the chain off", () => {
    fading();
    setScaleLinked(false);
    setField(["a"], workDoc().elements.a, "scaleX", 150);
    expect([currentDoc().elements.a.scaleX, currentDoc().elements.a.scaleY]).toEqual([150, 100]);
    setScaleLinked(true);
  });
});
