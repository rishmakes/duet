import { agentIsDriving } from "../ui/dialog";
import { closeIf, getPage } from "../ui/pages";
import { runCommand } from "../commands";
import { emptyDoc } from "../document/types";
import { inTestDesign, keepTestDesign, leaveTestDesign, openProjectAt, startTestDesign } from "../project/project";
import { homeDir } from "@tauri-apps/api/path";
import { invoke } from "@tauri-apps/api/core";
import { currentDoc, getState, seenDoc } from "../state/store";
import { clipMoment, clipShownOf, clipsIn, clipState } from "../video/clips";
import { lastPlays } from "../video/playLog";
import { clockNow, listenIn, soundState } from "../video/audioClock";
import { peaksOf } from "../video/faces";
import { holes, shouldBe } from "../video/heard";
import type { Heard } from "../video/heard";
import { pause, play, seek } from "../video/play";
import { getLayout, setLayout } from "../ui/layout";
import { menuList } from "../ui/menuList";
import type { MenuEntry } from "../ui/menuList";
import { fileTimeAt, fpsOf, spanOf } from "../document/time";
import { trackRows } from "../document/tracks";
import { partOf, partTop, scrollPart, showRow, shownBox } from "../ui/TimePart";
import { CUT_MOVE_NAMES, shownSpanOf } from "../document/moves";
import { defaultChoice, exportScene } from "../video/scene";
import { addClip, getCut, emptyCut, setCut, sizeOf } from "../video/cut";
import type { Info } from "../video/cut";
import { busyOutside } from "./outside";
import { bindAi } from "./tools";
import type { ToolDef, ToolResult } from "./tools";
import { handLines, handsSince, watchHands, whoseStep } from "./hands";

/**
 * Tools for the people and AIs who build Duet, not for designers. They let an AI check the interface
 * itself: start a clean test design, read what the panels show, press things, and read errors.
 * Only the build Duet is developed with loads this file (see `mcp.ts`). A downloaded app never has them.
 * They press the interface like a hand would, so the permission levels in `tools.ts` do not apply here.
 */

const str = { type: "string" };
const num = { type: "number" };
const bool = { type: "boolean" };
const held = { type: "array", items: str, description: "Keys held down: any of alt, shift, cmd, ctrl." };
const which = {
  n: { ...num, description: "The number of a line from the last dev_read_interface." },
  name: { ...str, description: "What the thing is called: its label, its hint, or the words on it. Not needed with n." },
  nth: { ...num, description: "When several things share the name: which one, counting from 1." },
};

export const GUIDE = `Builder tools check Duet's own interface. They exist only in the build Duet is developed with.

How to check a change:
1. dev_test_design puts the open project away and starts a clean design with no file. Nothing in it is ever saved. Pass sample true for a frame that holds a shape and a group, with a plain shape beside it.
2. Change the design with the ordinary tools (create_element, set_props and so on) if the check needs more on the canvas.
3. dev_read_interface says what the panels show, as numbered lines of words. Pass filter to see only lines with a word in them.
4. dev_press presses something by its name or by its line number. dev_type writes in a box. dev_key presses a key. dev_slide drags a slider and times it. dev_hover puts the pointer on something without pressing (leave true takes it off). dev_clipboard presses Copy, Cut or Paste, after picking the words of something if named, and says what the clipboard got. dev_menu runs an item of the app menu by its words.
5. Read the interface again to see what changed. Line numbers are only good until the next read.
5b. dev_look_at_window gives a picture of the whole Duet window, drawn by Duet itself, without the DEV tag (so it looks like the real Duet; the tag stays on the real window). Use it to see how a change looks, and as the starting point of any mockup: start from what is really there, never from a guess.
6. dev_hands says whose hand each recent press was: DESIGNER means the designer stepped in, so wait for them. dev_history lists the last steps and who made each one. dev_errors lists what went wrong since the last look. dev_canvas says what a canvas that looks blank is doing.
7. After Duet's code changes, dev_reload loads the interface again. Wait three seconds after it: a call made while it loads is lost. The test design is lost too, so start a new one.
8. dev_leave_test_design throws the test design away and brings the project back. Always finish with it.
9. For mockups in a file: dev_keep_test_design saves a test design as a new file; dev_open_project opens a file that already exists, in its own tab.

A line reads: number, kind, "name", then its marks. The marks are the style names on it (sel is selected, on is switched on, folded is folded shut), its value if it is a box, and off if it cannot be pressed. Lines pushed in are inside the line above.
4b. dev_drag drags across the canvas through points given in design coordinates, as a hand would with the current tool: paint with the brush, draw a box, move something. dev_drag_box pulls a box across the timeline in Edit to pick clips.
What these tools cannot do: drag a layer in a panel, or answer a window from the system such as Save.`;

export const BUILDER_TOOLS: ToolDef[] = [
  { name: "dev_guide", description: "Builder tool. How to check Duet's interface with the dev_ tools. Read it once.", inputSchema: { type: "object", properties: {} } },
  {
    name: "dev_test_design",
    description: "Builder tool. Put the open project away and start a clean test design that is never saved. Call it before any check, so a real project is never touched.",
    inputSchema: { type: "object", properties: { sample: { ...bool, description: "True to start with a frame that holds a shape and a group, and a plain shape beside it." } } },
  },
  {
    name: "dev_keep_test_design",
    description: "Builder tool. Save the test design as a project file, with no window to ask where. For mockups. Give the full path of a new file that ends in .duet.",
    inputSchema: { type: "object", properties: { path: str }, required: ["path"] },
  },
  { name: "dev_leave_test_design", description: "Builder tool. Throw the test design away and bring back the project that was open before it.", inputSchema: { type: "object", properties: {} } },
  {
    name: "dev_open_project",
    description: "Builder tool. Open a project file in its own tab, with no window to ask which, and work in it from then on. For mockups the designer asked for in a file. A test design on screen is thrown away first. Give the full path of a .duet file.",
    inputSchema: { type: "object", properties: { path: str }, required: ["path"] },
  },
  {
    name: "dev_read_interface",
    description: "Builder tool. What the interface shows right now, as numbered lines of words: buttons, boxes, rows and text, with their marks.",
    inputSchema: { type: "object", properties: { filter: { ...str, description: "Only lines with these words in them." }, max: { ...num, description: "The most lines to give back. 200 if left out." } } },
  },
  {
    name: "dev_hover",
    description: "Builder tool. Put the pointer on something in the interface, by line number or by name, the way a hand does, without pressing; leave true takes it off again. hold waits that many seconds (up to 5) before answering, so a picture taken next shows what hover brought. It says whether a video inside is playing and where it is (#476). across puts the pointer that far along it, for a picture that scrubs (#530).",
    inputSchema: { type: "object", properties: { ...which, leave: { ...bool, description: "True to take the pointer off." }, hold: { ...num, description: "Seconds to wait before answering, up to 5." }, across: { ...num, description: "How far along the thing the pointer sits, 0 its left edge to 1 its right. Default the middle." } } },
  },
  {
    name: "dev_press",
    description: "Builder tool. Press something in the interface, by line number or by name. With offset, press the bare spot that far from its middle instead, such as empty room beside a button.",
    inputSchema: {
      type: "object",
      properties: {
        ...which,
        keys: held,
        double: { ...bool, description: "True for a double click." },
        right: { ...bool, description: "True for a right click." },
        offset: { type: "array", items: num, description: "[dx, dy] in screen pixels from the middle of what is named; whatever is under that spot is pressed." },
      },
    },
  },
  {
    name: "dev_clipboard",
    description: "Builder tool. Press Copy, Cut or Paste (cmd C, X or V). With a name or a line, its words are picked first, as a hand dragging over them would; without, nothing is picked, so Copy goes to what is selected (things or keyframes). Answers what landed on the clipboard; Paste uses what the last Copy or Cut here put there, or text if given (#501, #176).",
    inputSchema: { type: "object", properties: { ...which, press: { ...str, description: "copy, cut or paste. copy if left out." }, text: { ...str, description: "With paste: the text on the clipboard, in place of the last copy." } } },
  },
  {
    name: "dev_menu",
    description: "Builder tool. Run an item of the app menu (the Mac menu bar, the drawn Windows menu) by its words, such as menu \"Window\", item \"Cut and join clips\". Items inside a list are found too. For screens only the menu opens.",
    inputSchema: { type: "object", properties: { menu: str, item: str }, required: ["menu", "item"] },
  },
  {
    name: "dev_type",
    description: "Builder tool. Write in a box, replacing what is in it. On a choice list, text picks the option with those words.",
    inputSchema: { type: "object", properties: { ...which, text: str, enter: { ...bool, description: "True to press Enter after." } }, required: ["text"] },
  },
  {
    name: "dev_slide",
    description: "Builder tool. Drag a slider as a hand would: from where it is to `to`, (in the clip preview, the Start or End of the part, to `to` seconds of the clip), about 60 moves a second for `ms` milliseconds (600 if left out), then let go. Answers how long each move took to handle and to reach the screen, so a lag can be measured. On a round angle dial, `to` is in degrees (0 points right, 90 down) and the hand goes round the short way. On a number box's letter (the X beside a number), drags the letter sideways until the number reads `to`, and says what the picked thing looked like halfway, so a number that only changes on letting go shows. On a colour wheel (\"Shadows wheel\", \"Midtones wheel\", \"Highlights wheel\"), pushes it toward the direction `to` in degrees (0 right is red, 90 up is green-yellow, 180 cyan, 270 blue-magenta) by `by` (0 to 100, 50 if left out), from where its dot is.",
    inputSchema: { type: "object", properties: { ...which, to: num, ms: num, by: num }, required: ["to"] },
  },
  {
    name: "dev_key",
    description: "Builder tool. Press a key, such as f, Escape, Delete or ArrowLeft, as if the canvas had the attention.",
    inputSchema: { type: "object", properties: { key: str, keys: held }, required: ["key"] },
  },
  {
    name: "dev_drag_clip",
    description:
      "Builder tool. Drag a clip on the timeline in Edit, the way a hand would: by its middle to move it, or by its start or end to trim it. by is how many seconds along (minus for earlier). track names another track to move it onto. keys are held the whole way (cmd pushes clips along instead of covering them); noSnap turns the timeline's magnet off for the drag so it does not snap. trace samples row heights and the clip's track after each move; park holds extra moves on the seam between the clip's track and track. The answer says what the timeline said during the drag and where every clip is after it.",
    inputSchema: {
      type: "object",
      properties: {
        clip: { ...str, description: "The clip's name as the timeline shows it." },
        nth: { ...num, description: "When several clips share the name: which one, counting from the left, from 1." },
        part: { type: "string", enum: ["middle", "start", "end"], description: "Where to hold it. middle if left out." },
        by: { ...num, description: "Seconds to drag along: plus is later, minus is earlier." },
        track: { ...str, description: "The name of a track to drop it on, or below / above to overshoot past the last / first track. Left out, it stays on its own." },
        scroll: { ...num, description: "Scroll the timeline this many pixels down (minus is up) halfway through the drag, as a wheel does while a clip is held." }, keys: held,
        noSnap: { ...bool, description: "True to turn snapping off (the magnet) for this drag, so it does not snap to edges." },
        trace: { ...bool, description: "True to sample [data-row] heights and the clip's track after each move and include a JSON summary." },
        park: { ...num, description: "Number of extra pointer moves held at the exact seam between the clip's track and `track`." },
        roam: { ...num, description: "Seconds to wander over the tracks first, up to 10, fast and in all directions as a hand does before it settles. The answer then says whether any clip was ever drawn twice." },
        edge: { type: "string", enum: ["left", "right"], description: "After the drag, take the pointer to that edge of the timeline and hold it there before letting go, as a hand does to take a clip further than the timeline shows (#380)." },
        hold: { ...num, description: "With edge: seconds to hold there, up to 5. 1 if left out." },
      },
      required: ["clip", "by"],
    },
  },
  {
    name: "dev_drag_box",
    description:
      "Builder tool. Pull a box across the timeline in Edit, the way a hand would, to pick clips. It starts at second from.at on the track from.track and lets go at to.at on to.track. A track called below means the empty room under the last track. keys are held (shift or cmd keeps what was picked). The answer says which clips are picked after it and where the playhead is.",
    inputSchema: {
      type: "object",
      properties: {
        from: { type: "object", properties: { track: str, at: num }, required: ["track", "at"] },
        to: { type: "object", properties: { track: str, at: num }, required: ["track", "at"] },
        keys: held,
      },
      required: ["from", "to"],
    },
  },
  {
    name: "dev_drop_transition",
    description:
      "Builder tool. Drag a transition tile from the Library onto a cut on the timeline in Edit, the way a hand would, and let go there. Open the Library tab with Transitions picked in its tree first, and the video in Edit. The cut is named by the clip that comes in after it. The answer says whether every cut showed its + during the drag, whether the cut lit up under the tile, and every clip after it with the transition it comes in with.",
    inputSchema: {
      type: "object",
      properties: {
        transition: { ...str, description: "The transition's name as its tile shows it, such as Dissolve." },
        clip: { ...str, description: "The clip that comes in at the cut, by its name on the timeline." },
        hold: { ...num, description: "Seconds to hold the tile over the cut before letting go, so a picture of the window can be taken meanwhile. 0 if left out." },
      },
      required: ["transition", "clip"],
    },
  },
  {
    name: "dev_drop_footage",
    description:
      "Builder tool. Drag footage from Media onto the timeline in Edit, the way a hand would, and let go on a track at a second. keys are held (cmd pushes clips along instead of covering them). top true drops on the top edge of the track, which makes a new track above. The answer says what the timeline said and where every clip is after it.",
    inputSchema: {
      type: "object",
      properties: {
        item: { ...str, description: "The footage's name as Media shows it. Or preview, to drag the marked part from the clip preview (a clip double-clicked in Media)." },
        track: { ...str, description: "The name of the track to drop it on." },
        at: { ...num, description: "The second on the timeline where it lands." },
        keys: held,
        top: { ...bool, description: "True to drop on the top edge of the track: a new track above it." },
      },
      required: ["item", "track", "at"],
    },
  },
  {
    name: "dev_drag_marker",
    description:
      "Builder tool. In Edit or Motion, drag a marker on the timeline's ruler the way a hand would: its head moves it (a range moves whole), part end pulls its right edge (a moment becomes a range), part start pulls a range's left edge. Click: by 0 presses the head and lets go, which picks it and does not move the playhead. (#344) The answer says where the marker is after.",
    inputSchema: {
      type: "object",
      properties: {
        marker: { ...str, description: "The marker's name, or its number counting from the left (1 is the first)." },
        part: { ...str, description: "head (the default), start or end." },
        by: { ...num, description: "Seconds to drag it, minus for left." },
      },
      required: ["marker", "by"],
    },
  },
  {
    name: "dev_drag_media",
    description:
      "Builder tool. In Media, drag a clip, picture, sound or folder onto a folder, the way a hand would, in the list or the grid. If the one dragged is picked with others, they all go, as a hand dragging a picked group. into empty drops it out of folders, on the open space of Media. The answer says which folder each thing is in after it (#325).",
    inputSchema: {
      type: "object",
      properties: {
        item: { ...str, description: "The name of the thing to drag, as Media shows it." },
        into: { ...str, description: "The folder's name, or empty for the open space of Media." },
      },
      required: ["item", "into"],
    },
  },
  {
    name: "dev_drop_file",
    description:
      "Builder tool. Drop a file from the computer onto the timeline in Edit at a track and second, without giving its path on the drag (testing the Windows path). keys are held (cmd pushes clips along instead of covering them). top true drops on the top edge of the track, which makes a new track above. The answer lists clips on the tracks with start/end and what Media now holds.",
    inputSchema: {
      type: "object",
      properties: {
        path: { ...str, description: "Full path on disk to a video, sound, or picture file." },
        track: { ...str, description: "The name of the track to drop it on." },
        at: { ...num, description: "The second on the timeline where it lands." },
        keys: held,
        top: { ...bool, description: "True to drop on the top edge of the track: a new track above it." },
      },
      required: ["path", "track", "at"],
    },
  },
  {
    name: "dev_drag",
    description: "Builder tool. Drag across the canvas with the current tool, through points in design coordinates (the same as x and y of elements on the page). Two points or more.",
    inputSchema: {
      type: "object",
      properties: {
        points: { type: "array", items: { type: "array", items: num }, description: "[[x, y], ...] in design coordinates." },
        keys: held,
        pen: { ...bool, description: "True to drag as a pen on a drawing tablet instead of a mouse." },
        pressure: { ...num, description: "With pen: how hard, from 0 to 1. 0.5 if left out." },
        double: { ...bool, description: "True to end with a double click at the last point, such as on a frame's name (give the same point twice)." },
      },
      required: ["points"],
    },
  },
  {
    name: "dev_drag_export",
    description: "Builder tool. On the Export page, drag a waiting video by its grip the way a hand would, and let go before another waiting video, or at the end of the line. The answer says the order of the line after it.",
    inputSchema: {
      type: "object",
      properties: {
        video: { ...str, description: "The name of the waiting video to drag, as its row starts." },
        before: { ...str, description: "The name of the waiting video to let go before. Left out, it goes to the end of the line." },
      },
      required: ["video"],
    },
  },
  {
    name: "dev_drag_export_part",
    description: "Builder tool. On the Export page, drag one end of the scene strip the way a hand would, and let go at a second. The answer says the part the page will make and the scene's work area after it.",
    inputSchema: {
      type: "object",
      properties: {
        end: { type: "string", enum: ["start", "end"], description: "Which end of the lit part to drag." },
        to: { ...num, description: "The second to let go at." },
      },
      required: ["end", "to"],
    },
  },
  {
    name: "dev_hands",
    description: "Builder tool. Whose hand each recent press was: every click, double click, right click, key and drop in Duet, marked DESIGNER (a real mouse or keyboard: the designer stepped in) or tool (a dev_ tool). Check it before and during a test, so you never work over the designer. seconds: how far back, 120 if left out.",
    inputSchema: { type: "object", properties: { seconds: { ...num, description: "How many seconds back. 120 if left out." } } },
  },
  {
    name: "dev_history",
    description: "Builder tool. The last steps in the history: what each one is called, who made it, and where the design is now.",
    inputSchema: { type: "object", properties: { last: { ...num, description: "How many steps, counting back from the newest. 12 if left out." } } },
  },
  {
    name: "dev_video",
    description: "Builder tool. Stand in for the two system windows of the video screen. add: put a video file in the list by its full path. export: make the video at a full path. clear: empty the list. For a frame that plays: frame makes the video of the frame with id at a full path, and clock moves the clock to the second t and says what the canvas shows then. sound says what is heard right now and, without moving anything, how far each clip's picture is from where it should be. watch plays from t for seconds (whole scene by default, up to 60) and says, frame by frame, where the picture stood still or jumped, as an eye would see a freeze or a flash. listen plays the same way and measures what each clip sends to the speakers: it says where a clip has sound but nothing was heard, also under music. plays tells the same about the last six plays, whoever pressed Play, so a freeze someone saw can be looked up.",
    inputSchema: { type: "object", properties: { do: { type: "string", enum: ["add", "export", "clear", "frame", "clock", "sound", "watch", "listen", "plays"] }, path: str, id: str, t: { type: "number" }, seconds: { type: "number" } }, required: ["do"] },
  },
  {
    name: "dev_look_at_window",
    description: "Builder tool. See the whole Duet window as it is right now, drawn by Duet itself like the picture Feedback attaches: only Duet, nothing else on the screen. Use it to check how a change looks, and to start a mockup from what is really there. maxSize is the longest side in pixels (default 1600). The picture leaves out the DEV tag and the folder name that mark Duet dev (they stay on the real window), so it looks like the real Duet and is fit for the website; set keepDevTag true to keep them.",
    inputSchema: { type: "object", properties: { maxSize: num, keepDevTag: bool } },
  },
  { name: "dev_reload", description: "Builder tool. Load the interface again, so a change to Duet's code is surely the one running. A test design does not survive it: the project that was open comes back.", inputSchema: { type: "object", properties: {} } },
  {
    name: "dev_no_ai",
    description: "Builder tool. Show the chat as it is on a computer with no AI app, to check the steps it shows then (#20). Look again in the chat finds the real apps and ends it.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "dev_errors",
    description: "Builder tool. Errors and warnings Duet has shown since the last look.",
    inputSchema: { type: "object", properties: { keep: { ...bool, description: "True to leave them in the list." } } },
  },
  {
    name: "dev_canvas",
    description: "Builder tool. What each design canvas on screen is doing: its size, when it last drew, what covers its middle, the view's place and zoom, and how many things the design shows. For a canvas that looks blank.",
    inputSchema: { type: "object", properties: {} },
  },
];

