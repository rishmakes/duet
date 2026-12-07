import { describe, expect, it } from "vitest";
import type { Doc } from "../document/types";
import { emptyDoc } from "../document/types";
import { clipsSeenIn, designMark, previewRoot } from "./project";

const doc = (els: Record<string, { type: string; childIds: string[] }>, rootIds: string[]) => ({ elements: els, rootIds }) as unknown as Doc;

describe("the picture of a project", () => {
  it("is taken of the first frame with something on it", () => {
    const d = doc({ a: { type: "frame", childIds: [] }, b: { type: "frame", childIds: [] }, c: { type: "frame", childIds: ["t"] }, t: { type: "text", childIds: [] } }, ["a", "b", "c"]);
    expect(previewRoot(d)).toBe("c");
  });

  it("falls back to the first frame when every frame is empty", () => {
    expect(previewRoot(doc({ a: { type: "frame", childIds: [] }, b: { type: "frame", childIds: [] } }, ["a", "b"]))).toBe("a");
  });

  it("is nothing for an empty project", () => {
    expect(previewRoot(doc({}, []))).toBeUndefined();
  });

  // #484: the picture waits for these clips, so it is never taken while one of them is still black
  it("waits only for the clips seen, not hidden ones", () => {
    const d = {
      rootIds: ["f"],
      elements: {
        f: { type: "frame", childIds: ["v1", "v2", "v3"] },
        v1: { type: "video", src: "assets/a.mp4", childIds: [] },
        v2: { type: "video", src: "assets/b.mp4", childIds: [], hidden: true },
        v3: { type: "video", src: "", childIds: [] },
      },
    } as unknown as Doc;
    expect(clipsSeenIn(d, "f").map((e) => e.src)).toEqual(["assets/a.mp4"]);
  });

  // #484: the picture is taken again only when the design changed since the last one
  it("is marked by its design, so an unchanged design is not pictured again", () => {
    const a = emptyDoc();
    expect(designMark(a)).toBe(designMark(structuredClone(a)));
    const frame = a.elements[a.rootIds[0]];
    const b = frame ? { ...a, elements: { ...a.elements, [frame.id]: { ...frame, width: frame.width + 1 } } } : { ...a, rootIds: ["x"] };
    expect(designMark(b)).not.toBe(designMark(a));
  });
});
