import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { dispatch, dragCancel, dragPreview, getState, useStore, workDoc } from "../state/store";
import { SPOKEN_COLOURS, captionsIn, lookOf } from "../document/captions";
import { NameField } from "./CaptionLooks";
import { saveStyle } from "./customLooks";
import type { El, Plate, Shadow } from "../document/types";
import FontPicker from "./FontPicker";
import { fetchFamily } from "../project/fonts";
import { ColorField } from "./ColorPicker";
import CommentsList from "./CommentsList";
import SidePanel from "./SidePanel";

/**
 * Customize (#404): the right panel while captions are the work, either with the Caption styles tab open
 * or with a caption picked. Every change here reaches every caption in the video, so a video has one
 * caption style. Font, spoken word, size and colour are always out; the rest waits behind closed rows.
 */

/** The second font a caption starts with: a free hand-written one, fetched the first time it is used. */
const SECOND_FONT = "Dancing Script";

const COLOURS = ["#ffffff", "#111013", "#e5383b", "#ffe14d", "#e6ff3d", "#2f7bff"];

type Props = Partial<Omit<El, "id" | "type" | "parentId" | "childIds">>;

/**
 * Whether letting go of a slider changed anything. While dragging, the value shown is already the preview,
 * so it is checked against the value from before the drag; checked against the preview, a drag was never
 * kept (#404).
 */
export const slidTo = (before: number | null, value: number, n: number) => Number.isFinite(n) && n !== (before ?? value);

/** A value picked on a slider, or typed exactly in the box beside it. */
function Slide({ label, value, min, max, step = 1, onPreview, onCommit, name }: { label: string; value: number; min: number; max: number; step?: number; onPreview: (n: number) => void; onCommit: (n: number) => void; name: string }) {
  const [typed, setTyped] = useState(String(value));
  useEffect(() => setTyped(String(value)), [value]);
  const [moving, setMoving] = useState<number | null>(null);
  const shown = moving ?? value;
  // the value before the drag: while dragging, `value` already shows the preview, so it cannot say whether anything changed
  const before = useRef<number | null>(null);
  const commit = (n: number) => {
    setMoving(null);
    const changed = slidTo(before.current, value, n);
    before.current = null;
    if (changed) onCommit(n);
    else dragCancel();
  };
  return (
    <div className="cz-row">
      <div className="cz-label">{label}</div>
      <div className="cz-slide">
        <input
          type="range"
          data-name={`${name}-slider`}
          min={min}
          max={Math.max(max, value)}
          step={step}
          value={shown}
          onChange={(e) => {
            const n = Number(e.target.value);
            if (before.current === null) before.current = value;
            setMoving(n);
            onPreview(n);
          }}
          onPointerUp={(e) => commit(Number((e.target as HTMLInputElement).value))}
          onKeyUp={(e) => commit(Number((e.target as HTMLInputElement).value))}
        />
        <input
          className="cz-num"
          data-name={name}
          value={moving ?? typed}
          onChange={(e) => setTyped(e.target.value)}
          onBlur={() => commit(Number(typed))}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") setTyped(String(value));
          }}
        />
      </div>
    </div>
  );
}

/** One choice out of a few, side by side. */
function Pick<T extends string>({ value, options, onPick, name }: { value: T; options: [T, string][]; onPick: (v: T) => void; name: string }) {
  return (
    <div className="cz-pick" role="group">
      {options.map(([v, label]) => (
        <button key={v} type="button" data-name={`${name}-${v}`} className={value === v ? "on" : ""} aria-pressed={value === v} onClick={() => value !== v && onPick(v)}>
          {label}
        </button>
      ))}
    </div>
  );
}