/** Each canvas in the window, read without changing anything. */
function canvasReport(): string {
  const s = getState();
  const doc = seenDoc(s);
  const head = `project ${s.project.name} · view x ${s.viewport.x.toFixed(0)} y ${s.viewport.y.toFixed(0)} zoom ${s.viewport.zoom.toFixed(2)} · ${doc.rootIds.length} things at the top, ${Object.keys(doc.elements).length} in all · AI working area ${s.aiWork ? "on" : "off"} · change in progress ${s.transientDoc ? "yes" : "no"} · space ${getLayout().space}`;
  const canvases = [...document.querySelectorAll<HTMLCanvasElement>(".canvas-wrap canvas")];
  if (!canvases.length) return `${head}\nno design canvas in the window`;
  const lines = canvases.map((c, i) => {
    const r = c.getBoundingClientRect();
    const drawn = c.dataset.drawnAt ? `${Math.round((Date.now() - Number(c.dataset.drawnAt)) / 1000)} s ago, in ${c.dataset.drawMs ?? "?"} ms (slowest since the last look ${c.dataset.drawSlowest ?? "?"} ms)` : "never";
    c.dataset.drawSlowest = "0";
    const mid = r.width && r.height ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
    const covered = !mid ? "nothing (off screen or no size)" : mid === c ? "the canvas itself" : `${mid.tagName.toLowerCase()}${mid.className && typeof mid.className === "string" ? `.${mid.className.split(" ").join(".")}` : ""}`;
    let painted = "unknown";
    try {
      const px = c.getContext("2d")?.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data;
      if (px) painted = `rgba(${px[0]}, ${px[1]}, ${px[2]}, ${px[3]})`;
    } catch {
      /* a canvas that cannot be read says unknown */
    }
    return `canvas ${i + 1}: ${c.width}×${c.height} px, shown ${Math.round(r.width)}×${Math.round(r.height)} at ${Math.round(r.left)},${Math.round(r.top)} · last drew ${drawn} · middle pixel ${painted} · on top in the middle: ${covered}`;
  });
  return `${head}\n${lines.join("\n")}`;
}

/** How far each picture under the playhead is from where it should be, read without moving anything (#425). */
function pictureGaps(): string {
  const s = getState();
  const doc = currentDoc(s);
  const scene = s.clock.scene ? doc.elements[s.clock.scene] : null;
  if (!scene) return "no frame that plays is open";
  const heard = clockNow();
  const t = heard ?? s.clock.t;
  const lines = clipsIn(doc, scene.id).flatMap((id) => {
    const el = doc.elements[id];
    const { start } = spanOf(el, scene);
    // a clip inside a transition is on screen past its own span, so it is reported there too
    const shown = shownSpanOf(doc, el, scene);
    if (el.type !== "video" || t < shown.start || t >= shown.end) return [];
    const at = clipMoment(id);
    if (at === null) return [`${el.name}: picture not ready (${clipState(id)})`];
    return [`${el.name}: picture ${Math.round((at - fileTimeAt(el, start, t)) * 1000)} ms from the ${heard === null ? "playhead" : "audio clock"} (${clipState(id)})`];
  });
  return `${s.clock.playing ? "playing" : "paused"} at ${t.toFixed(2)} s\n${lines.join("\n") || "no picture here"}`;
}

/**
 * Watch playing the way an eye does (#531): play the open scene from t, and on every frame the screen draws, note what
 * the canvas is given for the clip under the playhead and a tiny print of that picture. Says where the picture stood still while the voice ran on, and where it jumped, so a freeze or a
 * flash is found without filming the window. The window must be on screen, as frames are drawn only then.
 */
