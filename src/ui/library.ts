import { useSyncExternalStore } from "react";
import type { IconName } from "./Icons";
import type { Mode } from "./layout";
import { CUT_GROUPS } from "../document/moves";

/**
 * The Library (#529): everything ready-made, browsed in a twirl-down tree like a motion designer's own folders.
 * The kinds sit at the top of the tree, the transitions open into their families, and Brand kit and Design
 * system wait at the bottom. One kind is open at a time, so the tree stays short.
 */
export type LibraryKind = "favourites" | "transitions" | "effects" | "yours" | "components" | "brand" | "system";

/** What is picked in the tree: a kind, or a family of transitions, like "transitions/Camera". */
export type LibraryPick = LibraryKind | `transitions/${string}`;

export const KINDS: Record<LibraryKind, { name: string; icon: IconName }> = {
  favourites: { name: "Favourites", icon: "star" },
  transitions: { name: "Transitions", icon: "cut-close" },
  effects: { name: "Effects", icon: "wand" },
  yours: { name: "Your styles", icon: "captions" },
  components: { name: "Components", icon: "component" },
  brand: { name: "Brand kit", icon: "heart" },
  system: { name: "Design system", icon: "grid" },
};

/** Kinds that belong to some kinds of work only: transitions join clips and Your styles are caption styles, so both live in Video. */
const ONLY_IN: Partial<Record<LibraryKind, Mode[]>> = { transitions: ["motion"], yours: ["motion"] };

/** Whether a kind belongs in this kind of work at all. */
export const kindFits = (kind: LibraryKind, mode: Mode) => !ONLY_IN[kind] || ONLY_IN[kind]!.includes(mode);

/**
 * The kinds at the top of the tree, in order: in Video what joins and dresses clips comes first; elsewhere
 * components, the things reused most. Effects say they are coming soon until the first one exists.
 */
export const topKinds = (mode: Mode): LibraryKind[] =>
  (mode === "motion" ? (["favourites", "transitions", "effects", "yours", "components"] as const) : (["favourites", "components", "effects"] as const)).filter((k) => kindFits(k, mode));

/** The kinds at the foot of the tree, the same everywhere. */
export const FOOT_KINDS: LibraryKind[] = ["brand", "system"];

/** The folders inside a kind: only transitions have them for now, the same families as the cut menu. */
export const foldersOf = (kind: LibraryKind): [string, readonly string[]][] => (kind === "transitions" ? CUT_GROUPS : []);

export const kindOf = (pick: LibraryPick): LibraryKind => pick.split("/")[0] as LibraryKind;
export const folderOf = (pick: LibraryPick): string | null => pick.split("/")[1] ?? null;

/** Where the Library opens in this kind of work. */
export const startPick = (mode: Mode): LibraryPick => (mode === "motion" ? "transitions" : "components");

/** The pick to show: one left over from another kind of work, like Transitions after leaving Video, falls back to the start. */
export const shownPick = (pick: LibraryPick | null, mode: Mode): LibraryPick => {
  if (!pick) return startPick(mode);
  const kind = kindOf(pick);
  const folder = folderOf(pick);
  const here = kindFits(kind, mode) && (topKinds(mode).includes(kind) || FOOT_KINDS.includes(kind));
  if (!here || (folder && !foldersOf(kind).some(([f]) => f === folder))) return startPick(mode);
  return pick;
};

/** Whether any of these names holds what the designer typed; an empty search finds everything. */
export function finds(query: string, ...names: string[]): boolean {
  const q = query.trim().toLowerCase();
  return !q || names.some((n) => n.toLowerCase().includes(q));
}

// what is picked lives outside the panel, so the menu at a cut can open the Library on Transitions
type TreeState = { pick: LibraryPick | null; open: LibraryKind | null };
let state: TreeState = { pick: null, open: null };
const listeners = new Set<() => void>();
const tell = (next: TreeState) => {
  state = next;
  listeners.forEach((l) => l());
};

/** Pick a kind or a folder. A kind with folders opens, and every other kind folds shut. */
export function pickInLibrary(pick: LibraryPick) {
  const kind = kindOf(pick);
  tell({ pick, open: foldersOf(kind).length ? kind : null });
}

/** The arrow beside a kind: opens it and folds the others, or folds it shut. */
export function toggleKind(kind: LibraryKind, openNow: boolean) {
  tell({ ...state, open: openNow ? null : kind });
}

/** Which kind is open: the one opened by hand, or else the kind of what is picked. */
export const openKind = (s: TreeState, mode: Mode): LibraryKind | null => (s.pick ? s.open : foldersOf(kindOf(startPick(mode))).length ? kindOf(startPick(mode)) : null);

/** The tree's state now, for code outside React. */
export const libraryState = (): TreeState => state;

export function useLibraryTree(): TreeState {
  return useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, libraryState);
}
