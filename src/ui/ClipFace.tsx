import { convertFileSrc } from "@tauri-apps/api/core";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { fileTimeAt, nestedScene } from "../document/time";
import { hasSound } from "../document/tracks";
import { isSound } from "../document/types";
import type { Doc, El } from "../document/types";
import { PEAK_SLICE, drawLoudness, frameAt, middleAt, peaksNow, peaksOf, stripOf } from "../video/faces";
import type { Strip } from "../video/faces";
import { filesHeardIn, mixKey, mixOf } from "../video/mix";
import { shotsIn, shotsKey } from "../video/shots";
import type { Shot } from "../video/shots";

/** Wider than this is stretched, so a very long bar stays a size a canvas can be. */
const MOST_WIDE = 6000;
/** How tall the strip under a video's frames is, where its sound is drawn. */
const VIDEO_WAVE = 30;

/**
 * A file's pictures once they are loaded, kept for as long as Duet is open. A clip moved to
 * another track is a new bar, and it draws from these at once instead of showing empty while they load (#499).
 */
const readyFrames = new Map<string, { strip: Strip; img: HTMLImageElement }>();
/** Files whose pictures could not be made. */
const noFrames = new Set<string>();

/** Get a file's pictures ready. Done when they are there, or when they cannot be made. */
async function loadFrames(src: string) {
  const strip = await stripOf(src);
  if (!strip) return void noFrames.add(src);
  const img = new Image();
  await new Promise<void>((done) => {
    img.onload = () => {
      readyFrames.set(src, { strip, img });
      noFrames.delete(src);
      done();
    };
    img.onerror = () => {
      noFrames.add(src);
      done();
    };
    img.src = convertFileSrc(strip.path);
  });
}

