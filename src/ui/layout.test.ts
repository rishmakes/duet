import { describe, expect, it, beforeEach } from "vitest";
import { TRACK_H, TRACK_NAMED, TRACK_SIZES, defaults, nextTrackSize, sizedTrack, isColorOpen, modeOf, openingView, parseLayout, rightTabOf, spaceOf, viewOf } from "./layout";
import { emptyDoc } from "../document/types";
import { runCommand } from "../commands";
import { parseDoc, serializeDoc } from "../document/serialize";

const store = new Map<string, string>();
const fakeStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => store.set(k, String(v)),
  removeItem: (k: string) => store.delete(k),
  clear: () => store.clear(),
};
// @ts-expect-error mock storage for node test environment
globalThis.localStorage = fakeStorage;

describe("layout migration and per-space panels", () => {
  beforeEach(() => {
    store.clear();
  });

  describe("color to photo layout load", () => {
    it("loads legacy mode 'color' as 'photo'", () => {
      const loaded = parseLayout({ mode: "color" });
      expect(loaded.mode).toBe("photo");
    });

    it("preserves mode 'photo', 'motion', and 'design'", () => {
      expect(parseLayout({ mode: "photo" }).mode).toBe("photo");
      expect(parseLayout({ mode: "motion" }).mode).toBe("motion");
      expect(parseLayout({ mode: "design" }).mode).toBe("design");
    });

    it("falls back to 'design' for unknown mode", () => {
      expect(parseLayout({ mode: "unknown" }).mode).toBe("design");
    });

    it("migrates legacy 'color' project mode in modeOf to 'photo'", () => {
      localStorage.setItem("duet:modes", JSON.stringify({ "/path/to/project.duet": "color" }));
      expect(modeOf("/path/to/project.duet")).toBe("photo");
    });

    it("returns correct mode for photo, motion, and design in modeOf", () => {
      localStorage.setItem(
        "duet:modes",
        JSON.stringify({
          "/a.duet": "photo",
          "/b.duet": "motion",
          "/c.duet": "design",
        }),
      );
      expect(modeOf("/a.duet")).toBe("photo");
      expect(modeOf("/b.duet")).toBe("motion");
      expect(modeOf("/c.duet")).toBe("design");
    });
  });

  describe("per-space right panel tabs and defaults", () => {
    it("defaults Video right panel to 'properties' and Photo to 'color'", () => {
      const def = defaults();
      expect(def.videoTab).toBe("properties");
      expect(def.photoTab).toBe("color");
    });

    it("opens on Colour the first time in Photo when not saved in layout", () => {
      const loaded = parseLayout({ mode: "photo" });
      expect(loaded.photoTab).toBe("color");
      expect(loaded.videoTab).toBe("properties");
    });

    it("remembers right panel tab choice per space when provided", () => {
      const loaded = parseLayout({
        videoTab: "color",
        photoTab: "properties",
      });
      expect(loaded.videoTab).toBe("color");
      expect(loaded.photoTab).toBe("properties");
    });

    it("resolves rightTabOf for the active space", () => {
      const dock = {
        ...defaults(),
        mode: "photo" as const,
        photoTab: "color" as const,
        videoTab: "properties" as const,
      };
      expect(rightTabOf(dock)).toBe("color");
      expect(rightTabOf(dock, "motion")).toBe("properties");
      expect(rightTabOf(dock, "design")).toBe("properties");
    });
  });

  describe("isColorOpen", () => {
    it("is true in Photo when photoTab is 'color'", () => {
      const dock = { ...defaults(), mode: "photo" as const, photoTab: "color" as const };
      expect(isColorOpen(dock)).toBe(true);
    });

    it("is false in Photo when photoTab is 'properties'", () => {
      const dock = { ...defaults(), mode: "photo" as const, photoTab: "properties" as const };
      expect(isColorOpen(dock)).toBe(false);
    });

    it("is true in Video when videoTab is 'color'", () => {
      const dock = { ...defaults(), mode: "motion" as const, videoTab: "color" as const };
      expect(isColorOpen(dock)).toBe(true);
    });

    it("is false in Video when videoTab is 'properties'", () => {
      const dock = { ...defaults(), mode: "motion" as const, videoTab: "properties" as const };
      expect(isColorOpen(dock)).toBe(false);
    });

    it("is always false in Design mode", () => {
      const dock = {
        ...defaults(),
        mode: "design" as const,
        photoTab: "color" as const,
        videoTab: "color" as const,
      };
      expect(isColorOpen(dock)).toBe(false);
    });
  });
});

