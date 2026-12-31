import { describe, expect, it } from "vitest";
import { runCommand, runTogether } from "../commands";
import { cutsIn } from "./moves";
import { parseDoc, serializeDoc } from "./serialize";
import { trackRows } from "./tracks";
import { emptyDoc } from "./types";
import type { Doc, El } from "./types";

/**
 * The creator, 20 Nov: "No clip is ever bumped onto another track by itself", and 31 Dec: "if I put a clip in a track, then it
 * just stays in that track" (#399). Clips jumped to new tracks while others were dragged, as Duet moved whatever did not agree with
 * what was in front of what.
 */

type Thing = [id: string, type: "video" | "sound" | "text", track: string, start: number, end: number];
function scene(tracks: string[], things: Thing[]): Doc {
  let doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 100, height: 100 });
  doc = structuredClone(runCommand(doc, "set_duration", { id: "f", seconds: 60 }));
  doc.elements.f.tracks = tracks.map((id) => ({ id, name: id }));
  // back to front: the lowest track first
  for (const [id, type, track, start, end] of [...things].sort((a, b) => tracks.indexOf(b[2]) - tracks.indexOf(a[2]))) doc = runCommand(doc, "create_element", { type, id, parentId: "f", x: 0, y: 0, width: 10, height: 10, props: { start, end, track, ...(type === "text" ? {} : { src: `/${id}.mp4` }) } });
  return doc;
}
const kids = (doc: Doc) => doc.elements.f.childIds.map((id) => doc.elements[id]);
const track = (doc: Doc, id: string) => doc.elements[id].track;
const row = (doc: Doc, el: El) => doc.elements.f.tracks!.findIndex((t) => t.id === el.track);

/** A clip dragged by its middle on the timeline in Edit, as TimeStrip does it. */
const drag = (doc: Doc, id: string, to: number, start: number, push = false) =>
  runTogether(doc, (now, run) => {
    const long = now.elements[id].end - now.elements[id].start;
    now = run(now, "set_track", { ids: [id], track: { index: to } });
    now = run(now, "set_timing", { ids: [id], start, end: start + long });
    return run(now, "make_room", { ids: [id], push });
  });

/** What must hold after every change: of two things that play at the same time, the one in front is on the higher track, never the same one. */
function holds(doc: Doc) {
  const all = kids(doc);
  const meet = (a: El, b: El) => Math.min(a.end || 60, b.end || 60) - Math.max(a.start, b.start) > 0.031;
  all.forEach((a, i) => all.slice(i + 1).forEach((b) => meet(a, b) && expect(row(doc, b), `${b.id} is in front of ${a.id}`).toBeLessThan(row(doc, a))));
  for (const r of trackRows(doc, doc.elements.f)) {
    expect(r.track).toBeTruthy();
    for (const a of r.items) for (const b of r.items) if (a !== b) expect(Math.min(a.end, b.end) - Math.max(a.start, b.start), `${a.id} and ${b.id} on ${r.name}`).toBeLessThan(0.031);
  }
}