async function watchPlaying(t: number, seconds: number): Promise<ToolResult> {
  const s0 = getState();
  const scene = s0.clock.scene ? currentDoc(s0).elements[s0.clock.scene] : null;
  if (!scene?.duration) return fail("No frame that plays is open. Open one on the timeline first.");
  if (document.visibilityState !== "visible") return fail("The Duet dev window is hidden or minimised, so it draws no frames. Bring it on screen first.");
  const long = Math.min(60, seconds > 0 ? seconds : scene.duration - t);
  const small = Object.assign(document.createElement("canvas"), { width: 8, height: 8 });
  const g = small.getContext("2d", { willReadFrequently: true })!;
  type Seen = { clip: string; at: number; name: string; print: number[]; file: number | null; off: number };
  const seen: Seen[] = [];
  seek(t);
  await settle();
  play();
  const began = performance.now();
  await new Promise<void>((done) => {
    const look = () => {
      const s = getState();
      const doc = currentDoc(s);
      const at = clockNow() ?? s.clock.t;
      const el = clipsIn(doc, scene.id)
        .map((id) => doc.elements[id])
        .find((e) => e.type === "video" && at >= shownSpanOf(doc, e, scene).start && at < shownSpanOf(doc, e, scene).end);
      if (el) {
        const pic = clipShownOf(el);
        let print: number[] = [];
        if (pic) {
          try {
            g.drawImage(pic, 0, 0, 8, 8);
            print = Array.from(g.getImageData(0, 0, 8, 8).data.filter((_, i) => i % 4 === 1));
          } catch {
            print = [];
          }
        }
        const heard = clockNow();
        const file = clipMoment(el.id);
        const off = file === null || heard === null ? NaN : file - fileTimeAt(el, spanOf(el, scene).start, heard);
        seen.push({ clip: el.id, at, off, name: el.name, print, file });
      }
      if (performance.now() - began < long * 1000 && getState().clock.playing) requestAnimationFrame(look);
      else done();
    };
    requestAnimationFrame(look);
  });
  pause();
  const diff = (a: number[], b: number[]) => (a.length && b.length ? a.reduce((n, x, i) => n + Math.abs(x - b[i]), 0) / a.length : 999);
  const lines: string[] = [];
  let still: Seen | null = null;
  for (let i = 1; i < seen.length; i++) {
    const a = seen[i - 1];
    const b = seen[i];
    const d = diff(a.print, b.print);
    if (d < 0.3 && a.name === b.name) still ??= a;
    else {
      if (still && b.at - still.at > 0.12)
        lines.push(`${still.at.toFixed(2)}-${b.at.toFixed(2)} s: ${b.name} stood still for ${(b.at - still.at).toFixed(2)} s${still.file === a.file ? "" : ", though the player moved on: the footage itself is still there"}`);
      still = null;
      if (d > 25) lines.push(`${b.at.toFixed(2)} s: the picture jumped (${b.name}${a.name !== b.name ? `, after ${a.name}: a cut` : ""})`);
    }
  }
  const cuts = seen.flatMap((x, i) => {
    if (i && seen[i - 1].clip === x.clip) return [];
    const near = (s: number) => seen.find((y) => y.clip === x.clip && y.at >= x.at + s && Number.isFinite(y.off));
    return [`${x.at.toFixed(2)} s: ${[0, 0.3, 1].map((s) => near(s)).map((y) => (y ? Math.round(y.off * 1000) : "-")).join(", ")}`];
  });
  lines.push(`At each cut, ms ahead of the voice at once, 0.3 s and 1 s after: ${cuts.join("; ")}.`);
  lines.push(`The play: ${lastPlays().pop() ?? "not noted"}.`);
  const fps = seen.length / Math.max(0.001, (performance.now() - began) / 1000);
  return { text: `Watched ${long.toFixed(1)} s from ${t} s, ${seen.length} frames (${fps.toFixed(0)} a second).\n${lines.join("\n") || "The picture moved on every frame."}` };
}

/**
 * Listen to playing the way an ear does (#439): play the open scene from t, measure what each clip
 * sends to the speakers, and hold it against how loud its footage is at that moment. Says where sound is missing.
 */
async function listenPlaying(t: number, seconds: number): Promise<ToolResult> {
  const s0 = getState();
  const doc = currentDoc(s0);
  const scene = s0.clock.scene ? doc.elements[s0.clock.scene] : null;
  if (!scene?.duration) return fail("No frame that plays is open. Open one on the timeline first.");
  const long = Math.min(60, seconds > 0 ? seconds : scene.duration - t);
  const ids = clipsIn(doc, scene.id);
  const files = [...new Set(ids.map((id) => doc.elements[id].src))];
  const peaks = new Map(await Promise.all(files.map(async (f) => [f, await peaksOf(f)] as const)));
  const ear = listenIn();
  const heard = new Map<string, Heard[]>(ids.map((id) => [id, []]));
  seek(t);
  await settle();
  play();
  const began = performance.now();
  while (performance.now() - began < long * 1000 && getState().clock.playing) {
    const now = ear.now();
    if (now)
      for (const id of ids) {
        const want = shouldBe(doc, scene, doc.elements[id], peaks.get(doc.elements[id].src), now.t);
        heard.get(id)!.push({ t: now.t, want, got: now.loud(id) });
      }
    await new Promise((done) => setTimeout(done, 20));
  }
  pause();
  ear.stop();
  const played = ids.filter((id) => heard.get(id)!.some((h) => h.want > 0));
  const lines = played.map((id) => {
    const lost = holes(heard.get(id)!);
    return `${doc.elements[id].name}: ${lost.length ? `HAS SOUND, NOTHING HEARD at ${lost.map((h) => `${h.from.toFixed(1)}-${h.to.toFixed(1)} s`).join(", ")}` : "heard all through"}`;
  });
  return { text: `Listened ${long.toFixed(1)} s from ${t} s. ${soundState()}\n${lines.join("\n") || "No clip has sound there."}` };
}

export const isBuilderTool = (name: string) => BUILDER_TOOLS.some((t) => t.name === name);

// ---- errors ----

const errors: string[] = [];
let watching = false;

function note(kind: string, parts: unknown[]) {
  const text = parts.map((p) => (p instanceof Error ? (p.stack ?? p.message) : typeof p === "string" ? p : JSON.stringify(p))).join(" ");
  errors.push(`${kind}: ${text.slice(0, 600)}`);
  if (errors.length > 50) errors.shift();
}

/** Start keeping what goes wrong. Called once when the tools are switched on. */
export function watchErrors() {
  if (watching || typeof window === "undefined") return;
  watching = true;
  watchHands();
  window.addEventListener("error", (e) => note("error", [e.error ?? e.message]));
  window.addEventListener("unhandledrejection", (e) => note("error", [e.reason]));
  for (const kind of ["error", "warn"] as const) {
    const was = console[kind].bind(console);
    console[kind] = (...parts: unknown[]) => {
      note(kind === "warn" ? "warning" : "error", parts);
      was(...parts);
    };
  }
}

// ---- reading the interface ----

export interface Line {
  kind: string;
  name: string;
  marks: string[];
  depth: number;
}

/** One line the way an AI reads it. */
export function lineText(n: number, l: Line): string {
  return `${"  ".repeat(l.depth)}${n} ${l.kind} "${l.name}"${l.marks.length ? ` [${l.marks.join(", ")}]` : ""}`;
}

/**
 * Which line a name means. An exact name wins over one that only holds the words.
 * Returns the place in the list, or a message that says why none was picked.
 */
export function pick(lines: Pick<Line, "kind" | "name">[], name: string, nth?: number): number | string {
  const want = name.trim().toLowerCase();
  if (!want) return "Say which thing: give n or name.";
  const pressable = lines.map((l, i) => ({ l, i })).filter((x) => x.l.kind !== "text");
  const exact = pressable.filter((x) => x.l.name.toLowerCase() === want);
  const found = exact.length ? exact : pressable.filter((x) => x.l.name.toLowerCase().includes(want));
  if (!found.length) return `Nothing on the screen is called "${name}". Read the interface again.`;
  if (nth !== undefined) return found[nth - 1]?.i ?? `There are only ${found.length} things called "${name}".`;
  if (found.length > 1) return `${found.length} things are called "${name}": lines ${found.map((x) => x.i + 1).join(", ")}. Give n, or nth.`;
  return found[0].i;
}

const PRESSABLE = 'button, a[href], input, select, textarea, [role="button"], [role="tab"], [role="menuitem"], [draggable="true"], [title], [contenteditable="true"]';
const SKIP = new Set(["SCRIPT", "STYLE", "SVG", "CANVAS", "NOSCRIPT", "OPTION"]);

let lastRead: { line: Line; el: HTMLElement }[] = [];

const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/** Something made to be pressed that says so only by its pointer, such as a tab or an idea in the chat. */
function pointsAt(el: HTMLElement): boolean {
  if (getComputedStyle(el).cursor !== "pointer") return false;
  // the pointer is handed down to everything inside, so only the outermost one counts
  return !el.parentElement || getComputedStyle(el.parentElement).cursor !== "pointer";
}

const isBox = (el: HTMLElement) => el.matches("input, textarea, select");

/** The words beside a box that say what it is for. */
function labelOf(el: HTMLElement): string {
  const label = el.closest("label") ?? el.previousElementSibling;
  return label && label !== el ? squash(label.textContent ?? "") : "";
}

function nameOf(el: HTMLElement): string {
  const box = el as HTMLInputElement;
  const words = squash(el.textContent ?? "");
  // a holder with a hint, such as the top of the chat, is named by the hint, not by everything inside it
  const holder = !!el.title && el.children.length > 0 && !el.matches("button, a[href]") && !el.draggable;
  const own = el.getAttribute("aria-label") || (isBox(el) ? box.placeholder || box.title || labelOf(el) || box.name : holder ? el.title : words || el.title) || "";
  return squash(own).slice(0, 80);
}

function kindOf(el: HTMLElement): string {
  const role = el.getAttribute("role");
  if (role) return role;
  if (el.matches("button")) return "button";
  if (el.matches("a[href]")) return "link";
  if (el.matches("select")) return "choice";
  if (el.matches("input, textarea, [contenteditable='true']")) return "box";
  if (el.draggable) return "row";
  return "thing";
}

function marksOf(el: HTMLElement): string[] {
  const marks = [...el.classList];
  const box = el as HTMLInputElement;
  if (el.matches("input[type='checkbox'], input[type='radio']")) marks.push(box.checked ? "ticked" : "not ticked");
  else if (el.matches("input, textarea, select")) marks.push(`value ${JSON.stringify(box.value)}`);
  if (el.title && squash(el.title).slice(0, 80) !== nameOf(el)) marks.push(`hint ${JSON.stringify(squash(el.title).slice(0, 80))}`);
  if (box.disabled) marks.push("off");
  return marks;
}

function shown(el: HTMLElement): boolean {
  if (!el.getClientRects().length) return false;
  const style = getComputedStyle(el);
  return style.visibility !== "hidden" && style.display !== "none";
}

function walk(el: HTMLElement, depth: number, covered: boolean, out: { line: Line; el: HTMLElement }[]) {
  if (SKIP.has(el.tagName.toUpperCase()) || !shown(el)) return;
  let inside = depth;
  let under = covered;
  // a holder is named by its hint, so the words inside it are still listed
  const holder = el.matches(PRESSABLE) && !!el.title && nameOf(el) === squash(el.title).slice(0, 80) && el.children.length > 0;
  if (el.matches(PRESSABLE) || (!covered && pointsAt(el))) {
    out.push({ line: { kind: kindOf(el), name: nameOf(el), marks: marksOf(el), depth }, el });
    inside = depth + 1;
    under = !holder; // its words are its name, so they are not listed again
  } else if (!covered) {
    const words = squash([...el.childNodes].filter((c) => c.nodeType === Node.TEXT_NODE).map((c) => c.textContent ?? "").join(" "));
    if (words) out.push({ line: { kind: "text", name: words.slice(0, 160), marks: [], depth }, el });
  }
  for (const child of el.children) if (child instanceof HTMLElement) walk(child, inside, under, out);
}

function readInterface(filter: unknown, max: unknown): string {
  lastRead = [];
  walk(document.body, 0, false, lastRead);
  const want = typeof filter === "string" ? filter.trim().toLowerCase() : "";
  const all = lastRead.map((r, i) => lineText(i + 1, r.line));
  const lines = want ? all.filter((t) => t.toLowerCase().includes(want)) : all;
  const most = typeof max === "number" && max > 0 ? Math.floor(max) : 200;
  const more = lines.length > most ? `\n${lines.length - most} more lines. Use filter to see less at once.` : "";
  return lines.length ? lines.slice(0, most).join("\n") + more : want ? `No line has "${filter}" in it.` : "The interface is empty.";
}

// ---- pressing ----

type Args = Record<string, unknown>;

const fail = (text: string): ToolResult => ({ text, isError: true });

