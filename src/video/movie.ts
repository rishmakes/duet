/**
 * Reading a video file's own list of pictures: where each one lies in the file, when it shows, and which can be opened
 * without the ones before it. With that list Duet can decode exactly the picture it wants, instead of asking a player
 * to go somewhere and hoping where it lands (#531).
 */

export interface Picture {
  /** Where it lies in the file, in bytes. */
  from: number;
  size: number;
  /** When it shows, in seconds. */
  at: number;
  /** Can be opened on its own. */
  key: boolean;
}

export interface Movie {
  codec: string;
  description: Uint8Array;
  /** As its pictures are kept, stretched for the cameras that ask for it. */
  width: number;
  height: number;
  /** Quarter turns clockwise it is shown at: a phone held upright films lying down. */
  turns: number;
  hasSound: boolean;
  /** In the order they are decoded. */
  pictures: Picture[];
  /** Where the last of them ends in the file, in bytes. */
  end: number;
  /** Positions in `pictures`, in the order they show. */
  shown: number[];
}

type Box = { type: string; from: number; to: number };

function* boxes(d: DataView, from: number, to: number): Generator<Box> {
  while (from + 8 <= to) {
    let size = d.getUint32(from);
    let head = 8;
    if (size === 1) {
      size = Number(d.getBigUint64(from + 8));
      head = 16;
    } else if (size === 0) size = to - from;
    if (size < head) return;
    const type = String.fromCharCode(d.getUint8(from + 4), d.getUint8(from + 5), d.getUint8(from + 6), d.getUint8(from + 7));
    yield { type, from: from + head, to: Math.min(to, from + size) };
    from += size;
  }
}

function inside(d: DataView, box: Box | undefined, ...path: string[]): Box | undefined {
  let here = box;
  for (const type of path) {
    if (!here) return;
    here = [...boxes(d, here.from, here.to)].find((b) => b.type === type);
  }
  return here;
}

const hex = (n: number) => n.toString(16);

/** The decoder's name for a picture format, from the format's own header in the file: what cameras and phones make. */
function codecName(type: string, head: Uint8Array): string {
  if (type.startsWith("avc")) return `${type}.${[1, 2, 3].map((i) => hex(head[i]).padStart(2, "0")).join("")}`;
  // HEVC, as phones film: profile, which others can read it (written backwards), tier and level, and its limits
  const space = ["", "A", "B", "C"][head[1] >> 6];
  let others = 0;
  for (let i = 0; i < 32; i++) if (head[2 + (i >> 3)] & (0x80 >> (i & 7))) others += 2 ** i;
  const limits = [...head.slice(6, 12)];
  while (limits.length && !limits[limits.length - 1]) limits.pop();
  return [type, `${space}${head[1] & 31}`, hex(others), `${head[1] & 32 ? "H" : "L"}${head[12]}`, ...limits.map(hex)].join(".");
}

/** The quarter turns a file asks for, or null for anything else, such as mirrored. */
function turnsOf(a: number, b: number, c: number, d: number): number | null {
  const turns = [[1, 0, 0, 1], [0, 1, -1, 0], [-1, 0, 0, -1], [0, -1, 1, 0]].findIndex((m) => [a, b, c, d].every((x, i) => x === m[i] * 0x10000));
  return turns < 0 ? null : turns;
}

/**
 * Read a file's list of pictures out of its "moov" part. Null when it is not a plain H.264 or HEVC video: the browser's
 * own player knows more kinds, and Duet's light copy of any file is always one of these.
 */
