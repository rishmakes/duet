import { useState } from "react";
import { useStore } from "../state/store";
import { useDismiss } from "./useDismiss";
import Icon from "./Icons";
import { useLayout } from "./layout";
import { togglePreviewFull } from "./tildeFull";

const send = (name: string, detail?: unknown) => window.dispatchEvent(new CustomEvent(name, { detail }));

/** The zoom of the canvas or preview it sits on: the percentage, and a menu to fit it or set a level. With `fit` (the preview), a button beside it brings the scene back to the middle in one click, and another fills the window with the preview. */
export default function ZoomControl({ fit }: { fit?: () => void }) {
  const zoom = useStore((s) => s.viewport.zoom);
  const full = useLayout((d) => d.canvasMax);
  const [open, setOpen] = useState(false);
  useDismiss(open, () => setOpen(false), ".zoom-control");
  return (
    <div className="zoom-control" onPointerDown={(e) => e.stopPropagation()}>
      {fit && (
        <button className="pill zoom-fit" data-name="fit-scene" aria-label="Fit the scene" title="Fit the scene" onClick={fit}>
          <Icon name="fit" size={15} />
        </button>
      )}
      <button className="pill" data-name="zoom-control" onClick={() => setOpen(!open)} title="Zoom this view">
        {Math.round(zoom * 100)}%
      </button>
      {/* the preview fills the window and comes back, for those who never press ~ (the creator, 26 Dec) */}
      {fit && (
        <button className="pill zoom-fit" data-name="preview-full" aria-label={full ? "Back" : "Full screen"} title={full ? "Back (~)" : "Full screen (~)"} onClick={togglePreviewFull}>
          <Icon name={full ? "unfull" : "full"} size={15} />
        </button>
      )}
      {open && (
        <div className="zmenu up" onClick={() => setOpen(false)}>
          <div onClick={() => send("duet:fit")}>
            Show everything <kbd>Shift 1</kbd>
          </div>
          <div onClick={() => send("duet:fit-selection")}>
            Show what's picked <kbd>Shift 2</kbd>
          </div>
          {[0.25, 0.5, 1, 2].map((z) => (
            <div key={z} onClick={() => send("duet:zoom", z)}>
              {z * 100}%
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
