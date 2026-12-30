import { convertFileSrc } from "@tauri-apps/api/core";
import { logError } from "../errorLog";
import { keyBefore, placeAt, readMovie } from "./movie";
import type { Movie } from "./movie";

/**
 * The pictures of a clip, decoded a little ahead and shown by the voice's clock (#531). There is no player that runs on
 * its own, so there is nothing to nudge back: at every moment the canvas gets the picture that belongs to it, and a
 * computer that cannot keep up skips pictures while the voice runs on.
 */

/** How many pictures are made ready ahead of the one showing. */
const AHEAD = 6;
/** The longest side a picture is kept at, as in Duet's light copies: a 4K original would be heavy to draw. */
const LONGEST = 1280;
/** A file is read in pieces of this many bytes, and this many pieces of it are kept. */
const PIECE = 512 * 1024;
const KEEP = 24;
/** How many times in a row the decoder may stop before the browser's own player takes over. */
const MOST_STOPS = 3;

/** A decoder that has given too few pictures after this many ms gets more, up to this many: a file never needs more than 16. */
const STUCK = 150;
const MOST_MORE = 18;

/** Two moments closer than this are the same picture, in seconds. */
const SAME = 0.0005;

/** A file being read, shared by every clip that shows it. */
class Source {
  readonly movie: Promise<Movie | null>;
  users = 0;
  /** Set when the file cannot be read any more, such as a drive that was taken out. */
  broken = false;
  private pieces = new Map<number, Uint8Array | null>();

  constructor(private url: string) {
    this.movie = this.open().catch((e) => {
      logError("reading a clip", e);
      return null;
    });
  }

