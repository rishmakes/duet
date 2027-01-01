import { describe, expect, it } from "vitest";
import { extractPayload } from "./clipboard";
import { runCommand } from "../commands";
import { parseDoc, serializeDoc } from "./serialize";
import { hiddenHere, loudness, trackRows } from "./tracks";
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
  it("moves several things down a track in one step, whichever is listed first", () => {
    const clip = (id: string, type: "video" | "sound", start: number, end: number, track: string) => ({ id, type, start, end, track });
    let doc = runCommand(emptyDoc(), "create_element", { id: "f", type: "frame", x: 0, y: 0, width: 100, height: 100 });
    doc = runCommand(doc, "set_duration", { id: "f", seconds: 30 });
    const things = [clip("d", "sound", 0, 10, "3"), clip("a", "video", 0, 10, "1"), clip("c", "video", 19, 29, "1"), clip("b", "video", 16, 29, "0")];
    for (const t of things) {
      doc = runCommand(doc, "create_element", { id: t.id, type: t.type, x: 0, y: 0, width: 10, height: 10, parentId: "f" });
    }
    for (const t of things) doc.elements[t.id] = { ...doc.elements[t.id], start: t.start, end: t.end, track: t.track };
    doc.elements.f.childIds = ["d", "a", "c", "b"];
    doc.elements.f.tracks = ["0", "1", "2", "3"].map((id) => ({ id, name: id, ...(id === "3" ? { sound: true as const } : {}) }));
    // b goes first, onto a row c has yet to leave (#444)
    const moved = runCommand(doc, "set_track", { ids: ["b", "c", "a", "d"], track: [1, 2, 2, 3].map((index) => ({ index })) });
    expect(["b", "c", "a", "d"].map((id) => moved.elements[id].track)).toEqual(["1", "2", "2", "3"]);
    expect(names(moved).map((n) => n.split(": ")[1].split(" ").sort().join(" "))).toEqual(["", "b", "a c", "d"]);
  });

  it("an old file with no saved tracks opens with the tracks Edit showed, and its music at the bottom in Motion too", () => {
    const doc = scene();
    // b is in front of a, so it is on top; c fits beside it
    expect(names(doc)).toEqual(["Video 1: c b", "Video 2: a", "Audio 1: s"]);
    expect(doc.elements.f.childIds).toEqual(["s", "a", "b", "c"]);
    expect(doc.elements.f.builtInMotion).toBeUndefined();
  });

  it("a scene built in Motion gets as few tracks as can be, worked out from the layers, until something changes in Edit", () => {
    let doc = inMotion();
    // the music is under everything, on a track of its own; c plays with nothing, so it falls to the lowest of the others
    expect(names(doc).map((n) => n.split(": ")[1])).toEqual(["b", "c a", "s"]);
    expect(doc.elements.f.builtInMotion).toBe(true);
    // a layer moved in time in Motion falls again
    doc = runCommand(doc, "set_timing", { ids: ["b"], start: 5, end: 7 });
    expect(names(doc).map((n) => n.split(": ")[1])).toEqual(["c b a", "s"]);
    // it is saved that way, and looking at it in Edit changes nothing
    doc = runCommand(parseDoc(serializeDoc(doc)), "follow_footage", { id: "f", on: true });
    expect(doc.elements.f.builtInMotion).toBe(true);
    expect(names(doc).map((n) => n.split(": ")[1])).toEqual(["c b a", "s"]);
    // the first change in Edit makes the tracks the designer's: from then on nothing falls
    doc = runCommand(doc, "set_timing", { ids: ["a"], start: 12, end: 14 });
    expect(doc.elements.f.builtInMotion).toBeUndefined();
    expect(names(doc).map((n) => n.split(": ")[1])).toEqual(["c b a", "s"]);
    doc = runCommand(runCommand(doc, "follow_footage", { id: "f", on: false }), "set_timing", { ids: ["a"], start: 15, end: 17 });
    expect(names(doc).map((n) => n.split(": ")[1])).toEqual(["c b a", "s"]);
  });

  it("keeps the rows as they look when the first track is made, with the new one on top", () => {
    const doc = runCommand(scene(), "add_track", { id: "f", trackId: "t-new" });
    expect(names(doc)).toEqual(["Video 1: ", "Video 2: c b", "Video 3: a", "Audio 1: s"]);
    expect(doc.elements.f.tracks![0].id).toBe("t-new");
    expect(doc.elements.a.track).toBe(doc.elements.f.tracks![2].id);
  });

  it("a clip stays on its track when it no longer covers another", () => {
    let doc = runCommand(scene(), "add_track", { id: "f" });
    doc = runCommand(doc, "set_timing", { ids: ["a"], start: 12, end: 16 });
    expect(names(doc)).toEqual(["Video 1: ", "Video 2: c b", "Video 3: a", "Audio 1: s"]);
  });

  it("never hides a clip: one moved over another on its track shows on a row above", () => {
    let doc = runCommand(scene(), "add_track", { id: "f" });
    // c is in front of b and now plays at the same time on the same saved track
    doc = runCommand(doc, "set_timing", { ids: ["c"], start: 3, end: 5 });
    const rows = trackRows(doc, doc.elements.f);
    for (const row of rows) for (const el of row.items) for (const other of row.items) if (el !== other) expect(el.start < other.end && other.start < el.end).toBe(false);
    expect(rows.flatMap((r) => r.items.map((el) => el.id)).sort()).toEqual(["a", "b", "c", "s"]);
    // the front one goes up, the one behind stays
    expect(rows.find((r) => r.items.some((el) => el.id === "b"))!.name).toBe("Video 2");
    expect(rows.findIndex((r) => r.items.some((el) => el.id === "c"))).toBeLessThan(rows.findIndex((r) => r.name === "Video 2"));
  });

  it("sound has its own tracks under the others: neither goes on the other's, and a higher track is in front", () => {
    let doc = runCommand(scene(), "add_track", { id: "f" });
    // the sound is not for the top track, so only the clip goes there
    doc = runCommand(doc, "set_track", { ids: ["a", "s"], track: { index: 0 } });
    expect(names(doc)).toEqual(["Video 1: a", "Video 2: c b", "Video 3: ", "Audio 1: s"]);
    // a is now in front of b and c, which stay as they were
    const order = doc.elements.f.childIds;
    expect(order.indexOf("a")).toBeGreaterThan(order.indexOf("b"));
    expect(order.indexOf("a")).toBeGreaterThan(order.indexOf("c"));
    expect(order.indexOf("b")).toBeLessThan(order.indexOf("c"));
    expect(runCommand(doc, "set_track", { ids: ["a"], track: { index: 0 } })).toBe(doc);
    expect(runCommand(doc, "set_track", { ids: ["a"], track: { index: 3 } })).toBe(doc);
  });

  it("as many sound tracks as you like, counted on their own, so a new track on top never renumbers the music", () => {
    let doc = runCommand(scene(), "add_track", { id: "f", sound: true });
    expect(names(doc)).toEqual(["Video 1: c b", "Video 2: a", "Audio 1: s", "Audio 2: "]);
    // asked for in the other part, it stays in its own
    doc = runCommand(runCommand(doc, "add_track", { id: "f", sound: true, index: 0, name: "Risers" }), "add_track", { id: "f", index: 9 });
    expect(names(doc)).toEqual(["Video 1: c b", "Video 2: a", "Video 3: ", "Risers: ", "Audio 2: s", "Audio 3: "]);
    // an empty one stays a sound track when the file is opened again
    expect(names(parseDoc(serializeDoc(doc)))).toEqual(names(doc));
    doc = runCommand(doc, "rename_track", { id: "f", track: { index: 3 }, name: "Audio 9" });
    expect(names(doc)[3]).toBe("Audio 1: ");
  });

  it("a sound is under all that is seen in Motion's list too, wherever it is asked to go", () => {
    const doc = runCommand(scene(), "arrange_elements", { ids: ["s"], to: "top" });
    expect(doc.elements.f.childIds).toEqual(["s", "a", "b", "c"]);
    expect(names(doc)).toEqual(names(scene()));
  });

  it("a file from before sound had its own place opens with it at the bottom, and a track that held both becomes two that are heard the same", () => {
    const old = structuredClone(scene());
    const f = old.elements.f;
    // music on top, then a quiet track with a clip and a sound, one after the other
    f.tracks = [{ id: "m" }, { id: "x", name: "Mix", volume: 0.5 }, { id: "y", silent: true }, { id: "z" }];
    Object.assign(old.elements.s, { track: "m" });
    Object.assign(old.elements.c, { track: "x" });
    Object.assign(old.elements.b, { track: "x" });
    Object.assign(old.elements.a, { track: "y" });
    old.elements.n = { ...structuredClone(old.elements.s), id: "n", track: "x", start: 12, end: 15 };
    f.childIds = ["a", "b", "n", "c", "s"];
    const opened = parseDoc(serializeDoc(old));
    expect(names(opened)).toEqual(["Mix: c b", "Video 2: a", "Video 3: ", "Audio 1: s", "Mix: n"]);
    expect(opened.elements.f.childIds.filter((id) => !["s", "n"].includes(id))).toEqual(["a", "b", "c"]);
    expect(["a", "b", "c", "s", "n"].map((id) => loudness(opened, opened.elements[id]))).toEqual([0, 0.5, 0.5, 1, 0.5]);
    expect(parseDoc(serializeDoc(opened)).elements).toEqual(opened.elements);
  });

  it("moving a thing down a track puts it behind what is above, and nothing else moves", () => {
    let doc = scene();
    doc = runCommand(doc, "create_element", { type: "text", id: "t", parentId: "f", x: 0, y: 0, width: 10, height: 10, props: { start: 0, end: 3 } });
    doc = runCommand(doc, "add_track", { id: "f", index: 3 });
    expect(names(doc)).toEqual(["Video 1: t", "Video 2: c b", "Video 3: a", "Video 4: ", "Audio 1: s"]);
    doc = runCommand(doc, "set_track", { ids: ["t"], track: { index: 3 } });
    expect(doc.elements.f.childIds).toEqual(["s", "t", "a", "b", "c"]);
  });

  it("a new thing goes on the lowest track it fits on, or a new track on top", () => {
    let doc = runCommand(scene(), "add_track", { id: "f" });
    doc = runCommand(doc, "create_element", { type: "text", id: "t", parentId: "f", x: 0, y: 0, width: 10, height: 10, props: { start: 0, end: 3 } });
    expect(names(doc)[0]).toBe("Video 1: t");
    doc = runCommand(doc, "create_element", { type: "video", id: "v", parentId: "f", x: 0, y: 0, width: 10, height: 10, props: { src: "/a.mp4", start: 1, end: 9 } });
    expect(names(doc).slice(0, 2)).toEqual(["Video 1: v", "Video 2: t"]);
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
    expect(names(doc)).toEqual(["Video 1: c b", "Video 2: a", "Audio 1: s"]);
  });

  it("tracks are called by their place from the top, so the numbers are always in order", () => {
    let doc = runCommand(scene(), "add_track", { id: "f", index: 1 });
    expect(names(doc)).toEqual(["Video 1: c b", "Video 2: ", "Video 3: a", "Audio 1: s"]);
    doc = runCommand(doc, "delete_track", { id: "f", track: { index: 0 } });
    expect(names(doc)).toEqual(["Video 1: ", "Video 2: a", "Audio 1: s"]);
  });

  it("a name you typed stays, also one Duet used to give, and it changes no other track's", () => {
    let doc = runCommand(scene(), "rename_track", { id: "f", track: { index: 1 }, name: "Audio 1" });
    expect(names(doc)).toEqual(["Video 1: c b", "Audio 1: a", "Audio 1: s"]);
    doc = parseDoc(serializeDoc(doc));
    expect(names(doc)).toEqual(["Video 1: c b", "Audio 1: a", "Audio 1: s"]);
    // Video and a number is how Duet counts, so typing it gives the name back to Duet
    doc = runCommand(doc, "rename_track", { id: "f", track: { index: 1 }, name: "Video 9" });
    expect(names(doc)).toEqual(["Video 1: c b", "Video 2: a", "Audio 1: s"]);
    expect(runCommand(doc, "rename_track", { id: "f", track: { index: 1 }, name: "Video 9" })).toBe(doc);
    expect(parseDoc(serializeDoc(doc)).elements.f.tracks).toEqual(doc.elements.f.tracks);
  });

  it("the file has a name on every track, for older copies of Duet, and Duet's own are counted again when it opens", () => {
    const saved = JSON.parse(serializeDoc(runCommand(scene(), "rename_track", { id: "f", track: { index: 2 }, name: "Music" })));
    expect(saved.elements.f.tracks.map((t: { name: string }) => t.name)).toEqual(["Video 1", "Video 2", "Music"]);
    saved.elements.f.tracks[0].name = "Captions";
    saved.elements.f.tracks[1].name = "Clips 4";
    const opened = parseDoc(JSON.stringify(saved));
    expect(trackRows(opened, opened.elements.f).map((r) => r.name)).toEqual(["Captions", "Video 2", "Music"]);
  });

  it("deleting a track takes everything on it with it", () => {
    let doc = runCommand(scene(), "delete_track", { id: "f", track: { index: 0 } });
    expect(doc.elements.b).toBeUndefined();
    expect(doc.elements.c).toBeUndefined();
    expect(doc.elements.f.childIds).toEqual(["s", "a"]);
    expect(names(doc)).toEqual(["Video 1: a", "Audio 1: s"]);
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
      { id: "s1", name: "Audio 1", kind: "sound", silent: true },
      { id: "c1", name: "Clips 1", kind: "clips" },
      { id: "c2", name: "My clips", kind: "clips" },
      { id: "t1", name: "Titles 1", kind: "titles" },
    ];
    Object.assign(old.elements.s, { track: "s1" });
    Object.assign(old.elements.b, { track: "c1" });
    Object.assign(old.elements.c, { track: "c1" });
    Object.assign(old.elements.w1, { track: "t1" });
    const opened = parseDoc(serializeDoc(old));
    expect(names(opened)).toEqual(["Video 1: w1", "Video 2: w3", "Video 3: c b", "My clips: a", "Audio 1: s"]);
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
    expect(names(opened).slice(0, 2)).toEqual(["Video 1: w3", "Video 2: w2 w1 c b"]);
    expect(opened.elements.w1.track).toBeTruthy();
    // w1 moved in time stays on its track
    const moved = runCommand(opened, "set_timing", { ids: ["w1"], start: 11, end: 12 });
    expect(names(moved).slice(0, 2)).toEqual(["Video 1: w3", "Video 2: w2 w1 c b"]);
    expect(parseDoc(serializeDoc(moved)).elements.w1.track).toBe(opened.elements.w1.track);
  });
});
