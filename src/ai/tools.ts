import { outline } from "./outline";
import { prototypeMap } from "./prototype";
import { componentsIn } from "../document/components";
import { lookAtDesign, lookAtImage } from "./vision";
import { lookAtAttachment } from "./pictures";
import { checkLayout } from "./designCheck";
import { checkExport } from "./exportCheck";
import { SPEEDS, commandLabel, newId, runCommand } from "../commands";
import { brandRules, offBrand } from "./brandLock";
import type { CommandName } from "../commands";
import { measureText } from "../canvas/text";
import { extractPayload } from "../document/clipboard";
import { canMask, canTurn, hasAnchor, worldBounds } from "../document/geometry";
import { defaultLayout } from "../document/layout";
import { outlineFromData } from "../document/path";
import { ENTRANCES, FPS_CHOICES, canNest, fpsOf, sceneOf, spanOf, speedFromFootage } from "../document/time";
import { dbText, dipKeys, loudnessMap } from "../document/sound";
import { hasSound, soundOff, trackName, trackOf } from "../document/tracks";
import { PEAK_SLICE, peaksOf, speechOf } from "../video/faces";
import { badCutLine, checkCuts, type Heard } from "../video/cutCheck";
import { SILENCE_DEFAULT, findSilences, loudnessAt } from "../video/silence";
import { hearingNow, languageOf, lastLanguage, transcribe, voiceReady } from "../ui/Transcribe";
import { BREATH, cutOutOfEdit, cutsForWords, plainWord, wordsOfEdit } from "../document/words";
import type { WordFix } from "../document/words";
import { CUT_MOVES, MOVING, emptyDoc, playsFile } from "../document/types";
import { CUT_MOVE_NAMES, clipBefore, controlsHelp } from "../document/moves";
import { boardsOf, commentsHere, describeMark, onOpenBoard, openBoard } from "../document/boards";
import { CURVE_KEYS, GRADE_CONTROLS, canGrade, gradeChanges } from "../document/grade";
import { readings as gradeReadings } from "../canvas/grade";
import type { CutMoveKind, Doc, El, Transcript } from "../document/types";
import { invoke } from "@tauri-apps/api/core";
import { addPicture, mimeFor, pictureOf, preloadPictures } from "../project/assets";
import { renderPng } from "../project/exporter";
import { clipPicture, clipShownOf, fileLength, letGoOfOriginals, seekClips } from "../video/clips";
import { QUALITIES, defaultChoice, exportBusy, queueVideo } from "../video/scene";
import { aboutTime, allJobs, appendRenderLog, askAgainIn, jobLine, jobsText, secondsLeft, setJobHooks } from "./jobs";
import { recordStep } from "./trace";
import { baseName, kept, listedProjects, openInBackground, saveNow, saveVersion, tabName } from "../project/project";
import { filePath } from "../project/paths";
import { dropNote, findNote, homeKey, HOME_KEPT_MS, keepNote, type HomeNote, type Seat } from "./aiHomes";
import { findFonts, fontsReport, importSvgPath, importSvgText } from "../project/svgImport";
import { ICON_SETS, iconSvg, parseIcon, searchIcons } from "../project/icons";
import { setLayout } from "../ui/layout";
import { tracePicture } from "../project/trace";
import { getState, goTo, keepAiWorkWhile, liveRoom, parkedFiles, roomFor } from "../state/store";
import type { Room } from "../state/store";
import type { RunsOn } from "../store/scripts";
import { parentOf } from "../state/directions";
import { addMsg, askDesigner, conversationProject, getChat, messagesOf, setMinimized, taskOf, updateMsg } from "./chat";
import { outsideRules, skillsText } from "./rules";
import { isOutside, toolLabel } from "./who";
import { getPage, showPage } from "../ui/pages";
import { getSkills, keepTaughtSkill } from "./skills";
import { changedIds } from "./changed";

/**
 * What an agent can do in Duet. These are the same commands the interface uses.
 * The designer's permission level is enforced here, not left to the agent's good manners.
 */

export interface ToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface ToolResult {
  text: string;
  /** A picture to show the AI, as base64. */
  image?: { data: string; mime: string };
  isError?: boolean;
  /** Waiting that is done outside the line, so other calls are answered meanwhile. */
  later?: () => Promise<ToolResult>;
}

const str = { type: "string" };
const num = { type: "number" };
const ids = { type: "array", items: str, description: "Element ids, from get_document." };
const props = {
  type: "object",
  description:
    "Any of: name, x, y, width, height (numbers, in pixels), fill (hex colour like #1b1b1f), stroke (hex colour, or null for none), strokeWidth, radius (corner radius), opacity (0 to 1), blend (normal, darken, multiply, color-burn, lighten, screen, color-dodge, add, overlay, soft-light, hard-light, difference, exclusion, hue, saturation, color or luminosity; screen makes black clear, for a black and white mist or light clip over a scene), component (true to make this something that can be reused: place copies of it with create_instance, and changing it changes every copy), rotation (degrees, clockwise, around its anchor point; on a group it turns everything inside together, around the middle; frames and copies of components cannot be turned), anchorX and anchorY (the anchor point: the spot it turns around, inside its own box, from 0 at the left or top to 1 at the right or bottom; 0.5 is the middle, where it starts; moving it keeps the thing where it is on screen, so set it before turning, like After Effects' anchor point; not for groups or frames), scaleX and scaleY (scale in percent, around the anchor point, as in After Effects: 100 is as it is, 200 twice as big, a minus value flips it; it grows everything about the thing, its stroke, corners and words too, while width and height stay its own size; not for groups, frames or copies of components), d (a path only: redraw its outline, as SVG path text measured from the corner of its parent frame), text, fontSize, fontFamily (any installed font name, or empty for the system font), fontWeight (300 to 900, 400 is regular, 700 is bold), textAlign (left, center or right), lineHeight (a multiple of the size, like 1.4), letterSpacing (pixels), textFixed (true to keep the width and wrap words), shadow ({x, y, blur, color} or null), gradient ({from, to, angle in degrees, 90 runs top to bottom; kind radial for a round one, from in the middle out to to at the corners; stops [{at from 0 to 1, color}] for more colours between the two} or null, replaces the fill), blurBehind (glass on a shape or frame: pixels of blur on what is behind it, 0 for none; give it a see-through fill like #ffffff33; SVG export leaves the blur out), reference (true on a picture kept only to check the design against: it stays on the canvas but is left out of exports and Present; false to make it part of the design), link (id of a frame to open when this is clicked in Present mode, or null), linkKind (empty to go to that screen, overlay to open it on top, back to go back), trigger (empty for on click, hover for while the pointer is over it, like a menu that drops down), transition (empty, dissolve, push-left, push-right, push-up or push-down), transitionMs (milliseconds, 300 if 0), scroll (on a screen: true so that what is below its bottom edge can be scrolled in Present mode), layout (frames only: auto layout that lines up the children, as {dir is row or column, gap, padX, padY, align is start, center, end or stretch, justify is start, center, end or between, hug true or false; a frame made with no width or height hugs unless hug is false}, or null to turn it off; children are placed in their layer order), locked (true to stop it being picked on the canvas), hidden (true to hide it: not drawn, picked or exported; false to show it again), grow (inside an auto layout frame: 1 to fill the free space along the direction, 0 to keep its size), volume (a clip, a sound or a nested scene with sound in it, where it is the whole mix and changes nothing inside: 0 to 1, 1 is the file as it is, 0.5 is 6 dB quieter, 0.25 is 12 dB quieter; it cannot go louder than the file), muted (the same things: true to turn its sound off, false to turn it on again; its volume, points and fades are kept either way, so use this and not volume 0), fadeIn and fadeOut (the same things: seconds its sound takes to rise at its start and to die away at its end), trim (a rectangle, ellipse or path: true to draw its outline only from trimStart to trimEnd, percent of the way round it, slid round by trimOffset, also percent, like After Effects' Trim Paths; animate trimEnd from 0 to 100 so a line draws itself on), repeat (Copies, on a rectangle, ellipse, path or group: how many in all, 1 to 200, like After Effects' repeater; each copy is a step further than the one before: repeatX and repeatY in pixels, repeatTurn in degrees and repeatScale in percent, turned and grown around the anchor point, and repeatFade is how much the last copy has faded, in percent; set repeat to null to turn it off).",
};