describe("track heights in Edit", () => {
  it("all tracks get taller or thinner together, never too thin to grab, and a click goes round the sizes", () => {
    expect([1, 2, 0.3, 0.28].map((size) => sizedTrack(64, size))).toEqual([64, 128, 19, 18]);
    expect(sizedTrack(120, 1.5)).toBeGreaterThan(sizedTrack(64, 1.5));
    expect(TRACK_SIZES.map(nextTrackSize)).toEqual([1, 1.9, 0.44]);
    expect([0.6, 1.4, 2.8].map(nextTrackSize)).toEqual([1, 1.9, 0.44]);
    expect(defaults().trackSize).toBe(1);
    // the thinnest a click goes still has the names of the clips, on both sides
    for (const h of [TRACK_H.picture, TRACK_H.sound]) expect(sizedTrack(h, TRACK_SIZES[0])).toBeGreaterThanOrEqual(TRACK_NAMED);
    expect([parseLayout({ trackSize: 99 }).trackSize, parseLayout({ trackSize: "big" }).trackSize]).toEqual([3, 1]);
  });

  it("one height for all that is seen and a shorter one for sound, and a track keeps the height it was pulled to", () => {
    expect(TRACK_H.sound).toBeLessThan(TRACK_H.picture);
    expect(defaults().rowH).toBeUndefined();
    expect(parseLayout({ rowH: { a: 120, b: -5, c: "x" } }).rowH).toEqual({ a: 120 });
  });
});

import { CANVAS_MIN, fitKitchen, fitStudio, MIN_W, PROJECTS_FOLDED_W, PROJECTS_OPEN_W } from "./layout";

describe("a small window", () => {
  const base = { projectsOpen: false, chatCol: 0, lw: 232, rw: 248 };
  it("leaves the panels alone when there is room", () => {
    expect(fitStudio(1440, base)).toEqual({ lw: 232, rw: 248 });
  });
  it("shrinks both panels before folding any, and the canvas keeps its room", () => {
    const win = PROJECTS_FOLDED_W + CANVAS_MIN + 400;
    const f = fitStudio(win, base);
    expect(f.lw).toBeGreaterThanOrEqual(MIN_W);
    expect(f.rw).toBeGreaterThanOrEqual(MIN_W);
    expect(f.lw + f.rw).toBeLessThanOrEqual(400);
  });
  it("folds the right panel first, then Layers", () => {
    const one = fitStudio(PROJECTS_FOLDED_W + CANVAS_MIN + 300, base);
    expect(one).toEqual({ lw: 232, rw: 0 });
    const none = fitStudio(PROJECTS_FOLDED_W + CANVAS_MIN + 100, base);
    expect(none).toEqual({ lw: 0, rw: 0 });
  });
  it("counts the open projects list and keeps a closed panel closed", () => {
    const f = fitStudio(PROJECTS_OPEN_W + CANVAS_MIN + 300, { ...base, projectsOpen: true, lw: 0 });
    expect(f).toEqual({ lw: 0, rw: 248 });
  });
  it("shrinks Kitchen's recipe column to its smallest, never below", () => {
    const o = { projectsOpen: false, sideW: 560, sideMin: 420, comments: 0 };
    expect(fitKitchen(1440, o)).toBe(560);
    expect(fitKitchen(PROJECTS_FOLDED_W + CANVAS_MIN + 450, o)).toBe(450);
    expect(fitKitchen(900, { ...o, projectsOpen: true })).toBe(420);
  });
});

describe("chat under the right panel", () => {
  it("is off unless chosen, and keeps a height no smaller than the least", () => {
    expect(parseLayout({}).chatInPanel).toBe(false);
    expect(parseLayout({ chatInPanel: true, panelChatH: 20 })).toMatchObject({ chatInPanel: true, panelChatH: 160 });
    expect(parseLayout({ panelChatH: "tall" }).panelChatH).toBe(360);
  });
});

