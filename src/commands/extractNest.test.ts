import { describe, expect, it } from "vitest";
import { runCommand } from ".";
import { hitTest } from "../document/geometry";
import { parseDoc, serializeDoc } from "../document/serialize";
import { canExtract, trackRows } from "../document/tracks";
import { emptyDoc, isSound } from "../document/types";
import type { Doc, El } from "../document/types";
import { clipsIn } from "../video/clips";
import { PEAK_SLICE } from "../video/faces";
import { mixKey, mixOf } from "../video/mix";
import { soundsOf } from "../video/scene";

/** A 10 second scene with a clip, music and a box, nested from 2 to 8 into the scene "n", as the bar "row". */
function nested(): Doc {
  let doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 1920, height: 1080 });
  doc = runCommand(doc, "set_duration", { id: "f", seconds: 10 });
  doc = runCommand(doc, "create_element", { type: "video", id: "clip", parentId: "f", x: 0, y: 0, width: 1920, height: 1080, props: { src: "/m/clip.mp4", start: 2, end: 8 } });
  doc = runCommand(doc, "create_element", { type: "sound", id: "music", parentId: "f", x: 0, y: 0, width: 1, height: 1, props: { src: "/m/music.mp3", start: 2, end: 8 } });
  doc = runCommand(doc, "create_element", { type: "rect", id: "box", parentId: "f", x: 0, y: 0, width: 100, height: 100, props: { start: 2, end: 8 } });
  return runCommand(doc, "nest_into_scene", { ids: ["clip", "music", "box"], sceneId: "n", rowId: "row" });
}
const set = (doc: Doc, id: string, props: Partial<El>) => runCommand(doc, "set_props", { ids: [id], props });
const extract = (doc: Doc) => runCommand(doc, "extract_audio", { ids: ["row"] });
const audio = (doc: Doc) => Object.values(doc.elements).find((el) => el.onlyHeard)!;
/** What the export hears: each file, when, and how loud. */
const heard = (doc: Doc) => soundsOf(doc, "f").map((s) => [s.path, s.at, s.length, s.gains ? "moves" : s.volume]).sort();

describe("extract audio from a nested scene (#430)", () => {
  it("puts one sound piece on a sound track, and the scene keeps its picture and goes quiet", () => {
    const before = set(nested(), "row", { volume: 0.5 });
    const next = extract(before);
    const a = audio(next);
    expect(a).toMatchObject({ name: "Nested Scene 1 sound", type: "instance", componentId: "n", parentId: "f", start: 2, end: 8, volume: 0.5 });
    expect(next.elements.row).toMatchObject({ muted: true, volume: 0.5 });
    const row = trackRows(next, next.elements.f).find((r) => r.items.some((el) => el.id === a.id))!;
    expect([!!row.track?.sound, row.items.length]).toEqual([true, 1]);
    // it sounds just as it did, and only once
    expect(heard(next)).toEqual(heard(before));
  });

  it("is never seen, and loads none of the pictures again", () => {
    const next = extract(nested());
    const a = audio(next);
    const inside = clipsIn(next, a.id).map((id) => next.elements[id]);
    expect(inside.map((el) => el.type)).toEqual(["sound", "sound"]);
    expect(next.elements[`${a.id}::box`]).toBeUndefined();
    const only = runCommand(next, "delete_elements", { ids: ["row"] });
    expect(hitTest(only, 50, 50, new Set(), true)).toBe("f");
  });

  it("stays when the scene's picture is deleted", () => {
    const next = runCommand(extract(nested()), "delete_elements", { ids: ["row"] });
    expect(heard(next)).toEqual(heard(nested()));
  });

  it("follows every change inside the scene, and changes nothing there itself", () => {
    let next = extract(nested());
    const a = audio(next).id;
    next = set(next, "music", { volume: 0.5 });
    expect(heard(next)).toEqual([["/m/clip.mp4", 2, 6, 1], ["/m/music.mp3", 2, 6, 0.5]]);
    next = set(next, "clip", { muted: true });
    expect(heard(next)).toEqual([["/m/music.mp3", 2, 6, 0.5]]);
    const scene = JSON.stringify([next.elements.n, next.elements.clip, next.elements.music]);
    next = set(next, a, { volume: 0.5 });
    expect(heard(next)).toEqual([["/m/music.mp3", 2, 6, 0.25]]);
    next = set(next, a, { muted: true });
    expect(heard(next)).toEqual([]);
    expect(JSON.stringify([next.elements.n, next.elements.clip, next.elements.music])).toBe(scene);
  });

  it("is split and trimmed like a clip, each piece with its own volume", () => {
    let next = extract(nested());
    const a = audio(next).id;
    next = runCommand(next, "split_at", { sceneId: "f", t: 5, ids: [a], newIds: { [a]: "second" } });
    next = set(next, "second", { volume: 0.5 });
    expect(isSound(next.elements.second)).toBe(true);
    expect(next.elements.second.track).toBe(next.elements[a].track);
    expect(soundsOf(next, "f").filter((s) => s.path === "/m/music.mp3").map((s) => [s.at, s.from, s.length, s.volume])).toEqual(expect.arrayContaining([[2, 0, 3, 1], [5, 3, 3, 0.5]]));
  });

  it("is saved and opened as it was", () => {
    const next = extract(nested());
    const back = parseDoc(serializeDoc(next));
    expect(audio(back)).toMatchObject({ onlyHeard: true, name: "Nested Scene 1 sound" });
    expect(heard(back)).toEqual(heard(next));
    expect(serializeDoc(back)).toBe(serializeDoc(next));
  });

  it("is not offered twice, for a quiet scene, or for one with no sound, and cannot be detached", () => {
    const next = extract(nested());
    expect([canExtract(next, next.elements.row), canExtract(next, audio(next))]).toEqual([false, false]);
    expect(extract(next)).toBe(next);
    expect(runCommand(next, "extract_audio", { ids: [audio(next).id] })).toBe(next);
    expect(runCommand(next, "detach_instance", { id: audio(next).id })).toBe(next);
  });
});