export const TOOLS: ToolDef[] = [
  {
    name: "get_context",
    description:
      "Start here. Returns the project, what the designer has selected, the frames on the page, the permission level, which skills are loaded, and the comments the designer pinned on the canvas. Each comment is feedback about that exact spot: look at the thing under it with look_at_design before you change it.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "work_in_project",
    description:
      "For an AI connected from outside Duet's own chat: choose which project you work in, by its name on its tab or on Home, or by the full path of a .duet file. A project that is not open yet opens in a tab of its own, off screen, so the designer keeps seeing what they were. You stay in it whichever tab the designer looks at, until you choose another or it is closed, and when Duet restarts it opens again on your next step. Leave name out to list the open projects. Without this you work in the project that was on screen when you started.",
    inputSchema: { type: "object", properties: { name: { type: "string", description: "The project's name, as on its tab or on Home, or the full path of a .duet file, such as one you made with create_design_file." } } },
  },
  {
    name: "get_working_rules",
    description:
      "How to work in Duet, and the skills the designer has turned on, in full. For an AI connected from outside Duet's own chat: call it once before your first change in a job. Duet's own chat already gives you this, so do not call it from there.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_prototype",
    description:
      "The prototype on the open board in one small read: every screen, and every connection between them, with what is clicked or hovered, its words, what it does (go, open on top, back), where to, and how it moves. Also the screens nothing leads to, and the dead ends. Use it before and after you connect screens, and to build the real website or app from the design.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "add_board",
    description:
      "Start a new board and open it. A board is a separate canvas in the same file, like New design, Old website or Ideas: only the open board is drawn, outlined and changed. get_context lists the boards and which is open.",
    inputSchema: { type: "object", properties: { name: str } },
  },
  {
    name: "open_board",
    description: "Open another board by its id from get_context. The designer sees it too. Everything you read and change after this is on that board.",
    inputSchema: { type: "object", properties: { id: str }, required: ["id"] },
  },
  {
    name: "rename_board",
    description: "Give a board a new name.",
    inputSchema: { type: "object", properties: { id: str, name: str }, required: ["id", "name"] },
  },
  {
    name: "move_to_board",
    description: "Move things from the open board to another board, with everything inside them. They land to the right of what is already there. The open board stays open.",
    inputSchema: { type: "object", properties: { ids, board: { type: "string", description: "The board's id, from get_context." } }, required: ["ids", "board"] },
  },
  {
    name: "delete_board",
    description: "Delete a board and everything on it. The last board cannot be deleted.",
    inputSchema: { type: "object", properties: { id: str }, required: ["id"] },
  },
  {
    name: "get_outline",
    description:
      "A short outline of the design: every thing with its id, position, size, and the few properties that matter, indented to show what is inside what. Much cheaper to read than get_document, so use this first. Pass ids to outline only those things and what is inside them.",
    inputSchema: { type: "object", properties: { ids } },
  },
  {
    name: "get_document",
    description:
      "The full, exact data for every element on the page. It is large, so prefer get_outline and use this only when you need a property the outline does not show. x and y are relative to the parent frame, or to the page for top-level things. Order in childIds and rootIds goes back to front.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "look_at_image",
    description:
      "See a picture the designer placed on the canvas (type image in get_document). You cannot see pictures unless you call this, and you must not guess what is in one. The picture is shrunk first, so call it once per picture and then work from what you saw. maxSize is the longest side in pixels (default 768).",
    inputSchema: { type: "object", properties: { id: str, maxSize: num }, required: ["id"] },
  },
  {
    name: "look_at_attachment",
    description:
      "See a picture, or read a text file, the designer attached to a chat message, such as a screenshot of feedback, a reference or a written brief. get_context lists them as attachedPictures, each with a number. They are not on the canvas. Look at each new one once, before you act on the message it came with.",
    inputSchema: { type: "object", properties: { number: { type: "number", description: "The picture's number from attachedPictures." } }, required: ["number"] },
  },
  {
    name: "look_at_design",
    description:
      "See what a frame or shape looks like right now, drawn as the designer sees it. Use it to check your own work after changes, and to understand a design before you change it. Leave ids out to see the selection, or the first frame. maxSize is the longest side in pixels (default 768). In a video it shows the real footage at the moment the playhead is on; give at (seconds) to see another moment without moving the designer's playhead. To judge a cut, give around (seconds) instead: one picture with a row of frames before and after that moment, gap seconds apart (default 0.25), count of them (default 6, up to 12).",
    inputSchema: {
      type: "object",
      properties: {
        ids,
        maxSize: num,
        at: { type: "number", description: "In a video, the second to look at. Leave out for where the playhead is." },
        around: { type: "number", description: "In a video, the second to see frames before and after, such as a cut." },
        gap: { type: "number", description: "With around: seconds between the frames. Default 0.25." },
        count: { type: "number", description: "With around: how many frames, 2 to 12. Default 6." },
      },
    },
  },
  {
    name: "create_instance",
    description:
      "Place a live copy of a component (listed as components in get_context). The copy follows the original. To change one copy, use set_props on things inside it; to change every copy, change the original.",
    inputSchema: {
      type: "object",
      properties: { componentId: str, x: num, y: num, parentId: { type: "string", description: "A frame to put it in. Leave out for the page." } },
      required: ["componentId", "x", "y"],
    },
  },
  {
    name: "mark_working_area",
    description:
      "Before you make something new, claim the space it will take on the page, so the designer sees where you are working while you think and build. x, y, width and height are page pixels. Pick free space (get_outline shows what is where). Call it again if your plan moves.",
    inputSchema: { type: "object", properties: { x: num, y: num, width: num, height: num }, required: ["x", "y", "width", "height"] },
  },
  {
    name: "select_elements",
    description: "Select elements so the designer can see which things you are talking about. Pass an empty list to clear.",
    inputSchema: { type: "object", properties: { ids }, required: ["ids"] },
  },
  {
    name: "create_element",
    description:
      "Add a frame, rectangle, ellipse, text or path. x and y are relative to parentId (a frame), or to the page when parentId is left out. For text, put the words in props.text and leave width and height out so they fit the words. A path is any shape you draw yourself, like a leaf, a petal, a wave or an arch: give its outline in d and leave width and height out. A closed outline (ending in Z) is filled with props.fill and has no line around it; give props.stroke a colour to add one. A path is one unbroken outline with no holes, so use several paths for several pieces.",
    inputSchema: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["frame", "rect", "ellipse", "text", "path"] },
        x: num,
        y: num,
        width: num,
        height: num,
        d: {
          ...str,
          description:
            "For a path: the outline as SVG path text, like M 0 0 C 30 -40 70 -40 100 0 C 70 40 30 40 0 0 Z. M, L, H, V, C, S, Q, T, A and Z work, in capital or small letters. The numbers are pixels measured from x, y, so you can draw a shape once around 0 0 and place it anywhere.",
        },
        parentId: { ...str, description: "A frame to put it in. Leave out for the page." },
        props,
      },
      required: ["type", "x", "y"],
    },
  },
  {
    name: "create_elements",
    description:
      "Add many things at once, as one step. Use this to build a whole screen or section in ONE call, instead of one create_element call per thing. Send one frame as the single top level element and put everything inside it in its children, each child with x and y relative to that frame. Each element takes the same fields as create_element (type, x, y, width, height, d, props). A child that is a frame can have its own children. The result lists the id of every element made. Example: {\"elements\":[{\"type\":\"frame\",\"x\":0,\"y\":0,\"width\":360,\"height\":640,\"props\":{\"fill\":\"#ffffff\"},\"children\":[{\"type\":\"text\",\"x\":24,\"y\":80,\"props\":{\"text\":\"Welcome back\",\"fontSize\":28,\"fontWeight\":700}},{\"type\":\"rect\",\"x\":24,\"y\":160,\"width\":312,\"height\":48,\"props\":{\"fill\":\"#f1f1f4\",\"radius\":8}}]}]}",
    inputSchema: {
      type: "object",
      properties: {
        parentId: { ...str, description: "A frame to put the top level elements in. Leave out for the page." },
        elements: {
          type: "array",
          description: "The things to add. Usually one frame whose children hold everything else.",
          items: {
            type: "object",
            properties: {
              type: { type: "string", enum: ["frame", "rect", "ellipse", "text", "path"] },
              x: num,
              y: num,
              width: num,
              height: num,
              d: str,
              props,
              children: { type: "array", description: "Elements inside this frame, same shape as this one. x and y are relative to this frame.", items: { type: "object" } },
            },
            required: ["type", "x", "y"],
          },
        },
      },
      required: ["elements"],
    },
  },
  {
    name: "place_image",
    description:
      "Put a picture file from this computer onto the canvas, such as a photo or a reference the designer told you about. path is the full path to a PNG, JPG, GIF, WebP or SVG file (~ for the home folder works). Leave width and height out to keep its shape at up to 640 pixels on the longer side, or give one of them to set the size and keep the shape. The designer may be asked to allow it. You still cannot see the picture: call look_at_image with the new id if you need to.",
    inputSchema: {
      type: "object",
      properties: {
        path: str,
        x: num,
        y: num,
        width: num,
        height: num,
        parentId: { ...str, description: "A frame to put it in. Leave out for the page." },
        name: { ...str, description: "What to call it in the layers list. Leave out to use the file name." },
      },
      required: ["path", "x", "y"],
    },
  },
  {
    name: "import_svg",
    description:
      "Bring an SVG file from this computer in as real layers: a frame with its shapes, words and pictures as separate things, groups kept, so they can be edited and animated. Use this instead of place_image whenever the designer wants to edit the design in the file, for example a resume or a logo exported from Figma. path is the full path to the .svg file (~ for the home folder works). x and y are where the new frame's top left goes. The designer may be asked to allow it. The reply says how many layers came in, which fonts this computer is missing, and what could not be kept.",
    inputSchema: {
      type: "object",
      properties: {
        path: str,
        x: num,
        y: num,
        parentId: { ...str, description: "A frame to put it in. Leave out for the page." },
      },
      required: ["path", "x", "y"],
    },
  },
  {
    name: "find_fonts",
    description:
      "Find free fonts online and add them, so text can use them. Use it when import_svg says fonts are missing, or the designer wants a font that is not on this computer. families is the font names, for example [\"Roboto\", \"Open Sans\"]. A font that is not there by that name is swapped for the closest one, and the words that used it switch too. The reply says which were found, which were swapped and which had nothing close. The designer may be asked to allow it.",
    inputSchema: { type: "object", properties: { families: { type: "array", items: str, description: "Font names." } }, required: ["families"] },
  },
  {
    name: "find_icons",
    description:
      "Search free icons online by a word, such as \"home\", \"arrow\" or \"credit card\". Use it before drawing an icon by hand: a clean icon is better than one you draw. Each result is a name like lucide:house, its set and its licence. Only sets that are free for any use, with no credit, are searched. Then call place_icon with the name. The typed word is sent to Iconify, so the designer may be asked to allow it.",
    inputSchema: { type: "object", properties: { query: { ...str, description: "What the icon shows, in one or two words." }, limit: { ...num, description: "How many results, up to 48. Default 24." } }, required: ["query"] },
  },
  {
    name: "place_icon",
    description:
      "Place an icon from find_icons as real layers (a frame with its shapes), so it can be edited and animated. icon is the name from find_icons, like lucide:house. x and y are where its top left goes. size is its height in pixels (default 24). color is an optional #rrggbb that replaces the icon's own colour. The reply says the new frame's id. The designer may be asked to allow it.",
    inputSchema: {
      type: "object",
      properties: {
        icon: str,
        x: num,
        y: num,
        size: num,
        color: str,
        parentId: { ...str, description: "A frame to put it in. Leave out for the page." },
      },
      required: ["icon", "x", "y"],
    },
  },
  {
    name: "set_props",
    description: "Change properties of one or more elements.",
    inputSchema: { type: "object", properties: { ids, props }, required: ["ids", "props"] },
  },
  {
    name: "duplicate_elements",
    description:
      "Make a copy of things and everything inside them, next to the original, so you can try another version and the first one stays. Use this to make a variation, never delete and rebuild. A screen is placed beside the original; give dx and dy to put the copy somewhere else, and parentId to copy into another frame (leave it out to stay where the original is). The result lists each new id beside the one it copies.",
    inputSchema: {
      type: "object",
      properties: { ids, dx: num, dy: num, parentId: { type: "string", description: "A frame to put the copies in. Leave out to keep them where the original is." } },
      required: ["ids"],
    },
  },
  {
    name: "flip_elements",
    description:
      "Flip things, as a mirror would. axis x flips across, left to right; axis y flips up and down. A shape, text or picture flips in place around its anchor point, like a scale of -100 in After Effects; a group flips everything inside it across its middle. Frames and copies of components cannot be flipped.",
    inputSchema: { type: "object", properties: { ids, axis: { type: "string", enum: ["x", "y"] } }, required: ["ids", "axis"] },
  },
  {
    name: "save_version",
    description:
      "Give the design as it is now a name the designer can come back to, from Versions. Do this before a big change, like a redesign or rebuilding a section, so nothing is lost. Works in the project on screen.",
    inputSchema: { type: "object", properties: { name: { type: "string", description: "A short name, like Before the new collection section." } }, required: ["name"] },
  },
  {
    name: "list_versions",
    description: "The named versions of this project, newest first.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "go_back_to_version",
    description:
      "Bring back a named version as a new step. Nothing is lost: what is there now stays in the history and can be brought back too. Only when the designer asks for it.",
    inputSchema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
  },
  {
    name: "move_elements",
    description: "Move elements by dx and dy pixels.",
    inputSchema: { type: "object", properties: { ids, dx: num, dy: num }, required: ["ids", "dx", "dy"] },
  },
  {
    name: "resize_element",
    description: "Set the position and size of one element. x and y are relative to its parent.",
    inputSchema: {
      type: "object",
      properties: { id: str, x: num, y: num, width: num, height: num },
      required: ["id", "x", "y", "width", "height"],
    },
  },
  {
    name: "reparent_elements",
    description:
      "Move elements into a frame, or out to the page. They stay where they look. index is the place in the stack, later is in front.",
    inputSchema: {
      type: "object",
      properties: { ids, parentId: { ...str, description: "Frame id, or leave out for the page." }, index: num },
      required: ["ids"],
    },
  },
  {
    name: "trace_image",
    description:
      "Turn a picture on the canvas into flat drawn shapes that follow its outline, laid exactly over it, so a leaf, a logo or a silhouette becomes something you can recolour, reshape and turn. It works only on pictures with a plain or see-through background. Each separate part becomes one path in its average colour, and holes are filled in. The picture stays where it is. Look at the picture first if you are not sure it is suitable.",
    inputSchema: { type: "object", properties: { id: { ...str, description: "The picture to trace." } }, required: ["id"] },
  },
  {
    name: "make_mask",
    description:
      "Show things only inside a shape, for example a photo cut to the outline of a leaf or a circle. shapeId is a rectangle, an ellipse or a closed path. ids are the things to show through it, such as pictures. They must all sit in the same frame as the shape. They are put together in a group. The shape is no longer drawn, it only decides where the others show. Move or resize a thing inside the group to change which part of it shows.",
    inputSchema: { type: "object", properties: { shapeId: { ...str, description: "The shape to show them through." }, ids }, required: ["shapeId", "ids"] },
  },
  {
    name: "set_duration",
    description:
      "Make a frame on the page play like a video, or change how long it plays. Everything in the frame is then seen over time: use set_timing for when a thing shows, set_entrance for a ready-made arrival, animate for any other movement, and place_video for clips. The frame's size is the size of the video (1920 by 1080 for wide, 1080 by 1920 for tall). Things later in the frame's list are in front. seconds 0 makes it a still design again. A frame the outline marks \"ends where its footage ends\" is being edited as a video: it is always as long as what is on it, growing and shrinking by itself, so its length cannot be set here. Trim, move or delete clips instead, and use set_work_area to export only part of it.",
    inputSchema: { type: "object", properties: { id: { ...str, description: "A frame on the page." }, seconds: num }, required: ["id", "seconds"] },
  },
  {
    name: "set_fps",
    description:
      "Set how many frames a second a frame that plays works at: 24 (film), 25, 30 or 60. Stepping a frame and Export video follow it. A scene takes the speed of its first clip by itself, so set this only when the designer asks or the job needs another speed. The outline shows each scene's speed.",
    inputSchema: { type: "object", properties: { id: { ...str, description: "A frame that plays." }, fps: { type: "number", enum: [24, 25, 30, 60] } }, required: ["id", "fps"] },
  },
  {
    name: "nest_into_scene",
    description:
      "Nest into a scene: things side by side in one frame that plays (titles, captions, shapes, clips) move into a new scene of their own, as long as they last, and one row, a copy of that scene, takes their place at the same time and place, so the picture looks the same. Use it to build a title, a lower third or any motion graphic once and use it in many places: change the new scene and every row that uses it changes; place more rows of it with create_instance. A row moves and trims like a clip with set_timing (its clipFrom is the second of its scene it starts on). The outline marks rows as nested scenes.",
    inputSchema: { type: "object", properties: { ids: { type: "array", items: str, description: "Things straight inside one frame that plays." }, name: { ...str, description: "The new scene's name. Made up when left out." } }, required: ["ids"] },
  },
  {
    name: "set_work_area",
    description:
      "Mark the part of a frame that plays that is being worked on, from start to end in seconds (the purple bar over the timeline). Playing starts and stops inside it, and Export video makes only that part. clear true makes the whole frame the work area again.",
    inputSchema: { type: "object", properties: { id: { ...str, description: "A frame that plays." }, start: num, end: num, clear: { type: "boolean" } }, required: ["id"] },
  },
  {
    name: "set_timing",
    description:
      "When things show inside a frame that plays: the second they appear and the second they leave, counted from the start of the frame. end 0 means to the end of the frame. Whatever they do over time moves along with them. For a video clip, clipFrom is the second in its file where playing starts.",
    inputSchema: { type: "object", properties: { ids, start: num, end: num, clipFrom: num }, required: ["ids"] },
  },
  {
    name: "set_speed",
    description:
      "Play video clips or sounds faster or slower. speed 1 is normal, 2 is twice as fast, 0.5 is half speed, from 0.1 to 16. The clip keeps the same part of its file, so it gets shorter on the timeline when faster and longer when slower (never past the end of the frame). Things after it do not move. This is the only way to change speed: set_props cannot.",
    inputSchema: { type: "object", properties: { ids, speed: num }, required: ["ids", "speed"] },
  },
  {
    name: "set_entrance",
    description: "A ready-made way for things to arrive when they appear (when: in) or go when they leave (when: out). kind is none, fade, slide-left, slide-right, slide-up, slide-down or grow. seconds is how long it takes, 0.4 if left out. Set the timing first.",
    inputSchema: { type: "object", properties: { ids, when: { ...str, description: "in or out." }, kind: str, seconds: num }, required: ["ids", "when", "kind"] },
  },
  {
    name: "set_transition",
    description:
      "A transition at a cut in a video: where one clip ends and the next clip starts on the same track. ids are the clips coming in (the one after each cut). kind is dissolve, dissolve-film (a film dissolve: mixed the way light mixes, so the middle stays bright), dissolve-add (an additive dissolve: both pictures added together, with a bright flash in the middle), dip-black, dip-white, dip-color (a dip to any colour), zoom-in (smooth zoom in), zoom-out (smooth zoom out), whip-pan (a quick pan from left to right that streaks across the cut), push (the next clip slides in from the right, side by side, pushing the first one off to the left), film-roll (the picture rolls up like film slipping in a projector, a dark frame line between the two clips), spin (smooth spin: one clockwise turn through the cut), crash-zoom (a hard punch in to the cut, and the next clip lands with a short shake), blur-cut (directional blur: both clips streak sideways into and out of the cut, without moving), flash (exposure flash: the picture burns to white on the cut like a camera flash, then fades back), light-sweep (a soft band of white light crosses from the top left to the bottom right, hiding the cut), luma-fade (a dissolve by brightness: the brightest parts of the next clip come first; 1 s if left out), gradient-wipe (a soft-edged wipe from left to right; 1 s if left out), split-panels (the next clip comes in as three upright panels, left first, each from the bottom up; 0.8 s if left out), circle (the next clip opens in a circle from the middle, like an iris; 0.7 s if left out), strobe (the picture snaps between the two clips under white flashes, settling on the next; 0.6 s if left out), lens-warp (lens warp zoom: a smooth zoom in that bends like a fisheye into the cut), wave-warp (both clips ripple like water and dissolve inside the ripples; 0.7 s if left out), melt (liquid melt: both clips run down in drips and dissolve inside them; 0.8 s if left out), glitch (RGB split glitch: the picture breaks up like a bad signal into the cut and snaps back after), elastic (elastic stretch: the first clip stretches off to the left, the next snaps in from the right and springs into place), static (scanline static: an old television's snow and scanlines hide the cut), flicker (film flicker: an old projector's flicker and jolt hides the cut; 0.3 s if left out), or cut to take a transition away. seconds is how long it lasts, half before the cut and half after, 0.5 if left out (0.4 for zoom-in, zoom-out, whip-pan, spin, crash-zoom, blur-cut, lens-warp, glitch, static, elastic and flash), from 0.1 to 2. The clips keep their places; every dissolve uses the footage past each end of the cut. Only the picture changes, not the sound. The outline marks a clip with a cut before it as \"cut before\" and shows its transition and any control that is not usual. " +
      `Controls, each left out to keep what the transition has (kept when the kind changes, if the new kind has it too), or null to put it back to usual: ${controlsHelp()}. Strength is a share of the usual look: 1.5 is half as much again.`,
    inputSchema: {
      type: "object",
      properties: { ids, kind: str, seconds: num, strength: num, dir: str, soft: num, color: str, hold: num, line: num, count: num, flip: { type: "boolean" }, angle: num },
      required: ["ids", "kind"],
    },
  },
  {
    name: "animate",
    description:
      "Make one property of one thing change over time, inside a frame that plays. prop is x, y, width, height, opacity, rotation, anchorX or anchorY (the anchor point, 0 to 1 inside its own box; moving it over time moves the thing), scaleX or scaleY (scale in percent, around the anchor point; give both to grow it evenly) volume (a clip, a sound or a nested scene: 0 to 1, how loud over time), trimStart, trimEnd or trimOffset (Trim Paths, in percent; turn trim on with set_props first), or repeat, repeatX, repeatY, repeatTurn, repeatScale or repeatFade (Copies). keys is the whole list of moments for that property, replacing what was there: each has t (seconds from the start of the frame), v (the value then) and ease (linear, in, out or in-out, which is used if left out; it shapes the way into that moment). x and y are relative to the parent, like everywhere else. Before the first moment the first value holds, after the last the last holds. An empty list makes it stay as it is. Give several calls for several properties.",
    inputSchema: {
      type: "object",
      properties: { id: str, prop: str, keys: { type: "array", items: { type: "object", properties: { t: num, v: num, ease: str }, required: ["t", "v"] } } },
      required: ["id", "prop", "keys"],
    },
  },
  {
    name: "set_curve",
    description:
      "Shape how fast a move goes, for things that already change over time. t is the second the move ends at (a moment made with animate; the first moment of a property has no move arriving at it). shape is a ready one: steady (the same speed all the way), gentle (slow, quick, slow), snappy (fast start, soft landing) or bouncy (goes a little past, then settles). Or give shape as four numbers [x1, y1, x2, y2], the two handles of a speed graph: x is time from 0 to 1, y is how far along the move is, and y above 1 goes past the end. Moves are gentle unless you change them.",
    inputSchema: {
      type: "object",
      properties: { ids, props: { type: "array", items: str, description: "x, y, width, height, opacity, rotation, anchorX, anchorY, scaleX or scaleY." }, t: num, shape: { description: "steady, gentle, snappy, bouncy, or four numbers." } },
      required: ["ids", "props", "t", "shape"],
    },
  },
  {
    name: "place_video",
    description:
      "Put a video file from this computer into a frame that plays. path is the full path to an MP4, MOV, M4V or WebM file (~ for the home folder works). It appears at start (seconds, 0 if left out) and plays to its end, and the frame grows longer if it has to. Leave x, y, width and height out to fit it inside the frame, centred. The file stays where it is on the computer. Trim it afterwards with set_timing. The designer is asked first.",
    inputSchema: {
      type: "object",
      properties: { path: str, parentId: { ...str, description: "A frame that plays." }, start: num, x: num, y: num, width: num, height: num, name: str },
      required: ["path", "parentId"],
    },
  },
  {
    name: "place_sound",
    description:
      "Put a sound file from this computer into a frame that plays, such as music or a recorded voice. It is only heard, never seen. path is the full path to an MP3, WAV, M4A, AAC, AIFF, OGG or FLAC file (~ for the home folder works). It is heard from start (seconds, 0 if left out) until it ends or the frame ends. volume is 0 to 1, 1 if left out: use about 0.2 for music under a voice. Trim it with set_timing, change how loud it is with set_props. The designer is asked first.",
    inputSchema: { type: "object", properties: { path: str, parentId: { ...str, description: "A frame that plays." }, start: num, volume: num, name: str }, required: ["path", "parentId"] },
  },
  {
    name: "export_frame",
    description:
      "Save a frame (or any shape) as a PNG picture file on this computer, at its true size, or larger with scale (2 gives twice the pixels). path is the full path of the new file and must end in .png (~ for the home folder works). Folders are made as needed. It never replaces a file that already exists: choose a new name. The designer may be asked to allow it.",
    inputSchema: {
      type: "object",
      properties: { id: { ...str, description: "The frame or shape to save, from get_document." }, path: str, scale: { ...num, description: "1 by default. Up to 4." } },
      required: ["id", "path"],
    },
  },
  {
    name: "picture_of_duet",
    description:
      "Save a picture of the whole Duet window, as the designer sees it, for the website, docs or release notes. Duet draws it itself: the screen is not used, so it works while Duet is in the background or on another desktop. Choose what shows first: space is design, video or photo (the tools) or chat (the AI beside the projects); panel is properties or colour (the right panel in Video and Photo); select is a list of ids to pick and show whole. page shows a whole page instead of the work: home (all projects), store, recipes or export, and goes back afterwards. clean true leaves out the designer's other projects (their rows beside the work and their cards on Home), so a picture for the site shows nothing private. path is the full path of the new file and must end in .png (~ works). It never replaces a file. Use a demo project with stock pictures, never the designer's own work.",
    inputSchema: {
      type: "object",
      properties: {
        path: str,
        space: { type: "string", enum: ["design", "video", "photo", "chat"] },
        panel: { type: "string", enum: ["properties", "colour"] },
        select: { type: "array", items: str },
        clean: { type: "boolean" },
        page: { type: "string", enum: ["home", "store", "recipes", "export"] },
      },
      required: ["path"],
    },
  },
  {
    name: "export_video",
    description:
      "Make an MP4 video of a frame that plays (one with a length), with its clips and sound, exactly as the designer's Export video does. When the frame has a work area marked, only that part is made. path is the full path of the new file and must end in .mp4, or .mov for a master (~ for the home folder works); leave it out to save in Documents, Duet, Exports. It never replaces a file that already exists. fps is 24, 25, 30 or 60; leave it out to use the scene's own frames a second. size is the longer side in pixels (for example 1080 or 3840); leave it out to keep the frame's own size. quality is best, good (the default) or small. master true makes a 10-bit ProRes .mov to keep editing or grading elsewhere instead of an MP4 to share. Clips that fill the frame are read from their own files at full quality and their colour is worked out in 32-bit. The project must be the one on screen. It answers at once: the video waits in a line with any others and is made on its own, and Duet tells the designer when it is done, so you keep working. The design as it is when you ask is the one made. Ask how it is going with jobs. The designer may be asked to allow it.",
    inputSchema: {
      type: "object",
      properties: {
        id: { ...str, description: "A frame that plays, from get_document." },
        path: str,
        fps: num,
        size: { ...num, description: "The longer side in pixels. Leave out for the frame's own size." },
        quality: { type: "string", enum: ["best", "good", "small"] },
        master: { type: "boolean" },
      },
      required: ["id"],
    },
  },
  {
    name: "jobs",
    description:
      "How the videos you asked for with export_video are doing: waiting in line, being made with how far along and how long is left, done with the file, or not made and why. It answers at once, even while a video is being made, and works from any chat. Duet tells the designer itself when a video is done, so ask only when you need to know, and not sooner than the reply says.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "save_skill",
    description:
      "Save rules the designer taught you as one of their own skills, so every later conversation follows them. Use it when the designer asks you to keep, learn, remember or install their rules as a skill. Write the rules in the designer's own words, one per line starting with \"- \", and keep every rule they gave, not only the latest. Saving under a name they already have brings that skill up to date, so include the old rules that still hold. The designer is always asked first.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "A short name, like Flat botanical silhouettes." },
        summary: { type: "string", description: "One line on what the skill is for." },
        rules: { type: "string", description: "The rules, one per line, each starting with \"- \". Headings starting with ## may group them." },
      },
      required: ["name", "rules"],
    },
  },
  {
    name: "save_recipe",
    description:
      "Save a recipe for the designer: the way a piece of work is made, step by step, which Duet then cooks one step at a time in Kitchen, handing each step to the AI and stopping where the designer must answer or comment. Use it when the designer asks you to make, add, write or change a recipe, or to keep the way you just worked so it can be done again. Each step has a short title, a kind and what it does: \"ai\" means the AI does the work (say exactly what to make or check), \"ask\" means the designer answers a question (write the question), \"review\" means the designer looks and comments (say what to look at). Start with an ask step for the brief, and put a review step after the big pieces of work. Saving under a name the designer already has brings that recipe up to date, so send every step, not only the changed ones. The designer is always asked first.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "A short name, like Instagram carousel." },
        about: { type: "string", description: "One line on what the recipe makes." },
        steps: {
          type: "array",
          items: {
            type: "object",
            properties: {
              title: { type: "string", description: "A few words, like Wireframe." },
              kind: { type: "string", enum: ["ai", "ask", "review"] },
              does: { type: "string", description: "What the AI does, the question to ask, or what to look at." },
            },
            required: ["title", "kind", "does"],
          },
        },
      },
      required: ["name", "steps"],
    },
  },
  {
    name: "save_script",
    description:
      "Save a script for the designer: a small piece of JavaScript they can run again and again from the Store, with no AI and no internet. Use it when the designer asks you to make or write a script, or when they repeat the same job by hand and say yes to keeping it. The code is the body of an async function given `duet`: `await duet.call(tool, args)` calls the same tools you have, with the same arguments, and returns what the tool made (a new element's id, or the ids changed); `duet.items` is what it runs on (ids of the picked things, ids of every frame, or the lines of a list the designer types); `duet.log(text)` notes a line for the designer. A script can use only get_document, get_outline and the design tools that change the design (create_element, create_elements, set_props, move_elements, resize_element, reparent_elements, delete_elements, animate, set_grade and the like); it cannot place files, export, trace, duplicate or reach the internet. get_document returns {rootIds, elements}. A whole run is one step in history, and if the script throws, nothing changes. runsOn is selection, each-frame, file or list. Saving under a name the designer already has brings that script up to date. The designer is always asked first.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "A short name, like Round every corner." },
        line: { type: "string", description: "One line on what it does." },
        runsOn: { type: "string", enum: ["selection", "each-frame", "file", "list"] },
        code: { type: "string", description: "The script's body, for example: for (const id of duet.items) await duet.call(\"set_props\", { ids: [id], props: { radius: 12 } });" },
      },
      required: ["name", "runsOn", "code"],
    },
  },
  {
    name: "apply_text_style",
    description: "Give text one of the file's text styles, so it takes the style's font, size, weight and line height and follows the style when it changes. get_working_rules lists the styles. Give style as the style's name or id, or an empty string to let the text go its own way again, keeping its look.",
    inputSchema: { type: "object", properties: { ids, style: str }, required: ["ids", "style"] },
  },
  {
    name: "make_brand_kit",
    description: "Make the project's brand kit from what the design already uses: its few main colours, most used first (greys, white and black are left out), and its fonts. The brand kit is who the designer or their client is, in everything they make: posts, videos and UI. What is already in it stays. Then read get_working_rules and name the colours with change_brand_kit. The designer is always asked first.",
    inputSchema: { type: "object", properties: { most: { type: "number", description: "The most colours to keep, 5 if left out. A brand is a few colours." } } },
  },
  {
    name: "change_brand_kit",
    description: "Change the project's brand kit: who the designer or their client is, in everything they make. Give only what changes. colours by name: a name the kit has takes the new colour and the whole design follows; a new name is added. assets are ids of things used again and again in posts, videos and pages, such as a lower third, a logo intro or a post frame; each becomes a component, and the list replaces the old one. logoId is the logo, or an empty string for none. The designer is always asked first.",
    inputSchema: {
      type: "object",
      properties: {
        colours: { type: "array", items: { type: "object", properties: { name: str, hex: str }, required: ["name", "hex"] } },
        removeColours: { type: "array", items: str },
        fonts: { type: "array", items: str },
        voice: { type: "string", description: "One line on how the brand speaks." },
        logoId: str,
        assets: ids,
      },
    },
  },
  {
    name: "make_design_system",
    description: "Make the project's design system for UI from what the design already uses: the gaps and padding of its auto layouts as spacing steps, its corner sizes, its components (other than brand assets) as UI components, and its most used kinds of text as text styles (when it has none). It sits on top of the brand kit and takes its colours and fonts from it; with no brand kit yet, one is made too. What is already in it stays. Use it when the designer asks for a design system for an app, a site or screens. Then read get_working_rules and tidy it with change_design_system. The designer is always asked first.",
    inputSchema: { type: "object", properties: { most: { type: "number", description: "If a brand kit is made too: the most colours to keep, 12 if left out." } } },
  },
  {
    name: "change_design_system",
    description: "Change the project's design system for UI. Give only what changes. textStyles by name: a name the file has is changed and all text using it follows; a new name is added. spacing, corners and components replace their lists. components are ids of the UI parts screens are built from, such as a button, a card or a header; each becomes a component. To make one first, draw it once in a frame, then name it here. Colours and fonts belong to the brand kit: use change_brand_kit for those. The designer is always asked first.",
    inputSchema: {
      type: "object",
      properties: {
        spacing: { type: "array", items: num, description: "Pixel steps, like 4, 8, 16, 24, 32, 48." },
        corners: { type: "array", items: num, description: "Corner sizes in pixels, like 4, 8, 16." },
        components: ids,
        textStyles: {
          type: "array",
          items: { type: "object", properties: { name: str, fontFamily: str, fontSize: num, fontWeight: num, lineHeight: { type: "number", description: "A multiple of the size, like 1.3." }, letterSpacing: num }, required: ["name", "fontSize"] },
        },
        removeTextStyles: { type: "array", items: str },
      },
    },
  },
  {
    name: "use_kit",
    description: "Bring one of the designer's saved kits into this project: its brand kit joins this project's, its design system too when it has one, and its brand assets and UI components are placed beside the design, ready for create_instance. get_working_rules lists the saved kits. Use it when the designer asks to use a kit or a design system they made before. The designer is always asked first.",
    inputSchema: { type: "object", properties: { name: str }, required: ["name"] },
  },
  {
    name: "set_grade",
    description:
      "Change the colour of pictures and video clips, like the basic panel in Premiere's Lumetri or Lightroom. The designer sees the same controls in the Colour tab. Give only the controls to change; the others keep their values. Controls: exposure (stops of light, -5 to 5, 1 is twice the light), contrast, highlights, shadows, whites, blacks, temperature (minus cooler and bluer, plus warmer and more orange), tint (minus greener, plus more magenta), saturation (-100 is black and white), vibrance (moves dull colours most and skin least), all -100 to 100 with 0 meaning no change, and lookAmount (0 to 1, how much of the look is used). Also hue (-180 to 180 degrees, turns every colour round the wheel), vignette (-100 darker edges to 100 lighter edges), skinKeep (0 to 100, skin keeps its own colour while the rest changes), skinTone (minus pinker, plus more golden, only skin) and skinLight (only skin, darker or brighter). Skin is found by its colour, so check it on warm scenes. curves is an object of point lists, each point [x, y] from 0 to 1, for example {\"light\": [[0, 0.04], [0.5, 0.55], [1, 1]]}: light, red, green and blue map brightness in to out; hueHue, hueSat and hueLight are read round the colour wheel (x is the hue: 0 red, 0.17 yellow, 0.33 green, 0.5 cyan, 0.67 blue, 0.83 magenta) where 0.5 is no change, so [[0.55, 0.5], [0.6, 0.8], [0.65, 0.5]] on hueSat makes blues richer and leaves other colours alone; lightSat is read along brightness, 0.5 is no change. An empty list takes a curve away. Colour wheels, as in Resolve or Lumetri: darkX, darkY, darkLevel (shadows), midX, midY, midLevel (midtones), lightX, lightY, lightLevel (highlights), each -100 to 100. x and y push that part toward a colour (x plus is red, minus cyan; y plus is green-yellow, minus blue-magenta), level makes it darker or brighter, so {\"darkX\": -12, \"darkY\": -10, \"lightX\": 10, \"lightY\": 6} is teal shadows and warm highlights. Send reset true to put the colour back as it was. To use a .cube look, use load_look. Work in small steps: read color_readings, change a few controls, then read again and look_at_design to check.",
    inputSchema: {
      type: "object",
      properties: {
        ids,
        grade: { type: "object", description: "The controls to change, for example {\"exposure\": -0.8, \"highlights\": -40, \"contrast\": -15}." },
        reset: { type: "boolean", description: "True to remove every colour change from these." },
      },
      required: ["ids"],
    },
  },
  {
    name: "copy_grade",
    description: "Give other pictures or clips exactly the colour of one, so a whole scene matches. fromId is the one to copy from; ids are the ones that get its colour, look included.",
    inputSchema: { type: "object", properties: { fromId: { ...str, description: "The picture or clip to copy the colour from." }, ids }, required: ["fromId", "ids"] },
  },
  {
    name: "load_look",
    description: "Use a look from a .cube LUT file on pictures or clips. Duet keeps a copy in Documents, Duet, Looks. path is the full path of the .cube file (list_looks shows the ones already kept). amount is 0 to 1, 1 if left out. The look runs after the light and white balance controls and before saturation, so fix exposure and white balance first.",
    inputSchema: { type: "object", properties: { ids, path: { ...str, description: "The full path to a .cube file, starting from the top folder or from ~." }, amount: num }, required: ["ids", "path"] },
  },
  {
    name: "list_looks",
    description: "The .cube looks already kept in Documents, Duet, Looks, with their full paths, ready for load_look.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "color_readings",
    description:
      "Numbers about how a picture or clip looks with its colour as it is now, so you can check a grade without guessing: stopsFromGrey (how far its average brightness is from middle grey, in stops; plus is too bright, around 0 to 0.5 is usual), brightness percentiles (0 to 1), blownPercent and crushedPercent (pure white and pure black), channelClipped, cast (warm plus means too orange, magenta plus means too pink, near 0 is neutral), and saturation. For a clip it reads the picture at t seconds into its frame, or where the playhead is. Send original true to read it without its colour changes. Also returns the current grade.",
    inputSchema: { type: "object", properties: { id: { ...str, description: "A picture or a clip." }, t: { ...num, description: "For a clip: seconds into its frame." }, original: { type: "boolean" } }, required: ["id"] },
  },
  {
    name: "hear_sound",
    description:
      "How loud a clip or sound is, since you cannot hear it. levels has one digit per second of its frame, starting at fromSecond: 0 is silence, 9 the loudest in that clip. getsLouderAt lists the seconds where it suddenly gets louder, like a beat drop or a chorus. Also returns whether its sound is turned off, its volume, fades, track volume and volume points as they are now, in dB. Read it before changing sound, and again after.",
    inputSchema: { type: "object", properties: { id: { ...str, description: "A clip or a sound." } }, required: ["id"] },
  },
  {
    name: "change_volume_between",
    description:
      "Make one stretch of a clip, a sound or a nested scene louder or quieter, from one second of its frame to another, by some decibels: -6 is clearly quieter, -12 is music under a voice, -20 is far in the background, plus raises it back up. Short smooth ramps are added outside the stretch, so it never jumps. It cannot go louder than the file. The designer sees it as points on the clip's volume line and can drag them.",
    inputSchema: { type: "object", properties: { id: str, from: num, to: num, db: num }, required: ["id", "from", "to", "db"] },
  },
  {
    name: "cut_silences",
    description:
      "Find the pauses in a frame that plays and cut them out in one step, the same as the Cut silences button. A moment is a pause when every clip heard then is quieter than quiet for at least shortest seconds. keep seconds of quiet stay on each side of a cut so words do not sound clipped. Everything showing during a pause is cut and what comes after moves up. ids limits the listening to those clips; leave it out to listen to every clip with sound. find true only lists the pauses, in seconds of the frame, and cuts nothing: do that first to check them. One undo brings everything back.",
    inputSchema: {
      type: "object",
      properties: {
        id: { ...str, description: "A frame that plays." },
        ids: { ...ids, description: "Clips or sounds to listen to. Leave out for all." },
        quiet: { ...num, description: `How quiet a pause is, 5 (only near silence) to 120 (also soft breathing). ${SILENCE_DEFAULT.quiet} if left out.` },
        shortest: { ...num, description: `Seconds a pause must last at least. ${SILENCE_DEFAULT.shortest} if left out.` },
        keep: { ...num, description: `Seconds of quiet kept on each side of a cut. ${SILENCE_DEFAULT.keep} if left out.` },
        find: { type: "boolean", description: "true lists the pauses and cuts nothing." },
        only: { type: "array", items: num, description: "The start seconds of the pauses to cut, from a find. Leave out to cut every pause found." },
      },
      required: ["id"],
    },
  },
  {
    name: "transcribe",
    description:
      "Hear the speech in clips or sounds on this computer and keep their words, so get_transcript and cut_words can use them. Each recording is heard once: every clip of the same file shares its words, and they follow every cut. A recording that already has words is skipped unless again is true. It takes a while, about half the length of the recording, and the designer sees a line fill along each clip. If it is not done in about four minutes, the reply says how far it got: call transcribe again with the same ids to keep waiting, it does not start over. Needs Voice to text from the Store.",
    inputSchema: {
      type: "object",
      properties: {
        ids: { ...ids, description: "Clips or sounds." },
        language: { ...str, description: "What is spoken: auto, en (English), hi-en (Hinglish, Hindi and English mixed, written in English letters), bn-en (Banglish, Bengali and English mixed, in English letters), or any language by name or code. Auto-detect often mishears mixed speech, so ask the designer if you do not know. The last language used if left out." },
        again: { type: "boolean", description: "true to hear a recording again even if it has words." },
      },
      required: ["ids"],
    },
  },
  {
    name: "get_transcript",
    description:
      "The words spoken in a frame that plays, as the edit is now, in the order they are heard, so you can cut a talking video by what is said. Each line is a phrase: the seconds of the frame it is heard, then its words, each as number:word. The numbers are what cut_words takes. Also lists the words cut out of the edit, so you know what was said and dropped, and the clips with no words yet (hear them with transcribe). Words belong to the recording, so read this again after any cut, trim, split or speed change: the numbers change.",
    inputSchema: { type: "object", properties: { id: { ...str, description: "A frame that plays." } }, required: ["id"] },
  },
  {
    name: "check_cuts",
    description:
      "Check every cut in a frame that plays for chopped words, since you cannot hear them: each place a clip starts or ends inside its recording is checked against where someone is speaking (a voice finder), the words and the loudness. Lists only the bad cuts, one line each: which clip, start or end, the seconds of the frame and of its recording, what was heard there, and the nearest clean places in seconds of the recording to trim it to. Run it after cutting a talking video, and again after fixing. Changes nothing.",
    inputSchema: { type: "object", properties: { id: { ...str, description: "A frame that plays." } }, required: ["id"] },
  },
  {
    name: "cut_words",
    description:
      "Cut words out of a frame that plays, by the numbers get_transcript gave them, in one step. Each cut is from one word to another, both cut, with says: the words it cuts as you read them, so Duet checks they are still those words. A cut never starts or ends on a word: it keeps a short breath of quiet after the word before and before the word after, and the pause around the cut words goes too. Everything showing during a cut is cut on every track and what comes after moves up. Read get_transcript first, and again after. One undo brings everything back.",
    inputSchema: {
      type: "object",
      properties: {
        id: { ...str, description: "A frame that plays." },
        cuts: {
          type: "array",
          items: { type: "object", properties: { from: num, to: num, says: { ...str, description: "The words from from to to, as get_transcript shows them." } }, required: ["from", "to", "says"] },
        },
        keep: { ...num, description: `Seconds of quiet kept on each side of a cut, 0.05 to 0.5. ${BREATH} if left out.` },
      },
      required: ["id", "cuts"],
    },
  },
  {
    name: "fix_words",
    description:
      "Fix misheard words in a frame's transcript, or take out words never said (like noise the speech model wrote over music), by the numbers get_transcript gave them, in one step. Each fix is from one word to another, with says: those words as you read them, so Duet checks they are still those words, and text: the right words, or empty to take them out. The new words take the time the old ones were heard in. This changes the transcript only, never the video: to cut speech out of the video use cut_words. Read get_transcript again after. One undo brings everything back.",
    inputSchema: {
      type: "object",
      properties: {
        id: { ...str, description: "A frame that plays." },
        fixes: {
          type: "array",
          items: {
            type: "object",
            properties: { from: num, to: num, says: { ...str, description: "The words from from to to, as get_transcript shows them." }, text: { ...str, description: "The right words. Empty takes them out." } },
            required: ["from", "to", "says", "text"],
          },
        },
      },
      required: ["id", "fixes"],
    },
  },
  {
    name: "resolve_comment",
    description:
      "Mark a comment the designer pinned on the canvas as dealt with, once you have done what it asks. get_context lists the open ones under comments, each with where it points, the thing under it and what is near. Say in reply what you did, in a few words.",
    inputSchema: { type: "object", properties: { id: str, reply: str }, required: ["id"] },
  },
  {
    name: "add_comment",
    description: "Pin a short note on the canvas for the designer, at page pixels x and y, such as a question about one spot. With a video open, it belongs to the moment the playhead is on and shows only around it, with a mark on the timeline. Use it rarely: talk in the chat first. To point at an area, add a mark: a box (points x1,y1,x2,y2), an arrow (from x,y to x,y) or a freehand line (x,y pairs).",
    inputSchema: {
      type: "object",
      properties: {
        x: num,
        y: num,
        text: str,
        mark: { type: "object", properties: { kind: { type: "string", enum: ["box", "arrow", "free"] }, points: { type: "array", items: num } }, required: ["kind", "points"] },
      },
      required: ["x", "y", "text"],
    },
  },
  {
    name: "delete_elements",
    description: "Delete elements and everything inside them. The designer may be asked to approve this.",
    inputSchema: { type: "object", properties: { ids }, required: ["ids"] },
  },
];

