import type { Tool } from "../state/store";

const TOOL_KEYS: Record<string, Tool> = { v: "move", f: "frame", r: "rect", o: "ellipse", t: "text", h: "hand", p: "pen", z: "zoom", c: "comment" };
const PHOTO_KEYS: Record<string, Tool> = { b: "brush", e: "eraser" };

/**
 * The tool a letter picks on the canvas, or null. Only the plain letter picks: with Shift, Option, Command or
 * Control it is another shortcut (Shift P in the timeline once gave the pen, #69). Brush and eraser are Photo's.
 */
export function toolForKey(key: string, held: { shift: boolean; alt: boolean; mod: boolean }, photo: boolean): Tool | null {
  if (held.shift || held.alt || held.mod) return null;
  const k = key.toLowerCase();
  return TOOL_KEYS[k] ?? (photo ? PHOTO_KEYS[k] : undefined) ?? null;
}
