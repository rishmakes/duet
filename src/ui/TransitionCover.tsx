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
  useEffect(() => {
    // the whole tile or row it sits in is what the pointer goes over, not only the picture
    const host = cover.current?.parentElement;
    const face = cover.current;
    if (!host || !face) return;
    // the clip is made the first time the pointer arrives, so showing a folder of tiles opens no video players:
    // picking Transitions opened all 28 at once and felt slow, as the creator noticed (#529)
    let video: HTMLVideoElement | null = null;
    const enter = () => {
      if (!video) {
        video = Object.assign(document.createElement("video"), { src: `/transitions/${kind}.mp4`, muted: true, loop: true, playsInline: true });
        face.insertBefore(video, face.querySelector(".t-icon"));
      }
      face.classList.add("playing");
      void video.play().catch(() => undefined);
    };
    const leave = () => {
      face.classList.remove("playing");
      if (!video) return;
      video.pause();
      video.currentTime = 0;
    };
    host.addEventListener("pointerenter", enter);
    host.addEventListener("pointerleave", leave);
    return () => {
      leave();
      video?.remove();
      host.removeEventListener("pointerenter", enter);
      host.removeEventListener("pointerleave", leave);
    };
  }, [kind]);
  return (
    <span ref={cover} className={`t-cover ${className}`} aria-hidden="true">
      <img className="t-still" src={`/transitions/posters/${kind}.jpg`} alt="" draggable={false} />
      <img className="t-icon" src={`/transitions/icons/${kind}.svg`} alt="" draggable={false} />
    </span>
  );
}
