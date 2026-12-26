import { describe, expect, it } from "vitest";
import { tildeChange, togglePreviewFull, toggleTimeFull } from "./tildeFull";
import { getLayout } from "./layout";

const none = { chatFull: false, timeMax: false, canvasMax: false, panelMax: null };

describe("tilde fills the window with the part under the pointer", () => {
  it("the timeline, the picture or the chat, by where the pointer is", () => {
    expect(tildeChange(none, "`", "time", false)).toEqual({ timeMax: true });
    expect(tildeChange(none, "~", "canvas", false)).toEqual({ canvasMax: true });
    expect(tildeChange(none, "`", "chat", false)).toEqual({ chatFull: true });
    expect(tildeChange(none, "`", null, false)).toBeNull();
  });

  it("a side panel too: Media, Layers and the rest on the left, Properties on the right (the creator, 26 Dec)", () => {
    expect(tildeChange(none, "`", "left", false)).toEqual({ panelMax: "left" });
    expect(tildeChange(none, "`", "right", false)).toEqual({ panelMax: "right" });
    expect(tildeChange({ ...none, panelMax: "left" }, "`", "left", false)).toEqual(none);
  });

  it("tilde again or Escape brings everything back", () => {
    const full = { ...none, timeMax: true };
    expect(tildeChange(full, "`", "time", false)).toEqual(none);
    expect(tildeChange(full, "Escape", null, false)).toEqual(none);
    expect(tildeChange(none, "Escape", null, false)).toBeNull();
  });

  it("keeps the key while typing in a box, and ignores other keys", () => {
    expect(tildeChange(none, "`", "time", true)).toBeNull();
    expect(tildeChange(none, "a", "time", false)).toBeNull();
  });
  it("the menu fills the window with the timeline, and the preview's own button with the preview, and both bring it back (#385)", () => {
    const was = getLayout().timeMax;
    toggleTimeFull();
    expect(getLayout().timeMax).toBe(!was);
    toggleTimeFull();
    expect(getLayout().timeMax).toBe(was);
    togglePreviewFull();
    expect(getLayout().canvasMax).toBe(true);
    togglePreviewFull();
    expect(getLayout().canvasMax).toBe(false);
  });
});
