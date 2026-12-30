import { describe, expect, it } from "vitest";
import { runCommand, runTogether } from ".";
import type { PlaceItem } from ".";
import { trackRows } from "../document/tracks";
import { emptyDoc } from "../document/types";
import type { Doc } from "../document/types";

const clip = (id: string, seconds: number, type: PlaceItem["type"] = "video"): PlaceItem => ({ id, type, src: `/m/${id}.mp4`, name: `${id}.mp4`, seconds, width: 1920, height: 1080 });

/** Clips a 0-4, b 4-7, c 7-9 on one track, and music under them on its own track. */
function edit() {
  let doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 1920, height: 1080 });
  doc = runCommand(runCommand(doc, "set_duration", { id: "f", seconds: 10 }), "follow_footage", { id: "f", on: true });
  return runCommand(doc, "place_media", { id: "f", items: [clip("a", 4), clip("b", 3), clip("c", 2), clip("m", 60, "sound")], at: 0 });
}

/** A clip dragged to another time, as the timeline does it: moved and given room in one change. */
const drag = (doc: Doc, id: string, start: number, end: number, room: { push?: boolean; after?: number } = {}) => runTogether(doc, (now, run) => run(run(now, "set_timing", { ids: [id], start, end }), "make_room", { ids: [id], ...room }));

const rows = (doc: Doc) => trackRows(doc, doc.elements.f).map((r) => [...r.items].reverse().map((el) => `${el.id} ${el.start}-${el.end}`).join(", "));

describe("make_room (#399)", () => {
  it("a clip dragged over another covers it: the one under gets shorter and nothing jumps to another track", () => {
    const doc = drag(edit(), "c", 3, 5);
    expect(rows(doc)).toEqual(["a 0-3, b 5-7, c 3-5", "m 0-60"]);
    expect(doc.elements.b.clipFrom).toBe(1);
  });

  it("with push, what starts later on the track moves along and the clip landed inside is cut", () => {
    const doc = drag(edit(), "c", 2, 4, { push: true });
    const rest = doc.elements.f.childIds.find((id) => !["a", "b", "c", "m"].includes(id))!;
    expect(doc.elements.a.end).toBe(2);
    expect([doc.elements[rest].start, doc.elements[rest].end]).toEqual([4, 6]);
    expect([doc.elements.b.start, doc.elements.b.end]).toEqual([6, 9]);
    expect(rows(doc)).toHaveLength(2);
  });

  it("with push, a clip moved a little pushes what is after it only that little, with no gap (#452)", () => {
    // b 4-7 moved 0.2 s later: c pushed from 7 to 7.2, not by b's whole length
    let doc = drag(edit(), "b", 4.2, 7.2, { push: true });
    expect(rows(doc)[0]).toBe("a 0-4, b 4.2-7.2, c 7.2-9.2");
    // moved into a gap it fits in: nothing else moves
    doc = runCommand(doc, "set_timing", { ids: ["c"], start: 12, end: 14 });
    expect(drag(doc, "b", 8, 11, { push: true }).elements.c.start).toBe(12);
  });

  it("with push, a clip moved far along its track pushes everything after it ahead, never landing inside or passing one (#452)", () => {
    // a 0-4 moved to 5-9, past the start of b (4-7): b and c stay whole, right behind it, in order
    const doc = drag(edit(), "a", 5, 9, { push: true, after: 4 });
    expect(rows(doc)[0]).toBe("a 5-9, b 9-12, c 12-14");
  });

  it("leaves sound under clips alone, and is no step at all when nothing is covered", () => {
    const doc = edit();
    expect(runCommand(doc, "make_room", { ids: ["a"] })).toBe(doc);
    const moved = drag(doc, "c", 1, 3);
    expect(moved.elements.m.end).toBe(doc.elements.m.end);
  });
});
