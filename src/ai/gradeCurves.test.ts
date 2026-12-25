import { describe, expect, it } from "vitest";
import { emptyDoc } from "../document/types";
import type { Doc } from "../document/types";
import { runCommand } from "../commands";
import { scriptStep } from "./tools";

/** A design with one video clip on it. */
function withClip(): { doc: Doc; id: string } {
  const doc = runCommand(emptyDoc(), "create_element", { type: "video", id: "clip", x: 0, y: 0, width: 160, height: 90, src: "/clips/a.mp4" } as never);
  return { doc, id: "clip" };
}

describe("the AI's colour tool and curves (#465)", () => {
  it("sets a light curve on a video clip", () => {
    const { doc, id } = withClip();
    const r = scriptStep(doc, "set_grade", { ids: [id], grade: { curves: { light: [[0, 0.04], [0.5, 0.55], [1, 1]] } } });
    expect("error" in r).toBe(false);
    if ("error" in r) return;
    expect(r.doc.elements[id].grade?.curves.light).toEqual([[0, 0.04], [0.5, 0.55], [1, 1]]);
  });

  it("sets curves and sliders together, and keeps other curves as they were", () => {
    const { doc, id } = withClip();
    const one = scriptStep(doc, "set_grade", { ids: [id], grade: { curves: { hueSat: [[0.55, 0.5], [0.6, 0.8], [0.65, 0.5]] } } });
    if ("error" in one) throw new Error(one.error);
    const two = scriptStep(one.doc, "set_grade", { ids: [id], grade: { contrast: 20, curves: { red: [[0, 0], [0.5, 0.55], [1, 1]] } } });
    if ("error" in two) throw new Error(two.error);
    const g = two.doc.elements[id].grade!;
    expect(g.contrast).toBe(20);
    expect(g.curves.hueSat).toHaveLength(3);
    expect(g.curves.red).toHaveLength(3);
  });

  it("says what is wrong with a curve it cannot use", () => {
    const { doc, id } = withClip();
    const name = scriptStep(doc, "set_grade", { ids: [id], grade: { curves: { glow: [[0, 0]] } } });
    expect("error" in name && name.error).toMatch(/no curve called glow/);
    const far = scriptStep(doc, "set_grade", { ids: [id], grade: { curves: { light: [[0, 2]] } } });
    expect("error" in far && far.error).toMatch(/from 0 to 1/);
  });
});
