import { convertFileSrc } from "@tauri-apps/api/core";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { fileTimeAt, nestedScene } from "../document/time";
import type { Doc, El } from "../document/types";
import { PEAK_SLICE, drawLoudness, frameAt, middleAt, peaksNow, peaksOf, stripOf } from "../video/faces";
import type { Strip } from "../video/faces";
import { filesHeardIn, mixKey, mixOf } from "../video/mix";

/** Wider than this is stretched, so a very long bar stays a size a canvas can be. */
const MOST_WIDE = 6000;
/** How tall the strip under a video's frames is, where its sound is drawn. */
const VIDEO_WAVE = 30;

/**
 * A file's pictures once they are loaded, kept for as long as Duet is open. A clip moved to
 * another track is a new bar, and it draws from these at once instead of showing empty while they load (#499).
 */
const readyFrames = new Map<string, { strip: Strip; img: HTMLImageElement }>();

type FaceProps = { el: El; from: number; pps: number; width: number; height: number; on: boolean; off?: boolean };

/**
 * What is in a clip, drawn along its bar: small frames of the picture for a video, with how loud it is
 * in a strip underneath, and only how loud it is for a sound, faint when its sound is turned `off`. `from` is the moment the bar starts. It follows the clip's speed and where it was cut from.
 * A nested scene has no file: `mix` is how loud it is.
 */
function ClipFace({ el, from, pps, width, height, on, off, mix }: FaceProps & { mix?: Uint8Array }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [strip, setStrip] = useState<Strip | null>(() => readyFrames.get(el.src)?.strip ?? null);
  const [frames, setFrames] = useState<HTMLImageElement | null>(() => readyFrames.get(el.src)?.img ?? null);
  const [fileLoud, setLoud] = useState<Uint8Array | null>(() => peaksNow(el.src));
  const loud = mix ?? fileLoud;
  const video = el.type === "video";
  // until its pictures are there, or it is known that they cannot be made, a soft light goes along the bar (#399)
  const [waiting, setWaiting] = useState(() => video && !readyFrames.has(el.src));

  useEffect(() => {
    let live = true;
    const kept = readyFrames.get(el.src);
    setWaiting(video && !kept);
    if (video && kept) {
      setStrip(kept.strip);
      setFrames(kept.img);
    } else if (video) {
      void stripOf(el.src).then((s) => {
        if (!live) return;
        if (!s) return setWaiting(false);
        const img = new Image();
        img.onerror = () => live && setWaiting(false);
        img.onload = () => {
          readyFrames.set(el.src, { strip: s, img });
          if (!live) return;
          setStrip(s);
          setFrames(img);
          setWaiting(false);
        };
        img.src = convertFileSrc(s.path);
      });
    }
    const loudKept = peaksNow(el.src);
    if (loudKept) setLoud(loudKept);
    else
      void peaksOf(el.src).then((p) => {
        if (live) setLoud(p);
      });
    return () => {
      live = false;
    };
  }, [el.src, video]);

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
    if (video && strip && frames) {
      // frames side by side at the picture's shape; each shows the second of the file under its middle
      const tile = Math.max(8, (strip.width * pic) / strip.height / per);
      for (let x = 0; x < w; x += tile) {
        const t = fileTimeAt(el, from, from + (middleAt(x, tile, w) * per) / pps);
        g.drawImage(frames, frameAt(strip, t) * strip.width, 0, strip.width, strip.height, x, 0, tile, pic);
      }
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
  }, [video, strip, frames, loud, el.clipFrom, el.speed, from, pps, width, height, on, off]);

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
    a.mix === b.mix,
);
export default Face;

/** All that is heard in a nested scene, as one waveform along its bar. It changes with the scene, from any place that is changed (#52). */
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
  return <Face {...bar} mix={mix} />;
}
