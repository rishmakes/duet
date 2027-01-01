import { useLayoutEffect, useRef, type CSSProperties, type PointerEvent as Press, type ReactNode } from "react";

/**
 * One of the two parts of Edit's timeline, pictures or sound, which goes up and down by itself (#399). Sideways the two go together
 * with the ruler, by the timeline's own scroll. A scroll box of the browser's in there would take the names along with it, so
 * up and down is done here: the part cuts off what does not fit, and its rows are moved.
 */
const tops = new WeakMap<Element, number>();

/** The part something on the timeline is in. None in Motion, which is one list. */
export const partOf = (n: Element | null | undefined) => n?.closest<HTMLElement>(".time-part") ?? null;

/** How far down a part has been scrolled, in pixels. */
export const partTop = (part: Element | null) => (part && tops.get(part)) ?? 0;

/** Scroll a part to a place, never past its first or last row. It tells who listens, as a scroll box does. */
export function scrollPart(part: HTMLElement, to: number) {
  const rows = part.firstElementChild as HTMLElement;
  const [room, all] = [part.clientHeight, rows.offsetHeight];
  const top = Math.round(Math.max(0, Math.min(all - room, to)));
  part.toggleAttribute("data-scrolls", all > room + 1);
  part.style.setProperty("--bar-top", `${(top / Math.max(1, all)) * room}px`);
  part.style.setProperty("--bar-h", `${(room / Math.max(1, all)) * room}px`);
  if (top === partTop(part)) return;
  tops.set(part, top);
  rows.style.transform = top ? `translateY(${-top}px)` : "";
  part.dispatchEvent(new Event("scroll"));
}

/** Scroll a row's part just far enough to show it. */
export function showRow(row: HTMLElement) {
  const part = partOf(row);
  if (!part) return;
  const [p, r] = [part.getBoundingClientRect(), row.getBoundingClientRect()];
  if (r.top < p.top) scrollPart(part, partTop(part) - (p.top - r.top));
  else if (r.bottom > p.bottom) scrollPart(part, partTop(part) + Math.min(r.bottom - p.bottom, r.top - p.top));
}

/** Where a thing on the timeline shows, without what its part cuts off. Null when nothing of it shows. */
export function shownBox(n: HTMLElement): { left: number; right: number; top: number; bottom: number } | null {
  const { left, right, top, bottom } = n.getBoundingClientRect();
  const p = partOf(n)?.getBoundingClientRect();
  const box = { left, right, top: Math.max(top, p?.top ?? top), bottom: Math.min(bottom, p?.bottom ?? bottom) };
  return box.bottom > box.top ? box : null;
}

export function TimePart({ name, style, children }: { name: "picture" | "sound"; style?: CSSProperties; children: ReactNode }) {
  const part = useRef<HTMLDivElement>(null);
  // with more room, or fewer rows, it never stays scrolled past the end
  useLayoutEffect(() => {
    const box = part.current!;
    const see = new ResizeObserver(() => scrollPart(box, partTop(box)));
    see.observe(box);
    see.observe(box.firstElementChild!);
    return () => see.disconnect();
  }, []);
  const pull = (e: Press) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const box = part.current!;
    const [y, from, per] = [e.clientY, partTop(box), (box.firstElementChild as HTMLElement).offsetHeight / Math.max(1, box.clientHeight)];
    const move = (ev: PointerEvent) => scrollPart(box, from + (ev.clientY - y) * per);
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  return (
    <div className="time-part" data-part={name} ref={part} style={style}>
      <div className="time-part-in">
        {/* the room that is left is on the far side of the line between the parts, so a track pulled taller grows into it */}
        {name === "sound" && children}
        <div className="time-row time-fill">
          <span className="time-name" />
        </div>
        {name === "picture" && children}
      </div>
      <i className="time-part-bar" data-name={`scroll-${name}`} onPointerDown={pull} />
    </div>
  );
}
