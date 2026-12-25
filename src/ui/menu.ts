import { getVersion } from "@tauri-apps/api/app";
import { Menu, MenuItem, PredefinedMenuItem, Submenu } from "@tauri-apps/api/menu";
import { getRecents, inTauri } from "../project/project";
import { currentDoc } from "../state/store";
import { menuList } from "./menuList";
import type { MenuEntry } from "./menuList";

/** The menu bar at the top of the screen, built from the one list in menuList.ts. */

/** The recent projects the menu was last built with. On Windows the menu bar sits inside the window, so building it again redraws the whole window: it is built again only when the list itself changed, not on every save. */
let builtWith: string | null = null;

export async function installMenu() {
  if (!inTauri()) return;
  const recents = getRecents().slice(0, 10);
  const key = JSON.stringify(recents.map((r) => [r.name, r.path]));
  if (key === builtWith) return;
  const hasFrames = Object.values(currentDoc().elements).some((e) => e.type === "frame" || e.type === "instance");
  const version = await getVersion().catch(() => undefined);

  const build = async (e: MenuEntry): Promise<MenuItem | PredefinedMenuItem | Submenu> => {
    if (e.kind === "line") return PredefinedMenuItem.new({ item: "Separator" });
    if (e.kind === "system") return PredefinedMenuItem.new({ item: e.item === "About" ? { About: { name: "Duet", version } } : e.item });
    if (e.kind === "list") return Submenu.new({ text: e.text, items: await Promise.all(e.items.map(build)) });
    return MenuItem.new({ text: e.text, action: e.run, accelerator: e.keys, enabled: e.enabled });
  };
  const groups = await Promise.all(menuList(recents, hasFrames).map(async (g) => Submenu.new({ text: g.text, items: await Promise.all(g.items.map(build)) })));
  const menu = await Menu.new({ items: groups });
  await menu.setAsAppMenu();
  builtWith = key;
}