/** Tools that make or change the brand kit or the design system: the designer always says yes first. */
const KIT_TOOLS = new Set(["make_brand_kit", "change_brand_kit", "make_design_system", "change_design_system", "use_kit"]);
const EDITS = new Set(["apply_text_style", "add_board", "open_board", "rename_board", "move_to_board", "resolve_comment", "add_comment", "set_grade", "copy_grade", "create_instance", "create_element", "create_elements", "set_props", "duplicate_elements", "flip_elements", "move_elements", "resize_element", "reparent_elements", "make_mask", "trace_image", "set_duration", "set_fps", "nest_into_scene", "set_work_area", "set_timing", "set_speed", "set_entrance", "set_transition", "animate", "change_volume_between", "cut_silences", "cut_words", "fix_words", "set_curve"]);
/** Things the designer is asked about first in Ask first mode: losing work, and reading or writing a file on the computer. */
const RISKY = new Set(["load_look", "delete_elements", "delete_board", "place_image", "import_svg", "find_fonts", "find_icons", "place_icon", "place_video", "place_sound", "export_frame", "export_video"]);

type Args = Record<string, unknown>;

const fail = (text: string): ToolResult => ({ text, isError: true });

function missing(list: unknown): string[] {
  const doc = R.currentDoc();
  return Array.isArray(list) ? list.filter((i) => typeof i !== "string" || !doc.elements[i]).map(String) : ["(not a list)"];
}

function nameOf(id: unknown): string {
  return typeof id === "string" ? (R.currentDoc().elements[id]?.name ?? String(id)) : String(id);
}

function namesOf(list: unknown): string {
  return Array.isArray(list) ? list.map(nameOf).join(", ") : "";
}

/** Names an agent might use for a property, and what Duet calls it. */
const PROP_ALIASES: Record<string, string> = { cornerRadius: "radius", borderRadius: "radius", backgroundColor: "fill", color: "fill", borderColor: "stroke", borderWidth: "strokeWidth", font: "fontFamily", content: "text", label: "text" };
const ELEMENT_FIELDS = new Set(["type", "x", "y", "width", "height", "d", "props", "children", "parentId"]);
let knownProps: Set<string> | null = null;
/** Every property an element has, found by making one. */
function propNames(): Set<string> {
  if (!knownProps) {
    const made = runCommand(emptyDoc(), "create_element", { id: "probe", type: "rect", x: 0, y: 0, width: 1, height: 1 });
    knownProps = new Set(Object.keys(made.elements.probe));
    // settings a new thing leaves out until they are used
    for (const k of ["blurBehind", "reference"]) knownProps.add(k);
  }
  return knownProps;
}

/** Style fields written beside x and y count as props, so a thing is not silently left plain. A field Duet has no use for is named in the error. */
function liftProps(own: Args): { el: Args } | { error: string } {
  const el: Args = {};
  const props: Record<string, unknown> = { ...((own.props as Record<string, unknown>) ?? {}) };
  const unknown: string[] = [];
  for (const [k, v] of Object.entries(own)) {
    if (ELEMENT_FIELDS.has(k)) el[k] = v;
    else if (PROP_ALIASES[k] && !(PROP_ALIASES[k] in props)) props[PROP_ALIASES[k]] = v;
    else if (propNames().has(k) && !(k in props)) props[k] = v;
    else if (!(k in props)) unknown.push(k);
  }
  if (unknown.length) return { error: `I do not know the field ${unknown.map((k) => `"${k}"`).join(", ")}. Style goes in props or beside x and y, using: ${[...propNames()].filter((k) => !["id", "parentId", "childIds", "overrides", "keys", "nodes"].includes(k)).join(", ")}.` };
  el.props = props;
  return { el };
}

/** Shown with every mistake in create_elements: an agent that cannot see the tool's fields learns them from its first wrong call. */
const BATCH_USAGE = ` How to call it: {"elements":[{"type":"frame","x":0,"y":0,"width":360,"height":640,"fill":"#ffffff","children":[{"type":"text","x":24,"y":80,"text":"Welcome back","fontSize":28,"fontWeight":700},{"type":"rect","x":24,"y":160,"width":312,"height":48,"fill":"#f1f1f4","radius":8}]}]}. One frame holds everything in children. Each thing needs type, x, y. x and y are from the frame's corner. Style (fill, stroke, radius, text, fontSize, fontWeight, opacity...) goes beside x and y. Never give a child a parentId.`;

function boardName(id: unknown): string {
  return boardsOf(R.currentDoc()).find((b) => b.id === id)?.name ?? String(id);
}

/** What a change to the design system touches, in a few words. */
function designChanges(a: Args): string {
  const parts: string[] = [];
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  const cs = list(a.colours) as { name?: string; hex?: string }[];
  if (cs.length) parts.push(`colours ${cs.map((c) => `${c.name} ${c.hex}`).join(", ")}`);
  if (list(a.removeColours).length) parts.push(`take out ${list(a.removeColours).join(", ")}`);
  if (list(a.fonts).length) parts.push(`fonts ${list(a.fonts).join(", ")}`);
  const ts = list(a.textStyles) as { name?: string; fontSize?: number }[];
  if (ts.length) parts.push(`text styles ${ts.map((t) => `${t.name} ${t.fontSize}px`).join(", ")}`);
  if (list(a.removeTextStyles).length) parts.push(`take out the styles ${list(a.removeTextStyles).join(", ")}`);
  if (list(a.spacing).length) parts.push(`spacing ${list(a.spacing).join(", ")}`);
  if (list(a.corners).length) parts.push(`corners ${list(a.corners).join(", ")}`);
  if (Array.isArray(a.components)) parts.push(a.components.length ? `UI components ${namesOf(a.components)}` : "no UI components");
  if (Array.isArray(a.assets)) parts.push(a.assets.length ? `brand assets ${namesOf(a.assets)}` : "no brand assets");
  if (typeof a.logoId === "string") parts.push(a.logoId ? `logo ${namesOf([a.logoId])}` : "no logo");
  if (typeof a.voice === "string") parts.push(`voice "${a.voice.slice(0, 40)}"`);
  return parts.join("; ") || "nothing";
}

/** A sentence a designer would say, for approvals and suggestions. */
export function summarise(tool: string, a: Args): string {
  switch (tool) {
    case "create_element": {
      const p = (a.props ?? {}) as Partial<El>;
      if (a.type === "path") return "Draw a shape";
      return `Add a ${a.type === "rect" ? "rectangle" : String(a.type)}${p.text ? ` that says "${p.text}"` : ""}`;
    }
    case "create_elements":
      return `Add ${Array.isArray(a.items) ? a.items.length : "several"} things`;
    case "create_instance":
      return `Place a copy of ${nameOf(a.componentId)}`;
    case "place_image":
      return `Bring in the picture at ${String(a.path)}`;
    case "import_svg":
      return `Bring in the design at ${String(a.path)} as layers`;
    case "find_icons":
      return `Search free icons online for "${String(a.query)}"`;
    case "place_icon":
      return `Place the icon ${String(a.icon)}`;
    case "find_fonts":
      return `Find these fonts online and add them: ${Array.isArray(a.families) ? a.families.join(", ") : ""}`;
    case "export_frame":
      return `Save ${nameOf(a.id)} as a picture at ${String(a.path)}`;
    case "picture_of_duet":
      return `Save a picture of the Duet window at ${String(a.path)}`;
    case "export_video":
      return `Make a video of ${nameOf(a.id)}${a.path ? ` at ${String(a.path)}` : ", in Documents, Duet, Exports"}`;
    case "place_video":
      return `Bring in the clip at ${String(a.path)}`;
    case "place_sound":
      return `Bring in the sound at ${String(a.path)}`;
    case "set_duration":
      return Number(a.seconds) > 0 ? `Make ${nameOf(a.id)} play for ${String(a.seconds)} seconds` : `Make ${nameOf(a.id)} a still design`;
    case "set_fps":
      return `Make ${nameOf(a.id)} ${String(a.fps)} frames a second`;
    case "nest_into_scene":
      return `Nest ${Array.isArray(a.ids) ? a.ids.length : 0} things into a scene`;
    case "set_work_area":
      return a.clear ? `Make all of ${nameOf(a.id)} the work area` : `Mark the work area of ${nameOf(a.id)}`;
    case "set_timing":
      return `Change when ${namesOf(a.ids)} ${Array.isArray(a.ids) && a.ids.length > 1 ? "show" : "shows"}`;
    case "cut_silences": {
      const r = Array.isArray(a.ranges) ? (a.ranges as { start: number; end: number }[]) : [];
      return `Cut ${r.length} ${r.length === 1 ? "pause" : "pauses"} (${Math.round(r.reduce((t, x) => t + x.end - x.start, 0) * 10) / 10} s) out of ${nameOf(a.id ?? a.sceneId)}`;
    }
    case "cut_words": {
      const r = Array.isArray(a.ranges) ? (a.ranges as { start: number; end: number }[]) : [];
      const said = typeof a.says === "string" && a.says ? `: "${a.says.length > 80 ? `${a.says.slice(0, 77)}…` : a.says}"` : "";
      return `Cut ${r.length === 1 ? "one bit" : `${r.length} bits`} of speech (${Math.round(r.reduce((t, x) => t + x.end - x.start, 0) * 10) / 10} s) out of ${nameOf(a.id ?? a.sceneId)}${said}`;
    }
    case "fix_words": {
      const f = Array.isArray(a.fixes) ? (a.fixes as { text: string }[]) : [];
      const gone = f.filter((x) => !x.text.trim()).length;
      return f.length - gone === 0 ? `Take ${gone === 1 ? "a word" : `${gone} words`} out of the words` : `Fix ${f.length === 1 ? `a word: ${f[0].text.trim()}` : `${f.length} bits of the words`}`;
    }
    case "set_speed":
      return `Play ${namesOf(a.ids)} at ${Math.round(Number(a.speed) * 100)}% speed`;
    case "set_entrance":
      return `${namesOf(a.ids)}: ${a.when === "out" ? "leave" : "arrive"} with ${String(a.kind)}`;
    case "set_transition":
      return a.kind === "cut" ? `Plain cut before ${namesOf(a.ids)}` : `${CUT_MOVE_NAMES[a.kind as CutMoveKind] ?? String(a.kind)} at the cut before ${namesOf(a.ids)}`;
    case "set_curve":
      return `Change how ${namesOf(a.ids)} speeds up and slows down`;
    case "animate":
      return `Change ${String(a.prop)} of ${nameOf(a.id)} over time`;
    case "change_volume_between":
      return `${Number(a.db) < 0 ? "Lower" : "Raise"} ${nameOf(a.id)} by ${Math.abs(Number(a.db))} dB from ${String(a.from)}s to ${String(a.to)}s`;
    case "trace_image":
      return `Trace ${nameOf(a.id)} into shapes`;
    case "make_mask":
      return `Show ${namesOf(a.ids)} only inside ${nameOf(a.maskId ?? a.shapeId)}`;
    case "set_props": {
      const p = (a.props ?? {}) as Record<string, unknown>;
      // a new outline is a long list of points: say what it is instead of spelling it out
      if ("nodes" in p || "d" in p) return `Redraw the shape of ${namesOf(a.ids)}`;
      // a shadow or a gradient is said by its name, not spelled out
      return `Change ${namesOf(a.ids)}: ${Object.entries(p).map(([k, v]) => (v && typeof v === "object" ? k : `${k} ${String(v)}`)).join(", ")}`;
    }
    case "duplicate_elements":
      return `Copy ${namesOf(a.ids)}`;
    case "flip_elements":
      return `Flip ${namesOf(a.ids)} ${a.axis === "y" ? "up and down" : "across"}`;
    case "move_elements":
      return `Move ${namesOf(a.ids)} by ${String(a.dx)}, ${String(a.dy)}`;
    case "resize_element":
      return `Resize ${nameOf(a.id)} to ${String(a.width)} by ${String(a.height)}`;
    case "reparent_elements":
      return `Move ${namesOf(a.ids)} ${a.parentId ? `into ${nameOf(a.parentId)}` : "out to the page"}`;
    case "delete_elements":
      return `Delete ${namesOf(a.ids)}`;
    case "add_board":
      return `Start a new board${a.name ? ` called ${String(a.name)}` : ""}`;
    case "open_board":
      return `Open the board ${boardName(a.id)}`;
    case "rename_board":
      return `Rename the board ${boardName(a.id)} to ${String(a.name)}`;
    case "move_to_board":
      return `Move ${namesOf(a.ids)} to the board ${boardName(a.board)}`;
    case "delete_board":
      return `Delete the board ${boardName(a.id)} and everything on it`;
    case "resolve_comment":
      return `Resolve the comment "${String(R.currentDoc().comments?.find((c) => c.id === a.id)?.text ?? "").slice(0, 40)}"`;
    case "add_comment":
      return `Comment: ${String(a.text).slice(0, 40)}`;
    case "apply_text_style":
      return a.styleId ? `Give ${namesOf(a.ids)} the text style ${R.currentDoc().styles?.[String(a.styleId)]?.name ?? ""}` : `Let ${namesOf(a.ids)} go its own way from its text style`;
    case "make_brand_kit":
      return "Make a brand kit from this design: its colours and fonts";
    case "change_brand_kit":
      return `Change the brand kit: ${designChanges(a)}`;
    case "make_design_system":
      return R.currentDoc().brand ? "Make a design system from this design: text styles, spacing, corners and UI components" : "Make a brand kit and a design system from this design: colours, fonts, text styles, spacing, corners and UI components";
    case "change_design_system":
      return `Change the design system: ${designChanges(a)}`;
    case "use_kit":
      return `Use the kit "${(a.kit as { name?: string } | undefined)?.name ?? ""}" in this project`;
    case "set_grade": {
      if (!a.grade) return `Reset the colour of ${namesOf(a.ids)}`;
      const g = a.grade as Record<string, unknown>;
      return `Change the colour of ${namesOf(a.ids)}: ${Object.entries(g).map(([k, v]) => (k === "look" ? (v ? "a look" : "no look") : `${k} ${String(v)}`)).join(", ")}`;
    }
    case "copy_grade":
      return `Give ${namesOf(a.ids)} the colour of ${nameOf(a.fromId)}`;
    case "load_look":
      return `Use the look ${String(a.path).split(/[\\/]/).pop()} on ${namesOf(a.ids)}`;
    default:
      return tool;
  }
}

