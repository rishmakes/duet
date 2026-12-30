/**
 * Read a part of a file, from byte `from` up to `to`, or up to its end when that comes first. Pictures and sound both
 * read their files through here. One answer holds a million bytes at most, however much is asked for, so it goes on
 * asking until all of it is there (#439).
 */
export async function readPart(url: string, from: number, to: number): Promise<Uint8Array<ArrayBuffer>> {
  const got: Uint8Array[] = [];
  let at = from;
  while (at < to) {
    const r = await fetch(url, { headers: { Range: `bytes=${at}-${to - 1}` } });
    if (!r.ok) throw new Error(`the file answered ${r.status}`);
    const bytes = new Uint8Array(await r.arrayBuffer());
    got.push(bytes);
    at += bytes.length;
    const whole = Number(r.headers.get("content-range")?.split("/")[1]);
    if (!bytes.length || !(at < whole)) break;
  }
  const all = new Uint8Array(at - from);
  let put = 0;
  for (const b of got) {
    all.set(b, put);
    put += b.length;
  }
  return all;
}