describe("a file with no note opens by what is in it (#451)", () => {
  const design = runCommand(emptyDoc(), "create_element", { type: "frame", id: "d", x: 0, y: 0, width: 1080, height: 1350 });
  const video = runCommand(emptyDoc(), "create_element", { type: "frame", id: "v", x: 0, y: 0, width: 1080, height: 1920 });
  const timed = runCommand(video, "set_duration", { id: "v", seconds: 10 });
  const photo = runCommand(design, "create_element", { type: "image", id: "p", parentId: "d", x: 0, y: 0, width: 1080, height: 1350 });
  it("only designs opens in Design", () => expect(spaceOf(design)).toBe("design"));
  it("only a video opens in Video", () => expect(spaceOf(timed)).toBe("motion"));
  it("designs and a video open in Design", () => expect(spaceOf(runCommand(timed, "create_element", { type: "frame", id: "d", x: 1200, y: 0, width: 1080, height: 1350 }))).toBe("design"));
  it("one photo alone opens in Photo", () => expect(spaceOf(photo)).toBe("photo"));
  it("a photo beside a design opens in Design", () => expect(spaceOf(runCommand(photo, "create_element", { type: "frame", id: "e", x: 1200, y: 0, width: 500, height: 500 }))).toBe("design"));
  it("an empty project opens in Design", () => expect(spaceOf(emptyDoc())).toBe("design"));
});

describe("a file opens where it was left, never where the last file was (#451)", () => {
  const design = runCommand(emptyDoc(), "create_element", { type: "frame", id: "d", x: 0, y: 0, width: 1080, height: 1350 });
  const video = runCommand(runCommand(emptyDoc(), "create_element", { type: "frame", id: "v", x: 0, y: 0, width: 1080, height: 1920 }), "set_duration", { id: "v", seconds: 10 });
  beforeEach(() => localStorage.removeItem("duet:modes"));
  it("a design file opened while Duet was last in Video opens in Design, in Studio", () => expect(openingView("/Duet/agent-made.duet", design)).toEqual({ space: "edit", mode: "design" }));
  it("a video file with no note opens in Video", () => expect(openingView("/Duet/new-video.duet", video)).toEqual({ space: "edit", mode: "motion" }));
  it("an older file goes by this computer's memory before what is in it", () => {
    localStorage.setItem("duet:modes", JSON.stringify({ "/Duet/old.duet": "photo" }));
    expect(openingView("/Duet/old.duet", design).mode).toBe("photo");
  });
  it("the file's own note wins over this computer's memory and what is in it", () => {
    localStorage.setItem("duet:modes", JSON.stringify({ "/Duet/kept.duet": "photo" }));
    const kept = runCommand(design, "set_view", { view: { space: "kitchen", mode: "video" } });
    expect(openingView("/Duet/kept.duet", kept)).toEqual({ space: "kitchen", mode: "motion" });
  });
  it("an AI's new file, noted only as Kitchen, opens in Kitchen and picks the mode by what is in it (#461)", () => {
    const parse = (d: object) => parseDoc(JSON.stringify(d));
    const made = parse({ ...JSON.parse(serializeDoc(video)), view: { space: "kitchen" } });
    expect(made.view).toEqual({ space: "kitchen" });
    expect(openingView("/Duet/ai-video.duet", made)).toEqual({ space: "kitchen", mode: "motion" });
    expect(JSON.parse(serializeDoc(made)).view).toEqual({ space: "kitchen" });
    // the designer's first switch writes both, and from then on the file opens where it was left
    const switched = runCommand(made, "set_view", { view: viewOf("edit", "design") });
    expect(openingView("/Duet/ai-video.duet", switched)).toEqual({ space: "edit", mode: "design" });
  });
  it("the note reads back as the same place", () => {
    for (const space of ["kitchen", "edit"] as const)
      for (const mode of ["design", "motion", "photo"] as const) {
        const kept = runCommand(design, "set_view", { view: viewOf(space, mode) });
        expect(openingView("/x.duet", kept)).toEqual({ space, mode });
      }
  });
});
