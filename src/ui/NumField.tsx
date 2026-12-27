import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { dispatch, dragBase, dragCancel, dragPreview, workDoc } from "../state/store";
import type { El, Moving } from "../document/types";
import { restOf } from "../document/types";
import { MOST_COPIES } from "../document/repeat";
import { captionMates } from "../document/captions";
import { keyWords } from "./shortcuts";

/** A number to type, or to drag: its label sideways, its box up and down. Shared by the right panel and the timeline. */
export function NumField({
  label,
  value,
  onCommit,
  onDrag,
  min,
  max,
  mark,
  diamond = true,
  unit,
}: {
  label: string;
  value: number | "";
  onCommit: (n: number) => void;
  onDrag?: (n: number) => void;
  min?: number;
  max?: number;
  /** In Motion, a property that can change over time shows its keyframe diamond and its colour. */
  mark?: KeyMark;
  /** False when the diamond sits on the row instead, shared with the field beside it. Option click on the label still keys this one alone. */
  diamond?: boolean;
  /** What the number counts, shown after it, like "s" for seconds (#128). */
  unit?: string;
}) {
  const [text, setText] = useState(String(value));
  const [dragging, setDragging] = useState<"x" | "y" | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    axis: "x" | "y";
    startX: number;
    startY: number;
    startVal: number;
    hasDragged: boolean;
    currentVal: number;
    target: HTMLElement;
  } | null>(null);

  useEffect(() => {
    if (!dragRef.current?.hasDragged) setText(String(value));
  }, [value]);

  const commit = () => {
    if (dragRef.current?.hasDragged) return;
    const n = parseFloat(text);
    if (Number.isFinite(n)) {
      let clamped = n;
      if (min !== undefined) clamped = Math.max(min, clamped);
      if (max !== undefined) clamped = Math.min(max, clamped);
      if (clamped !== value) onCommit(clamped);
      setText(String(clamped));
    } else {
      setText(String(value));
    }
  };

  const startDrag = (e: React.PointerEvent<HTMLElement>, axis: "x" | "y") => {
    if (e.button !== 0) return;
    if (axis === "x" && e.altKey && mark && !diamond) {
      e.preventDefault();
      mark.toggle();
      return;
    }
    if (axis === "x") {
      e.preventDefault();
    }
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);

    const parsed = parseFloat(text);
    const startVal = typeof value === "number" ? value : Number.isFinite(parsed) ? parsed : 0;

    dragRef.current = {
      pointerId: e.pointerId,
      axis,
      startX: e.clientX,
      startY: e.clientY,
      startVal,
      hasDragged: false,
      currentVal: startVal,
      target,
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;

    const dx = e.clientX - d.startX;
    const dy = d.startY - e.clientY;
    const dist = d.axis === "x" ? Math.abs(dx) : Math.abs(e.clientY - d.startY);

    if (!d.hasDragged) {
      if (dist < 3) return;
      d.hasDragged = true;
      setDragging(d.axis);
      if (d.axis === "y") {
        d.target.style.cursor = "ns-resize";
        window.getSelection()?.removeAllRanges();
      }
    }

    e.preventDefault();
    const rawDelta = d.axis === "x" ? dx : dy;
    const multiplier = e.shiftKey ? 10 : 1;
    let next = d.startVal + rawDelta * multiplier;
    if (min !== undefined) next = Math.max(min, next);
    if (max !== undefined) next = Math.min(max, next);
    const rounded = Math.round(next * 100) / 100;

    d.currentVal = rounded;
    setText(String(rounded));
    onDrag?.(rounded);
  };

  const endDrag = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;

    try {
      d.target.releasePointerCapture(e.pointerId);
    } catch {}

    if (d.axis === "y") {
      d.target.style.cursor = "";
    }
    setDragging(null);
    const hadDragged = d.hasDragged;
    const finalVal = d.currentVal;
    dragRef.current = null;

    if (hadDragged) {
      dragCancel();
      onCommit(finalVal);
      if (d.axis === "y") {
        (d.target as HTMLInputElement).blur();
        window.getSelection()?.removeAllRanges();
      }
    }
  };

  const cancelDrag = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;

    try {
      d.target.releasePointerCapture(e.pointerId);
    } catch {}

    if (d.axis === "y") {
      d.target.style.cursor = "";
    }
    setDragging(null);
    const hadDragged = d.hasDragged;
    dragRef.current = null;

    if (hadDragged) {
      dragCancel();
      setText(String(value));
    }
  };

  return (
    <label className={`f${mark ? ` moves-${mark.state}` : ""}`}>
      <span
        className="num-label"
        title={mark && !diamond ? `${keyWords("Option")} click to key ${label} on its own` : undefined}
        onPointerDown={(e) => startDrag(e, "x")}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={cancelDrag}
      >
        {label}
      </span>
      <input
        value={text}
        className={dragging === "y" ? "dragging-ns" : ""}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onPointerDown={(e) => startDrag(e, "y")}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={cancelDrag}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setText(String(value));
            e.currentTarget.blur();
          }
        }}
      />
      {unit && <small className="num-unit">{unit}</small>}
      {mark && diamond && <KeyDiamond mark={mark} />}
    </label>
  );
}

