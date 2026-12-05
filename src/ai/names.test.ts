import { describe, expect, it } from "vitest";
import { NAMES, giveNames, nameOf, nameOrder, nextName, readGiven } from "./names";

describe("AI names", () => {
  it("has fifteen names", () => {
    expect(NAMES).toHaveLength(15);
    expect(new Set(NAMES).size).toBe(15);
  });

  it("gives each tool the next free name in the project's order, once", () => {
    const [first, second] = nameOrder("/a/Poster.duet");
    const a = giveNames(["Claude Code", "Antigravity"], {}, "/a/Poster.duet");
    expect(a).toEqual({ "Claude Code": first, Antigravity: second });
    expect(giveNames(["Claude Code"], a, "/a/Poster.duet")).toBe(a);
  });

  it("picks the same order each time for one project, so a shown name stays put", () => {
    expect(nameOrder("/a/Poster.duet")).toEqual(nameOrder("/a/Poster.duet"));
    expect([...nameOrder("/a/Poster.duet")].sort()).toEqual([...NAMES].sort());
  });

  it("does not start every project with Juniper", () => {
    const firsts = new Set(Array.from({ length: 40 }, (_, i) => nameOrder(`/work/Project ${i}.duet`)[0]));
    expect(firsts.size).toBeGreaterThan(5);
  });

  it("keeps a name already given, whatever the order", () => {
    const given = { "Claude Code": "Juniper" };
    expect(giveNames(["Claude Code", "Codex"], given, "/x.duet")["Claude Code"]).toBe("Juniper");
  });

  it("gives the same tool working from its own window a name of its own", () => {
    const a = giveNames(["Claude Code", "Claude Code (outside)"], {}, "/a.duet");
    expect(nameOf("Claude Code", a)).not.toBe(nameOf("Claude Code (outside)", a));
  });

  it("shows the tool's own name for one from its own window that has none yet", () => {
    expect(nameOf("Cursor (outside)", {})).toBe("Cursor");
  });

  it("skips a name the designer gave by hand", () => {
    const first = nameOrder("/a.duet")[0];
    expect(nextName({ "Claude Code": first.toLowerCase() }, "/a.duet")).toBe(nameOrder("/a.duet")[1]);
  });

  it("starts the order again with a number after fifteen", () => {
    const all = Object.fromEntries(NAMES.map((n, i) => [`Tool ${i}`, n]));
    expect(nextName(all, "/a.duet")).toBe(`${nameOrder("/a.duet")[0]} 2`);
  });

  it("shows the tool's own name when it has none", () => {
    expect(nameOf("Codex", {})).toBe("Codex");
  });

  it("keeps only plain names from a file", () => {
    expect(readGiven({ "Claude Code": " Juniper ", x: 3, y: "" })).toEqual({ "Claude Code": "Juniper" });
    expect(readGiven(null)).toEqual({});
  });
});
