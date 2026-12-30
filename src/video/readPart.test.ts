import { afterEach, describe, expect, it, vi } from "vitest";
import { readPart } from "./readPart";

/** A file server that gives a million bytes at most in one answer, as the one inside Duet does. */
const MOST = 1000 * 1024;
const serve = (size: number) => {
  const file = Uint8Array.from({ length: size }, (_, i) => i % 251);
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (_: string, { headers }: { headers: { Range: string } }) => {
    asked.push(headers.Range);
    const [from, to] = headers.Range.match(/\d+/g)!.map(Number);
    if (from >= size) return new Response(null, { status: 416 });
    const end = Math.min(to + 1, size, from + MOST);
    return new Response(file.slice(from, end), { status: 206, headers: { "content-range": `bytes ${from}-${end - 1}/${size}` } });
  });
  return { file, asked };
};
afterEach(() => vi.unstubAllGlobals());

// 31 Dec: 20 seconds of sound were asked for and only the first 5.3 arrived, so clips went silent while they played (#439)
describe("reading a part of a file", () => {
  it("20 seconds of sound arrive whole, though one answer holds only 5.3", async () => {
    const { file, asked } = serve(8_000_000);
    const part = await readPart("f", 3_840_000, 7_680_000);
    expect(part.length).toBe(3_840_000);
    expect(part.findIndex((b, i) => b !== file[3_840_000 + i])).toBe(-1);
    expect(asked.length).toBe(4);
  });
  it("stops at the end of the file", async () => {
    const { asked } = serve(1_500_000);
    expect((await readPart("f", 500_000, 9_000_000)).length).toBe(1_000_000);
    expect(asked.length).toBe(1);
  });
  it("a file that cannot be read says so, it is never taken for silence", async () => {
    serve(10);
    await expect(readPart("f", 20, 30)).rejects.toThrow("416");
  });
});
