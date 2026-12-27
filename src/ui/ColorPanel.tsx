import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "./dialog";
import { dispatch } from "../state/store";
import type { El } from "../document/types";
import { canGrade, isNeutral, neutralGrade } from "../document/grade";
import type { GradeNumber } from "../document/grade";
import { lookFailed } from "../canvas/grade";
import { CurvesBox, GradeSlider, OneColour, SkinBox } from "./ColorTools";
import { ColourWheels } from "./ColourWheels";
import SidePanel from "./SidePanel";

const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;
/** The few that do almost everything, under the names a person grading uses. */
const FEW: { key: GradeNumber; label: string }[] = [
  { key: "exposure", label: "Brightness" },
  { key: "highlights", label: "Highlights" },
  { key: "contrast", label: "Contrast" },
  { key: "saturation", label: "Saturation" },
  { key: "temperature", label: "Warmth" },
  { key: "hue", label: "Hue" },
  { key: "vignette", label: "Vignette" },
];
/** The rest stay out of the way, and show only on a picture that already uses them, so that work can still be changed. */
const REST: GradeNumber[] = ["tint", "shadows", "whites", "blacks", "vibrance"];

/** The Color tab's panel: the colour of the picked pictures and clips. */
export default function ColorPanel({ els, every, top, brush }: { els: El[]; every?: string; top: React.ReactNode; brush?: React.ReactNode }) {
  const graded = els.filter(canGrade);
  const [problem, setProblem] = useState("");
  if (graded.length === 0) {
    return (
      <SidePanel side="right" top={top}>
        {brush}
        <div className="panel-title">Colour</div>
        <div className="empty pad">{every !== undefined ? "There are no pictures or clips in this scene yet." : els.length ? "Only pictures and clips have colour to change here." : "Pick a picture or a clip to change its colour."}</div>
      </SidePanel>
    );
  }
  const ids = graded.map((e) => e.id);
  const grade = { ...neutralGrade(), ...(graded[0].grade ?? {}) };

  const loadLook = async () => {
    setProblem("");
    const picked = await open({ multiple: false, title: "Load a look", filters: [{ name: "Look (.cube)", extensions: ["cube"] }] });
    if (typeof picked !== "string") return;
    try {
      const kept = await invoke<string>("look_keep", { path: picked });
      dispatch("set_grade", { ids, grade: { look: kept, lookAmount: 1 }, label: `Use the look ${fileName(kept)}` });
    } catch (e) {
      setProblem(String(e));
    }
  };

  return (
    <SidePanel side="right" top={top}>
      {brush}
      <div className="panel-title">{every !== undefined ? `Every clip in ${every || "this scene"}` : graded.length === 1 ? graded[0].name : `${graded.length} pictures and clips`}</div>
      <div className="sec grade-top">
        <button className="mini" disabled={graded.every((e) => isNeutral(e.grade))} onClick={() => dispatch("set_grade", { ids, grade: null })}>
          Reset colour
        </button>
      </div>
      <div className="sec">
        {FEW.map((f) => (
          <GradeSlider key={f.key} ids={ids} grade={grade} k={f.key} label={f.label} />
        ))}
        {REST.filter((key) => graded.some((e) => (e.grade?.[key] ?? 0) !== 0)).map((key) => (
          <GradeSlider key={key} ids={ids} grade={grade} k={key} />
        ))}
      </div>
      <ColourWheels ids={ids} grade={grade} />
      <CurvesBox ids={ids} grade={grade} />
      <OneColour ids={ids} grade={grade} />
      <SkinBox ids={ids} grade={grade} />
      <div className="sec">
        <h4>Look</h4>
        {grade.look ? (
          <>
            <div className="grade-look">
              <span title={grade.look}>{fileName(grade.look)}</span>
              <button className="mini" onClick={() => dispatch("set_grade", { ids, grade: { look: "" }, label: "Remove the look" })}>
                Remove
              </button>
            </div>
            {lookFailed(grade.look) && <div className="grade-problem">This look could not be read. Load it again.</div>}
            <GradeSlider ids={ids} grade={grade} k="lookAmount" />
          </>
        ) : (
          <button className="mini wide" onClick={loadLook}>
            Load a look (.cube)
          </button>
        )}
        {problem && <div className="grade-problem">{problem}</div>}
      </div>
    </SidePanel>
  );
}
