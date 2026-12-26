import { afterEach, describe, expect, it, vi } from "vitest";
import { zoomToElements } from "./CanvasView";
import { dispatch, getState, resetStore, setViewport } from "../state/store";

afterEach(() => {
  vi.unstubAllGlobals();
  resetStore();
});

describe("a new view size frames the scene at once (the creator, 26 Dec)", () => {
  it("full screen sets the zoom in one go: no glide left to show the percentage counting", () => {
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => {});
    dispatch("create_element", { type: "frame", id: "s", x: 0, y: 0, width: 1280, height: 720 });
    setViewport({ x: 0, y: 0, zoom: 0.3 });
    zoomToElements(["s"], 1400, 800, true);
    const now = getState().viewport.zoom;
    expect(now).toBeGreaterThan(0.9);
    setViewport({ x: 0, y: 0, zoom: 0.3 });
    zoomToElements(["s"], 1400, 800); // a click on Fit still glides, so it starts where it was
    expect(getState().viewport.zoom).toBe(0.3);
  });
});
