import { describe, expect, it } from "vitest";
import { runCommand } from ".";
import { emptyDoc } from "../document/types";

describe("bringing back a resolved comment (#488)", () => {
  it("opens it again with the same words, author, place and reply, without changing the old one", () => {
    let d = runCommand(emptyDoc(), "add_comment", { id: "c1", x: 10, y: 20, text: "Make this bigger", by: "ai" });
    d = runCommand(d, "resolve_comment", { id: "c1", reply: "Made it 24" });
    const back = runCommand(d, "reopen_comment", { id: "c1" });
    expect(d.comments?.[0].resolved).toBe(true);
    expect(back.comments?.[0]).toEqual({ id: "c1", x: 10, y: 20, text: "Make this bigger", by: "ai", reply: "Made it 24" });
    expect(back.comments?.[0].resolved).toBeUndefined();
  });

  it("does nothing to an open comment or one that is not there", () => {
    const d = runCommand(emptyDoc(), "add_comment", { id: "c1", x: 0, y: 0, text: "Open" });
    expect(runCommand(d, "reopen_comment", { id: "c1" })).toBe(d);
    expect(runCommand(d, "reopen_comment", { id: "nope" })).toBe(d);
  });
});
