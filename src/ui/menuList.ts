import { openUrl } from "@tauri-apps/plugin-opener";
import { openPhotoshopFile } from "../project/photoshop";
import { openSvgFile } from "../project/svgImport";
import { exportDesignData, openProject, openProjectAt, saveNow } from "../project/project";
import type { Recent } from "../project/project";
import { getState, redo, undo } from "../state/store";
import { getLayout, resetLayout, setLayout } from "./layout";
import { askToFindProject } from "./findProject";
import { toggleTimeFull } from "./tildeFull";
import { deleteSelection, detachSelection, duplicateSelection, flipSelection, groupSelection, makeComponent, maskSelection, toggleAutoLayout, traceSelection, toggleLock, ungroupSelection } from "./actions";
import { goHome, openExport } from "./pages";

/**
 * What the menu holds, once. The Mac menu bar is built from this list (menu.ts). It holds what people
 * expect to find there, so nothing has to be learned from a shortcut alone. Every item does something
 * that also works from the app.
 */

/** Items only the system can do, such as Quit or Hide; each place that shows the menu does them its own way. */
export type SystemItem = "About" | "Hide" | "HideOthers" | "ShowAll" | "Quit" | "CloseWindow" | "Cut" | "Copy" | "Paste" | "Fullscreen" | "Minimize" | "Maximize";

export type MenuEntry =
  /** keys is the shortcut, written the way the system menu reads it, such as CmdOrCtrl+Shift+S. shows is a shortcut the app keeps itself (the canvas, text boxes): only written beside the item in the drawn Windows menu, never caught by a menu. */
  | { kind: "item"; text: string; run: () => void; keys?: string; enabled?: boolean; shows?: string }
  | { kind: "line" }
  | { kind: "system"; item: SystemItem }
  | { kind: "list"; text: string; items: MenuEntry[] };

export interface MenuGroup {
  text: string;
  items: MenuEntry[];
}

export const SITE = "https://duet.noisyarchitects.org";
/** Where the website walks through installing Duet and connecting an AI, step by step (#20). */
export const CONNECT_GUIDE = `${SITE}/docs/getting-started/`;
const send = (name: string, detail?: unknown) => window.dispatchEvent(new CustomEvent(name, { detail }));
const zoomBy = (k: number) => send("duet:zoom", Math.max(0.02, Math.min(64, getState().viewport.zoom * k)));
const press = (key: string, shiftKey = false) => window.dispatchEvent(new KeyboardEvent("keydown", { key, metaKey: true, ctrlKey: true, shiftKey, bubbles: true }));

const item = (text: string, run: () => void, keys?: string, enabled?: boolean): MenuEntry => ({ kind: "item", text, run, keys, enabled });
/** An item whose shortcut the app already keeps; the menu only writes it beside the words. */
const own = (text: string, run: () => void, shows: string): MenuEntry => ({ kind: "item", text, run, shows });
const line: MenuEntry = { kind: "line" };
const system = (it: SystemItem): MenuEntry => ({ kind: "system", item: it });

