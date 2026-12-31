import { describe, expect, it } from "vitest";
import { extractPayload } from "./clipboard";
import { runCommand } from "../commands";
import { parseDoc, serializeDoc } from "./serialize";
import { hiddenHere, loudness, shiftedRows, trackRows } from "./tracks";
import { emptyDoc } from "./types";
import type { Doc } from "./types";

/** A scene of 20 seconds with clips a (0 to 4), b (2 to 6) over it, and c (8 to 10), plus a sound. Built in Motion. */
function inMotion() {
  let doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 1920, height: 1080 });
  doc = runCommand(doc, "set_duration", { id: "f", seconds: 20 });
  for (const [id, start, end] of [["a", 0, 4], ["b", 2, 6], ["c", 8, 10]] as const) doc = runCommand(doc, "create_element", { type: "video", id, parentId: "f", x: 0, y: 0, width: 10, height: 10, props: { src: "/a.mp4", start, end } });
  return runCommand(doc, "create_element", { type: "sound", id: "s", parentId: "f", x: 0, y: 0, width: 1, height: 1, props: { src: "/v.mp3", start: 0, end: 5 } });
}

/** The same scene as a file from before the one list, just opened: no saved tracks, and the sound listed on top. */
function scene() {
  const old = structuredClone(inMotion());
  delete old.elements.f.tracks;
  delete old.elements.f.builtInMotion;
  for (const el of Object.values(old.elements)) delete el.track;
  old.elements.f.childIds = ["a", "b", "c", "s"];
  return parseDoc(serializeDoc(old));
}

const names = (doc: Doc) => trackRows(doc, doc.elements.f).map((r) => `${r.name}: ${r.items.map((el) => el.id).join(" ")}`);

