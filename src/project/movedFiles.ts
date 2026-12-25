import { invoke } from "@tauri-apps/api/core";
import type { Doc } from "../document/types";
import { dispatch } from "../state/store";
import { open } from "../ui/dialog";
import { logError } from "../errorLog";
import { filePath, joinPath } from "./paths";

/**
 * Footage that moved outside Duet (#314). When a project opens, every clip and sound file it plays is looked
 * for. If some are gone, Duet asks once; the designer points to one, and Duet finds the rest by the same move
 * (a renamed or moved folder) or beside the one they picked, and fixes them all in one step.
 */

const parts = (p: string) => filePath(p).split(/[\\/]/);
const nameOf = (p: string) => parts(p).pop() ?? p;
const folderOf = (p: string) => filePath(p).replace(/[\\/][^\\/]*$/, "");

/** Every file on the computer the design plays: clips, sounds and what Media lists. Pictures live inside the project. */
export function filesIn(doc: Doc): string[] {
  const out = new Set<string>();
  for (const el of Object.values(doc.elements)) if ((el.type === "video" || el.type === "sound") && el.src) out.add(el.src);
  for (const m of doc.media ?? []) if (m.src && m.kind !== "image") out.add(m.src);
  return [...out];
}

/**
 * Where each other missing file may be now, from one file the designer found: first by the same move of its
 * folder (the parts the two paths share at the end stay, the start is swapped), then beside the found file.
 */
export function guesses(found: { from: string; to: string }, other: string): string[] {
  const a = parts(found.from);
  const b = parts(found.to);
  let same = 0;
  while (same < Math.min(a.length, b.length) && a[a.length - 1 - same] === b[b.length - 1 - same]) same++;
  const out: string[] = [];
  const oldStart = a.slice(0, a.length - same).join("/");
  const o = parts(other);
  if (same > 0 && o.slice(0, a.length - same).join("/") === oldStart) {
    const newStart = b.slice(0, b.length - same);
    out.push(filePath([...newStart, ...o.slice(a.length - same)].join(isWin(found.to) ? "\\" : "/")));
  }
  const beside = joinPath(folderOf(found.to), nameOf(other));
  if (!out.includes(beside)) out.push(beside);
  return out;
}

const isWin = (p: string) => /^[A-Za-z]:[\\/]/.test(p) || /^\\\\/.test(p);

const exists = (path: string) => invoke<boolean>("path_exists", { path }).then((r) => r === true, () => false);

/**
 * The best of the places a file of the same name was found: one the folder move of an already found file
 * points to, then the one that keeps most of the old path's folders at its end.
 */
export function bestMatch(from: string, places: string[], found: { from: string; to: string }[]): string | undefined {
  if (!places.length) return undefined;
  const byMove = new Set(found.flatMap((f) => guesses(f, from)));
  const hit = places.find((p) => byMove.has(filePath(p)));
  if (hit) return hit;
  const old = parts(from).reverse();
  const shared = (p: string) => {
    const q = parts(p).reverse();
    let n = 0;
    while (n < Math.min(old.length, q.length) && old[n] === q[n]) n++;
    return n;
  };
  return [...places].sort((a, b) => shared(b) - shared(a))[0];
}

let asking = false;

/**
 * Duet's own box for missing footage (#314), so the search shows its loading line inside it: asking,
 * searching, found, or still missing with a way to point to it.
 */
export type MovedBox =
  | { stage: "ask"; text: string }
  | { stage: "searching"; text: string }
  | { stage: "found"; text: string }
  | { stage: "left"; text: string };

let missingNow = new Set<string>();
let box: MovedBox | null = null;
let answer: ((yes: boolean) => void) | null = null;
let version = 0;
const listeners = new Set<() => void>();
const changed = () => {
  version++;
  for (const l of listeners) l();
};
export const subscribeMoved = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
export const movedVersion = () => version;
export const isMissing = (src: string) => missingNow.has(src);
export const movedBox = () => box;
/** The designer's answer to the box: Search or Find it (true), or Later (false). */
export function answerMovedBox(yes: boolean) {
  const a = answer;
  answer = null;
  if (!yes) setBox(null);
  a?.(yes);
}
function setBox(next: MovedBox | null) {
  box = next;
  changed();
}
const askBox = (next: MovedBox) =>
  new Promise<boolean>((done) => {
    answer = done;
    setBox(next);
  });