// a nested scene with its sound off came back in full when it was taken off its original, or when the original was deleted (#52)
describe("a nested scene taken off its original", () => {
  it("keeps its volume and its switch, also in the file", () => {
    for (const off of [(d: Doc) => runCommand(d, "detach_instance", { id: "row" }), (d: Doc) => runCommand(d, "delete_elements", { ids: ["n"] })]) {
      const quiet = off(set(nested(), "row", { volume: 0.5 }));
      expect(heard(quiet).map((s) => s[3])).toEqual([0.5, 0.5]);
      expect(heard(parseDoc(serializeDoc(quiet)))).toEqual(heard(quiet));
      const silent = off(set(nested(), "row", { muted: true }));
      expect(heard(silent)).toEqual([]);
      expect(heard(parseDoc(serializeDoc(silent)))).toEqual([]);
      expect(heard(set(silent, "row", { muted: false })).length).toBe(2);
    }
  });
});

describe("the waveform of a nested scene", () => {
  const files: Record<string, Uint8Array> = { "/m/clip.mp4": new Uint8Array(400).fill(60), "/m/music.mp3": new Uint8Array(400).fill(80) };
  const at = (doc: Doc, second: number) => mixOf(doc, doc.elements.n, (src) => files[src] ?? null)[Math.round(second / PEAK_SLICE)];

  it("is all that is heard in it as one, as long as the scene", () => {
    const doc = nested();
    expect(mixOf(doc, doc.elements.n, (src) => files[src]).length).toBe(Math.ceil(6 / PEAK_SLICE));
    expect(at(doc, 3)).toBe(100);
    // a file that is not read yet is not there yet
    expect(mixOf(doc, doc.elements.n, () => null)[10]).toBe(0);
  });

  it("changes with the scene, and not with what is done outside", () => {
    const doc = nested();
    const key = (d: Doc) => mixKey(d, d.elements.n);
    for (const [next, loud] of [
      [set(doc, "clip", { muted: true }), 80],
      [set(doc, "music", { volume: 0 }), 60],
      [runCommand(doc, "set_track_switch", { id: "n", track: { index: doc.elements.n.tracks!.findIndex((t) => t.id === doc.elements.music.track) }, silent: true }), 60],
      [set(doc, "music", { start: 4 }), 60],
    ] as [Doc, number][]) {
      expect(at(next, 1)).toBe(loud);
      expect(key(next)).not.toBe(key(doc));
    }
    expect(at(set(doc, "music", { fadeIn: 4 }), 0)).toBe(60);
    expect(key(set(doc, "row", { volume: 0.2, muted: true }))).toBe(key(doc));
  });
});
