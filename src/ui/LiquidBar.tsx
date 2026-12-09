import { useEffect, useRef } from "react";

/**
 * The fill moves with CSS transitions, not a timer each frame: a window behind other windows gets no frames,
 * and a bar driven by them stood still at 0 while the export ran. Only the edge's sway uses frames, and if
 * it stops there, the bar still shows the right amount.
 */

/** The edge at time t (seconds): one soft S-curve, two slow waves mixed, about 3px each way, as in the mockup. */
export function edgePath(t: number): string {
  const points: string[] = [];
  for (let y = 0; y <= 32; y++) {
    const x = 7 + 2.2 * Math.sin((2 * Math.PI * y) / 40 + t * 2.4) + 1.0 * Math.sin((2 * Math.PI * y) / 22 - t * 1.7);
    points.push(`${x.toFixed(2)} ${y}`);
  }
  return `M0 0 L${points.join(" L")} L0 32Z`;
}

/** Sways the edge while it is on screen; still for people who asked for less motion. */
function useSway(path: React.RefObject<SVGPathElement | null>, on: boolean) {
  useEffect(() => {
    if (!on || !path.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      path.current?.setAttribute("d", edgePath((now - start) / 1000));
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [on, path]);
}

/**
 * Duet's one progress bar: violet liquid fills a dark pill. The fill glides to each new value (styles.css) and
 * its edge sways like liquid; at the end the edge is gone and the pill is full. What it says sits on top, given
 * as children, drawn white wherever the liquid is under it.
 */
/** How tall the bar is (styles.css .liquid): the liquid is never narrower than this once it has started. */
const CAP = 32;

export default function LiquidBar({ done, name, children }: { done: number; name: string; children: React.ReactNode }) {
  const p = Math.max(0, Math.min(1, done));
  const full = p >= 0.999;
  const edge = !full && p > 0;
  const path = useRef<SVGPathElement>(null);
  useSway(path, edge);
  // the liquid starts as a round cap as wide as the bar is tall, the same size as its glow: a few pixels of
  // fill inside a full round glow looked like a dark blob at the start (#494)
  const reach = `max(${CAP}px, ${p * 100}%)`;
  return (
    // a span, not a div: menus style every div inside them as a row to click
    <span className="liquid" data-name={name} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(done * 100)}>
      <span className="liquid-halo" style={{ width: reach, opacity: p > 0 ? 1 : 0 }} />
      <span className="liquid-clip">
        <span className="liquid-fill" style={{ width: full ? "100%" : p > 0 ? `calc(${reach} - 3px)` : 0 }} />
        {edge && (
          <svg className="liquid-edge" style={{ left: reach }} viewBox="0 0 14 32" preserveAspectRatio="none" aria-hidden="true">
            <path ref={path} d={edgePath(0)} fill="currentColor" />
          </svg>
        )}
      </span>
      <span className="liquid-words">{children}</span>
      <span className="liquid-words over" aria-hidden="true" style={{ clipPath: p > 0 ? `inset(0 calc(100% - ${reach}) 0 0)` : "inset(0 100% 0 0)" }}>
        {children}
      </span>
    </span>
  );
}
