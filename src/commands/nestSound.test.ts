import { describe, expect, it } from "vitest";
import { runCommand } from ".";
import { gainAt } from "../document/sound";
import { parseDoc, serializeDoc } from "../document/serialize";
import { hasSound } from "../document/tracks";
import { emptyDoc } from "../document/types";
import type { Doc, El } from "../document/types";
import { planSounds } from "../video/audioClock";
import { clipsIn } from "../video/clips";
import { soundsOf } from "../video/scene";

/** A 10 second scene in Edit with a clip and music on tracks of their own, both nested from 2 to 8 into the scene "n". */
function nested(): Doc {
  let doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 1920, height: 1080 });
  doc = runCommand(doc, "set_duration", { id: "f", seconds: 10 });
  doc = runCommand(doc, "create_element", { type: "video", id: "clip", parentId: "f", x: 0, y: 0, width: 1920, height: 1080, props: { src: "/m/clip.mp4", start: 2, end: 8 } });
  doc = runCommand(doc, "create_element", { type: "sound", id: "music", parentId: "f", x: 0, y: 0, width: 1, height: 1, props: { src: "/m/music.mp3", start: 2, end: 8 } });
  return runCommand(doc, "nest_into_scene", { ids: ["clip", "music"], sceneId: "n", rowId: "row" });
}
const set = (doc: Doc, id: string, props: Partial<El>) => runCommand(doc, "set_props", { ids: [id], props });
const track = (doc: Doc, scene: string, id: string) => ({ index: doc.elements[scene].tracks!.findIndex((t) => t.id === doc.elements[id].track) });

/** How loud each file is at a second, in playing and in the export, which must always say the same. */
function heard(doc: Doc, t = 5, scene = "f") {
  const f = doc.elements[scene];
  const ids = clipsIn(doc, scene);
  const played = Object.fromEntries(planSounds(doc, f, t, ids, () => true, () => 1000).filter((p) => p.after === 0).map((p) => [doc.elements[p.id].src.slice(3), p.gains[0][1]]));
  const made = Object.fromEntries(
    soundsOf(doc, scene).filter((s) => t >= s.at && t < s.at + s.length).map((s) => {
      const at = s.gains?.filter(([x]) => x <= t - s.at + 0.0001) ?? [];
      const next = s.gains?.find(([x]) => x > t - s.at + 0.0001);
      const a = at[at.length - 1];
      const v = !s.gains ? s.volume : next ? a[1] + ((next[1] - a[1]) * (t - s.at - a[0])) / (next[0] - a[0]) : a[1];
      return [s.path.slice(3), v];
    }),
  );
  for (const k of ["clip.mp4", "music.mp3"]) expect(made[k] ?? 0).toBeCloseTo(played[k] ?? 0, 2);
  return { clip: Math.round((played["clip.mp4"] ?? 0) * 1000) / 1000, music: Math.round((played["music.mp3"] ?? 0) * 1000) / 1000 };
}
const inside = (doc: Doc) => JSON.stringify([doc.elements.n, doc.elements.clip, doc.elements.music]);