/** Check the arguments and fill in anything that can be worked out. Returns an error message if it cannot be done. */
/** An AI often sends a layout with only some of the fields. Fill the rest in, so no number is left empty. */
/** A thing made with auto layout and no size given shrinks around its content, unless hug is set. */
export function fixLayouts(v: unknown, unsized = false): unknown {
  if (Array.isArray(v)) return v.map((x) => fixLayouts(x));
  if (!v || typeof v !== "object") return v;
  const me = v as Record<string, unknown>;
  // only something being made has a type; an update never starts hugging by itself
  const made = typeof me.type === "string";
  const noSize = made ? typeof me.width !== "number" || typeof me.height !== "number" : unsized;
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(me)) {
    if (k === "layout" && val && typeof val === "object" && !Array.isArray(val)) {
      const l = val as Record<string, unknown>;
      const d = defaultLayout();
      const num = (x: unknown, fallback: number) => (typeof x === "number" && Number.isFinite(x) ? x : fallback);
      out[k] = {
        dir: l.dir === "row" ? "row" : "column",
        gap: num(l.gap, d.gap),
        padX: num(l.padX, 0),
        padY: num(l.padY, 0),
        align: ["start", "center", "end", "stretch"].includes(String(l.align)) ? l.align : d.align,
        justify: ["start", "center", "end", "between"].includes(String(l.justify)) ? l.justify : d.justify,
        hug: l.hug === true || (l.hug === undefined && noSize),
      };
    } else out[k] = fixLayouts(val, k === "props" && noSize);
  }
  return out;
}

function prepare(tool: string, raw: Args, doc = R.currentDoc()): { args: Args } | { error: string } {
  const a = fixLayouts(raw) as Args;
  switch (tool) {
    case "apply_text_style": {
      const bad = missing(a.ids);
      if (bad.length) return { error: `No element with id: ${bad.join(", ")}.` };
      const notText = (a.ids as string[]).filter((i) => doc.elements[i]?.type !== "text");
      if (notText.length) return { error: `${notText.join(", ")} is not text.` };
      const want = String(a.style ?? "").trim();
      if (!want) return { args: { ids: a.ids, styleId: null } };
      const styles = doc.styles ?? {};
      const styleId = styles[want] ? want : Object.keys(styles).find((k) => styles[k].name.trim().toLowerCase() === want.toLowerCase());
      if (!styleId) return { error: `No text style called ${want}. The file has: ${Object.values(styles).map((st) => st.name).join(", ") || "none yet; make them with change_design_system"}.` };
      return { args: { ids: a.ids, styleId } };
    }
    case "resolve_comment": {
      const c = doc.comments?.find((x) => x.id === a.id);
      if (!c) return { error: `No comment with id ${String(a.id)}.` };
      if (c.resolved) return { error: "That comment is already resolved." };
      return { args: { id: a.id, reply: typeof a.reply === "string" ? a.reply : undefined } };
    }
    case "add_comment": {
      if (typeof a.x !== "number" || typeof a.y !== "number" || typeof a.text !== "string" || !a.text.trim()) return { error: "Give x and y as numbers, and the text." };
      const m = a.mark as { kind?: unknown; points?: unknown } | undefined;
      if (m !== undefined && (!["box", "arrow", "free"].includes(String(m?.kind)) || !Array.isArray(m?.points) || m.points.length < 4 || m.points.some((n) => typeof n !== "number"))) return { error: "A mark needs kind box, arrow or free, and at least 4 numbers in points." };
      // with a video open, the note belongs to the moment the playhead is on, like a designer's (#386)
      const clk = R.getState().clock;
      return { args: { x: a.x, y: a.y, text: a.text, by: "ai", ...(m ? { mark: m } : {}), ...(clk.scene ? { scene: clk.scene, t: clk.t } : {}) } };
    }
    case "create_element": {
      if (!["frame", "rect", "ellipse", "text", "path"].includes(String(a.type))) return { error: "type must be frame, rect, ellipse, text or path." };
      if (typeof a.x !== "number" || typeof a.y !== "number") return { error: "x and y must be numbers." };
      if (a.parentId != null && doc.elements[String(a.parentId)]?.type !== "frame") return { error: `parentId ${String(a.parentId)} is not a frame.` };
      const p: Record<string, unknown> = { ...((a.props as Record<string, unknown>) ?? {}) };
      if (a.type === "text") {
        const text = typeof p.text === "string" ? p.text : "Text";
        const size = typeof p.fontSize === "number" ? p.fontSize : 16;
        const m = measureText(text, size);
        p.text = text;
        p.fontSize = size;
        a.width = typeof a.width === "number" ? a.width : m.width + 2;
        a.height = typeof a.height === "number" ? a.height : m.height;
      } else if (a.type === "path") {
        try {
          // the outline is measured from x, y; the path's own box is fitted around it
          const shape = outlineFromData(a.d as string);
          a.x = a.x + shape.x;
          a.y = a.y + shape.y;
          a.width = typeof a.width === "number" ? a.width : shape.width;
          a.height = typeof a.height === "number" ? a.height : shape.height;
          p.nodes = shape.nodes;
          p.closed = shape.closed;
          // a filled shape has no line around it unless one is asked for
          if (shape.closed && !("stroke" in p)) p.stroke = null;
        } catch (e) {
          return { error: e instanceof Error ? e.message : String(e) };
        }
      } else {
        const holder = a.parentId != null ? doc.elements[String(a.parentId)] : undefined;
        // a frame made inside another one with no size given fits inside it, not a whole phone screen
        const room = holder ? { w: holder.width - 2 * (holder.layout?.padX ?? 0), h: holder.height - 2 * (holder.layout?.padY ?? 0) } : null;
        // the AI groups things in frames it never means to paint, so one inside another starts see-through
        if (a.type === "frame" && holder && !("fill" in p)) p.fill = "#ffffff00";
        const fallback = a.type === "frame" ? { w: Math.max(1, Math.min(360, room?.w ?? 360)), h: Math.max(1, Math.min(640, room?.h ?? 640)) } : { w: 120, h: 120 };
        a.width = typeof a.width === "number" ? a.width : fallback.w;
        a.height = typeof a.height === "number" ? a.height : fallback.h;
      }
      if ("rotation" in p && (typeof p.rotation !== "number" || a.type === "frame")) return { error: a.type === "frame" ? "A frame cannot be turned." : "rotation must be a number of degrees." };
      delete a.d;
      a.props = p;
      a.id = newId(String(a.type));
      // the AI means the order it lists things in, so words made side by side do not swap places
      a.keepOrder = true;
      return { args: a };
    }
    case "create_elements": {
      // a suggestion that was already checked comes back through here when the designer taps Apply
      if (Array.isArray(a.items)) return { args: a };
      const made: Args[] = [];
      let work = doc;
      const walk = (list: unknown, parentId: unknown, depth: number): string | null => {
        if (!Array.isArray(list)) return "elements must be a list.";
        if (depth > 12) return "Elements are nested too deeply.";
        for (const raw of list) {
          if (!raw || typeof raw !== "object") return "Each element must be an object.";
          const { children, ...rest } = raw as Args;
          const lifted = liftProps(rest);
          if ("error" in lifted) return `Element ${made.length + 1}: ${lifted.error}`;
          const own = lifted.el;
          // inside a frame, nesting says where a thing goes: a parentId an agent made up there is ignored
          const one = prepare("create_element", { ...own, parentId: (depth === 0 ? own.parentId : null) ?? parentId ?? null }, work);
          if ("error" in one) return `Element ${made.length + 1} (${String(own.type)}): ${one.error}`;
          made.push(one.args);
          work = runCommand(work, "create_element", one.args as never);
          if (children != null) {
            if (own.type !== "frame") return `Element ${made.length} (${String(own.type)}): only a frame can have children.`;
            const bad = walk(children, one.args.id, depth + 1);
            if (bad) return bad;
          }
        }
        return null;
      };
      if (a.parentId != null && doc.elements[String(a.parentId)]?.type !== "frame") return { error: `parentId ${String(a.parentId)} is not a frame.` };
      const bad = walk(a.elements, a.parentId, 0);
      if (bad) return { error: bad + BATCH_USAGE };
      if (!made.length) return { error: "elements is empty." + BATCH_USAGE };
      return { args: { items: made } };
    }
    case "place_image": {
      const path = typeof a.path === "string" ? a.path.trim() : "";
      if (!path) return { error: "path must be the full path to a picture file." };
      if (!/^(~[\\/]|[\\/]|[a-zA-Z]:[\\/])/.test(path)) return { error: "Give the full path to the file, starting from the top folder or from ~ for the home folder." };
      if (!mimeFor(path)) return { error: "That is not a picture Duet can use. It takes PNG, JPG, GIF, WebP and SVG files." };
      if (typeof a.x !== "number" || typeof a.y !== "number") return { error: "x and y must be numbers." };
      for (const k of ["width", "height"]) if (a[k] != null && !(typeof a[k] === "number" && (a[k] as number) > 0)) return { error: `${k} must be a number above 0.` };
      if (a.parentId != null && doc.elements[String(a.parentId)]?.type !== "frame") return { error: `parentId ${String(a.parentId)} is not a frame.` };
      a.path = path;
      a.parentId = a.parentId ?? null;
      a.id = newId("image");
      return { args: a };
    }
    case "import_svg": {
      const path = typeof a.path === "string" ? a.path.trim() : "";
      if (!path) return { error: "path must be the full path to an SVG file." };
      if (!/^(~[\\/]|[\\/]|[a-zA-Z]:[\\/])/.test(path)) return { error: "Give the full path to the file, starting from the top folder or from ~ for the home folder." };
      if (!/\.svg$/i.test(path)) return { error: "That is not an SVG file. For other pictures use place_image." };
      if (typeof a.x !== "number" || typeof a.y !== "number") return { error: "x and y must be numbers." };
      if (a.parentId != null && doc.elements[String(a.parentId)]?.type !== "frame") return { error: `parentId ${String(a.parentId)} is not a frame.` };
      a.path = path;
      a.parentId = a.parentId ?? null;
      return { args: a };
    }
    case "find_icons": {
      const query = typeof a.query === "string" ? a.query.trim() : "";
      if (!query) return { error: "query must be a word to search for, such as home." };
      if (query.length > 60) return { error: "Search for one or two words." };
      return { args: a };
    }
    case "place_icon": {
      if (typeof a.icon !== "string" || !parseIcon(a.icon)) return { error: `icon must be a name from find_icons, like lucide:house. Only these sets are offered: ${Object.keys(ICON_SETS).join(", ")}.` };
      if (typeof a.x !== "number" || typeof a.y !== "number") return { error: "x and y must be numbers." };
      if (a.size !== undefined && !(Number(a.size) >= 8 && Number(a.size) <= 1024)) return { error: "size must be a number of pixels between 8 and 1024." };
      if (a.color !== undefined && !/^#[0-9a-f]{6}$/i.test(String(a.color))) return { error: "color must look like #1a2b3c." };
      if (a.parentId != null && doc.elements[String(a.parentId)]?.type !== "frame") return { error: `parentId ${String(a.parentId)} is not a frame.` };
      a.parentId = a.parentId ?? null;
      return { args: a };
    }
    case "find_fonts": {
      const families = Array.isArray(a.families) ? a.families.filter((f): f is string => typeof f === "string" && f.trim() !== "").map((f) => f.trim()) : [];
      if (!families.length) return { error: "families must be a list of font names." };
      if (families.length > 20) return { error: "Ask for at most 20 fonts at a time." };
      a.families = families;
      return { args: a };
    }
    case "export_video": {
      const el = typeof a.id === "string" ? doc.elements[a.id] : undefined;
      if (!el) return { error: `No element with id: ${String(a.id)}. Use get_document to see the ids.` };
      if (!el.duration) return { error: `${el.name} has no length, so there is no video to make. Give it one with set_duration first.` };
      const ext = a.master === true ? "mov" : "mp4";
      if (a.path !== undefined && (typeof a.path !== "string" || !new RegExp(`\\.${ext}$`, "i").test(a.path.trim()))) return { error: `path must be a full file path that ends in .${ext}.` };
      if (a.fps !== undefined && !(FPS_CHOICES as readonly number[]).includes(Number(a.fps))) return { error: "fps must be 24, 25, 30 or 60." };
      if (a.size !== undefined && !(Number(a.size) >= 16 && Number(a.size) <= 8192)) return { error: "size must be a number of pixels between 16 and 8192." };
      if (a.quality !== undefined && !["best", "good", "small"].includes(String(a.quality))) return { error: "quality must be best, good or small." };
      return { args: a };
    }
    case "picture_of_duet": {
      if (typeof a.path !== "string" || !a.path.toLowerCase().endsWith(".png")) return { error: "path must be the full path of a new .png file." };
      if (a.space !== undefined && !["design", "video", "photo", "chat"].includes(String(a.space))) return { error: "space must be design, video, photo or chat." };
      if (a.panel !== undefined && !["properties", "colour"].includes(String(a.panel))) return { error: "panel must be properties or colour." };
      if (a.select !== undefined && (!Array.isArray(a.select) || a.select.some((id) => !doc.elements[String(id)]))) return { error: "select must be a list of ids from get_document." };
      if (a.clean !== undefined && typeof a.clean !== "boolean") return { error: "clean must be true or false." };
      if (a.page !== undefined && !["home", "store", "recipes", "export"].includes(String(a.page))) return { error: "page must be home, store, recipes or export." };
      return { args: a };
    }
    case "export_frame": {
      const el = typeof a.id === "string" ? doc.elements[a.id] : undefined;
      if (!el) return { error: `No element with id: ${String(a.id)}. Use get_document to see the ids.` };
      const ask = checkExport(a.path, a.scale, el.width, el.height);
      if ("error" in ask) return ask;
      a.path = ask.path;
      a.scale = ask.scale;
      return { args: a };
    }
    case "create_instance": {
      const main = typeof a.componentId === "string" ? doc.elements[a.componentId] : undefined;
      if (!main || !main.component) return { error: `${String(a.componentId)} is not a component. get_context lists the components.` };
      if (typeof a.x !== "number" || typeof a.y !== "number") return { error: "x and y must be numbers." };
      if (a.parentId != null && doc.elements[String(a.parentId)]?.type !== "frame") return { error: `parentId ${String(a.parentId)} is not a frame.` };
      a.parentId = a.parentId ?? null;
      a.id = newId("instance");
      return { args: a };
    }
    case "set_props": {
      const bad = missing(a.ids);
      if (bad.length) return { error: `No element with id: ${bad.join(", ")}. Use get_document to see the ids.` };
      if (!a.props || typeof a.props !== "object") return { error: "props must be an object." };
      const p: Record<string, unknown> = { ...(a.props as Record<string, unknown>) };
      for (const forbidden of ["id", "type", "parentId", "childIds", "componentId", "overrides"]) delete p[forbidden];
      if ("speed" in p) return { error: "set_props cannot change speed. Use set_speed, which also makes the clip shorter or longer to match." };
      const list = a.ids as string[];
      if ("component" in p) {
        if (p.component !== true) return { error: "component can only be set to true. To stop something being a component, ask the designer." };
        const not = list.filter((i) => doc.elements[i].type === "instance" || i.includes("::"));
        if (not.length) return { error: `${namesOf(not)} is a copy of a component, so it cannot be made into one.` };
      }
      for (const k of ["volume", "fadeIn", "fadeOut"]) {
        if (!(k in p)) continue;
        if (typeof p[k] !== "number" || (p[k] as number) < 0 || (k === "volume" && (p[k] as number) > 1)) return { error: k === "volume" ? "volume must be a number from 0 to 1." : `${k} must be a number of seconds, 0 or more.` };
        const no = list.filter((i) => !hasSound(doc, doc.elements[i]));
        if (no.length) return { error: `${namesOf(no)} has no sound. ${k} is for clips, sounds and nested scenes with sound.` };
      }
      if ("muted" in p) {
        if (typeof p.muted !== "boolean") return { error: "muted must be true or false." };
        const no = list.filter((i) => !hasSound(doc, doc.elements[i]));
        if (no.length) return { error: `${namesOf(no)} has no sound. muted is for clips, sounds and nested scenes with sound.` };
      }
      if ("rotation" in p) {
        if (typeof p.rotation !== "number") return { error: "rotation must be a number of degrees." };
        const fixed = list.filter((i) => !canTurn(doc, i));
        if (fixed.length) return { error: `${namesOf(fixed)} cannot be turned. Frames and copies of components stay upright. Turn the things inside instead.` };
      }
      if ("anchorX" in p || "anchorY" in p) {
        if (["anchorX", "anchorY"].some((k) => k in p && (typeof p[k] !== "number" || !Number.isFinite(p[k] as number)))) return { error: "anchorX and anchorY must be numbers, 0 to 1 inside the thing's own box." };
        const fixed = list.filter((i) => !hasAnchor(doc, i));
        if (fixed.length) return { error: `${namesOf(fixed)} has no anchor point of its own. Groups and frames turn around their middle.` };
      }
      if ("scaleX" in p || "scaleY" in p) {
        if (["scaleX", "scaleY"].some((k) => k in p && (typeof p[k] !== "number" || !Number.isFinite(p[k] as number)))) return { error: "scaleX and scaleY must be numbers, in percent: 100 is as it is." };
        const fixed = list.filter((i) => !hasAnchor(doc, i));
        if (fixed.length) return { error: `${namesOf(fixed)} cannot be scaled yet. Groups, frames and copies of components keep their scale; change their size, or scale the things inside.` };
      }
      if ("d" in p) {
        if (list.length !== 1 || doc.elements[list[0]].type !== "path") return { error: "d redraws one path at a time. Give the id of one path." };
        try {
          const { closed, ...shape } = outlineFromData(p.d as string);
          delete p.d;
          Object.assign(p, shape, { closed });
        } catch (e) {
          return { error: e instanceof Error ? e.message : String(e) };
        }
      }
      // text that changes size should resize to fit, unless the agent said otherwise
      if (list.length === 1 && doc.elements[list[0]].type === "text" && ("text" in p || "fontSize" in p) && !("width" in p)) {
        const el = doc.elements[list[0]];
        const m = measureText(String(p.text ?? el.text), Number(p.fontSize ?? el.fontSize));
        p.width = m.width + 2;
        p.height = m.height;
      }
      a.props = p;
      return { args: a };
    }
    case "set_grade":
    case "copy_grade":
    case "load_look": {
      const bad = missing(a.ids);
      if (bad.length) return { error: `No element with id: ${bad.join(", ")}.` };
      const list = a.ids as string[];
      const plain = list.filter((i) => !canGrade(doc.elements[i]));
      if (plain.length) return { error: `${namesOf(plain)} is not a picture or a clip. Only pictures and clips have colour to change. A shape's colour is its fill, set with set_props.` };
      if (tool === "copy_grade") {
        const from = typeof a.fromId === "string" ? doc.elements[a.fromId] : undefined;
        if (!from || !canGrade(from)) return { error: `${String(a.fromId)} is not a picture or a clip to copy from.` };
        return { args: { ids: list, grade: from.grade ? { ...from.grade } : null, label: `Copy the colour of ${from.name}` } };
      }
      if (tool === "load_look") {
        const path = typeof a.path === "string" ? a.path.trim() : "";
        if (!/^(~[\\/]|[\\/]|[a-zA-Z]:[\\/])/.test(path) || !/\.cube$/i.test(path)) return { error: "Give the full path to a .cube file, starting from the top folder or from ~." };
        if (a.amount != null && !(typeof a.amount === "number" && a.amount >= 0 && a.amount <= 1)) return { error: "amount must be a number from 0 to 1." };
        return { args: { ids: list, path, amount: typeof a.amount === "number" ? a.amount : 1 } };
      }
      if (a.reset === true) return { args: { ids: list, grade: null } };
      if (!a.grade || typeof a.grade !== "object") return { error: "Give grade, the controls to change, or reset true." };
      // every control the Colour panel has, curves included, on a clip as on a picture (#465)
      const known = new Set<string>([...GRADE_CONTROLS.map((c) => c.key), "look", "curves"]);
      const g = a.grade as Record<string, unknown>;
      const unknown = Object.keys(g).filter((k) => !known.has(k));
      if (unknown.length) return { error: `I do not know ${unknown.join(", ")}. The controls are: ${GRADE_CONTROLS.map((c) => c.key).join(", ")}, and curves.` };
      if ("curves" in g) {
        const curves = g.curves;
        if (!curves || typeof curves !== "object" || Array.isArray(curves)) return { error: `curves is an object of point lists, such as {"light": [[0, 0.04], [0.5, 0.55], [1, 1]]}.` };
        const odd = Object.keys(curves).filter((k) => !(CURVE_KEYS as readonly string[]).includes(k));
        if (odd.length) return { error: `There is no curve called ${odd.join(", ")}. The curves are: ${CURVE_KEYS.join(", ")}.` };
        for (const [k, pts] of Object.entries(curves as Record<string, unknown>)) {
          const ok = Array.isArray(pts) && pts.every((p) => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === "number" && n >= 0 && n <= 1));
          if (!ok) return { error: `${k} must be a list of points [x, y], each number from 0 to 1. An empty list takes the curve away.` };
        }
      }
      for (const c of GRADE_CONTROLS) {
        if (!(c.key in g)) continue;
        const v = g[c.key];
        if (typeof v !== "number" || !Number.isFinite(v)) return { error: `${c.key} must be a number.` };
        if (v < c.min || v > c.max) return { error: `${c.key} goes from ${c.min} to ${c.max}.` };
      }
      if ("look" in g && g.look !== "") return { error: "To use a look, call load_look with the path to the .cube file. Send look as an empty text only to remove it." };
      return { args: { ids: list, grade: g } };
    }
    case "trace_image": {
      const el = typeof a.id === "string" ? doc.elements[a.id] : undefined;
      if (!el) return { error: `No element with id: ${String(a.id)}.` };
      if (el.type !== "image") return { error: `${el.name} is not a picture. Only pictures can be traced.` };
      return { args: { id: el.id } };
    }
    case "make_mask": {
      const shape = typeof a.shapeId === "string" ? doc.elements[a.shapeId] : undefined;
      if (!shape) return { error: `No element with id: ${String(a.shapeId)}.` };
      if (!canMask(shape)) return { error: `${shape.name} cannot be a mask. Use a rectangle, an ellipse or a closed path.` };
      const bad = missing(a.ids);
      if (bad.length) return { error: `No element with id: ${bad.join(", ")}.` };
      const list = (a.ids as string[]).filter((i) => i !== shape.id);
      if (list.length === 0) return { error: "Give at least one thing to show inside the shape." };
      const apart = list.filter((i) => (doc.elements[i].parentId ?? null) !== (shape.parentId ?? null));
      if (apart.length) return { error: `${namesOf(apart)} must be in the same frame as ${shape.name} first. Use reparent_elements.` };
      return { args: { maskId: shape.id, ids: list, groupId: newId("group") } };
    }
    case "set_duration": {
      const el = typeof a.id === "string" ? doc.elements[a.id] : undefined;
      if (!el) return { error: `No element with id: ${String(a.id)}.` };
      if (el.type !== "frame" || el.parentId) return { error: `${el.name} is not a frame on the page. Only a frame on the page can play.` };
      if (typeof a.seconds !== "number" || a.seconds < 0) return { error: "seconds must be a number, 0 or more." };
      if (el.followsFootage && a.seconds > 0) return { error: `${el.name} is being edited as a video, so it is always as long as its footage (now ${el.duration}s). Trim, move or delete clips to change its length, or use set_work_area to export only part of it.` };
      return { args: a };
    }
    case "set_fps": {
      const el = typeof a.id === "string" ? doc.elements[a.id] : undefined;
      if (!el || el.type !== "frame" || el.parentId || !(el.duration > 0)) return { error: `${String(a.id)} is not a frame that plays. Make it play with set_duration first.` };
      if (!(FPS_CHOICES as readonly number[]).includes(Number(a.fps))) return { error: "fps must be 24, 25, 30 or 60." };
      return { args: { id: el.id, fps: Number(a.fps) } };
    }
    case "nest_into_scene": {
      const bad = missing(a.ids);
      if (bad.length) return { error: `No element with id: ${bad.join(", ")}.` };
      if (!canNest(doc, a.ids as string[]))
        return { error: "Give things that sit straight inside one frame that plays, side by side (not inside a group or a copy)." };
      return { args: { ids: a.ids, sceneId: newId("frame"), rowId: newId("instance"), ...(typeof a.name === "string" && a.name.trim() ? { name: a.name.trim() } : {}) } };
    }
    case "set_work_area": {
      const el = typeof a.id === "string" ? doc.elements[a.id] : undefined;
      if (!el || el.type !== "frame" || !(el.duration > 0)) return { error: `${String(a.id)} is not a frame that plays.` };
      if (a.clear === true) return { args: { id: a.id, clear: true } };
      for (const k of ["start", "end"]) if (a[k] != null && !(typeof a[k] === "number" && (a[k] as number) >= 0)) return { error: `${k} must be a number, 0 or more.` };
      if (a.start == null && a.end == null) return { error: "Give start, end, or clear." };
      return { args: a };
    }
    case "set_timing":
    case "set_entrance": {
      const bad = missing(a.ids);
      if (bad.length) return { error: `No element with id: ${bad.join(", ")}.` };
      const still = (a.ids as string[]).filter((i) => !sceneOf(doc, i) || sceneOf(doc, i)?.id === i);
      if (still.length) return { error: `${namesOf(still)} must be inside a frame that plays. Use set_duration on the frame first.` };
      if (tool === "set_timing") {
        for (const k of ["start", "end", "clipFrom"]) if (a[k] != null && !(typeof a[k] === "number" && (a[k] as number) >= 0)) return { error: `${k} must be a number, 0 or more.` };
        if (a.start == null && a.end == null && a.clipFrom == null) return { error: "Give start, end or clipFrom." };
      } else {
        if (a.when !== "in" && a.when !== "out") return { error: "when must be in or out." };
        if (!(ENTRANCES as readonly string[]).includes(String(a.kind))) return { error: `kind must be one of: ${ENTRANCES.join(", ")}.` };
      }
      return { args: a };
    }
    case "set_transition": {
      const bad = missing(a.ids);
      if (bad.length) return { error: `No element with id: ${bad.join(", ")}.` };
      if (a.kind !== "cut" && !(CUT_MOVES as readonly string[]).includes(String(a.kind))) return { error: `kind must be cut or one of: ${CUT_MOVES.join(", ")}.` };
      if (a.seconds != null && !(typeof a.seconds === "number" && a.seconds > 0)) return { error: "seconds must be a number above 0." };
      const none = (a.ids as string[]).filter((i) => {
        const el = doc.elements[i];
        const scene = sceneOf(doc, i);
        return !el || !scene || !clipBefore(doc, el, scene);
      });
      if (none.length) return { error: `${namesOf(none)} has no cut before it: no clip on the same track ends where it starts.` };
      return { args: a };
    }
    case "cut_silences":
    case "cut_words": {
      const el = typeof a.id === "string" ? doc.elements[a.id] : undefined;
      if (!el || el.type !== "frame" || !(el.duration > 0)) return { error: `${String(a.id)} is not a frame that plays.` };
      const ranges = Array.isArray(a.ranges) ? (a.ranges as { start: unknown; end: unknown }[]) : [];
      if (!ranges.length || ranges.some((r) => typeof r?.start !== "number" || typeof r?.end !== "number" || r.end <= r.start)) return { error: tool === "cut_words" ? "No words to cut." : "No pauses to cut." };
      return { args: tool === "cut_words" ? { id: el.id, ranges, says: typeof a.says === "string" ? a.says : "" } : { id: el.id, ranges } };
    }
    case "fix_words": {
      const fixes = Array.isArray(a.fixes) ? (a.fixes as { src: unknown; s: unknown; e: unknown; text: unknown }[]) : [];
      if (!fixes.length || fixes.some((f) => typeof f?.src !== "string" || typeof f.s !== "number" || typeof f.e !== "number" || typeof f.text !== "string")) return { error: "No words to fix." };
      return { args: { fixes } };
    }
    case "set_speed": {
      const bad = missing(a.ids);
      if (bad.length) return { error: `No element with id: ${bad.join(", ")}.` };
      const speed = a.speed;
      if (typeof speed !== "number" || !(speed >= SPEEDS.min && speed <= SPEEDS.max)) return { error: `speed must be a number from ${SPEEDS.min} to ${SPEEDS.max}. 1 is normal.` };
      const list = a.ids as string[];
      const no = list.filter((i) => !playsFile(doc.elements[i]));
      if (no.length) return { error: `${namesOf(no)} is not a video clip or a sound. Only those have a speed.` };
      const still = list.filter((i) => !sceneOf(doc, i) || sceneOf(doc, i)?.id === i);
      if (still.length) return { error: `${namesOf(still)} must be inside a frame that plays.` };
      return { args: { ids: list, speed } };
    }
    case "set_curve": {
      const bad = missing(a.ids);
      if (bad.length) return { error: `No element with id: ${bad.join(", ")}.` };
      const props = Array.isArray(a.props) ? a.props.map(String) : [];
      if (!props.length || props.some((p) => !(MOVING as readonly string[]).includes(p))) return { error: `props must be a list of: ${MOVING.join(", ")}.` };
      if (typeof a.t !== "number") return { error: "t must be a number of seconds." };
      const shape = a.shape;
      const ok = typeof shape === "string" ? ["steady", "gentle", "snappy", "bouncy"].includes(shape) : Array.isArray(shape) && shape.length === 4 && shape.every((n) => typeof n === "number");
      if (!ok) return { error: "shape must be steady, gentle, snappy, bouncy, or four numbers." };
      return { args: a };
    }
    case "change_volume_between": {
      const el = typeof a.id === "string" ? doc.elements[a.id] : undefined;
      if (!el) return { error: `No element with id: ${String(a.id)}.` };
      if (!hasSound(doc, el)) return { error: `${el.name} has no sound. Give a clip, a sound or a nested scene with sound.` };
      const scene = sceneOf(doc, el.id);
      if (!scene || scene.id === el.id) return { error: `${el.name} must be inside a frame that plays.` };
      for (const k of ["from", "to", "db"]) if (typeof a[k] !== "number" || !Number.isFinite(a[k])) return { error: `${k} must be a number.` };
      if (Math.abs((a.to as number) - (a.from as number)) < 0.05) return { error: "from and to must be at least a twentieth of a second apart." };
      return { args: { id: el.id, prop: "volume", keys: dipKeys(el, scene, a.from as number, a.to as number, a.db as number), from: a.from, to: a.to, db: a.db } };
    }
    case "animate": {
      if (missing([a.id]).length) return { error: `No element with id: ${String(a.id)}.` };
      const scene = sceneOf(doc, String(a.id));
      if (!scene || scene.id === a.id) return { error: `${nameOf(a.id)} must be inside a frame that plays. Use set_duration on the frame first.` };
      if (!(MOVING as readonly string[]).includes(String(a.prop))) return { error: `prop must be one of: ${MOVING.join(", ")}.` };
      if (!Array.isArray(a.keys)) return { error: "keys must be a list of moments, each with t and v." };
      for (const k of a.keys as Record<string, unknown>[]) {
        if (typeof k?.t !== "number" || typeof k?.v !== "number") return { error: "Each moment needs t and v as numbers." };
        if (k.ease != null && !["linear", "in", "out", "in-out"].includes(String(k.ease))) return { error: "ease must be linear, in, out or in-out." };
      }
      return { args: a };
    }
    case "place_sound": {
      const path = typeof a.path === "string" ? a.path.trim() : "";
      if (!/^(~[\\/]|[\\/]|[a-zA-Z]:[\\/])/.test(path)) return { error: "Give the full path to the file, starting from the top folder or from ~ for the home folder." };
      if (!/\.(mp3|wav|m4a|aac|aiff?|ogg|flac)$/i.test(path)) return { error: "That is not a sound Duet can use. It takes MP3, WAV, M4A, AAC, AIFF, OGG and FLAC files." };
      const scene = doc.elements[String(a.parentId)];
      if (!scene || scene.type !== "frame" || scene.parentId || !(scene.duration > 0)) return { error: "parentId must be a frame that plays. Use set_duration on a frame on the page first." };
      if (a.start != null && typeof a.start !== "number") return { error: "start must be a number." };
      if (a.volume != null && !(typeof a.volume === "number" && a.volume >= 0 && a.volume <= 1)) return { error: "volume must be a number from 0 to 1." };
      a.path = path;
      a.id = newId("sound");
      return { args: a };
    }
    case "place_video": {
      const path = typeof a.path === "string" ? a.path.trim() : "";
      if (!/^(~[\\/]|[\\/]|[a-zA-Z]:[\\/])/.test(path)) return { error: "Give the full path to the file, starting from the top folder or from ~ for the home folder." };
      if (!/\.(mp4|mov|m4v|webm)$/i.test(path)) return { error: "That is not a video Duet can use. It takes MP4, MOV, M4V and WebM files." };
      const scene = doc.elements[String(a.parentId)];
      if (!scene || scene.type !== "frame" || scene.parentId || !(scene.duration > 0)) return { error: "parentId must be a frame that plays. Use set_duration on a frame on the page first." };
      for (const k of ["start", "x", "y"]) if (a[k] != null && typeof a[k] !== "number") return { error: `${k} must be a number.` };
      for (const k of ["width", "height"]) if (a[k] != null && !(typeof a[k] === "number" && (a[k] as number) > 0)) return { error: `${k} must be a number above 0.` };
      a.path = path;
      a.id = newId("video");
      return { args: a };
    }
    case "duplicate_elements": {
      const bad = missing(a.ids);
      if (bad.length) return { error: `No element with id: ${bad.join(", ")}.` };
      if (a.parentId != null && doc.elements[String(a.parentId)]?.type !== "frame") return { error: `parentId ${String(a.parentId)} is not a frame.` };
      for (const k of ["dx", "dy"]) if (a[k] != null && typeof a[k] !== "number") return { error: `${k} must be a number.` };
      const parents = new Set((a.ids as string[]).map((i) => doc.elements[i].parentId ?? null));
      if (parents.size > 1 && a.parentId == null) return { error: "These things sit in different frames. Copy them one frame at a time, or give parentId." };
      return { args: a };
    }
    case "move_elements": {
      const bad = missing(a.ids);
      if (bad.length) return { error: `No element with id: ${bad.join(", ")}.` };
      if (typeof a.dx !== "number" || typeof a.dy !== "number") return { error: "dx and dy must be numbers." };
      return { args: a };
    }
    case "resize_element": {
      if (missing([a.id]).length) return { error: `No element with id: ${String(a.id)}.` };
      for (const k of ["x", "y", "width", "height"]) if (typeof a[k] !== "number") return { error: `${k} must be a number.` };
      return { args: a };
    }
    case "reparent_elements": {
      const bad = missing(a.ids);
      if (bad.length) return { error: `No element with id: ${bad.join(", ")}.` };
      if (a.parentId != null && doc.elements[String(a.parentId)]?.type !== "frame") return { error: `parentId ${String(a.parentId)} is not a frame.` };
      a.parentId = a.parentId ?? null;
      // the AI means the place it asks for, or the end of the list
      a.keepOrder = true;
      return { args: a };
    }
    case "delete_elements": {
      const bad = missing(a.ids);
      if (bad.length) return { error: `No element with id: ${bad.join(", ")}.` };
      return { args: a };
    }
    case "flip_elements": {
      const bad = missing(a.ids);
      if (bad.length) return { error: `No element with id: ${bad.join(", ")}.` };
      if (a.axis !== "x" && a.axis !== "y") return { error: "axis must be x (across) or y (up and down)." };
      return { args: { ids: a.ids, axis: a.axis } };
    }
    case "add_board":
      return { args: { id: newId("board"), ...(typeof a.name === "string" && a.name.trim() ? { name: a.name.trim() } : {}) } };
    case "open_board":
    case "rename_board":
    case "delete_board": {
      const boards = boardsOf(doc);
      if (!boards.some((b) => b.id === a.id)) return { error: `No board with id ${String(a.id)}. get_context lists them.` };
      if (tool === "rename_board" && (typeof a.name !== "string" || !a.name.trim())) return { error: "Give the new name." };
      if (tool === "delete_board" && boards.length <= 1) return { error: "This is the only board, so it cannot be deleted." };
      return { args: a };
    }
    case "move_to_board": {
      const bad = missing(a.ids);
      if (bad.length) return { error: `No element with id: ${bad.join(", ")}.` };
      const here = onOpenBoard(doc);
      const away = (a.ids as string[]).filter((i) => !here.has(i));
      if (away.length) return { error: `${away.join(", ")} is not on the open board. Open its board first.` };
      if (!boardsOf(doc).some((b) => b.id === a.board)) return { error: `No board with id ${String(a.board)}. get_context lists them.` };
      if (a.board === openBoard(doc)) return { error: "They are on that board already." };
      return { args: a };
    }
    default:
      return { error: `Unknown tool ${tool}.` };
  }
}

