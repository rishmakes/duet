import { useRef } from "react";

/** A whole angle from 0 to 359. */
export const wrapAngle = (deg: number) => ((Math.round(deg) % 360) + 360) % 360;

/**
 * The angle a point makes around a centre, the way Duet draws angles: 0 points right, 90 points down (#478).
 * With `snap`, it lands on the nearest 15 degrees.
 */
export function angleAt(cx: number, cy: number, x: number, y: number, snap = false) {
  const deg = (Math.atan2(y - cy, x - cx) * 180) / Math.PI;
  return wrapAngle(snap ? Math.round(deg / 15) * 15 : deg);
}

/**
 * A small round dial with a hand pointing the way an angle goes, so the direction is seen, not worked out
 * (#478). Drag it round (Shift for steps of 15), or use the arrow keys. It shows the change while dragged and
 * keeps it on let go. The one way Duet sets an angle: transitions and gradients alike.
 */
export default function AngleDial({
  value,
  onPreview,
  onCommit,
  name,
  moved,
}: {
  value: number;
  onPreview: (deg: number) => void;
  onCommit: (deg: number) => void;
  name: string;
  moved?: boolean;
}) {
  const last = useRef(value);
  const dragging = useRef(false);
  const a = (value * Math.PI) / 180;
  const move = (e: React.PointerEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const [cx, cy] = [r.left + r.width / 2, r.top + r.height / 2];
    // right on the middle there is no direction: the hand stays where it is
    if (Math.hypot(e.clientX - cx, e.clientY - cy) < 3) return;
    last.current = angleAt(cx, cy, e.clientX, e.clientY, e.shiftKey);
    onPreview(last.current);
  };
  return (
    <button
      type="button"
      className={`angle-dial ${moved ? "moved" : ""}`}
      data-name={name}
      role="slider"
      aria-valuemin={0}
      aria-valuemax={359}
      aria-valuenow={value}
      title="Drag round to point it. Shift for steps of 15"
      onPointerDown={(e) => {
        dragging.current = true;
        last.current = value;
        // the drag keeps going outside the dial; a pointer the page does not know (a check) still drags
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* nothing to hold on to */
        }
        move(e);
      }}
      onPointerMove={(e) => dragging.current && move(e)}
      onPointerUp={() => {
        if (!dragging.current) return;
        dragging.current = false;
        onCommit(last.current);
      }}
      onKeyDown={(e) => {
        const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
        if (!by) return;
        e.preventDefault();
        onCommit(wrapAngle(value + by * (e.shiftKey ? 15 : 1)));
      }}
    >
      {/* drawn like a slider bent into a ring: the same track, and the same knob where the angle points */}
      <svg viewBox="-20 -20 40 40" width="40" height="40" aria-hidden="true">
        <circle className="angle-dial-track" r="14" />
        <line className="angle-dial-hand" x1="0" y1="0" x2={Math.cos(a) * 14} y2={Math.sin(a) * 14} />
        <circle className="angle-dial-knob" cx={Math.cos(a) * 14} cy={Math.sin(a) * 14} r="5" />
      </svg>
    </button>
  );
}
