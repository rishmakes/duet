import { afterEach, describe, expect, it, vi } from "vitest";
import { glideTo } from "./CanvasView";
import { drawGrid } from "./render";
import { getState, resetStore, setViewport } from "../state/store";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetStore();
});

describe("the Windows freeze (#518)", () => {
  it("a glide never runs backwards, even when a frame's time is from before it began", () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
    vi.spyOn(performance, "now").mockReturnValue(1000);
    setViewport({ x: 0, y: 0, zoom: 0.3 });
    glideTo({ x: 0, y: 0, zoom: 3 });
    // the frame began 50 ms before the glide was asked for: the zoom went to -2.27 and the canvas froze
    frames.shift()!(950);
    expect(getState().viewport.zoom).toBe(0.3);
    frames.shift()!(1100);
    const mid = getState().viewport.zoom;
    expect(mid).toBeGreaterThan(0.3);
    expect(mid).toBeLessThan(3);
    frames.shift()!(1300);
    expect(getState().viewport.zoom).toBe(3);
  });

  it("the dot grid always finishes, whatever the zoom", () => {
    const ctx = { fillStyle: "", fillRect: vi.fn() } as unknown as CanvasRenderingContext2D;
    for (const zoom of [-0.34, 0, Number.NaN]) {
      setViewport({ x: 0, y: 0, zoom });
      drawGrid(ctx, getState(), 400, 300);
    }
    expect(ctx.fillRect).not.toHaveBeenCalled();
    setViewport({ x: 0, y: 0, zoom: 1 });
    drawGrid(ctx, getState(), 400, 300);
    expect(ctx.fillRect).toHaveBeenCalled();
  });
});