/** The pictures of these files: whether some are still being made, and a number that changes when more are there. */
function useFrames(srcs: string[]) {
  const [read, setRead] = useState(0);
  const key = srcs.join("\n");
  useEffect(() => {
    let live = true;
    for (const src of new Set(srcs)) if (!readyFrames.has(src)) void loadFrames(src).then(() => live && setRead((n) => n + 1));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { read, waiting: srcs.some((src) => !readyFrames.has(src) && !noFrames.has(src)) };
}

type FaceProps = { el: El; from: number; pps: number; width: number; height: number; on: boolean; off?: boolean };

/**
 * What is in a clip, drawn along its bar: small frames of the picture for a video, with how loud it is
 * in a strip underneath, and only how loud it is for a sound, faint when its sound is turned `off`. `from` is the moment the bar starts. It follows the clip's speed and where it was cut from.
 * A nested scene has no file: `mix` is how loud it is, and `shots` are the clips seen in it.
 */
function ClipFace({ el, from, pps, width, height, on, off, mix, shots }: FaceProps & { mix?: Uint8Array; shots?: Shot[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [fileLoud, setLoud] = useState<Uint8Array | null>(() => peaksNow(el.src));
  const loud = mix ?? fileLoud;
  const seen: Shot[] = shots ?? (el.type === "video" ? [{ el, start: from, from, to: Infinity }] : []);
  const video = seen.length > 0;
  // until its pictures are there, or it is known that they cannot be made, a soft light goes along the bar (#399)
  const { read, waiting } = useFrames(seen.map((s) => s.el.src));

  useEffect(() => {
    let live = true;
    const loudKept = peaksNow(el.src);
    if (loudKept) setLoud(loudKept);
    else
      void peaksOf(el.src).then((p) => {
        if (live) setLoud(p);
      });
    return () => {
      live = false;
    };
  }, [el.src]);

  // drawn before the screen shows it, so a bar never shows a blank frame first (#499)
  useLayoutEffect(() => {
    const c = canvas.current;
    const g = c?.getContext("2d");
    if (!c || !g) return;
    const w = Math.max(1, Math.min(MOST_WIDE, Math.round(width)));
    c.width = w;
    c.height = height;
    g.clearRect(0, 0, w, height);
    const per = width / w;
    const pic = video ? height - VIDEO_WAVE : height;
    // the second at the left end: of the scene around it for a clip, of its own for a nested scene
    const zero = shots ? el.clipFrom : from;
    const xOf = (t: number) => Math.max(0, Math.min(w, ((t - zero) * pps) / per));
    for (const shot of seen) {
      const ready = readyFrames.get(shot.el.src);
      const [left, right] = [xOf(shot.from), xOf(shot.to)];
      if (!ready || right <= left) continue;
      const { strip, img } = ready;
      // frames side by side at the picture's shape, from the cut on; each shows the second of the file under its middle
      const tile = Math.max(8, (strip.width * pic) / strip.height / per);
      g.save();
      g.beginPath();
      g.rect(left, 0, right - left, pic);
      g.clip();
      for (let x = left; x < right; x += tile) {
        const t = fileTimeAt(shot.el, shot.start, zero + (middleAt(x, tile, right) * per) / pps);
        g.drawImage(img, frameAt(strip, t) * strip.width, 0, strip.width, strip.height, x, 0, tile, pic);
      }
      g.restore();
    }
    if (video) {
      g.fillStyle = "rgba(0, 0, 0, 0.6)";
      g.fillRect(0, pic, w, VIDEO_WAVE);
    }
    if (loud && loud.length) {
      // a video's sound has the strip under its frames to itself
      const band = (video ? VIDEO_WAVE : height) - 6;
      g.fillStyle = video ? "rgba(255, 255, 255, 0.85)" : getComputedStyle(c).color;
      g.globalAlpha = off ? 0.3 : 1;
      const mid = video ? pic + VIDEO_WAVE / 2 : height / 2;
      // the slices of the file under each column, where the clip was cut from and at its speed
      drawLoudness(g, loud, w, mid, band, (x) => {
        const a = Math.floor(fileTimeAt(el, from, from + (x * per) / pps) / PEAK_SLICE);
        return [a, Math.max(a + 1, Math.floor(fileTimeAt(el, from, from + ((x + 1) * per) / pps) / PEAK_SLICE))];
      });
    }
    // only where the clip was cut from and its speed change what is drawn, so an edit elsewhere draws nothing again
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video, shots, read, loud, el.clipFrom, el.speed, from, pps, width, height, on, off]);

  return (
    <>
      <canvas ref={canvas} className={`clip-face ${video ? "frames" : "wave"}`} style={{ width, height }} aria-hidden />
      {waiting && <i className="clip-wait" data-name="clip-wait" style={{ width, height: height - VIDEO_WAVE }} aria-hidden />}
    </>
  );
}

/** Every edit makes a new copy of each thing, so a bar is drawn again only when what it shows changed. */
const Face = memo(
  ClipFace,
  (a, b) =>
    a.el.src === b.el.src &&
    a.el.type === b.el.type &&
    a.el.clipFrom === b.el.clipFrom &&
    a.el.speed === b.el.speed &&
    a.from === b.from &&
    a.pps === b.pps &&
    a.width === b.width &&
    a.height === b.height &&
    a.on === b.on &&
    a.off === b.off &&
    a.mix === b.mix &&
    a.shots === b.shots,
);
export default Face;

/** A nested scene along its bar, like a clip: the clips seen in it, and all that is heard in it as one waveform. Its sound on its own shows only that. It changes with the scene, from any place that is changed (#52). */
export function NestFace({ doc, ...bar }: FaceProps & { doc: Doc }) {
  const scene = nestedScene(doc, bar.el)!;
  const key = mixKey(doc, scene);
  // counts the files read, so the waveform is worked out again when one more is there
  const [read, setRead] = useState(0);
  useEffect(() => {
    let live = true;
    for (const src of filesHeardIn(doc, scene)) if (!peaksNow(src)) void peaksOf(src).then((p) => p && live && setRead((n) => n + 1));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const mix = useMemo(() => mixOf(doc, scene, peaksNow), [key, read]);
  const now = isSound(bar.el) ? [] : shotsIn(doc, scene);
  const seen = shotsKey(now);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shots = useMemo(() => now, [seen]);
  return shots.length || hasSound(doc, bar.el) ? <Face {...bar} mix={mix} shots={shots} /> : null;
}
