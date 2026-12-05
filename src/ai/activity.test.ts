import { describe, expect, it } from "vitest";
import { QUIET_MS, agoShort, aiSign, forgetActivity, lookAt, noteAiChange, signWords } from "./activity";
import { agentColour } from "./colours";

describe("the sign on a file an AI works in (#461)", () => {
  const T = 1_000_000_000;

  it("says the AI is working while it keeps changing the file", () => {
    noteAiChange("/a/one.duet", "Claude Code (outside)", T);
    expect(aiSign("/a/one.duet", T + 1000)).toEqual({ by: "Claude Code (outside)", working: true });
  });

  it("says finished, with the time, once the AI has been quiet, until the designer looks", () => {
    noteAiChange("/a/two.duet", "Antigravity (outside)", T);
    expect(aiSign("/a/two.duet", T + QUIET_MS + 1)).toEqual({ by: "Antigravity (outside)", working: false, at: T });
    lookAt("/a/two.duet", T + QUIET_MS + 2);
    expect(aiSign("/a/two.duet", T + QUIET_MS + 3)).toBeNull();
    lookAt(null);
  });

  it("has nothing to say about work done while the designer was looking", () => {
    lookAt("/a/three.duet");
    noteAiChange("/a/three.duet", "Codex (outside)", T);
    lookAt(null);
    expect(aiSign("/a/three.duet", T + QUIET_MS + 1)).toBeNull();
  });

  it("forgets a file that was closed", () => {
    noteAiChange("/a/four.duet", "Codex (outside)", T);
    forgetActivity("/a/four.duet");
    expect(aiSign("/a/four.duet", T)).toBeNull();
  });

  it("carries the AI's own colour, the one the chat and history give it", () => {
    noteAiChange("/a/five.duet", "Claude Code (outside)", T);
    expect(signWords("/a/five.duet", T + 1000)?.colour).toBe(agentColour("Claude Code (outside)"));
  });

  it("says how long ago in short words", () => {
    expect(agoShort(T, T + 30_000)).toBe("just now");
    expect(agoShort(T, T + 5 * 60_000)).toBe("5 min ago");
    expect(agoShort(T, T + 3 * 3_600_000)).toBe("3 h ago");
  });
});
