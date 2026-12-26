import { describe, expect, it } from "vitest";
import { menuList } from "./menuList";
import { ctrlItems, keysLabel, matchesKeys, startsMenuMode, windowsMenu } from "./winMenu";

const win = { exit: () => undefined, minimize: () => undefined, maximize: () => undefined, fullscreen: () => undefined };
const groups = windowsMenu(menuList([], true), win);
const last = <T,>(a: T[]) => a[a.length - 1];
const texts = (name: string) => groups.find((g) => g.text === name)!.items.map((e) => (e.kind === "line" ? "—" : "text" in e ? e.text : e.item));

describe("windowsMenu", () => {
  it("has the Windows menus, without the Mac one", () => {
    expect(groups.map((g) => g.text)).toEqual(["File", "Edit", "Design", "View", "Window", "Help"]);
  });
  it("puts the Duet menu's useful items where Windows keeps them", () => {
    expect(last(texts("File"))).toBe("Exit");
    expect(last(texts("Edit"))).toBe("Settings...");
    expect(last(texts("Help"))).toBe("Check for updates...");
  });
  it("leaves no system-only item and no stray lines", () => {
    for (const g of groups) {
      expect(g.items.some((e) => e.kind === "system")).toBe(false);
      expect(g.items[0].kind).not.toBe("line");
      expect(last(g.items).kind).not.toBe("line");
      g.items.forEach((e, i) => expect(e.kind === "line" && g.items[i + 1]?.kind === "line").toBe(false));
    }
  });
  it("writes Undo's shortcut beside it, but leaves the key to the app so it runs once", () => {
    const undo = groups.find((g) => g.text === "Edit")!.items.find((e) => e.kind === "item" && e.text === "Undo");
    expect(undo && undo.kind === "item" && undo.shows).toBe("CmdOrCtrl+Z");
    expect(ctrlItems(groups).some((e) => e.text === "Undo")).toBe(false);
  });
  it("finds the Ctrl shortcuts to catch, and none without Ctrl", () => {
    const keys = ctrlItems(groups).map((e) => e.keys);
    expect(keys).toContain("CmdOrCtrl+=");
    expect(keys).not.toContain("Shift+R");
    expect(keys).not.toContain("`");
  });
});

describe("shortcuts", () => {
  const press = (code: string, mods: { ctrl?: boolean; shift?: boolean; alt?: boolean } = {}) => ({ code, ctrlKey: !!mods.ctrl, metaKey: false, shiftKey: !!mods.shift, altKey: !!mods.alt });
  it("read as Windows writes them", () => {
    expect(keysLabel("CmdOrCtrl+Shift+S")).toBe("Ctrl+Shift+S");
  });
  it("match the exact keys", () => {
    expect(matchesKeys("CmdOrCtrl+=", press("Equal", { ctrl: true }))).toBe(true);
    expect(matchesKeys("CmdOrCtrl+Alt+1", press("Digit1", { ctrl: true, alt: true }))).toBe(true);
    expect(matchesKeys("CmdOrCtrl+Shift+F", press("KeyF", { ctrl: true, shift: true }))).toBe(true);
    expect(matchesKeys("CmdOrCtrl+Shift+F", press("KeyF", { ctrl: true }))).toBe(false);
    expect(matchesKeys("CmdOrCtrl+1", press("Digit1", { ctrl: true, alt: true }))).toBe(false);
  });
});

describe("startsMenuMode (#516)", () => {
  it("catches Alt alone and F10, which put Windows in its hidden menu mode", () => {
    expect(startsMenuMode({ key: "Alt" })).toBe(true);
    expect(startsMenuMode({ key: "F10" })).toBe(true);
  });
  it("leaves Alt with a letter alone, so Alt R and Alt Shift P keep working", () => {
    expect(startsMenuMode({ key: "r" })).toBe(false);
    expect(startsMenuMode({ key: "P" })).toBe(false);
    expect(startsMenuMode({ key: "Shift" })).toBe(false);
  });
});