/** A row of colour dots; any other colour is typed or picked in the field after them. */
function Dots({ value, colours, onPick, none, rainbow, name }: { value: string | null | undefined; colours: string[]; onPick: (c: string | null) => void; none?: boolean; rainbow?: { on: boolean; pick: () => void }; name: string }) {
  const now = rainbow?.on ? "" : (value ?? "").toLowerCase();
  return (
    <div className="cz-dots">
      {none && <button type="button" className={`cz-dot none${!now ? " on" : ""}`} data-name={`${name}-none`} title="None" onClick={() => onPick(null)} />}
      {rainbow && <button type="button" className={`cz-dot rainbow${rainbow.on ? " on" : ""}`} data-name={`${name}-rainbow`} title="Rainbow" onClick={rainbow.pick} />}
      {colours.map((c) => (
        <button key={c} type="button" className={`cz-dot${now === c ? " on" : ""}`} data-name={`${name}-${c.slice(1)}`} style={{ background: c }} title={c} onClick={() => onPick(c)} />
      ))}
    </div>
  );
}

/** A closed row that opens what it holds. */
function Fold({ title, name, children }: { title: string; name: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`cz-fold${open ? " open" : ""}`}>
      <button type="button" className="cz-fold-head" data-name={`customize-${name}`} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>{title}</span>
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3.5 2l3 3-3 3" />
        </svg>
      </button>
      {open && <div className="cz-fold-body">{children}</div>}
    </div>
  );
}

/** Keeps the look the captions have now among your styles, under a name asked for in place of the button. */
function SaveAsMine({ style }: { style: () => Partial<El> }) {
  const [naming, setNaming] = useState(false);
  return naming ? (
    <NameField className="cz-save-name" onDone={(n) => (n && saveStyle(style(), n), setNaming(false))} />
  ) : (
    <button type="button" className="pill cz-save" data-name="save-as-my-style" onClick={() => setNaming(true)}>
      Save as my style
    </button>
  );
}

const round = (n: number) => Math.round(n * 100) / 100;

