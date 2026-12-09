import { beforeEach, describe, expect, it } from "vitest";
import { runCommand } from "../commands";
import { emptyDoc } from "../document/types";
import { entriesOf, isRenameKey, savedView, shown, tilePreviewOf } from "./ClipsPanel";

const store = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, String(v)),
    removeItem: (k: string) => store.delete(k),
  },
});

describe("Media", () => {
  beforeEach(() => store.clear());

  it("lists the scenes first, then the footage, with what the video plays kept in Media (#378)", () => {
    let d = runCommand(emptyDoc(), "create_element", { id: "f", type: "frame", x: 0, y: 0, width: 100, height: 100 });
    d = runCommand(d, "set_duration", { id: "f", seconds: 8 });
    d = runCommand(d, "create_element", { id: "v", type: "video", parentId: "f", x: 0, y: 0, width: 10, height: 10, props: { src: "/a.mp4", name: "Swirl" } });
    d = runCommand(d, "add_media", { items: [{ id: "k", name: "logo.png", kind: "image", src: "/l.png" }] });
    expect(entriesOf(d).map((m) => [m.name, m.kind])).toEqual([
      ["Frame 1", "scene"],
      ["Swirl", "video"],
      ["logo.png", "image"],
    ]);
    expect([...shown(entriesOf(d), "scene", "")]).toEqual(["scene:f"]);
  });

  it("opens in grid view by default and keeps a saved list choice (#247)", () => {
    expect(savedView()).toBe("grid");
    localStorage.setItem("duet.media.view", "list");
    expect(savedView()).toBe("list");
    localStorage.setItem("duet.media.view", "grid");
    expect(savedView()).toBe("grid");
  });

  it("picks the real preview for pictures, video clips and sounds, and leaves folders and scenes as icons (#247)", () => {
    const prev = (globalThis as { window?: unknown }).window;
    Object.assign(globalThis, {
      window: {
        __TAURI_INTERNALS__: {
          convertFileSrc: (path: string) => `asset://localhost/${encodeURIComponent(path)}`,
        },
      },
    });
    try {
      expect(tilePreviewOf({ kind: "image", src: "/pics/logo.png" })).toEqual({
        kind: "image",
        url: "asset://localhost/%2Fpics%2Flogo.png",
      });
      expect(tilePreviewOf({ kind: "video", src: "/clips/intro.mp4" })).toEqual({ kind: "video", src: "/clips/intro.mp4" });
      expect(tilePreviewOf({ kind: "sound", src: "/audio/beat.mp3" })).toEqual({ kind: "sound", src: "/audio/beat.mp3" });
      expect(tilePreviewOf({ kind: "folder" })).toBeNull();
      expect(tilePreviewOf({ kind: "scene" })).toBeNull();
      expect(tilePreviewOf({ kind: "image" })).toBeNull();
    } finally {
      if (prev === undefined) delete (globalThis as { window?: unknown }).window;
      else Object.assign(globalThis, { window: prev });
    }
  });
});

describe("Rename key in Media", () => {
  it("is Enter on a Mac and F2 on Windows, as each system's file browser", () => {
    expect(isRenameKey("Enter", true)).toBe(true);
    expect(isRenameKey("F2", true)).toBe(false);
    expect(isRenameKey("F2", false)).toBe(true);
    expect(isRenameKey("Enter", false)).toBe(false);
  });
});