/** The whole menu, in order. recents are the projects shown under Open recent; hasFrames says whether Present can run. */
export function menuList(recents: Pick<Recent, "name" | "path">[], hasFrames: boolean): MenuGroup[] {
  const recentItems: MenuEntry[] = recents.length ? recents.map((r) => item(r.name, () => void openProjectAt(r.path))) : [item("Nothing yet", () => undefined, undefined, false)];
  return [
    {
      text: "Duet",
      items: [system("About"), item("Check for updates...", () => send("duet:check-update")), line, item("Settings...", () => send("duet:settings"), "CmdOrCtrl+,"), line, system("Hide"), system("HideOthers"), system("ShowAll"), line, system("Quit")],
    },
    {
      text: "File",
      items: [
        item("New project…", () => goHome(), "CmdOrCtrl+N"),
        item("Open…", () => void openProject(), "CmdOrCtrl+O"),
        item("Open a Photoshop file…", () => void openPhotoshopFile()),
        item("Import an SVG as layers…", () => void openSvgFile()),
        { kind: "list", text: "Open recent", items: recentItems },
        item(
          "Find a project",
          () => {
            goHome();
            askToFindProject();
          },
          "CmdOrCtrl+Shift+O",
        ),
        line,
        item("Save", () => void saveNow(), "CmdOrCtrl+S"),
        item("Save a version…", () => send("duet:versions"), "CmdOrCtrl+Shift+S"),
        item("Send a copy…", () => send("duet:send-copy")),
        line,
        item("Cut and join clips", () => send("duet:video-cut")),
        line,
        item("Export…", () => openExport("export")),
        item("Export the design data (.json)…", () => void exportDesignData()),
        line,
        system("CloseWindow"),
      ],
    },
    {
      text: "Edit",
      items: [
        own("Undo", undo, "CmdOrCtrl+Z"),
        own("Redo", redo, "CmdOrCtrl+Y"),
        line,
        system("Cut"),
        system("Copy"),
        system("Paste"),
        own("Duplicate", duplicateSelection, "CmdOrCtrl+D"),
        own("Select all", () => press("a"), "CmdOrCtrl+A"),
        own("Delete", deleteSelection, "Delete"),
      ],
    },
    {
      text: "Design",
      items: [
        item("Group", groupSelection, "CmdOrCtrl+G"),
        item("Ungroup", ungroupSelection, "CmdOrCtrl+Shift+G"),
        item("Use as mask", maskSelection, "CmdOrCtrl+Alt+M"),
        item("Trace picture into shapes", () => void traceSelection()),
        own("Flip across", () => flipSelection("x"), "Shift+H"),
        own("Flip up and down", () => flipSelection("y"), "Shift+V"),
        line,
        item("Make a component", makeComponent),
        item("Detach from the original", detachSelection),
        line,
        item("Add or remove auto layout", toggleAutoLayout),
        item("Lock or unlock", toggleLock),
        line,
        item("Choose pictures…", () => press("k", true)),
      ],
    },
    {
      text: "View",
      items: [
        item("Design", () => setLayout({ mode: "design" }), "CmdOrCtrl+1"),
        item("Video", () => setLayout({ mode: "motion" }), "CmdOrCtrl+2"),
        item("Photo", () => setLayout({ mode: "photo" }), "CmdOrCtrl+3"),
        line,
        item("Maximise the timeline", toggleTimeFull, "`"),
        item("Rulers and guides", () => setLayout({ rulers: !getLayout().rulers }), "Shift+R"),
        item("Zoom in", () => zoomBy(1.25), "CmdOrCtrl+="),
        item("Zoom out", () => zoomBy(0.8), "CmdOrCtrl+-"),
        item("Actual size", () => send("duet:zoom", 1), "CmdOrCtrl+0"),
        item("Show everything", () => send("duet:fit")),
        item("Show what's picked", () => send("duet:fit-selection")),
        line,
        item("Show or hide the layers panel", () => setLayout({ leftHidden: !getLayout().leftHidden }), "CmdOrCtrl+Alt+1"),
        item("Show or hide the design panel", () => setLayout({ rightHidden: !getLayout().rightHidden }), "CmdOrCtrl+Alt+2"),
        item("Swap the panel sides", () => setLayout({ swapped: !getLayout().swapped })),
        item("Reset the layout", resetLayout),
        line,
        item("Present", () => send("duet:present"), "CmdOrCtrl+Enter", hasFrames),
        line,
        system("Fullscreen"),
      ],
    },
    {
      text: "Window",
      items: [system("Minimize"), system("Maximize"), line, item("Export panel", () => openExport("export"))],
    },
    {
      text: "Help",
      items: [
        item("Getting started", () => void openUrl(CONNECT_GUIDE)),
        item("Duet website", () => void openUrl(SITE)),
        item("What is new", () => void openUrl(`${SITE}/updates/`)),
        item("Send feedback", () => send("duet:feedback"), "CmdOrCtrl+Shift+F"),
        item("Source on GitHub", () => void openUrl("https://github.com/rishmakes/duet")),
      ],
    },
  ];
}
