import { useState } from "react";
import Choose from "./Choose";

/** Common frame rates; anything else is typed in as Custom. */
const FPS_CHOICES = [24, 25, 30, 60];

const OPTIONS = [{ name: "", options: [...FPS_CHOICES.map((n) => ({ value: String(n), label: `${n} fps` })), { value: "custom", label: "Custom" }] }];

/** The one place a video's frame rate is picked: the common ones in a list, or Custom to type any from 1 to 120. */
export default function FpsPick({ fps, onChange, disabled }: { fps: number; onChange: (fps: number) => void; disabled?: boolean }) {
  const [custom, setCustom] = useState(() => !FPS_CHOICES.includes(fps));
  return (
    <span className="fps-pick">
      <Choose
        name="export-fps"
        value={custom ? "custom" : String(fps)}
        groups={OPTIONS}
        disabled={disabled}
        onChange={(v) => {
          setCustom(v === "custom");
          if (v !== "custom") onChange(Number(v));
        }}
      />
      {custom && (
        <input
          data-name="export-fps-custom"
          type="number"
          min={1}
          max={120}
          step={1}
          defaultValue={fps}
          disabled={disabled}
          aria-label="Frames per second"
          onChange={(e) => {
            const n = Math.round(Number(e.target.value));
            if (n >= 1 && n <= 120) onChange(n);
          }}
        />
      )}
    </span>
  );
}
