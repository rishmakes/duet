import { describe, expect, it } from "vitest";
import { menuList } from "./menuList";
import type { MenuEntry } from "./menuList";

const flat = (items: MenuEntry[]): MenuEntry[] => items.flatMap((e) => (e.kind === "list" ? [e, ...flat(e.items)] : [e]));

describe("menuList", () => {
  const groups = menuList([{ name: "Poster", path: "/a/Poster.duet" }], true);

  it("holds the menus in the order people expect", () => {
    expect(groups.map((g) => g.text)).toEqual(["Duet", "File", "Edit", "Design", "View", "Window", "Help"]);
  });

  it("never gives two items the same shortcut", () => {
    const keys = groups.flatMap((g) => flat(g.items)).flatMap((e) => (e.kind === "item" && e.keys ? [e.keys] : []));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("shows recent projects, or says there are none yet", () => {
    const recent = (gs: ReturnType<typeof menuList>) => gs[1].items.find((e) => e.kind === "list");
    expect(recent(groups)).toMatchObject({ items: [{ kind: "item", text: "Poster" }] });
    expect(recent(menuList([], true))).toMatchObject({ items: [{ kind: "item", text: "Nothing yet", enabled: false }] });
  });

  it("lets Present run only when there are screens", () => {
    const present = (gs: ReturnType<typeof menuList>) => gs[4].items.find((e) => e.kind === "item" && e.text === "Present");
    expect(present(groups)).toMatchObject({ enabled: true });
    expect(present(menuList([], false))).toMatchObject({ enabled: false });
  });
});
