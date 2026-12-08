import { describe, expect, it } from "vitest";
import { CUT_MOVES } from "../document/types";

// the files themselves, found the way the other file checks here find theirs
const clips = Object.keys(import.meta.glob("/public/transitions/*.mp4"));
const icons = Object.keys(import.meta.glob("/public/transitions/icons/*.svg"));

describe("transition covers (#476)", () => {
  it("every transition has its clip and its icon", () => {
    for (const kind of CUT_MOVES) {
      expect(clips, `${kind} clip`).toContain(`/public/transitions/${kind}.mp4`);
      expect(icons, `${kind} icon`).toContain(`/public/transitions/icons/${kind}.svg`);
    }
  });
});
