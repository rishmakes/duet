import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, args?: Record<string, unknown>) => {
    if (cmd === "video_info") return { duration: 4, width: 1920, height: 1080 };
    if (cmd === "read_binary_file") return btoa("pic");
    if (cmd === "clip_keep_begin") return { path: `/kept/${String(args?.name ?? "file")}`, already: false };
    return undefined;
  },
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => undefined }));
vi.mock("../project/assets", () => ({
  addPicture: async (_name: string) => ({ src: "pic-ref", width: 800, height: 600 }),
  preloadPictures: async () => {},
}));
vi.mock("./clips", async (real) => ({
  ...(await real<typeof import("./clips")>()),
  fileLength: async () => 2.5,
}));

import { runCommand } from "../commands";
import { trackRows } from "../document/tracks";
import { emptyDoc } from "../document/types";
import { currentDoc, loadDoc, resetStore } from "../state/store";
import { dropFilesOnTimeline, droppedFilesPaths, mediaKind } from "./media";

function sceneWithTwoTracks() {
  let doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 1920, height: 1080 });
  doc = runCommand(doc, "set_duration", { id: "f", seconds: 20 });
  doc = runCommand(doc, "create_element", {
    type: "video",
    id: "v0",
    parentId: "f",
    x: 0,
    y: 0,
    width: 1920,
    height: 1080,
    props: { src: "/base.mp4", name: "base.mp4", start: 0, end: 2 },
  });
  return doc;
}

describe("files dropped on the timeline (#492)", () => {
  beforeEach(() => {
    resetStore();
    loadDoc(sceneWithTwoTracks());
  });

  it("adds video, sound and pictures to both Media and the target track on the timeline", async () => {
    const problems = await dropFilesOnTimeline("f", ["/disk/shot.mp4", "/disk/still.png", "/disk/voice.wav"], 5, {
      track: { index: 0 },
      aside: true,
    });
    expect(problems).toEqual([]);

    const doc = currentDoc();
    // Media holds base.mp4 plus all three dropped files, including the picture
    expect((doc.media ?? []).map((m) => [m.name, m.kind, m.src])).toEqual([
      ["base.mp4", "video", "/base.mp4"],
      ["shot.mp4", "video", "/disk/shot.mp4"],
      ["still.png", "image", "/disk/still.png"],
      ["voice.wav", "sound", "/disk/voice.wav"],
    ]);

    // Timeline holds all three on the requested track/aside starting at 5 s (one after another, the sound under them)
    const placed = doc.elements.f.childIds.filter((id) => id !== "v0").map((id) => doc.elements[id]);
    // the sound is under everything in the list as well
    expect(placed.map((el) => [el.name, el.type, el.start, el.end])).toEqual([
      ["voice", "sound", 5, 7.5],
      ["shot", "video", 5, 9],
      ["still", "image", 9, 12],
    ]);
    // Visual clips placed aside above row 0 land on a new row above v0
    const shot = placed.find((el) => el.name === "shot")!;
    const rows = trackRows(doc, doc.elements.f);
    const placedRow = rows.find((r) => r.items.some((el) => el.id === shot.id));
    const baseRow = rows.find((r) => r.items.some((el) => el.id === "v0"));
    expect(placedRow).toBeDefined();
    expect(baseRow).toBeDefined();
    expect(placedRow!.index).toBeLessThan(baseRow!.index);
  });

  it("uses system URIs when given, or keeps dropped files when no path is given (Windows)", async () => {
    const macDrop = {
      getData: (k: string) => (k === "text/uri-list" ? "file:///disk/clip.mp4\nfile:///disk/note.txt" : ""),
      files: [] as unknown as FileList,
    } as DataTransfer;
    expect(await droppedFilesPaths(macDrop, mediaKind)).toEqual(["/disk/clip.mp4"]);

    const file = new File([new Uint8Array([1, 2, 3])], "photo.png");
    const winDrop = {
      getData: () => "",
      files: [file] as unknown as FileList,
    } as unknown as DataTransfer;
    expect(await droppedFilesPaths(winDrop, mediaKind)).toEqual(["/kept/photo.png"]);
  });
});
