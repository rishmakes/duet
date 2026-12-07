import { CUT_CONTROLS, CUT_GROUPS, NUMBER_KEYS, CUT_MOVE_MAX, CUT_MOVE_MIN, CUT_MOVE_NAMES, CUT_MOVE_SECONDS, allControls, clipBefore, colorOf, controlOf, controlsMoved, cutsIn, dirOf, holdsStill, moveLength, usualSeconds } from "../document/moves";
import type { CutRange, NumberKey } from "../document/moves";
import type { CutMoveKind, Doc, El } from "../document/types";
import { currentDoc, dispatch, dragCancel, dragPreview } from "../state/store";
import { clipLength } from "../video/clips";
import AngleDial from "./AngleDial";
import { ColorField } from "./ColorPicker";
import Icon from "./Icons";
import { pickCut } from "./pickedCut";

type Slid = "seconds" | NumberKey;

/**
 * Whether a value let go of on a transition's slider differs from the one kept in the file (#462). While
 * dragging, the panel already shows the new value, so it is compared with what is kept, not with what is shown.
 */
export const controlChanged = (kept: Doc, id: string, key: Slid, v: number) => {
  const move = kept.elements[id]?.cutIn;
  const was = !move ? CUT_MOVE_SECONDS : key === "seconds" ? move.seconds || CUT_MOVE_SECONDS : controlOf(move, key);
  return Math.abs(v - was) > 0.001;
};

const shown = (v: number, unit: CutRange["unit"] | "s") =>
  unit === "%" ? `${Math.round(v * 100)}%` : unit === "s" ? `${Math.round(v * 100) / 100} s` : unit === "°" ? `${Math.round(v)}°` : unit === "/s" ? `${v}/s` : `${v}`;

/**
 * One slider of the transition at a cut: its Length or one of its controls. It shows the change live while
 * dragged and keeps it as one step on let go. The one slider all transition settings use.
 */
function TransitionSlider({ el, at, range }: { el: El; at: Slid; range: Pick<CutRange, "name" | "min" | "max" | "step" | "usual" | "hint"> & { unit: CutRange["unit"] | "s" } }) {
  const move = el.cutIn!;
  const value = at === "seconds" ? move.seconds || CUT_MOVE_SECONDS : controlOf(move, at);
  const args = (v: number) => ({ ids: [el.id], kind: move.kind, [at]: v });
  const live = (v: number) => dragPreview("set_transition", args(v));
  const done = (v: number) => {
    dragCancel();
    if (controlChanged(currentDoc(), el.id, at, v)) dispatch("set_transition", args(v));
  };
  const moved = Math.abs(value - range.usual) > 0.001;
  return (
    <div className={`grade-row unit ${moved ? "moved" : ""}`} title={range.hint}>
      <span className="grade-name" title={`${range.hint}. Double click for the usual`} onDoubleClick={() => done(range.usual)}>
        {range.name}
      </span>
      {range.unit === "°" ? (
        // a dial is small: its number sits right beside it, not across the row
        <div className="angle-row">
          <AngleDial name={`transition-${at}`} value={value} moved={moved} onPreview={live} onCommit={done} />
          <span className="grade-num">{shown(value, range.unit)}</span>
        </div>
      ) : (
        <>
          <input
            type="range"
            data-name={at === "seconds" ? "transition-length" : `transition-${at}`}
            min={range.min}
            max={range.max}
            step={range.step}
            value={value}
            onInput={(e) => live(parseFloat(e.currentTarget.value))}
            onChange={(e) => live(parseFloat(e.currentTarget.value))}
            onPointerUp={(e) => done(parseFloat(e.currentTarget.value))}
            onKeyUp={(e) => done(parseFloat(e.currentTarget.value))}
          />
          <span className="grade-num">{shown(value, range.unit)}</span>
        </>
      )}
    </div>
  );
}

/**
 * How long the transition at a cut lasts. One piece, used by the Transition section in Properties and by the
 * menu of the cut on the timeline, so the two always behave the same. The menu shows only this (Rish, 7 Dec).
 */
export function TransitionLength({ el }: { el: El }) {
  if (!el.cutIn) return null;
  return <TransitionSlider el={el} at="seconds" range={{ name: "Length", min: CUT_MOVE_MIN, max: CUT_MOVE_MAX, step: 0.05, usual: usualSeconds(el.cutIn.kind), unit: "s", hint: "How long it lasts, half before the cut and half after" }} />;
}

