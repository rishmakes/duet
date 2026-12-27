import { useEffect, useRef } from "react";
import type { CutMoveKind } from "../document/types";

/**
 * A transition's cover, the same in the Library and in the menu on a cut (#476). At rest: Amit's photo with the
 * transition's big faded icon. The photo is a still picture, so it shows as fast as the icon when tiles change;
 * it used to be the clip's first frame, which waited for every clip to open (#529). With the pointer on the tile it sits in: the real transition, made by Duet
 * itself, plays at once and loops while the icon fades away (Rish: "no delay, hover immediate"). Pointer gone: it stops and the icon comes back.
 * The clips, stills and icons are files in public/transitions/, so they cost nothing until shown.
 */
export default function TransitionCover({ kind, className = "" }: { kind: CutMoveKind; className?: string }) {
  const cover = useRef<HTMLSpanElement>(null);
  const clip = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    // the whole tile or row it sits in is what the pointer goes over, not only the picture
    const host = cover.current?.parentElement;
    const video = clip.current;
    if (!host || !video) return;
    const enter = () => {
      cover.current?.classList.add("playing");
      void video.play().catch(() => undefined);
    };
    const leave = () => {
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
      <img className="t-still" src={`/transitions/posters/${kind}.jpg`} alt="" draggable={false} />
      <video ref={clip} src={`/transitions/${kind}.mp4`} muted loop playsInline preload="auto" />
      <img className="t-icon" src={`/transitions/icons/${kind}.svg`} alt="" draggable={false} />
    </span>
  );
}
