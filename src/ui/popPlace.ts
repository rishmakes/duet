/** The widest box that opens from the bar under the timeline, so a box near the right edge still fits (#535). */
const POP_WIDTH = 320;

/** Where a box goes: its left edge on its button's, its bottom a little above the button, kept inside the window. */
export function popPlace(button: { left: number; top: number }, windowWidth: number, windowHeight: number): { left: number; bottom: number } {
  return { left: Math.max(8, Math.min(button.left, windowWidth - POP_WIDTH - 8)), bottom: windowHeight - button.top + 6 };
}
