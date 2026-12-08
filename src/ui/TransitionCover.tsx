import { useEffect, useRef } from "react";
import type { CutMoveKind } from "../document/types";

/** How long the icon takes to fade before the transition plays, as in the approved covers (#476). */
const ICON_FADE_MS = 300;

/**
 * A transition's cover, the same in Assets and in the menu on a cut (#476). At rest: Amit's photo with the
 * transition's big faded icon. With the pointer on the tile it sits in: the icon fades, then the real
 * transition, made by Duet itself, loops. Pointer gone: it stops and the icon comes back.
 * The clips and icons are files in public/transitions/, so they cost nothing until shown.
 */
export default function TransitionCover({ kind, className = "" }: { kind: CutMoveKind; className?: string }) {
  const cover = useRef<HTMLSpanElement>(null);
  const clip = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    // the whole tile or row it sits in is what the pointer goes over, not only the picture
    const host = cover.current?.parentElement;
    const video = clip.current;
    if (!host || !video) return;
    let wait = 0;
    const enter = () => {
      cover.current?.classList.add("playing");
      wait = window.setTimeout(() => void video.play().catch(() => undefined), ICON_FADE_MS);
    };
    const leave = () => {
      clearTimeout(wait);
      cover.current?.classList.remove("playing");
      video.pause();
      video.currentTime = 0;
    };
    host.addEventListener("pointerenter", enter);
    host.addEventListener("pointerleave", leave);
    return () => {
      leave();
      host.removeEventListener("pointerenter", enter);
      host.removeEventListener("pointerleave", leave);
    };
  }, []);
  return (
    <span ref={cover} className={`t-cover ${className}`} aria-hidden="true">
      {/* "#t=0.001" makes the Mac's web view show the first frame while it waits */}
      <video ref={clip} src={`/transitions/${kind}.mp4#t=0.001`} muted loop playsInline preload="auto" />
      <img src={`/transitions/icons/${kind}.svg`} alt="" draggable={false} />
    </span>
  );
}
