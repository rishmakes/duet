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
  doc.elements.f.tracks = tracks.map((id) => ({ id, name: id, ...(id.startsWith("S") ? { sound: true as const } : {}) }));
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
      const ids = ["1", "2", "3", "S1", "S2"];
      let doc = scene(ids, Array.from({ length: 10 }, (_, i): Thing => [`c${i}`, i % 5 > 2 ? "sound" : i % 4 === 3 ? "text" : "video", ids[i % 5], i * 5, i * 5 + 4]));
      for (let step = 0; step < 20; step++) {
        const all = kids(doc);
        const el = all[pick(all.length)];
        const before = new Map(all.map((k) => [k.id, k.track]));
        const to = pick(5);
        doc = drag(doc, el.id, to, pick(550) / 10, pick(3) === 0);
        const others = kids(doc).filter((k) => k.id !== el.id && before.has(k.id));
        for (const k of others) expect(k.track, `${k.id} when ${el.id} was dragged`).toBe(before.get(k.id));
        holds(doc);
        // it goes where it is dropped; on a track of the other kind it stays on its own
        expect(track(doc, el.id)).toBe(ids[to].startsWith("S") === (el.type === "sound") ? ids[to] : before.get(el.id));
        expect(doc.elements.f.tracks!.length).toBe(5);
      }
      const opened = parseDoc(serializeDoc(doc));
      expect(kids(opened).map((k) => [k.id, k.track])).toEqual(kids(doc).map((k) => [k.id, k.track]));
    }
  });
});

describe("sound and picture never cut each other (#399)", () => {
  const both = () => scene(["1", "S1", "S2"], [["v", "video", "1", 4, 10], ["w", "video", "1", 10, 20], ["m", "sound", "S2", 0, 20], ["x", "sound", "S1", 30, 35]]);
  const item = (id: string, type: "video" | "sound", seconds: number) => ({ id, type, src: `/${id}`, name: id, seconds, width: 100, height: 100 });
  const spans = (doc: Doc, ...ids: string[]) => ids.map((id) => [doc.elements[id].start, doc.elements[id].end, track(doc, id)]);
  const same = (doc: Doc, out: Doc, ...ids: string[]) => expect(spans(out, ...ids)).toEqual(spans(doc, ...ids));

  it("music dropped over footage lands on a sound track that is free, and cuts nothing", () => {
    const doc = both();
    const out = runCommand(doc, "place_media", { id: "f", items: [item("n", "sound", 6)], at: 5, track: { index: 0 } });
    expect(spans(out, "n")).toEqual([[5, 11, "S1"]]);
    same(doc, out, "v", "w", "m", "x");
    // with none free, on a new one at the bottom, also while pushing
    const more = runCommand(out, "place_media", { id: "f", items: [item("o", "sound", 6)], at: 5, track: { index: 0 }, push: true });
    expect(row(more, more.elements.o)).toBe(3);
    expect(more.elements.f.tracks![3].sound).toBe(true);
    same(out, more, "v", "w", "m", "x", "n");
    holds(more);
  });

  it("dropped on a sound track it covers the sound there, or pushes it along, and no clip moves", () => {
    const doc = both();
    const out = runCommand(doc, "place_media", { id: "f", items: [item("n", "sound", 6)], at: 5, track: { index: 2 } });
    expect(spans(out, "m", "n")).toEqual([[0, 5, "S2"], [5, 11, "S2"]]);
    same(doc, out, "v", "w", "x");
    const pushed = runCommand(doc, "place_media", { id: "f", items: [item("n", "sound", 6)], at: 30, track: { index: 1 }, push: true });
    expect(spans(pushed, "n", "x")).toEqual([[30, 36, "S1"], [36, 41, "S1"]]);
    same(doc, pushed, "v", "w", "m");
    holds(pushed);
  });

  it("a clip dropped on sound gets a track on top, and cuts nothing", () => {
    const doc = both();
    const out = runCommand(doc, "place_media", { id: "f", items: [item("n", "video", 6)], at: 5, track: { index: 2 } });
    expect(row(out, out.elements.n)).toBe(0);
    expect(out.elements.f.tracks!.length).toBe(4);
    same(doc, out, "v", "w", "m", "x");
    holds(out);
  });

  it("dropped at a sound track's top edge, a sound gets a new sound track just above it", () => {
    const out = runCommand(both(), "place_media", { id: "f", items: [item("n", "sound", 6)], at: 5, track: { index: 2 }, aside: true });
    expect(out.elements.f.tracks!.map((t) => [t.id === out.elements.n.track, !!t.sound])).toEqual([[false, false], [false, true], [true, true], [false, true]]);
    holds(out);
  });

  it("on top, all kinds cut each other: a text dropped on a clip replaces it there", () => {
    const doc = drag(scene(["1", "2"], [["t", "text", "1", 0, 2], ["v", "video", "2", 0, 10]]), "t", 1, 8);
    expect(spans(doc, "v", "t")).toEqual([[0, 8, "2"], [8, 10, "2"]]);
  });

  it("pushing moves only what is on that track along", () => {
    const doc = both();
    const out = runTogether(doc, (now, run) => run(run(now, "set_timing", { ids: ["v"], start: 6, end: 12 }), "make_room", { ids: ["v"], push: true, after: 10 }));
    expect(spans(out, "w")).toEqual([[12, 22, "1"]]);
    same(doc, out, "m", "x");
  });

  it("a sound pasted with a clip's track picked goes on a sound track", () => {
    const doc = both();
    const payload = { rootIds: ["x"], elements: { x: doc.elements.x }, origins: { x: { x: 0, y: 0 } } };
    const out = runCommand(doc, "paste_elements", { payload, parentId: "f", idMap: { x: "x2" }, track: { index: 0 }, at: 31 } as never);
    expect(spans(out, "x2")).toEqual([[31, 36, "S2"]]);
    same(doc, out, "v", "w", "m", "x");
    holds(out);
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
