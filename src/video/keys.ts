import { currentDoc, getState } from "../state/store";
import { sceneOf } from "../document/time";
import { getLayout, setLayout, type Dock } from "../ui/layout";

/**
 * The After Effects habits, with Option (Alt on Windows) because the letters alone pick tools and S splits.
 * Option and A, P, S, T or R shows only the anchor point, position, scale, opacity or rotation in the timeline, for the picked layers
 * (every layer when none is picked); pressed again it hides it. Option Shift and the letter adds that property to
 * what shows, or takes it away, as Shift P does in After Effects (#69). Option U opens every layer that moves,
 * one row for each kind of change. Keyframes are added by hand.
 */
const GROUPS: Record<string, string> = { KeyA: "Anchor point", KeyP: "Position", KeyS: "Scale", KeyT: "Opacity", KeyR: "Rotation" };

type Reveal = Dock["keyReveal"];

/** What shows after Option (and Shift, when `adding`) with a letter for `group`, on `ids` (empty for every layer). */
export function nextReveal(was: Reveal, group: string, ids: string[], adding: boolean): Reveal {
  const on = ids.length ? ids : null;
  const sameLayers = !!was && (was.ids ?? []).join() === ids.join();
  if (!adding) return sameLayers && was!.groups.length === 1 && was!.groups[0] === group ? null : { groups: [group], ids: on };
  const groups = sameLayers ? was!.groups : [];
  const next = groups.includes(group) ? groups.filter((g) => g !== group) : [...groups, group];
  return next.length ? { groups: next, ids: on } : null;
}

let wired = false;
export function wireKeys() {
  if (wired) return;
  wired = true;
  window.addEventListener(
    "keydown",
    (e) => {
      if (!e.altKey || e.metaKey || e.ctrlKey) return;
      const s = getState();
      const scene = s.clock.scene;
      if (!scene) return;
      if (e.code === "KeyU" && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        setLayout({ keysOpen: !getLayout().keysOpen, keyReveal: null });
        return;
      }
      const group = GROUPS[e.code];
      if (!group) return;
      e.preventDefault();
      e.stopPropagation();
      const doc = currentDoc(s);
      const ids = s.selection.filter((id) => id !== scene && sceneOf(doc, id)?.id === scene);
      setLayout({ keyReveal: nextReveal(getLayout().keyReveal, group, ids, e.shiftKey) });
    },
    true,
  );
}