// ---- each AI works in its own project, whichever one is on screen ----

/** The project each AI works in, by the key it goes by (homeKey), and when it last did something there. */
const homes = new Map<string, { file: string | null; at: number; thread?: string; chosen?: boolean; outside?: boolean }>();

/** The project an AI works in from now on, and the task it works for, if any. Duet's chat sets it when it starts its AI. */
export function bindAi(by: string, file: string | null, thread?: string) {
  homes.set(by, { file, at: Date.now(), ...(thread ? { thread } : {}) });
}

/** The projects an AI from outside is at work in right now, for the sign on their tabs. */
export function outsideHomes(): string[] {
  const now = Date.now();
  return [...homes.values()].filter((h) => h.outside && h.file && now - h.at < 60_000).map((h) => h.file as string);
}

// ---- each AI from outside finds its project again after Duet restarts (#491) ----

const NOTES_KEY = "duet:ai-homes";
function loadNotes(): HomeNote[] {
  try {
    const notes = JSON.parse(kept().getItem(NOTES_KEY) ?? "[]");
    return Array.isArray(notes) ? notes : [];
  } catch {
    return [];
  }
}
function saveNotes(notes: HomeNote[]) {
  try {
    kept().setItem(NOTES_KEY, JSON.stringify(notes));
  } catch {
    /* private mode: not kept */
  }
}

/** After a restart Duet has forgotten where this AI worked: find its note and open that project quietly. An error to say when the project is gone. */
async function comeBack(key: string, by: string | undefined, seat: Seat): Promise<string | null> {
  if (!by || !isOutside(by) || homes.has(key)) return null;
  const note = findNote(loadNotes(), by, seat, Date.now());
  if (!note) return null;
  if (!(await openInBackground(note.file))) {
    saveNotes(dropNote(loadNotes(), note));
    return `Duet was restarted, and the project you were working in, "${baseName(note.file)}", could not be opened: it may have been moved or deleted. Nothing was changed. Choose a project with work_in_project, or ask the designer.`;
  }
  homes.set(key, { file: note.file, at: Date.now(), outside: true, ...(note.chosen ? { chosen: true } : {}) });
  return null;
}

/** Write down where this AI from outside works, so a restart does not lose it. */
function keepHome(key: string, by: string | undefined, seat: Seat) {
  const home = homes.get(key);
  if (!by || !isOutside(by) || !home?.file) return;
  saveNotes(keepNote(loadNotes(), { by, ...seat, file: home.file, at: home.at, ...(home.chosen ? { chosen: true } : {}) }));
}

/** The project this AI works in. Null when it was closed while the AI was at work. */
function roomOf(by?: string, thread?: string, key = by): Room | null {
  // an AI at work on a task says so, and works in that task's project
  const task = taskOf(thread);
  if (task) {
    T = task.key;
    // the project on show may have no file yet, so it is found by its conversation, not its file
    return task.project === conversationProject() ? liveRoom : roomFor(task.project || null);
  }
  const busy = getChat().busy;
  // Duet's own chat: the AI works in the project of the conversation it was started from
  if (by && !isOutside(by) && busy !== null) return busy === conversationProject() ? liveRoom : roomFor(busy || null);
  if (!by || !key) return liveRoom;
  const now = Date.now();
  const outside = isOutside(by);
  const home = homes.get(key);
  // a project the AI chose itself is kept until it chooses another, however long it is quiet
  if (home?.chosen) {
    home.at = now;
    return roomFor(home.file);
  }
  if (!home || now - home.at > HOME_KEPT_MS) {
    homes.set(key, { file: liveRoom.file, at: now, outside });
    return liveRoom;
  }
  home.at = now;
  if (home.thread && taskOf(home.thread)) T = home.thread;
  const room = roomFor(home.file);
  if (room) return room;
  // The project it started in is gone: closed, or saved for the first time under a new name.
  // It never chose one itself, so it follows the project on screen instead of stopping.
  homes.set(key, { file: liveRoom.file, at: now, outside });
  return liveRoom;
}

/** The open projects, the one on screen first, by the name on their tab. */
function openProjects(): { file: string; name: string }[] {
  const on = liveRoom.file;
  const files = [...(on ? [on] : []), ...parkedFiles().filter((f) => f !== on)];
  return files.map((file) => ({ file, name: tabName(file) }));
}

/** An AI from outside chooses the project it works in, and keeps it whichever tab is on screen. A file given by its path opens off screen first. */
async function workInProject(raw: unknown, by?: string, key = by): Promise<ToolResult> {
  let open = openProjects();
  const list = () => open.map((p) => `- ${p.name}${p.file === liveRoom.file ? " (on screen)" : ""}`).join("\n");
  const name = raw && typeof raw === "object" ? (raw as Args).name : undefined;
  if (typeof name !== "string" || !name.trim()) return { text: open.length ? `The open projects:\n${list()}` : "No project with a file is open." };
  if (!by || !isOutside(by)) return fail("Only an AI connected from outside Duet's chat chooses its project. Duet's chat works in the project it was started from.");
  let found: { file: string; name: string } | undefined;
  if (/[\\/]/.test(name) || name.trim().startsWith("~")) {
    let path = await fullPath(name.trim());
    if (!/\.duet$/i.test(path)) path += ".duet";
    if (!(await openInBackground(path))) return fail(`${path} could not be opened. Is the path right, and is it a Duet file?`);
    open = openProjects();
    found = open.find((p) => p.file === path);
  } else {
    const want = name.trim().toLowerCase().replace(/\.duet$/, "");
    const named = <P extends { name: string }>(ps: P[]) => ps.find((p) => p.name.toLowerCase() === want) ?? ps.find((p) => p.name.toLowerCase().includes(want));
    found = named(open);
    // a project on Home that is not open opens off screen, like one given by its path (#491)
    const listed = found ? undefined : named(listedProjects().filter((p) => !p.missing));
    if (listed && (await openInBackground(listed.path))) {
      open = openProjects();
      found = open.find((p) => p.file === filePath(listed.path));
    }
  }
  if (!found) return fail(`No project on Home is called "${name}". Give the full path of its .duet file to open it, or ask the designer to open it. The open projects:\n${list()}`);
  homes.set(key ?? by, { file: found.file, at: Date.now(), chosen: true, outside: true });
  return { text: `You now work in "${found.name}", whichever tab the designer looks at, until you choose another project or it is closed.` };
}

