import { soundOff } from "../document/tracks";
import type { El } from "../document/types";
import { dispatch } from "../state/store";

/** Turn the sound of these clips off, or on again when none of them is heard. The same switch in Properties, in Volume under the timeline and in Motion (#399). */
export function switchSound(els: El[]) {
  const on = els.every(soundOff);
  dispatch("set_props", { ids: els.map((el) => el.id), props: { muted: !on }, label: on ? "Sound on" : "Sound off" });
}
