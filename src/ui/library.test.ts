import { describe, expect, it } from "vitest";
import { CUT_GROUPS } from "../document/moves";
import { CUT_MOVES } from "../document/types";
import { FOOT_KINDS, finds, folderOf, foldersOf, kindFits, kindOf, libraryState as stateNow, openKind, pickInLibrary, shownPick, toggleKind, topKinds } from "./library";

describe("finding in the Library (#338, #529)", () => {
  it("an empty search finds everything", () => {
    expect(finds("", "Dissolve")).toBe(true);
    expect(finds("   ")).toBe(true);
  });

  it("finds a name holding the words, in any case", () => {
    expect(finds("dip", "Dissolve", "Dip to black")).toBe(true);
    expect(finds(" BLACK ", "Dip to black")).toBe(true);
    expect(finds("glow", "Dissolve", "Dip to black")).toBe(false);
  });
});

describe("the Library's tree (#529)", () => {
  it("starts with the kinds, transitions and caption styles only in Video, effects everywhere", () => {
    expect(topKinds("motion")).toEqual(["favourites", "transitions", "effects", "yours", "components"]);
    expect(topKinds("design")).toEqual(["favourites", "components", "effects"]);
    expect(topKinds("photo")).toEqual(["favourites", "components", "effects"]);
    expect(kindFits("transitions", "photo")).toBe(false);
    expect(kindFits("effects", "design")).toBe(true);
  });

  it("keeps Brand kit and Design system at the foot of the tree, as the creator asked", () => {
    expect(FOOT_KINDS).toEqual(["brand", "system"]);
    for (const mode of ["motion", "design", "photo"] as const) expect(topKinds(mode).some((k) => FOOT_KINDS.includes(k))).toBe(false);
  });

  it("opens transitions into the same families as the cut menu, every transition in one", () => {
    expect(foldersOf("transitions")).toBe(CUT_GROUPS);
    expect(foldersOf("transitions").flatMap(([, kinds]) => kinds).sort()).toEqual([...CUT_MOVES].sort());
    expect(foldersOf("components")).toEqual([]);
  });

  it("reads a family pick as its kind and its folder", () => {
    expect(kindOf("transitions/Camera")).toBe("transitions");
    expect(folderOf("transitions/Camera")).toBe("Camera");
    expect(folderOf("brand")).toBe(null);
  });

  it("falls back to where the Library starts when the pick does not belong in this kind of work", () => {
    expect(shownPick(null, "motion")).toBe("transitions");
    expect(shownPick(null, "design")).toBe("components");
    expect(shownPick("transitions/Camera", "design")).toBe("components");
    expect(shownPick("transitions/Nowhere", "motion")).toBe("transitions");
    expect(shownPick("brand", "photo")).toBe("brand");
  });

  it("keeps one kind open at a time: picking a family opens Transitions, picking another kind folds it", () => {
    pickInLibrary("transitions/Light");
    expect(openKind(stateNow(), "motion")).toBe("transitions");
    pickInLibrary("components");
    expect(openKind(stateNow(), "motion")).toBe(null);
    pickInLibrary("transitions");
    toggleKind("transitions", true);
    expect(openKind(stateNow(), "motion")).toBe(null);
    expect(stateNow().pick).toBe("transitions");
  });
});