/** A PNG made no larger than `most` on its long side, as base64. */
async function shrinkPng(png: ArrayBuffer, most: number): Promise<string> {
  const picture = await createImageBitmap(new Blob([png], { type: "image/png" }));
  const k = Math.min(1, most / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(picture.width * k);
  canvas.height = Math.round(picture.height * k);
  canvas.getContext("2d")!.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  return canvas.toDataURL("image/png").split(",")[1];
}
/** Long enough for the interface to draw what the press changed. */
const settle = () => new Promise<void>((r) => setTimeout(r, 80));

function find(a: Args): HTMLElement | string {
  if (typeof a.n === "number") {
    const hit = lastRead[a.n - 1]?.el;
    if (!hit) return `There is no line ${a.n}. Read the interface again.`;
    if (!hit.isConnected) return `Line ${a.n} is no longer on the screen. Read the interface again.`;
    return hit;
  }
  // a name is looked up on the screen as it is now, not as it was at the last read
  const now: { line: Line; el: HTMLElement }[] = [];
  walk(document.body, 0, false, now);
  const at = pick(now.map((r) => r.line), String(a.name ?? ""), typeof a.nth === "number" ? a.nth : undefined);
  return typeof at === "string" ? at : now[at].el;
}

function heldKeys(list: unknown) {
  const keys = Array.isArray(list) ? list.map((k) => String(k).toLowerCase()) : [];
  return { altKey: keys.includes("alt"), shiftKey: keys.includes("shift"), metaKey: keys.includes("cmd"), ctrlKey: keys.includes("ctrl") };
}

async function press(a: Args): Promise<ToolResult> {
  const named = find(a);
  if (typeof named === "string") return fail(named);
  const r = named.getBoundingClientRect();
  const off = Array.isArray(a.offset) ? (a.offset as unknown[]).map(Number) : null;
  const x = r.left + r.width / 2 + (off?.[0] || 0);
  const y = r.top + r.height / 2 + (off?.[1] || 0);
  const spot = off ? document.elementFromPoint(x, y) : named;
  if (!(spot instanceof HTMLElement)) return fail(`Nothing in the window at ${Math.round(x)}, ${Math.round(y)}.`);
  const el = spot;
  if ((el as HTMLButtonElement).disabled) return fail(`"${nameOf(el)}" is switched off and cannot be pressed.`);
  const called = off ? `the spot ${off.join(", ")} from "${nameOf(named)}" (${el.className || el.tagName.toLowerCase()})` : nameOf(el); // a press can change what it is called, such as Fold to Unfold
  const at = { bubbles: true, cancelable: true, clientX: x, clientY: y, button: a.right ? 2 : 0, ...heldKeys(a.keys) };
  el.dispatchEvent(new PointerEvent("pointerdown", at));
  el.dispatchEvent(new MouseEvent("mousedown", at));
  if (el.matches("input, textarea, select, [contenteditable='true']")) el.focus();
  el.dispatchEvent(new PointerEvent("pointerup", at));
  el.dispatchEvent(new MouseEvent("mouseup", at));
  if (a.right) el.dispatchEvent(new MouseEvent("contextmenu", at));
  else {
    el.dispatchEvent(new MouseEvent("click", at));
    if (a.double) {
      el.dispatchEvent(new MouseEvent("click", { ...at, detail: 2 }));
      el.dispatchEvent(new MouseEvent("dblclick", { ...at, detail: 2 }));
    }
  }
  await settle();
  return { text: `Pressed "${called}".${errors.length ? ` ${errors.length} errors or warnings are waiting in dev_errors.` : ""}` };
}

/**
 * The pointer arrives on a thing, or leaves it: enter and leave go to it and to everything around it, as with a real
 * pointer. Like a hand, it lands on the deepest thing at that spot inside it, such as the picture in a Media tile, which
 * scrubs only when the pointer is on it (#530). across puts it that far along the thing, 0 its left edge and 1 its right.
 */
async function hover(a: Args): Promise<ToolResult> {
  const el = find(a);
  if (typeof el === "string") return fail(el);
  const r = el.getBoundingClientRect();
  const along = a.across === undefined ? 0.5 : Math.min(1, Math.max(0, Number(a.across)));
  const at = { clientX: r.left + r.width * along, clientY: r.top + r.height / 2 };
  const under = document.elementFromPoint(at.clientX, at.clientY);
  const on = under instanceof HTMLElement && el.contains(under) ? under : el;
  const leave = !!a.leave;
  on.dispatchEvent(new PointerEvent(leave ? "pointerout" : "pointerover", { ...at, bubbles: true }));
  on.dispatchEvent(new MouseEvent(leave ? "mouseout" : "mouseover", { ...at, bubbles: true }));
  for (let up: HTMLElement | null = on; up; up = up.parentElement) {
    up.dispatchEvent(new PointerEvent(leave ? "pointerleave" : "pointerenter", at));
    up.dispatchEvent(new MouseEvent(leave ? "mouseleave" : "mouseenter", at));
  }
  // a hand arriving also moves: what reads where the pointer is, such as the ~ key, listens for that (#385)
  if (!leave) {
    on.dispatchEvent(new PointerEvent("pointermove", { ...at, bubbles: true }));
    on.dispatchEvent(new MouseEvent("mousemove", { ...at, bubbles: true }));
  }
  const hold = Math.min(5, Math.max(0, Number(a.hold) || 0));
  if (hold) await new Promise((done) => setTimeout(done, hold * 1000));
  await settle();
  const video = el.querySelector("video");
  const playing = video ? ` Its video is ${video.paused ? "still" : "playing"}, at ${video.currentTime.toFixed(2)} s.` : "";
  return { text: `The pointer ${leave ? "left" : "is on"} "${nameOf(el)}".${playing}${errors.length ? ` ${errors.length} errors or warnings are waiting in dev_errors.` : ""}` };
}

/** Run a menu item by its words, from the one menu list the Mac and Windows menus are built from. */
function menu(a: Args): ToolResult {
  const want = (v: unknown) => String(v ?? "").trim().toLowerCase();
  const group = menuList([], true).find((g) => want(g.text) === want(a.menu));
  if (!group) return fail(`No menu is called "${String(a.menu)}".`);
  const find = (items: MenuEntry[]): Extract<MenuEntry, { kind: "item" }> | undefined => {
    for (const e of items) {
      if (e.kind === "item" && want(e.text).replace(/[.…]+$/, "") === want(a.item).replace(/[.…]+$/, "")) return e;
      if (e.kind === "list") {
        const inner = find(e.items);
        if (inner) return inner;
      }
    }
  };
  const it = find(group.items);
  if (!it) return fail(`${group.text} has no item called "${String(a.item)}".`);
  if (it.enabled === false) return fail(`"${it.text}" cannot be chosen now.`);
  it.run();
  return { text: `Ran ${group.text} > ${it.text}.` };
}

/** What the last Copy or Cut made here put on the clipboard, for the next Paste. */
let board = "";

/** Press Copy, Cut or Paste, after picking the words of a thing if one is named, then say what the clipboard got. It picks words even where a hand cannot, so whether a hand can pick them is checked by hand. */
async function clipboard(a: Args): Promise<ToolResult> {
  const press = a.press === "cut" || a.press === "paste" ? a.press : "copy";
  const named = a.name !== undefined || a.n !== undefined ? find(a) : null;
  if (typeof named === "string") return fail(named);
  const picked = window.getSelection();
  picked?.removeAllRanges();
  let words = "";
  if (named && picked) {
    const range = document.createRange();
    range.selectNodeContents(named);
    picked.addRange(range);
    words = picked.toString();
  }
  const data = new DataTransfer();
  if (press === "paste") data.setData("text/plain", typeof a.text === "string" ? a.text : board);
  const ev = new ClipboardEvent(press, { bubbles: true, cancelable: true, clipboardData: data });
  (named ?? (document.activeElement instanceof HTMLElement ? document.activeElement : document.body)).dispatchEvent(ev);
  picked?.removeAllRanges();
  await settle();
  if (!ev.clipboardData) return fail("This window cannot hand a clipboard to a made-up Copy.");
  const note = errors.length ? ` ${errors.length} errors or warnings are waiting in dev_errors.` : "";
  if (press === "paste") return { text: `${ev.defaultPrevented ? "Pasted" : "Nothing in Duet took the Paste"}: ${data.getData("text/plain").slice(0, 300)}${note}` };
  if (!ev.defaultPrevented) return { text: `Nothing in Duet took the ${press === "cut" ? "Cut" : "Copy"}, so the window did it itself. The picked words were: ${JSON.stringify(words)}${note}` };
  board = data.getData("text/plain");
  return { text: `${named ? `Picked ${words ? `the words ${JSON.stringify(words.slice(0, 200))}` : "no words"}. ` : ""}The clipboard got:\n${board.slice(0, 600)}${note}` };
}

async function type(a: Args): Promise<ToolResult> {
  const el = find(a);
  if (typeof el === "string") return fail(el);
  // a choice list is picked from by the words of one of its options, or by its value
  if (el instanceof HTMLSelectElement) {
    const want = String(a.text ?? "").trim().toLowerCase();
    const option = Array.from(el.options).find((o) => o.text.trim().toLowerCase() === want || o.value.toLowerCase() === want);
    if (!option) return fail(`"${nameOf(el)}" has no choice "${a.text}". It has: ${Array.from(el.options, (o) => o.text.trim()).join(", ")}.`);
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(el, option.value);
    el.dispatchEvent(new Event("change", { bubbles: true }));
    await settle();
    return { text: `Picked "${option.text.trim()}".` };
  }
  if (!el.matches("input, textarea")) return fail(`"${nameOf(el)}" is not a box you can write in.`);
  const box = el as HTMLInputElement | HTMLTextAreaElement;
  box.focus();
  // the interface only hears a change that goes through the box's own setter
  const proto = box instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(box, String(a.text ?? ""));
  box.dispatchEvent(new Event("input", { bubbles: true }));
  box.dispatchEvent(new Event("change", { bubbles: true }));
  if (a.enter) {
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
    // with another window in front, a box let go of says nothing, and what was written would be lost
    if (!document.hasFocus() && document.activeElement !== box) box.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    box.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", code: "Enter", bubbles: true }));
  }
  await settle();
  return { text: `Wrote in "${nameOf(el)}".` };
}

/** Drags a slider in steps, timing each one: the work it caused, and when the screen next drew. */
/** Drag the start or end of the marked part in the clip preview to `to` seconds of the clip, as a hand would (#322). */
async function dragSourceMark(el: HTMLElement, a: Args): Promise<ToolResult> {
  const bar = el.closest<HTMLElement>(".source-bar");
  const said = document.querySelector(".source-time")?.textContent ?? "";
  const m = said.match(/\/\s*(\d+):(\d+(?:\.\d+)?)/);
  const length = m ? Number(m[1]) * 60 + Number(m[2]) : 0;
  const to = Number(a.to);
  if (!bar || !length || !Number.isFinite(to)) return fail("Say where to drag it to, in seconds of the clip.");
  const r = bar.getBoundingClientRect();
  const own = el.getBoundingClientRect();
  const x0 = own.left + own.width / 2;
  const x1 = r.left + (to / length) * r.width;
  const y = r.top + r.height / 2;
  const at = (x: number) => ({ bubbles: true, cancelable: true, pointerId: 1, button: 0, clientX: x, clientY: y });
  el.dispatchEvent(new PointerEvent("pointerdown", at(x0)));
  for (let i = 1; i <= 12; i++) {
    el.dispatchEvent(new PointerEvent("pointermove", at(x0 + ((x1 - x0) * i) / 12)));
    await new Promise((done) => setTimeout(done, 16));
  }
  el.dispatchEvent(new PointerEvent("pointerup", at(x1)));
  await settle();
  return { text: `Dragged "${nameOf(el)}" to ${to} s. The preview says: ${document.querySelector(".source-part-words")?.textContent ?? "nothing"}.` };
}

async function slide(a: Args): Promise<ToolResult> {
  const el = find(a);
  if (typeof el === "string") return fail(el);
  if (el.classList.contains("angle-dial")) return turnDial(el, a);
  if (el.classList.contains("wheel-face")) return pushWheel(el, a);
  if (el.classList.contains("source-mark")) return dragSourceMark(el, a);
  const letter = el.classList.contains("num-label") ? el : el.closest("label.f")?.querySelector<HTMLElement>(".num-label");
  if (letter) return scrubNumber(letter, a);
  if (!(el instanceof HTMLInputElement) || el.type !== "range") return fail(`"${nameOf(el)}" is not a slider.`);
  const from = Number(el.value);
  const to = Number(a.to);
  if (!Number.isFinite(to)) return fail("Say where to slide to.");
  const steps = Math.max(2, Math.round((typeof a.ms === "number" && a.ms > 0 ? a.ms : 600) / 16));
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  const work: number[] = [];
  const paint: number[] = [];
  const layout: number[] = [];
  // a ticker that runs whenever the page is free: a long gap means the page itself was busy, not the screen
  let busy = 0;
  let last = performance.now();
  let ticking = true;
  const tick = () => {
    const now = performance.now();
    busy = Math.max(busy, now - last);
    last = now;
    if (ticking) setTimeout(tick, 4);
  };
  tick();
  el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  for (let i = 1; i <= steps; i++) {
    const sent = performance.now();
    setValue.call(el, String(from + ((to - from) * i) / steps));
    el.dispatchEvent(new Event("input", { bubbles: true }));
    work.push(performance.now() - sent);
    const lay = performance.now();
    void document.body.offsetHeight; // style and layout, which the browser would otherwise do just before drawing
    layout.push(performance.now() - lay);
    // the next frame the screen draws; a hidden window may draw none, so never wait more than a second
    await new Promise<void>((done) => {
      const t = setTimeout(done, 1000);
      requestAnimationFrame(() => {
        clearTimeout(t);
        done();
      });
    });
    paint.push(performance.now() - sent);
    await new Promise((r) => setTimeout(r, Math.max(0, 16 - (performance.now() - sent))));
  }
  el.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  ticking = false;
  await settle();
  const avg = (l: number[]) => Math.round(l.reduce((x, y) => x + y, 0) / l.length);
  const most = (l: number[]) => Math.round(Math.max(...l));
  const slow = paint.filter((p) => p > 50).length;
  return {
    text: `Slid "${nameOf(el)}" from ${from} to ${el.value} in ${steps} moves. Work per move: ${avg(work)} ms on average, ${most(work)} ms at most. Move to screen: ${avg(paint)} ms on average, ${most(paint)} ms at most; ${slow} of ${steps} took over 50 ms (smooth is under 17). Style and layout per move: ${avg(layout)} ms on average, ${most(layout)} ms at most. Longest the page was busy: ${Math.round(busy)} ms.`,
  };
}

/** Drag a number box's letter sideways as a hand would (#503), one pixel for each step of the number, and see the design halfway. */
async function scrubNumber(letter: HTMLElement, a: Args): Promise<ToolResult> {
  const box = letter.closest("label.f")?.querySelector("input");
  if (!box) return fail("That letter has no number beside it.");
  const from = Number(box.value);
  const to = Number(a.to);
  if (!Number.isFinite(to)) return fail("Say which number to drag to.");
  const steps = Math.max(2, Math.round((typeof a.ms === "number" && a.ms > 0 ? a.ms : 600) / 16));
  const r = letter.getBoundingClientRect();
  const x0 = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  // a made-up pointer cannot be held by the page, so holding it is skipped for this drag
  letter.setPointerCapture = () => {};
  letter.releasePointerCapture = () => {};
  const at = (x: number) => ({ clientX: x, clientY: y, button: 0, pointerId: 1, bubbles: true });
  const round = (n: number) => Math.round(n * 100) / 100;
  const picked = () => {
    const id = getState().selection[0];
    const el = id ? seenDoc().elements[id] : undefined;
    return el ? `x ${round(el.x)}, y ${round(el.y)}, ${round(el.width)} by ${round(el.height)}, scale ${el.scaleX ?? 100}% by ${el.scaleY ?? 100}%` : "nothing picked";
  };
  const before = picked();
  let halfway = "";
  letter.dispatchEvent(new PointerEvent("pointerdown", at(x0)));
  for (let i = 1; i <= steps; i++) {
    letter.dispatchEvent(new PointerEvent("pointermove", at(x0 + ((to - from) * i) / steps)));
    await new Promise((done) => requestAnimationFrame(() => done(null)));
    if (i === Math.round(steps / 2)) halfway = `${box.value} in the box; the picked thing: ${picked()}`;
  }
  letter.dispatchEvent(new PointerEvent("pointerup", at(x0 + (to - from))));
  delete (letter as Partial<HTMLElement>).setPointerCapture;
  delete (letter as Partial<HTMLElement>).releasePointerCapture;
  await settle();
  return { text: `Dragged the "${letter.textContent}" letter from ${from} to ${box.value}. Before: ${before}. Halfway: ${halfway}. After letting go: ${picked()}.` };
}

/** Turn a round angle dial (#478) as a hand would: press on its hand, go round the short way to `to`, let go. */
async function turnDial(el: HTMLElement, a: Args): Promise<ToolResult> {
  const from = Number(el.getAttribute("aria-valuenow"));
  const to = Number(a.to);
  if (!Number.isFinite(to)) return fail("Say which angle to turn to, in degrees.");
  const turn = ((((to - from) % 360) + 540) % 360) - 180;
  const steps = Math.max(2, Math.round((typeof a.ms === "number" && a.ms > 0 ? a.ms : 600) / 16));
  const r = el.getBoundingClientRect();
  const point = (deg: number) => {
    const rad = (deg * Math.PI) / 180;
    return { clientX: r.left + r.width / 2 + Math.cos(rad) * 10, clientY: r.top + r.height / 2 + Math.sin(rad) * 10, bubbles: true, pointerId: 1 };
  };
  el.dispatchEvent(new PointerEvent("pointerdown", point(from)));
  for (let i = 1; i <= steps; i++) {
    el.dispatchEvent(new PointerEvent("pointermove", point(from + (turn * i) / steps)));
    await new Promise((done) => setTimeout(done, 16));
  }
  const kept = el.isConnected;
  el.dispatchEvent(new PointerEvent("pointerup", point(to)));
  await settle();
  const now = el.isConnected ? el : (find(a) as HTMLElement);
  return {
    text: `Turned "${nameOf(el)}" from ${from} degrees to ${now?.getAttribute?.("aria-valuenow")} degrees in ${steps} moves.${kept ? "" : " The dial was built again while it turned, so the drag lost hold of it: a hand would lose it too."}`,
  };
}

/** A colour wheel pushed as a hand would: press on it, move toward a direction, let go. The wheel moves its dot at half the hand's pace. */
async function pushWheel(el: HTMLElement, a: Args): Promise<ToolResult> {
  const deg = Number(a.to);
  if (!Number.isFinite(deg)) return fail("Say which way to push, in degrees: 0 is right (red), 90 up.");
  const by = Math.min(100, Math.max(0, typeof a.by === "number" ? a.by : 50));
  const r = el.getBoundingClientRect();
  // the wheel moves its dot half the hand's distance, in steps of its radius
  const reach = (r.width / 2 - 4) * 2 * (by / 100);
  const rad = (deg * Math.PI) / 180;
  const steps = Math.max(2, Math.round((typeof a.ms === "number" && a.ms > 0 ? a.ms : 600) / 16));
  const point = (k: number) => ({ clientX: r.left + r.width / 2 + Math.cos(rad) * reach * k, clientY: r.top + r.height / 2 - Math.sin(rad) * reach * k, bubbles: true, pointerId: 1, button: 0 });
  el.dispatchEvent(new PointerEvent("pointerdown", point(0)));
  for (let i = 1; i <= steps; i++) {
    el.dispatchEvent(new PointerEvent("pointermove", point(i / steps)));
    await new Promise((done) => setTimeout(done, 16));
  }
  el.dispatchEvent(new PointerEvent("pointerup", point(1)));
  await settle();
  return { text: `Pushed "${nameOf(el)}" toward ${deg} degrees by ${by}.${errors.length ? ` ${errors.length} errors or warnings are waiting in dev_errors.` : ""}` };
}

async function key(a: Args): Promise<ToolResult> {
  const name = String(a.key ?? "");
  if (!name) return fail("Say which key.");
  // a box that still has the attention would swallow the key
  if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.blur();
  const code = name.length === 1 ? (/[a-z]/i.test(name) ? `Key${name.toUpperCase()}` : /\d/.test(name) ? `Digit${name}` : name) : name;
  const init = { key: name, code, bubbles: true, cancelable: true, ...heldKeys(a.keys) };
  document.body.dispatchEvent(new KeyboardEvent("keydown", init));
  document.body.dispatchEvent(new KeyboardEvent("keyup", init));
  await settle();
  return { text: `Pressed the ${name} key.` };
}

/** Drag across the canvas through points in design coordinates, with the tool that is picked. */
/** Every track on the open timeline and the clips on it, with their times, as words. */
function timelineNow(): string {
  const s = getState();
  const id = s.clock.scene;
  // the whole design, not only what shows at the playhead
  const doc = currentDoc(s);
  const frame = id ? doc.elements[id] : null;
  if (!frame) return "No timeline is open.";
  const t = (n: number) => Math.round(n * 1000) / 1000;
  return trackRows(doc, frame)
    .map((r) => `${r.name}: ${[...r.items].map((el) => ({ el, sp: spanOf(el, frame) })).sort((x, y) => x.sp.start - y.sp.start).map(({ el, sp }) => `${el.name} ${t(sp.start)}-${t(sp.end)}s${el.cutIn ? ` (comes in with ${CUT_MOVE_NAMES[el.cutIn.kind]})` : ""}`).join(", ") || "empty"}`)
    .join("\n");
}

export interface DragSample {
  x: number;
  y: number;
  heights: number[];
  track: number | null;
  /** How far the clip shows behind the hand, up or down, in pixels (#505). */
  behind?: number;
}

export interface DragTraceSummary {
  moves: number;
  heightChanges: number;
  trackChanges: number;
  startHeights: number[];
  endHeights: number[];
  startTrack: number | null;
  endTrack: number | null;
  parkedOnSeam: boolean;
  mostBehind: number;
}

/** Summarise row-height and clip-track stability across pointer moves in a clip drag (#499). */
export function summarizeDragTrace(samples: DragSample[], seamY?: number | null, parkedN = 0): DragTraceSummary {
  let heightChanges = 0;
  let trackChanges = 0;
  for (let i = 1; i < samples.length; i++) {
    const prev = samples[i - 1];
    const cur = samples[i];
    if (prev.heights.length !== cur.heights.length || cur.heights.some((h, j) => h !== prev.heights[j])) heightChanges++;
    if (cur.track !== prev.track) trackChanges++;
  }
  const tail = parkedN > 0 ? samples.slice(-parkedN) : [];
  const parkedOnSeam = seamY != null && parkedN > 0 && tail.length === parkedN && tail.every((s) => Math.abs(s.y - seamY) <= 0.5);
  return {
    moves: samples.length,
    heightChanges,
    trackChanges,
    startHeights: samples[0]?.heights ?? [],
    endHeights: samples[samples.length - 1]?.heights ?? [],
    startTrack: samples[0]?.track ?? null,
    endTrack: samples[samples.length - 1]?.track ?? null,
    parkedOnSeam,
    mostBehind: Math.max(0, ...samples.map((s) => Math.abs(s.behind ?? 0))),
  };
}

/** Drag a marker's head, or a range marker's end, along the ruler, as a hand would (#344). */
async function dragMarkerOnRuler(a: Args): Promise<ToolResult> {
  const sceneId = getState().clock.scene;
  const marks = (sceneId ? currentDoc().elements[sceneId]?.markers : undefined) ?? [];
  if (!marks.length) return fail("This video has no markers. Open it and press M first.");
  const want = String(a.marker ?? "");
  const m = /^\d+$/.test(want) ? marks[Number(want) - 1] : marks.find((k) => k.name === want);
  if (!m) return fail(`No marker "${want}". There are: ${marks.map((k, i) => `${i + 1} ${k.name || "(no name)"} at ${k.t}s`).join(", ")}.`);
  const part = a.part === "end" || a.part === "start" ? a.part : "head";
  if (part === "start" && m.end === undefined) return fail("That marker is a moment, so it has no start edge to pull. Pull its end first.");
  const by = Number(a.by);
  if (!Number.isFinite(by)) return fail("Say how many seconds to drag it, as by.");
  const head = Array.from(document.querySelectorAll<HTMLElement>('.time-marker[data-name="marker"]'))[marks.indexOf(m)];
  if (!head) return fail("The timeline's ruler is not on screen.");
  // how many pixels a second is: the ruler's lane is as wide as the whole scene is long
  const lane = head.closest<HTMLElement>(".time-lane");
  const sceneLen = sceneId ? currentDoc().elements[sceneId]?.duration : undefined;
  const pps = lane && sceneLen ? lane.offsetWidth / sceneLen : NaN;
  if (!(pps > 0)) return fail("Cannot tell the timeline's scale: the ruler is not on screen.");
  const target = part === "head" ? head : head.querySelector<HTMLElement>(`[data-name="marker-${part}"]`);
  if (!target) return fail(`The marker's ${part} is not on screen.`);
  target.scrollIntoView({ block: "nearest", inline: "center" });
  await settle();
  const r = target.getBoundingClientRect();
  const x0 = r.left + r.width / 2;
  const y0 = r.top + r.height / 2;
  const spot = document.elementFromPoint(x0, y0);
  if (!(spot instanceof HTMLElement) || !target.contains(spot)) return fail(`Something covers it: "${spot instanceof HTMLElement ? spot.className || spot.tagName.toLowerCase() : "nothing"}".`);
  const base = { bubbles: true, cancelable: true, pointerId: 43, isPrimary: true, pointerType: "mouse", button: 0 };
  spot.dispatchEvent(new PointerEvent("pointerdown", { ...base, buttons: 1, clientX: x0, clientY: y0 }));
  for (let i = 1; i <= 10; i++) {
    const x = x0 + (by * pps * i) / 10;
    (document.elementFromPoint(x, y0) ?? document.body).dispatchEvent(new PointerEvent("pointermove", { ...base, buttons: 1, clientX: x, clientY: y0 }));
    await new Promise((done) => setTimeout(done, 16));
  }
  window.dispatchEvent(new PointerEvent("pointerup", { ...base, buttons: 0, clientX: x0 + by * pps, clientY: y0 }));
  await settle();
  const after = (sceneId ? currentDoc().elements[sceneId]?.markers : undefined)?.find((k) => k.id === m.id);
  if (!after) return fail("The marker is gone after the drag.");
  return { text: `Dragged the marker's ${part} by ${by}s. It now ${after.end !== undefined ? `runs from ${after.t}s to ${after.end}s` : `sits at ${after.t}s`}.` };
}

async function dragClip(a: Args): Promise<ToolResult> {
  const bars = Array.from(document.querySelectorAll<HTMLElement>(`.time-span[data-name="span-${CSS.escape(String(a.clip ?? ""))}"]`)).sort((x, y) => x.getBoundingClientRect().left - y.getBoundingClientRect().left);
  const bar = bars[(typeof a.nth === "number" ? a.nth : 1) - 1];
  if (!bar) return fail(bars.length ? `There are only ${bars.length} clips called "${a.clip}".` : `No clip called "${a.clip}" is on the timeline. Open the video in Edit first.`);
  const by = Number(a.by);
  if (!Number.isFinite(by)) return fail("Say how many seconds to drag it, as by.");
  const doc = currentDoc();
  const el = doc.elements[bar.dataset.clipId ?? ""];
  const frame = el?.parentId ? doc.elements[el.parentId] : null;
  if (!el || !frame) return fail("That clip is not in a video.");
  const sp = spanOf(el, frame);
  // a clip out of sight is scrolled there first, the way a hand would, clear of the ruler that stays on top
  bar.scrollIntoView({ block: "center", inline: "center" });
  const inPart = partOf(bar);
  showRow(bar.closest<HTMLElement>("[data-row]")!);
  await settle();
  const r = bar.getBoundingClientRect();
  const pps = r.width / Math.max(0.001, sp.end - sp.start);
  const part = a.part === "start" || a.part === "end" ? a.part : "middle";
  const x0 = part === "start" ? r.left + 2 : part === "end" ? r.right - 2 : r.left + r.width / 2;
  // held near its top, or where its volume line is not: the line would take the drag
  const onLine = (y: number) => !!document.elementFromPoint(x0, y)?.closest("svg");
  const y0 = [r.top + Math.min(10, r.height / 4), r.top + r.height * 0.7, r.bottom - 4].find((y) => !onLine(y)) ?? r.bottom - 4;
  const park = Math.max(0, Math.floor(Number(a.park) || 0));
  const trace = !!a.trace;
  let y1 = y0;
  let seamY: number | null = null;
  if (a.track === "below" || a.track === "above") {
    // past the last (or first) track, the way a hand overshoots: 60px beyond its edge
    const rows = Array.from((inPart ?? document).querySelectorAll<HTMLElement>("[data-row]")).map((r) => r.getBoundingClientRect());
    if (!rows.length) return fail("There are no tracks.");
    y1 = a.track === "below" ? Math.max(...rows.map((r) => r.bottom)) + 60 : Math.min(...rows.map((r) => r.top)) - 60;
  } else if (a.track) {
    const row = Array.from(document.querySelectorAll<HTMLElement>("[data-row]")).find((row) => row.querySelector(".time-name")?.textContent?.trim().startsWith(String(a.track)));
    if (!row) return fail(`No track called "${a.track}".`);
    const rr = row.getBoundingClientRect();
    const sr = bar.closest("[data-row]")!.getBoundingClientRect();
    // the clip goes with the hand, so it lands on the track once its own middle is there; halfway it goes over (#505)
    const way = rr.top + rr.height / 2 - (sr.top + sr.height / 2);
    if (way) seamY = y0 + way / 2;
    y1 = park > 0 && seamY !== null ? seamY : y0 + way;
  } else if (park > 0) {
    return fail("Say which track shares the seam to park on, as track.");
  }
  const spot = document.elementFromPoint(x0, y0);
  if (!(spot instanceof HTMLElement)) return fail("The clip is not in sight. Scroll the timeline to it first.");
  if (!bar.contains(spot)) return fail(`Something covers the clip: "${spot.className || spot.tagName.toLowerCase()}". Open Studio, or close what is on top.`);
  const base = { bubbles: true, cancelable: true, pointerId: 42, isPrimary: true, pointerType: "mouse", button: 0, ...heldKeys(a.keys) };
  // noSnap turns the magnet off for this drag, as a hand would, and back on after
  const snapWas = getLayout().snapping;
  if (a.noSnap) setLayout({ snapping: false });
  const readSample = (x: number, y: number): DragSample => {
    const heights = Array.from(document.querySelectorAll<HTMLElement>("[data-row]"), (row) => Math.round(row.getBoundingClientRect().height * 10) / 10);
    const now = document.querySelector<HTMLElement>(`.time-span[data-clip-id="${CSS.escape(el.id)}"]`);
    // the clip stays drawn in its own row while it is held; the row it lands on is the lit one
    const clipRow = document.querySelector<HTMLElement>("[data-row].on");
    const b = now?.getBoundingClientRect();
    const track = clipRow?.dataset.row !== undefined ? Number(clipRow.dataset.row) : null;
    return { x, y, heights, track, ...(b ? { behind: Math.round((y - y0 + (r.top + r.height / 2) - (b.top + b.height / 2)) * 10) / 10 } : {}) };
  };
  const samples: DragSample[] = [];
  spot.dispatchEvent(new PointerEvent("pointerdown", { ...base, buttons: 1, clientX: x0, clientY: y0 }));
  const steps = 10;
  const x1 = x0 + by * pps;
  // how long each move takes: the work the move starts, and until the next picture is on screen
  const work: number[] = [];
  const shown: number[] = [];
  const lanes = document.querySelector<HTMLElement>(".time-lanes");
  let rolled = "";
  let doubles = "";
  if (Number(a.roam) > 0) {
    const room = (lanes ?? bar).getBoundingClientRect();
    const begun = performance.now();
    const twice = new Set<string>();
    for (let ms = 0; ms < Math.min(10, Number(a.roam)) * 1000; ms = performance.now() - begun) {
      const s = ms / 1000;
      const x = x0 + Math.sin(s * 5) * room.width * 0.15 + Math.sin(s * 17) * 12;
      const y = y0 + (Math.sin(s * 7.3) * 0.4 + Math.sin(s * 2.1) * 0.3) * room.height;
      (document.elementFromPoint(x, y) ?? document.body).dispatchEvent(new PointerEvent("pointermove", { ...base, buttons: 1, clientX: x, clientY: y }));
      await new Promise((done) => setTimeout(done, 8));
      const drawn = Array.from(document.querySelectorAll<HTMLElement>(".time-lanes [data-clip-id]"), (b) => b.dataset.clipId!);
      drawn.filter((id, i) => drawn.indexOf(id) !== i).forEach((id) => twice.add(id));
    }
    doubles = twice.size ? ` Drawn twice on the way: ${[...twice].map((id) => doc.elements[id]?.name).join(", ")}.` : " No clip was drawn twice on the way.";
  }
  for (let i = 1; i <= steps; i++) {
    if (i === steps / 2 && inPart && Number(a.scroll)) {
      const was = partTop(inPart);
      scrollPart(inPart, was + Number(a.scroll));
      await new Promise((done) => setTimeout(done, 50));
      // the track aimed for is somewhere else on screen now
      if (a.track) y1 -= partTop(inPart) - was;
      rolled = ` Halfway its part of the timeline scrolled ${Math.round(partTop(inPart) - was)} px down.`;
    }
    const x = x0 + (by * pps * i) / steps;
    const y = y0 + ((y1 - y0) * i) / steps;
    const t0 = performance.now();
    // sent to whatever is under that spot, as a hand's would be, and it rises to the window from there
    (document.elementFromPoint(x, y) ?? document.body).dispatchEvent(new PointerEvent("pointermove", { ...base, buttons: 1, clientX: x, clientY: y }));
    work.push(performance.now() - t0);
    // a hidden window draws no pictures: then this waits at most half a second
    await Promise.race([new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))), new Promise((done) => setTimeout(done, 500))]);
    shown.push(performance.now() - t0);
    await new Promise((done) => setTimeout(done, 16));
    if (trace) samples.push(readSample(x, y));
  }
  for (let i = 1; i <= park; i++) {
    (document.elementFromPoint(x1, y1) ?? document.body).dispatchEvent(new PointerEvent("pointermove", { ...base, buttons: 1, clientX: x1, clientY: y1 }));
    await new Promise((done) => setTimeout(done, 16));
    if (trace) samples.push(readSample(x1, y1));
  }
  // held at an edge of the timeline: the pointer stays there, moving a little as a hand does, while the timeline scrolls
  const box = lanes;
  let endX = x1;
  let scrolled = "";
  if ((a.edge === "left" || a.edge === "right") && box) {
    const r = box.getBoundingClientRect();
    const names = box.querySelector<HTMLElement>(".time-name")?.getBoundingClientRect().width ?? 150;
    endX = a.edge === "left" ? r.left + names + 6 : r.right - 6;
    const was = box.scrollLeft;
    const until = performance.now() + Math.min(5, Math.max(0.1, Number(a.hold) || 1)) * 1000;
    while (performance.now() < until) {
      (document.elementFromPoint(endX, y1) ?? document.body).dispatchEvent(new PointerEvent("pointermove", { ...base, buttons: 1, clientX: endX, clientY: y1 }));
      await new Promise((done) => setTimeout(done, 50));
    }
    scrolled = ` Held at the ${a.edge} edge: the timeline scrolled ${Math.round(box.scrollLeft - was)} px.`;
  }
  await settle();
  const said = document.querySelector(".time-drag-hint")?.textContent?.trim();
  (document.elementFromPoint(endX, y1) ?? document.body).dispatchEvent(new PointerEvent("pointerup", { ...base, buttons: 0, clientX: endX, clientY: y1 }));
  if (a.noSnap) setLayout({ snapping: snapWas });
  await settle();
  const ms = (l: number[]) => l.map((v) => Math.round(v)).join(",");
  const traceText = trace ? `\nTrace: ${JSON.stringify(summarizeDragTrace(samples, seamY, park))}\nMove work ms: ${ms(work)}\nUntil on screen ms: ${ms(shown)}` : "";
  return { text: `Dragged "${a.clip}" by its ${part} ${by} s${a.track ? ` onto ${a.track}` : ""}.${rolled}${doubles}${scrolled} During the drag the timeline said: ${said ? `"${said}"` : "nothing"}.${traceText}\nNow:\n${timelineNow()}` };
}

