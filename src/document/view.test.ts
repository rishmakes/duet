import { describe, expect, it } from "vitest";
import { parseDoc, serializeDoc } from "./serialize";
import { emptyDoc } from "./types";
import { runCommand } from "../commands";

// Where a file was left is kept in the file itself, so it opens there on any computer (#451)
describe("a file keeps where it was left", () => {
  const plain = serializeDoc(emptyDoc());
  const withView = (view: unknown) => JSON.stringify({ ...JSON.parse(plain), view });

  it("keeps Kitchen or Studio and Design, Video or Photo through a save and an open", () => {
    const doc = runCommand(emptyDoc(), "set_view", { view: { space: "kitchen", mode: "photo" } });
    expect(parseDoc(serializeDoc(doc)).view).toEqual({ space: "kitchen", mode: "photo" });
  });

  it("an older file with no note opens with none, and is not changed by opening", () => {
    expect(parseDoc(plain).view).toBeUndefined();
    expect(serializeDoc(parseDoc(plain))).toBe(plain);
  });

  it("a broken or unknown note is left out, never stopping the file from opening", () => {
    for (const odd of [null, "video", 3, [], {}, { space: "garden", mode: "design" }, { space: "studio", mode: "3d" }]) {
      expect(parseDoc(withView(odd)).view).toBeUndefined();
    }
  });

  it("a note with only the space is kept: an AI's new file says only Kitchen (#461)", () => {
    expect(parseDoc(withView({ space: "kitchen" })).view).toEqual({ space: "kitchen" });
  });

  it("a note from a newer Duet with more in it keeps only what this Duet knows", () => {
    expect(parseDoc(withView({ space: "studio", mode: "video", zoom: 2 })).view).toEqual({ space: "studio", mode: "video" });
  });

  it("switching to where the file already is changes nothing", () => {
    const doc = runCommand(emptyDoc(), "set_view", { view: { space: "studio", mode: "design" } });
    expect(runCommand(doc, "set_view", { view: { space: "studio", mode: "design" } })).toBe(doc);
  });
});
