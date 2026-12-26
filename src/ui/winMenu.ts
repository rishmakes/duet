import type { MenuEntry, MenuGroup } from "./menuList";

/**
 * The menu as Windows people expect it, drawn by Duet in its own title bar (#433). It is made from the
 * same list as the Mac menu bar: the Duet menu is a Mac habit, so its useful items move to where Windows
 * keeps them (Settings in Edit, Check for updates in Help, Exit in File), and the Mac-only ones go.
 */

/** What the window itself does, given by whoever draws the menu. */
export interface WindowActions {
  exit: () => void;
  minimize: () => void;
  maximize: () => void;
  fullscreen: () => void;
}

const line: MenuEntry = { kind: "line" };

/** Cut, Copy and Paste stay on their keys, which work everywhere; a drawn menu cannot paste on its own. */
function convert(items: MenuEntry[], win: WindowActions): MenuEntry[] {
  const out: MenuEntry[] = [];
  for (const e of items) {
    if (e.kind === "list") out.push({ ...e, items: convert(e.items, win) });
    else if (e.kind !== "system") out.push(e);
    else if (e.item === "CloseWindow" || e.item === "Quit") out.push({ kind: "item", text: "Exit", run: win.exit });
    else if (e.item === "Minimize") out.push({ kind: "item", text: "Minimise", run: win.minimize });
    else if (e.item === "Maximize") out.push({ kind: "item", text: "Maximise or restore", run: win.maximize });
    else if (e.item === "Fullscreen") out.push({ kind: "item", text: "Full screen", run: win.fullscreen });
  }
  // no line left at the start or end, and never two in a row
  return out.filter((e, i, all) => e.kind !== "line" || (i > 0 && i < all.length - 1 && all[i - 1].kind !== "line"));
}

export function windowsMenu(groups: MenuGroup[], win: WindowActions): MenuGroup[] {
  const duet = groups.find((g) => g.text === "Duet")?.items ?? [];
  const take = (text: string) => duet.filter((e): e is Extract<MenuEntry, { kind: "item" }> => e.kind === "item" && e.text.startsWith(text));
  return groups
    .filter((g) => g.text !== "Duet")
    .map((g) => {
      if (g.text === "Edit") return { ...g, items: convert([...g.items, line, ...take("Settings")], win) };
      if (g.text === "Help") return { ...g, items: convert([...g.items, line, ...take("Check for updates")], win) };
      return { ...g, items: convert(g.items, win) };
    });
}

/** A shortcut as Windows writes it: CmdOrCtrl+Shift+S reads Ctrl+Shift+S. */
export const keysLabel = (keys: string) => keys.replace(/CmdOrCtrl/g, "Ctrl");

const CODES: Record<string, string> = { "=": "Equal", "-": "Minus", "`": "Backquote", ",": "Comma", Enter: "Enter" };

/** Whether a key press is this shortcut. Read by where the key sits, so Alt and Shift never change the letter. */
export function matchesKeys(keys: string, e: Pick<KeyboardEvent, "code" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">): boolean {
  const parts = keys.split("+");
  const key = parts.pop()!;
  const want = (m: string) => parts.includes(m);
  if (want("CmdOrCtrl") !== (e.ctrlKey || e.metaKey) || want("Shift") !== e.shiftKey || want("Alt") !== e.altKey) return false;
  const code = CODES[key] ?? (/^[0-9]$/.test(key) ? `Digit${key}` : /^[A-Za-z]$/.test(key) ? `Key${key.toUpperCase()}` : key);
  return e.code === code;
}

/**
 * A key that, left to Windows, puts the window in its hidden keyboard menu mode (#516): Alt on its own,
 * or F10. Duet draws its own menu, so that mode shows nothing and Duet stops answering until Alt is
 * tapped again. Alt held with a letter is a different key press and is never this.
 */
export const startsMenuMode = (e: Pick<KeyboardEvent, "key">) => e.key === "Alt" || e.key === "F10";

/** Every item with a Ctrl shortcut, for catching the keys the system menu used to catch. Keys without Ctrl are Duet's own already. */
export function ctrlItems(groups: MenuGroup[]): Extract<MenuEntry, { kind: "item" }>[] {
  const all = (items: MenuEntry[]): MenuEntry[] => items.flatMap((e) => (e.kind === "list" ? all(e.items) : [e]));
  return groups.flatMap((g) => all(g.items)).filter((e): e is Extract<MenuEntry, { kind: "item" }> => e.kind === "item" && !!e.keys?.includes("CmdOrCtrl"));
}
