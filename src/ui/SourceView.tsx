import { convertFileSrc } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import Icon from "./Icons";
import { CLIP_DRAG, setDraggedFootage } from "../video/media";
import { getSource, onSource, openSource, partToPlace, placeMark, sourceTime, type Source } from "../video/sourceView";

const fileUrl = (src: string) => (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window ? convertFileSrc(src) : src);

/** One frame at 30 a second, for the arrow keys. */
const FRAME = 1 / 30;

/**
 * A clip opened from Media, over the preview (#322): play and scrub it, press I and O to mark the part you want, or
 * drag the marked part's ends, then drag it to the timeline and only that part lands. Escape goes back to your video.
 */
export default function SourceView() {
  const [s, setS] = useState<Source | null>(getSource());
  useEffect(() => onSource(() => setS(getSource())), []);
  return s ? <SourceViewer key={s.src} s={s} /> : null;
}

function SourceViewer({ s }: { s: Source }) {
  const media = useRef<HTMLVideoElement | HTMLAudioElement | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const [length, setLength] = useState(s.seconds || 0);
  const [t, setT] = useState(0);
  const [inAt, setIn] = useState(0);
  const [outMark, setOutMark] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const outAt = outMark ?? length;
  const marked = inAt > 0 || outMark !== null;

  const seek = (to: number) => {
    const v = media.current;
    const at = Math.max(0, Math.min(length || to, to));
    if (v) v.currentTime = at;
    setT(at);
  };
  const close = () => openSource(null);
  const play = () => {
    const v = media.current;
    if (!v) return;
    if (!v.paused) return v.pause();
    // playing starts inside the marked part, and stops at its end
    if (v.currentTime >= outAt - 0.02 || v.currentTime < inAt) v.currentTime = inAt;
    void v.play();
  };
  const markIn = (at = t) => setIn(placeMark("in", at, inAt, outAt, length));
  const markOut = (at = t) => setOutMark(placeMark("out", at, inAt, outAt, length));

  // the playhead follows the picture smoothly while it plays, and stops at the end of the marked part
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const step = () => {
      const v = media.current;
      if (v) {
        if (v.currentTime >= outAt) {
          v.pause();
          v.currentTime = outAt;
        }
        setT(v.currentTime);
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, outAt]);

  // its keys come first while it is open, so the canvas and the timeline do not also take them
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName));
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "i") markIn();
      else if (k === "o") markOut();
      else if (e.key === " ") play();
      else if (e.key === "Escape") close();
      else if (e.key === "ArrowLeft") seek(t - (e.shiftKey ? 1 : FRAME));
      else if (e.key === "ArrowRight") seek(t + (e.shiftKey ? 1 : FRAME));
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  });

  const timeAt = (clientX: number) => {
    const r = bar.current?.getBoundingClientRect();
    return r && r.width ? ((clientX - r.left) / r.width) * length : 0;
  };
  /** Follow the pointer from a press on the bar or a mark until it lets go. */
  const follow = (e: React.PointerEvent, move: (at: number) => void) => {
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // a pointer the system does not know, as from a check tool: the moves still come to this element
    }
    move(timeAt(e.clientX));
    const onMove = (ev: PointerEvent) => move(timeAt(ev.clientX));
    const up = () => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };

  const drag = {
    draggable: length > 0,
    onDragStart: (e: React.DragEvent) => {
      const list = [partToPlace(s, inAt, outAt, length)];
      setDraggedFootage(list);
      e.dataTransfer.setData(CLIP_DRAG, JSON.stringify(list));
      e.dataTransfer.effectAllowed = "copy";
    },
    onDragEnd: () => setDraggedFootage([]),
  };
  const pct = (n: number) => `${length ? (n / length) * 100 : 0}%`;
  const loaded = (v: HTMLVideoElement | HTMLAudioElement) => Number.isFinite(v.duration) && v.duration > 0 && setLength(v.duration);
  const events = {
    onLoadedMetadata: (e: React.SyntheticEvent<HTMLVideoElement | HTMLAudioElement>) => loaded(e.currentTarget),
    onPlay: () => setPlaying(true),
    onPause: () => setPlaying(false),
    onSeeked: (e: React.SyntheticEvent<HTMLVideoElement | HTMLAudioElement>) => setT(e.currentTarget.currentTime),
  };

  return (
    <div className="source-view" data-name="source-view">
      <div className="source-top">
        <span className="source-name" title={s.src}>
          {s.name}
        </span>
        <button type="button" className="source-back" data-name="source-back" onClick={close} title="Back to your video (Esc)">
          <Icon name="back" size={14} /> Back to the video
        </button>
      </div>
      <div className="source-picture" {...drag} title="Drag to the timeline: only the marked part goes">
        {s.kind === "video" ? (
          <video ref={(v) => void (media.current = v)} src={fileUrl(s.src)} preload="auto" {...events} />
        ) : (
          <div className="source-sound">
            <Icon name="sound" size={40} />
            <audio ref={(v) => void (media.current = v)} src={fileUrl(s.src)} preload="auto" {...events} />
          </div>
        )}
      </div>
      <div className="source-bar" ref={bar} onPointerDown={(e) => follow(e, seek)} aria-label="Scrub the clip">
        <div className="source-part" style={{ left: pct(inAt), width: pct(outAt - inAt) }} />
        <div className="source-mark in" style={{ left: pct(inAt) }} aria-label="Start of the part" title="Start of the part (I). Drag to move it" onPointerDown={(e) => follow(e, (at) => setIn(placeMark("in", at, inAt, outAt, length)))} />
        <div className="source-mark out" style={{ left: pct(outAt) }} aria-label="End of the part" title="End of the part (O). Drag to move it" onPointerDown={(e) => follow(e, (at) => setOutMark(placeMark("out", at, inAt, outAt, length)))} />
        <div className="source-head" style={{ left: pct(t) }} />
      </div>
      <div className="source-controls">
        <button type="button" className="source-btn" data-name="source-play" onClick={play} title={playing ? "Pause (Space)" : "Play (Space)"} aria-label={playing ? "Pause" : "Play"}>
          <Icon name={playing ? "pause" : "play"} size={15} />
        </button>
        <span className="source-time" data-name="source-time">
          {sourceTime(t)} / {sourceTime(length)}
        </span>
        <button type="button" className="source-btn wide" data-name="source-in" onClick={() => markIn()} title="Mark where the part starts (I)">
          Mark start
        </button>
        <button type="button" className="source-btn wide" data-name="source-out" onClick={() => markOut()} title="Mark where the part ends (O)">
          Mark end
        </button>
        <span className="source-part-words" data-name="source-part">
          {marked ? `Part ${sourceTime(inAt)} to ${sourceTime(outAt)}, ${(outAt - inAt).toFixed(1)} s` : "The whole clip"}
        </span>
        <span className="source-drag" data-name="source-drag" {...drag}>
          Drag to the timeline
        </span>
      </div>
    </div>
  );
}