/** The project the call being answered works in. Calls are answered one at a time, so this is never mixed up. */
let R: Room = liveRoom;
/** The task the call being answered works for. Null for the main chat. */
let T: string | null = null;
let calls: Promise<unknown> = Promise.resolve();
function oneAtATime<T>(job: () => Promise<T>): Promise<T> {
  const next = calls.then(job, job);
  calls = next.catch(() => undefined);
  return next;
}
/** The conversation that hears about this call: the one of its project. */
const said = () => T ?? (R.live ? undefined : R.file);

/** The step before the AI acts is already saved, so any AI change can be undone and the earlier state is safe. */
async function ensureSaved() {
  // a project waiting in its tab saves each change by itself
  if (!R.live) return;
  const p = R.getState().project;
  if (p.path && p.status !== "saved") await saveNow();
}

/**
 * Save after an AI change, but only a project that already has a file. Work with no file yet stays
 * unsaved: an AI's change must never put a Save window in front of the designer.
 */
function saveIfHome() {
  if (R.live && R.getState().project.path) void saveNow();
}

/** A path the AI gave, with ~ made the home folder. Duet's own folder (.duet, or .duet-dev while building) sits in the home folder, which is how the home folder is found. */
async function fullPath(path: string): Promise<string> {
  if (!path.startsWith("~")) return path;
  return (await invoke<string>("duet_home")).replace(/[\\/]\.duet[^\\/]*[\\/]?$/, "") + path.slice(1);
}

/** Longest side of a picture the AI brings in, unless it asks for a size. Same as a picture the designer drops in. */
const PICTURE_SIDE = 640;

/** Read a picture file from the computer, keep it in the project, and put it on the canvas. */
async function placeImage(args: Args, by?: string): Promise<ToolResult> {
  const file = String(args.path).split(/[\\/]/).pop() ?? "Image";
  let pic: { src: string; width: number; height: number };
  try {
    const path = await fullPath(String(args.path));
    const bin = atob(await invoke<string>("read_binary_file", { path }));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    pic = await addPicture(file, bytes);
  } catch {
    return fail(`The picture at ${String(args.path)} could not be read. Check the path, and that the file is a picture.`);
  }
  const shape = pic.width / pic.height;
  let width: number;
  let height: number;
  if (typeof args.width === "number" && typeof args.height === "number") [width, height] = [args.width, args.height];
  else if (typeof args.width === "number") [width, height] = [args.width, args.width / shape];
  else if (typeof args.height === "number") [width, height] = [args.height * shape, args.height];
  else {
    const k = Math.min(1, PICTURE_SIDE / Math.max(pic.width, pic.height));
    [width, height] = [pic.width * k, pic.height * k];
  }
  width = Math.max(8, Math.round(width));
  height = Math.max(8, Math.round(height));
  const name = typeof args.name === "string" && args.name.trim() ? args.name.trim() : file.replace(/\.[^.]+$/, "") || "Image";
  await ensureSaved();
  R.dispatch("create_element", { type: "image", id: String(args.id), parentId: args.parentId as string | null, x: Number(args.x), y: Number(args.y), width, height, props: { src: pic.src, name } }, "ai", by);
  if (!R.currentDoc().elements[String(args.id)]) return fail("The picture could not be placed there.");
  addMsg({ role: "note", text: `Brought in the picture ${file}`, ...stepNow() }, said());
  saveIfHome();
  return { text: `Placed the picture as ${String(args.id)} named "${name}", ${width} by ${height} (the file is ${pic.width} by ${pic.height}). Call look_at_image to see it.` };
}

/** Read an SVG file from the computer and bring it in as a frame of separate layers. */
async function importSvg(args: Args, by?: string): Promise<ToolResult> {
  let path = String(args.path);
  path = await fullPath(path);
  await ensureSaved();
  let done: Awaited<ReturnType<typeof importSvgPath>>;
  try {
    done = await importSvgPath(path, { x: Number(args.x), y: Number(args.y) }, args.parentId as string | null, { doc: () => R.currentDoc(), dispatch: (a) => R.dispatch("import_svg_layers", a, "ai", by) });
  } catch (e) {
    return fail(e instanceof Error ? e.message : `The design at ${String(args.path)} could not be read. Check the path, and that the file is an SVG.`);
  }
  addMsg({ role: "note", text: `Brought in ${path.split(/[\\/]/).pop() ?? "the design"} as layers`, ...stepNow() }, said());
  saveIfHome();
  const lines = [`Brought it in as the frame ${done.id}, with ${done.layers} layers inside. Use get_outline to see them.`];
  if (done.missing.length) lines.push(`These fonts are not on this computer, so the words look different until they are added: ${done.missing.join(", ")}.`);
  if (done.notes.length) lines.push(`Could not keep: ${done.notes.join(" ")}`);
  return { text: lines.join(" ") };
}

/** Search free icons online. Nothing on the canvas changes. */
async function findIconsTool(args: Args): Promise<ToolResult> {
  let hits: Awaited<ReturnType<typeof searchIcons>>;
  try {
    hits = await searchIcons(String(args.query), Math.min(Number(args.limit) || 24, 48));
  } catch {
    return fail("The icons could not be searched. The computer may be offline.");
  }
  if (!hits.length) return { text: `No icons matched "${String(args.query)}". Try another word.` };
  return { text: `${hits.length} icons for "${String(args.query)}". Place one with place_icon.\n` + hits.map((h) => `${h.icon} (${h.set}, ${h.licence})`).join("\n") };
}

/** Fetch one icon and bring it in as a frame of layers. */
async function placeIconTool(args: Args, by?: string): Promise<ToolResult> {
  const icon = String(args.icon);
  await ensureSaved();
  let done: Awaited<ReturnType<typeof importSvgText>>;
  try {
    const svg = await iconSvg(icon, args.size === undefined ? 24 : Number(args.size), args.color as string | undefined);
    done = await importSvgText(svg, `${icon.split(":")[1]}.svg`, { x: Number(args.x), y: Number(args.y) }, args.parentId as string | null, { doc: () => R.currentDoc(), dispatch: (a) => R.dispatch("import_svg_layers", a, "ai", by) });
  } catch (e) {
    return fail(e instanceof Error ? e.message : `The icon ${icon} could not be placed.`);
  }
  addMsg({ role: "note", text: `Placed the icon ${icon}`, ...stepNow() }, said());
  saveIfHome();
  return { text: `Placed ${icon} as the frame ${done.id}, with ${done.layers} layers inside. ${ICON_SETS[icon.split(":")[0]].licence}.` };
}

/** Find free fonts online and use them; text that named a font with no exact match switches to the closest. */
async function findFontsTool(args: Args, by?: string): Promise<ToolResult> {
  const families = args.families as string[];
  const found = await findFonts(null, families, { doc: () => R.currentDoc() }, (ids, props, label) => R.dispatch("set_props", { ids, props, label }, "ai", by));
  const report = fontsReport(found);
  if (!found.got.length && !found.swapped.length) return fail(report || "No fonts could be found. The computer may be offline.");
  addMsg({ role: "note", text: `Added fonts: ${[...found.got, ...found.swapped.map(([, b]) => b)].join(", ")}`, ...stepNow() }, said());
  saveIfHome();
  return { text: report };
}

/** Put a video file from the computer into a frame that plays. The file stays where it is. */
async function loadLook(args: Args, by?: string): Promise<ToolResult> {
  let path = String(args.path);
  path = await fullPath(path);
  let kept: string;
  try {
    kept = await invoke<string>("look_keep", { path });
  } catch (e) {
    return fail(`The look at ${String(args.path)} could not be used. ${String(e)}`);
  }
  await ensureSaved();
  const file = kept.split(/[\\/]/).pop();
  R.dispatch("set_grade", { ids: args.ids as string[], grade: { look: kept, lookAmount: Number(args.amount) }, label: `Use the look ${file}` }, "ai", by);
  addMsg({ role: "note", text: summarise("load_look", args), ...stepNow() }, said());
  saveIfHome();
  return { text: `Using the look ${file} at ${Math.round(Number(args.amount) * 100)}% on ${namesOf(args.ids)}. It is kept at ${kept}. Check it with color_readings and look_at_design.` };
}

async function colorReadings(a: Args): Promise<ToolResult> {
  const doc = R.currentDoc();
  const el = typeof a.id === "string" ? doc.elements[a.id] : undefined;
  if (!el) return fail(`No element with id: ${String(a.id)}.`);
  if (!canGrade(el)) return fail(`${el.name} is not a picture or a clip.`);
  let pic: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement | null;
  if (el.type === "image") {
    await preloadPictures(doc);
    pic = pictureOf(el);
  } else {
    const scene = sceneOf(doc, el.id);
    if (scene && typeof a.t === "number") await seekClips(doc, scene.id, a.t);
    pic = typeof a.t === "number" ? clipPicture(el.id) : clipShownOf(el);
    if (pic instanceof HTMLVideoElement && !pic.videoWidth) pic = null;
  }
  const read = pic && gradeReadings(pic, a.original === true ? null : el.grade);
  letGoOfOriginals();
  if (!pic) return fail(`${el.name} has not loaded yet. Try again in a moment.`);
  if (!read) return fail("The colour could not be read on this computer.");
  return { text: JSON.stringify({ id: el.id, name: el.name, grade: gradeChanges(el.grade), readings: read, of: a.original === true ? "the original, without its colour changes" : "with its colour changes" }, null, 2) };
}

async function hearSound(a: Args): Promise<ToolResult> {
  const doc = R.currentDoc();
  const el = typeof a.id === "string" ? doc.elements[a.id] : undefined;
  if (!el) return fail(`No element with id: ${String(a.id)}.`);
  if (el.type !== "video" && el.type !== "sound") return fail(`${el.name} has no sound. Give a clip or a sound.`);
  const scene = sceneOf(doc, el.id);
  if (!scene || scene.id === el.id) return fail(`${el.name} must be inside a frame that plays.`);
  const peaks = await peaksOf(el.src);
  if (!peaks?.length) return fail(`The sound of ${el.name} could not be read. It may have none.`);
  const span = spanOf(el, scene);
  const track = trackOf(doc, el);
  const tracks = doc.elements[el.parentId!].tracks ?? [];
  return {
    text: JSON.stringify({
      id: el.id,
      name: el.name,
      heardFrom: span.start,
      heardTo: span.end,
      ...loudnessMap(el, span, peaks, PEAK_SLICE),
      muted: soundOff(el),
      volume: dbText(el.volume),
      fadeIn: el.fadeIn || 0,
      fadeOut: el.fadeOut || 0,
      track: track ? { name: trackName(tracks, tracks.indexOf(track)), volume: dbText(track.volume ?? 1), silent: !!track.silent } : null,
      volumePoints: (el.keys.volume ?? []).map((k) => ({ t: k.t, volume: dbText(k.v) })),
    }),
  };
}

/** How long transcribe waits before it answers with how far it got, inside the time an AI waits for a reply. */
export const HEARING_WAIT = 240_000;

/** Hear the speech in recordings, one at a time, keeping their words in the project the AI works in. */
async function transcribeTool(a: Args, by?: string): Promise<ToolResult> {
  const doc = R.currentDoc();
  if (!Array.isArray(a.ids) || !a.ids.length) return fail("Give ids: the clips or sounds to hear.");
  const list = (a.ids as unknown[]).map(String);
  const bad = list.filter((i) => !playsFile(doc.elements[i]));
  if (bad.length) return fail(`${namesOf(bad)} is not a video clip or a sound.`);
  const lang = a.language == null ? languageOf(lastLanguage()) : languageOf(String(a.language));
  if (!lang) return fail(`${String(a.language)} is not a language Voice to text knows. Use auto, en, hi-en, bn-en or a language by name.`);
  if (!(await voiceReady())) return fail("Voice to text is not downloaded. Ask the designer to get it from the Store (Small, Medium or Large), then try again.");
  const srcs = [...new Set(list.map((i) => doc.elements[i].src))];
  const todo = srcs.filter((src) => a.again === true || !doc.words?.[src] || hearingNow(src) != null);
  const room = R;
  const keep = (src: string) => (t: Transcript) => room.dispatch("set_words", { src, transcript: t }, "ai", by);
  const failed: string[] = [];
  const all = (async () => {
    for (const src of todo) await transcribe(src, lang.key, keep(src)).catch((e: Error) => failed.push(`${fileName(src)}: ${e.message}`));
  })();
  const where = said();
  // the wait happens outside the line, so other AIs are answered while the words come in
  return { text: "", later: () => hearingReport(all, room, srcs, todo, failed, lang.name, where) };
}

async function hearingReport(all: Promise<void>, room: Room, srcs: string[], todo: string[], failed: string[], language: string, where: ReturnType<typeof said>): Promise<ToolResult> {
  const done = await Promise.race([all.then(() => true), new Promise<boolean>((ok) => setTimeout(() => ok(false), HEARING_WAIT))]);
  const now = room.currentDoc();
  const lines = srcs.map((src) => {
    const p = hearingNow(src);
    if (p != null) return `${fileName(src)}: still being heard, ${Math.round(p)}% done.`;
    const w = now.words?.[src];
    return w ? `${fileName(src)}: ${w.words.length} words${todo.includes(src) ? "" : ", already heard before"}.` : `${fileName(src)}: no words.`;
  });
  if (done) {
    if (todo.length) addMsg({ role: "note", text: `Transcribed ${todo.length === 1 ? fileName(todo[0]) : `${todo.length} recordings`} (${language})`, ...stepNow(room) }, where);
    const text = [...lines, ...failed].join("\n");
    return failed.length && failed.length === todo.length ? fail(text) : { text: `${text}\nRead them with get_transcript.` };
  }
  return { text: `${lines.join("\n")}\nNot done yet. Call transcribe again with the same ids to keep waiting.` };
}

const fileName = (src: string) => src.split(/[\\/]/).pop() || src;

/** The words of a frame as the edit is now, in phrases, each word numbered for cut_words, then what was cut out. */
function transcriptOf(a: Args): ToolResult {
  const doc = R.currentDoc();
  const scene = typeof a.id === "string" ? doc.elements[a.id] : undefined;
  if (!scene || scene.type !== "frame" || !(scene.duration > 0)) return fail(`${String(a.id)} is not a frame that plays.`);
  const clips = scene.childIds.map((i) => doc.elements[i]).filter((el) => el && playsFile(el) && !el.hidden);
  const without = clips.filter((el) => !doc.words?.[el.src]);
  if (!clips.length) return fail(`${scene.name} has no clips or sounds.`);
  if (without.length === clips.length) return fail(`No clip in ${scene.name} has words yet. Hear them first with transcribe (ask the designer which language is spoken if you do not know), then read again.`);
  const words = wordsOfEdit(doc, scene.id);
  const lines: string[] = [];
  let line: string[] = [];
  let from = 0;
  let to = 0;
  const flush = () => {
    if (line.length) lines.push(`${from.toFixed(2)}-${to.toFixed(2)}  ${line.join(" ")}`);
    line = [];
  };
  words.forEach((w, i) => {
    const prev = words[i - 1];
    // a new phrase after a pause, at another clip, or when a line gets long
    if (prev && (w.s - prev.e > 0.5 || w.clip !== prev.clip || line.length >= 14)) flush();
    if (!line.length) from = w.s;
    line.push(`${i}:${w.w}`);
    to = w.e;
  });
  flush();
  const out = [`Words of ${scene.name} as it plays now, ${words.length} in all. Seconds of the frame, then number:word. cut_words takes the numbers.`, ...(lines.length ? lines : ["No words are heard in it now."])];
  const cut = cutOutOfEdit(doc, scene.id);
  if (cut.length) {
    out.push("", "Cut out of the edit, not heard now (seconds of the recording):");
    for (const c of cut) out.push(`${clips.find((el) => el.src === c.src)?.name ?? c.src} ${c.s.toFixed(2)}-${c.e.toFixed(2)}  ${c.words.join(" ")}`);
  }
  if (without.length) out.push("", `No words yet for: ${namesOf(without.map((el) => el.id))}. Hear them with transcribe.`);
  return { text: out.join("\n") };
}

/** The cuts of a frame that chop or clip a word, one line each (#148). */
async function cutsChecked(a: Args): Promise<ToolResult> {
  const doc = R.currentDoc();
  const scene = typeof a.id === "string" ? doc.elements[a.id] : undefined;
  if (!scene || scene.type !== "frame" || !(scene.duration > 0)) return fail(`${String(a.id)} is not a frame that plays.`);
  const clips = scene.childIds.map((i) => doc.elements[i]).filter((el) => el && playsFile(el) && !el.hidden);
  if (!clips.length) return fail(`${scene.name} has no clips or sounds.`);
  const heard = new Map<string, Heard>();
  const unheard: string[] = [];
  for (const src of new Set(clips.map((el) => el.src))) {
    const [speech, peaks] = await Promise.all([speechOf(src), peaksOf(src).catch(() => null)]);
    if (!speech) unheard.push(fileName(src));
    heard.set(src, { speech: speech ?? undefined, words: doc.words?.[src]?.words, peaks: peaks?.length ? peaks : undefined });
  }
  const bad = checkCuts(doc, scene.id, heard);
  const name = (id: string) => doc.elements[id]?.name ?? id;
  const out = bad.length ? [`${bad.length} cut${bad.length === 1 ? "" : "s"} in ${scene.name} fall while someone speaks:`, ...bad.map((c) => badCutLine(c, name(c.clip)))] : [`Every cut in ${scene.name} falls between words.`];
  if (unheard.length) out.push("", `The voice finder could not hear ${unheard.join(", ")}, so those were judged by words and loudness only.`);
  return { text: out.join("\n") };
}

/** The fixes fix_words makes, by the file each word belongs to, after checking each still names the words the AI read. */
function wordFixes(a: Args): { fixes: WordFix[] } | { error: string } {
  const doc = R.currentDoc();
  const scene = typeof a.id === "string" ? doc.elements[a.id] : undefined;
  if (!scene || scene.type !== "frame" || !(scene.duration > 0)) return { error: `${String(a.id)} is not a frame that plays.` };
  if (!Array.isArray(a.fixes) || !a.fixes.length) return { error: "Give fixes: from, to, says and text for each." };
  const words = wordsOfEdit(doc, scene.id);
  if (!words.length) return { error: `No words are heard in ${scene.name}. Read get_transcript first.` };
  const fixes: WordFix[] = [];
  const taken = new Set<number>();
  for (const c of a.fixes as { from?: unknown; to?: unknown; says?: unknown; text?: unknown }[]) {
    const f = c?.from;
    const t = c?.to;
    if (!Number.isInteger(f) || !Number.isInteger(t) || (f as number) < 0 || (t as number) < (f as number) || (t as number) >= words.length) return { error: `Each fix needs whole numbers from and to, from 0 to ${words.length - 1}, with to not before from.` };
    if (typeof c.text !== "string") return { error: "Each fix needs text: the right words, or empty to take them out." };
    const these = words.slice(f as number, (t as number) + 1);
    const named = String(c.says ?? "").split(/\s+/).map(plainWord).filter(Boolean);
    if (!named.length || named[0] !== plainWord(these[0].w) || named[named.length - 1] !== plainWord(these[these.length - 1].w)) return { error: `Words ${String(f)} to ${String(t)} now say "${these.map((w) => w.w).join(" ")}", not "${String(c.says ?? "")}". Read get_transcript again.` };
    for (let i = f as number; i <= (t as number); i++) {
      if (taken.has(i)) return { error: `Fix ${String(f)} to ${String(t)} overlaps another fix. Join them into one.` };
      taken.add(i);
    }
    // a fix stays inside one clip, so words cut out between two clips are never fixed by mistake
    const src = doc.elements[these[0].clip]?.src;
    if (!src || these.some((w) => w.clip !== these[0].clip)) return { error: `Words ${String(f)} to ${String(t)} are in more than one clip. Fix each clip's part on its own.` };
    fixes.push({ src, s: Math.min(...these.map((w) => w.fs)), e: Math.max(...these.map((w) => w.fe)), text: c.text });
  }
  return { fixes };
}

/** The stretches of a frame cut_words takes out, after checking each cut still names the words the AI read. */
async function wordCuts(a: Args): Promise<{ ranges: { start: number; end: number }[]; says: string } | { error: string }> {
  const doc = R.currentDoc();
  const scene = typeof a.id === "string" ? doc.elements[a.id] : undefined;
  if (!scene || scene.type !== "frame" || !(scene.duration > 0)) return { error: `${String(a.id)} is not a frame that plays.` };
  if (a.keep != null && (typeof a.keep !== "number" || a.keep < 0.05 || a.keep > 0.5)) return { error: "keep must be a number from 0.05 to 0.5." };
  if (!Array.isArray(a.cuts) || !a.cuts.length) return { error: "Give cuts: from, to and says for each." };
  const words = wordsOfEdit(doc, scene.id);
  if (!words.length) return { error: `No words are heard in ${scene.name}. Read get_transcript first.` };
  const picks: { from: number; to: number }[] = [];
  const said: string[] = [];
  for (const c of a.cuts as { from?: unknown; to?: unknown; says?: unknown }[]) {
    const f = c?.from;
    const t = c?.to;
    if (!Number.isInteger(f) || !Number.isInteger(t) || (f as number) < 0 || (t as number) < (f as number) || (t as number) >= words.length) return { error: `Each cut needs whole numbers from and to, from 0 to ${words.length - 1}, with to not before from.` };
    const these = words.slice(f as number, (t as number) + 1).map((w) => w.w);
    // the words the AI named must still be these words: the first and last are enough, and forgive spelling of the rest
    const named = String(c.says ?? "").split(/\s+/).map(plainWord).filter(Boolean);
    if (!named.length || named[0] !== plainWord(these[0]) || named[named.length - 1] !== plainWord(these[these.length - 1])) return { error: `Words ${String(f)} to ${String(t)} now say "${these.join(" ")}", not "${String(c.says ?? "")}". The edit may have changed: read get_transcript again.` };
    if (picks.some((p) => (f as number) <= p.to && (t as number) >= p.from)) return { error: `Cut ${String(f)} to ${String(t)} overlaps another cut. Join them into one.` };
    picks.push({ from: f as number, to: t as number });
    said.push(these.join(" "));
  }
  // the sound tells where the quiet between two fast words is; without it the cut falls halfway
  const peaks = new Map<string, Uint8Array>();
  for (const src of new Set(words.map((w) => doc.elements[w.clip]?.src).filter(Boolean))) {
    try {
      const p = await peaksOf(src);
      if (p?.length) peaks.set(src, p);
    } catch {
      // no sound to read: the cut falls halfway
    }
  }
  const loud = peaks.size ? loudnessAt(doc, scene.id, peaks) : undefined;
  return { ranges: cutsForWords(words, picks, typeof a.keep === "number" ? a.keep : BREATH, scene.duration, loud), says: said.join(" … ") };
}

