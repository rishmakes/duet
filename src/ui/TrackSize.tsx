import { useRef, type PointerEvent as Press } from "react";
import { TRACK_SIZES, clampTrackSize, nextTrackSize, setLayout, useLayout } from "./layout";

/**
 * All the tracks at once, taller or thinner: a small picture of them, in the corner over their names, that is pulled like
 * the tracks themselves. Its bars are as thick as the tracks are tall. A click goes to the next size (#399).
 */
export default function TrackSize() {
  const size = useLayout((d) => d.trackSize);
  const pulled = useRef(false);
  const pull = (e: Press) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    pulled.current = false;
    const [fromY, from] = [e.clientY, size];
    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientY - fromY) > 3) pulled.current = true;
      // the same pull makes them twice as tall, or half, wherever it starts
      if (pulled.current) setLayout({ trackSize: clampTrackSize(from * 2 ** ((ev.clientY - fromY) / 60)) });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  // from a hair to touching its neighbour
  const [least, most] = [TRACK_SIZES[0], TRACK_SIZES[TRACK_SIZES.length - 1]];
  const thick = 1.25 + 3.1 * Math.min(1, Math.max(0, Math.log(size / least) / Math.log(most / least)));
  return (
    <button
      className="track-size"
      data-name="track-size"
      title="Pull down for taller tracks, up for thinner ones. Click for the next size"
      aria-label="Height of all tracks"
      onPointerDown={pull}
      onClick={() => !pulled.current && setLayout({ trackSize: nextTrackSize(size) })}
    >
      <svg width="18" height="16" viewBox="0 0 18 16" aria-hidden>
        {[2.75, 8, 13.25].map((mid, i) => (
          <rect key={mid} className={i === 2 ? "sound" : ""} x={[1, 4, 2][i]} width={[12, 13, 15][i]} y={mid - thick / 2} height={thick} rx={Math.min(1.5, thick / 2)} />
        ))}
      </svg>
    </button>
  );
}
