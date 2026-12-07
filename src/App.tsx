import PageFlipButton from "./ui/PageFlip";
import { MAC } from "./ui/shortcuts";
import { useEffect, useRef, useState } from "react";
import { detectAgent, startAgentListeners, stopAll, workingNow } from "./ai/agent";
import { ask } from "./ui/dialog";
import { startMcp } from "./ai/mcp";
import { loadSkills } from "./ai/skills";
import { loadScripts } from "./store/scripts";
import { loadKits } from "./store/kits";
import CanvasView from "./canvas/CanvasView";
import { findProjects, flushPack, inTauri, openProject, openProjectAt, isCheckCopy, restoreLast, saveNow, startAutosave, trashList } from "./project/project";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import ContextMenu from "./ui/ContextMenu";
import { installMenu } from "./ui/menu";
import { setMinimized } from "./ai/chat";
import { clampW, fitStudio, getLayout, isColorOpen, openingView, setLayout, STRIP_W, useLayout, useWindowWidth, viewOf } from "./ui/layout";
import { toggleTheme, useTheme } from "./ui/theme";
import Icon from "./ui/Icons";
import { ProjectsSidebar, ProjectMenu } from "./ui/ChatHome";
import { renameProject } from "./project/project";
import { message } from "./ui/dialog";
import StorePage from "./ui/StorePage";
import PanelStrip from "./ui/PanelStrip";
import VideoCut from "./ui/VideoCut";
import TimeStrip from "./ui/TimeStrip";
import { wireClips } from "./video/play";
import { wireKeys } from "./video/keys";
import { installTilde } from "./ui/tildeFull";
import ChatPanel from "./ui/ChatPanel";
import PanelChat from "./ui/PanelChat";
import BeforeAfter from "./ui/BeforeAfter";
import ExportMenu from "./ui/ExportMenu";
import HistoryStrip from "./ui/HistoryStrip";
import Versions from "./ui/Versions";
import PresentView from "./ui/PresentView";
import SendCopy from "./ui/SendCopy";
import Update from "./ui/Update";
import Feedback from "./ui/Feedback";
import Settings from "./ui/Settings";
import Home from "./ui/Home";
import ExportPage from "./ui/ExportPage";
import RestWarning from "./ui/RestWarning";
import type { ExportTab } from "./video/exportPrefs";
import SpaceSwitch from "./ui/SpaceSwitch";
import Kitchen, { RecipesPage } from "./ui/Kitchen";
import LayersPanel from "./ui/LayersPanel";
import PropertiesPanel from "./ui/PropertiesPanel";
import Toolbar from "./ui/Toolbar";
import PageStrip from "./ui/PageStrip";
import { currentDoc, getState, setFileView, useStore } from "./state/store";
import { lookAt } from "./ai/activity";
import "./styles.css";

const STATUS: Record<string, string> = {
  unsaved: "Not saved",
  saving: "Saving...",
  saved: "Saved",
  error: "Could not save",
};

/** The open project's name and the folder it is in. A click offers what can be done with the file; Rename edits the name right here. */
function FileName() {
  const project = useStore((s) => s.project);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(project.name);
  useEffect(() => setName(project.name), [project.name, renaming]);
  const file = project.file;
  const folder = file ? file.replace(/[\\/][^\\/]*$/, "").split(/[\\/]/).pop() : null;
  const done = async (keep: boolean) => {
    if (!renaming) return;
    setRenaming(false);
    if (!keep || !file || !name.trim() || name.trim() === project.name) return;
    const why = await renameProject(file, name);
    if (why) await message(why, { title: "Rename", kind: "warning" });
  };
  if (renaming)
    return (
      <input
        className="top-file-rename"
        autoFocus
        value={name}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => void done(true)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") void done(false);
        }}
      />
    );
  return (
    <>
      <button
        className="top-file"
        data-name="top-file"
        title={file ?? "Not saved yet"}
        disabled={!file}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setMenu({ x: r.left, y: r.bottom + 4 });
        }}
      >
        <span className="top-file-name">{project.name}</span>
        {folder && <span className="top-file-folder">in {folder}</span>}
      </button>
      {menu && file && <ProjectMenu at={{ ...menu, r: { path: file, name: project.name, opened: 0 } }} onDone={() => setMenu(null)} onRename={() => setRenaming(true)} />}
    </>
  );
}

