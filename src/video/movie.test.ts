import { describe, expect, it } from "vitest";
import { keyBefore, placeAt, readMovie } from "./movie";

/** A small file's "moov" part, built box by box the way a camera writes it. */
const box = (type: string, ...parts: (number[] | Uint8Array)[]): Uint8Array => {
  const size = 8 + parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(size);
  new DataView(out.buffer).setUint32(0, size);
  out.set([...type].map((c) => c.charCodeAt(0)), 4);
  let at = 8;
  for (const p of parts) (out.set(p, at), (at += p.length));
  return out;
};
const u32 = (...n: number[]) => n.flatMap((x) => [(x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255]);
const zeros = (n: number) => new Array<number>(n).fill(0);
const upright = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000];
const onItsSide = [0, 0x10000, 0, -0x10000, 0, 0, 0, 0, 0x40000000];
const h264 = box("avc1", zeros(24), [7, 128, 4, 56], zeros(50), box("avcC", [1, 0x64, 0, 0x1f, 255]));
// what an iPhone writes for its HDR films: Main 10, tier L, level 5.1
const hevc = box("hvc1", zeros(24), [7, 128, 4, 56], zeros(50), box("hvcC", [1, 2, 0x20, 0, 0, 0, 0xb0, 0, 0, 0, 0, 0, 153]));

/** Six pictures at 30 a second, decoded in the order 0 2 1 3 5 4, in two chunks; the first and the fourth open on their own. */
const movie = ({ entry = h264, matrix = upright, edits = [[-1, 0], [6, 1000]] as number[][], sound = true } = {}) =>
  box(
    "moov",
    box("mvhd", zeros(12), u32(1000), zeros(80)),
    ...(sound ? [box("trak", box("mdia", box("hdlr", zeros(8), [...("soun")].map((c) => c.charCodeAt(0)), zeros(12))))] : []),
    box(
      "trak",
      box("tkhd", zeros(40), u32(...matrix), zeros(8)),
      box("edts", box("elst", zeros(4), u32(edits.length), ...edits.map(([media, length]) => u32(length, media, 0x10000)))),
      box(
        "mdia",
        box("mdhd", zeros(12), u32(30), zeros(8)),
        box("hdlr", zeros(8), [...("vide")].map((c) => c.charCodeAt(0)), zeros(12)),
        box("minf", box("stbl", box("stsd", zeros(4), u32(1), entry), box("stts", zeros(4), u32(1, 6, 1)), box("ctts", zeros(4), u32(6, 1, 1 + 5, 1, 1 + 6, 1, 1 + 4, 1, 1 + 5, 1, 1 + 6, 1, 1 + 4)), box("stsc", zeros(4), u32(2, 1, 4, 1, 2, 2, 1)), box("stsz", zeros(4), u32(0, 6, 10, 20, 30, 40, 50, 60)), box("stco", zeros(4), u32(2, 1000, 5000)), box("stss", zeros(4), u32(2, 1, 4)))),
      ),
    ),
  ).buffer as ArrayBuffer;

describe("reading a file's own list of pictures (#531)", () => {
  it("knows where each picture lies, when it shows, and which open on their own", () => {
    const m = readMovie(movie())!;
    expect(m.pictures.map((p) => p.from)).toEqual([1000, 1010, 1030, 1060, 5000, 5050]);
    expect(m.pictures.map((p) => Math.round(p.at * 30))).toEqual([0, 2, 1, 3, 5, 4]);
    expect(m.shown).toEqual([0, 2, 1, 3, 5, 4]);
    expect(m.end).toBe(5110);
    expect([m.codec, m.width, m.height, m.turns, m.hasSound]).toEqual(["avc1.64001f", 1920, 1080, 0, true]);
    expect(keyBefore(m, 2)).toBe(0);
    expect(keyBefore(m, 5)).toBe(3);
    expect([-1, 0.034, 0.05, 9].map((t) => placeAt(m, t))).toEqual([0, 1, 1, 5]);
  });
  it("counts an empty beginning, as when the sound starts first", () => {
    expect(readMovie(movie({ edits: [[-1, 500], [6, 1000]] }))!.pictures[0].at).toBeCloseTo(0.5);
  });
  it("reads what phones film: HEVC, and turned", () => {
    const m = readMovie(movie({ entry: hevc, matrix: onItsSide, sound: false }))!;
    expect([m.codec, m.turns, m.hasSound]).toEqual(["hvc1.2.4.L153.b0", 1, false]);
  });
  it("leaves mirrored files and files put together from parts to the browser's player", () => {
    expect(readMovie(movie({ matrix: upright.map((x, i) => (i ? x : -x)) }))).toBeNull();
    expect(readMovie(movie({ edits: [[6, 100], [8, 100]] }))).toBeNull();
  });
});