async function dragBox(a: Args): Promise<ToolResult> {
  const state = getState();
  const frame = state.clock.scene ? currentDoc(state).elements[state.clock.scene] : null;
  const rows = Array.from(document.querySelectorAll<HTMLElement>("[data-row]"));
  const lane = rows[0]?.querySelector<HTMLElement>(".time-lane");
  if (!frame?.duration || !lane) return fail("No video is open on the timeline. Open the video in Edit first.");
  const point = (p: unknown) => {
    const { track, at } = (p ?? {}) as { track?: unknown; at?: unknown };
    const lr = lane.getBoundingClientRect();
    const x = lr.left + (Math.max(0, Number(at) || 0) * lr.width) / frame.duration!;
    if (String(track) === "below") {
      const fill = document.querySelector('.time-part[data-part="sound"] .time-fill')?.getBoundingClientRect();
      return fill && fill.height > 8 ? { x, y: fill.top + fill.height / 2 } : null;
    }
    const row = rows.find((row) => row.querySelector(".time-name")?.textContent?.trim().startsWith(String(track)));
    const r = row && shownBox(row);
    return r ? { x, y: (r.top + r.bottom) / 2 } : null;
  };
  const p0 = point(a.from);
  const p1 = point(a.to);
  if (!p0 || !p1) return fail(`No such track in sight. Use a track's name as the timeline shows it, or "below", and scroll to it first.`);
  const spot = document.elementFromPoint(p0.x, p0.y);
  if (!(spot instanceof HTMLElement) || !spot.closest(".time-lanes")) return fail("The start of the box is not in sight on the timeline. Make the timeline taller or scroll it.");
  if (spot.closest("[data-clip-id]")) return fail("There is a clip where the box would start. A box starts on empty room.");
  const base = { bubbles: true, cancelable: true, pointerId: 43, isPrimary: true, pointerType: "mouse", button: 0, ...heldKeys(a.keys) };
  const at = (x: number, y: number, buttons: number) => ({ ...base, buttons, clientX: x, clientY: y });
  spot.dispatchEvent(new PointerEvent("pointerdown", at(p0.x, p0.y, 1)));
  for (let i = 1; i <= 8; i++) {
    const x = p0.x + ((p1.x - p0.x) * i) / 8;
    const y = p0.y + ((p1.y - p0.y) * i) / 8;
    (document.elementFromPoint(x, y) ?? document.body).dispatchEvent(new PointerEvent("pointermove", at(x, y, 1)));
    await new Promise((done) => setTimeout(done, 16));
  }
  await settle();
  const drawn = !!document.querySelector(".time-sweep");
  (document.elementFromPoint(p1.x, p1.y) ?? document.body).dispatchEvent(new PointerEvent("pointerup", at(p1.x, p1.y, 0)));
  await settle();
  const s = getState();
  const doc = currentDoc(s);
  const picked = s.selection.map((id) => doc.elements[id]).filter(Boolean).map((el) => `${el.name} at ${Math.round(spanOf(el, doc.elements[frame.id]).start * 100) / 100} s`);
  return { text: `A box was ${drawn ? "drawn" : "NOT drawn"}. Picked after it (${picked.length}): ${picked.join(", ") || "nothing"}. Playhead at ${s.clock.t.toFixed(2)} s.` };
}

