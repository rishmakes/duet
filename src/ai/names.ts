import { plainName } from "./who";

/**
 * The names AIs go by in a project. Each AI tool gets a free one the first time it is met there,
 * picked at random, and keeps it: every conversation with it in that project, the main chat or a
 * task, shows the same name. Another project picks again, so the same tool can be Maple in one file
 * and Cedar in another. The same tool working from its own window is another AI, so it gets a name
 * of its own. The designer can rename one.
 */
export const NAMES = ["Juniper", "Moss", "Pepper", "Olive", "Hazel", "Basil", "Sage", "Clover", "Maple", "Fern", "Willow", "Rowan", "Indigo", "Saffron", "Cedar"];

/** Names given in one project, by the tool's own name ("Claude Code" to "Juniper", "Claude Code (outside)" to "Moss"). */
export type Given = Record<string, string>;

/**
 * The project's own shuffled order of the names. The seed is the project's file, so the order is
 * the same each time the project is drawn or opened: a name shown before an AI has done anything
 * stays put, and opening a file never has to write names into it.
 */
export function nameOrder(seed: string): string[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  const next = () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...NAMES];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** A seed for work with no file yet: picked once, at random. */
export const freshSeed = () => `new:${Math.random().toString(36).slice(2)}`;

/** The next name nobody in the project has, in the project's order. Past the fifteenth, the order starts again with a number: "Maple 2". */
export function nextName(given: Given, seed: string): string {
  const used = new Set(Object.values(given).map((n) => n.toLowerCase()));
  const order = nameOrder(seed);
  for (let round = 1; ; round++) {
    for (const n of order) {
      const name = round === 1 ? n : `${n} ${round}`;
      if (!used.has(name.toLowerCase())) return name;
    }
  }
}

/** Give names to tools that have none yet, in the order they come. The same object back when nothing changed. */
export function giveNames(tools: string[], given: Given, seed: string): Given {
  let out = given;
  for (const t of tools) {
    const tool = t.trim();
    if (!plainName(tool) || out[tool]) continue;
    out = { ...out, [tool]: nextName(out, seed) };
  }
  return out;
}

/** The name an AI tool goes by, or the tool's own name when it has none yet. */
export const nameOf = (tool: string | undefined, given: Given): string => (tool ? (given[tool] ?? plainName(tool)) : "");

/** A name the designer typed, tidied. Empty when it is no name at all. */
export const tidyName = (typed: string) => typed.replace(/\s+/g, " ").trim().slice(0, 24);

/** Only names that are plain words are kept from a file. */
export function readGiven(value: unknown): Given {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Given = {};
  for (const [tool, name] of Object.entries(value as Record<string, unknown>)) if (typeof name === "string" && tidyName(name)) out[tool] = tidyName(name);
  return out;
}
