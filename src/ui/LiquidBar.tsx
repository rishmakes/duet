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
export default function LiquidBar({ done, name, children }: { done: number; name: string; children: React.ReactNode }) {
  const p = Math.max(0, Math.min(1, done));
  const full = p >= 0.999;
  const edge = !full && p > 0;
  const path = useRef<SVGPathElement>(null);
  useSway(path, edge);
  return (
    // a span, not a div: menus style every div inside them as a row to click
    <span className="liquid" data-name={name} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(done * 100)}>
      <span className="liquid-halo" style={{ width: `${p * 100}%`, opacity: p > 0 ? 1 : 0 }} />
      <span className="liquid-clip">
        {/* the liquid and its edge move as one: the edge rides on the body's right side, so they never part (#494) */}
        <span className="liquid-body" style={{ width: full ? "100%" : `${p * 100}%`, opacity: p > 0 ? 1 : 0 }}>
          <span className={`liquid-fill${full ? " full" : ""}`} />
          {edge && (
            <svg className="liquid-edge" viewBox="0 0 14 32" preserveAspectRatio="none" aria-hidden="true">
              <path ref={path} d={edgePath(0)} fill="currentColor" />
            </svg>
          )}
        </span>
      </span>
      <span className="liquid-words">{children}</span>
      <span className="liquid-words over" aria-hidden="true" style={{ clipPath: `inset(0 ${100 - p * 100}% 0 0)` }}>
        {children}
      </span>
    </span>
  );
}
