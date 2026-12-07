import { describe, expect, it, vi } from "vitest";
import type { Doc } from "../document/types";
import { emptyDoc } from "../document/types";
import { designMark, previewPng, previewRoot } from "./project";

const read = vi.hoisted(() => ({ fails: false, calls: [] as { sceneId: string; t: number }[] }));
vi.mock("../video/scene", () => ({
  drawWithFootage: async (_doc: Doc, sceneId: string, t: number, _k: number, draw: (now: Doc) => string) => {
    read.calls.push({ sceneId, t });
    if (read.fails) throw new Error("file gone");
    return draw(_doc);
  },
}));
vi.mock("./exporter", () => ({ renderPng: () => "png" }));
vi.mock("./assets", () => ({ preloadPictures: async () => {}, flushPictures: async () => {}, picturesIn: () => [] }));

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

  // #484: a video player that has just loaded copies black, so a frame that plays is pictured from its files
  it("reads a playing frame's clips from their files, at its first moment", async () => {
    const d = {
      rootIds: ["f"],
      elements: {
        f: { id: "f", type: "frame", duration: 10, width: 1080, height: 1920, childIds: ["v1"] },
        v1: { id: "v1", type: "video", src: "assets/a.mp4", parentId: "f", childIds: [] },
      },
    } as unknown as Doc;
    read.calls = [];
    read.fails = false;
    expect(await previewPng(d)).toBe("png");
    expect(read.calls).toEqual([{ sceneId: "f", t: 0 }]);
    // a clip that cannot be read gives no picture, so the old one stays
    read.fails = true;
    expect(await previewPng(d)).toBeNull();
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