/** A thin handle on the edge of the canvas: drag it to make the panel next to it wider or narrower. */
function Grip({ side, lw, rw }: { side: "l" | "r"; lw: number; rw: number }) {
  const dock = useLayout((d) => d);
  // which panel is on this side of the canvas, and how wide it really is on this window
  const key = (side === "l") !== dock.swapped ? "leftW" : "rightW";
  const shown = key === "leftW" ? lw : rw;
  if (!shown) return null;
  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = shown;
    const move = (m: PointerEvent) => setLayout({ [key]: clampW(startW + (side === "l" ? m.clientX - startX : startX - m.clientX)) });
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  return <div className={`grip grip-${side}`} onPointerDown={down} onDoubleClick={() => setLayout({ [key]: key === "leftW" ? 232 : 248 })} title="Drag to resize. Double-click to reset." />;
}

wireClips();
wireKeys();


export default function App() {
  const project = useStore((s) => s.project);
  // a project opens in the space it was left in, and another tab keeps its own
  const spaceMode = useLayout((d) => d.mode);
  const space = useLayout((d) => d.space);
  // where the file opened, so just opening an older file never writes a note into it (#451)
  const openedIn = useRef("");
  // a file opens where it was left; new work keeps where it was started from its first save (saveTo in project.ts)
  useEffect(() => {
    if (!project.path) return;
    const v = openingView(project.path, currentDoc());
    openedIn.current = `${v.space}/${v.mode}`;
    const now = getLayout();
    if (v.space !== now.space || v.mode !== now.mode) setLayout(v);
  }, [project.path]);
  const [theme] = useTheme();
  const [presenting, setPresenting] = useState(false);
  // Home shows from the first moment, so the studio never flashes up empty while the last design loads behind it
  const [homeOpen, setHomeOpen] = useState(true);
  // switching Kitchen or Studio, Design, Video or Photo is kept in the file; Home on top is not a switch
  useEffect(() => {
    if (!project.path || homeOpen) return;
    if (!currentDoc().view?.mode && `${space}/${spaceMode}` === openedIn.current) return;
    setFileView(viewOf(space, spaceMode));
  }, [space, spaceMode]);
  // Home at launch has nowhere to go back to; Home opened from a project does
  const [homeFromProject, setHomeFromProject] = useState(false);
  // a project loaded behind Home at launch counts too: the switch can go back to it
  const projectBehind = useStore((s) => !!s.project.file);
  // the skills open as a page of their own, beside your projects, in any space
  const [skillsOpen, setSkillsOpen] = useState(false);
  // what the Store opens on, when something asks for it by name, like Voice to text from Transcribe
  const [storeOn, setStoreOn] = useState<string | null>(null);
  const [recipesOpen, setRecipesOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState<{ tab: ExportTab; scene?: string } | null>(null);
  useEffect(() => {
    const open = (e: Event) => {
      setStoreOn((e as CustomEvent<{ thing?: string } | undefined>).detail?.thing ?? null);
      setSkillsOpen(true);
    };
    const openRecipes = () => setRecipesOpen(true);
    const openExport = (e: Event) => {
      const d = (e as CustomEvent<{ tab?: ExportTab; scene?: string } | undefined>).detail;
      setExportOpen({ tab: d?.tab ?? "queue", scene: d?.scene });
    };
    window.addEventListener("duet:skills-page", open);
    window.addEventListener("duet:recipes-page", openRecipes);
    window.addEventListener("duet:export-page", openExport);
    return () => {
      window.removeEventListener("duet:skills-page", open);
      window.removeEventListener("duet:recipes-page", openRecipes);
      window.removeEventListener("duet:export-page", openExport);
    };
  }, []);
  // in full screen there are no window buttons, so the name moves to the very left
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!inTauri()) return;
    const win = getCurrentWindow();
    const look = () => void win.isFullscreen().then(setFull).catch(() => undefined);
    look();
    let off: (() => void) | undefined;
    void win.onResized(look).then((f) => (off = f));
    return () => off?.();
  }, []);
  const [videoCut, setVideoCut] = useState(false);
  const [sending, setSending] = useState(false);
  const [settings, setSettings] = useState(false);
  const [check, setCheck] = useState(false);
  const dock = useLayout((d) => d);
  const hasFrames = useStore((s) => Object.values(s.timeline[s.cursor].doc.elements).some((e) => e.type === "frame"));
  // in Studio the chat waits folded away, unless the designer chose to keep it open there
  useEffect(() => {
    if (dock.space === "edit") setMinimized(!dock.editChatOpen);
    else setMinimized(false);
  }, [dock.space]);
  useEffect(() => {
    const stop = startAutosave();
    // every launch starts at your projects; the last one is a click away ("Back to ...")
    void restoreLast().then(async () => {
      if (isCheckCopy()) setCheck(true);
      // projects in Documents/Duet always show up in the list, even ones made before this app knew them.
      // Looked for only now, once Duet knows whether it is Duet dev, which has its own folder and list
      if (inTauri()) void invoke<string>("default_projects_dir").then((d) => findProjects(d)).catch(() => undefined);
      // a project file double-clicked in Finder or Explorer opens straight in, without Home
      const f = inTauri() ? await invoke<string | null>("launch_file").catch(() => null) : null;
      if (f) return (setHomeOpen(false), void openProjectAt(f));
    });
    const stops: (() => void)[] = [];
    let alive = true;
    if (inTauri()) {
      void listen<string>("open-file", (e) => void openProjectAt(e.payload));
      // make sure the last save is in the file before the window closes
      // a slow or failed save must never keep the window open
      void getCurrentWindow().onCloseRequested(async (e) => {
        // an AI is still working: say who, and let the designer choose to keep it going or stop it
        const who = workingNow();
        if (who.length) {
          const where = getState().project.name || "this design";
          const keep = await ask(`${who.join(" and ")} ${who.length > 1 ? "are" : "is"} still working on ${where}. Keep going in the background, or stop and close?`, {
            title: "Duet",
            kind: "warning",
            okLabel: "Keep going",
            cancelLabel: "Stop and close",
          });
          // kept: the window hides and Duet quits once the work is done
          if (keep && (await invoke<boolean>("keep_running_for_ai").catch(() => false))) e.preventDefault();
          if (!keep) await stopAll();
        } else if (await invoke<boolean>("keep_running_for_ai").catch(() => false)) {
          // Duet still saw an AI's call a moment ago, though none is named: let it finish quietly
          e.preventDefault();
        }
        await Promise.race([flushPack().catch(() => undefined), new Promise((done) => setTimeout(done, 4000))]);
      });
      // the trash clears out what is older than 30 days, now and once a day
      void trashList();
      const daily = setInterval(() => void trashList(), 24 * 60 * 60 * 1000);
      stops.push(() => clearInterval(daily));
      void installMenu();
      loadSkills();
      void loadScripts();
      void loadKits();
      detectAgent();
      startMcp().then((f) => (alive ? stops.push(f) : f()));
      startAgentListeners().then((f) => (alive ? stops.push(f) : f()));
    }
    // the menu bar and other parts of the app ask for these; Home opens over Kitchen or Studio and leaves the space as it was (#461).
    // It closes the Export page, so the next file opens on its canvas, not under Export; exports keep going in the queue
    const openHome = () => (setExportOpen(null), setHomeFromProject(true), setHomeOpen(true));
    // Present has nothing to do with exporting, so it waits while the Export page is open
    const openPresent = () => !document.querySelector('[data-name="export-page"]') && setPresenting(true);
    const openSend = () => setSending(true);
    const openSettings = () => setSettings(true);
    const openVideoCut = () => setVideoCut(true);
    const rebuildMenu = () => void installMenu();
    window.addEventListener("duet:home", openHome);
    window.addEventListener("duet:present", openPresent);
    window.addEventListener("duet:send-copy", openSend);
    window.addEventListener("duet:settings", openSettings);
    window.addEventListener("duet:video-cut", openVideoCut);
    window.addEventListener("duet:recents", rebuildMenu);
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const k = e.key.toLowerCase();
      if (k === "enter") {
        e.preventDefault();
        openPresent();
      } else if (k === "s" && e.shiftKey) {
        e.preventDefault();
        window.dispatchEvent(new Event("duet:versions"));
      } else if (k === "s") {
        e.preventDefault();
        saveNow();
      } else if (k === "o") {
        e.preventDefault();
        openProject();
      } else if (k === "n") {
        // something new always starts on Home, where you pick what to make
        e.preventDefault();
        openHome();
      } else if (k === "1" && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        setLayout({ mode: "design" });
      } else if (k === "2" && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        setLayout({ mode: "motion" });
      } else if (k === "3" && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        setLayout({ mode: "photo" });
      } else if (k === ",") {
        e.preventDefault();
        setSettings(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      alive = false;
      stops.forEach((f) => f());
      stop();
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("duet:home", openHome);
      window.removeEventListener("duet:present", openPresent);
      window.removeEventListener("duet:send-copy", openSend);
      window.removeEventListener("duet:settings", openSettings);
      window.removeEventListener("duet:video-cut", openVideoCut);
      window.removeEventListener("duet:recents", rebuildMenu);
    };
  }, []);

  // The grid follows the panels: their widths, which side they are on, and whether they are shown.
  // changing space leaves the page
  useEffect(() => setSkillsOpen(false), [dock.space]);
  // on a small window the panels give way so the canvas keeps its room; nothing is saved, a wider window brings them back
  const win = useWindowWidth();
  const { lw, rw } = fitStudio(win, {
    projectsOpen: dock.projectsOpen.edit,
    chatCol: 0,
    lw: dock.leftHidden || dock.canvasMax ? 0 : dock.leftW,
    rw: dock.rightHidden || dock.canvasMax ? 0 : dock.rightW,
  });
  const leftOff = lw === 0;
  const rightOff = rw === 0;
  // a panel folded away leaves a thin strip with its names down the side; only the maximised canvas takes it all
  const leftStrip = leftOff && !dock.canvasMax;
  const rightStrip = rightOff && !dock.canvasMax;
  const openLeft = () => setLayout(!dock.leftHidden && leftOff ? { rightHidden: true } : { leftHidden: false });
  const openRight = () => setLayout(!dock.rightHidden && rightOff ? { leftHidden: true } : { rightHidden: false });
  // in Studio the chat sits under the right panel, and that column runs down to the history line, beside the timeline; with the panel put away the chat floats over the canvas
  const chatUnder = dock.chatInPanel && !rightOff;
  // Kitchen, like Chat, is a whole page of its own: no tools or panels around it, only your projects on the left
  const cooking = dock.space === "kitchen";
  // the file in front of the designer: an AI's "finished" sign on it goes once they have looked
  useEffect(() => lookAt(homeOpen ? null : project.file), [homeOpen, project.file]);
  // building a recipe full screen leaves only your projects and the top bar around it
  const chatFull = dock.chatFull;
  useEffect(() => installTilde(), []);
  // the history line is always there, in every space: it is how you get back to any moment of your work
  const hist = "32px";
  // the chat has a column of its own on the left, or floats over the canvas
  // the chat floats over the canvas, or sits under the right panel
  const chatCol = 0;
  const timeMax = dock.timeMax && !cooking && dock.mode === "motion";
  const appStyle = cooking
    ? { gridTemplateColumns: "auto minmax(0, 1fr)", gridTemplateRows: `44px minmax(0, 1fr) ${hist}`, gridTemplateAreas: '"top top" "projects kitchen" "projects hist"' }
    : {
    gridTemplateColumns: dock.swapped ? `auto ${chatCol}px ${rightStrip ? STRIP_W : rw}px 1fr ${leftStrip ? STRIP_W : lw}px` : `auto ${chatCol}px ${leftStrip ? STRIP_W : lw}px 1fr ${rightStrip ? STRIP_W : rw}px`,
    // the tools float over the canvas like Kitchen's, so their row takes no room, except in the maximised timeline
    gridTemplateRows: `44px ${timeMax ? "40px" : "0px"} minmax(0, 1fr) auto ${hist}`,
    gridTemplateAreas: timeMax
      ? '"top top top top top" "projects chat bar bar bar" "projects chat time time time" "projects chat time time time" "projects hist hist hist hist"'
      : dock.swapped
      ? '"top top top top top" "projects chat right bar left" "projects chat right canvas left" ' + (chatUnder ? '"projects chat right time time"' : '"projects chat time time time"') + ' "projects hist hist hist hist"'
      : '"top top top top top" "projects chat left bar right" "projects chat left canvas right" ' + (chatUnder ? '"projects chat time time right"' : '"projects chat time time time"') + ' "projects hist hist hist hist"',

  };

  return (
    <div className={`app ${timeMax ? "time-max" : ""} ${dock.swapped ? "swapped" : ""} ${check ? "check" : ""} ${MAC ? "mac" : ""} ${full ? "fs" : ""}`} style={appStyle}>
      {/* the top row: Home, the name, how it is saved, the kind of work, and Export; on a Mac it shares the row with the window buttons */}
      <header className="top" data-tauri-drag-region>
        <div className="top-side" data-tauri-drag-region>
          <button className="top-home" data-name="space-home" onClick={() => window.dispatchEvent(new Event("duet:home"))} title="Home: start something new, or open your recent work">
            <Icon name="home" size={14} />
            Home
          </button>
          <span className="top-sep" />
          <FileName />
          <span data-tauri-drag-region className={`status ${project.status}`} title={project.error ?? undefined}>
            {project.path ? STATUS[project.status] : "Not saved yet"}
          </span>
        </div>
        {/* Kitchen or Studio, and what Studio is for: in the middle so it stays put whatever the sides hold */}
        <SpaceSwitch onGo={() => setHomeOpen(false)} />
        <div className="top-side end" data-tauri-drag-region>
          {/* Present comes and goes with Design; the light and dark switch always sits just before Export */}
          {!cooking && dock.mode === "design" && !exportOpen && (
            <button className="pill" disabled={!hasFrames} onClick={() => setPresenting(true)} title="Click through your screens (Cmd or Ctrl Enter)">
              Present
            </button>
          )}
          <button
            className="pill icon theme-toggle"
            title={theme === "light" ? "Dark look" : "Light look"}
            onClick={toggleTheme}
            data-name="theme-toggle"
          >
            <Icon name={theme === "light" ? "moon" : "sun"} size={15} />
          </button>
          <ExportMenu pageOpen={!!exportOpen} onBack={() => setExportOpen(null)} />
        </div>
      </header>
      {/* in every space, down the left: your projects, open ones first; they take the place of tabs */}
      <ProjectsSidebar />
      {cooking ? (
        <Kitchen />
      ) : (
        <>
          {/* Studio's own bar, under the top bar: the tools; the kind of work lives at the top of the right panel, and waits here while that panel is hidden */}
          <div className="studio-bar">
            <Toolbar row />
            <PageFlipButton className="studio-flip" />
          </div>
          {!leftOff && <LayersPanel />}
          {leftStrip && (
            <PanelStrip
              side={dock.swapped ? "r" : "l"}
              label="the layers panel"
              items={(dock.mode === "motion" ? [{ key: "clips", name: "Media" }, { key: "captions", name: "Captions" }, { key: "words", name: "Words" }] : []).concat([{ key: "layers", name: "Layers" }, { key: "assets", name: "Assets" }]).map((t) => ({ ...t, on: ((dock.leftTab === "clips" || dock.leftTab === "captions" || dock.leftTab === "words") && dock.mode !== "motion" ? "layers" : dock.leftTab ?? (dock.mode === "motion" ? "clips" : "layers")) === t.key }))}
              onPick={(k) => {
                setLayout({ leftTab: k as "clips" | "captions" | "words" | "layers" | "assets" });
                openLeft();
              }}
              onOpen={openLeft}
            />
          )}
          <main className="canvas">
            <CanvasView />
            <Grip side="l" lw={lw} rw={rw} />
            <Grip side="r" lw={lw} rw={rw} />
            {isColorOpen(dock) && <BeforeAfter />}
            <PageStrip />
            {!chatUnder && <ChatPanel />}
          </main>
          {chatUnder ? (
            <div className="right-stack">
              <PropertiesPanel />
              <PanelChat />
            </div>
          ) : (
            !rightOff && <PropertiesPanel />
          )}
          {rightStrip && (
            <PanelStrip
              side={dock.swapped ? "l" : "r"}
              label="the design panel"
              // what Studio is for is chosen at the top; folded, the panel only says what it holds
              items={[{ key: "properties", name: "Properties", on: false }]}
              onPick={openRight}
              onOpen={openRight}
            />
          )}
          {!dock.canvasMax && <TimeStrip />}
        </>
      )}
      {/* the chat full screen, over the work area; the projects and the history line stay */}
      {chatFull && (
        <div className="chat-full">
          <ChatPanel docked full />
        </div>
      )}
      {skillsOpen && <StorePage key={storeOn ?? ""} startOn={storeOn} onClose={() => setSkillsOpen(false)} />}
      {recipesOpen && <RecipesPage onClose={() => setRecipesOpen(false)} />}
      {exportOpen && <ExportPage tab={exportOpen.tab} sceneId={exportOpen.scene} onClose={() => setExportOpen(null)} />}
      <HistoryStrip dev={check} />
      <Versions />
      {presenting && <PresentView onClose={() => setPresenting(false)} />}
      <ContextMenu />
      {videoCut && <VideoCut onClose={() => setVideoCut(false)} />}
      {sending && <SendCopy onClose={() => setSending(false)} />}
      <RestWarning />
      <Update />
      <Feedback />
      {settings && <Settings check={check} onClose={() => setSettings(false)} />}
      {homeOpen && <Home fromProject={homeFromProject || projectBehind} onClose={() => setHomeOpen(false)} />}
    </div>
  );
}
