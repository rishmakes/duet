import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import TransitionCover from "./TransitionCover";
import { CUT_MOVES } from "../document/types";

// the files themselves, found the way the other file checks here find theirs
const clips = Object.keys(import.meta.glob("/public/transitions/*.mp4"));
const icons = Object.keys(import.meta.glob("/public/transitions/icons/*.svg"));
const stills = Object.keys(import.meta.glob("/public/transitions/posters/*.jpg"));

describe("transition covers (#476)", () => {
  it("every transition has its clip and its icon", () => {
    for (const kind of CUT_MOVES) {
      expect(clips, `${kind} clip`).toContain(`/public/transitions/${kind}.mp4`);
      expect(icons, `${kind} icon`).toContain(`/public/transitions/icons/${kind}.svg`);
    }
  });

  it("every transition has a still photo, so tiles show at once instead of waiting for each clip to open (#529)", () => {
    for (const kind of CUT_MOVES) expect(stills, `${kind} still`).toContain(`/public/transitions/posters/${kind}.jpg`);
  });

  it("opens no video until the pointer arrives, so a folder of tiles shows at once (#529)", () => {
    const html = renderToStaticMarkup(createElement(TransitionCover, { kind: "dissolve" }));
    expect(html).not.toContain("<video");
    expect(html).toContain("/transitions/posters/dissolve.jpg");
  });
});
