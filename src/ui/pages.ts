import { useSyncExternalStore } from "react";
import type { ExportTab } from "../video/exportPrefs";

/**
 * Which whole page is showing over your work: Home, the Store, Recipes or Export, or none (your work itself).
 * One at a time. Every button that opens or leaves a page goes through here, so opening one always closes the last.
 */
export type Page =
  | { name: "home"; fromProject: boolean }
  | { name: "store"; on: string | null }
  | { name: "recipes" }
  | { name: "export"; tab: ExportTab; scene?: string }
  | null;

// Home shows from the first moment, so the studio never flashes up empty while the last design loads behind it
let page: Page = { name: "home", fromProject: false };
const listeners = new Set<() => void>();

export const getPage = (): Page => page;

export function showPage(next: Page) {
  if (next === page) return;
  page = next;
  listeners.forEach((f) => f());
}

/** Back to your work: whatever page was open goes. */
export const closePage = () => showPage(null);

/** Leave one page only if it is still the one showing, so a page closing late never shuts the one that replaced it. */
export const closeIf = (name: NonNullable<Page>["name"]) => page?.name === name && closePage();

/** Home opened from your work: Esc and the switch can go back to it. */
export const goHome = () => showPage({ name: "home", fromProject: true });
/** The Store, on one thing when something asks for it by name, like Voice to text from Transcribe. */
export const openStore = (on: string | null = null) => showPage({ name: "store", on });
export const openRecipes = () => showPage({ name: "recipes" });
export const openExport = (tab: ExportTab = "queue", scene?: string) => showPage({ name: "export", tab, scene });

/**
 * Going somewhere else in your work (another project, Kitchen or Studio) leaves the Store, Recipes and Export.
 * Home stays: at launch the last project loads behind it, and Home itself decides when to go.
 */
export const afterMove = (p: Page): Page => (p?.name === "home" ? p : null);
export const leaveForWork = () => showPage(afterMove(page));

export const usePage = (): Page =>
  useSyncExternalStore(
    (f) => (listeners.add(f), () => listeners.delete(f)),
    () => page,
  );
