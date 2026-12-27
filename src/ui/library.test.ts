import { describe, expect, it } from "vitest";
import { CUT_GROUPS } from "../document/moves";
import { CUT_MOVES } from "../document/types";
import { finds, folderOf, foldersOf, footKinds, kindFits, kindOf, openKind, pickIn, shownPick, toggleKind, topKinds, treeState } from "./library";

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

describe("the Library's tree and the Components tab (#529)", () => {
  it("the Library holds only what is ready-made: transitions only in Video, effects everywhere", () => {
    expect(topKinds("library", "motion")).toEqual(["favourites", "transitions", "effects"]);
    expect(topKinds("library", "design")).toEqual(["favourites", "effects"]);
    expect(topKinds("library", "photo")).toEqual(["favourites", "effects"]);
    expect(footKinds("library")).toEqual([]);
    expect(kindFits("transitions", "photo")).toBe(false);
    expect(kindFits("effects", "design")).toBe(true);
  });

  it("the Components tab holds your components, with Brand kit and Design system at its foot, as the creator asked", () => {
    for (const mode of ["motion", "design", "photo"] as const) expect(topKinds("components", mode)).toEqual(["components"]);
    expect(footKinds("components")).toEqual(["brand", "system"]);
    for (const mode of ["motion", "design", "photo"] as const) {
      const library = [...topKinds("library", mode), ...footKinds("library")];
      expect(library.some((k) => k === "components" || k === "brand" || k === "system")).toBe(false);
    }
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

  it("falls back to where a tree starts when the pick does not belong there", () => {
    expect(shownPick(null, "library", "motion")).toBe("transitions");
    expect(shownPick(null, "library", "design")).toBe("favourites");
    expect(shownPick("transitions/Camera", "library", "design")).toBe("favourites");
    expect(shownPick("transitions/Nowhere", "library", "motion")).toBe("transitions");
    expect(shownPick("brand", "library", "motion")).toBe("transitions");
    expect(shownPick(null, "components", "motion")).toBe("components");
    expect(shownPick("brand", "components", "photo")).toBe("brand");
  });

  it("keeps one kind open at a time in a tree, and each tree keeps its own pick", () => {
    pickIn("library", "transitions/Light");
    expect(openKind(treeState("library"), "library", "motion")).toBe("transitions");
    pickIn("library", "effects");
    expect(openKind(treeState("library"), "library", "motion")).toBe(null);
    pickIn("library", "transitions");
    toggleKind("library", "transitions", true);
    expect(openKind(treeState("library"), "library", "motion")).toBe(null);
    expect(treeState("library").pick).toBe("transitions");
    pickIn("components", "brand");
    expect(treeState("components").pick).toBe("brand");
    expect(treeState("library").pick).toBe("transitions");
  });
});