describe("tracks", () => {
  it("moves things dragged together by whole rows, only as far as there is room", () => {
    // sideways, or over no row: each stays on its own
    expect(shiftedRows([1, 2], 1, 1, 4)).toEqual([1, 2]);
    expect(shiftedRows([1, 2], 1, null, 4)).toEqual([1, 2]);
    expect(shiftedRows([1, 2], 2, 1, 4)).toEqual([0, 1]);
    // no room above for the topmost, so no further than that
    expect(shiftedRows([1, 2], 2, 0, 4)).toEqual([0, 1]);
    expect(shiftedRows([0, 2], 2, 1, 4)).toEqual([0, 2]);
    expect(shiftedRows([1, 2], 1, 3, 4)).toEqual([2, 3]);
    // one thing alone goes where the pointer is
    expect(shiftedRows([0], 0, 3, 4)).toEqual([3]);
  });

  it("moves several things down a track in one step, whichever is listed first", () => {
    const clip = (id: string, type: "video" | "sound", start: number, end: number, track: string) => ({ id, type, start, end, track });
    let doc = runCommand(emptyDoc(), "create_element", { id: "f", type: "frame", x: 0, y: 0, width: 100, height: 100 });
    doc = runCommand(doc, "set_duration", { id: "f", seconds: 30 });
    const things = [clip("d", "sound", 0, 10, "2"), clip("a", "video", 0, 10, "1"), clip("c", "video", 19, 29, "1"), clip("b", "video", 16, 29, "0")];
    for (const t of things) {
      doc = runCommand(doc, "create_element", { id: t.id, type: t.type, x: 0, y: 0, width: 10, height: 10, parentId: "f" });
    }
    for (const t of things) doc.elements[t.id] = { ...doc.elements[t.id], start: t.start, end: t.end, track: t.track };
    doc.elements.f.childIds = ["d", "a", "c", "b"];
    doc.elements.f.tracks = ["0", "1", "2", "3"].map((id) => ({ id, name: id }));
    // b goes first, onto a row c has yet to leave (#444)
    const moved = runCommand(doc, "set_track", { ids: ["b", "c", "a", "d"], track: [1, 2, 2, 3].map((index) => ({ index })) });
    expect(["b", "c", "a", "d"].map((id) => moved.elements[id].track)).toEqual(["1", "2", "2", "3"]);
    expect(names(moved).map((n) => n.split(": ")[1].split(" ").sort().join(" "))).toEqual(["", "b", "a c", "d"]);
  });

  it("an old file with no saved tracks opens with the tracks Edit showed, and its music at the bottom in Motion too", () => {
    const doc = scene();
    // b is in front of a, so it is on top; c fits beside it
    expect(names(doc)).toEqual(["Track 1: c b", "Track 2: a", "Track 3: s"]);
    expect(doc.elements.f.childIds).toEqual(["s", "a", "b", "c"]);
    expect(doc.elements.f.builtInMotion).toBeUndefined();
  });

  it("a scene built in Motion gets as few tracks as can be, worked out from the layers, until something changes in Edit", () => {
    let doc = inMotion();
    // the music is under everything; c plays with nothing, so it falls to the lowest track
    expect(names(doc).map((n) => n.split(": ")[1])).toEqual(["b", "a", "c s"]);
    expect(doc.elements.f.builtInMotion).toBe(true);
    // a layer moved in time in Motion falls again
    doc = runCommand(doc, "set_timing", { ids: ["b"], start: 5, end: 7 });
    expect(names(doc).map((n) => n.split(": ")[1])).toEqual(["a", "c b s"]);
    // it is saved that way, and looking at it in Edit changes nothing
    doc = runCommand(parseDoc(serializeDoc(doc)), "follow_footage", { id: "f", on: true });
    expect(doc.elements.f.builtInMotion).toBe(true);
    expect(names(doc).map((n) => n.split(": ")[1])).toEqual(["a", "c b s"]);
    // the first change in Edit makes the tracks the designer's: from then on nothing falls
    doc = runCommand(doc, "set_timing", { ids: ["a"], start: 12, end: 14 });
    expect(doc.elements.f.builtInMotion).toBeUndefined();
    expect(names(doc).map((n) => n.split(": ")[1])).toEqual(["a", "c b s"]);
    doc = runCommand(runCommand(doc, "follow_footage", { id: "f", on: false }), "set_timing", { ids: ["a"], start: 15, end: 17 });
    expect(names(doc).map((n) => n.split(": ")[1])).toEqual(["a", "c b s"]);
  });

  it("keeps the rows as they look when the first track is made, with the new one on top", () => {
    const doc = runCommand(scene(), "add_track", { id: "f", trackId: "t-new" });
    expect(names(doc)).toEqual(["Track 1: ", "Track 2: c b", "Track 3: a", "Track 4: s"]);
    expect(doc.elements.f.tracks![0].id).toBe("t-new");
    expect(doc.elements.a.track).toBe(doc.elements.f.tracks![2].id);
  });

  it("a clip stays on its track when it no longer covers another", () => {
    let doc = runCommand(scene(), "add_track", { id: "f" });
    doc = runCommand(doc, "set_timing", { ids: ["a"], start: 12, end: 16 });
    expect(names(doc)).toEqual(["Track 1: ", "Track 2: c b", "Track 3: a", "Track 4: s"]);
  });

  it("never hides a clip: one moved over another on its track shows on a row above", () => {
    let doc = runCommand(scene(), "add_track", { id: "f" });
    // c is in front of b and now plays at the same time on the same saved track
    doc = runCommand(doc, "set_timing", { ids: ["c"], start: 3, end: 5 });
    const rows = trackRows(doc, doc.elements.f);
    for (const row of rows) for (const el of row.items) for (const other of row.items) if (el !== other) expect(el.start < other.end && other.start < el.end).toBe(false);
    expect(rows.flatMap((r) => r.items.map((el) => el.id)).sort()).toEqual(["a", "b", "c", "s"]);
    // the front one goes up, the one behind stays
    expect(rows.find((r) => r.items.some((el) => el.id === "b"))!.name).toBe("Track 2");
    expect(rows.findIndex((r) => r.items.some((el) => el.id === "c"))).toBeLessThan(rows.findIndex((r) => r.name === "Track 2"));
  });

  it("any track holds clips and sounds alike, side by side, and a higher track is in front", () => {
    let doc = runCommand(scene(), "add_track", { id: "f" });
    doc = runCommand(doc, "set_track", { ids: ["a", "s"], track: { index: 0 } });
    expect(names(doc).map((n) => n.replace("a s", "s a"))).toEqual(["Track 1: a", "Track 2: c b", "Track 3: s", "Track 4: "]);
    // they play at the same time, so the sound went to the first free track under the clip; later on it fits beside it
    const later = runCommand(runCommand(doc, "set_timing", { ids: ["s"], start: 10, end: 15 }), "set_track", { ids: ["s"], track: { index: 0 } });
    expect(names(later)[0]).toBe("Track 1: s a");
    // a is now in front of b and c, which stay as they were
    const order = doc.elements.f.childIds;
    expect(order.indexOf("a")).toBeGreaterThan(order.indexOf("b"));
    expect(order.indexOf("a")).toBeGreaterThan(order.indexOf("c"));
    expect(order.indexOf("b")).toBeLessThan(order.indexOf("c"));
    expect(runCommand(doc, "set_track", { ids: ["a"], track: { index: 0 } })).toBe(doc);
  });

  it("moving a thing down a track puts it behind what is above, and nothing else moves", () => {
    let doc = scene();
    doc = runCommand(doc, "create_element", { type: "text", id: "t", parentId: "f", x: 0, y: 0, width: 10, height: 10, props: { start: 0, end: 3 } });
    doc = runCommand(doc, "add_track", { id: "f", index: 4 });
    expect(names(doc)).toEqual(["Track 1: t", "Track 2: c b", "Track 3: a", "Track 4: s", "Track 5: "]);
    const before = doc.elements.f.childIds.filter((id) => id !== "t");
    doc = runCommand(doc, "set_track", { ids: ["t"], track: { index: 4 } });
    expect(doc.elements.f.childIds).toEqual(["t", ...before]);
  });

  it("a new thing goes on the lowest track it fits on, or a new track on top", () => {
    let doc = runCommand(scene(), "add_track", { id: "f" });
    doc = runCommand(doc, "create_element", { type: "text", id: "t", parentId: "f", x: 0, y: 0, width: 10, height: 10, props: { start: 0, end: 3 } });
    expect(names(doc)[0]).toBe("Track 1: t");
    doc = runCommand(doc, "create_element", { type: "video", id: "v", parentId: "f", x: 0, y: 0, width: 10, height: 10, props: { src: "/a.mp4", start: 1, end: 9 } });
    expect(names(doc).slice(0, 2)).toEqual(["Track 1: v", "Track 2: t"]);
    // opening it again keeps them there
    expect(names(parseDoc(serializeDoc(doc)))).toEqual(names(doc));
  });

  it("a new layer behind a clip in Motion sits on a row below it in Edit, so both views agree", () => {
    let doc = runCommand(scene(), "add_track", { id: "f" });
    doc = runCommand(doc, "create_element", { type: "video", id: "v", parentId: "f", x: 0, y: 0, width: 10, height: 10, props: { src: "/a.mp4", start: 1, end: 9 } });
    doc = runCommand(doc, "arrange_elements", { ids: ["v"], to: "bottom" });
    const rows = trackRows(doc, doc.elements.f);
    const row = (id: string) => rows.findIndex((r) => r.items.some((el) => el.id === id));
    expect(row("v")).toBeGreaterThan(row("a"));
    expect(row("v")).toBeGreaterThan(row("b"));
    expect(row("v")).toBeGreaterThan(row("c"));
  });

  /** Every pair of things that show at the same time and are not sounds: the one in front is on a row above. */
  const agrees = (doc: Doc) => {
    const frame = doc.elements.f;
    const rows = trackRows(doc, frame);
    const rowOf = (id: string) => rows.findIndex((r) => r.items.some((el) => el.id === id));
    const sees = frame.childIds.filter((id) => doc.elements[id].type !== "sound");
    for (const a of sees) for (const b of sees) {
      const x = doc.elements[a];
      const y = doc.elements[b];
      const together = x.start < (y.end || 20) && y.start < (x.end || 20);
      // later in childIds is in front
      if (a !== b && together && frame.childIds.indexOf(a) > frame.childIds.indexOf(b)) if (rowOf(a) >= rowOf(b)) return false;
    }
    return true;
  };

  it("Edit shows what Motion draws: bringing a clip to the front moves it above the ones it covers", () => {
    let doc = runCommand(scene(), "add_track", { id: "f" });
    expect(agrees(doc)).toBe(true);
    // a covers b and is behind it on its own track: bring it to the front in Motion
    doc = runCommand(doc, "arrange_elements", { ids: ["a"], to: "top" });
    expect(agrees(doc)).toBe(true);
    const rows = trackRows(doc, doc.elements.f);
    expect(rows.findIndex((r) => r.items.some((el) => el.id === "a"))).toBeLessThan(rows.findIndex((r) => r.items.some((el) => el.id === "b")));
  });

  it("Edit shows what Motion draws: sending a clip to the back moves it below the ones that cover it", () => {
    let doc = runCommand(scene(), "add_track", { id: "f" });
    doc = runCommand(doc, "arrange_elements", { ids: ["b"], to: "bottom" });
    expect(agrees(doc)).toBe(true);
  });

  it("renames a track, and a track with no clips can be taken away", () => {
    let doc = runCommand(scene(), "add_track", { id: "f" });
    doc = runCommand(doc, "rename_track", { id: "f", track: { index: 0 }, name: "60s idea" });
    expect(names(doc)[0]).toBe("60s idea: ");
    doc = runCommand(doc, "delete_track", { id: "f", track: { index: 0 } });
    expect(names(doc)).toEqual(["Track 1: c b", "Track 2: a", "Track 3: s"]);
  });

  it("tracks are called by their place from the top, so the numbers are always in order", () => {
    let doc = runCommand(scene(), "add_track", { id: "f", index: 1 });
    expect(names(doc)).toEqual(["Track 1: c b", "Track 2: ", "Track 3: a", "Track 4: s"]);
    doc = runCommand(doc, "delete_track", { id: "f", track: { index: 0 } });
    expect(names(doc)).toEqual(["Track 1: ", "Track 2: a", "Track 3: s"]);
  });

  it("a name you typed stays, also one Duet used to give, and it changes no other track's", () => {
    let doc = runCommand(scene(), "rename_track", { id: "f", track: { index: 1 }, name: "Sound 1" });
    expect(names(doc)).toEqual(["Track 1: c b", "Sound 1: a", "Track 3: s"]);
    doc = parseDoc(serializeDoc(doc));
    expect(names(doc)).toEqual(["Track 1: c b", "Sound 1: a", "Track 3: s"]);
    // Track and a number is how Duet counts, so typing it gives the name back to Duet
    doc = runCommand(doc, "rename_track", { id: "f", track: { index: 1 }, name: "Track 9" });
    expect(names(doc)).toEqual(["Track 1: c b", "Track 2: a", "Track 3: s"]);
    expect(runCommand(doc, "rename_track", { id: "f", track: { index: 1 }, name: "Track 9" })).toBe(doc);
    expect(parseDoc(serializeDoc(doc)).elements.f.tracks).toEqual(doc.elements.f.tracks);
  });

  it("the file has a name on every track, for older copies of Duet, and Duet's own are counted again when it opens", () => {
    const saved = JSON.parse(serializeDoc(runCommand(scene(), "rename_track", { id: "f", track: { index: 2 }, name: "Music" })));
    expect(saved.elements.f.tracks.map((t: { name: string }) => t.name)).toEqual(["Track 1", "Track 2", "Music"]);
    saved.elements.f.tracks[0].name = "Captions";
    saved.elements.f.tracks[1].name = "Clips 4";
    const opened = parseDoc(JSON.stringify(saved));
    expect(trackRows(opened, opened.elements.f).map((r) => r.name)).toEqual(["Captions", "Track 2", "Music"]);
  });

  it("deleting a track takes everything on it with it", () => {
    let doc = runCommand(scene(), "delete_track", { id: "f", track: { index: 0 } });
    expect(doc.elements.b).toBeUndefined();
    expect(doc.elements.c).toBeUndefined();
    expect(doc.elements.f.childIds).toEqual(["s", "a"]);
    expect(names(doc)).toEqual(["Track 1: a", "Track 2: s"]);
  });

  it("pastes clips onto a picked track, the first one starting at the playhead", () => {
    let doc = runCommand(runCommand(scene(), "follow_footage", { id: "f", on: true }), "add_track", { id: "f", name: "60s idea" });
    const payload = extractPayload(doc, ["b", "c"])!;
    doc = runCommand(doc, "paste_elements", { payload, parentId: "f", idMap: { b: "b2", c: "c2" }, track: { index: 0 }, at: 15 });
    expect([doc.elements.b2.start, doc.elements.b2.end, doc.elements.c2.start, doc.elements.c2.end]).toEqual([15, 19, 21, 23]);
    expect(doc.elements.f.duration).toBe(23);
    expect(names(doc)[0]).toBe("60s idea: c2 b2");
    // pasting again over the same time hides nothing: the first ones stay, the new ones go on one track above
    doc = runCommand(doc, "paste_elements", { payload, parentId: "f", track: { index: 0 }, at: 15 });
    expect(names(doc).length).toBe(5);
    expect(names(doc)[1]).toBe("60s idea: c2 b2");
    // the same place in the picture as the clips they came from
    expect([doc.elements.b2.x, doc.elements.b2.y]).toEqual([doc.elements.b.x, doc.elements.b.y]);
  });

  it("saves tracks with the design and opens them again", () => {
    const doc = runCommand(scene(), "add_track", { id: "f", name: "60s idea" });
    const back = parseDoc(serializeDoc(doc));
    expect(back.elements.f.tracks).toEqual(doc.elements.f.tracks);
    expect(names(back)).toEqual(names(doc));
  });

  it("a file saved when each track held one kind of thing opens with the same rows, as plain tracks", () => {
    let doc = scene();
    for (const [id, start, end] of [["w3", 0.5, 1.5], ["w1", 0, 1]] as const) doc = runCommand(doc, "create_element", { type: "text", id, parentId: "f", x: 0, y: 0, width: 10, height: 10, props: { start, end } });
    // as 0.14 saved it: sound first in the list, a clip and a word on no track yet
    const old = structuredClone(doc);
    const f = old.elements.f as unknown as { tracks: unknown[] };
    f.tracks = [
      { id: "s1", name: "Sound 1", kind: "sound", silent: true },
      { id: "c1", name: "Clips 1", kind: "clips" },
      { id: "c2", name: "My clips", kind: "clips" },
      { id: "t1", name: "Titles 1", kind: "titles" },
    ];
    Object.assign(old.elements.s, { track: "s1" });
    Object.assign(old.elements.b, { track: "c1" });
    Object.assign(old.elements.c, { track: "c1" });
    Object.assign(old.elements.w1, { track: "t1" });
    const opened = parseDoc(serializeDoc(old));
    expect(names(opened)).toEqual(["Track 1: w1", "Track 2: w3", "Track 3: c b", "My clips: a", "Track 5: s"]);
    expect(opened.elements.f.tracks!.some((t) => "kind" in t)).toBe(false);
    expect(loudness(opened, opened.elements.s)).toBe(0);
    expect(opened.elements.f.childIds).toEqual(old.elements.f.childIds);
  });

  it("a silent or hidden track holds for everything on it, now and later", () => {
    let doc = runCommand(scene(), "set_track_switch", { id: "f", track: { index: 1 }, silent: true });
    expect(loudness(doc, doc.elements.a)).toBe(0);
    expect(loudness(doc, doc.elements.c)).toBe(1);
    // the clip's own sound setting is left as it was
    expect(doc.elements.a.volume).toBe(1);
    doc = runCommand(doc, "set_track", { ids: ["c"], track: { index: 1 } });
    expect(loudness(doc, doc.elements.c)).toBe(0);
    doc = runCommand(doc, "set_track_switch", { id: "f", track: { index: 0 }, hidden: true });
    expect(hiddenHere(doc, doc.elements.b)).toBe(true);
    expect(hiddenHere(doc, doc.elements.a)).toBe(false);
    doc = runCommand(doc, "set_track_switch", { id: "f", track: { index: 1 }, silent: false });
    expect(loudness(doc, doc.elements.a)).toBe(1);
    const again = parseDoc(serializeDoc(doc));
    expect(hiddenHere(again, again.elements.b)).toBe(true);
  });

  it("text and shapes keep their tracks", () => {
    let doc = scene();
    for (const [id, start, end] of [["w1", 0, 1], ["w2", 1, 2], ["w3", 0.5, 1.5]] as const) doc = runCommand(doc, "create_element", { type: "text", id, parentId: "f", x: 0, y: 0, width: 10, height: 10, props: { start, end } });
    const opened = parseDoc(serializeDoc(doc));
    expect(names(opened).slice(0, 2)).toEqual(["Track 1: w3", "Track 2: w2 w1 c b"]);
    expect(opened.elements.w1.track).toBeTruthy();
    // w1 moved in time stays on its track
    const moved = runCommand(opened, "set_timing", { ids: ["w1"], start: 11, end: 12 });
    expect(names(moved).slice(0, 2)).toEqual(["Track 1: w3", "Track 2: w2 w1 c b"]);
    expect(parseDoc(serializeDoc(moved)).elements.w1.track).toBe(opened.elements.w1.track);
  });
});
