/**
 * Whose hand it was, in Duet dev only: every click, double click, right click, key and drop, marked as the designer's
 * or a test tool's. The browser marks each event itself: one from a real mouse or keyboard is trusted, one made by code
 * (the dev_ tools press and type that way) is not. So an agent checking Duet can tell when the designer stepped in, and
 * whose step each "you" in the history is, instead of seeing only the result.
 */

export type Who = "designer" | "test tool";

export interface Hand {
  at: number;
  who: Who;
  kind: string;
  what: string;
}

const KEPT = 200;
const hands: Hand[] = [];
let watching = false;

/** The words a person would use for what was pressed: its label, hint or name in the interface, else its text. */
export function describeTarget(el: Element | null): string {
  for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) {
    const words = e.getAttribute("aria-label") || e.getAttribute("title") || e.getAttribute("data-name");
    if (words) return words.trim().slice(0, 60);
    if (e instanceof HTMLButtonElement || e.getAttribute("role") === "button") break;
  }
  const text = (el?.textContent ?? "").replace(/\s+/g, " ").trim();
  return text ? text.slice(0, 40) : (el?.tagName.toLowerCase() ?? "nothing");
}

const keyName = (e: KeyboardEvent) => [e.metaKey && "cmd", e.ctrlKey && "ctrl", e.altKey && "alt", e.shiftKey && "shift", e.key === " " ? "space" : e.key].filter(Boolean).join("+");
const ONLY_HELD = new Set(["Meta", "Control", "Alt", "Shift"]);

function note(e: Event) {
  const kind = e.type === "pointerdown" ? ((e as PointerEvent).button === 2 ? "right press" : "press") : e.type === "dblclick" ? "double click" : e.type === "contextmenu" ? "menu" : e.type;
  if (e instanceof KeyboardEvent && ONLY_HELD.has(e.key)) return;
  const what = e instanceof KeyboardEvent ? keyName(e) : describeTarget(e.target instanceof Element ? e.target : null);
  hands.push({ at: Date.now(), who: e.isTrusted ? "designer" : "test tool", kind, what });
  if (hands.length > KEPT) hands.shift();
}

/** Start keeping whose hand each press was. Called once with the other dev watchers. */
export function watchHands() {
  if (watching || typeof window === "undefined") return;
  watching = true;
  for (const type of ["pointerdown", "dblclick", "contextmenu", "keydown", "drop"]) window.addEventListener(type, note, { capture: true, passive: true });
}

/** The presses kept, newest last. */
export const handsSince = (from = 0): Hand[] => hands.filter((h) => h.at >= from);

/** How long before a step its press may be and still be the one that made it. */
const WITHIN = 3000;
/**
 * Whose step a "you" in the history is: the hand of the newest press before it, if one came close enough. Null when no
 * press came just before, such as a step made when a file opened.
 */
export function whoseStep(time: number, list: Hand[]): Who | null {
  for (let i = list.length - 1; i >= 0; i--) {
    const h = list[i];
    if (h.at > time) continue;
    return time - h.at <= WITHIN ? h.who : null;
  }
  return null;
}

/** The presses as lines an agent reads: the time, whose hand, what kind, and what it was on. */
export function handLines(list: Hand[]): string {
  if (!list.length) return "No presses since then.";
  return list.map((h) => `${new Date(h.at).toTimeString().slice(0, 8)} ${h.who === "designer" ? "DESIGNER" : "tool"}  ${h.kind}: ${h.what}`).join("\n");
}
