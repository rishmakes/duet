import { describe, expect, it } from "vitest";
import { afterMove, closeIf, closePage, getPage, goHome, leaveForWork, openExport, openRecipes, openStore } from "./pages";

describe("one page at a time", () => {
  it("opening the Store or Recipes closes the Export page", () => {
    openExport("export", "scene-1");
    openStore();
    expect(getPage()).toEqual({ name: "store", on: null });
    openExport();
    openRecipes();
    expect(getPage()).toEqual({ name: "recipes" });
  });

  it("another project, or Kitchen and Studio, leaves Export, the Store and Recipes", () => {
    for (const open of [() => openExport("export"), () => openStore(), openRecipes]) {
      open();
      leaveForWork();
      expect(getPage()).toBeNull();
    }
  });

  it("Home stays when the last project loads behind it", () => {
    goHome();
    leaveForWork();
    expect(getPage()).toEqual({ name: "home", fromProject: true });
    expect(afterMove({ name: "home", fromProject: false })).toEqual({ name: "home", fromProject: false });
  });

  it("Home closes the Export page", () => {
    openExport("queue");
    goHome();
    expect(getPage()?.name).toBe("home");
  });

  it("a page closing late never shuts the one that replaced it", () => {
    openExport();
    openStore();
    closeIf("export");
    expect(getPage()?.name).toBe("store");
    closePage();
    expect(getPage()).toBeNull();
  });
});
