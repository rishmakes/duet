import { describe, expect, it } from "vitest";
import { runCommand } from "../commands";
import { emptyDoc } from "../document/types";
import type { Doc } from "../document/types";
import { lengthChanged } from "./TransitionSection";

/** Two clips end to end at 4 s, with a dissolve at the cut (0.5 s, the usual length). */
function withDissolve(): Doc {
  let d = emptyDoc();
  d = runCommand(d, "create_element", { id: "s", type: "frame", x: 0, y: 0, width: 100, height: 100 });
  d = runCommand(d, "create_element", { id: "a", type: "video", parentId: "s", x: 0, y: 0, width: 100, height: 100 });
  d = runCommand(d, "create_element", { id: "b", type: "video", parentId: "s", x: 0, y: 0, width: 100, height: 100 });
  const el = structuredClone(d.elements);
  el.s.duration = 10;
  Object.assign(el.a, { start: 0, end: 4, src: "a.mp4" });
  Object.assign(el.b, { start: 4, end: 10, src: "b.mp4" });
  return runCommand({ ...d, elements: el }, "set_transition", { ids: ["b"], kind: "dissolve" });
}

describe("letting go of the transition Length slider (#462)", () => {
  it("keeps a drag, even though the panel already shows the new length", () => {
    const kept = withDissolve();
    // dragged from 0.5 s to 2 s: the preview shows 2 s, the file still holds 0.5 s
    const shown = runCommand(kept, "set_transition", { ids: ["b"], kind: "dissolve", seconds: 2 });
    expect(shown.elements.b.cutIn?.seconds).toBe(2);
    expect(lengthChanged(kept, "b", 2)).toBe(true);
  });

  it("keeps nothing when the slider ends where it started", () => {
    expect(lengthChanged(withDissolve(), "b", 0.5)).toBe(false);
  });
});