describe("a clip stays on the track it was put on", () => {
  it("a clip dragged down past others lands where it was put, and the others keep their tracks", () => {
    const doc = scene(["1", "2", "3"], [["a", "video", "1", 0, 10], ["b", "video", "2", 5, 15], ["c", "video", "3", 8, 20], ["d", "video", "3", 20, 30]]);
    const out = drag(doc, "a", 2, 25);
    expect(track(out, "a")).toBe("3");
    expect([track(out, "b"), track(out, "c")]).toEqual(["2", "3"]);
    expect(out.elements.f.tracks!.map((t) => t.id)).toEqual(["1", "2", "3"]);
    holds(out);
  });

  it("clips that touch by a few hundredths of a second stay on their track", () => {
    let doc = scene(["1", "2"], [["a", "video", "1", 0, 5], ["b", "video", "1", 4.98, 9], ["t", "text", "2", 0, 9]]);
    doc = drag(doc, "t", 1, 20);
    expect([track(doc, "a"), track(doc, "b")]).toEqual(["1", "1"]);
    expect(parseDoc(serializeDoc(doc)).elements.b.track).toBe("1");
  });

  it("whatever is dragged wherever, only the dragged clip changes track and no track appears", () => {
    let seed = 7;
    const pick = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let round = 0; round < 20; round++) {
      let doc = scene(["1", "2", "3", "4", "5"], Array.from({ length: 10 }, (_, i): Thing => [`c${i}`, i === 9 ? "sound" : i % 4 === 3 ? "text" : "video", String((i % 5) + 1), i * 5, i * 5 + 4]));
      for (let step = 0; step < 20; step++) {
        const all = kids(doc);
        const el = all[pick(all.length)];
        const before = new Map(all.map((k) => [k.id, k.track]));
        const to = pick(5);
        const last = doc;
        doc = drag(doc, el.id, to, pick(550) / 10, pick(3) === 0);
        // it goes where it is dropped; a sound dropped on a clip, or a clip on a sound, goes beside it, as neither cuts the other
        const me = doc.elements[el.id];
        const other = kids(doc).some((k) => k.track === String(to + 1) && (k.type === "sound") !== (me.type === "sound") && Math.min(k.end, me.end) - Math.max(k.start, me.start) > 0.031);
        const others = kids(doc).filter((k) => k.id !== el.id && before.has(k.id));
        for (const k of others) expect(k.track, `${k.id} when ${el.id} was dragged`).toBe(before.get(k.id));
        holds(doc);
        if (other) {
          expect(track(doc, el.id)).not.toBe(String(to + 1));
          doc = last;
          continue;
        }
        expect(track(doc, el.id)).toBe(String(to + 1));
        expect(doc.elements.f.tracks!.length).toBe(5);
      }
      const opened = parseDoc(serializeDoc(doc));
      expect(kids(opened).map((k) => [k.id, k.track])).toEqual(kids(doc).map((k) => [k.id, k.track]));
    }
  });
});

describe("sound and picture on one track", () => {
  const mixed = () => scene(["1", "2"], [["s1", "sound", "1", 0, 4], ["v", "video", "1", 4, 10], ["s2", "sound", "1", 12, 15], ["x", "sound", "2", 30, 35]]);

  it("a sound dropped on a clip goes to the track under it, and cuts nothing on the way", () => {
    const doc = drag(mixed(), "x", 0, 3);
    expect(track(doc, "x")).toBe("2");
    expect(["s1", "v", "s2"].map((id) => [doc.elements[id].start, doc.elements[id].end, track(doc, id)])).toEqual([[0, 4, "1"], [4, 10, "1"], [12, 15, "1"]]);
    holds(doc);
  });

  it("pushing moves all that is later on the track along, sound and picture alike", () => {
    const doc = drag(mixed(), "x", 0, 11, true);
    expect([track(doc, "x"), track(doc, "s2")]).toEqual(["1", "1"]);
    expect(doc.elements.s2.start).toBe(16);
    let along = scene(["1"], [["a", "video", "1", 0, 4], ["s", "sound", "1", 4, 6], ["b", "video", "1", 6, 9]]);
    along = runTogether(along, (now, run) => run(run(now, "set_timing", { ids: ["a"], start: 1, end: 5 }), "make_room", { ids: ["a"], push: true, after: 4 }));
    expect(["a", "s", "b"].map((id) => [along.elements[id].start, track(along, id)])).toEqual([[1, "1"], [5, "1"], [7, "1"]]);
    holds(along);
  });
});

describe("captions and transitions in a real scene", () => {
  it("a layer moved between two captions goes past them, also when a picture sits on their track", () => {
    let doc = scene(["Captions", "2"], [["c1", "text", "Captions", 0, 5], ["c2", "text", "Captions", 5, 10], ["still", "text", "Captions", 10, 20], ["v", "video", "2", 0, 20]]);
    doc = runCommand(doc, "reparent_elements", { ids: ["v"], parentId: "f", index: 2 });
    expect(["c1", "c2", "still"].map((id) => track(doc, id))).toEqual(["Captions", "Captions", "Captions"]);
    expect(kids(doc).pop()!.id).toBe("v");
    holds(doc);
  });

  it("clips joined by a transition stay joined", () => {
    let doc = scene(["1", "2"], [["a", "video", "1", 0, 5], ["b", "video", "1", 5, 10], ["t", "text", "2", 0, 10]]);
    doc = runCommand(doc, "set_transition", { ids: ["b"], kind: "dissolve", seconds: 1 });
    expect(doc.elements.b.cutIn).toBeTruthy();
    doc = runCommand(doc, "reparent_elements", { ids: ["t"], parentId: "f", index: 2 });
    expect([track(doc, "a"), track(doc, "b")]).toEqual(["1", "1"]);
    expect(cutsIn(doc, doc.elements.f)).toEqual(["b"]);
    holds(doc);
  });
});