export function readMovie(moov: ArrayBuffer): Movie | null {
  const d = new DataView(moov);
  const all: Box = { type: "", from: 0, to: moov.byteLength };
  const root = inside(d, all, "moov");
  if (!root) return null;
  const whole = inside(d, root, "mvhd");
  const wholeScale = whole ? d.getUint32(whole.from + (d.getUint8(whole.from) === 1 ? 20 : 12)) : 1000;
  const kindOf = (trak: Box) => {
    const hdlr = inside(d, trak, "mdia", "hdlr");
    return hdlr ? String.fromCharCode(...new Uint8Array(moov, hdlr.from + 8, 4)) : "";
  };
  const tracks = [...boxes(d, root.from, root.to)].filter((b) => b.type === "trak");
  const hasSound = tracks.some((b) => kindOf(b) === "soun");
  for (const trak of tracks) {
    if (kindOf(trak) !== "vide") continue;
    const tkhd = inside(d, trak, "tkhd")!;
    const turn = tkhd.from + (d.getUint8(tkhd.from) === 1 ? 52 : 40);
    const turns = turnsOf(d.getInt32(turn), d.getInt32(turn + 4), d.getInt32(turn + 12), d.getInt32(turn + 16));
    if (turns === null) return null;
    const mdhd = inside(d, trak, "mdia", "mdhd")!;
    const scale = d.getUint32(mdhd.from + (d.getUint8(mdhd.from) === 1 ? 20 : 12));
    const stbl = inside(d, trak, "mdia", "minf", "stbl")!;
    const table = (type: string) => inside(d, stbl, type);
    const stsd = table("stsd")!;
    const entries = [...boxes(d, stsd.from + 8, stsd.to)];
    const entry = entries[0];
    if (entries.length !== 1 || !["avc1", "hvc1", "hev1"].includes(entry.type)) return null;
    const more = [...boxes(d, entry.from + 78, entry.to)];
    const head = more.find((b) => b.type === (entry.type === "avc1" ? "avcC" : "hvcC"));
    if (!head) return null;
    const pasp = more.find((b) => b.type === "pasp");
    const stretch = pasp ? d.getUint32(pasp.from) / d.getUint32(pasp.from + 4) || 1 : 1;
    const description = new Uint8Array(moov.slice(head.from, head.to));
    const codec = codecName(entry.type, description);

    // the first moment that is shown, when the file begins with something that is not
    let skip = 0;
    const elst = inside(d, trak, "edts", "elst");
    if (elst) {
      const v1 = d.getUint8(elst.from) === 1;
      const step = v1 ? 20 : 12;
      const parts = d.getUint32(elst.from + 4);
      for (let i = 0; i < parts; i++) {
        const at = elst.from + 8 + i * step;
        const length = v1 ? Number(d.getBigUint64(at)) : d.getUint32(at);
        const media = v1 ? Number(d.getBigInt64(at + 8)) : d.getInt32(at + 4);
        if (media < 0) skip -= length / wholeScale;
        else {
          // a file that is itself put together from parts
          if (i < parts - 1) return null;
          skip += media / scale;
        }
      }
    }

    const sizes = table("stsz")!;
    const same = d.getUint32(sizes.from + 4);
    const count = d.getUint32(sizes.from + 8);
    if (!count) return null;
    const pictures: Picture[] = Array.from({ length: count }, (_, i) => ({ from: 0, size: same || d.getUint32(sizes.from + 12 + i * 4), at: 0, key: false }));

    const big = table("co64");
    const chunks = big ?? table("stco")!;
    const stsc = table("stsc")!;
    const groups = Array.from({ length: d.getUint32(stsc.from + 4) }, (_, i) => [d.getUint32(stsc.from + 8 + i * 12), d.getUint32(stsc.from + 12 + i * 12)]);
    let n = 0;
    for (let c = 0, g = 0; c < d.getUint32(chunks.from + 4) && n < count; c++) {
      while (g + 1 < groups.length && groups[g + 1][0] <= c + 1) g++;
      let from = big ? Number(d.getBigUint64(chunks.from + 8 + c * 8)) : d.getUint32(chunks.from + 8 + c * 4);
      for (let i = 0; i < groups[g][1] && n < count; i++, n++) {
        pictures[n].from = from;
        from += pictures[n].size;
      }
    }

    const runs = (box: Box | undefined, signed: boolean, use: (i: number, value: number) => void) => {
      if (!box) return;
      let i = 0;
      for (let r = 0; r < d.getUint32(box.from + 4); r++) {
        const at = box.from + 8 + r * 8;
        const value = signed ? d.getInt32(at + 4) : d.getUint32(at + 4);
        for (let k = d.getUint32(at); k > 0 && i < count; k--) use(i++, value);
      }
    };
    let time = 0;
    runs(table("stts"), false, (i, value) => {
      pictures[i].at = time / scale - skip;
      time += value;
    });
    runs(table("ctts"), true, (i, value) => void (pictures[i].at += value / scale));

    const keys = table("stss");
    if (!keys) for (const p of pictures) p.key = true;
    else for (let i = 0; i < d.getUint32(keys.from + 4); i++) pictures[d.getUint32(keys.from + 8 + i * 4) - 1].key = true;

    const shown = pictures.map((_, i) => i).sort((a, b) => pictures[a].at - pictures[b].at);
    return { codec, description, width: Math.round(d.getUint16(entry.from + 24) * stretch), height: d.getUint16(entry.from + 26), turns, hasSound, pictures, end: pictures.reduce((to, p) => Math.max(to, p.from + p.size), 0), shown };
  }
  return null;
}

/** The place in the showing order of the picture on screen at a moment: the last one that has begun. */
export function placeAt(m: Movie, t: number): number {
  let lo = 0;
  let hi = m.shown.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (m.pictures[m.shown[mid]].at <= t + 0.0005) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** The nearest picture at or before this one that can be opened on its own. */
export function keyBefore(m: Movie, i: number): number {
  while (i > 0 && !m.pictures[i].key) i--;
  return i;
}