async function dropTransition(a: Args): Promise<ToolResult> {
  const kind = (Object.keys(CUT_MOVE_NAMES) as (keyof typeof CUT_MOVE_NAMES)[]).find((k) => CUT_MOVE_NAMES[k].toLowerCase() === String(a.transition ?? "").trim().toLowerCase());
  if (!kind) return fail(`No transition is called "${a.transition}". There are: ${Object.values(CUT_MOVE_NAMES).join(", ")}.`);
  const tile = document.querySelector<HTMLElement>(`.asset-tile[data-name="asset-transition-${kind}"]`);
  if (!tile) return fail("The transition tile is not in sight. Open the Library tab and pick Transitions in its tree first.");
  const clip = CSS.escape(String(a.clip ?? ""));
  const cut = () => document.querySelector<HTMLElement>(`[data-name="cut-plus-${clip}"], [data-name="cut-badge-${clip}"]`);
  if (!cut()) return fail(`No cut comes before a clip called "${a.clip}". Open the video in Edit first.`);
  const data = new DataTransfer();
  const init = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return { bubbles: true, cancelable: true, dataTransfer: data, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
  };
  tile.dispatchEvent(new DragEvent("dragstart", init(tile)));
  await settle();
  // every "+" is seen when the drag starts, before the hand reaches one
  const pluses = Array.from(document.querySelectorAll<HTMLElement>(".cut-plus"));
  const shown = pluses.filter((p) => getComputedStyle(p).opacity === "1").length;
  const target = cut()!;
  const r = target.getBoundingClientRect();
  const under = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  if (!under || !target.contains(under)) {
    tile.dispatchEvent(new DragEvent("dragend", init(tile)));
    return fail(`The cut before "${a.clip}" is not in sight, or something covers it. Scroll the timeline to it first.`);
  }
  target.dispatchEvent(new DragEvent("dragenter", init(target)));
  target.dispatchEvent(new DragEvent("dragover", init(target)));
  await settle();
  const lit = cut()!.classList.contains("drop");
  const hold = Math.min(10, Math.max(0, Number(a.hold) || 0));
  if (hold) await new Promise((done) => setTimeout(done, hold * 1000));
  cut()!.dispatchEvent(new DragEvent("drop", init(cut()!)));
  tile.dispatchEvent(new DragEvent("dragend", init(tile)));
  await settle();
  return { text: `Dropped ${CUT_MOVE_NAMES[kind]} on the cut before "${a.clip}". During the drag ${shown} of ${pluses.length} cuts without a transition showed their +, and the cut ${lit ? "lit up" : "did NOT light up"} under the tile.\nNow:\n${timelineNow()}` };
}