describe("in Motion, only the layer moved changes track", () => {
  const four = () => scene(["1", "2", "3", "4"], [["a", "video", "1", 0, 20], ["b", "video", "2", 0, 20], ["c", "video", "3", 0, 10], ["d", "video", "3", 10, 20], ["e", "video", "4", 0, 20]]);
  const others = (doc: Doc, id: string) => kids(doc).filter((el) => el.id !== id).map((el) => `${el.id} ${el.track}`).sort();

  it("brought to the front, it goes on a track above the rest", () => {
    const doc = four();
    const out = runCommand(doc, "arrange_elements", { ids: ["e"], to: "top" });
    expect(kids(out).pop()!.id).toBe("e");
    expect(row(out, out.elements.e)).toBe(0);
    expect(others(out, "e")).toEqual(others(doc, "e"));
    holds(out);
  });

  it("sent back or brought forward a step at a time, it passes two clips on one track together and never gets stuck", () => {
    const start = four();
    let doc = start;
    for (let i = 0; i < 3; i++) doc = runCommand(doc, "arrange_elements", { ids: ["a"], to: "down" });
    expect(kids(doc)[0].id).toBe("a");
    expect(others(doc, "a")).toEqual(others(start, "a"));
    holds(doc);
    for (let i = 0; i < 3; i++) doc = runCommand(doc, "arrange_elements", { ids: ["a"], to: "up" });
    expect(kids(doc).pop()!.id).toBe("a");
    expect(others(doc, "a")).toEqual(others(start, "a"));
    holds(doc);
  });

  it("made longer over the next one on its track, it is the one that finds another track", () => {
    const doc = runCommand(four(), "set_timing", { ids: ["d"], start: 5, end: 20 });
    expect(track(doc, "c")).toBe("3");
    expect(track(doc, "d")).not.toBe("3");
    holds(doc);
  });

  it("a track Duet made for something goes with it; one the designer made or named stays", () => {
    const start = four();
    const made = runCommand(start, "create_element", { type: "rect", id: "r", parentId: "f", x: 0, y: 0, width: 5, height: 5 });
    expect(made.elements.f.tracks!.length).toBe(5);
    expect(runCommand(made, "delete_elements", { ids: ["r"] }).elements.f.tracks).toEqual(start.elements.f.tracks);
    const named = runCommand(made, "rename_track", { id: "f", track: { index: row(made, made.elements.r) }, name: "Shapes" });
    expect(runCommand(named, "delete_elements", { ids: ["r"] }).elements.f.tracks!.length).toBe(5);
    expect(runCommand(start, "delete_elements", { ids: ["e"] }).elements.f.tracks!.length).toBe(4);
  });
});

describe("a file from before the tracks decided", () => {
  it("keeps its picture: a shade drawn between two clips of one track opens on a track between them", () => {
    const doc = scene(["1", "2"], [["a", "video", "1", 0, 10], ["b", "video", "1", 10, 20], ["shade", "text", "2", 0, 20]]);
    const old = structuredClone(doc);
    old.elements.f.childIds = ["a", "shade", "b"];
    const opened = parseDoc(serializeDoc(old));
    expect(opened.elements.f.childIds).toEqual(["a", "shade", "b"]);
    expect([row(opened, opened.elements.b), row(opened, opened.elements.shade), row(opened, opened.elements.a)]).toEqual([0, 1, 2]);
    holds(opened);
    // and once opened, it stays as it is
    expect(parseDoc(serializeDoc(opened)).elements).toEqual(opened.elements);
  });
});
