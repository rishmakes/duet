import { onOpenBoard } from "../document/boards";
import ChatPanel from "./ChatPanel";
import { useEffect, useRef, useState } from "react";
import { dragCancel, dragPreview, getState, workDoc, dispatch, select, useStore, currentDoc } from "../state/store";
import { gradientColourAt, isSound, playsFile } from "../document/types";
import { BLEND_GROUPS } from "../document/types";
import type { Blend, El, Layout, Moving } from "../document/types";
import SoundSection from "./SoundSection";
import { hasSound } from "../document/tracks";
import { canBeComponent, isLooseCopy } from "../document/components";
import { canTurn, hasAnchor } from "../document/geometry";
import { defaultLayout } from "../document/layout";
import { newId } from "../commands";
import { captionMates, isCaption } from "../document/captions";
import type { AlignArgs, AlignHow } from "../commands";
import { useLayout, setLayout, getLayout } from "./layout";
import type { RightTab } from "./layout";
import { KEY_GROUPS, entranceOf, fpsOf, sceneOf, spanOf, timecode } from "../document/time";
import SceneSettings from "./SceneSettings";
import { COPIES_OFF, MOST_COPIES, copiesOn, copyCount } from "../document/repeat";
import { useKeyFocus } from "./keyFocus";
import type { Entrance } from "../document/time";
import SpeedGraph from "./SpeedGraph";
import CommentsList from "./CommentsList";
import ColorPanel from "./ColorPanel";
import { FoldButton } from "./PanelStrip";
import { rootOf } from "./BeforeAfter";
import { gradablesIn } from "../document/grade";
import FontPicker from "./FontPicker";
import AngleDial, { wrapAngle } from "./AngleDial";
import { ColorField } from "./ColorPicker";
import { colorOpacity, withOpacity } from "./color";
import Icon, { ColourPie } from "./Icons";
import { EFFECT_DEFS, EFFECT_KINDS } from "../document/effects";
import type { Effect, EffectControl } from "../document/effects";
import { assetUrl } from "../project/assets";
import { setBrushSettings, useBrushSettings } from "../canvas/brushSettings";
import { COLORS, getSoloMask, setSoloMask } from "../canvas/render";
import { addLayerMask, paintMaskOf } from "../canvas/maskPaint";
import TransitionSection from "./TransitionSection";
import { usePickedCut } from "./pickedCut";
import CaptionCustomize from "./CaptionCustomize";
import SidePanel from "./SidePanel";
import { KeyDiamond, NumField, ScaleChain, fieldValue, keyMark, setField } from "./NumField";

const BLEND_NAMES: Record<Blend, string> = { normal: "Normal", darken: "Darken", multiply: "Multiply", "color-burn": "Colour burn", lighten: "Lighten", screen: "Screen", "color-dodge": "Colour dodge", add: "Add", overlay: "Overlay", "soft-light": "Soft light", "hard-light": "Hard light", difference: "Difference", exclusion: "Exclusion", hue: "Hue", saturation: "Saturation", color: "Colour", luminosity: "Luminosity" };

function Seg<T extends string>({ value, options, onPick }: { value: T; options: [T, string][]; onPick: (v: T) => void }) {
  return (
    <div className="seg2">
      {options.map(([v, label]) => (
        <span key={v} className={value === v ? "on" : ""} onClick={() => onPick(v)}>
          {label}
        </span>
      ))}
    </div>
  );
}

function LayoutSection({ frame }: { frame: El }) {
  const l = frame.layout;
  if (!l) {
    return (
      <div className="sec">
        <h4>Auto layout</h4>
        <div className="linkbtn" onClick={() => dispatch("set_layout", { id: frame.id, layout: defaultLayout() })}>
          + Add auto layout
        </div>
        <div className="hint2">Lines up what is inside this frame. Shortcut: Shift A.</div>
      </div>
    );
  }
  const change = (patch: Partial<Layout>, label: string) => dispatch("set_props", { ids: [frame.id], props: { layout: { ...l, ...patch } }, label });
  const preview = (patch: Partial<Layout>) => dragPreview("set_props", { ids: [frame.id], props: { layout: { ...l, ...patch } } });
  return (
    <div className="sec">
      <h4>Auto layout</h4>
      <Seg value={l.dir} options={[["column", "Vertical"], ["row", "Horizontal"]]} onPick={(dir) => change({ dir }, "Change direction")} />
      <div className="gap" />
      <div className="field">
        <NumField label="Gap" value={l.gap} min={0} onCommit={(n) => change({ gap: n }, "Change gap")} onDrag={(n) => preview({ gap: n })} />
        <div />
        <NumField label="Pad X" value={l.padX} min={0} onCommit={(n) => change({ padX: n }, "Change padding")} onDrag={(n) => preview({ padX: n })} />
        <NumField label="Pad Y" value={l.padY} min={0} onCommit={(n) => change({ padY: n }, "Change padding")} onDrag={(n) => preview({ padY: n })} />
      </div>
      <div className="gap" />
      <Seg value={l.align} options={[["start", "Start"], ["center", "Middle"], ["end", "End"], ["stretch", "Stretch"]]} onPick={(align) => change({ align }, "Change alignment")} />
      <div className="gap" />
      <Seg value={l.justify} options={l.dir === "row" ? [["start", "Left"], ["center", "Centre"], ["end", "Right"], ["between", "Spread"]] : [["start", "Top"], ["center", "Centre"], ["end", "Bottom"], ["between", "Spread"]]} onPick={(justify) => change({ justify }, "Change spacing")} />
      <div className="gap" />
      <Seg value={l.hug ? "hug" : "fixed"} options={[["hug", "Hug content"], ["fixed", "Fixed size"]]} onPick={(v) => change({ hug: v === "hug" }, "Change sizing")} />
      <div className="linkbtn" style={{ marginTop: 10 }} onClick={() => dispatch("set_layout", { id: frame.id, layout: null })}>
        Remove auto layout
      </div>
    </div>
  );
}

const WEIGHTS: [number, string][] = [
  [300, "Light"],
  [400, "Regular"],
  [500, "Medium"],
  [600, "Semibold"],
  [700, "Bold"],
  [900, "Black"],
];

