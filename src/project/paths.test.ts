import { beforeEach, describe, expect, it } from "vitest";
import { filePath, joinPath, respell } from "./paths";
import { addTab, closeTab, getRecents, getTabs, removeRecent } from "./project";

const store = new Map<string, string>();
// @ts-expect-error a small stand-in for the browser's storage
globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, String(v)), removeItem: (k: string) => store.delete(k) };
// the same for the storage that lasts until Duet closes
globalThis.sessionStorage = globalThis.localStorage;
// @ts-expect-error the list tells the window it changed
globalThis.window ??= { dispatchEvent: () => true };

// Windows-only bug, checked on the Mac (#483): one file kept as Documents\Duet/x.duet and Documents\Duet\x.duet
describe("one spelling for every file path", () => {
  it("writes a Windows path with \\ only, the drive in capitals", () => {
    expect(filePath("C:\\Users\\R\\Documents\\Duet/Untitled 6.duet")).toBe("C:\\Users\\R\\Documents\\Duet\\Untitled 6.duet");
    expect(filePath("c:/Users//R/x.duet")).toBe("C:\\Users\\R\\x.duet");
    expect(filePath("\\\\server\\share/x.duet")).toBe("\\\\server\\share\\x.duet");
  });

  it("leaves Mac and Linux paths as they are", () => {
    expect(filePath("/Users/rish/Documents/Duet/a.duet")).toBe("/Users/rish/Documents/Duet/a.duet");
  });

  it("joins with the folder's own separator", () => {
    expect(joinPath("C:\\Users\\R\\Documents\\Duet", "Untitled 6.duet")).toBe("C:\\Users\\R\\Documents\\Duet\\Untitled 6.duet");
    expect(joinPath("C:\\Users\\R\\x.duet", "assets/a.png")).toBe("C:\\Users\\R\\x.duet\\assets\\a.png");
    expect(joinPath("/Users/rish/Duet", "a.duet")).toBe("/Users/rish/Duet/a.duet");
    expect(joinPath("/Users/rish/Duet/", "a.duet")).toBe("/Users/rish/Duet/a.duet");
  });
});

describe("Home lists a file once, however its path was written", () => {
  beforeEach(() => {
    store.clear();
    for (const p of [...getTabs()]) closeTab(p);
  });

  it("drops the double already kept, and the one left is the newest", () => {
    localStorage.setItem(
      "duet:recent",
      JSON.stringify([
        { path: "C:\\Users\\R\\Documents\\Duet/Untitled 6.duet", name: "Untitled 6", opened: 2 },
        { path: "C:\\Users\\R\\Documents\\Duet\\Untitled 6.duet", name: "Untitled 6", opened: 1 },
      ]),
    );
    const list = getRecents();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ path: "C:\\Users\\R\\Documents\\Duet\\Untitled 6.duet", opened: 2 });
    // removing it by either spelling removes it
    removeRecent("C:\\Users\\R\\Documents\\Duet/Untitled 6.duet");
    expect(getRecents()).toHaveLength(0);
  });

  it("lists a file once when only the capitals of its folder differ, as Windows gives out both", () => {
    localStorage.setItem(
      "duet:recent",
      JSON.stringify([
        { path: "C:\\Users\\Some One\\Documents\\caps.duet", name: "caps", opened: 2 },
        { path: "C:\\Users\\SOME ONE\\Documents\\caps.duet", name: "caps", opened: 1 },
      ]),
    );
    expect(getRecents().map((r) => r.opened)).toEqual([2]);
    addTab("C:\\Users\\SOME ONE\\Documents\\caps.duet");
    addTab("C:\\Users\\Some One\\Documents\\caps.duet");
    expect(getTabs()).toHaveLength(1);
    removeRecent("c:/users/some one/documents/caps.duet");
    expect(getRecents()).toHaveLength(0);
  });

  it("takes a new name that differs only in capitals", () => {
    filePath("C:\\Duet\\poster.duet");
    expect(respell("C:\\Duet\\Poster.duet")).toBe("C:\\Duet\\Poster.duet");
    expect(filePath("C:\\Duet\\poster.duet")).toBe("C:\\Duet\\Poster.duet");
  });

  it("keeps the picture of the double it drops (#484)", () => {
    localStorage.setItem(
      "duet:recent",
      JSON.stringify([
        { path: "C:\\Users\\R\\Documents\\Duet/a.duet", name: "a", opened: 2 },
        { path: "C:\\Users\\R\\Documents\\Duet\\a.duet", name: "a", opened: 1, thumb: "data:image/png;base64,AAA" },
      ]),
    );
    expect(getRecents()).toEqual([{ path: "C:\\Users\\R\\Documents\\Duet\\a.duet", name: "a", opened: 2, thumb: "data:image/png;base64,AAA" }]);
    removeRecent("C:\\Users\\R\\Documents\\Duet\\a.duet");
  });

  it("keeps one tab for one file", () => {
    addTab("C:\\Users\\R\\Documents\\Duet/a.duet");
    addTab("C:\\Users\\R\\Documents\\Duet\\a.duet");
    expect(getTabs()).toEqual(["C:\\Users\\R\\Documents\\Duet\\a.duet"]);
    expect(closeTab("c:/Users/R/Documents/Duet/a.duet")).toBeNull();
    expect(getTabs()).toEqual([]);
  });
});
