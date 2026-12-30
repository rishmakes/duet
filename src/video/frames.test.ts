import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Movie } from "./movie";

vi.mock("@tauri-apps/api/core", () => ({ convertFileSrc: (s: string) => s }));
vi.mock("../errorLog", () => ({ logError: vi.fn() }));
/** Ten seconds at 10 pictures a second, one in ten opening on its own. */
const movie: Movie = { codec: "avc1", description: new Uint8Array(), width: 1920, height: 1080, turns: 0, hasSound: true, end: 100, pictures: Array.from({ length: 100 }, (_, i) => ({ from: i, size: 1, at: i / 10, key: i % 10 === 0 })), shown: Array.from({ length: 100 }, (_, i) => i) };
let opens: Movie | null = movie;
vi.mock("./movie", async (real) => ({ ...(await real<typeof import("./movie")>()), readMovie: () => opens }));

/** A decoder that gives each picture back when the test says so, holding `keeps` of them back as some files make it do. */
let decoders: FakeDecoder[] = [];
let keeps = 0;
let open = 0;
class FakeDecoder {
  static isConfigSupported = async () => ({ supported: true });
  state = "unconfigured";
  fed: number[] = [];
  decodeQueueSize = 0;
  constructor(readonly on: { output: (f: unknown) => void; error: (e: unknown) => void }) {
    decoders.push(this);
  }
  configure() {
    this.state = "configured";
  }
  reset() {
    this.fed = [];
  }
  close() {
    this.state = "closed";
  }
  flush = async () => void (keeps = 0);
  decode(c: { timestamp: number }) {
    this.fed.push(c.timestamp);
  }
  give(most = Infinity) {
    for (let n = 0; n < most && this.fed.length > keeps && this.state !== "closed"; n++) {
      open++;
      this.on.output({ timestamp: this.fed.shift()!, close: () => open-- });
    }
  }
}
const canvas = () => ({ width: 0, height: 0, getContext: () => ({ drawImage() {}, translate() {}, rotate() {} }) });
vi.stubGlobal("document", { createElement: canvas });
vi.stubGlobal("VideoDecoder", FakeDecoder);
vi.stubGlobal("EncodedVideoChunk", class { timestamp: number; constructor(o: { timestamp: number }) { this.timestamp = o.timestamp; } });
let answers = true;
let asked: number[] = [];
vi.stubGlobal("fetch", async (_: string, { headers }: { headers: { Range: string } }) => {
  const [from, to] = headers.Range.match(/\d+/g)!.map(Number);
  asked.push(from);
  const b = new Uint8Array(1024);
  b.set([0, 0, 0, 32, 109, 111, 111, 118]); // a "moov" of 32 bytes
  return { ok: answers, status: answers ? 206 : 404, headers: new Headers({ "content-range": `bytes ${from}-${to}/1024` }), arrayBuffer: async () => b.buffer.slice(from, to + 1) };
});
const { Frames } = await import("./frames");
const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
};
/** Let the decoder run until it has nothing left to do. */
const run = async () => {
  for (let i = 0; i < 20; i++) {
    decoders[decoders.length - 1]?.give();
    await settle();
  }
};
let n = 0;
const clip = async () => {
  const f = new Frames(`clip-${n++}.mp4`, () => {});
  await settle();
  return f;
};

describe("a clip's pictures, shown by the voice's clock (#531)", () => {
  beforeEach(() => {
    decoders = [];
    keeps = 0;
    open = 0;
    opens = movie;
    answers = true;
  });

  it("shows exactly the picture of the moment, with the next ones ready", async () => {
    const f = await clip();
    f.show(1.23);
    await run();
    expect(f.at).toBeCloseTo(1.2);
    expect(f.isReady(1.23)).toBe(true);
    expect(f.isReady(1.33)).toBe(false);
  });

  it("goes back to the start when Play is pressed right after a scrub whose picture never came: it froze until the voice got there", async () => {
    const f = await clip();
    f.show(5.5);
    await settle();
    f.show(0);
    await run();
    expect(f.at).toBe(0);
    f.show(0.1);
    await run();
    expect(f.at).toBeCloseTo(0.1);
  });

  it("skips pictures on a slow computer, and never falls behind the voice", async () => {
    const f = await clip();
    f.show(0);
    await run();
    for (let i = 0; i <= 20; i++) {
      f.show(i * 0.4);
      decoders[0].give(12);
      await settle();
    }
    await run();
    expect(f.at).toBeCloseTo(8);
    expect(f.skipped).toBeGreaterThan(0);
  });

  it("holds the last picture past the end of the file, and the first before its beginning (#479, #462)", async () => {
    const f = await clip();
    f.show(12);
    await run();
    expect(f.at).toBeCloseTo(9.9);
    expect(f.isReady(12)).toBe(true);
    f.show(-1);
    await run();
    expect(f.at).toBe(0);
  });

  it("keeps the picture showing while the next one is coming, and while it rests (#107)", async () => {
    const f = await clip();
    f.show(3);
    await run();
    f.show(8);
    await settle();
    // one it already had, on the way there: never nothing
    const was = f.at;
    expect(was).not.toBeNull();
    f.rest();
    expect(f.at).toBe(was);
    expect(decoders[0].state).toBe("closed");
    f.show(8);
    await run();
    expect(f.at).toBeCloseTo(8);
  });

  it("feeds a decoder more when a file makes it hold many pictures back, instead of waiting for ever", async () => {
    keeps = 10;
    const f = await clip();
    f.show(2);
    await run();
    expect(f.at).toBeNull();
    await new Promise((r) => setTimeout(r, 400));
    await run();
    expect(f.at).toBeCloseTo(2);
  });

  it("begins again when the computer takes the decoder away, and leaves the file to the browser's player when it keeps failing", async () => {
    const f = await clip();
    f.show(1);
    await run();
    decoders[0].on.error(new Error("taken away"));
    await run();
    expect(f.failed).toBe(false);
    f.show(1.1);
    await run();
    expect(f.at).toBeCloseTo(1.1);
    for (let i = 0; i < 3; i++) decoders[decoders.length - 1].on.error(new Error("broken"));
    expect(f.failed).toBe(true);
  });

  it("shows the next picture for one the decoder leaves out, instead of standing still", async () => {
    const f = await clip();
    f.show(3);
    await settle();
    decoders[0].fed.shift();
    await run();
    expect(f.isReady(3)).toBe(true);
    f.show(3.1);
    await run();
    expect(f.at).toBeCloseTo(3.1);
    expect(decoders).toHaveLength(1);
  });

  it("never reads past the end of the file: the error took the whole clip away from Duet", async () => {
    asked = [];
    const f = await clip();
    f.show(9.9);
    await run();
    expect(Math.max(...asked)).toBeLessThan(100);
  });

  it("leaves a file it cannot read to the browser's player", async () => {
    opens = null;
    expect((await clip()).failed).toBe(true);
    opens = movie;
    answers = false;
    expect((await clip()).failed).toBe(true);
  });

  it("does nothing more once closed, and gives every picture back to the computer", async () => {
    const f = await clip();
    f.show(1);
    await run();
    const late = decoders[0];
    f.close();
    f.show(4);
    late.state = "configured";
    late.fed = [4e6];
    late.give();
    await settle();
    expect(decoders).toHaveLength(1);
    expect(open).toBe(0);
  });
});
