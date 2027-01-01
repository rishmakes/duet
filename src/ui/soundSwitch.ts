import { soundOff, trackOf } from "../document/tracks";
import type { Doc, El } from "../document/types";
import { dispatch } from "../state/store";

/** Turn the sound of these clips off, or on again when none of them is heard. The same switch in Properties, in Volume under the timeline and in Motion (#399). */
export function switchSound(els: El[]) {
  const on = els.every(soundOff);
  dispatch("set_props", { ids: els.map((el) => el.id), props: { muted: !on }, label: on ? "Sound on" : "Sound off" });
}

/** What a layer's speaker in Motion shows: its own sound on or off, or that its whole track is off in Edit, which says more than its own switch and leaves it as it is (#399). */
export const layerSound = (doc: Doc, el: El): "on" | "off" | "track" => (trackOf(doc, el)?.silent ? "track" : soundOff(el) ? "off" : "on");