export default function CaptionCustomize({ top }: { top: ReactNode }) {
  // follow every change, so the values shown are the captions' own
  useStore((s) => s.timeline[s.cursor]);
  useStore((s) => s.transientDoc);
  const sceneId = useStore((s) => s.clock.scene);
  const doc = workDoc();
  const ids = captionsIn(doc, sceneId);
  const first = doc.elements[ids[0]];
  const frame = sceneId ? doc.elements[sceneId] : null;

  if (!first || !frame) {
    return (
      <SidePanel side="right" top={top} className="customize" name="customize">
        <div className="cz-head">
          <div className="cz-title">Customize</div>
          <div className="cz-sub">This video has no captions yet.</div>
        </div>
        <div className="cz-body">
          <button className="pill" data-name="make-captions" onClick={() => window.dispatchEvent(new Event("duet:auto-captions"))}>
            Make captions
          </button>
          <div className="hint2">Duet listens to what is said and writes it on the video. Then pick a style on the left and change it here.</div>
        </div>
      </SidePanel>
    );
  }

  const all = () => captionsIn(workDoc(), getState().clock.scene);
  const set = (props: Props, label: string) => dispatch("set_props", { ids: all(), props, label });
  const preview = (props: Props) => dragPreview("set_props", { ids: all(), props });
  const k = Math.min(frame.width, frame.height) / 1080;
  const px = (n: number) => Math.max(1, Math.round(n * k));
  const lights = !!first.spoken?.length;
  // how many words the captions hold now: the most any one of them has
  const perNow = Math.min(6, Math.max(1, ...ids.map((id) => doc.elements[id].text.split(/\s+/).filter(Boolean).length)));
  const spoken = !first.spokenFill ? "none" : first.spokenBox ? "highlight" : first.spokenBold ? "bold" : "colour";
  const plate = first.plate;
  const setPlate = (p: Partial<Plate>, label: string) => plate && set({ plate: { ...plate, ...p } }, label);
  const shadow = first.shadow;
  const glow = !!shadow && !shadow.x && !shadow.y;
  const copies = first.copies;
  const shape = first.sticker ? "sticker" : first.drawnBox ? "drawn" : !plate ? "none" : plate.each ? "each" : "line";
  const setShadow = (p: Partial<Shadow>, label: string) => shadow && set({ shadow: { ...shadow, ...p } }, label);
  // how high the captions sit, as a share of the video's height, measured at their middle
  const middle = Math.round(((first.y + first.height / 2) / frame.height) * 100);
  const moveTo = (pc: number) => {
    const ids = all();
    const el = workDoc().elements[ids[0]];
    if (el) dispatch("move_elements", { ids, dx: 0, dy: Math.round((pc / 100) * frame.height - (el.y + el.height / 2)) });
  };

  return (
    <SidePanel side="right" top={top} className="customize" name="customize">
      <div className="cz-head cz-head-save">
        <div>
          <div className="cz-title">Customize</div>
          <div className="cz-sub">Every caption in this video</div>
        </div>
        <SaveAsMine style={() => lookOf(first, frame)} />
      </div>
      <div className="cz-body">
        <div className="cz-row">
          <div className="cz-label">Font</div>
          <FontPicker value={first.fontFamily} onCommit={(v) => set({ fontFamily: v }, "Change caption font")} />
        </div>

        <div className="cz-row">
          <div className="cz-label">Second font</div>
          <Pick
            value={first.font2 && first.font2Words ? first.font2Words : "none"}
            name="font2-words"
            options={[["none", "None"], ["last", "Last word"], ["short", "Short words"]]}
            onPick={(v) => {
              if (v === "none") return set({ font2: undefined, font2Words: undefined }, "Take out the second font");
              const font2 = first.font2 || SECOND_FONT;
              void fetchFamily(font2);
              set({ font2, font2Words: v }, v === "last" ? "Last word in a second font" : "Short words in a second font");
            }}
          />
          {first.font2 && first.font2Words && <FontPicker value={first.font2} onCommit={(v) => v && set({ font2: v }, "Change the second font")} />}
        </div>

        {lights && (
          <div className="cz-row">
            <div className="cz-label">Spoken word</div>
            <Pick
              value={spoken}
              name="spoken-way"
              options={[["none", "None"], ["colour", "Colour"], ["highlight", "Highlight"], ["bold", "Bold"]]}
              onPick={(v) =>
                set(
                  { spokenFill: v === "none" ? "" : first.spokenFill || SPOKEN_COLOURS[0], spokenBox: v === "highlight", spokenBold: v === "bold" },
                  v === "none" ? "Stop lighting the spoken word" : v === "bold" ? "Make the spoken word bold" : v === "highlight" ? "Highlight the spoken word" : "Light the spoken word",
                )
              }
            />
            {/* the colour it is lit in, or the box behind it */}
            {(spoken === "colour" || spoken === "highlight") && (
              <div className="cz-colour">
                <Dots value={first.spokenFill} colours={SPOKEN_COLOURS} name="spoken" onPick={(c) => c && set({ spokenFill: c }, "Change spoken word colour")} />
                <ColorField value={first.spokenFill!} onCommit={(c) => c && set({ spokenFill: c }, "Change spoken word colour")} onPreview={(c) => preview({ spokenFill: c })} />
              </div>
            )}
          </div>
        )}

        {lights && (
          <div className="cz-row">
            <div className="cz-label">Words arrive</div>
            <Pick
              value={first.arrive ?? "all"}
              name="arrive"
              options={[["all", "All at once"], ["word", "One by one"], ["pop", "Pop in"]]}
              onPick={(v) => set({ arrive: v === "all" ? undefined : v }, v === "all" ? "Show caption words all at once" : v === "pop" ? "Pop caption words in" : "Show caption words one by one")}
            />
          </div>
        )}

        <Slide label="Size" name="caption-size" value={first.fontSize} min={px(20)} max={px(200)} onPreview={(n) => preview({ fontSize: n })} onCommit={(n) => set({ fontSize: Math.max(1, n) }, "Change caption size")} />

        <div className="cz-row">
          <div className="cz-label">Colour</div>
          <div className="cz-colour">
            <Dots
              value={first.fill}
              colours={COLOURS}
              name="colour"
              rainbow={{ on: !!first.rainbow, pick: () => !first.rainbow && set({ rainbow: true }, "Make the captions rainbow") }}
              onPick={(c) => c && set({ fill: c, rainbow: undefined }, "Change caption colour")}
            />
            <ColorField value={first.fill} onCommit={(c) => c && set({ fill: c, rainbow: undefined }, "Change caption colour")} onPreview={(c) => preview({ fill: c, rainbow: undefined })} />
          </div>
        </div>
      </div>

      <Fold title="Lines and alignment" name="lines">
        <div className="cz-row">
          <div className="cz-label">Words on screen</div>
          <Pick
            value={String(perNow)}
            name="per"
            options={["1", "2", "3", "4", "5", "6"].map((n) => [n, n] as [string, string])}
            onPick={(v) => sceneId && dispatch("split_captions", { sceneId, per: Number(v) })}
          />
        </div>
        <div className="cz-row">
          <div className="cz-label">Lines</div>
          <Pick
            value={first.breaks ?? "fit"}
            name="breaks"
            options={[["fit", "Fit"], ["two", "Two lines"], ["stack", "Word under word"]]}
            onPick={(v) => set({ breaks: v === "fit" ? undefined : v }, v === "stack" ? "One word under another" : v === "two" ? "Captions in two lines" : "Captions fit their room")}
          />
        </div>
        <div className="cz-row">
          <div className="cz-label">Alignment</div>
          <Pick value={first.textAlign} name="align" options={[["left", "Left"], ["center", "Centre"], ["right", "Right"]]} onPick={(textAlign) => set({ textAlign }, "Change caption alignment")} />
        </div>
        <div className="cz-row">
          <div className="cz-label">Letters</div>
          <Pick value={first.caps ? "caps" : "as-said"} name="caps" options={[["as-said", "As said"], ["caps", "CAPITALS"]]} onPick={(v) => set({ caps: v === "caps" }, "Change capitals")} />
        </div>
        <Slide label="Line height" name="caption-line" value={round(first.lineHeight || 1.2)} min={0.8} max={2.4} step={0.05} onPreview={(n) => preview({ lineHeight: n })} onCommit={(n) => set({ lineHeight: n }, "Change caption line height")} />
        <Slide label="Letter spacing" name="caption-spacing" value={round(first.letterSpacing || 0)} min={-px(5)} max={px(20)} onPreview={(n) => preview({ letterSpacing: n })} onCommit={(n) => set({ letterSpacing: n }, "Change caption letter spacing")} />
      </Fold>

      <Fold title="Shape around words" name="shape">
        <div className="cz-row">
          <Pick
            value={shape}
            name="shape"
            options={[["none", "None"], ["line", "Each line"], ["each", "Each word"], ["sticker", "Sticker"], ["drawn", "Drawn box"]]}
            onPick={(v) =>
              set(
                {
                  plate: v === "line" || v === "each" ? { fill: plate?.fill ?? "#000000", radius: plate?.radius ?? px(12), padX: plate?.padX ?? px(16), padY: plate?.padY ?? px(8), each: v === "each" } : undefined,
                  sticker: v === "sticker" ? "#ffffff" : undefined,
                  drawnBox: v === "drawn" ? "#ffe14d" : undefined,
                },
                v === "none" ? "Remove the shape around words" : v === "sticker" ? "Make the captions stickers" : v === "drawn" ? "Draw a box round the captions" : "Put a shape around words",
              )
            }
          />
        </div>
        {plate && (
          <>
            <div className="cz-row">
              <div className="cz-label">Shape colour</div>
              <ColorField value={plate.fill} onCommit={(c) => c && setPlate({ fill: c }, "Change shape colour")} onPreview={(c) => preview({ plate: { ...plate, fill: c } })} />
            </div>
            <Slide label="Corners" name="shape-corners" value={plate.radius} min={0} max={px(60)} onPreview={(n) => preview({ plate: { ...plate, radius: n } })} onCommit={(n) => setPlate({ radius: n }, "Change shape corners")} />
          </>
        )}
        {first.sticker && (
          <div className="cz-row">
            <div className="cz-label">Sticker colour</div>
            <ColorField value={first.sticker} onCommit={(c) => c && set({ sticker: c }, "Change sticker colour")} onPreview={(c) => preview({ sticker: c })} />
          </div>
        )}
        {first.drawnBox && (
          <div className="cz-row">
            <div className="cz-label">Pen colour</div>
            <ColorField value={first.drawnBox} onCommit={(c) => c && set({ drawnBox: c }, "Change box colour")} onPreview={(c) => preview({ drawnBox: c })} />
          </div>
        )}
      </Fold>

      <Fold title="Depth and glow" name="depth">
        <div className="cz-row">
          <div className="cz-label">Outline</div>
          <Dots value={first.stroke} colours={["#000000", "#ffffff"]} none name="outline" onPick={(c) => set(c ? { stroke: c, strokeWidth: first.stroke ? first.strokeWidth : px(4) } : { stroke: null }, c ? "Outline the captions" : "Remove the outline")} />
        </div>
        {first.stroke && <Slide label="Outline width" name="outline-width" value={first.strokeWidth} min={1} max={px(16)} onPreview={(n) => preview({ strokeWidth: n })} onCommit={(n) => set({ strokeWidth: n }, "Change outline width")} />}
        <div className="cz-row">
          <div className="cz-label">Depth</div>
          <Pick
            value={copies ? "copies" : !shadow ? "none" : glow ? "glow" : "shadow"}
            name="depth"
            options={[["none", "None"], ["shadow", "Shadow"], ["glow", "Glow"], ["copies", "Copies"]]}
            onPick={(v) =>
              set(
                {
                  shadow: v === "none" || v === "copies" ? null : v === "glow" ? { x: 0, y: 0, blur: px(28), color: shadow?.color ?? "#b49cff" } : { x: 0, y: px(6), blur: px(10), color: shadow?.color ?? "#000000" },
                  copies: v === "copies" ? { n: 2, color: "#2f7bff" } : undefined,
                },
                v === "none" ? "Remove the shadow" : v === "glow" ? "Make the captions glow" : v === "copies" ? "Stack copies behind the captions" : "Give the captions a shadow",
              )
            }
          />
        </div>
        {copies && (
          <>
            <div className="cz-row">
              <div className="cz-label">How many copies</div>
              <Pick value={String(copies.n)} name="copies" options={[["1", "1"], ["2", "2"], ["3", "3"]]} onPick={(v) => set({ copies: { ...copies, n: Number(v) } }, "Change how many copies")} />
            </div>
            <div className="cz-row">
              <div className="cz-label">Copies colour</div>
              <ColorField value={copies.color} onCommit={(c) => c && set({ copies: { ...copies, color: c } }, "Change copies colour")} onPreview={(c) => preview({ copies: { ...copies, color: c } })} />
            </div>
          </>
        )}
        {shadow && (
          <>
            <div className="cz-row">
              <div className="cz-label">{glow ? "Glow colour" : "Shadow colour"}</div>
              <ColorField value={shadow.color} onCommit={(c) => c && setShadow({ color: c }, "Change shadow colour")} onPreview={(c) => preview({ shadow: { ...shadow, color: c } })} />
            </div>
            <Slide label="Softness" name="shadow-blur" value={shadow.blur} min={0} max={px(60)} onPreview={(n) => preview({ shadow: { ...shadow, blur: n } })} onCommit={(n) => setShadow({ blur: n }, "Change shadow softness")} />
            {!glow && <Slide label="Distance" name="shadow-distance" value={shadow.y} min={0} max={px(30)} onPreview={(n) => preview({ shadow: { ...shadow, y: n } })} onCommit={(n) => setShadow({ y: n }, "Change shadow distance")} />}
          </>
        )}
      </Fold>

      <Fold title="Position" name="position">
        <Slide label="Height on screen, %" name="caption-height" value={middle} min={5} max={95} onPreview={() => undefined} onCommit={moveTo} />
        <div className="hint2">0 is the top of the video, 100 the bottom. Drag one caption on the video to move only that one.</div>
      </Fold>

      <CommentsList />
    </SidePanel>
  );
}
