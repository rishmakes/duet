import { describe, expect, it, vi } from "vitest";
import type { Doc } from "../document/types";
import { emptyDoc } from "../document/types";
import { designMark, getRecents, pictureOf, previewLater, previewPng, previewRoot } from "./project";
import { setProject } from "../state/store";
import { runCommand } from "../commands";

const read = vi.hoisted(() => ({ fails: false, calls: [] as { sceneId: string; t: number }[] }));
vi.mock("../video/scene", () => ({
  drawWithFootage: async (_doc: Doc, sceneId: string, t: number, _k: number, draw: (now: Doc) => string) => {
    read.calls.push({ sceneId, t });
    if (read.fails) throw new Error("file gone");
    return draw(_doc);
  },
}));
vi.mock("@tauri-apps/api/core", async (real) => ({ ...(await real<object>()), invoke: async () => null }));
vi.mock("./exporter", () => ({ renderPng: () => "png", renderPngTrimmed: () => "trimmed" }));
vi.mock("./assets", () => ({ preloadPictures: async () => {}, flushPictures: async () => {}, picturesIn: () => [] }));

const doc = (els: Record<string, { type: string; childIds: string[] }>, rootIds: string[]) => ({ elements: els, rootIds }) as unknown as Doc;

/** A 10 second video with a title all through it and clips by [id, start, end]. */
function video(...clips: [string, number, number][]): Doc {
  let d = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 1080, height: 1920 });
  d = runCommand(d, "set_duration", { id: "f", seconds: 10 });
  d = runCommand(d, "create_element", { type: "text", id: "t", parentId: "f", x: 0, y: 0, width: 100, height: 100, props: { text: "Title" } });
  for (const [id, start, end] of clips) d = runCommand(d, "create_element", { type: "video", id, parentId: "f", x: 0, y: 0, width: 1080, height: 608, props: { src: `/m/${id}.mp4`, start, end } });
  return d;
}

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
    const d = video(["v", 0, 10]);
    read.calls = [];
    read.fails = false;
    expect(await previewPng(d)).toBe("trimmed");
    expect(read.calls).toEqual([{ sceneId: "f", t: 0 }]);
    // a clip that cannot be read gives no picture, so the old one stays
    read.fails = true;
    expect(await previewPng(d)).toBeNull();
  });

  // 2 Jan: a video that starts on black or with only a title had a black card, though there was footage a second later
  it("is taken when the first clip comes, if the video starts without one", async () => {
    read.fails = false;
    const at = async (d: Doc) => {
      read.calls = [];
      await previewPng(d);
      return read.calls[0].t;
    };
    expect(await at(video(["a", 4, 6], ["b", 1, 3]))).toBe(1);
    expect(await at(video())).toBe(0);
  });

  // 2 Jan: the black strips round a clip are cut off on the card, but the Export menu shows the whole frame
  it("is cut to what you see only on the card, and only when there is a clip", async () => {
    read.fails = false;
    expect(await previewPng(video(["v", 0, 10]))).toBe("trimmed");
    expect(await previewPng(video())).toBe("png");
    expect(await pictureOf(video(["v", 0, 10]), "f", 96)).toBe("png");
  });

  // #484: the picture is taken again only when the design changed since the last one
  it("is marked by its design, so an unchanged design is not pictured again", () => {
    const a = emptyDoc();
    expect(designMark(a)).toBe(designMark(structuredClone(a)));
    const frame = a.elements[a.rootIds[0]];
    const b = frame ? { ...a, elements: { ...a.elements, [frame.id]: { ...frame, width: frame.width + 1 } } } : { ...a, rootIds: ["x"] };
    expect(designMark(b)).not.toBe(designMark(a));
  });

  // #484: switching projects while a picture waits put one project's picture on another's card
  it("goes to the project it was taken of, even when another is open by the time it is drawn", async () => {
    vi.useFakeTimers();
    try {
      const store = new Map<string, string>();
      vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
      vi.stubGlobal("requestIdleCallback", undefined);
      store.set("duet:recent", JSON.stringify([{ path: "/p/a.duet", name: "a", opened: 2 }, { path: "/p/b.duet", name: "b", opened: 1 }]));
      const a = runCommand(emptyDoc(), "create_element", { id: "f", type: "frame", x: 0, y: 0, width: 100, height: 100 });
      read.fails = false;
      setProject({ path: "/work/a", file: "/p/a.duet" });
      previewLater("/work/a", a);
      setProject({ path: "/work/b", file: "/p/b.duet" });
      await vi.advanceTimersByTimeAsync(8000);
      const list = getRecents();
      expect(list.find((r) => r.path === "/p/a.duet")?.thumb).toBe("data:image/png;base64,png");
      expect(list.find((r) => r.path === "/p/b.duet")?.thumb).toBeUndefined();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});
