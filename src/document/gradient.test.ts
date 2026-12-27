import { describe, expect, it } from "vitest";
import { gradientColourAt, gradientPlace, gradientStops } from "./types";
import { toSvg } from "./svg";
import { emptyDoc } from "./types";
import { runCommand } from "../commands";

describe("richer gradients: round, and more colours (#15)", () => {
  const g = { from: "#000000", to: "#ffffff", angle: 0, stops: [{ at: 0.8, color: "#ff0000" }, { at: 0.2, color: "#00ff00" }] };
  it("all colours in order, ends included", () => {
    expect(gradientStops(g).map((s) => [s.at, s.color])).toEqual([[0, "#000000"], [0.2, "#00ff00"], [0.8, "#ff0000"], [1, "#ffffff"]]);
  });
  it("a new colour takes the colour already showing at its place", () => {
    expect(gradientColourAt({ from: "#000000", to: "#ffffff", angle: 0 }, 0.5)).toBe("#808080");
    expect(gradientColourAt(g, 0.5)).toMatch(/^#(7f|80)80 ?00$|^#(7f|80)(7f|80)00$/);
  });
  it("a round gradient sits in the middle and reaches the corners", () => {
    expect(gradientPlace({ ...g, kind: "radial" }, 0, 0, 300, 400)).toEqual({ radial: true, cx: 150, cy: 200, r: 250 });
    expect(gradientPlace(g, 0, 0, 100, 50)).toMatchObject({ radial: false, x1: 0, y1: 25, x2: 100, y2: 25 });
  });
  it("SVG export draws the round gradient with every colour", () => {
    let doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 300, height: 400 });
    doc = runCommand(doc, "set_props", { ids: ["f"], props: { gradient: { ...g, kind: "radial" } } });
    const svg = toSvg(doc, "f");
    expect(svg).toContain('<radialGradient id="g0" gradientUnits="userSpaceOnUse" cx="150" cy="200" r="250">');
    expect(svg).toContain('<stop offset="0.2" stop-color="#00ff00"/><stop offset="0.8" stop-color="#ff0000"/>');
  });
});