/** The pauses Cut silences would take out of a frame that plays, with the same settings as its button. */
async function pausesIn(a: Args): Promise<{ pauses: { start: number; end: number }[]; seconds: number } | { error: string }> {
  const doc = R.currentDoc();
  const scene = typeof a.id === "string" ? doc.elements[a.id] : undefined;
  if (!scene || scene.type !== "frame" || !(scene.duration > 0)) return { error: `${String(a.id)} is not a frame that plays.` };
  const choice = { ...SILENCE_DEFAULT };
  for (const [k, lo, hi] of [["quiet", 5, 120], ["shortest", 0.1, 10], ["keep", 0, 1]] as const) {
    if (a[k] == null) continue;
    if (typeof a[k] !== "number" || (a[k] as number) < lo || (a[k] as number) > hi) return { error: `${k} must be a number from ${lo} to ${hi}.` };
    choice[k] = a[k] as number;
  }
  let only: string[] | undefined;
  if (a.ids != null) {
    if (!Array.isArray(a.ids) || !a.ids.length) return { error: "ids must be a list of clips, or left out." };
    only = (a.ids as unknown[]).map(String);
    const wrong = only.filter((i) => doc.elements[i]?.parentId !== scene.id || !playsFile(doc.elements[i]));
    if (wrong.length) return { error: `${namesOf(wrong)} is not a clip or sound in ${scene.name}.` };
  }
  const srcs = [...new Set(scene.childIds.map((i) => doc.elements[i]).filter((el) => el && playsFile(el) && (!only || only.includes(el.id))).map((el) => el.src))];
  if (!srcs.length) return { error: `${scene.name} has no clips with sound to listen to.` };
  const peaks = new Map<string, Uint8Array>();
  for (const src of srcs) {
    const p = await peaksOf(src);
    if (p?.length) peaks.set(src, p);
  }
  if (!peaks.size) return { error: "The sound of these clips could not be read." };
  const pauses = findSilences(doc, scene.id, peaks, choice, only);
  return { pauses, seconds: Math.round(pauses.reduce((t, r) => t + r.end - r.start, 0) * 100) / 100 };
}

async function placeVideo(args: Args, by?: string): Promise<ToolResult> {
  let path = String(args.path);
  // Duet's own folder sits in the home folder, which is how the home folder is found
  path = await fullPath(path);
  let info: { duration: number; width: number; height: number; sound: boolean; fps: number };
  try {
    info = await invoke("video_info", { path });
  } catch (e) {
    return fail(`The clip at ${String(args.path)} could not be read. ${String(e)}`);
  }
  const sceneId = String(args.parentId);
  const scene = R.currentDoc().elements[sceneId];
  const start = Math.max(0, Number(args.start) || 0);
  // in Edit the scene grows to take the whole clip; in Motion its length stays and the clip is seen up to its end
  const end = Math.round((start + info.duration) * 1000) / 1000;
  if (!scene.followsFootage && start >= scene.duration) return fail(`The frame plays for ${scene.duration}s, so a clip starting at ${start}s would not be seen. Start it earlier, or work on this frame in Edit, where the frame grows with its footage.`);
  const k = Math.min(scene.width / info.width, scene.height / info.height);
  const shape = info.width / info.height;
  let width = typeof args.width === "number" ? args.width : typeof args.height === "number" ? args.height * shape : info.width * k;
  let height = typeof args.height === "number" ? args.height : width / shape;
  width = Math.max(8, Math.round(width));
  height = Math.max(8, Math.round(height));
  const x = typeof args.x === "number" ? args.x : Math.round((scene.width - width) / 2);
  const y = typeof args.y === "number" ? args.y : Math.round((scene.height - height) / 2);
  const file = path.split(/[\\/]/).pop() ?? "Clip";
  const name = typeof args.name === "string" && args.name.trim() ? args.name.trim() : file;
  await ensureSaved();
  // the first clip in a scene sets its speed (#418)
  const speed = speedFromFootage(R.currentDoc(), sceneId, info.fps);
  if (speed) R.dispatch("set_fps", { id: sceneId, fps: speed }, "ai", by);
  R.dispatch("create_element", { type: "video", id: String(args.id), parentId: sceneId, x, y, width, height, props: { src: path, name, start, end } }, "ai", by);
  if (!R.currentDoc().elements[String(args.id)]) return fail("The clip could not be placed there.");
  addMsg({ role: "note", text: `Brought in the clip ${file}`, ...stepNow() }, said());
  saveIfHome();
  return { text: `Placed the clip as ${String(args.id)} named "${name}", ${width} by ${height}, showing from ${start}s to ${end}s (the file is ${info.duration}s long, ${info.width} by ${info.height}, ${info.sound ? "with" : "without"} sound). The frame now plays for ${R.currentDoc().elements[sceneId].duration}s.` };
}

/** Save a frame as a PNG file. A file that is already there is never replaced, and the design is not changed. */
async function exportFrame(args: Args): Promise<ToolResult> {
  let path = String(args.path);
  path = await fullPath(path);
  if ((await invoke<boolean>("path_exists", { path })) === true) return fail(`${String(args.path)} already exists. Choose a new file name; nothing was saved.`);
  const doc = R.currentDoc();
  const el = doc.elements[String(args.id)];
  await preloadPictures(doc);
  const scale = Number(args.scale) || 1;
  try {
    await invoke("write_binary_file", { path, dataBase64: renderPng(doc, el.id, scale) });
  } catch (e) {
    return fail(`Could not save the picture. ${String(e)}`);
  }
  const w = Math.max(1, Math.round(el.width * scale));
  const h = Math.max(1, Math.round(el.height * scale));
  return { text: `Saved "${el.name}" as ${path}, ${w} by ${h} pixels (before any turn). The design was not changed.` };
}

/** A picture of the Duet window, drawn by Duet itself, after showing the space, panel and selection asked for. */
async function pictureOfDuet(args: Args): Promise<ToolResult> {
  let path = String(args.path);
  path = await fullPath(path);
  if ((await invoke<boolean>("path_exists", { path })) === true) return fail(`${String(args.path)} already exists. Choose a new file name; nothing was saved.`);
  const space = args.space as string | undefined;
  if (space === "chat") setLayout({ space: "edit" });
  else if (space) setLayout({ space: "edit", mode: space === "video" ? "motion" : (space as "design" | "photo") });
  if (Array.isArray(args.select)) {
    R.select(args.select.map(String));
    window.dispatchEvent(new Event("duet:show-selection"));
  }
  // a whole page over the work for the picture, and the page that was showing comes back after (#142)
  const before = getPage();
  if (args.page === "home") showPage({ name: "home", fromProject: true });
  else if (args.page === "store") showPage({ name: "store", on: null });
  else if (args.page === "recipes") showPage({ name: "recipes" });
  else if (args.page === "export") showPage({ name: "export", tab: "queue" });
  // let the panels settle and the canvas draw before the picture is taken
  await preloadPictures(R.currentDoc());
  await new Promise((done) => setTimeout(done, 600));
  // the panel is picked once the space has settled: opening Video turns its panel back to Properties first (#142)
  if (args.panel) {
    const tab = args.panel === "colour" ? "color" : "properties";
    setLayout(space === "video" ? { videoTab: tab } : { photoTab: tab });
    await new Promise((done) => setTimeout(done, 200));
  }
  // the dev copy's own marks stay out of the picture, and with clean the designer's other projects too (#142)
  document.body.classList.add("picturing");
  if (args.clean === true) document.body.classList.add("picturing-clean");
  // a hidden window gets no animation frames, so never wait on them alone (#339)
  await new Promise((done) => {
    requestAnimationFrame(() => requestAnimationFrame(done));
    setTimeout(done, 150);
  });
  try {
    await invoke("window_picture", { path });
  } catch (e) {
    return fail(`Could not take the picture. ${String(e)}`);
  } finally {
    document.body.classList.remove("picturing", "picturing-clean");
    if (args.page) showPage(before);
  }
  return { text: `Saved a picture of the Duet window as ${path}. Look at it before using it. The design was not changed.` };
}

/** Make a video of a frame that plays, the same way the designer's Export video does. */
async function exportVideo(args: Args, by?: string): Promise<ToolResult> {
  let to: string | undefined;
  if (typeof args.path === "string") {
    to = await fullPath(args.path.trim());
    if ((await invoke<boolean>("path_exists", { path: to })) === true) return fail(`${String(args.path)} already exists. Choose a new file name; nothing was saved.`);
    if (allJobs().some((j) => j.file === to && (j.state === "waiting" || j.state === "running"))) return fail(`A video for ${String(args.path)} is already being made. Choose a new file name.`);
    const dir = to.replace(/[\\/][^\\/]*$/, "");
    if (dir) await invoke("make_dir", { path: dir }).catch(() => undefined);
  }
  const quality = QUALITIES[{ best: 0, good: 1, small: 2 }[String(args.quality ?? "good") as "best" | "good" | "small"]].quality;
  // the design as it is now is the one made, even if it changes while the video waits its turn
  const doc = R.currentDoc();
  const scene = doc.elements[String(args.id)];
  const path = R.file ?? R.getState().project.path;
  const where = said();
  const span = scene.workArea ? scene.workArea.end - scene.workArea.start : scene.duration;
  const job = queueVideo(scene.id, { ...defaultChoice(), fps: Number(args.fps) || fpsOf(scene), longSide: Number(args.size) || 0, quality, master: args.master === true, ...(to ? { to } : {}) }, { project: path ? tabName(path) : "Untitled", by: by ?? "an AI" }, doc);
  if (!("n" in job)) return fail(job.error);
  jobWhere.set(job.n, where);
  const left = secondsLeft(job);
  const ahead = allJobs().filter((j) => j.n < job.n && (j.state === "waiting" || j.state === "running")).length;
  return {
    text: `Started: video ${job.n}, ${scene.name}, ${span.toFixed(1)} seconds long. ${ahead ? `${ahead} ${ahead === 1 ? "video is" : "videos are"} ahead of it. ` : ""}Done in ${aboutTime(left)}. It saves to ${to ?? "Documents, Duet, Exports"}. Duet tells the designer when it is done, so you do not need to wait: keep working, and ask with jobs in about ${askAgainIn(left)} seconds if you need to know.`,
  };
}

/** Where each video's news goes in the chat. */
const jobWhere = new Map<number, ReturnType<typeof said>>();

/** Tell the designer a video is done or failed: on the Mac, in the chat, and in the AI trail. */
setJobHooks({
  free: () => !exportBusy(),
  log: (line) => void appendRenderLog(line),
  ended: (job) => {
    const where = jobWhere.get(job.n);
    jobWhere.delete(job.n);
    const ok = job.state === "done";
    // the designer stopped it themselves: nothing to tell
    if (job.state === "stopped" && !job.by) return;
    const file = job.file?.split(/[\\/]/).pop() ?? "";
    void tellComputer(ok ? "Export ready" : "Export not made", ok ? `${job.what}: ${file}` : `${job.what}: ${job.error ?? ""}`);
    // the designer's own Export says how it went on the timeline; only an AI's video is told in the chat and the trail
    if (!job.by) return;
    addMsg({ role: ok ? "note" : "error", text: ok ? `Made the video ${file}` : `The video ${job.what} was not made. ${job.error ?? ""}`.trim() }, where);
    recordStep({ at: job.ended ?? Date.now(), ms: (job.ended ?? 0) - (job.started ?? job.ended ?? 0), who: job.by ?? "Duet", tool: "export_video (finished)", args: { video: job.n }, text: jobLine(job), error: !ok });
  },
  restSoon: (what) => {
    // the window comes back, even if it was closed, so the minute can be cancelled; Duet stays open for it
    void invoke("bring_back").catch(() => {});
    void tellComputer(what === "sleep" ? "Your computer sleeps in a minute" : "Your computer shuts down in a minute", "Every export is made. Cancel it in Duet.");
  },
  rest: (what) => {
    const word = what === "sleep" ? "sleep" : "shut down";
    invoke<boolean>("rest_computer", { what }).then(
      (done) => {
        // Duet dev never does it for real, it only says so
        if (!done) void tellComputer(`Duet dev would ${word} now`, "Duet dev never puts the computer to sleep or shuts it down.");
      },
      (e) => void tellComputer(`Your computer could not ${word}`, String(e)),
    );
  },
});

/** A notification from the computer, Mac or Windows, for when the designer is in another app. */
async function tellComputer(title: string, body: string) {
  try {
    const n = await import("@tauri-apps/plugin-notification");
    let ok = await n.isPermissionGranted();
    if (!ok) ok = (await n.requestPermission()) === "granted";
    if (ok) n.sendNotification({ title, body });
  } catch {
    // the chat still says it
  }
}

/** Put a sound file from the computer into a frame that plays. The file stays where it is. */
async function placeSound(args: Args, by?: string): Promise<ToolResult> {
  let path = String(args.path);
  // Duet's own folder sits in the home folder, which is how the home folder is found
  path = await fullPath(path);
  let length: number;
  try {
    length = await fileLength(path);
  } catch {
    return fail(`The sound at ${String(args.path)} could not be played. Check the path, and that it is a sound file in a folder Duet can reach (not a hidden folder).`);
  }
  const sceneId = String(args.parentId);
  const scene = R.currentDoc().elements[sceneId];
  const start = Math.max(0, Math.min(scene.duration - 0.1, Number(args.start) || 0));
  // in Edit the video is as long as what is on its timeline, so a long sound lengthens it (#426); in Motion it stops at the frame's end
  const whole = Math.round((start + length) * 1000) / 1000;
  const end = scene.followsFootage ? whole : Math.min(scene.duration, whole);
  const file = path.split(/[\\/]/).pop() ?? "Sound";
  const name = typeof args.name === "string" && args.name.trim() ? args.name.trim() : file;
  await ensureSaved();
  R.dispatch("create_element", { type: "sound", id: String(args.id), parentId: sceneId, x: 0, y: 0, width: 1, height: 1, props: { src: path, name, start, end, volume: typeof args.volume === "number" ? args.volume : 1 } }, "ai", by);
  if (!R.currentDoc().elements[String(args.id)]) return fail("The sound could not be placed there.");
  addMsg({ role: "note", text: `Brought in the sound ${file}`, ...stepNow() }, said());
  saveIfHome();
  return { text: `Placed the sound as ${String(args.id)} named "${name}", heard from ${start}s to ${end}s (the file is ${Math.round(length * 10) / 10}s long, the frame plays for ${scene.duration}s).` };
}

/** The step a change has just made: where it is for Undo, and its name so the words stay tied to it. */
function stepNow(room: Room = R) {
  const s = room.getState();
  return { undoStep: s.cursor, step: s.timeline[s.cursor].step };
}

/** Trace a picture into shapes, as one step the designer can undo. */
async function traceImage(args: Args, by?: string): Promise<ToolResult> {
  await ensureSaved();
  const name = nameOf(args.id);
  const result = await tracePicture(String(args.id), "ai", by, R);
  if ("why" in result) return fail(result.why);
  addMsg({ role: "note", text: `Traced ${name} into shapes`, ...stepNow() }, said());
  saveIfHome();
  const where = result.groupId ? `, together in the group ${result.groupId}` : "";
  return { text: `Made ${result.ids.length} ${result.ids.length === 1 ? "path" : "paths"}: ${result.ids.join(", ")}${where}. They sit exactly over the picture, which is still there. Change their fill with set_props.` };
}

async function duplicateElements(args: Args, by?: string): Promise<ToolResult> {
  await ensureSaved();
  const doc = R.currentDoc();
  const payload = extractPayload(doc, args.ids as string[]);
  if (!payload) return fail("Nothing to copy.");
  const first = doc.elements[payload.rootIds[0]];
  const parentId = args.parentId != null ? String(args.parentId) : first.parentId ?? null;
  const idMap: Record<string, string> = {};
  for (const [oldId, el] of Object.entries(payload.elements)) idMap[oldId] = newId(el.type);
  // a screen goes beside its original, anything else is nudged so it does not hide the original
  const sameParent = payload.rootIds.every((id) => (doc.elements[id].parentId ?? null) === parentId);
  const beside = !first.parentId && first.type === "frame" && sameParent;
  const dx = typeof args.dx === "number" ? args.dx : beside ? first.width + 40 : sameParent ? 16 : 0;
  const dy = typeof args.dy === "number" ? args.dy : beside ? 0 : sameParent ? 16 : 0;
  R.dispatch("paste_elements", { payload, parentId, dx, dy, idMap, label: "Duplicate" }, "ai", by);
  addMsg({ role: "note", text: summarise("duplicate_elements", args), ...stepNow() }, said());
  saveIfHome();
  const made = payload.rootIds.map((id) => `${id} -> ${idMap[id]}`).join(", ");
  // the things inside get new ids too: say them, so the copy can be changed without reading the outline again
  const now = R.currentDoc();
  const inside = Object.keys(payload.elements).filter((id) => !payload.rootIds.includes(id) && now.elements[idMap[id]]);
  const SHOWN = 60;
  const listed = inside.slice(0, SHOWN).map((id) => `${now.elements[idMap[id]].name} ${id} -> ${idMap[id]}`).join(", ");
  const insideText = inside.length ? ` Inside: ${listed}${inside.length > SHOWN ? `, and ${inside.length - SHOWN} more (read them with get_outline)` : ""}.` : "";
  return { text: `Copied ${payload.rootIds.length === 1 ? "it" : `${payload.rootIds.length} things`} with everything inside. New ids: ${made}.${insideText} The copy is a separate design now: change it with set_props and the original stays as it was.` };
}

async function apply(tool: string, args: Args, by?: string): Promise<ToolResult> {
  if (tool === "export_frame") return exportFrame(args);
  if (tool === "export_video") return exportVideo(args, by);
  if (tool === "place_image") return placeImage(args, by);
  if (tool === "import_svg") return importSvg(args, by);
  if (tool === "find_fonts") return findFontsTool(args, by);
  if (tool === "find_icons") return findIconsTool(args);
  if (tool === "place_icon") return placeIconTool(args, by);
  if (tool === "place_video") return placeVideo(args, by);
  if (tool === "place_sound") return placeSound(args, by);
  if (tool === "trace_image") return traceImage(args, by);
  if (tool === "duplicate_elements") return duplicateElements(args, by);
  if (tool === "load_look") return loadLook(args, by);
  await ensureSaved();
  // cut_words says which words in the note, and the command underneath does not carry them
  const wordsNote = tool === "cut_words" ? summarise(tool, args) : "";
  // changing a value over time is one tool for the AI and the set_keys command underneath, and copying a colour is setting it
  const command = (tool === "animate" || tool === "change_volume_between" ? "set_keys" : tool === "copy_grade" ? "set_grade" : tool === "change_design_system" ? "set_design_system" : tool === "cut_silences" || tool === "cut_words" ? "cut_ranges" : tool) as CommandName;
  // the AI names the frame id like everywhere else; the command underneath calls it sceneId
  if (tool === "cut_silences") args = { sceneId: args.id, ranges: args.ranges };
  if (tool === "cut_words") args = { sceneId: args.id, ranges: args.ranges, what: "words" };
  const label = commandLabel(command, args as never);
  R.dispatch(command, args as never, "ai", by);
  addMsg({ role: "note", text: wordsNote || summarise(tool, args), ...stepNow() }, said());
  saveIfHome();
  if (tool === "set_grade" || tool === "copy_grade") {
    const doc = R.currentDoc();
    return { text: `Done: ${label}. The colour now: ${JSON.stringify(Object.fromEntries((args.ids as string[]).map((i) => [i, gradeChanges(doc.elements[i]?.grade)])))}. Check it with color_readings and look_at_design.` };
  }
  if (tool === "nest_into_scene") {
    const doc = R.currentDoc();
    const row = doc.elements[String(args.rowId)];
    if (!row) return fail("Those things could not be nested.");
    return { text: `Nested into the scene ${String(args.sceneId)} "${row.name}" (${doc.elements[String(args.sceneId)]?.duration}s), placed on the page beside it. The row ${row.id} plays it from ${row.start}s to ${row.end}s. The things kept their ids and now sit in the new scene, timed from its start.` };
  }
  if (tool === "create_instance") return { text: `Placed a copy with id ${String(args.id)}. Its parts have ids that start with "${String(args.id)}::". Change them with set_props to change this copy only.` };
  if (tool === "make_mask") {
    if (!R.currentDoc().elements[String(args.groupId)]) return fail("That mask could not be made.");
    return { text: `Made the mask group ${String(args.groupId)}. It is as big as the shape. Its things kept their ids.` };
  }
  if (tool === "create_elements") {
    const items = (args.items as { id: string; type: string }[]) ?? [];
    const doc = R.currentDoc();
    return { text: `Created ${items.length} elements: ${items.map((i) => `${i.id} "${doc.elements[i.id]?.name}"`).join(", ")}. Look at the design to check it.` };
  }
  if (tool === "create_element") {
    const el = R.currentDoc().elements[String(args.id)];
    const box = el?.type === "path" ? ` Its box sits at ${Math.round(el.x)},${Math.round(el.y)} and is ${Math.round(el.width)} by ${Math.round(el.height)}.` : "";
    return { text: `Created ${String(args.id)} named "${el?.name}" (${label}).${box}` };
  }
  if (tool === "add_board" || tool === "open_board") return { text: `Done: the board ${boardName(args.id)} is open. Everything you read and change now is on it.` };
  return { text: `Done: ${label}.` };
}

/** Called when the designer taps Apply on a suggestion. */
export async function applyProposal(msgId: number) {
  const where = getChat().thread ?? undefined;
  const msg = messagesOf(where).find((m) => m.id === msgId);
  if (!msg?.proposal || msg.proposal.status !== "open") return;
  const check = prepare(msg.proposal.tool, msg.proposal.args as Args);
  if ("error" in check) {
    updateMsg(msgId, { proposal: { ...msg.proposal, status: "dismissed" } }, where);
    addMsg({ role: "error", text: `That suggestion no longer fits the design. ${check.error}` }, where);
    return;
  }
  updateMsg(msgId, { proposal: { ...msg.proposal, status: "applied" } }, where);
  const proposal = msg.proposal;
  await oneAtATime(() => {
    R = liveRoom;
    T = where ?? null;
    return apply(proposal.tool, check.args, proposal.by);
  });
}

/** Take back an AI change, if nothing happened after it. */
export function undoAiStep(msgId: number) {
  const where = getChat().thread ?? undefined;
  const msg = messagesOf(where).find((m) => m.id === msgId);
  if (msg?.undoStep === undefined) return;
  const s = getState();
  if (s.cursor !== msg.undoStep) return;
  goTo(parentOf(s.timeline, msg.undoStep));
  updateMsg(msgId, { undone: true }, where);
}

