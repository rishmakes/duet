import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { El } from "../document/types";
import { FPS_CHOICES, fpsOf } from "../document/time";
import { dispatch } from "../state/store";
import { NumField, fieldValue, setField } from "./NumField";
import { ColorField } from "./ColorPicker";
import Icon from "./Icons";

/**
 * A scene's settings in one place (#418), in a box in the middle of Duet, like a composition's settings. The scene's
 * name on the left of the timeline bar and the named button on its right both open it. Name, size, length, frames a
 * second and background change at once, each through the command the rest of Duet uses, so each is one step to undo.
 */
let open = false;
const heard = new Set<() => void>();
const setOpen = (on: boolean) => {
  open = on;
  heard.forEach((f) => f());
};
const useOpen = () =>
  useSyncExternalStore(
    (f) => (heard.add(f), () => heard.delete(f)),
    () => open,
    () => open,
  );

/** The scene's name, on the left of the timeline bar: it says which scene this is, and opens its settings. */
export function SceneName({ scene }: { scene: El }) {
  const on = useOpen();
  return (
    <button className={`time-scene ${on ? "open" : ""}`} data-name="time-scene" title={`This timeline shows "${scene.name}". Click for its settings`} onClick={() => setOpen(true)}>
      {scene.name}
    </button>
  );
}

/** The named button on the right of the timeline bar, and the box both open. */
export default function SceneSettings({ scene }: { scene: El }) {
  const on = useOpen();
  return (
    <>
      <button className={`pill scene-set-btn ${on ? "open" : ""}`} data-name="scene-settings-btn" title="Size, length, frames a second and background of this scene" onClick={() => setOpen(true)}>
        <Icon name="settings" size={14} />
        Scene settings
      </button>
      {on && createPortal(<SceneFields scene={scene} close={() => setOpen(false)} />, document.body)}
    </>
  );
}

export function SceneFields({ scene, close }: { scene: El; close: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [close]);
  const [name, setName] = useState(scene.name);
  const rename = () => {
    const n = name.trim();
    if (n && n !== scene.name) dispatch("set_props", { ids: [scene.id], props: { name: n }, label: "Rename scene" });
    else setName(scene.name);
  };
  const fps = fpsOf(scene);
  return (
    // a press on the dimmed space around the box closes it; the colour picker, drawn outside the box, does not
    <div className="sheet-back" data-name="scene-settings" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="sheet scene-card" role="dialog" aria-label="Scene settings">
        <div className="sheet-title">Scene settings</div>
        <label className="f scene-name">
          <span>Name</span>
          <input data-name="scene-name" value={name} onChange={(e) => setName(e.target.value)} onBlur={rename} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
        </label>
        <div className="field">
          <NumField label="W" diamond={false} value={fieldValue(scene, "width")} min={1} onCommit={(n) => setField([scene.id], scene, "width", n)} />
          <NumField label="H" diamond={false} value={fieldValue(scene, "height")} min={1} onCommit={(n) => setField([scene.id], scene, "height", n)} />
        </div>
        {scene.followsFootage ? (
          <div className="scene-row">
            <span>Length</span>
            <span className="scene-quiet">{Math.round(scene.duration * 10) / 10} s, follows the footage</span>
          </div>
        ) : (
          <NumField label="Length" unit="s" diamond={false} value={Math.round(scene.duration * 100) / 100} min={0.1} onCommit={(seconds) => dispatch("set_duration", { id: scene.id, seconds })} />
        )}
        <div className="scene-row">
          <span>Frames a second</span>
          <div className="pill time-look" data-name="scene-fps">
            {FPS_CHOICES.map((n) => (
              <button key={n} className={n === fps ? "active" : ""} data-name={`fps-${n}`} onClick={() => dispatch("set_fps", { id: scene.id, fps: n })}>
                {n}
              </button>
            ))}
          </div>
        </div>
        <div className="scene-row">
          <span>Background</span>
          <ColorField value={scene.fill ?? null} onCommit={(c) => c && dispatch("set_props", { ids: [scene.id], props: { fill: c }, label: "Change scene background" })} />
        </div>
        <div className="sheet-actions">
          <button className="mini primary" data-name="scene-settings-done" onClick={close}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