const files = (n: number) => (n === 1 ? "1 file" : `${n} files`);

/** Look for every file the design plays, and if some are gone, offer to search the computer for them, then to find the rest by hand. */
export async function findMovedFiles(doc: Doc): Promise<void> {
  if (asking) return;
  const all = filesIn(doc);
  if (!all.length) return;
  const there = await Promise.all(all.map(exists));
  const missing = all.filter((_, i) => !there[i]);
  missingNow = new Set(missing);
  changed();
  if (!missing.length) return;
  asking = true;
  try {
    const one = missing.length === 1;
    const search = await askBox({ stage: "ask", text: `Duet cannot find ${one ? "a file" : files(missing.length)} this project plays, like “${nameOf(missing[0])}”. It was moved, renamed or deleted outside Duet. Duet can search this computer for ${one ? "it" : "them"}.` });
    if (!search) return;
    setBox({ stage: "searching", text: `Searching this computer for ${files(missing.length)}…` });
    const moves: { from: string; to: string }[] = [];
    // the search can answer at once: the loading line shows for a moment, so the designer sees it happen
    const [places] = await Promise.all([
      invoke<Record<string, string[]>>("find_files_named", { names: [...new Set(missing.map(nameOf))] }).catch((e) => {
        logError("find moved files", e);
        return {} as Record<string, string[]>;
      }),
      new Promise((done) => setTimeout(done, 1200)),
    ]);
    let left: string[] = [];
    for (const from of missing) {
      const to = bestMatch(from, places[nameOf(from)] ?? [], moves);
      if (to) moves.push({ from, to: filePath(to) });
      else left.push(from);
    }
    if (moves.length) relink(moves);
    while (left.length) {
      const byHand = await askBox({
        stage: "left",
        text: `${moves.length ? `Found ${files(moves.length)}. ` : ""}Duet could not find ${left.length === 1 ? `“${nameOf(left[0])}”` : `${files(left.length)}, like “${nameOf(left[0])}”`}. Point to where ${left.length === 1 ? "it is" : "one is, and Duet finds the rest beside it"}.`,
      });
      if (!byHand) return;
      setBox(null);
      const from = left[0];
      const ext = nameOf(from).split(".").pop() ?? "";
      const picked = await open({ title: `Find “${nameOf(from)}”`, ...(ext ? { filters: [{ name: ext.toUpperCase(), extensions: [ext] }] } : {}) });
      if (typeof picked !== "string") continue;
      const found = { from, to: filePath(picked) };
      const now = [found];
      const rest: string[] = [];
      for (const other of left.slice(1)) {
        let to: string | undefined;
        for (const g of guesses(found, other)) {
          if (await exists(g)) {
            to = g;
            break;
          }
        }
        if (to) now.push({ from: other, to });
        else rest.push(other);
      }
      relink(now);
      moves.push(...now);
      left = rest;
    }
    const fixed = new Set(moves.map((m) => m.from));
    const clips = Object.values(doc.elements).filter((el) => (el.type === "video" || el.type === "sound") && fixed.has(el.src)).length;
    setBox({ stage: "found", text: `Found ${files(moves.length)}. ${clips === 1 ? "Your clip is back." : "Your clips are back."}` });
    await new Promise((done) => setTimeout(done, 1600));
    if (box?.stage === "found") setBox(null);
  } catch (e) {
    logError("find moved files", e);
    setBox(null);
  } finally {
    asking = false;
  }
}

function relink(moves: { from: string; to: string }[]) {
  dispatch("relink_files", { moves });
  for (const m of moves) missingNow.delete(m.from);
  changed();
}
