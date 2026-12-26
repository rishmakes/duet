import { currentDoc, dispatch, getState } from "../state/store";
import { sceneOf } from "../document/time";
import type { Moving } from "../document/types";
import { getLayout, setLayout } from "../ui/layout";

/**
 * The After Effects habits, with Option because the letters alone pick tools. Option and P, S, T or R shows
 * only position, size, opacity or rotation in the timeline, for the picked layers (every layer when none is
 * picked); pressed again it hides it. Option Shift and the letter marks that property at the playhead, or
 * takes the mark away when one is there. Option U opens every layer that moves, one row for each kind of change.
 */
const MARKS: Record<string, { group: string; props: Moving[] }> = {
  KeyP: { group: "Position", props: ["x", "y"] },
  KeyS: { group: "Size", props: ["width", "height"] },
  KeyT: { group: "Opacity", props: ["opacity"] },
  KeyR: { group: "Rotation", props: ["rotation"] },
};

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
      const mark = MARKS[e.code];
      if (!mark) return;
      const doc = currentDoc(s);
      const ids = s.selection.filter((id) => id !== scene && sceneOf(doc, id)?.id === scene);
      e.preventDefault();
      e.stopPropagation();
      if (!e.shiftKey) {
        const was = getLayout().keyReveal;
        const same = was && was.group === mark.group && (was.ids ?? []).join() === ids.join();
        setLayout({ keyReveal: same ? null : { group: mark.group, ids: ids.length ? ids : null } });
        return;
      }
      if (!ids.length) return;
      const t = Math.round(s.clock.t * 1000) / 1000;
      const marked = ids.every((id) => mark.props.every((p) => doc.elements[id].keys[p]?.some((k) => Math.abs(k.t - t) < 0.004)));
      if (marked) dispatch("remove_key", { ids, props: mark.props, t });
      else dispatch("key_now", { ids, props: mark.props, t });
    },
    true,
  );
}