/** The settings of the transition at a cut in Properties: its Length, then only the controls its kind has (`CUT_CONTROLS`). */
function TransitionControls({ el }: { el: El }) {
  const move = el.cutIn;
  if (!move) return null;
  const c = CUT_CONTROLS[move.kind] ?? {};
  const put = (asked: Record<string, unknown>) => dispatch("set_transition", { ids: [el.id], kind: move.kind, ...asked });
  const way = dirOf(move);
  return (
    <>
      <TransitionLength el={el} />
      {c.dir && (
        <div className={`grade-row ${way !== c.dir[0][0] ? "moved" : ""}`}>
          <span className="grade-name">Direction</span>
          <div className="transition-ways" data-name="transition-dir">
            {c.dir.map(([d, sign, name]) => (
              <button key={d} type="button" className={`align-btn ${way === d ? "on" : ""}`} data-name={`transition-dir-${d}`} title={name} onClick={() => put({ dir: d })}>
                {sign}
              </button>
            ))}
          </div>
        </div>
      )}
      {c.flip && (
        <div className={`grade-row ${move.flip ? "moved" : ""}`}>
          <span className="grade-name">{c.flip.name}</span>
          <div className="transition-ways" data-name="transition-flip">
            {[c.flip.off, c.flip.on].map((name, i) => (
              <button key={name} type="button" className={`mini ${!!move.flip === (i === 1) ? "on" : ""}`} data-name={`transition-flip-${i ? "on" : "off"}`} onClick={() => put({ flip: i === 1 ? true : null })}>
                {name}
              </button>
            ))}
          </div>
        </div>
      )}
      {c.color && (
        <div className={`grade-row transition-color ${move.color ? "moved" : ""}`} data-name="transition-color">
          <span className="grade-name" title="Double click for the usual colour" onDoubleClick={() => put({ color: null })}>
            Colour
          </span>
          <ColorField
            value={colorOf(move)}
            onPreview={(col) => dragPreview("set_transition", { ids: [el.id], kind: move.kind, color: col.slice(0, 7) })}
            onCommit={(col) => {
              dragCancel();
              if (col) put({ color: col.slice(0, 7) });
            }}
          />
        </div>
      )}
      {NUMBER_KEYS.map((k) => c[k] && <TransitionSlider key={k} el={el} at={k} range={c[k]!} />)}
    </>
  );
}

/**
 * The settings of the transition at a cut, picked by its badge on the timeline: what kind, how long, and
 * using it on every cut of the scene. Choosing Cut takes it away.
 */
export default function TransitionSection({ doc, el, scene }: { doc: Doc; el: El; scene: El }) {
  const move = el.cutIn;
  const before = clipBefore(doc, el, scene);
  if (!move || !before) return null;
  const seconds = move.seconds || CUT_MOVE_SECONDS;
  const real = moveLength(move, before, el, scene);
  // a file whose length is not known yet is taken to have footage to spare: the note waits until it is
  const still = holdsStill(doc, el, scene, (src) => clipLength(src) || Infinity);
  const set = (kind: CutMoveKind | "cut", s?: number) => dispatch("set_transition", { ids: [el.id], kind, ...(s ? { seconds: s } : {}) });
  const others = cutsIn(doc, scene);
  return (
    <div className="sec" data-name="transition-settings">
      <div className="transition-kind">
        <label className="f">
          <span>Kind</span>
          <select value={move.kind} data-name="transition-kind" onChange={(e) => set(e.target.value as CutMoveKind | "cut")}>
            {CUT_GROUPS.map(([group, kinds]) => (
              <optgroup key={group} label={group}>
                {kinds.map((k) => (
                  <option key={k} value={k}>
                    {CUT_MOVE_NAMES[k]}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="mini transition-reset"
          data-name="transition-reset"
          disabled={!controlsMoved(move)}
          title="Reset: put every setting of this transition back to its usual. The length stays"
          aria-label="Reset"
          onClick={() => dispatch("set_transition", { ids: [el.id], kind: move.kind, ...allControls({ kind: move.kind, seconds }), label: `Reset the ${CUT_MOVE_NAMES[move.kind].toLowerCase()}` })}
        >
          <Icon name="restore" size={14} />
        </button>
      </div>
      <div className="gap" />
      <TransitionControls el={el} />
      {real < seconds - 0.005 && <p className="hint">Shortened to {Math.round(real * 100) / 100} s here, so it fits inside the shorter clip.</p>}
      {move.kind === "strobe" && <p className="hint">Quick flashes can harm people who are sensitive to flashing light. Keep it short, and say so before the video if it flashes a lot.</p>}
      {still && <p className="hint">One of these clips has no more footage past the cut, so its end picture holds still for part of the dissolve.</p>}
      <div className="gap" />
      <div className="transition-actions">
        <button
          className="mini"
          data-name="transition-every-cut"
          disabled={others.length < 2}
          title={others.length < 2 ? "This is the only cut in the scene" : `Put this ${CUT_MOVE_NAMES[move.kind].toLowerCase()} on all ${others.length} cuts in the scene`}
          onClick={() => dispatch("set_transition", { ids: others, kind: move.kind, seconds, ...allControls(move) })}
        >
          <Icon name="cuts-all" size={14} />
          Apply to all cuts
        </button>
        <button className="mini" data-name="transition-remove" title="Take this transition away and leave a plain cut. Delete does the same" onClick={() => (set("cut"), pickCut(null))}>
          <Icon name="cut-remove" size={14} />
          Remove
        </button>
      </div>
    </div>
  );
}