async function dragExport(a: Args): Promise<ToolResult> {
  const rows = () => Array.from(document.querySelectorAll<HTMLElement>(".export-page [data-waiting]"));
  const named = (n: unknown) => rows().find((r) => r.querySelector("b")?.textContent?.trim().startsWith(String(n ?? "")));
  const row = named(a.video);
  const grip = row?.querySelector<HTMLElement>(".export-grip");
  if (!row || !grip) return fail(`No waiting video called "${a.video}" on the Export page. Open it first.`);
  const target = a.before ? named(a.before) : null;
  if (a.before && !target) return fail(`No waiting video called "${a.before}" to let go before.`);
  const g = grip.getBoundingClientRect();
  const x = g.left + g.width / 2;
  const last = rows()[rows().length - 1].getBoundingClientRect();
  const y = target ? target.getBoundingClientRect().top + 4 : last.bottom + 10;
  const at = (cy: number) => ({ bubbles: true, cancelable: true, button: 0, pointerId: 1, clientX: x, clientY: cy });
  grip.dispatchEvent(new PointerEvent("pointerdown", at(g.top + g.height / 2)));
  await settle();
  for (let i = 1; i <= 6; i++) window.dispatchEvent(new PointerEvent("pointermove", at(g.top + ((y - g.top) * i) / 6)));
  await settle();
  window.dispatchEvent(new PointerEvent("pointerup", at(y)));
  await settle();
  const order = Array.from(document.querySelectorAll<HTMLElement>(".export-page .export-rows")[0]?.querySelectorAll(".export-row b") ?? []).map((b) => b.textContent?.trim());
  return { text: `Dragged "${a.video}" ${target ? `before "${a.before}"` : "to the end"}.\nThe line now: ${order.join(" | ")}` };
}

async function dragExportPart(a: Args): Promise<ToolResult> {
  const strip = document.querySelector<HTMLElement>(".export-page [data-name='export-strip']");
  const handle = strip?.querySelector<HTMLElement>(`[data-name='export-part-${a.end === "end" ? "end" : "start"}']`);
  const scene = currentDoc(getState()).elements[getState().clock.scene ?? ""];
  if (!strip || !handle || !scene?.duration) return fail("The Export page is not open on a scene. Open it from the Export menu first.");
  const s = strip.getBoundingClientRect();
  const h = handle.getBoundingClientRect();
  const y = h.top + h.height / 2;
  const x0 = h.left + h.width / 2;
  const x1 = s.left + (Math.max(0, Math.min(scene.duration, Number(a.to) || 0)) / scene.duration) * s.width;
  const at = (x: number) => ({ bubbles: true, cancelable: true, button: 0, pointerId: 1, clientX: x, clientY: y });
  handle.dispatchEvent(new PointerEvent("pointerdown", at(x0)));
  for (let i = 1; i <= 8; i++) window.dispatchEvent(new PointerEvent("pointermove", at(x0 + ((x1 - x0) * i) / 8)));
  await settle();
  window.dispatchEvent(new PointerEvent("pointerup", at(x1)));
  await settle();
  const said = document.querySelector(".export-page .export-caption span + span")?.textContent?.trim();
  const wa = currentDoc(getState()).elements[scene.id].workArea;
  return { text: `Dragged the ${a.end === "end" ? "end" : "start"} to ${a.to} s. The page says it makes ${said}. Work area: ${wa ? `${wa.start} to ${wa.end} s` : "none (whole scene)"}.` };
}

async function timelineDropSpot(trackName: string, atRaw: number, top?: boolean): Promise<{ row: HTMLElement; spot: HTMLElement; at: number; x: number; y: number } | ToolResult> {
  const row = Array.from(document.querySelectorAll<HTMLElement>("[data-row]")).find((r) => r.querySelector(".time-name")?.textContent?.trim().startsWith(trackName));
  const lane = row?.querySelector<HTMLElement>(".time-lane");
  if (!row || !lane) return fail(`No track called "${trackName}" on the timeline. Open the video in Edit first.`);
  const s = getState();
  const frame = s.clock.scene ? currentDoc(s).elements[s.clock.scene] : null;
  if (!frame?.duration) return fail("No video is open on the timeline.");
  const at = Math.max(0, Number(atRaw) || 0);
  // that track and second are scrolled into sight first, the way a hand would
  showRow(row);
  const lanes = row.closest<HTMLElement>(".time-lanes");
  if (lanes) {
    const lw = lane.getBoundingClientRect().width;
    lanes.scrollLeft = Math.max(0, (at * lw) / frame.duration - lanes.clientWidth / 2);
    await settle();
  }
  const lr = lane.getBoundingClientRect();
  const rr = row.getBoundingClientRect();
  const x = lr.left + (at * lr.width) / frame.duration;
  const y = top ? rr.top + 3 : rr.top + rr.height * 0.6;
  const spot = document.elementFromPoint(x, y);
  if (!(spot instanceof HTMLElement) || !row.contains(spot)) return fail(`Second ${at} of "${trackName}" is not in sight. Scroll the timeline to it first.`);
  return { row, spot, at, x, y };
}

async function dropFootage(a: Args): Promise<ToolResult> {
  // a row in Media, by the name it shows (its length shows beside it)
  // preview: the marked part, from the clip preview's drag chip (#322)
  const source =
    a.item === "preview"
      ? document.querySelector<HTMLElement>(".source-drag[draggable='true']")
      : Array.from(document.querySelectorAll<HTMLElement>(".clip-row[draggable='true']")).find((r) => r.textContent?.trim().startsWith(String(a.item ?? "")));
  if (!source) return fail(a.item === "preview" ? "The clip preview is not open." : `Nothing in Media is called "${a.item}".`);
  const target = await timelineDropSpot(String(a.track ?? ""), Number(a.at), Boolean(a.top));
  if ("text" in target) return target;
  const { row, spot, at, x, y } = target;
  const data = new DataTransfer();
  const init = { bubbles: true, cancelable: true, dataTransfer: data, clientX: x, clientY: y, ...heldKeys(a.keys) };
  source.dispatchEvent(new DragEvent("dragstart", { ...init, clientX: 0, clientY: 0 }));
  if (!data.types.length) return fail(`"${a.item}" cannot be dragged to the timeline.`);
  spot.dispatchEvent(new DragEvent("dragenter", init));
  spot.dispatchEvent(new DragEvent("dragover", init));
  await settle();
  const said = (row.querySelector(".time-ghost span") ?? document.querySelector(".time-drag-hint"))?.textContent?.trim();
  spot.dispatchEvent(new DragEvent("drop", init));
  source.dispatchEvent(new DragEvent("dragend", init));
  // the footage is read from the disk before it lands
  await new Promise((done) => setTimeout(done, 800));
  await settle();
  return { text: `Dropped "${a.item}" on ${a.track}${a.top ? " (top edge)" : ""} at ${at} s. While over it the ghost said: ${said ? `"${said}"` : "nothing"}.\nNow:\n${timelineNow()}` };
}

async function dragMedia(a: Args): Promise<ToolResult> {
  const tiles = () => Array.from(document.querySelectorAll<HTMLElement>(".clip-row[draggable='true'], .media-tile[draggable='true']"));
  const named = (want: string) => tiles().find((t) => t.textContent?.includes(want));
  const item = String(a.item ?? "");
  const into = String(a.into ?? "").trim();
  const source = named(item);
  if (!source) return fail(`Nothing in Media is called "${item}".`);
  const target = into ? tiles().find((t) => t.textContent?.includes(into) && (t.classList.contains("clip-folder") || !!t.querySelector(".kind-folder"))) : document.querySelector<HTMLElement>("[data-name='media-panel']");
  if (!target) return fail(into ? `No folder in Media is called "${into}".` : "Media's open space is not on screen.");
  const r = target.getBoundingClientRect();
  const data = new DataTransfer();
  const init = { bubbles: true, cancelable: true, dataTransfer: data, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
  source.dispatchEvent(new DragEvent("dragstart", { ...init, clientX: 0, clientY: 0 }));
  target.dispatchEvent(new DragEvent("dragenter", init));
  target.dispatchEvent(new DragEvent("dragover", init));
  await settle();
  target.dispatchEvent(new DragEvent("drop", init));
  source.dispatchEvent(new DragEvent("dragend", init));
  await settle();
  const media = currentDoc().media ?? [];
  const nameOf = (id?: string) => (id ? media.find((m) => m.id === id)?.name ?? id : "no folder");
  return { text: `Dragged "${item}" onto ${into ? `the folder "${into}"` : "Media's open space"}.\nNow:\n${media.filter((m) => m.kind !== "folder").map((m) => `- ${m.name}: ${nameOf(m.folderId)}`).join("\n")}` };
}

async function dropFile(a: Args): Promise<ToolResult> {
  const path = String(a.path ?? "").trim();
  if (!path) return fail("Give the path to a file on disk.");
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    const bin = atob(await invoke<string>("read_binary_file", { path }));
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  } catch (e) {
    return fail(`Could not read "${path}": ${String(e instanceof Error ? e.message : e)}`);
  }
  const target = await timelineDropSpot(String(a.track ?? ""), Number(a.at), Boolean(a.top));
  if ("text" in target) return target;
  const { spot, at, x, y } = target;
  const name = path.split(/[\\/]/).filter(Boolean).pop() ?? "file";
  const before = (currentDoc().media ?? []).length;
  const data = new DataTransfer();
  data.items.add(new File([bytes], name));
  const init = { bubbles: true, cancelable: true, dataTransfer: data, clientX: x, clientY: y, ...heldKeys(a.keys) };
  spot.dispatchEvent(new DragEvent("dragenter", init));
  spot.dispatchEvent(new DragEvent("dragover", init));
  await settle();
  spot.dispatchEvent(new DragEvent("drop", init));
  // the file is kept and read from disk before it lands on Media and the timeline: a big clip takes a while
  for (let waited = 0; waited < 30000 && (currentDoc().media ?? []).length === before; waited += 200) await new Promise((done) => setTimeout(done, 200));
  await settle();
  const media = (currentDoc().media ?? []).map((m) => m.name);
  return { text: `Dropped "${name}" on ${a.track}${a.top ? " (top edge)" : ""} at ${at} s.\nNow:\n${timelineNow()}\nMedia: ${media.join(", ") || "empty"}` };
}

