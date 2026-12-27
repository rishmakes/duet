import { useEffect, useRef, useState } from "react";
import { currentDoc, dispatch, dragCancel, dragPreview } from "../state/store";
import { WHEELS, neutralGrade, wheelPush } from "../document/grade";
import type { Grade, GradeNumber } from "../document/grade";

const SIZE = 76;
const R = SIZE / 2 - 4;

/** The wheel's own picture: each spot shows the colour a push that way gives, from the same maths the grade uses. */
function paintWheel(c: HTMLCanvasElement) {
  const px = SIZE * 2;
  c.width = c.height = px;
  const ctx = c.getContext("2d");
  if (!ctx) return;
  const img = ctx.createImageData(px, px);
  const mid = px / 2;
  const r = (R / SIZE) * px;
  for (let j = 0; j < px; j++) {
    for (let i = 0; i < px; i++) {
      const x = (i + 0.5 - mid) / r;
      const y = (mid - j - 0.5) / r;
      const d = Math.hypot(x, y);
      if (d > 1.02) continue;
      const push = wheelPush(x * 100, y * 100);
      const o = (j * px + i) * 4;
      push.forEach((v, n) => (img.data[o + n] = Math.round(255 * Math.min(1, Math.max(0, 0.42 + v * 0.75)))));
      img.data[o + 3] = Math.round(255 * Math.min(1, (1.02 - d) * 40));
    }
  }
  ctx.putImageData(img, 0, 0);
}

/** One wheel: drag anywhere on it to push that part of the picture toward a colour (the dot moves at half the pointer's pace, Shift for finer), double click to put it back. The slider under it makes that part darker or brighter. */
function Wheel({ ids, grade, w }: { ids: string[]; grade: Grade; w: (typeof WHEELS)[number] }) {
  const pic = useRef<HTMLCanvasElement>(null);
  const [live, setLive] = useState<[number, number] | null>(null);
  useEffect(() => {
    if (pic.current) paintWheel(pic.current);
  }, []);
  const [x, y] = live ?? [grade[w.x], grade[w.y]];
  const kept = (k: GradeNumber) => currentDoc().elements[ids[0]]?.grade?.[k] ?? neutralGrade()[k];
  const keep = (change: Partial<Record<GradeNumber, number>>, label: string) => {
    dragCancel();
    if (Object.entries(change).some(([k, v]) => kept(k as GradeNumber) !== v)) dispatch("set_grade", { ids, grade: change, label });
  };
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0 || e.detail > 1) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // a pointer the system does not know (a test hand) cannot be held, and the drag works without it
    }
    let last = { x: e.clientX, y: e.clientY };
    let at: [number, number] = [grade[w.x], grade[w.y]];
    let moved = false;
    const move = (ev: PointerEvent) => {
      const pace = (ev.shiftKey ? 0.1 : 0.5) * (100 / R);
      let nx = at[0] + (ev.clientX - last.x) * pace;
      let ny = at[1] - (ev.clientY - last.y) * pace;
      const d = Math.hypot(nx, ny);
      if (d > 100) [nx, ny] = [(nx / d) * 100, (ny / d) * 100];
      last = { x: ev.clientX, y: ev.clientY };
      at = [Math.round(nx * 10) / 10, Math.round(ny * 10) / 10];
      moved = true;
      setLive(at);
      dragPreview("set_grade", { ids, grade: { [w.x]: at[0], [w.y]: at[1] } });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setLive(null);
      if (moved) keep({ [w.x]: at[0], [w.y]: at[1] }, `Change the ${w.label.toLowerCase()} colour`);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const level = grade[w.level];
  return (
    <div className={`wheel${x || y || level ? " moved" : ""}`} data-name={`wheel-${w.key}`}>
      <div className="wheel-face" aria-label={`${w.label} wheel`} onPointerDown={down} onDoubleClick={() => keep({ [w.x]: 0, [w.y]: 0 }, `Put back the ${w.label.toLowerCase()} colour`)} title="Drag to push toward a colour. Shift for finer. Double click to put it back.">
        <canvas ref={pic} style={{ width: SIZE, height: SIZE }} />
        <span className="wheel-dot" style={{ left: SIZE / 2 + (x / 100) * R, top: SIZE / 2 - (y / 100) * R }} />
      </div>
      <input
        type="range"
        aria-label={`${w.label} brightness`}
        title={`${w.label}: darker or brighter. Double click to put it back.`}
        min={-100}
        max={100}
        step={1}
        value={level}
        onInput={(e) => dragPreview("set_grade", { ids, grade: { [w.level]: parseFloat(e.currentTarget.value) } })}
        onPointerUp={(e) => keep({ [w.level]: parseFloat(e.currentTarget.value) }, `Change the ${w.label.toLowerCase()} brightness`)}
        onKeyUp={(e) => keep({ [w.level]: parseFloat(e.currentTarget.value) }, `Change the ${w.label.toLowerCase()} brightness`)}
        onDoubleClick={() => keep({ [w.level]: 0 }, `Put back the ${w.label.toLowerCase()} brightness`)}
      />
      <span className="wheel-name">{w.label}</span>
    </div>
  );
}

/** Colour wheels: the dark, middle and bright parts of the picture, each pushed toward a colour and made darker or brighter on its own (#506). */
export function ColourWheels({ ids, grade }: { ids: string[]; grade: Grade }) {
  return (
    <div className="sec">
      <h4>Colour wheels</h4>
      <div className="wheels">
        {WHEELS.map((w) => (
          <Wheel key={w.key} ids={ids} grade={grade} w={w} />
        ))}
      </div>
    </div>
  );
}
