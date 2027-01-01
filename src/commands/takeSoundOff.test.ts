import { describe, expect, it } from "vitest";
import { runCommand } from ".";
import type { PlaceItem } from ".";
import { trackRows } from "../document/tracks";
import { emptyDoc } from "../document/types";

const clip = (id: string, seconds: number, type: PlaceItem["type"] = "video"): PlaceItem => ({ id, type, src: `/m/${id}.mp4`, name: `${id}.mp4`, seconds, width: 1920, height: 1080 });

/** Clips a 0-4 and b 4-7 on one track. */
function edit() {
  let doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 1920, height: 1080 });
  doc = runCommand(runCommand(doc, "set_duration", { id: "f", seconds: 10 }), "follow_footage", { id: "f", on: true });
  return runCommand(doc, "place_media", { id: "f", items: [clip("a", 4), clip("b", 3)], at: 0 });
}

const sounds = (doc: ReturnType<typeof edit>) => Object.values(doc.elements).filter((el) => el.type === "sound");

describe("take the sound off a clip (#430)", () => {
  it("makes a sound clip from the same file and moment on its own track, and the video goes quiet", () => {
    let start = edit();
    start = runCommand(start, "set_props", { ids: ["a"], props: { clipFrom: 2, volume: 0.8, fadeIn: 0.5 } });
    const next = runCommand(start, "take_sound_off", { ids: ["a"] });
    const [s] = sounds(next);
    expect(s).toMatchObject({ src: "/m/a.mp4", name: "a sound", start: 0, end: 4, clipFrom: 2, volume: 0.8, fadeIn: 0.5, parentId: "f" });
    // the clip is turned off and keeps its volume, so turning it on again is as it was
    expect(next.elements.a).toMatchObject({ muted: true, volume: 0.8 });
    expect(start.elements.a.volume).toBe(0.8);
    const rows = trackRows(next, next.elements.f);
    const soundRow = rows.find((r) => r.items.some((el) => el.id === s.id))!;
    expect(soundRow.items.every((el) => el.type === "sound")).toBe(true);
    expect(rows.find((r) => r.items.some((el) => el.id === "a"))).not.toBe(soundRow);
  });

  it("puts the sounds of clips one after another on one sound track", () => {
    const next = runCommand(runCommand(edit(), "take_sound_off", { ids: ["a"] }), "take_sound_off", { ids: ["b"] });
    expect(new Set(sounds(next).map((el) => el.track)).size).toBe(1);
    expect(sounds(next).map((el) => el.name).sort()).toEqual(["a sound", "b sound"]);
  });

  it("does nothing to a clip already quiet", () => {
    const quiet = runCommand(edit(), "set_props", { ids: ["a"], props: { volume: 0 } });
    expect(runCommand(quiet, "take_sound_off", { ids: ["a"] })).toBe(quiet);
    const off = runCommand(edit(), "set_props", { ids: ["a"], props: { muted: true } });
    expect(runCommand(off, "take_sound_off", { ids: ["a"] })).toBe(off);
  });
});