/** The comments not yet dealt with, each with the thing under it, the frame it is in, and the things around it. */
function openComments(doc: Doc) {
  const here = onOpenBoard(doc);
  return commentsHere(doc)
    .filter((c) => !c.resolved)
    .map((c) => {
      // a marked area means the things in it; a pin means the things around its spot
      const pts = c.mark?.points ?? [];
      const xs = pts.filter((_, i) => i % 2 === 0);
      const ys = pts.filter((_, i) => i % 2 === 1);
      const area = xs.length && ys.length ? { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) } : { x1: c.x - 60, y1: c.y - 60, x2: c.x + 60, y2: c.y + 60 };
      const near = [...here]
        .filter((id) => !doc.elements[id].hidden)
        .map((id) => ({ id, r: worldBounds(doc, id) }))
        .filter(({ r }) => r.x <= area.x2 && r.x + r.width >= area.x1 && r.y <= area.y2 && r.y + r.height >= area.y1)
        // smallest first: the closest things around the spot, not the frame they sit in
        .sort((p, q) => p.r.width * p.r.height - q.r.width * q.r.height)
        .slice(0, 6)
        .map(({ id }) => ({ id, name: doc.elements[id].name, type: doc.elements[id].type }));
      const under = c.on && doc.elements[c.on] ? c.on : near[0]?.id;
      const frame = under ? frameOf(doc, under) : null;
      return { id: c.id, text: c.text, by: c.by, x: c.x, y: c.y, ...(c.mark ? { marks: describeMark(c.mark) } : {}), on: under ? { id: under, name: doc.elements[under].name } : null, frame: frame ? doc.elements[frame].name : null, near };
    });
}

function context(): string {
  const s = R.getState();
  const doc = R.currentDoc();
  const frames = doc.rootIds
    .map((id) => doc.elements[id])
    .filter((e) => e && e.type === "frame")
    .map((e) => ({ id: e.id, name: e.name, width: e.width, height: e.height }));
  return JSON.stringify(
    {
      project: s.project.name,
      saved: !!s.project.path,
      permission: getChat().mode,
      selection: s.selection.filter((i) => doc.elements[i]).map((i) => ({ id: i, name: doc.elements[i].name, type: doc.elements[i].type })),
      // where the designer has pointed you. Work there. You may look elsewhere, nothing outside it is blocked.
      focus: s.focus.filter((i) => doc.elements[i]).map((i) => ({ id: i, name: doc.elements[i].name, type: doc.elements[i].type })),
      frames,
      // the brand kit the designer set for this project: keep to it
      brand: brandRules(doc) || undefined,
      // separate canvases in this file; only the open one is drawn, outlined and changed
      boards: boardsOf(doc).map((b) => ({ id: b.id, name: b.name, open: b.id === openBoard(doc), things: b.rootIds.length })),
      components: componentsIn(doc).map((c) => ({ id: c.id, name: c.name, width: c.width, height: c.height })),
      elementCount: Object.keys(doc.elements).length,
      units: "pixels. x and y are relative to the parent frame, or to the page for top-level things.",
      skillsLoaded: getSkills().filter((k) => k.enabled).map((k) => k.name),
      // pictures given with chat messages; "waiting" ones sit in the message box and have not been sent yet
      // notes the designer pinned on the canvas: do what each asks, at that spot, then resolve_comment
      comments: openComments(doc),
      attachedPictures: getChat().pictures.map((p) => ({ number: p.n, name: p.name, kind: p.text === undefined ? "picture" : "text", waiting: !p.sent })),
    },
    null,
    2,
  );
}

// the working area stays up for as long as the chat's own AI is busy, however long it thinks
keepAiWorkWhile(() => getChat().running || getChat().tasks.some((t) => t.running));

/** An AI has started, or is still going: keep its working area up if it has one. The area is never claimed just by starting. */
export function aiStarted(by?: string) {
  startedIn(liveRoom, by);
}
function startedIn(room: Room, by?: string) {
  if (!room.live) return;
  const was = R;
  R = room;
  R.touchAiWork(by);
  R = was;
}


// ---- scripts: the same tools, kept to the design ----

/**
 * What a script may change: the design, through the same commands as the AI and the designer.
 * Files, pictures from the computer, exports and the internet are doors a script does not have.
 */
const SCRIPT_EDITS = new Set([...EDITS, "delete_elements", "delete_board"].filter((t) => t !== "trace_image" && t !== "duplicate_elements" && t !== "cut_silences" && t !== "cut_words" && t !== "fix_words"));
const SCRIPT_READS = new Set(["get_document", "get_outline"]);
export const scriptTools = () => [...SCRIPT_READS, ...SCRIPT_EDITS];

/**
 * One step of a script, on a design that is not on screen yet. Pure: the design in, the design out.
 * The runner keeps the result and puts it in history once, as one step, when the script ends well.
 */
export function scriptStep(doc: Doc, tool: string, raw: unknown): { doc: Doc; value?: unknown } | { error: string } {
  const a = (raw && typeof raw === "object" ? raw : {}) as Args;
  if (tool === "get_document") return { doc, value: { rootIds: doc.rootIds, elements: doc.elements } };
  if (tool === "get_outline") return { doc, value: outline(doc, Array.isArray(a.ids) ? (a.ids as unknown[]).map(String) : undefined) };
  if (!SCRIPT_EDITS.has(tool)) return { error: `A script cannot use ${tool}. It can use: ${scriptTools().join(", ")}.` };
  // the checks look things up in the design they are pointed at: point them at the script's copy, for this moment only
  // (all of this runs without waiting, so no AI call can come in between)
  const was = R;
  R = { ...liveRoom, live: false, currentDoc: () => doc };
  let check: ReturnType<typeof prepare>;
  try {
    check = prepare(tool, a, doc);
  } finally {
    R = was;
  }
  if ("error" in check) return check;
  // a locked brand kit holds for scripts too
  const off = offBrand(doc, check.args);
  if (off) return { error: off };
  const command = (tool === "animate" || tool === "change_volume_between" ? "set_keys" : tool === "copy_grade" ? "set_grade" : tool) as CommandName;
  try {
    return { doc: runCommand(doc, command, check.args as never), value: check.args.id ?? check.args.ids ?? null };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/** Run one tool call from an agent. `by` is the name of the AI tool that asked, when it said who it is. */
export async function callTool(name: string, raw: unknown, by?: string, thread?: string, seat: Seat = {}): Promise<ToolResult> {
  // asking how the videos are doing never waits behind anything
  if (name === "jobs") return { text: jobsText() };
  const result = await inLine(name, raw, by, thread, seat);
  return result.later ? result.later() : result;
}

function inLine(name: string, raw: unknown, by: string | undefined, thread: string | undefined, seat: Seat): Promise<ToolResult> {
  return oneAtATime(async () => {
    T = null;
    // an AI from outside is told apart by its go-between too, so two windows of one tool keep their own projects
    const key = by && isOutside(by) ? homeKey(by, seat) : by;
    if (name === "work_in_project") {
      const chosen = await workInProject(raw, by, key);
      if (key) keepHome(key, by, seat);
      return chosen;
    }
    const gone = key ? await comeBack(key, by, seat) : null;
    if (gone) return fail(gone);
    const room = roomOf(by, thread, key);
    if (!room) return fail("The project you were working in has been closed, so nothing was changed. Stop, and tell the designer what you were doing.");
    if (key) keepHome(key, by, seat);
    R = room;
    return answerTool(name, raw, by);
  });
}

/**
 * Ask the designer before a change. Duet may be running with no window for an outside AI, so the window comes back first.
 * The question also shows in the middle of Duet when the designer would not see it in the chat (#521): an AI working
 * from its own window, the chat folded away, or a page such as Home over it.
 */
export async function ask(summary: string, by?: string): Promise<boolean | null> {
  const key = `${by ?? ""}\n${summary}`;
  let q = openAsks.get(key);
  if (!q) {
    void invoke("bring_back").catch(() => undefined);
    if (tellsComputer(by)) void tellComputer("Duet is asking", by ? `${toolLabel(by)} wants to: ${summary}` : summary);
    const made: OpenAsk = { answer: askDesigner(summary, by, outOfChat(by)) };
    void made.answer.then((a) => (made.said = a));
    openAsks.set(key, (q = made));
  }
  // an AI in its own window is never left hanging: after a while it hears the question is still open (#521)
  if (q.said === undefined && isOutside(by)) {
    const answer = await Promise.race([q.answer, new Promise<null>((r) => setTimeout(() => r(null), ASK_WAIT_MS))]);
    if (answer === null) return null;
  }
  const answer = await q.answer;
  openAsks.delete(key);
  return answer;
}

/** How long an AI in its own window waits for the designer before it is told the question is still open. */
export const ASK_WAIT_MS = 30_000;
interface OpenAsk {
  answer: Promise<boolean>;
  said?: boolean;
}
/** Questions still waiting, or answered after their AI stopped waiting, by AI and question: asking again finds the answer. */
const openAsks = new Map<string, OpenAsk>();
/** What an AI in its own window hears when the designer has not answered yet. */
const stillOpen = () =>
  fail("The designer has not answered yet. The question is still open in Duet. Tell the designer, in your own words, to look at Duet and answer it, then call this tool again with the same arguments: their answer is used, even if it came while you waited.");

/** Whether a question also comes as a notification: the designer is in another app, and has not allowed this AI everything. */
export const tellsComputer = (by?: string) => !(by && getChat().trusted.includes(by)) && typeof document !== "undefined" && !document.hasFocus();

/** Whether the designer would miss a question that is only in the chat. */
export const outOfChat = (by?: string) => isOutside(by) || getChat().minimized || getPage() !== null;

async function answerTool(name: string, raw: unknown, by?: string): Promise<ToolResult> {
  const a = (raw && typeof raw === "object" ? raw : {}) as Args;
  const mode = getChat().mode;

  startedIn(R, by);
  if (name === "mark_working_area") {
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : NaN);
    const area = { x: n(a.x), y: n(a.y), width: n(a.width), height: n(a.height) };
    if (Object.values(area).some(Number.isNaN) || area.width <= 0 || area.height <= 0) return fail("x, y, width and height must be numbers, with width and height above 0.");
    R.noteAiArea(area, by);
    return { text: "The designer now sees where you are working. Build there." };
  }
  if (name === "get_context") return { text: context() };
  if (name === "get_prototype") return { text: JSON.stringify(prototypeMap(R.currentDoc())) };
  if (name === "get_working_rules") {
    const { getKits } = await import("../store/kits");
    const kits = getKits().map((k) => k.kit.name);
    return { text: [outsideRules(), brandRules(R.currentDoc()), kits.length ? `Saved kits the designer can use here (use_kit): ${kits.join(", ")}.` : "", skillsText()].filter(Boolean).join("\n\n") };
  }
  if (name === "get_outline") return { text: outline(R.currentDoc(), Array.isArray(a.ids) ? (a.ids as unknown[]).map(String) : undefined) };
  if (name === "get_document") {
    const d = R.currentDoc();
    return { text: JSON.stringify({ rootIds: d.rootIds, elements: d.elements }) };
  }
  if (name === "look_at_image") return lookAtImage(a.id, a.maxSize, R);
  if (name === "look_at_design") return lookAtDesign(a.ids, a.maxSize, R, a.at, a.around, a.gap, a.count);
  if (name === "look_at_attachment") return lookAtAttachment(a.number);
  if (name === "color_readings") return colorReadings(a);
  if (name === "hear_sound") return hearSound(a);
  if (name === "get_transcript") return transcriptOf(a);
  if (name === "check_cuts") return cutsChecked(a);
  if (name === "transcribe") return transcribeTool(a, by);
  if (name === "list_looks") {
    const list = await invoke<string[]>("looks_list").catch(() => []);
    return { text: list.length ? `Looks kept in Documents, Duet, Looks:\n${list.join("\n")}` : "No looks are kept yet. Give load_look the full path of a .cube file." };
  }
  if (name === "select_elements") {
    const bad = missing(a.ids);
    if (bad.length) return fail(`No element with id: ${bad.join(", ")}.`);
    R.select(a.ids as string[]);
    return { text: "Selected." };
  }

  if (name === "save_skill") {
    if (typeof a.name !== "string" || typeof a.rules !== "string" || !a.rules.trim()) return fail("Give a name and the rules.");
    const summary = typeof a.summary === "string" ? a.summary : "";
    const mine = getSkills().some((k) => k.source === "mine" && k.name.trim().toLowerCase() === (a.name as string).trim().toLowerCase());
    // a skill shapes every later conversation, so the designer always says yes first, whatever the mode
    const ok = await ask(`${mine ? "Update" : "Save"} the skill "${a.name.trim()}"`, by);
    if (ok === null) return stillOpen();
    if (!ok) return fail("The designer said not now. Do not save this skill.");
    const saved = await keepTaughtSkill(a.name, summary, a.rules);
    if ("error" in saved) return fail(saved.error);
    return { text: saved.updated ? `Updated the skill "${a.name.trim()}". It is on, and every later conversation follows it.` : `Saved the skill "${a.name.trim()}". It is on, and every later conversation follows it. The designer can see it in Skills.` };
  }
  if (name === "save_recipe") {
    if (typeof a.name !== "string" || !Array.isArray(a.steps)) return fail("Give a name and the steps.");
    // loaded here, not at the top: the recipes module itself sends work through the agent
    const { allRecipes, keepRecipe, recipeFrom } = await import("./recipes");
    const nm = a.name.trim();
    const had = allRecipes().find((r) => r.name.trim().toLowerCase() === nm.toLowerCase());
    const made = recipeFrom(nm, typeof a.about === "string" ? a.about : had?.about ?? "", a.steps as { title?: unknown; kind?: unknown; does?: unknown }[], had?.id);
    if ("error" in made) return fail(made.error);
    // a recipe steers later work, so the designer always says yes first, whatever the mode
    const ok = await ask(`${had ? "Update" : "Save"} the recipe "${nm}" (${made.steps.length} ${made.steps.length === 1 ? "step" : "steps"})`, by);
    if (ok === null) return stillOpen();
    if (!ok) return fail("The designer said not now. Do not save this recipe.");
    keepRecipe(made);
    return { text: `${had ? "Updated" : "Saved"} the recipe "${nm}" with ${made.steps.length} ${made.steps.length === 1 ? "step" : "steps"}. The designer can open it in Recipes, change any step, and cook it in Kitchen.` };
  }
  if (name === "save_script") {
    if (typeof a.name !== "string" || !a.name.trim() || typeof a.code !== "string" || !a.code.trim()) return fail("Give a name and the code.");
    const runsOn = ["selection", "each-frame", "file", "list"].includes(a.runsOn as string) ? (a.runsOn as RunsOn) : "selection";
    // loaded here, not at the top: the scripts module itself runs through this file
    const { getScripts, saveScript } = await import("../store/scripts");
    const nm = a.name.trim();
    const had = getScripts().find((s) => !s.shipped && s.name.trim().toLowerCase() === nm.toLowerCase());
    // a script runs on the designer's work, so they always say yes first, whatever the mode
    const ok = await ask(`${had ? "Update" : "Save"} the script "${nm}"`, by);
    if (ok === null) return stillOpen();
    if (!ok) return fail("The designer said not now. Do not save this script.");
    const saved = await saveScript({ name: nm, line: typeof a.line === "string" ? a.line : "", runsOn }, a.code, had?.id);
    if ("error" in saved) return fail(saved.error);
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("duet:script-saved", { detail: saved.id }));
    return { text: `${had ? "Updated" : "Saved"} the script "${nm}". The designer can try it, change it and run it from the Store, under Yours. It has not been run yet.` };
  }
  if (KIT_TOOLS.has(name)) {
    let args: Args = a;
    if (name === "make_design_system" || name === "make_brand_kit") args = { most: typeof a.most === "number" ? a.most : undefined };
    if (name === "use_kit") {
      const { getKits } = await import("../store/kits");
      const want = String(a.name ?? "").trim().toLowerCase();
      const found = getKits().find((k) => k.kit.name.trim().toLowerCase() === want);
      if (!found) return fail(`No saved kit called ${String(a.name)}. The designer has: ${getKits().map((k) => k.kit.name).join(", ") || "none yet"}.`);
      args = { kit: found.kit };
    }
    // a brand kit or design system shapes everything made in the project after it, so the designer always says yes first, whatever the mode
    const summary = summarise(name, args);
    const ok = await ask(R.live || !R.file ? summary : `In "${tabName(R.file)}": ${summary}`, by);
    if (ok === null) return stillOpen();
    if (!ok) return fail("The designer said not now. Do not change the brand kit or the design system.");
    const before = R.currentDoc();
    const done = await apply(name, args, by);
    if (done.isError) return done;
    if (R.currentDoc() === before) return { text: "Nothing changed. Check the names and values you gave." };
    return { text: `Done. The brand kit and design system now:\n${brandRules(R.currentDoc())}` };
  }
  if (name === "save_version") {
    if (typeof a.name !== "string" || !a.name.trim()) return fail("Give the version a name.");
    if (!R.live) return fail("Versions can be saved only in the project on screen. Ask the designer to open it, or carry on with care.");
    const why = await saveVersion(a.name);
    return why ? fail(why) : { text: `Saved the version "${a.name.trim()}". The designer can go back to it from Versions.` };
  }
  if (name === "list_versions" || name === "go_back_to_version") {
    const versions = R.getState().timeline.filter((e) => e.version).reverse();
    if (name === "list_versions") return { text: versions.length ? versions.map((e) => `${e.version} (${new Date(e.time).toLocaleString()})`).join("\n") : "No versions yet." };
    const v = typeof a.name === "string" ? versions.find((e) => e.version === a.name) : undefined;
    if (!v) return fail(`No version called ${String(a.name)}. Use list_versions.`);
    const summary = `Go back to the version "${v.version}"`;
    if (mode === "suggest") return fail("You may only suggest changes now. Tell the designer which version to go back to; they can do it from Versions.");
    if (mode === "ask") {
      const ok = await ask(summary, by);
      if (ok === null) return stillOpen();
      if (!ok) return fail("The designer said no. Nothing was changed.");
    }
    const doc = await R.stepDoc(v);
    if (!doc) return fail(`The version "${v.version}" could not be read from the project's file.`);
    R.restoreDoc(doc, `Went back to version "${v.version}"`, "ai", by);
    return { text: `Done: the design is back to "${v.version}". What was there before is still in the history.` };
  }
  if (name === "picture_of_duet") {
    // only saves a new picture file and never changes the design, so the designer is not asked
    const check = prepare(name, a);
    return "error" in check ? fail(check.error) : pictureOfDuet(check.args);
  }
  if (name === "cut_silences") {
    const found = await pausesIn(a);
    if ("error" in found) return fail(found.error);
    if (a.find === true) return { text: JSON.stringify(found) };
    if (!found.pauses.length) return fail("No pauses found, so nothing was cut. Try a higher quiet or a shorter shortest.");
    // only the pauses the AI chose, by where they start (#348)
    const only = Array.isArray(a.only) ? (a.only as unknown[]).filter((s): s is number => typeof s === "number") : null;
    a.ranges = only ? found.pauses.filter((p) => only.some((s) => Math.abs(s - p.start) < 0.05)) : found.pauses;
    if (!(a.ranges as unknown[]).length) return fail("None of those starts is a pause found now. Run it with find true and use the starts it lists.");
  }
  if (name === "fix_words") {
    const found = wordFixes(a);
    if ("error" in found) return fail(found.error);
    a.fixes = found.fixes;
  }
  if (name === "cut_words") {
    const found = await wordCuts(a);
    if ("error" in found) return fail(found.error);
    a.ranges = found.ranges;
    a.says = found.says;
  }
  if (!EDITS.has(name) && !RISKY.has(name)) return fail(`Unknown tool ${name}.`);
  const check = prepare(name, a);
  if ("error" in check) return fail(check.error);
  // a locked brand kit is kept by Duet, not left to the AI
  const off = offBrand(R.currentDoc(), check.args);
  if (off) return fail(off);
  const summary = summarise(name, check.args);
  // Duet may be running with no window for an outside AI: a suggestion, like a question (ask), brings
  // the window back. A plain change does not: work saved nowhere is given a home by itself, and the
  // designer keeps their screen while the AI works
  if (mode === "suggest") void invoke("bring_back").catch(() => undefined);

  if (mode === "suggest") {
    addMsg({ role: "note", text: "", proposal: { tool: name, args: check.args, summary, status: "open", by } }, said());
    setMinimized(false);
    if (typeof window !== "undefined") window.dispatchEvent(new Event("duet:show-chat"));
    return { text: "Suggestion shown to the designer. Nothing has been changed yet. Do not repeat it. Tell the designer in plain words what you suggested." };
  }
  if (RISKY.has(name) && mode === "ask") {
    const ok = await ask(R.live || !R.file ? summary : `In "${tabName(R.file)}": ${summary}`, by);
    if (ok === null) return stillOpen();
    if (!ok) return fail(name === "export_frame" ? "The designer said not now. Do not save this file." : name === "find_fonts" ? "The designer said not now. Do not add fonts." : name === "find_icons" || name === "place_icon" ? "The designer said not now. Do not fetch icons; draw it by hand or ask." : name === "place_image" || name === "import_svg" || name === "place_video" || name === "place_sound" ? "The designer said not now. Do not bring this file in." : "The designer said not now. Do not delete this.");
  }
  // where the AI changed things shows on the canvas for a moment, in its colour
  const before = R.currentDoc();
  const result = await apply(name, check.args, by);
  const after = R.currentDoc();
  const touched = changedIds(before, after);
  R.noteAiWork(touched, by);
  return result.isError ? result : { ...result, text: result.text + layoutNote(before, after, touched) };
}

/** The frame a thing is in, or itself when it is one. */
function frameOf(doc: Doc, id: string): string | null {
  let el: El | undefined = doc.elements[id];
  while (el) {
    if (el.type === "frame") return el.id;
    el = el.parentId ? doc.elements[el.parentId] : undefined;
  }
  return null;
}

/** After a change, the layout problems it caused in the frames it touched, so the AI fixes them before the designer sees them. */
function layoutNote(before: Doc, after: Doc, touched: string[]): string {
  const frames = [...new Set(touched.map((id) => frameOf(after, id)).filter((id): id is string => !!id))].slice(0, 3);
  const lines: string[] = [];
  for (const f of frames) {
    const was = new Set(before.elements[f] ? checkLayout(before, f).map((p) => `${p.id}|${p.kind}`) : []);
    for (const p of checkLayout(after, f)) if (!was.has(`${p.id}|${p.kind}`)) lines.push(p.message);
  }
  return lines.length ? `\n\nLayout check, fix these: ${lines.join(" ")}` : "";
}
