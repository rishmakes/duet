import { describe, expect, it } from "vitest";
import { runCommand } from "../commands";
import { emptyDoc } from "../document/types";
import { layerSound } from "./soundSwitch";

describe("a layer's speaker in Motion (#399)", () => {
  let doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 1920, height: 1080 });
  doc = runCommand(doc, "set_duration", { id: "f", seconds: 10 });
  doc = runCommand(doc, "create_element", { type: "video", id: "a", parentId: "f", x: 0, y: 0, width: 1920, height: 1080, props: { src: "/a.mp4", start: 0, end: 8, volume: 0.25 } });
  const shows = (muted: boolean, silent: boolean) => {
    let d = runCommand(doc, "set_props", { ids: ["a"], props: { muted } });
    const index = d.elements.f.tracks!.findIndex((t) => t.id === d.elements.a.track);
    d = runCommand(d, "set_track_switch", { id: "f", track: { index }, silent });
    return [layerSound(d, d.elements.a), !!d.elements.a.muted];
  };

  it("shows the track when that is off in Edit, and never touches the clip's own switch", () => {
    expect(shows(false, false)).toEqual(["on", false]);
    expect(shows(true, false)).toEqual(["off", true]);
    expect(shows(false, true)).toEqual(["track", false]);
    expect(shows(true, true)).toEqual(["track", true]);
  });
});