// a nested scene whose track was turned off went on playing: each sound only asked its own track (#52)
describe("the sound of a nested scene, as one clip outside and the mix inside", () => {
  it("is silent when the track it sits on is off, and as quiet as that track", () => {
    const doc = nested();
    expect(heard(doc)).toEqual({ clip: 1, music: 1 });
    const at = track(doc, "f", "row");
    expect(heard(runCommand(doc, "set_track_switch", { id: "f", track: at, silent: true }))).toEqual({ clip: 0, music: 0 });
    expect(heard(runCommand(doc, "set_track_switch", { id: "f", track: at, volume: 0.5 }))).toEqual({ clip: 0.5, music: 0.5 });
  });

  it("has a switch of its own that keeps its volume, and comes back as it was", () => {
    const quiet = set(nested(), "row", { volume: 0.25 });
    const off = set(quiet, "row", { muted: true });
    expect(heard(off)).toEqual({ clip: 0, music: 0 });
    expect(off.elements.row.volume).toBe(0.25);
    expect(heard(set(off, "row", { muted: false }))).toEqual({ clip: 0.25, music: 0.25 });
  });

  it("multiplies the volumes on the way out", () => {
    const doc = set(set(nested(), "music", { volume: 0.5 }), "row", { volume: 0.5 });
    expect(heard(doc)).toEqual({ clip: 0.5, music: 0.25 });
  });

  it("fades and changes over time as a whole, where it stands in the scene outside", () => {
    const fades = set(nested(), "row", { fadeIn: 2 });
    expect(heard(fades, 2).clip).toBe(0);
    expect(heard(fades, 3)).toEqual({ clip: 0.707, music: 0.707 });
    expect(heard(fades, 5)).toEqual({ clip: 1, music: 1 });
    const line = runCommand(nested(), "set_volume_line", { id: "row", keys: [{ t: 3, v: 1 }, { t: 4, v: 0 }] });
    expect(heard(line, 2.5).music).toBe(1);
    expect(heard(line, 5).music).toBe(0);
  });

  it("stays silent outside for what is off inside, whatever is done outside", () => {
    const doc = nested();
    const clipOff = set(doc, "clip", { muted: true });
    expect(heard(clipOff)).toEqual({ clip: 0, music: 1 });
    const trackOff = runCommand(doc, "set_track_switch", { id: "n", track: track(doc, "n", "music"), silent: true });
    expect(heard(trackOff)).toEqual({ clip: 1, music: 0 });
    for (const props of [{ volume: 1 }, { muted: false }]) expect(heard(set(trackOff, "row", props))).toEqual({ clip: 1, music: 0 });
    const trackQuiet = runCommand(doc, "set_track_switch", { id: "n", track: track(doc, "n", "music"), volume: 0.5 });
    expect(heard(trackQuiet)).toEqual({ clip: 1, music: 0.5 });
    // and on again inside, it is heard again
    expect(heard(runCommand(trackOff, "set_track_switch", { id: "n", track: track(trackOff, "n", "music"), silent: false }))).toEqual({ clip: 1, music: 1 });
  });

  it("never changes anything inside from outside", () => {
    const doc = nested();
    const before = inside(doc);
    let out = set(doc, "row", { volume: 0.3, fadeIn: 1, fadeOut: 1 });
    out = runCommand(out, "set_volume_line", { id: "row", keys: [{ t: 3, v: 0.2 }] });
    out = set(out, "row", { muted: true });
    out = runCommand(out, "set_track_switch", { id: "f", track: track(out, "f", "row"), silent: true, volume: 0.1 });
    expect(inside(out)).toBe(before);
    // the scene opened on its own plays in full
    expect(heard(out, 3, "n")).toEqual({ clip: 1, music: 1 });
    expect(inside(runCommand(out, "reset_sound", { ids: ["row"] }))).toBe(before);
  });

  it("keeps each copy of a scene on its own, and shows a change inside in both", () => {
    let doc = runCommand(nested(), "split_at", { sceneId: "f", t: 5, ids: ["row"], newIds: { row: "row2" } });
    doc = set(doc, "row2", { volume: 0.5 });
    expect([heard(doc, 3).music, heard(doc, 6).music]).toEqual([1, 0.5]);
    doc = set(doc, "music", { volume: 0.5 });
    expect([heard(doc, 3).music, heard(doc, 6).music]).toEqual([0.5, 0.25]);
  });

  it("works through a scene in a scene in a scene", () => {
    let doc = runCommand(nested(), "nest_into_scene", { ids: ["row"], sceneId: "n2", rowId: "outer" });
    doc = set(set(doc, "row", { volume: 0.5 }), "outer", { volume: 0.5 });
    expect(heard(doc)).toEqual({ clip: 0.25, music: 0.25 });
    expect(heard(set(doc, "row", { muted: true }))).toEqual({ clip: 0, music: 0 });
  });

  it("is saved, and Reset sound puts it back", () => {
    const doc = set(nested(), "row", { volume: 0.25, fadeIn: 1, muted: true });
    const back = parseDoc(serializeDoc(doc));
    expect(back.elements.row).toMatchObject({ volume: 0.25, fadeIn: 1, muted: true });
    expect(heard(back)).toEqual({ clip: 0, music: 0 });
    expect(heard(runCommand(back, "reset_sound", { ids: ["row"] }))).toEqual({ clip: 1, music: 1 });
    // a file with nothing changed on its nested scene is written as before
    expect(JSON.parse(serializeDoc(nested())).elements.row).not.toHaveProperty("volume");
  });

  it("has no sound to change when nothing inside has any", () => {
    let doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 1920, height: 1080 });
    doc = runCommand(doc, "set_duration", { id: "f", seconds: 10 });
    doc = runCommand(doc, "create_element", { type: "rect", id: "box", parentId: "f", x: 0, y: 0, width: 100, height: 100 });
    doc = runCommand(doc, "nest_into_scene", { ids: ["box"], sceneId: "n", rowId: "row" });
    expect(hasSound(doc, doc.elements.row)).toBe(false);
    expect(hasSound(nested(), nested().elements.row)).toBe(true);
  });

  it("silences a clip inside a group too, when the group's track is off", () => {
    let doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 1920, height: 1080 });
    doc = runCommand(doc, "set_duration", { id: "f", seconds: 10 });
    doc = runCommand(doc, "create_element", { type: "video", id: "clip", parentId: "f", x: 0, y: 0, width: 100, height: 100, props: { src: "/m/clip.mp4" } });
    doc = runCommand(doc, "create_element", { type: "rect", id: "box", parentId: "f", x: 0, y: 0, width: 100, height: 100 });
    doc = runCommand(doc, "group_elements", { ids: ["clip", "box"], groupId: "g" } as never);
    const g = doc.elements.clip.parentId!;
    expect(heard(doc).clip).toBe(1);
    const off = runCommand(doc, "set_track_switch", { id: "f", track: track(doc, "f", g), silent: true });
    expect(gainAt(off, off.elements.clip, off.elements.f, 5)).toBe(0);
    expect(heard(off).clip).toBe(0);
  });
});
