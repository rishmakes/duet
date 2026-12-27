/** Every keyboard shortcut Duet has, in groups, as the Settings screen lists them. Cmd is Ctrl and Option is Alt on Windows. */
export const SHORTCUTS: { group: string; keys: [string, string][] }[] = [
  {
    group: "Tools",
    keys: [
      ["V", "Move"],
      ["F", "Frame"],
      ["R", "Rectangle"],
      ["O", "Ellipse"],
      ["T", "Text"],
      ["P", "Pen: click points, then Enter or Esc ends the line and keeps it"],
      ["C", "Comment: click the design to leave a note"],
      ["H", "Hand"],
      ["Z", "Zoom"],
      ["B", "Brush"],
      ["E", "Eraser"],
      ["[ and ]", "Brush smaller or bigger (Photo)"],
      ["Shift Cmd N", "New paint layer (Photo)"],
      ["Esc", "Pick nothing and go back to Move"],
      ["Shift R", "Show or hide the rulers, and pull guides out of them"],
      ["Shift P", "Switch between page view and the open canvas"],
    ],
  },
  {
    group: "Change things",
    keys: [
      ["Cmd Z", "Undo"],
      ["Shift Cmd Z", "Redo"],
      ["Cmd A", "Select all"],
      ["Cmd D", "Duplicate"],
      ["Delete", "Delete"],
      ["Arrows", "Nudge, with Shift ten at a time"],
      ["Cmd G", "Group"],
      ["Shift Cmd G", "Ungroup"],
      ["Cmd ]", "Bring forward"],
      ["Cmd [", "Send backward"],
      ["Shift Cmd ]", "Bring to front"],
      ["Shift Cmd [", "Send to back"],
      ["Shift Cmd L", "Lock or unlock"],
      ["Shift A", "Add or remove auto layout"],
      ["I", "Pick a colour for what is picked"],
      ["Shift H", "Flip across"],
      ["Shift V", "Flip up and down"],
      ["Cmd Option M", "Use as mask"],
      ["Cmd Option K", "Make a component"],
      ["Cmd Option B", "Detach from the original"],
      ["Shift Cmd K", "Choose pictures"],
      ["Enter", "Pick what is inside"],
      ["Shift Enter", "Pick what it sits in"],
    ],
  },
  {
    group: "See",
    keys: [
      ["Cmd 1", "Design"],
      ["Cmd 2", "Video"],
      ["Cmd 3", "Photo"],
      ["Shift 1", "Show everything"],
      ["Shift 2", "Show what's picked"],
      ["Cmd =", "Zoom in"],
      ["Cmd -", "Zoom out"],
      ["Cmd 0", "Actual size"],
      ["Space", "Hold and drag to move the canvas"],
      ["Cmd Option 1", "Show or hide the layers panel"],
      ["Cmd Option 2", "Show or hide the design panel"],
      ["Cmd Enter", "Present"],
    ],
  },
  {
    group: "Video",
    keys: [
      ["Space", "Play or stop"],
      ["Cmd L", "Loop: playing starts again at the end, or at the end of the work area"],
      ["J, K and L", "Back, stop, forward. J or L again doubles the speed, up to eight times"],
      ["Cmd Left and Right", "Step one frame back or forward. With Shift, ten frames"],
      ["K with J or L", "Step one frame back or forward"],
      ["Page Up and Page Down", "Step one frame back or forward. With Shift, ten frames"],
      ["Home and End", "Go to the start or the end of the scene"],
      ["S", "Split at the playhead"],
      ["D", "Delete the clip and close the gap"],
      ["X", "In Edit: the blade. Click a clip to cut it there. X or Esc puts it down"],
      ["R", "In Edit: the stretch tool. Pull a clip's end to change its speed"],
      ["M", "Add a marker at the playhead, or take it away"],
      ["Shift M and Cmd Shift M", "Go to the next marker, or the one before"],
      ["B and N", "Begin and end the work area at the playhead. Play stays inside it"],
      ["[ and ]", "In Motion: start or end the picked layers at the playhead, sliding them"],
      ["Option [ and ]", "In Motion: trim the picked layers to the playhead"],
      ["` or ~", "Make the timeline fill the window, and bring it back"],
      ["= and -", "Zoom the timeline in and out"],
      ["\\", "Fit the timeline"],
      ["Option P, S, T or R", "Show only position, size, opacity or rotation in the timeline, for the picked layers. Again to hide it"],
      ["Option Shift P, S, T or R", "Show that one too, beside what already shows. Again to take it away"],
      ["Option U", "Show every keyframe in the timeline"],
    ],
  },
  {
    group: "Projects",
    keys: [
      ["Cmd N", "New project"],
      ["Cmd O", "Open"],
      ["Shift Cmd O", "Find a project"],
      ["Cmd S", "Save"],
      ["Shift Cmd S", "Save a version"],
      ["Cmd ,", "Settings"],
      ["Shift Cmd F", "Send feedback"],
    ],
  },
];

/** A shortcut as this computer writes it. */
/** Whether Duet runs on a Mac: Cmd and Option there, Ctrl and Alt on Windows. */
export const MAC = typeof navigator !== "undefined" && /Mac/.test(navigator.platform);
/** Whether Duet runs on Windows, where it draws its own title bar with the menu in it (#433). A Mac keeps its menu in the menu bar at the top of the screen. */
export const WIN = typeof navigator !== "undefined" && /Win/.test(navigator.platform);

export const keyText = (keys: string, mac: boolean) => (mac ? keys : keys.replace(/\bCmd\b/g, "Ctrl").replace(/\bOption\b/g, "Alt"));
/** A shortcut written the way this computer says it, for tips and words in the interface (#197): Cmd Option K on a Mac, Ctrl Alt K on Windows. */
export const keyWords = (k: string) => keyText(k, MAC);
/** Each computer's own name for where files are shown (#197). */
export const SHOW_FILE = MAC ? "Show in Finder" : WIN ? "Show in Explorer" : "Show in folder";
