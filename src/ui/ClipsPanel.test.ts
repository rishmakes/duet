import { beforeEach, describe, expect, it } from "vitest";
import { runCommand } from "../commands";
import { emptyDoc } from "../document/types";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RowFace, entriesOf, headingBefore, isRenameKey, savedView, shown, tilePreviewOf } from "./ClipsPanel";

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

  it("opens as a list by default and keeps a saved grid choice (#504)", () => {
    expect(savedView()).toBe("list");
    localStorage.setItem("duet.media.view", "grid");
    expect(savedView()).toBe("grid");
    localStorage.setItem("duet.media.view", "list");
    expect(savedView()).toBe("list");
  });

  // people mixed up the scenes with the footage they are made from: scenes get a space of their own on top (#504)
  it("heads the scenes and the footage as two spaces, only when there are scenes", () => {
    let d = runCommand(emptyDoc(), "create_element", { id: "f", type: "frame", x: 0, y: 0, width: 1080, height: 1920 });
    d = runCommand(d, "set_duration", { id: "f", seconds: 8 });
    d = runCommand(d, "add_media", { items: [{ id: "k", name: "logo.png", kind: "image", src: "/l.png" }, { id: "j", name: "b.png", kind: "image", src: "/b.png" }] });
    const list = entriesOf(d);
    expect(list.map((_, i) => headingBefore(list, i))).toEqual(["Scenes", "Footage", null]);
    const footage = list.slice(1);
    expect(footage.map((_, i) => headingBefore(footage, i))).toEqual([null, null]);
  });

  // the list showed a box of the scene's shape and the grid its icon, the wrong way round (#529)
  it("starts a scene's list row with the scene icon, not a picture", () => {
    let d = runCommand(emptyDoc(), "create_element", { id: "f", type: "frame", x: 0, y: 0, width: 1080, height: 1920 });
    d = runCommand(d, "set_duration", { id: "f", seconds: 8 });
    const html = renderToStaticMarkup(createElement(RowFace, { m: entriesOf(d)[0] }));
    expect(html).toContain("kind-scene");
    expect(html).toContain("<svg");
    expect(html).not.toContain("<canvas");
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