  private async read(from: number, to: number): Promise<Uint8Array> {
    const r = await fetch(this.url, { headers: { Range: `bytes=${from}-${to - 1}` } });
    if (!r.ok) throw new Error(`the file answered ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  }

  /** Find the part that lists the pictures, at the beginning of a file or at its end, without reading the rest. */
  private async open(): Promise<Movie | null> {
    for (let at = 0, i = 0; i < 20; i++) {
      const head = await this.read(at, at + 16);
      if (head.length < 16) return null;
      const d = new DataView(head.buffer);
      const size = d.getUint32(0) === 1 ? Number(d.getBigUint64(8)) : d.getUint32(0);
      if (size < 8) return null;
      if (String.fromCharCode(...head.slice(4, 8)) === "moov") {
        const list = new Uint8Array(size);
        for (let k = 0; k < size; k += PIECE) list.set(await this.read(at + k, at + Math.min(size, k + PIECE)), k);
        return readMovie(list.buffer);
      }
      at += size;
    }
    return null;
  }

  /** The bytes of one picture, or null while they are being read; `then` is called once more of them are there. */
  bytes(from: number, size: number, then: () => void): Uint8Array | null {
    const out = new Uint8Array(size);
    let whole = true;
    for (let n = Math.floor(from / PIECE); n * PIECE < from + size; n++) {
      const piece = this.piece(n, then);
      if (!piece) {
        whole = false;
        continue;
      }
      const a = Math.max(from, n * PIECE);
      const b = Math.min(from + size, (n + 1) * PIECE);
      out.set(piece.subarray(a - n * PIECE, b - n * PIECE), a - from);
    }
    return whole ? out : null;
  }

  /** Read a piece before it is needed, so playing never waits for the disk. */
  soon(from: number) {
    this.piece(Math.floor(from / PIECE), () => {});
  }

  private waiting = new Map<number, (() => void)[]>();
  private piece(n: number, then: () => void): Uint8Array | null {
    const had = this.pieces.get(n);
    if (had) {
      // the ones used last are kept longest
      this.pieces.delete(n);
      this.pieces.set(n, had);
      return had;
    }
    const others = this.waiting.get(n);
    if (others) return others.push(then), null;
    const mine = [then];
    this.waiting.set(n, mine);
    this.read(n * PIECE, (n + 1) * PIECE)
      .then((b) => {
        this.pieces.set(n, b);
        for (const old of [...this.pieces.keys()].slice(0, Math.max(0, this.pieces.size - KEEP))) this.pieces.delete(old);
      })
      .catch((e) => {
        this.broken = true;
        logError("reading a clip", e);
      })
      .finally(() => {
        this.waiting.delete(n);
        for (const f of mine) f();
      });
    return null;
  }
}

const sources = new Map<string, Source>();

/**
 * Whether decoding has to begin again at another place, or can run on from where it is. `next` is the picture decoded
 * next, null before the first; `shown` the moment on screen.
 */
export function beginsAgain(m: Movie, i: number, next: number | null, shown: number | null): boolean {
  if (next === null) return true;
  if (shown !== null && m.pictures[i].at < shown - SAME) return true;
  // further on than decoding straight through would be quick
  return keyBefore(m, i) > next;
}

/** The pictures of one clip. */
export class Frames {
  /** The picture showing now. Nothing is on it until `at` is set. */
  readonly canvas = document.createElement("canvas");
  /** The moment in the file of the picture showing, or null before the first one. */
  at: number | null = null;
  /** Duet cannot show this file itself: the browser's own player has to. */
  failed = false;
  private why = "";
  /** Pictures that came too late to be shown, for saying how well it went. */
  skipped = 0;

  private source: Source;
  private movie: Movie | null = null;
  private size: [number, number] = [0, 0];
  private decoder: VideoDecoder | null = null;
  private stops = 0;
  /** Decoded pictures waiting for their moment, the earliest first. */
  private ready: VideoFrame[] = [];
  /** The next picture to decode, in the order of the file; null until decoding begins. */
  private next: number | null = null;
  /**
   * The picture a move is heading for, until it is on screen. One move at a time: while scrubbing fast every new
   * place would otherwise cut off the one before it, and nothing would ever be seen.
   */
  private goal: number | null = null;
  private want = 0;
  private ended = false;
  private resting = false;
  private closed = false;
  /** How many more pictures this file's decoder takes in before it gives one out, learned when it gives too few. */
  private more = 0;
  private stuck: ReturnType<typeof setTimeout> | undefined;
  /** Waiting for the disk, not for the decoder. */
  private reading = false;

  /** `changed` is called when there is a new picture on the canvas. */
  constructor(readonly path: string, private changed: () => void) {
    this.source = sources.get(path) ?? new Source(convertFileSrc(path));
    sources.set(path, this.source);
    this.source.users++;
    void this.source.movie.then((m) => this.opened(m));
  }

  private async opened(m: Movie | null) {
    const can = m && typeof VideoDecoder !== "undefined" && (await VideoDecoder.isConfigSupported(this.config(m)).catch(() => null))?.supported;
    if (this.closed) return;
    if (!m || !can) return this.giveUp(m ? `the computer cannot decode ${m.codec}` : "not a plain H.264 or HEVC file");
    const k = Math.min(1, LONGEST / Math.max(m.width, m.height));
    const [w, h] = [Math.round(m.width * k), Math.round(m.height * k)];
    this.canvas.width = m.turns % 2 ? h : w;
    this.canvas.height = m.turns % 2 ? w : h;
    // turned once for all: every picture is then drawn as the file keeps it
    const g = this.canvas.getContext("2d")!;
    g.translate(this.canvas.width / 2, this.canvas.height / 2);
    g.rotate((m.turns * Math.PI) / 2);
    g.translate(-w / 2, -h / 2);
    this.size = [w, h];
    this.movie = m;
    this.pump();
  }

  private config = (m: Movie): VideoDecoderConfig => ({ codec: m.codec, description: m.description, optimizeForLatency: true });

  /** Show the picture that belongs to a moment of the file. Before its first picture it is the first, past its last the last. */
  show(t: number) {
    this.want = t;
    this.resting = false;
    this.pump();
  }

  /** Let go of the computer's video decoding, and keep the picture showing. Goes on at the next show. */
  rest() {
    if (this.resting || this.at === null) return;
    this.resting = true;
    this.stop();
  }

  /** Whether the file has sound, known once it is open. */
  get hasSound(): boolean {
    return !!this.movie?.hasSound;
  }

  /** What it is doing, in words. For checking Duet itself. */
  state(): string {
    if (this.failed) return `left to the browser's player: ${this.why}`;
    const at = this.at === null ? "no picture yet" : `picture of ${this.at.toFixed(2)} s`;
    return `${at}, wants ${this.want.toFixed(2)} s, ${this.ready.length} ready, ${this.skipped} skipped${this.goal === null ? "" : ", on its way"}${this.resting ? ", resting" : ""}${this.movie ? "" : ", opening"}`;
  }

  /** How far the picture showing is from the one that belongs to a moment, in seconds: 0 is right. Null before the first picture. */
  offBy(t: number): number | null {
    const m = this.movie;
    return m && this.at !== null ? this.at - m.pictures[m.shown[placeAt(m, t)]].at : null;
  }

  /** Whether playing can start at a moment: its picture is showing, and the ones after it are ready. */
  isReady(t: number): boolean {
    const off = this.offBy(t);
    return off !== null && Math.abs(off) < SAME && (this.ended || this.ready.length > 0);
  }

  /** Let go of the decoder and the file. */
  close() {
    if (this.closed) return;
    this.closed = true;
    this.stop();
    if (--this.source.users === 0) sources.delete(this.path);
  }

  private giveUp(why: string) {
    this.why = why;
    this.failed = true;
    this.stop();
    this.changed();
  }

  private stop() {
    clearTimeout(this.stuck);
    for (const f of this.ready) f.close();
    this.ready = [];
    if (this.decoder && this.decoder.state !== "closed") this.decoder.close();
    this.decoder = null;
    this.next = null;
    this.goal = null;
  }

  /** Begin decoding for a picture, from the nearest one before it that opens on its own. */
  private begin(m: Movie, i: number) {
    for (const f of this.ready) f.close();
    this.ready = [];
    if (this.decoder) this.decoder.reset();
    else {
      const mine: VideoDecoder = new VideoDecoder({
        output: (f) => (this.decoder === mine ? this.decoded(f) : f.close()),
        error: (e) => this.decoder === mine && this.stopped(e),
      });
      this.decoder = mine;
    }
    this.decoder.configure(this.config(m));
    this.next = keyBefore(m, i);
    this.goal = i;
    this.ended = false;
    clearTimeout(this.stuck);
    this.stuck = setTimeout(this.feedMore, STUCK);
  }

  /** Some files' pictures come out only after many more went in: a decoder that gives too few gets more, until enough are ready ahead. */
  private feedMore = () => {
    if (this.ended || this.more >= MOST_MORE || this.ready.length >= AHEAD / 2) return;
    if (!this.reading && this.decoder?.decodeQueueSize === 0) this.more += AHEAD;
    this.stuck = setTimeout(this.feedMore, STUCK);
    this.pump();
  };

  /** The computer may take a decoder away, as after sleep. It begins again, unless it keeps stopping. */
  private stopped(e: DOMException) {
    logError("decoding a clip", e);
    this.stop();
    if (++this.stops >= MOST_STOPS) this.giveUp("the decoder kept stopping");
    else this.pump();
  }

  private decoded(f: VideoFrame) {
    // pictures before the goal are only on the way to it
    if (this.goal !== null && f.timestamp / 1e6 < this.movie!.pictures[this.goal].at - SAME) return f.close();
    this.stops = 0;
    this.ready.push(f);
    this.ready.sort((a, b) => a.timestamp - b.timestamp);
    if (this.paint()) this.changed();
    this.pump();
  }

  /** Put the newest picture whose moment has come on the canvas. True when there was one. */
  private paint(): boolean {
    const m = this.movie!;
    const goal = this.goal === null ? -Infinity : m.pictures[this.goal].at;
    const until = Math.max(this.want, goal, m.pictures[m.shown[0]].at) + SAME;
    let now: VideoFrame | null = null;
    while (this.ready.length && this.ready[0].timestamp / 1e6 <= until) {
      if (now) {
        now.close();
        this.skipped++;
      }
      now = this.ready.shift()!;
    }
    // pictures come in order, so a later one means this one cannot be decoded, as after some cuts inside a file: the
    // next one stands in for it
    const standsIn = !now && this.goal !== null && this.ready.length > 0;
    if (standsIn) now = this.ready.shift()!;
    if (!now) return false;
    this.canvas.getContext("2d")!.drawImage(now, 0, 0, ...this.size);
    this.at = standsIn ? goal : now.timestamp / 1e6;
    this.goal = null;
    now.close();
    return true;
  }

  /** Show what is ready, and keep the decoder fed. Called whenever something moved: the clock, the decoder or the file. */
  private pump = () => {
    const m = this.movie;
    if (!m || this.failed || this.closed || this.resting) return;
    if (this.source.broken) return this.giveUp("the file could not be read");
    this.paint();
    const wanted = m.shown[placeAt(m, this.want)];
    if (this.goal === null && beginsAgain(m, wanted, this.next, this.at)) this.begin(m, wanted);
    const place = this.goal === null ? placeAt(m, this.want) : placeAt(m, m.pictures[this.goal].at);
    const last = Math.max(m.shown[place], m.shown[Math.min(m.shown.length - 1, place + AHEAD + this.more)]);
    while (this.next! <= last && this.decoder!.decodeQueueSize < AHEAD + this.more) {
      const p = m.pictures[this.next!];
      const data = this.source.bytes(p.from, p.size, this.pump);
      this.reading = !data;
      if (!data) return;
      this.decoder!.decode(new EncodedVideoChunk({ type: p.key ? "key" : "delta", timestamp: Math.round(p.at * 1e6), data }));
      this.next!++;
      this.source.soon(Math.min(p.from + p.size + PIECE, m.end - 1));
    }
    // at the file's end the decoder is told, so it gives the last pictures it holds
    if (this.next! >= m.pictures.length && !this.ended) {
      this.ended = true;
      this.decoder!.flush().catch(() => {});
    }
  };
}
