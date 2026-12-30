import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Doc, El } from "../document/types";

vi.mock("@tauri-apps/api/core", () => ({ convertFileSrc: (s: string) => s, invoke: vi.fn() }));

/** A pretend sound system whose clock the test moves, noting every sound told to start. */
const starts: { when: number; offset: number }[] = [];
let now = 0;
const param = () => ({ value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} });
let state = "running";
class FakeContext {
  get state() {
    return state;
  }
  resume = async () => {};
  outputLatency = 0.16;
  baseLatency = 0;
  destination = {};
  get currentTime() {
    return now;
  }
  createGain = () => ({ gain: param(), connect() {}, disconnect() {} });
  createBufferSource = () => ({ connect() {}, disconnect() {}, stop() {}, start: (when: number, offset: number) => starts.push({ when, offset }) });
  decodeAudioData = async () => ({ duration: 30 });
}

const el = (o: Partial<El>) => ({ type: "sound", src: "a.mp3", clipFrom: 0, speed: 1, volume: 1, keys: {}, fadeIn: 0, fadeOut: 0, start: 0, end: 20, ...o }) as unknown as El;
const design = (volume: number) => {
  const s = el({ id: "s", type: "frame", duration: 20 });
  const a = el({ id: "a", parentId: "s", volume });
  return { elements: { s, a } } as unknown as Doc;
};

describe("the voice while a design plays (#531)", () => {
  beforeEach(() => {
    vi.resetModules();
    starts.length = 0;
    now = 0;
    vi.stubGlobal("AudioContext", FakeContext);
    vi.stubGlobal("fetch", async () => ({ ok: true, headers: new Headers(), arrayBuffer: async () => new ArrayBuffer(8) }));
  });

  it("runs on when the design changes: the last bit of sound is not repeated", async () => {
    const c = await import("./audioClock");
    c.loadSound("a.mp3");
    await vi.waitFor(() => expect(c.soundState()).toContain("1 files ready"));
    c.syncSound(design(1), "s", 0, true, ["a"]);
    const first = starts[0];
    now = 5;
    const before = c.clockNow()!;
    c.syncSound(design(0.5), "s", before, true, ["a"]);
    expect(starts).toHaveLength(2);
    // the same moment of the file sounds at the same moment on the clock as before the change
    expect(starts[1].offset - starts[1].when).toBeCloseTo(first.offset - first.when);
    expect(c.clockNow()).toBeCloseTo(before);
  });

  it("never holds the playhead for a sound that went away: the clock says nothing until it runs again", async () => {
    const c = await import("./audioClock");
    c.syncSound(design(1), "s", 0, true, ["a"]);
    expect(c.clockNow()).not.toBeNull();
    state = "suspended";
    expect(c.clockNow()).toBeNull();
    expect(c.soundAwake()).toBe(false);
    state = "running";
    expect(c.clockNow()).not.toBeNull();
  });
});
