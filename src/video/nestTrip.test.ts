import { beforeEach, describe, expect, it } from "vitest";
import { runCommand } from "../commands";
import { emptyDoc } from "../document/types";
import { currentDoc, getState, loadDoc, setClock } from "../state/store";
import { backOut, openNested, openScene, outsideOf } from "./play";

/** A 10 second scene "f" with a clip nested from 2 to 8 as the bar "ro" of "outer", and in that again as the bar "ri" of "inner". */
beforeEach(() => {
  let d = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 1920, height: 1080 });
  d = runCommand(d, "set_duration", { id: "f", seconds: 10 });
  d = runCommand(d, "create_element", { type: "video", id: "a", parentId: "f", x: 0, y: 0, width: 1920, height: 1080, props: { src: "/m/a.mp4", start: 2, end: 8 } });
  d = runCommand(d, "nest_into_scene", { ids: ["a"], sceneId: "inner", rowId: "ri" });
  d = runCommand(d, "nest_into_scene", { ids: ["ri"], sceneId: "outer", rowId: "ro" });
  loadDoc(d);
  setClock({ scene: "f", t: 3, playing: false });
});
const into = (row: string) => openNested(currentDoc().elements[row]);
const at = () => [getState().clock.scene, Math.round(getState().clock.t * 1000) / 1000];

// coming out went back to the moment you went in at, so the playhead jumped (#399)
describe("going into a nested scene and out again", () => {
  it("stays at the same moment both ways", () => {
    into("ro");
    expect(at()).toEqual(["outer", 1]);
    setClock({ t: 4 });
    backOut();
    expect(at()).toEqual(["f", 6]);
  });

  it("does the same when the scene around it is opened from Media", () => {
    into("ro");
    setClock({ t: 4 });
    openScene("f");
    expect(at()).toEqual(["f", 6]);
  });

  it("knows a bar whose start was trimmed, and stays on the bar for what its trims cut off", () => {
    loadDoc(runCommand(currentDoc(), "set_props", { ids: ["ro"], props: { start: 4, end: 7, clipFrom: 2 } }));
    setClock({ scene: "f", t: 5, playing: false });
    into("ro");
    expect(at()).toEqual(["outer", 3]);
    setClock({ t: 4 });
    backOut();
    expect(at()).toEqual(["f", 6]);
    for (const [inside, outside] of [[0, 4], [6, 6.967]]) {
      into("ro");
      setClock({ t: inside });
      backOut();
      expect(at()).toEqual(["f", outside]);
    }
  });

  it("goes back to just where it was when the playhead was not moved inside, also beside the bar", () => {
    setClock({ t: 9.5 });
    into("ro");
    // past the bar it is at the end of the scene, not beyond it
    expect(at()).toEqual(["outer", 6]);
    backOut();
    expect(at()).toEqual(["f", 9.5]);
  });

  it("finds the way out of a scene in a scene, one by one or at once", () => {
    into("ro");
    into("ri");
    setClock({ t: 5 });
    backOut();
    expect(at()).toEqual(["outer", 5]);
    expect(outsideOf("outer")?.from).toBe("f");
    backOut();
    expect(at()).toEqual(["f", 7]);
    into("ro");
    into("ri");
    setClock({ t: 2 });
    openScene("f");
    expect(at()).toEqual(["f", 4]);
  });
});
