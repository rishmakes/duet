import { useSyncExternalStore } from "react";
import type { IconName } from "./Icons";
import type { Mode } from "./layout";
import { CUT_GROUPS } from "../document/moves";

/**
 * The Library and the Components tab (#529): each a twirl-down tree like a motion designer's own folders, with
 * what is picked shown beside it. The Library holds what is ready-made: its kinds sit at the top and transitions
 * open into their families. The Components tab holds what this design is built from, with Brand kit and Design
 * system at its foot. One kind is open at a time, so a tree stays short.
 */
export type LibraryKind = "favourites" | "transitions" | "effects" | "components" | "brand" | "system";

/** Which tree: the Library, or the Components tab. */
export type TreePanel = "library" | "components";

/** What is picked in a tree: a kind, or a family of transitions, like "transitions/Camera". */
export type LibraryPick = LibraryKind | `transitions/${string}`;

export const KINDS: Record<LibraryKind, { name: string; icon: IconName }> = {
  favourites: { name: "Favourites", icon: "star" },
  transitions: { name: "Transitions", icon: "cut-close" },
  effects: { name: "Effects", icon: "wand" },
  components: { name: "Components", icon: "component" },
  brand: { name: "Brand kit", icon: "heart" },
  system: { name: "Design system", icon: "grid" },
};

/** Kinds that belong to some kinds of work only: transitions join clips, so they live in Video. */
const ONLY_IN: Partial<Record<LibraryKind, Mode[]>> = { transitions: ["motion"] };

/** Whether a kind belongs in this kind of work at all. */
export const kindFits = (kind: LibraryKind, mode: Mode) => !ONLY_IN[kind] || ONLY_IN[kind]!.includes(mode);

/** The kinds at the top of a tree, in order. Effects say they are coming soon until the first one exists. */
export const topKinds = (panel: TreePanel, mode: Mode): LibraryKind[] =>
  panel === "components" ? ["components"] : (["favourites", "transitions", "effects"] as const).filter((k) => kindFits(k, mode));

/** The kinds at the foot of a tree: Brand kit and Design system, under Components, as the creator asked. */
export const footKinds = (panel: TreePanel): LibraryKind[] => (panel === "components" ? ["brand", "system"] : []);

/** The folders inside a kind: only transitions have them for now, the same families as the cut menu. */
export const foldersOf = (kind: LibraryKind): [string, readonly string[]][] => (kind === "transitions" ? CUT_GROUPS : []);

export const kindOf = (pick: LibraryPick): LibraryKind => pick.split("/")[0] as LibraryKind;
export const folderOf = (pick: LibraryPick): string | null => pick.split("/")[1] ?? null;

/** Where a tree opens in this kind of work. */
export const startPick = (panel: TreePanel, mode: Mode): LibraryPick => (panel === "components" ? "components" : mode === "motion" ? "transitions" : "favourites");

/** The pick to show: one left over from another kind of work, like Transitions after leaving Video, falls back to the start. */
export const shownPick = (pick: LibraryPick | null, panel: TreePanel, mode: Mode): LibraryPick => {
  if (!pick) return startPick(panel, mode);
  const kind = kindOf(pick);
  const folder = folderOf(pick);
  const here = kindFits(kind, mode) && [...topKinds(panel, mode), ...footKinds(panel)].includes(kind);
  if (!here || (folder && !foldersOf(kind).some(([f]) => f === folder))) return startPick(panel, mode);
  return pick;
};

/** Whether any of these names holds what the designer typed; an empty search finds everything. */
export function finds(query: string, ...names: string[]): boolean {
  const q = query.trim().toLowerCase();
  return !q || names.some((n) => n.toLowerCase().includes(q));
}

// what is picked lives outside the panel, so the menu at a cut can open the Library on Transitions
type TreeState = { pick: LibraryPick | null; open: LibraryKind | null };
let state: Record<TreePanel, TreeState> = { library: { pick: null, open: null }, components: { pick: null, open: null } };
const listeners = new Set<() => void>();
const tell = (panel: TreePanel, next: TreeState) => {
  state = { ...state, [panel]: next };
  listeners.forEach((l) => l());
};

/** Pick a kind or a folder in a tree. A kind with folders opens, and every other kind folds shut. */
export function pickIn(panel: TreePanel, pick: LibraryPick) {
  const kind = kindOf(pick);
  tell(panel, { pick, open: foldersOf(kind).length ? kind : null });
}

/** The arrow beside a kind: opens it and folds the others, or folds it shut. */
export function toggleKind(panel: TreePanel, kind: LibraryKind, openNow: boolean) {
  tell(panel, { ...state[panel], open: openNow ? null : kind });
}

/** Which kind is open: the one opened by hand, or else the kind a tree starts on, if it has folders. */
export const openKind = (s: TreeState, panel: TreePanel, mode: Mode): LibraryKind | null => {
  if (s.pick) return s.open;
  const start = kindOf(startPick(panel, mode));
  return foldersOf(start).length ? start : null;
};

/** A tree's state now, for code outside React. */
export const treeState = (panel: TreePanel): TreeState => state[panel];

export function useTree(panel: TreePanel): TreeState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state[panel],
  );
}