function TextSection({ els }: { els: El[] }) {
  const doc = workDoc();
  const ids = els.map((e) => e.id);
  const first = els[0];
  const styles = Object.entries(doc.styles ?? {});
  const linked = els.every((e) => e.textStyleId && e.textStyleId === first.textStyleId) ? first.textStyleId : "";
  const [naming, setNaming] = useState(false);
  const [styleName, setStyleName] = useState("");
  // a change to a caption's look reaches every caption in its video
  const set = (props: Partial<El>, label: string) => dispatch("set_props", { ids: captionMates(doc, ids, props), props, label });
  const caption = els.length === 1 && isCaption(doc, first.id);
  // Part of a saved style? Then the look belongs to the style, and changing it changes every text that uses it.
  const look = (props: Partial<El> & Record<string, unknown>, label: string) => {
    if (linked) dispatch("update_text_style", { styleId: linked, props: props as never, label } as never);
    else set(props, label);
  };
  const lookPreview = (props: Partial<El> & Record<string, unknown>) => {
    if (linked) dragPreview("update_text_style", { styleId: linked, props: props as never });
    else dragPreview("set_props", { ids: captionMates(doc, ids, props), props });
  };
  const saveStyle = () => {
    const name = styleName.trim();
    if (!name) return;
    dispatch("create_text_style", { styleId: newId("style"), fromId: first.id, name });
    setNaming(false);
    setStyleName("");
  };
  return (
    <div className="sec">
      <h4>Text</h4>
      <label className="f">
        <span>Style</span>
        <select
          value={linked}
          onChange={(e) => dispatch("apply_text_style", { ids, styleId: e.target.value || null })}
        >
          <option value="">None</option>
          {styles.map(([id, st]) => (
            <option key={id} value={id}>
              {st.name}
            </option>
          ))}
        </select>
      </label>
      {linked && <div className="hint2">Changes here change every text that uses {doc.styles?.[linked]?.name}.</div>}
      {!linked && caption && <div className="hint2">A caption's look changes every caption in this video. Its words stay its own.</div>}
      <div className="gap" />
      <label className="f">
        <span>Font</span>
        <FontPicker value={first.fontFamily} onCommit={(v) => look({ fontFamily: v }, "Change font")} />
      </label>
      <div className="gap" />
      <div className="field">
        <label className="f">
          <span>Weight</span>
          <select value={first.fontWeight} onChange={(e) => look({ fontWeight: Number(e.target.value) }, "Change weight")}>
            {WEIGHTS.map(([w, name]) => (
              <option key={w} value={w}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <NumField label="Size" value={first.fontSize} min={1} onCommit={(n) => look({ fontSize: n }, "Change font size")} onDrag={(n) => lookPreview({ fontSize: n })} />
        <NumField label="Line" value={first.lineHeight ? Math.round(first.lineHeight * 100) / 100 : 1.3} min={0.5} onCommit={(n) => look({ lineHeight: n }, "Change line height")} onDrag={(n) => lookPreview({ lineHeight: n })} />
        <NumField label="Space" value={first.letterSpacing} onCommit={(n) => look({ letterSpacing: n }, "Change letter spacing")} onDrag={(n) => lookPreview({ letterSpacing: n })} />
      </div>
      <div className="gap" />
      <Seg value={first.textAlign} options={[["left", "Left"], ["center", "Centre"], ["right", "Right"]]} onPick={(textAlign) => set({ textAlign }, "Change alignment")} />
      <div className="gap" />
      <Seg value={first.textFixed ? "fixed" : "auto"} options={[["auto", "Auto width"], ["fixed", "Fixed width"]]} onPick={(v) => set({ textFixed: v === "fixed" }, "Change text box")} />
      <div className="gap" />
      {linked ? (
        <div className="linkbtn" onClick={() => dispatch("apply_text_style", { ids, styleId: null })}>
          Detach from the style
        </div>
      ) : naming ? (
        <div className="field">
          <input
            className="f"
            autoFocus
            value={styleName}
            placeholder="Name, like Heading"
            onChange={(e) => setStyleName(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") saveStyle();
              if (e.key === "Escape") setNaming(false);
            }}
            style={{ padding: "5px 8px", borderRadius: 6, border: "1px solid var(--line)", background: "var(--panel-2)", color: "var(--text)" }}
          />
          <div className="linkbtn" onClick={saveStyle}>
            Save
          </div>
        </div>
      ) : (
        els.length === 1 &&
        !caption && (
          <div className="linkbtn" data-name="save-text-style" onClick={() => setNaming(true)}>
            + Save as a text style
          </div>
        )
      )}
    </div>
  );
}

function ComponentSection({ el, copies }: { el: El; copies: number }) {
  const doc = workDoc();
  if (el.component) {
    return (
      <div className="sec">
        <h4>Component</h4>
        <div className="hint2">
          This is the original. Change it and {copies === 0 ? "every copy you place" : copies === 1 ? "its one copy" : `all ${copies} copies`} will follow.
        </div>
      </div>
    );
  }
  const main = doc.elements[el.componentId];
  const changed = Object.keys(el.overrides).length > 0;
  return (
    <div className="sec">
      <h4>Copy of {main ? main.name : "a component"}</h4>
      <div className="hint2">
        It follows the original, except for what you change here.
      </div>
      <div className="gap" />
      {main && (
        <div className="linkbtn" onClick={() => select([main.id])}>
          Go to the original
        </div>
      )}
      {changed && (
        <div className="linkbtn" style={{ marginTop: 6 }} onClick={() => dispatch("reset_overrides", { id: el.id })}>
          Undo my changes to this copy
        </div>
      )}
      {!isSound(el) && (
        <div className="linkbtn" style={{ marginTop: 6 }} onClick={() => dispatch("detach_instance", { id: el.id })}>
          Detach from the original
        </div>
      )}
    </div>
  );
}

const ENTRANCE_CHOICES: [Entrance, string][] = [
  ["none", "Straight away"],
  ["fade", "Fade"],
  ["slide-left", "Slide from the right"],
  ["slide-right", "Slide from the left"],
  ["slide-up", "Slide up"],
  ["slide-down", "Slide down"],
  ["grow", "Grow"],
];


/** The seconds a group of properties has a moment at, in order. */
function momentTimes(el: El, props: Moving[]): number[] {
  const times = new Set<number>();
  for (const p of props) for (const k of el.keys[p] ?? []) times.add(Math.round(k.t * 1000) / 1000);
  return [...times].sort((a, b) => a - b);
}

/** A frame that plays: how long it is. */
function LengthSection({ el }: { el: El }) {
  return (
    <div className="sec">
      <h4>Scene</h4>
      <NumField label="Length" unit="s" value={Math.round(el.duration * 100) / 100} min={0} onCommit={(seconds) => dispatch("set_duration", { id: el.id, seconds })} />
    </div>
  );
}

const ALIGNS: { how: AlignHow; label: string; need: number; icon: React.ReactNode }[] = [
  { how: "left", label: "Line up left edges", need: 1, icon: <><path d="M3 2v12" /><rect x="5" y="4" width="8" height="3" /><rect x="5" y="9" width="5" height="3" /></> },
  { how: "centre", label: "Line up centres", need: 1, icon: <><path d="M8 2v12" /><rect x="3" y="4" width="10" height="3" /><rect x="5" y="9" width="6" height="3" /></> },
  { how: "right", label: "Line up right edges", need: 1, icon: <><path d="M13 2v12" /><rect x="3" y="4" width="8" height="3" /><rect x="6" y="9" width="5" height="3" /></> },
  { how: "top", label: "Line up tops", need: 1, icon: <><path d="M2 3h12" /><rect x="4" y="5" width="3" height="8" /><rect x="9" y="5" width="3" height="5" /></> },
  { how: "middle", label: "Line up middles", need: 1, icon: <><path d="M2 8h12" /><rect x="4" y="3" width="3" height="10" /><rect x="9" y="5" width="3" height="6" /></> },
  { how: "bottom", label: "Line up bottoms", need: 1, icon: <><path d="M2 13h12" /><rect x="4" y="3" width="3" height="8" /><rect x="9" y="6" width="3" height="5" /></> },
  { how: "space-across", label: "Space evenly across, three or more", need: 3, icon: <><path d="M2 2v12M14 2v12" /><rect x="6" y="4" width="4" height="8" /></> },
  { how: "space-down", label: "Space evenly down, three or more", need: 3, icon: <><path d="M2 2h12M2 14h12" /><rect x="4" y="6" width="8" height="4" /></> },
  { how: "tidy", label: "Tidy up into neat rows, two or more", need: 2, icon: <><rect x="2.5" y="2.5" width="5" height="5" /><rect x="9" y="2.5" width="4.5" height="5" /><rect x="2.5" y="9" width="5" height="4.5" /><rect x="9" y="9" width="4.5" height="4.5" /></> },
];

type AlignTo = NonNullable<AlignArgs["to"]>;
/** The "Line up to" choice, kept while Duet is open. Edit has its own, because clips there follow one another in time. */
const alignToChoice: Partial<Record<"edit" | "other", AlignTo>> = {};

/** Line things up, space them evenly, or tidy them into rows. One thing lines up with the frame that holds it; several line up with each other or with that frame. */
function AlignSection({ ids, video, edit }: { ids: string[]; video: boolean; edit: boolean }) {
  const place = edit ? "edit" : "other";
  const [, redraw] = useState(0);
  const to: AlignTo = alignToChoice[place] ?? (edit ? "frame" : "each");
  return (
    <div className="sec">
      <h4>Line up</h4>
      <div className="align-row">
        {ALIGNS.map((a) => (
          <button
            key={a.how}
            type="button"
            className="align-btn"
            data-name={`align-${a.how}`}
            title={a.label}
            disabled={ids.length < a.need}
            onClick={() => dispatch("align_elements", { ids, how: a.how, to })}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {a.icon}
            </svg>
          </button>
        ))}
      </div>
      {ids.length > 1 && (
        <>
          <div className="gap" />
          <div className="hint2">Line up to</div>
          <Seg
            value={to}
            options={[["each", "Each other"], ["frame", video ? "Scene" : "Frame"]]}
            onPick={(v) => {
              alignToChoice[place] = v;
              redraw((n) => n + 1);
            }}
          />
        </>
      )}
    </div>
  );
}

/** Clips and sounds: how fast the file plays, in percent. 200 is twice as fast. The bar in the timeline gets shorter or longer to match. */
function PlaySpeedSection({ els }: { els: El[] }) {
  const same = els.every((e) => (e.speed || 1) === (els[0].speed || 1));
  return (
    <div className="sec">
      <h4>Speed</h4>
      <NumField
        label="Speed %"
        value={same ? Math.round((els[0].speed || 1) * 100) : ""}
        min={10}
        onCommit={(n) => dispatch("set_speed", { ids: els.map((e) => e.id), speed: n / 100 })}
      />
    </div>
  );
}

/** How the move that ends at the keyframe picked in the timeline speeds up and slows down. */
function SpeedSection({ el }: { el: El }) {
  const focus = useKeyFocus();
  const moves = (g: (typeof KEY_GROUPS)[number]) => momentTimes(el, g.props).length > 1;
  // a keyframe picked in the timeline shows its move; with none picked, the first thing that moves shows, so the graph is always there
  const picked = focus && focus.id === el.id ? KEY_GROUPS.find((g) => g.props.some((p) => el.keys[p]?.some((k) => Math.abs(k.t - focus.t) < 0.005)) && moves(g)) : undefined;
  const group = picked ?? KEY_GROUPS.find(moves);
  if (!group) return null;
  return (
    <div className="sec">
      <h4>{group.name}, speed</h4>
      <SpeedGraph key={group.name + el.id} el={el} props={group.props} times={momentTimes(el, group.props)} />
    </div>
  );
}

/** When a thing appears and leaves inside its frame, and how it arrives and goes. Closed until opened. */
function InAndOut({ el, scene }: { el: El; scene: El }) {
  const [open, setOpen] = useState(false);
  const span = spanOf(el, scene);
  return (
    <div className="sec">
      <button type="button" className={`sec-fold ${open ? "open" : ""}`} aria-expanded={open} onClick={() => setOpen(!open)}>
        <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true"><path d="M2.5 1.5 5.5 4l-3 2.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
        In and out
      </button>
      {open && (
        <>
          <div className="field">
            <NumField
              label="Appears"
              value={Math.round(span.start * 100) / 100}
              min={0}
              onCommit={(start) => dispatch("set_timing", { ids: [el.id], start, end: span.end })}
            />
            <NumField
              label="Leaves"
              value={Math.round(span.end * 100) / 100}
              min={0}
              onCommit={(end) => dispatch("set_timing", { ids: [el.id], start: span.start, end })}
            />
          </div>
          <div className="gap" />
          <label className="f">
            <span>Arrives</span>
            <select
              value={entranceOf(el, scene, "in")}
              onChange={(e) => dispatch("set_entrance", { ids: [el.id], when: "in", kind: e.target.value as Entrance })}
            >
              {ENTRANCE_CHOICES.map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <div className="gap" />
          <label className="f">
            <span>Goes</span>
            <select
              value={entranceOf(el, scene, "out")}
              onChange={(e) => dispatch("set_entrance", { ids: [el.id], when: "out", kind: e.target.value as Entrance })}
            >
              {ENTRANCE_CHOICES.map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
    </div>
  );
}

function EffectSlider({ ids, effect, control }: { ids: string[]; effect: Effect; control: EffectControl }) {
  const value = effect.values[control.key] ?? control.default;
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);

  const live = (n: number) => {
    dragPreview("set_effect", { ids, effectId: effect.id, values: { [control.key]: n } });
  };

  const done = (n: number) => {
    dragCancel();
    const kept = currentDoc().elements;
    const needsUpdate = ids.some((id) => {
      const eff = kept[id]?.effects?.find((e) => e.id === effect.id);
      return (eff?.values[control.key] ?? control.default) !== n;
    });
    if (needsUpdate) {
      dispatch("set_effect", { ids, effectId: effect.id, values: { [control.key]: n }, label: `Change ${control.label.toLowerCase()}` });
    }
  };

  const typed = () => {
    const n = parseFloat(text);
    if (Number.isFinite(n)) {
      const clamped = Math.max(control.min, Math.min(control.max, n));
      done(clamped);
    } else {
      setText(String(value));
    }
  };

  return (
    <div className={`grade-row${value !== control.default ? " moved" : ""}`}>
      <span className="grade-name" title="Double click to put it back" onDoubleClick={() => done(control.default)}>
        {control.label}
      </span>
      <input
        type="range"
        min={control.min}
        max={control.max}
        step={control.step}
        value={value}
        disabled={!effect.on}
        onInput={(e) => live(parseFloat(e.currentTarget.value))}
        onChange={(e) => live(parseFloat(e.currentTarget.value))}
        onPointerUp={(e) => done(parseFloat(e.currentTarget.value))}
        onKeyUp={(e) => done(parseFloat(e.currentTarget.value))}
        onDoubleClick={() => done(control.default)}
      />
      <input
        className="grade-num"
        value={text}
        disabled={!effect.on}
        onChange={(e) => setText(e.target.value)}
        onBlur={typed}
        onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
      />
    </div>
  );
}

function EffectsSection({ els }: { els: El[] }) {
  const ids = els.map((e) => e.id);
  const first = els[0];
  const effects = first.effects ?? [];
  const [adding, setAdding] = useState(false);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; zone: "above" | "below" } | null>(null);

  const handleDrop = (fromId: string | null, targetId: string, zone: "above" | "below") => {
    setDraggedId(null);
    setDropTarget(null);
    if (!fromId) return;
    const fromIndex = effects.findIndex((e) => e.id === fromId);
    const targetIndex = effects.findIndex((e) => e.id === targetId);
    if (fromIndex === -1 || targetIndex === -1) return;

    const targetSlot = zone === "above" ? targetIndex : targetIndex + 1;
    const toIndex = targetSlot > fromIndex ? targetSlot - 1 : targetSlot;
    if (toIndex === fromIndex) return;

    dispatch("move_effect", { ids, effectId: fromId, toIndex });
  };

  return (
    <div className="sec">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h4>Effects</h4>
        {effects.length > 0 && (
          <div className="linkbtn" onClick={() => setAdding((v) => !v)}>
            + Add an effect
          </div>
        )}
      </div>

      {adding && (
        <div className="ctx" style={{ position: "relative", left: "auto", top: "auto", margin: "6px 0", zIndex: 10 }}>
          {EFFECT_KINDS.map((kind) => (
            <div
              key={kind}
              className="ctx-item"
              onClick={() => {
                dispatch("add_effect", { ids, effect: kind });
                setAdding(false);
              }}
            >
              <span>{EFFECT_DEFS[kind].label}</span>
            </div>
          ))}
        </div>
      )}

      {effects.length === 0 && !adding && (
        <div className="linkbtn" onClick={() => setAdding(true)}>
          + Add an effect
        </div>
      )}

      {effects.length > 0 && (
        <div
          style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 6 }}
          onDragOver={(e) => {
            if (draggedId) {
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
            }
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              setDropTarget(null);
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            const fromId = e.dataTransfer.getData("text/plain") || draggedId;
            if (fromId && dropTarget) {
              handleDrop(fromId, dropTarget.id, dropTarget.zone);
            } else {
              setDraggedId(null);
              setDropTarget(null);
            }
          }}
        >
          {effects.map((eff, i) => {
            const def = EFFECT_DEFS[eff.kind];
            const isDragging = draggedId === eff.id;
            const dropZone = dropTarget?.id === eff.id ? dropTarget.zone : null;

            return (
              <div
                key={eff.id}
                className={`effect-card ${!eff.on ? "is-off" : ""} ${isDragging ? "is-dragging" : ""} ${dropZone ? `drop-${dropZone}` : ""}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  if (draggedId && eff.id === draggedId) {
                    if (dropTarget) setDropTarget(null);
                    return;
                  }
                  const r = e.currentTarget.getBoundingClientRect();
                  const zone: "above" | "below" = r.height > 0 && (e.clientY - r.top) >= r.height / 2 ? "below" : "above";
                  if (dropTarget?.id !== eff.id || dropTarget?.zone !== zone) {
                    setDropTarget({ id: eff.id, zone });
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const fromId = e.dataTransfer.getData("text/plain") || draggedId;
                  const r = e.currentTarget.getBoundingClientRect();
                  const zone: "above" | "below" =
                    dropTarget?.id === eff.id
                      ? dropTarget.zone
                      : r.height > 0 && (e.clientY - r.top) >= r.height / 2
                        ? "below"
                        : "above";
                  handleDrop(fromId, eff.id, zone);
                }}
                style={{
                  position: "relative",
                  background: "var(--panel-alt, #1c1c21)",
                  borderRadius: 6,
                  padding: "6px 8px",
                  opacity: isDragging ? 0.35 : eff.on ? 1 : 0.6,
                  border: "1px solid var(--line, #2a2a31)",
                }}
              >
                {/* only the name row picks the effect up, so dragging a slider moves the slider */}
                <div
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", eff.id);
                    setDraggedId(eff.id);
                  }}
                  onDragEnd={() => {
                    setDraggedId(null);
                    setDropTarget(null);
                  }}
                  style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 4, cursor: "grab" }}
                >
                  <button
                    className="lockbtn on"
                    onClick={() => dispatch("set_effect", { ids, effectId: eff.id, on: !eff.on })}
                    title={eff.on ? "Turn off effect" : "Turn on effect"}
                    style={{ background: "none", border: "none", cursor: "pointer", padding: 2, display: "flex", alignItems: "center", color: "inherit" }}
                  >
                    <Icon name={eff.on ? "eye" : "eye-off"} size={13} />
                  </button>
                  <span style={{ fontWeight: 500, fontSize: 12, flex: 1, userSelect: "none" }}>{def?.label ?? eff.kind}</span>
                  <button
                    className="mini"
                    disabled={i === 0}
                    onClick={() => dispatch("move_effect", { ids, effectId: eff.id, direction: "up" })}
                    title="Move up"
                    style={{ padding: "0 4px", fontSize: 10, lineHeight: "16px" }}
                  >
                    ▲
                  </button>
                  <button
                    className="mini"
                    disabled={i === effects.length - 1}
                    onClick={() => dispatch("move_effect", { ids, effectId: eff.id, direction: "down" })}
                    title="Move down"
                    style={{ padding: "0 4px", fontSize: 10, lineHeight: "16px" }}
                  >
                    ▼
                  </button>
                  <button
                    className="mini"
                    onClick={() => dispatch("remove_effect", { ids, effectId: eff.id })}
                    title="Remove effect"
                    style={{ padding: "0 4px", display: "flex", alignItems: "center" }}
                  >
                    <Icon name="close" size={11} />
                  </button>
                </div>

                {eff.on && def && (
                  <div style={{ marginTop: 2 }}>
                    {def.controls.map((ctrl) => (
                      <EffectSlider key={ctrl.key} ids={ids} effect={eff} control={ctrl} />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {first.effectMask && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "6px 8px",
            background: "var(--panel-alt, #1c1c21)",
            borderRadius: 6,
            border: "1px solid var(--line, #2a2a31)",
            marginTop: 6,
          }}
        >
          <img
            src={assetUrl(first.effectMask) ?? ""}
            alt=""
            style={{
              width: 24,
              height: 24,
              borderRadius: 4,
              objectFit: "cover",
              background: "#000",
              border: "1px solid var(--line, #2a2a31)",
            }}
          />
          <span style={{ fontWeight: 500, fontSize: 12, flex: 1, userSelect: "none" }}>Mask</span>
          <button
            className={`mini ${first.effectMaskInvert ? "on" : ""}`}
            onClick={() => dispatch("invert_effect_mask", { ids })}
            title={first.effectMaskInvert ? "Inverted" : "Invert mask"}
            style={{
              padding: "2px 6px",
              fontSize: 11,
              borderRadius: 4,
              background: first.effectMaskInvert ? "var(--accent)" : "none",
              color: first.effectMaskInvert ? "#fff" : "inherit",
              border: "1px solid var(--line, #2a2a31)",
              cursor: "pointer",
            }}
          >
            Invert
          </button>
          <button
            className="lockbtn"
            onClick={() => dispatch("remove_effect_mask", { ids })}
            title="Remove mask"
            style={{ background: "none", border: "none", cursor: "pointer", padding: 2, display: "flex", alignItems: "center", color: "inherit" }}
          >
            <Icon name="close" size={11} />
          </button>
        </div>
      )}
    </div>
  );
}

/** The tip as it paints: its size against the biggest, its soft edge, its colour and strength. */
function BrushTip({ size, softness, opacity, colour }: { size: number; softness: number; opacity: number; colour: string | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current?.getContext("2d");
    if (!c || !ref.current) return;
    const box = ref.current.width;
    c.clearRect(0, 0, box, box);
    const r = Math.max(2, (box / 2 - 4) * Math.min(1, Math.sqrt(size / 200)));
    const g = c.createRadialGradient(box / 2, box / 2, 0, box / 2, box / 2, r);
    const ink = colour ?? "#ffffff";
    g.addColorStop(0, ink);
    g.addColorStop(Math.max(0, Math.min(0.999, 1 - softness)), ink);
    g.addColorStop(1, `${ink}00`);
    c.globalAlpha = opacity;
    c.fillStyle = g;
    c.beginPath();
    c.arc(box / 2, box / 2, r, 0, Math.PI * 2);
    c.fill();
  }, [size, softness, opacity, colour]);
  return <canvas ref={ref} className="brush-tip" width={72} height={72} aria-label="How the brush paints" />;
}

function BrushSection({ isEraser }: { isEraser: boolean }) {
  const masked = useLayout((d) => d.maskPaint);
  const picked = useStore((st) => st.selection);
  const onMask = !!masked && picked.includes(masked);
  const brush = useBrushSettings();

  return (
    <div className="sec" data-name="brush-settings">
      <h4>{onMask ? (isEraser ? "Eraser on the mask" : "Brush on the mask") : isEraser ? "Eraser" : "Brush"}</h4>
      <div className="brush-tip-row">
        <BrushTip size={brush.size} softness={brush.softness} opacity={brush.opacity} colour={isEraser || onMask ? null : brush.colour} />
        {!isEraser && !onMask && (
          <ColorField
            value={brush.colour}
            onCommit={(c) => c && setBrushSettings({ colour: c })}
            onPreview={(c) => c && setBrushSettings({ colour: c })}
          />
        )}
      </div>
      <div className="gap" />
      <div className="field">
        <NumField
          label="Size"
          value={Math.round(brush.size)}
          min={1}
          max={1000}
          onCommit={(n) => setBrushSettings({ size: n })}
          onDrag={(n) => setBrushSettings({ size: n })}
        />
        <NumField
          label="Soft"
          value={Math.round(brush.softness * 100)}
          min={0}
          max={100}
          onCommit={(n) => setBrushSettings({ softness: n / 100 })}
          onDrag={(n) => setBrushSettings({ softness: n / 100 })}
        />
      </div>
      <div className="gap" />
      <div className="field">
        <NumField
          label="Opacity"
          value={Math.round(brush.opacity * 100)}
          min={0}
          max={100}
          onCommit={(n) => setBrushSettings({ opacity: n / 100 })}
          onDrag={(n) => setBrushSettings({ opacity: n / 100 })}
        />
        <div />
      </div>
      <div className="hint">
        {onMask
          ? isEraser
            ? "Painting the mask: the eraser brings the layer back. [ and ] change the size."
            : "Painting the mask: the brush hides the layer. [ and ] change the size."
          : isEraser
            ? "Rub out on a picture or a paint layer. [ and ] change the size."
            : "Paint on a picture, or anywhere in a frame to start a paint layer. [ and ] change the size."}
      </div>
    </div>
  );
}

/** A black and white mask on any layer: white shows it, black hides it. Painted with the brush in Photo. */
function LayerMaskSection({ el }: { el: El }) {
  const painting = useLayout((d) => d.maskPaint === el.id);
  const [solo, setSolo] = useState(getSoloMask() === el.id);
  // the brush lets go of a mask that is gone, and the mask shown alone goes back when the layer is let go of
  useEffect(() => {
    if (!el.layerMask && painting) paintMaskOf(null);
  }, [el.layerMask, painting]);
  useEffect(() => () => {
    if (getSoloMask() === el.id) setSoloMask(null);
  }, [el.id]);
  if (!el.layerMask) {
    return (
      <div className="sec">
        <h4>Mask</h4>
        <div className="linkbtn" data-name="add-mask" title="Hide parts of this layer by painting black on its mask" onClick={() => void addLayerMask(el)}>
          + Add a mask
        </div>
      </div>
    );
  }
  const ids = [el.id];
  return (
    <div className="sec">
      <h4>Mask</h4>
      <div className="lmask">
        <img
          className={`lmask-thumb ${painting ? "on" : ""} ${solo ? "solo" : ""}`}
          src={assetUrl(el.layerMask) ?? ""}
          alt="Mask"
          title="Click to paint the mask. Alt-click to see only the mask"
          onClick={(e) => {
            if (e.altKey) {
              const next = getSoloMask() === el.id ? null : el.id;
              setSoloMask(next);
              setSolo(!!next);
            } else paintMaskOf(painting ? null : el.id);
          }}
        />
        <button type="button" className={`mini ${painting ? "on" : ""}`} data-name="paint-mask" onClick={() => paintMaskOf(painting ? null : el.id)}>
          {painting ? "Painting" : "Paint"}
        </button>
        <button type="button" className={`mini ${el.layerMaskInvert ? "on" : ""}`} data-name="swap-mask" title="Show what is hidden and hide what shows" onClick={() => dispatch("invert_layer_mask", { ids }, "you")}>
          Swap
        </button>
        <button type="button" className={`mini ${el.layerMaskDisabled ? "on" : ""}`} data-name="mask-off" title={el.layerMaskDisabled ? "Turn the mask back on" : "See the layer without its mask"} onClick={() => dispatch("toggle_layer_mask", { ids }, "you")}>
          {el.layerMaskDisabled ? "Off" : "On"}
        </button>
      </div>
      <div className="tip-line lmask-tip">{painting ? "Brush (B) hides, Eraser (E) brings back. Size and softness are in Brush." : "White shows the layer, black hides it."}</div>
      <div className="linkbtn" data-name="remove-mask" onClick={() => dispatch("set_layer_mask", { ids, src: null, label: "Remove mask" }, "you")}>
        Remove mask
      </div>
    </div>
  );
}

export default function PropertiesPanel() {
  const mode = useLayout((d) => d.mode);
  const videoTab = useLayout((d) => d.videoTab);
  const photoTab = useLayout((d) => d.photoTab);
  const prototyping = useLayout((d) => d.prototyping);

  // When the Video space opens, the right panel shows Properties, not Colour
  const openedMode = useRef<string | null>(null);
  useEffect(() => {
    if (mode === "motion" && openedMode.current !== "motion") {
      if (getLayout().videoTab !== "properties") setLayout({ videoTab: "properties" });
    }
    openedMode.current = mode;
  }, [mode]);
  const selection = useStore((s) => s.selection);
  const tool = useStore((s) => s.tool);
  const showBrush = mode === "photo" && (tool === "brush" || tool === "eraser");
  const brushSection = showBrush ? <BrushSection isEraser={tool === "eraser"} /> : null;
  useStore((s) => s.timeline[s.cursor]);
  useStore((s) => s.transientDoc);
  // the values are the ones at the moment the clock is on, and they stand still while it plays
  useStore((s) => (s.clock.playing ? -1 : s.clock.t));
  const openScene = useStore((s) => s.clock.scene);
  const every = useLayout((d) => d.gradeEvery);
  const swapped = useLayout((d) => d.swapped);
  const captionsTab = useLayout((d) => d.leftTab === "captions");
  const doc = workDoc();
  const els = selection.map((id) => doc.elements[id]).filter(Boolean) as El[];
  // a transition badge picked on the timeline: its settings, in place of the clip's
  const cutId = usePickedCut();

  const tab: RightTab = mode === "photo" ? (photoTab ?? "color") : mode === "motion" ? (videoTab ?? "properties") : "properties";
  const setTab = (next: RightTab) => {
    if (mode === "photo") setLayout({ photoTab: next });
    else if (mode === "motion") setLayout({ videoTab: next });
  };

  // the top of the right panel: its name, and on the right two round buttons: the plain panel, and the one extra each kind has.
  // Design can turn to Prototype; Video and Photo can turn to Colour.
  const extra = mode === "design"
    ? { name: "Prototype", on: prototyping, title: "Prototype: connect screens so they can be clicked through", set: (on: boolean) => setLayout({ prototyping: on }) }
    : { name: "Colour", on: tab === "color", title: "Colour: grade the pictures and clips", set: (on: boolean) => setTab(on ? "color" : "properties") };
  const plainOn = !extra.on && tab !== "chat";
  const header = (views: boolean) => (
    <div className="panel-kind">
      <div className="panel-kind-row">
        <FoldButton side={swapped ? "l" : "r"} folding title="Put the design panel away" onClick={() => setLayout({ rightHidden: true })} />
        <span className="panel-name">Properties</span>
        {views && (
          <div className="panel-views" role="group" aria-label="View">
            <button type="button" className={plainOn ? "on" : ""} aria-pressed={plainOn} aria-label="Properties" data-name="extra-properties" title="Properties of what you picked" onClick={() => extra.set(false)}>
              <Icon name="sliders" size={16} />
            </button>
            <button type="button" className={extra.on ? "on" : ""} aria-pressed={extra.on} aria-label={extra.name} data-name={`extra-${extra.name.toLowerCase()}`} title={extra.title} onClick={() => extra.set(true)}>
              {mode === "design" ? <Icon name="prototype" size={18} /> : <ColourPie size={20} />}
            </button>
          </div>
        )}
      </div>
    </div>
  );
  const switchElement = header(true);

  // in Video the chat sits here as a tab, so it never covers the picture while working by hand
  if (tab === "chat" && mode === "motion") {
    return (
      <SidePanel side="right" top={switchElement} className="right-chat" scrolls={false}>
        <ChatPanel docked />
      </SidePanel>
    );
  }

  // captions are the work: the Caption styles tab is open with nothing picked, or only captions are picked.
  // Their styles are the Properties view; Colour stays one button away
  if (tab !== "color" && mode === "motion" && openScene && !cutId && (els.length ? els.every((e) => isCaption(doc, e.id)) : captionsTab)) {
    return <CaptionCustomize top={switchElement} />;
  }

  if (tab === "color") {
    // Every clip: what is changed goes to every picture and clip in the scene, like a layer over them all
    const root = rootOf(doc, selection[0])?.id ?? openScene;
    if (every && root) {
      return (
        <ColorPanel
          els={gradablesIn(doc, root).map((id) => doc.elements[id])}
          every={doc.elements[root]?.name ?? ""}
          top={switchElement}
          brush={brushSection}
        />
      );
    }
    return <ColorPanel els={els} top={switchElement} brush={brushSection} />;
  }

  const cutClip = cutId ? doc.elements[cutId] : null;
  const cutScene = cutClip?.cutIn ? sceneOf(doc, cutClip.id) : null;
  if (cutClip && cutScene) {
    return (
      <SidePanel side="right" top={switchElement}>
        <div className="panel-title">Transition</div>
        <TransitionSection doc={doc} el={cutClip} scene={cutScene} />
      </SidePanel>
    );
  }

  if (prototyping && mode === "design" && els.length !== 1) {
    return (
      <SidePanel side="right" top={switchElement}>
        <div className="panel-title">Prototype</div>
        <div className="empty pad">
          {els.length ? "Pick one thing to connect it." : "Pick a button or a card. Drag the dot beside it onto the screen it should open. Press Present at the top to click through."}
        </div>
      </SidePanel>
    );
  }

  // in Video with nothing picked, the panel is about the scene on the timeline, not the design's background (#302)
  const shownScene = openScene ? doc.elements[openScene] : null;
  if (els.length === 0 && mode === "motion" && shownScene) {
    return (
      <SidePanel side="right" top={switchElement}>
        <div className="panel-title">{shownScene.name}</div>
        <div className="sec scene-sum" data-name="scene-summary">
          <div>
            {Math.round(shownScene.width)} × {Math.round(shownScene.height)}
          </div>
          <div>
            {timecode(shownScene.duration, fpsOf(shownScene))} long, {fpsOf(shownScene)} frames a second
          </div>
          <SceneSettings scene={shownScene} />
        </div>
        <div className="empty pad">Pick a clip to change it.</div>
        <CommentsList />
      </SidePanel>
    );
  }

  if (els.length === 0) {
    return (
      <SidePanel side="right" top={switchElement}>
        {brushSection}
        <div className="panel-title">Design</div>
        <div className="sec">
          <h4>Background</h4>
          {/* left alone, the canvas follows the light or dark look; Reset hands it back to the look */}
          <div className="bg-row">
            <ColorField value={doc.background ?? COLORS.bg} onCommit={(c) => dispatch("set_background", { color: c })} />
            {doc.background && (
              <button className="mini" title="Use the canvas colour of the light or dark look again" onClick={() => dispatch("set_background", { color: null })}>
                Reset
              </button>
            )}
          </div>
        </div>
        <div className="empty pad">Select something to change it.</div>
        <CommentsList />
      </SidePanel>
    );
  }

  const ids = els.map((e) => e.id);
  // only screens on the open board can be linked to
  const here = onOpenBoard(doc);
  const frames = Object.values(doc.elements).filter((e) => e.type === "frame" && here.has(e.id));
  const one = els.length === 1 ? els[0] : null;
  const scene = one ? sceneOf(doc, one.id) : null;
  // a change to a caption's look reaches every caption in its video
  const set = (props: Partial<El>, label?: string) => dispatch("set_props", { ids: captionMates(doc, ids, props), props, label });
  const preview = (props: Partial<El>) => dragPreview("set_props", { ids: captionMates(doc, ids, props), props });
  const first = els[0];
  const allText = els.every((e) => e.type === "text");
  const allImages = els.every((e) => e.type === "image");
  const hasMedia = els.length > 0 && els.every((e) => e.type === "image" || e.type === "video");
  // a group, or a copy of a single thing, has no fill or line of its own: those belong to what is inside
  const allGroups = els.every((e) => e.type === "group" || isLooseCopy(doc, e));
  const noFill = allImages || allGroups || els.every((e) => e.type === "path" && !e.closed);
  const hasRadius = els.every((e) => e.type === "frame" || e.type === "rect" || e.type === "image");
  // in Motion, one thing inside a frame that plays shows a keyframe diamond beside each property that can change over time
  const keyed = mode === "motion" && one && scene && one.id !== scene.id ? one : null;
  const now = Math.round(getState().clock.t * 1000) / 1000;
  const mark = (prop: Moving) => (keyed ? keyMark(keyed, [prop], now) : undefined);

  // the Prototype tab holds only what a click or hover does
  if (prototyping && mode === "design" && one) {
    return (
      <SidePanel side="right" top={switchElement}>
        <div className="panel-title">Prototype</div>
          <div className="sec">
            <Seg value={one.trigger === "hover" ? "hover" : "click"} options={[["click", "On click"], ["hover", "On hover"]]} onPick={(v) => set({ trigger: v === "hover" ? "hover" : "" }, "Change when it happens")} />
            <div className="gap" />
            <Seg
              value={one.linkKind === "back" ? "back" : one.linkKind === "overlay" ? "overlay" : "go"}
              options={[["go", "Go to"], ["overlay", "Open on top"], ["back", "Go back"]]}
              onPick={(v) => set({ linkKind: v === "go" ? "" : (v as "overlay" | "back") }, "Change what a click does")}
            />
            {one.linkKind !== "back" && (
              <>
                <div className="gap" />
                <label className="f">
                  <span>Screen</span>
                  <select value={one.link ?? ""} onChange={(e) => set({ link: e.target.value || null }, e.target.value ? "Link to a screen" : "Remove link")}>
                    <option value="">Nothing</option>
                    {frames
                      .filter((f) => f.id !== one.id && !f.id.includes("::"))
                      .map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                  </select>
                </label>
              </>
            )}
            {(one.link || one.linkKind === "back") && (
              <>
                <div className="gap" />
                <label className="f">
                  <span>Moves</span>
                  <select value={one.transition} onChange={(e) => set({ transition: e.target.value }, "Change the animation")}>
                    <option value="">Instantly</option>
                    <option value="dissolve">Dissolve</option>
                    <option value="push-left">Push left</option>
                    <option value="push-right">Push right</option>
                    <option value="push-up">Push up</option>
                    <option value="push-down">Push down</option>
                  </select>
                </label>
                {one.transition && (
                  <>
                    <div className="gap" />
                    <NumField label="Ms" value={one.transitionMs || 300} min={50} onCommit={(n) => set({ transitionMs: Math.round(n) }, "Change the animation time")} onDrag={(n) => preview({ transitionMs: Math.round(n) })} />
                  </>
                )}
              </>
            )}
            {one.type === "frame" && !one.parentId && (
              <>
                <div className="gap" />
                <Seg value={one.scroll ? "on" : "off"} options={[["off", "Fixed"], ["on", "Scrolls in Present"]]} onPick={(v) => set({ scroll: v === "on" }, "Change scrolling")} />
              </>
            )}
            <div className="hint2">Drag the dot beside it onto a screen to connect them. Press Present at the top to click through.</div>
          </div>
        {frames.length < 2 && <div className="empty pad">Make another screen to connect to.</div>}
      </SidePanel>
    );
  }

  return (
    <SidePanel side="right" top={switchElement}>
      {brushSection}
      <div className="panel-title">{one ? one.name : `${els.length} selected`}</div>

      {els.length > 0 && !els.every((e) => e.type === "frame" && !e.parentId) && <AlignSection ids={els.map((e) => e.id)} video={mode === "motion"} edit={mode === "motion" && !!sceneOf(doc, els[0].id)?.followsFootage} />}

      {mode === "motion" && one && scene && one.id === scene.id && <LengthSection el={one} />}
      {mode === "motion" && one && one.type === "frame" && !(one.duration > 0) && (
        <div className="sec">
          <h4>Scene</h4>
          <button className="pill" data-name="make-video" title="Give this frame a length, so what is in it can appear, move and leave" onClick={() => dispatch("set_duration", { id: one.id, seconds: 10 })}>
            Make this frame a scene
          </button>
        </div>
      )}
      {mode === "motion" && els.length > 0 && els.every((el) => hasSound(doc, el)) && <SoundSection els={els} scene={sceneOf(doc, els[0].id)} />}
      {mode === "motion" && els.length > 0 && els.every(playsFile) && <PlaySpeedSection els={els} />}
      {keyed && <SpeedSection el={keyed} />}

      {one && (
        <div className="sec">
          <h4>Position and size</h4>
          <div className={`field${keyed ? " paired" : ""}`}>
            <NumField label="X" mark={mark("x")} diamond={false} value={fieldValue(one, "x")} onCommit={(n) => setField(ids, one, "x", n)} />
            <NumField label="Y" mark={mark("y")} diamond={false} value={fieldValue(one, "y")} onCommit={(n) => setField(ids, one, "y", n)} />
            {keyed && <KeyDiamond mark={keyMark(keyed, ["x", "y"], now, "position")} />}
            <NumField label="W" mark={mark("width")} diamond={false} value={fieldValue(one, "width")} min={1} onCommit={(n) => setField(ids, one, "width", n)} />
            <NumField label="H" mark={mark("height")} diamond={false} value={fieldValue(one, "height")} min={1} onCommit={(n) => setField(ids, one, "height", n)} />
            {keyed && <KeyDiamond mark={keyMark(keyed, ["width", "height"], now, "size")} />}
          </div>
          {canTurn(doc, one.id) && (
            <>
              <div className="gap" />
              <NumField label="Rotation" mark={mark("rotation")} value={fieldValue(one, "rotation")} onCommit={(n) => setField(ids, one, "rotation", n)} onDrag={(n) => setField(ids, one, "rotation", n, true)} />
            </>
          )}
        </div>
      )}

      {mode === "motion" && one && hasAnchor(doc, one.id) && (
        <div className="sec" data-name="anchor-point">
          <h4>Anchor point</h4>
          <div className={`field${keyed ? " paired" : ""}`}>
            <NumField label="X" mark={mark("anchorX")} diamond={false} value={fieldValue(one, "anchorX")} onCommit={(n) => setField(ids, one, "anchorX", n)} onDrag={(n) => setField(ids, one, "anchorX", n, true)} />
            <NumField label="Y" mark={mark("anchorY")} diamond={false} value={fieldValue(one, "anchorY")} onCommit={(n) => setField(ids, one, "anchorY", n)} onDrag={(n) => setField(ids, one, "anchorY", n, true)} />
            {keyed && <KeyDiamond mark={keyMark(keyed, ["anchorX", "anchorY"], now, "anchor point")} />}
          </div>
        </div>
      )}

      {mode === "motion" && one && hasAnchor(doc, one.id) && (
        <div className="sec" data-name="scale">
          <h4>Scale</h4>
          <div className={`field${keyed ? " paired" : ""}`}>
            <NumField label="X" mark={mark("scaleX")} diamond={false} value={fieldValue(one, "scaleX")} onCommit={(n) => setField(ids, one, "scaleX", n)} onDrag={(n) => setField(ids, one, "scaleX", n, true)} />
            <NumField label="Y" mark={mark("scaleY")} diamond={false} value={fieldValue(one, "scaleY")} onCommit={(n) => setField(ids, one, "scaleY", n)} onDrag={(n) => setField(ids, one, "scaleY", n, true)} />
            <ScaleChain />
            {keyed && <KeyDiamond mark={keyMark(keyed, ["scaleX", "scaleY"], now, "scale")} />}
          </div>
        </div>
      )}

      {hasRadius && (
        <div className="sec">
          <h4>Corners</h4>
          <NumField label="Radius" value={first.radius} min={0} onCommit={(n) => set({ radius: n }, "Change corner radius")} onDrag={(n) => preview({ radius: n })} />
        </div>
      )}

      {mode === "design" && one && canBeComponent(one) && (
        <div className="sec">
          <h4>Component</h4>
          <button className="pill" onClick={() => dispatch("create_component", { id: one.id })}>
            Make a component
          </button>
          <div className="hint2">Turn this into something you can reuse. Place copies from the Library tab, and changing it changes them all.</div>
        </div>
      )}

      {mode !== "motion" && one && (one.component || one.type === "instance") && (
        <ComponentSection el={one} copies={Object.values(doc.elements).filter((e) => e.type === "instance" && e.componentId === one.id && !e.id.includes("::")).length} />
      )}

      {!noFill && (
        <div className="sec">
          <h4>{allText ? "Text colour" : "Fill"}</h4>
          {!allText && (
            <div className="seg2">
              <span className={!first.gradient ? "on" : ""} onClick={() => first.gradient && set({ gradient: null }, "Use a solid fill")}>
                Solid
              </span>
              <span
                className={first.gradient ? "on" : ""}
                onClick={() => !first.gradient && set({ gradient: { from: first.fill, to: "#7c5cff", angle: 90 } }, "Use a gradient")}
              >
                Gradient
              </span>
            </div>
          )}
          {first.gradient && !allText ? (
            <>
              {/* in a line at an angle, or round from the middle out (#15) */}
              <div className="seg2">
                <span className={first.gradient.kind !== "radial" ? "on" : ""} onClick={() => first.gradient!.kind === "radial" && set({ gradient: { ...first.gradient!, kind: undefined } }, "Make the gradient run in a line")}>
                  Line
                </span>
                <span className={first.gradient.kind === "radial" ? "on" : ""} onClick={() => first.gradient!.kind !== "radial" && set({ gradient: { ...first.gradient!, kind: "radial" } }, "Make the gradient round")}>
                  Round
                </span>
              </div>
              <div className="gap" />
              <ColorField value={first.gradient.from} onCommit={(c) => c && set({ gradient: { ...first.gradient!, from: c } }, "Change gradient")} onPreview={(c) => preview({ gradient: { ...first.gradient!, from: c } })} />
              {/* more colours between the two ends, each at its own place along the way (#15) */}
              {(first.gradient.stops ?? []).map((stop, i) => {
                const withStop = (next: Partial<typeof stop> | null) => {
                  const stops = [...(first.gradient!.stops ?? [])];
                  if (next) stops[i] = { ...stop, ...next };
                  else stops.splice(i, 1);
                  return { ...first.gradient!, stops: stops.length ? stops : undefined };
                };
                return (
                  <div className="field gradient-stop" key={i}>
                    <ColorField value={stop.color} onCommit={(c) => c && set({ gradient: withStop({ color: c }) }, "Change gradient")} onPreview={(c) => preview({ gradient: withStop({ color: c }) })} />
                    <NumField label="%" value={Math.round(stop.at * 100)} min={0} max={100} onCommit={(n) => set({ gradient: withStop({ at: Math.min(100, Math.max(0, n)) / 100 }) }, "Move a gradient colour")} onDrag={(n) => preview({ gradient: withStop({ at: Math.min(100, Math.max(0, n)) / 100 }) })} />
                    <button className="mini" title="Remove this colour" aria-label="Remove this colour" onClick={() => set({ gradient: withStop(null) }, "Remove a gradient colour")} style={{ padding: "0 4px", display: "flex", alignItems: "center" }}>
                      <Icon name="close" size={11} />
                    </button>
                  </div>
                );
              })}
              <div className="gap" />
              <ColorField value={first.gradient.to} onCommit={(c) => c && set({ gradient: { ...first.gradient!, to: c } }, "Change gradient")} onPreview={(c) => preview({ gradient: { ...first.gradient!, to: c } })} />
              <div
                className="linkbtn"
                onClick={() => {
                  const g = first.gradient!;
                  // the new colour goes in the widest gap, in the colour already showing there
                  const all = [0, ...(g.stops ?? []).map((st) => st.at).sort((x, y) => x - y), 1];
                  let at = 0.5;
                  let widest = 0;
                  for (let k = 1; k < all.length; k++) if (all[k] - all[k - 1] > widest) (widest = all[k] - all[k - 1]), (at = (all[k] + all[k - 1]) / 2);
                  set({ gradient: { ...g, stops: [...(g.stops ?? []), { at: Math.round(at * 100) / 100, color: gradientColourAt(g, Math.round(at * 100) / 100) }] } }, "Add a gradient colour");
                }}
              >
                + Add a colour
              </div>
              {first.gradient.kind !== "radial" && (
              <div className="angle-row">
                <AngleDial
                  name="gradient-angle"
                  value={first.gradient.angle}
                  onPreview={(n) => preview({ gradient: { ...first.gradient!, angle: n } })}
                  onCommit={(n) => {
                    // while dragging, the panel shows the preview: drop it, then compare with what is kept (#462)
                    dragCancel();
                    const kept = currentDoc().elements[first.id]?.gradient;
                    if (kept && n !== kept.angle) set({ gradient: { ...kept, angle: n } }, "Change gradient angle");
                  }}
                />
                <NumField label="Angle" value={first.gradient.angle} onCommit={(n) => set({ gradient: { ...first.gradient!, angle: wrapAngle(n) } }, "Change gradient angle")} onDrag={(n) => preview({ gradient: { ...first.gradient!, angle: wrapAngle(n) } })} />
              </div>
              )}
            </>
          ) : (
            <div className="field">
              <ColorField value={first.fill} onCommit={(c) => c && set({ fill: c }, "Change fill")} onPreview={(c) => preview({ fill: c })} />
              <NumField
                label="%"
                value={colorOpacity(first.fill)}
                min={0}
                max={100}
                onCommit={(n) => set({ fill: withOpacity(first.fill, Math.min(100, Math.max(0, n))) }, "Change fill opacity")}
                onDrag={(n) => preview({ fill: withOpacity(first.fill, Math.min(100, Math.max(0, n))) })}
              />
            </div>
          )}
        </div>
      )}

      {!allText && !allGroups && (
        <div className="sec">
          <h4>Stroke</h4>
          <div className="field">
            <ColorField
              none
              value={first.stroke}
              onCommit={(c) => set({ stroke: c }, "Change stroke")}
              onPreview={(c) => preview({ stroke: c })}
            />
            <NumField
              label="%"
              value={colorOpacity(first.stroke)}
              min={0}
              max={100}
              onCommit={(n) => set({ stroke: withOpacity(first.stroke ?? "#000000", Math.min(100, Math.max(0, n))) }, "Change stroke opacity")}
              onDrag={(n) => preview({ stroke: withOpacity(first.stroke ?? "#000000", Math.min(100, Math.max(0, n))) })}
            />
          </div>
          <div className="gap" />
          <NumField label="Width" value={first.strokeWidth} min={0} onCommit={(n) => set({ strokeWidth: n }, "Change stroke width")} onDrag={(n) => preview({ strokeWidth: n })} />
          {/* Trim Paths (#527): off it takes no room; on, the outline draws only from one point to another */}
          {els.every((e) => e.type === "rect" || e.type === "ellipse" || e.type === "path") &&
            (first.trim ? (
              <div className="extra-box" data-name="trim">
                <div className="extra-head">
                  <span>Trim</span>
                  <button className="mini" title="Draw the whole outline again" onClick={() => set({ trim: false }, "Trim off")}>
                    Off
                  </button>
                </div>
                <div className="field">
                  <NumField label="From" unit="%" diamond mark={mark("trimStart")} value={fieldValue(first, "trimStart")} min={0} max={100} onCommit={(n) => setField(ids, first, "trimStart", n)} onDrag={(n) => setField(ids, first, "trimStart", n, true)} />
                  <NumField label="To" unit="%" diamond mark={mark("trimEnd")} value={fieldValue(first, "trimEnd")} min={0} max={100} onCommit={(n) => setField(ids, first, "trimEnd", n)} onDrag={(n) => setField(ids, first, "trimEnd", n, true)} />
                </div>
                <NumField label="Starts at" unit="%" diamond mark={mark("trimOffset")} value={fieldValue(first, "trimOffset")} onCommit={(n) => setField(ids, first, "trimOffset", n)} onDrag={(n) => setField(ids, first, "trimOffset", n, true)} />
              </div>
            ) : (
              <button className="mini trim-add" title="Draw the outline only from one point to another, and animate it so the line draws itself on" onClick={() => set({ trim: true }, "Trim on")}>
                + Trim
              </button>
            ))}
        </div>
      )}

      {/* Copies (#528): off it is only a heading with a +; on, how many and each one's step, every number can be animated */}
      {els.every((e) => e.type === "rect" || e.type === "ellipse" || e.type === "path" || e.type === "group") && (
        <div className="sec" data-name="copies">
          <div className="extra-head">
            <h4>Copies</h4>
            {copyCount(first) > 1 || first.keys.repeat?.length ? (
              <button className="mini" title="Draw it once again" onClick={() => set(COPIES_OFF, "Copies off")}>
                Off
              </button>
            ) : (
              <button className="mini" title="Draw it again and again, each copy moved, turned, grown and faded a step further" onClick={() => set(copiesOn(first), "Copies on")}>
                +
              </button>
            )}
          </div>
          {(copyCount(first) > 1 || !!first.keys.repeat?.length) && (
            <div className="extra-box">
              <NumField label="How many" diamond mark={mark("repeat")} value={fieldValue(first, "repeat")} min={1} max={MOST_COPIES} onCommit={(n) => setField(ids, first, "repeat", n)} onDrag={(n) => setField(ids, first, "repeat", n, true)} />
              <div className="field">
                <NumField label="X" diamond mark={mark("repeatX")} value={fieldValue(first, "repeatX")} onCommit={(n) => setField(ids, first, "repeatX", n)} onDrag={(n) => setField(ids, first, "repeatX", n, true)} />
                <NumField label="Y" diamond mark={mark("repeatY")} value={fieldValue(first, "repeatY")} onCommit={(n) => setField(ids, first, "repeatY", n)} onDrag={(n) => setField(ids, first, "repeatY", n, true)} />
              </div>
              <div className="field">
                <NumField label="Turn" unit="°" diamond mark={mark("repeatTurn")} value={fieldValue(first, "repeatTurn")} onCommit={(n) => setField(ids, first, "repeatTurn", n)} onDrag={(n) => setField(ids, first, "repeatTurn", n, true)} />
                <NumField label="Scale" unit="%" diamond mark={mark("repeatScale")} value={fieldValue(first, "repeatScale")} onCommit={(n) => setField(ids, first, "repeatScale", n)} onDrag={(n) => setField(ids, first, "repeatScale", n, true)} />
              </div>
              <NumField label="Fade" unit="%" diamond mark={mark("repeatFade")} value={fieldValue(first, "repeatFade")} min={0} max={100} onCommit={(n) => setField(ids, first, "repeatFade", n)} onDrag={(n) => setField(ids, first, "repeatFade", n, true)} />
            </div>
          )}
        </div>
      )}

      {one?.type === "frame" && <LayoutSection frame={one} />}

      {one && one.parentId && doc.elements[one.parentId]?.layout && (
        <div className="sec">
          <h4>In auto layout</h4>
          <Seg value={one.grow ? "fill" : "keep"} options={[["keep", "Keep size"], ["fill", "Fill space"]]} onPick={(v) => set({ grow: v === "fill" ? 1 : 0 }, "Change sizing")} />
        </div>
      )}

      {allText && <TextSection els={els} />}

      {/* a reference picture is kept beside the work to check it against, and never exported (#19) */}
      {allImages && (
        <div className="sec">
          <h4>Use</h4>
          <Seg
            value={first.reference ? "reference" : "design"}
            options={[
              ["design", "In the design"],
              ["reference", "Reference"],
            ]}
            onPick={(v) => set({ reference: v === "reference" ? true : undefined }, v === "reference" ? "Make it a reference picture" : "Put the picture in the design")}
          />
          {first.reference && <div className="hint">Only on the canvas: left out of exports and Present. Ask the AI to compare your design with it. The AI can be wrong about facts, so check what it says against the picture.</div>}
        </div>
      )}

      {/* glass: what is behind a shape or frame shows through it blurred (#14) */}
      {els.every((e) => e.type === "rect" || e.type === "ellipse" || e.type === "frame" || (e.type === "path" && e.closed)) && (
        <div className="sec">
          <h4>Glass</h4>
          <div className="field">
            <NumField
              label="Blur behind"
              value={first.blurBehind ?? 0}
              min={0}
              max={200}
              onCommit={(n) => set({ blurBehind: Math.max(0, Math.min(200, Math.round(n))) || undefined }, "Change glass")}
              onDrag={(n) => preview({ blurBehind: Math.max(0, Math.min(200, Math.round(n))) || undefined })}
            />
            <div />
          </div>
          {(first.blurBehind ?? 0) > 0 && colorOpacity(first.fill) >= 100 && !first.gradient && <div className="hint">The fill hides the blur: lower its % under Fill to see through.</div>}
        </div>
      )}

      <div className="sec">
        <h4>Opacity</h4>
        <div className="field">
          <NumField
            label="%"
            mark={mark("opacity")}
            value={fieldValue(first, "opacity")}
            min={0}
            max={100}
            onCommit={(n) => setField(ids, first, "opacity", n)}
            onDrag={(n) => setField(ids, first, "opacity", n, true)}
          />
          <label className="f f-select">
            <select
              value={first.blend ?? "normal"}
              title="How it mixes with what is under it. Screen makes black clear."
              onChange={(e) => set({ blend: e.target.value as Blend }, "Change blend")}
            >
              {BLEND_GROUPS.map((g) => {
                const options = g.blends.map((b) => (
                  <option key={b} value={b}>
                    {BLEND_NAMES[b]}
                  </option>
                ));
                return g.label ? (
                  <optgroup key={g.label} label={g.label}>
                    {options}
                  </optgroup>
                ) : (
                  options
                );
              })}
            </select>
            <svg
              className="f-chevron"
              width="10"
              height="10"
              viewBox="0 0 10 10"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M2 3.5l3 3 3-3" />
            </svg>
          </label>
        </div>
      </div>

      {hasMedia && <EffectsSection els={els} />}

      {one && !isSound(one) && <LayerMaskSection el={one} />}

      {one?.mask && (
        <div className="sec">
          <h4>Mask</h4>
          <div className="field">
            <NumField label="Soft edge" value={one.maskFeather} min={0} onCommit={(n) => set({ maskFeather: n }, "Change soft edge")} onDrag={(n) => preview({ maskFeather: n })} />
            <NumField label="Grow" value={one.maskGrow} onCommit={(n) => set({ maskGrow: n }, "Change mask size")} onDrag={(n) => preview({ maskGrow: n })} />
          </div>
          <div className="gap" />
          <Seg value={one.maskInvert ? "out" : "in"} options={[["in", "Show inside"], ["out", "Show outside"]]} onPick={(v) => set({ maskInvert: v === "out" }, "Turn the mask inside out")} />
        </div>
      )}

      {!allText && !allGroups && (
        <div className="sec">
          <h4>Shadow</h4>
          {first.shadow ? (
            <>
              <div className="field">
                <NumField label="X" value={first.shadow.x} onCommit={(n) => set({ shadow: { ...first.shadow!, x: n } }, "Change shadow")} onDrag={(n) => preview({ shadow: { ...first.shadow!, x: n } })} />
                <NumField label="Y" value={first.shadow.y} onCommit={(n) => set({ shadow: { ...first.shadow!, y: n } }, "Change shadow")} onDrag={(n) => preview({ shadow: { ...first.shadow!, y: n } })} />
                <NumField label="Blur" value={first.shadow.blur} min={0} onCommit={(n) => set({ shadow: { ...first.shadow!, blur: n } }, "Change shadow")} onDrag={(n) => preview({ shadow: { ...first.shadow!, blur: n } })} />
              </div>
              <div className="gap" />
              <ColorField value={first.shadow.color} onCommit={(c) => c && set({ shadow: { ...first.shadow!, color: c } }, "Change shadow")} onPreview={(c) => preview({ shadow: { ...first.shadow!, color: c } })} />
              <div className="gap" />
              <div className="linkbtn" onClick={() => set({ shadow: null }, "Remove shadow")}>
                Remove shadow
              </div>
            </>
          ) : (
            <div className="linkbtn" onClick={() => set({ shadow: { x: 0, y: 8, blur: 24, color: "#00000040" } }, "Add shadow")}>
              + Add a shadow
            </div>
          )}
        </div>
      )}



      {keyed && scene && <InAndOut el={keyed} scene={scene} />}
      <CommentsList />
    </SidePanel>
  );
}
