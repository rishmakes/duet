import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Doc, El } from "../document/types";

/** Which files a pretend decoder can open, and the light copy each file has. */
let opens: Set<string>;
let copies: Record<string, string>;
let made: { path: string; at: number | null; failed: boolean; closed: boolean; resting: boolean; changed: () => void }[] = [];
let clocked = true;

vi.mock("@tauri-apps/api/core", () => ({ convertFileSrc: (s: string) => `file:${s}`, invoke: async (_: string, { path }: { path: string }) => copies[path] ?? Promise.reject(new Error("no copy")) }));
vi.mock("../errorLog", () => ({ logError: vi.fn() }));
vi.mock("./audioClock", () => ({ viaClock: () => clocked, soundLoading: () => false }));
vi.mock("./frames", () => ({
  Frames: class {
    at: number | null = null;
    failed: boolean;
    closed = false;
    resting = false;
    hasSound = true;
    canvas = {};
    constructor(readonly path: string, readonly changed: () => void) {
      this.failed = !opens.has(path);
      made.push(this);
    }
    show(t: number) {
      this.resting = false;
      if (!this.failed) this.at = t;
    }
    isReady = (t: number) => this.at === t;
    rest = () => void (this.resting = true);
    close = () => void (this.closed = true);
    state = () => "";
  },
}));
class Player {
  src = "";
  paused = true;
  currentTime = 0;
  readyState = 4;
  duration = 20;
  playbackRate = 1;
  videoWidth = 0;
  addEventListener() {}
  removeAttribute() {}
  load() {}
  async play() {
    this.paused = false;
  }
  pause() {
    this.paused = true;
  }
}
let players: Player[] = [];
vi.stubGlobal("HTMLVideoElement", Player);
vi.stubGlobal("window", { __TAURI_INTERNALS__: {} });
vi.stubGlobal("document", { createElement: () => players[players.push(new Player()) - 1] });

const el = (o: Partial<El>) => ({ type: "video", clipFrom: 0, speed: 1, volume: 1, keys: {}, fadeIn: 0, fadeOut: 0, childIds: [], ...o }) as unknown as El;
/** Three clips of four seconds, one after the other, from one file. */
const doc = {
  elements: {
    s: el({ id: "s", type: "frame", duration: 12, childIds: ["a", "b", "c"] }),
    a: el({ id: "a", parentId: "s", src: "x.mov", start: 0, end: 4 }),
    b: el({ id: "b", parentId: "s", src: "x.mov", start: 4, end: 8, clipFrom: 10 }),
    c: el({ id: "c", parentId: "s", src: "x.mov", start: 8, end: 12 }),
  },
} as unknown as Doc;
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

describe("what the canvas shows of a clip (#531)", () => {
  let c: typeof import("./clips");
  beforeEach(async () => {
    vi.resetModules();
    made = [];
    players = [];
    clocked = true;
    copies = { "x.mov": "x-light.mp4" };
    opens = new Set(["x.mov", "x-light.mp4"]);
    c = await import("./clips");
  });

  it("shows the picture of the playhead, and has the clip after the cut on its first picture before the cut comes", () => {
    c.syncClips(doc, "s", 2.5, true);
    expect(c.clipMoment("a")).toBeCloseTo(2.5);
    expect(c.clipMoment("b")).toBeCloseTo(10);
    expect(c.clipMoment("c")).toBeNull();
    expect(players).toHaveLength(0);
  });

  it("moves to the light copy without a gap once that has the same picture (#391)", async () => {
    c.syncClips(doc, "s", 1, true);
    await settle();
    c.syncClips(doc, "s", 1.1, true);
    expect(made.map((m) => [m.path, m.closed])).toEqual([["x.mov", true], ["x-light.mp4", false]]);
    expect(c.clipMoment("a")).toBeCloseTo(1.1);
  });

  it("stays on the file itself when its light copy is damaged", async () => {
    opens.delete("x-light.mp4");
    c.syncClips(doc, "s", 1, true);
    await settle();
    for (const t of [1.1, 1.2, 1.3]) c.syncClips(doc, "s", t, true);
    expect(c.clipMoment("a")).toBeCloseTo(1.3);
    expect(made.filter((m) => m.path === "x-light.mp4")).toHaveLength(1);
    expect(players).toHaveLength(0);
  });

  it("lets the browser's player show a file Duet cannot decode, until the light copy is there (#497)", async () => {
    opens.delete("x.mov");
    c.syncClips(doc, "s", 1, true);
    expect(players[0].paused).toBe(false);
    await settle();
    c.syncClips(doc, "s", 1.1, true);
    expect(players.every((p) => p.paused)).toBe(true);
    expect(c.clipMoment("a")).toBeCloseTo(1.1);
  });

  it("is heard from the browser's player only while the voice's clock does not have its sound", () => {
    clocked = false;
    c.syncClips(doc, "s", 1, true);
    expect(players.filter((p) => !p.paused)).toHaveLength(1);
    clocked = true;
    c.syncClips(doc, "s", 1.1, true);
    expect(players.every((p) => p.paused)).toBe(true);
  });

  it("shows a clip of a scene that is not open as a still, without holding the computer's video decoding", () => {
    c.syncClips(doc, "s", 1, false);
    const other = el({ id: "z", src: "x.mov", clipFrom: 7 });
    c.clipShownOf(other);
    c.clipShownOf(other);
    expect(c.clipMoment("z")).toBe(7);
    expect(made[made.length - 1].resting).toBe(true);
  });

  it("lets go of the computer's video decoding for clips out of sight, and keeps their last picture (#107)", () => {
    c.syncClips(doc, "s", 1, false);
    c.syncClips(doc, "s", 11, false);
    expect(made[0].resting).toBe(true);
    expect(made[0].closed).toBe(false);
    expect(c.clipMoment("a")).toBeCloseTo(1);
  });
});