async function drag(a: Args): Promise<ToolResult> {
  const pts = Array.isArray(a.points) ? (a.points as unknown[]).filter((p): p is [number, number] => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])) : [];
  if (pts.length < 2) return fail("Give two points or more, as [[x, y], ...].");
  const canvas = document.querySelector("canvas[data-canvas='design']") as HTMLCanvasElement | null;
  if (!canvas) return fail("The canvas is not on screen.");
  const r = canvas.getBoundingClientRect();
  const vp = getState().viewport;
  const pen = a.pen === true;
  const base = { bubbles: true, cancelable: true, pointerId: 41, isPrimary: true, pointerType: pen ? "pen" : "mouse", ...heldKeys(a.keys) };
  const at = ([x, y]: [number, number], buttons: number) => ({
    ...base,
    clientX: r.left + x * vp.zoom + vp.x,
    clientY: r.top + y * vp.zoom + vp.y,
    button: 0,
    buttons,
    pressure: buttons ? (pen ? Math.max(0, Math.min(1, typeof a.pressure === "number" ? a.pressure : 0.5)) : 0.5) : 0,
  });
  // a hidden window gets no animation frames, so a short wait stands in for one
  const frame = () => new Promise((done) => { requestAnimationFrame(() => done(null)); setTimeout(() => done(null), 50); });
  canvas.dispatchEvent(new PointerEvent("pointerdown", at(pts[0], 1)));
  await frame();
  for (let i = 1; i < pts.length; i++) {
    // a few steps between each pair, as a real hand sends them
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    for (let k = 1; k <= 4; k++) canvas.dispatchEvent(new PointerEvent("pointermove", at([x0 + ((x1 - x0) * k) / 4, y0 + ((y1 - y0) * k) / 4], 1)));
    await frame();
  }
  canvas.dispatchEvent(new PointerEvent("pointerup", at(pts[pts.length - 1], 0)));
  // a double click: a second press at the last point, then the double click itself
  if (a.double === true) {
    const last = at(pts[pts.length - 1], 0);
    canvas.dispatchEvent(new PointerEvent("pointerdown", { ...last, buttons: 1 }));
    canvas.dispatchEvent(new PointerEvent("pointerup", last));
    canvas.dispatchEvent(new MouseEvent("dblclick", { ...last, detail: 2 }));
  }
  await settle();
  // painting is kept a moment after the button comes up
  await new Promise((done) => setTimeout(done, 400));
  return { text: `Dragged through ${pts.length} points.${errors.length ? ` ${errors.length} errors or warnings are waiting in dev_errors.` : ""}` };
}

/** A frame that holds a shape and a group, and a plain shape beside it. Enough to check most panels. */
export function sampleDoc() {
  let doc = emptyDoc();
  doc = runCommand(doc, "create_element", { id: "test-frame", type: "frame", x: 0, y: 0, width: 400, height: 300 });
  doc = runCommand(doc, "create_element", { id: "test-inner", type: "rect", parentId: "test-frame", x: 20, y: 20, width: 80, height: 60 });
  doc = runCommand(doc, "create_element", { id: "test-grouped", type: "ellipse", parentId: "test-frame", x: 140, y: 20, width: 60, height: 60 });
  doc = runCommand(doc, "group_elements", { ids: ["test-grouped"], groupId: "test-group" });
  doc = runCommand(doc, "create_element", { id: "test-plain", type: "rect", x: 480, y: 0, width: 120, height: 120 });
  return doc;
}

/** The tools that check a project by acting in it, not Home or another page. */
export const ON_SCREEN = /^dev_(video|canvas|drag|drag_clip|drag_box|drag_marker|drag_media|drop_transition|drop_footage|drop_file)$/;

/** Run one builder tool. */
export async function callBuilderTool(name: string, raw: unknown, by?: string): Promise<ToolResult> {
  agentIsDriving();
  const a = (raw && typeof raw === "object" ? raw : {}) as Args;
  // a check of a project is always on screen: after a reload Home covers it, so the creator saw nothing and the reading
  // was not of what he would see
  if (ON_SCREEN.test(name) && getPage()?.name === "home") {
    closeIf("home");
    await settle();
  }
  if (name === "dev_guide") return { text: GUIDE };
  if (name === "dev_test_design") {
    // the design on screen may be someone's real work in progress: never take it away from an AI that is using it
    const busy = inTestDesign() ? null : busyOutside();
    // the one asking is not in its own way
    if (busy && busy !== by) return fail(`${busy} changed this project less than two minutes ago and may still be working on it. A test design would take the project away from it. Wait, or check in another copy of Duet.`);
    const why = await startTestDesign(a.sample ? sampleDoc() : emptyDoc());
    if (why) return fail(why);
    // Home stayed over the test design, hiding every check from the creator watching (show the work)
    closeIf("home");
    // the one asking works in the test design from now on, not in the project it put away
    if (by) bindAi(by, getState().project.file);
    await settle();
    return { text: `A clean test design is open. Nothing in it is saved.${a.sample ? " It holds a frame (test-frame) with a shape (test-inner) and a group (test-group, holding test-grouped), and a plain shape (test-plain)." : ""} Finish with dev_leave_test_design.` };
  }
  if (name === "dev_keep_test_design") {
    const why = await keepTestDesign(String(a.path ?? ""));
    if (!why && by) bindAi(by, getState().project.file);
    return why ? fail(why) : { text: `Saved as ${String(a.path)}. Changes from here on are saved into it.` };
  }
  if (name === "dev_leave_test_design") {
    const why = await leaveTestDesign();
    if (!why && by) bindAi(by, getState().project.file);
    return why ? fail(why) : { text: "The test design is gone and the project is back." };
  }
  if (name === "dev_open_project") {
    const path = String(a.path ?? "").replace(/^~(?=\/)/, await homeDir());
    if (!path.endsWith(".duet")) return fail("Give the full path of a .duet file.");
    if (inTestDesign()) {
      const why = await leaveTestDesign();
      if (why) return fail(why);
    }
    if (!(await openProjectAt(path))) return fail(`${path} could not be opened. Is the path right?`);
    if (by) bindAi(by, getState().project.file);
    // after a reload Home covers the project, so the creator would see Home while it is being checked
    closeIf("home");
    await settle();
    return { text: `"${getState().project.name}" is open, and you work in it from now on. Every change is saved into it.` };
  }
  if (name === "dev_read_interface") return { text: `${inTestDesign() ? "" : "This is a real project, not a test design.\n"}${readInterface(a.filter, a.max)}` };
  if (name === "dev_press") return press(a);
  if (name === "dev_hover") return hover(a);
  if (name === "dev_look_at_window") {
    // Duet dev shows a DEV tag and "in Duet dev" so it is never mistaken for the real Duet. The picture leaves them out, so it looks like the real one; keepDevTag brings them back.
    const keep = a.keepDevTag === true;
    if (!keep) document.body.classList.add("picturing-dev");
    try {
      // a hidden window gets no animation frames, so never wait on them alone, and the canvas paints at once
      window.dispatchEvent(new Event("duet:paint-now"));
      await new Promise((done) => {
        requestAnimationFrame(() => requestAnimationFrame(done));
        setTimeout(done, 150);
      });
      const most = typeof a.maxSize === "number" && a.maxSize > 0 ? a.maxSize : 1600;
      // the web view's own snapshot: a video on the canvas does not block it, as drawing the page from inside did (#339)
      const png = await invoke<ArrayBuffer>("window_picture_bytes");
      return { text: "The Duet window as it is now.", image: { data: await shrinkPng(png, most), mime: "image/png" } };
    } catch (e) {
      return fail(`The window could not be drawn: ${String(e instanceof Error ? e.message : e)}`);
    } finally {
      document.body.classList.remove("picturing-dev");
    }
  }
  if (name === "dev_type") return type(a);
  if (name === "dev_clipboard") return clipboard(a);
  if (name === "dev_menu") return menu(a);
  if (name === "dev_key") return key(a);
  if (name === "dev_slide") return slide(a);
  if (name === "dev_drag") return drag(a);
  if (name === "dev_drag_clip") return dragClip(a);
  if (name === "dev_drop_footage") return dropFootage(a);
  if (name === "dev_drop_file") return dropFile(a);
  if (name === "dev_drag_media") return dragMedia(a);
  if (name === "dev_drag_marker") return dragMarkerOnRuler(a);
  if (name === "dev_drag_box") return dragBox(a);
  if (name === "dev_drop_transition") return dropTransition(a);
  if (name === "dev_drag_export") return dragExport(a);
  if (name === "dev_drag_export_part") return dragExportPart(a);
  if (name === "dev_history") {
    const s = getState();
    const from = Math.max(0, s.timeline.length - (typeof a.last === "number" && a.last > 0 ? Math.floor(a.last) : 12));
    // a "you" step is the designer's or a dev_ tool's: whichever hand pressed just before it
    const list = handsSince();
    const whose = (e: { actor: string; by?: string; time: number }) => (e.actor === "ai" ? (e.by ?? "an AI") : whoseStep(e.time, list) === "test tool" ? "you (by a dev_ tool)" : whoseStep(e.time, list) === "designer" ? "you (the designer's own hand)" : "you");
    return { text: s.timeline.slice(from).map((e, i) => `${from + i + 1} ${whose(e)}: ${e.label}${from + i === s.cursor ? "  <- now" : ""}`).join("\n") };
  }
  if (name === "dev_hands") return { text: handLines(handsSince(Date.now() - (Number(a.seconds) > 0 ? Number(a.seconds) : 120) * 1000)) };
  if (name === "dev_video" && a.do === "plays") return { text: lastPlays().join("\n") || "Nothing has been played yet." };
  if (name === "dev_video" && a.do === "sound") return { text: `${soundState()}\n${pictureGaps()}` };
  if (name === "dev_video" && a.do === "listen") return listenPlaying(Number(a.t) || 0, Number(a.seconds) || 0);
  if (name === "dev_video" && a.do === "watch") return watchPlaying(Number(a.t) || 0, Number(a.seconds) || 0);
  if (name === "dev_video" && a.do === "frame") {
    try {
      const began = Date.now();
      const file = await exportScene(String(a.id), () => {}, { ...defaultChoice(), fps: fpsOf(currentDoc().elements[String(a.id)]), to: String(a.path) });
      return { text: `Made ${file} in ${Math.round((Date.now() - began) / 100) / 10} seconds.` };
    } catch (e) {
      return fail(String(e instanceof Error ? e.message : e));
    }
  }
  if (name === "dev_video" && a.do === "clock") {
    seek(Number(a.t) || 0);
    await settle();
    const s = getState();
    const scene = s.clock.scene;
    if (!scene) return fail("No frame that plays is open. Select one first.");
    const seen = seenDoc(s);
    const lines = seen.elements[scene].childIds.map((c) => {
      const el = seen.elements[c];
      return `${el.name}: at ${Math.round(el.x)},${Math.round(el.y)} size ${Math.round(el.width)}x${Math.round(el.height)} opacity ${Math.round(el.opacity * 100) / 100}${el.type === "video" ? ` clip ${clipMoment(el.id) === null ? "not ready" : `ready at ${clipMoment(el.id)!.toFixed(2)}s`}` : ""}${el.type === "sound" ? ` sound ${clipState(el.id)}` : ""}`;
    });
    return { text: `At ${s.clock.t}s the canvas shows:\n${lines.join("\n") || "nothing"}` };
  }
  if (name === "dev_video") {
    try {
      if (a.do === "clear") setCut(emptyCut());
      else if (a.do === "add") setCut(addClip(getCut(), String(a.path), await invoke<Info>("video_info", { path: String(a.path) }), `clip-${Date.now().toString(36)}`));
      else if (a.do === "export") {
        const size = sizeOf(getCut());
        if (!size) return fail("Add a clip first.");
        await invoke("video_export", { clips: getCut().clips.map((c) => ({ path: c.path, start: c.start, end: c.end })), width: size[0], height: size[1], out: String(a.path) });
      } else return fail("do must be add, export or clear.");
    } catch (e) {
      return fail(String(e));
    }
    await settle();
    return { text: `Done. ${getCut().clips.length} clips in the list.` };
  }
  if (name === "dev_reload") {
    // answer first: the answer cannot be sent from an interface that is already gone
    setTimeout(() => window.location.reload(), 150);
    return { text: "Loading the interface again. Wait two seconds before the next call." };
  }
  if (name === "dev_no_ai") {
    const { setAgentFound } = await import("./chat");
    setAgentFound(false);
    return { text: "The chat now shows what it shows with no AI app on this computer. Look again in the chat ends it." };
  }
  if (name === "dev_errors") {
    const text = errors.length ? errors.join("\n") : "Nothing has gone wrong.";
    if (!a.keep) errors.length = 0;
    return { text };
  }
  if (name === "dev_canvas") return { text: canvasReport() };
  return fail(`Unknown tool ${name}.`);
}