/** The keyframe at the playhead: empty when there is none, filled when there is one. A click adds or takes it away. */
export function KeyDiamond({ mark }: { mark: KeyMark }) {
  return (
    <button
      type="button"
      className={`key-here moves-${mark.state}`}
      data-name={`key-${mark.name}`}
      title={mark.state === "here" ? `Take away the ${mark.name} keyframe here` : `Add ${/^[aeiou]/i.test(mark.name) ? "an" : "a"} ${mark.name} keyframe here`}
      onClick={(e) => {
        e.preventDefault();
        mark.toggle();
      }}
    >
      <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
        <path d="M6 1 11 6 6 11 1 6Z" fill={mark.state === "here" ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

/** Whether a property changes over time: not at all, yes but with no keyframe at the playhead, or with one here. */
export interface KeyMark {
  name: string;
  state: "none" | "animated" | "here";
  toggle: () => void;
}

export const KEY_NAMES: Record<Moving, string> = { x: "X", y: "Y", width: "width", height: "height", rotation: "rotation", opacity: "opacity", anchorX: "anchor point", anchorY: "anchor point", scaleX: "scale", scaleY: "scale", volume: "volume", trimStart: "trim start", trimEnd: "trim end", trimOffset: "trim offset", repeat: "copies", repeatX: "copies X", repeatY: "copies Y", repeatTurn: "copies turn", repeatScale: "copies scale", repeatFade: "copies fade" };

/**
 * The keyframe mark for some properties of one thing at the playhead. Position and size key both of their
 * numbers together, as people nearly always want. The diamond adds or takes away the keyframe.
 */
export function keyMark(el: El, props: Moving[], t: number, name = KEY_NAMES[props[0]]): KeyMark {
  const here = props.some((p) => el.keys[p]?.some((k) => Math.abs(k.t - t) < 0.004));
  const moving = props.some((p) => el.keys[p]?.length);
  return {
    name,
    state: here ? "here" : moving ? "animated" : "none",
    toggle: () => dispatch(here ? "remove_key" : "key_now", { ids: [el.id], props, t }),
  };
}

/** The properties a designer sets by number and keys in Motion, beside each one in the right panel and the timeline. */
export type FieldProp = Exclude<Moving, "volume">;

/** The number a field shows: opacity in percent, the anchor point in pixels from the box's corner, the rest to two places. */
/** Whether Scale's X and Y change together: the chain beside it, on unless turned off, shared by the panel and the timeline. */
let linked = true;
const linkWatchers = new Set<() => void>();
export const scaleLinked = () => linked;
export function setScaleLinked(on: boolean) {
  linked = on;
  linkWatchers.forEach((w) => w());
}
export const useScaleLinked = () =>
  useSyncExternalStore(
    (w) => {
      linkWatchers.add(w);
      return () => linkWatchers.delete(w);
    },
    scaleLinked,
  );

/** The chain that links Scale's X and Y. */
export function ScaleChain() {
  const on = useScaleLinked();
  return (
    <button className={`scale-chain${on ? " on" : ""}`} title={on ? "X and Y change together. Click to change them apart" : "X and Y change apart. Click to change them together"} aria-pressed={on} onClick={() => setScaleLinked(!on)}>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
        <path d="M5 3.5 6.2 2.3a2.2 2.2 0 0 1 3.1 3.1L8.1 6.6" />
        <path d="M7 8.5 5.8 9.7a2.2 2.2 0 0 1-3.1-3.1L3.9 5.4" />
        {on && <path d="M4.6 7.4 7.4 4.6" />}
      </svg>
    </button>
  );
}

export function fieldValue(el: El, prop: FieldProp): number {
  if (prop === "opacity") return Math.round(el.opacity * 100);
  if (prop === "anchorX") return Math.round((el.anchorX ?? 0.5) * el.width * 100) / 100;
  if (prop === "anchorY") return Math.round((el.anchorY ?? 0.5) * el.height * 100) / 100;
  return Math.round(restOf(el, prop) * 100) / 100;
}

/**
 * Set one of those properties from a field, the same way from the right panel and the timeline. In Motion the
 * store keys it at the playhead. With drag, only shows it while the number is being dragged.
 */
export function setField(ids: string[], el: El, prop: FieldProp, n: number, drag = false) {
  // moves and sizes are worked out from the thing as it was before the drag, so each step of a drag shows at once
  const base = dragBase().elements[el.id] ?? el;
  if (prop === "x" || prop === "y") {
    const args = { ids, dx: prop === "x" ? n - base.x : 0, dy: prop === "y" ? n - base.y : 0 };
    if (drag) dragPreview("move_elements", args);
    else dispatch("move_elements", args);
    return;
  }
  if (prop === "width" || prop === "height") {
    const args = { id: el.id, x: base.x, y: base.y, width: prop === "width" ? n : base.width, height: prop === "height" ? n : base.height };
    if (drag) dragPreview("resize_element", args);
    else dispatch("resize_element", args);
    return;
  }
  if (prop === "scaleX" || prop === "scaleY") {
    // with the chain on, the other way keeps its share, as in After Effects
    const was = prop === "scaleX" ? base.scaleX ?? 100 : base.scaleY ?? 100;
    const other = prop === "scaleX" ? base.scaleY ?? 100 : base.scaleX ?? 100;
    const linked = scaleLinked() ? (was ? (other * n) / was : n) : other;
    const props = prop === "scaleX" ? { scaleX: n, scaleY: linked } : { scaleX: linked, scaleY: n };
    if (drag) dragPreview("set_props", { ids, props });
    else dispatch("set_props", { ids, props, label: "Scale" });
    return;
  }
  if (prop === "anchorX" || prop === "anchorY") {
    const at = prop === "anchorX" ? { x: n / el.width } : { y: n / el.height };
    if (drag) dragPreview("set_anchor", { ids, ...at });
    else dispatch("set_anchor", { ids, ...at });
    return;
  }
  // Trim's ends and Copies' fade are percent of a whole; Copies' count is whole, 1 to 200
  const within = (lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
  const value = prop === "trimStart" || prop === "trimEnd" || prop === "repeatFade" ? within(0, 100) : prop === "repeat" ? Math.round(within(1, MOST_COPIES)) : n;
  const props = prop === "opacity" ? { opacity: within(0, 100) / 100 } : { [prop]: value };
  const all = captionMates(workDoc(), ids, props);
  const label = prop === "opacity" ? "Change opacity" : prop === "rotation" ? "Rotate" : prop.startsWith("trim") ? "Change trim" : "Change copies";
  if (drag) dragPreview("set_props", { ids: all, props });
  else dispatch("set_props", { ids: all, props, label });
}
