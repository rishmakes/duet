import { describe, expect, it } from "vitest";
import { CHOSEN_KEPT_MS, HOME_KEPT_MS, dropNote, findNote, homeKey, keepNote, readSeat, type HomeNote } from "./aiHomes";

const by = "Claude Code (outside)";
const duet = "/Users/rish/Desktop/DEV/duet";
const note = (over: Partial<HomeNote> = {}): HomeNote => ({ by, bridge: "42", place: duet, file: "/p/day-051-check.duet", at: 1000, chosen: true, ...over });

describe("an AI from outside finds its project again after Duet restarts (#491)", () => {
  it("reads the go-between's session and folder, written safely", () => {
    expect(readSeat("42@/Users/rish/Desktop/DEV/duet")).toEqual({ bridge: "42", place: duet });
    expect(readSeat("7@C:%5CUsers%5Csoumya%20nath%5CCaf%C3%A9")).toEqual({ bridge: "7", place: "C:\\Users\\soumya nath\\Café" });
    expect(readSeat(undefined)).toEqual({});
  });

  it("keeps two windows of one tool apart", () => {
    expect(homeKey(by, { bridge: "42", place: duet })).not.toBe(homeKey(by, { bridge: "43", place: duet }));
    // an AI without a go-between is known by its name, as before
    expect(homeKey(by, {})).toBe(by);
  });

  it("comes back to its own session's project after a restart", () => {
    const notes = [note({ bridge: "43", file: "/p/other.duet", at: 1500 }), note()];
    expect(findNote(notes, by, { bridge: "42", place: duet }, 2000)?.file).toBe("/p/day-051-check.duet");
  });

  it("a restarted AI in the same folder picks up the newest project there, never one from another folder", () => {
    const notes = [note({ at: 1000 }), note({ bridge: "50", file: "/p/newer.duet", at: 1800 }), note({ bridge: "60", place: "/elsewhere", file: "/p/far.duet", at: 1900 })];
    expect(findNote(notes, by, { bridge: "99", place: duet }, 2000)?.file).toBe("/p/newer.duet");
    expect(findNote(notes, by, { bridge: "99", place: "/new/folder" }, 2000)).toBeUndefined();
    expect(findNote(notes, "Codex (outside)", { bridge: "42", place: duet }, 2000)).toBeUndefined();
  });

  it("forgets a project left too long", () => {
    expect(findNote([note()], by, { bridge: "42", place: duet }, 1000 + CHOSEN_KEPT_MS + 1)).toBeUndefined();
    // one it did not choose follows the screen after ten quiet minutes, as while Duet runs
    expect(findNote([note({ chosen: false })], by, { bridge: "42", place: duet }, 1000 + HOME_KEPT_MS + 1)).toBeUndefined();
  });

  it("one note per AI, replaced when it moves on, and dropped when its project is gone", () => {
    const kept = keepNote([note()], note({ file: "/p/next.duet", at: 3000 }));
    expect(kept).toHaveLength(1);
    expect(kept[0].file).toBe("/p/next.duet");
    expect(dropNote(kept, note())).toEqual([]);
  });
});
