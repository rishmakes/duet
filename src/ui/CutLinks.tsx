import { Fragment } from "react";
import { CUT_MOVE_NAMES, moveLength, moveSpan, showsBoth } from "../document/moves";
import type { Seam } from "../document/moves";
import type { El } from "../document/types";
import { pickCut, usePickedCut } from "./pickedCut";
import { toggleCutMenu, useCutMenu } from "./CutMenu";

/**
 * Half of a transition's mark, drawn as Rish drew it (#238): flat on the cut with softly rounded corners, a
 * rounded square on the outer side, and an arrow with rounded corners pointing at the cut. Drawn four times
 * bigger than it shows; this one faces left, and the clip going out turns it to face right.
 */
function HalfMark() {
  return (
    <svg viewBox="0 0 36 56" aria-hidden="true">
      <path className="half-body" d="M0 8V48Q0 56 8 56C29.84 56 36 49.84 36 28C36 6.16 29.84 0 8 0Q0 0 0 8Z" />
      <path d="M21.46 19.59L10.54 26.41Q8 28 10.54 29.59L21.46 36.41Q24 38 24 35V21Q24 18 21.46 19.59Z" fill="currentColor" />
    </svg>
  );
}

/** How far the faded footage past a cut tucks under the end of its clip, in pixels, so it reads as the clip carrying on. */
const TUCK = 6;

/**
 * The transitions in Motion, drawn in one layer's lane. In Motion each clip is its own layer, so the two clips
 * of a cut can be layers apart. Half of the transition's mark sits at the end of the clip going out, half at
 * the start of the clip coming in, and dots join them through the layers between. A soft band shows how long
 * it lasts, and a dissolve shows the footage it uses past each end of the cut.
 *
 * `under` draws what goes behind the bars (the band, the footage past the cut), `over` the halves and the dots.
 * `rowOf` gives the layer each clip is on; `ri` is this lane's.
 */
export default function CutLinks({
  seams,
  rowOf,
  ri,
  scene,
  pps,
  layer,
}: {
  seams: Seam[];
  rowOf: Map<string, number>;
  ri: number;
  scene: El;
  pps: number;
  layer: "under" | "over";
}) {
  const picked = usePickedCut();
  const menu = useCutMenu();
  return (
    <>
      {seams.map(({ a, b, at }) => {
        const move = b.cutIn;
        const ra = rowOf.get(a.id);
        const rb = rowOf.get(b.id);
        if (!move || ra === undefined || rb === undefined) return null;
        const top = Math.min(ra, rb);
        const bottom = Math.max(ra, rb);
        if (ri < top || ri > bottom) return null;
        const x = at * pps;
        const { from, to } = moveSpan(move, a, b, at, scene);
        if (layer === "under") {
          return (
            <Fragment key={b.id}>
              <i className={`cut-glow ${ri === top ? "first" : ""} ${ri === bottom ? "last" : ""}`} style={{ left: from * pps, width: (to - from) * pps }} />
              {showsBoth(move.kind) && ri === ra && <i className="cut-reach" style={{ left: x - TUCK, width: (to - at) * pps + TUCK }} />}
              {showsBoth(move.kind) && ri === rb && <i className="cut-reach" style={{ left: from * pps, width: (at - from) * pps + TUCK }} />}
            </Fragment>
          );
        }
        const len = Math.round(moveLength(move, a, b, scene) * 100) / 100;
        const half = (side: "out" | "in") => (
          <button
            className={`cut-half ${side} ${move.kind} ${picked === b.id ? "picked" : ""} ${menu === b.id ? "open" : ""}`}
            data-name={`cut-half-${side}-${b.name}`}
            style={{ left: x }}
            title={`${CUT_MOVE_NAMES[move.kind]}, ${len} s, ${side === "out" ? `into ${b.name}` : `from ${a.name}`}. Click to change or remove it`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              pickCut(b.id);
              toggleCutMenu(b.id, e.currentTarget);
            }}
          >
            <HalfMark />
          </button>
        );
        // the dots leave each half towards the other clip, and cross the layers between whole
        const dots = top === bottom ? "" : ri === top ? "down" : ri === bottom ? "up" : "through";
        return (
          <Fragment key={b.id}>
            {dots && <i className={`cut-link ${dots}`} style={{ left: x }} />}
            {ri === ra && half("out")}
            {ri === rb && half("in")}
          </Fragment>
        );
      })}
    </>
  );
}
