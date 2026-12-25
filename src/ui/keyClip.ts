import { MOVING } from "../document/types";
import type { Doc, Key, Moving } from "../document/types";
import type { AddKeysArgs } from "../commands";

/**
 * Keyframes on the clipboard (#176). Copy keeps their values, their easing and the time between them;
 * Paste puts them down at the playhead. They travel as tagged text, so a later Copy of anything else
 * simply replaces them, as on any clipboard.
 */

export interface KeyClip {
  duetKeys: 1;
  /** dt is seconds after the first copied keyframe. */
  keys: { from: string; prop: Moving; dt: number; v: number; ease: Key["ease"]; curve?: Key["curve"] }[];
}

/** A keyframe picked on the timeline: a thing, a second, and the properties keyed there (all of them if left out). */
export interface PickedKey {
  id: string;
  t: number;
  props?: Moving[];
}

const near = (a: number, b: number) => Math.abs(a - b) <= 0.004;

export function copyKeys(doc: Doc, picked: PickedKey[]): KeyClip | null {
  const found: { from: string; prop: Moving; t: number; key: Key }[] = [];
  for (const p of picked) {
    const el = doc.elements[p.id];
    if (!el) continue;
    for (const prop of p.props ?? MOVING) {
      const key = el.keys[prop]?.find((k) => near(k.t, p.t));
      if (key && !found.some((f) => f.from === p.id && f.prop === prop && near(f.t, key.t))) found.push({ from: p.id, prop, t: key.t, key });
    }
  }
  if (!found.length) return null;
  const first = Math.min(...found.map((f) => f.t));
  return {
    duetKeys: 1,
    keys: found.map((f) => ({ from: f.from, prop: f.prop, dt: Math.round((f.t - first) * 1000) / 1000, v: f.key.v, ease: f.key.ease, ...(f.key.curve ? { curve: f.key.curve } : {}) })),
  };
}

/**
 * Where a paste lands, starting at the playhead. Keyframes from one thing go onto every picked thing (onto
 * that same thing when nothing is picked). Keyframes from several things go back onto those same things.
 */
export function pasteKeys(clip: KeyClip, selection: string[], at: number): AddKeysArgs["keys"] {
  const sources = [...new Set(clip.keys.map((k) => k.from))];
  const onto = (from: string) => (sources.length === 1 && selection.length ? selection : [from]);
  return clip.keys.flatMap((k) => onto(k.from).map((id) => ({ id, prop: k.prop, t: Math.round((at + k.dt) * 1000) / 1000, v: k.v, ease: k.ease, ...(k.curve ? { curve: k.curve } : {}) })));
}

export const keyClipToText = (clip: KeyClip) => JSON.stringify(clip);

/** Clipboard text back into keyframes, or null when it is anything else. */
export function textToKeyClip(text: string): KeyClip | null {
  if (!text.startsWith('{"duetKeys"')) return null;
  try {
    const c = JSON.parse(text) as Partial<KeyClip>;
    if (c.duetKeys !== 1 || !Array.isArray(c.keys)) return null;
    const keys = c.keys.filter((k) => k && typeof k.from === "string" && MOVING.includes(k.prop) && Number.isFinite(k.dt) && Number.isFinite(k.v));
    return keys.length ? { duetKeys: 1, keys } : null;
  } catch {
    return null;
  }
}

/** The second of the next keyframe after t (dir 1), or the one before it (dir -1), on these things. Null when there is none. */
export function nextKeyTime(doc: Doc, ids: string[], t: number, dir: 1 | -1): number | null {
  const times = ids.flatMap((id) => {
    const el = doc.elements[id];
    return el ? MOVING.flatMap((p) => (el.keys[p] ?? []).map((k) => k.t)) : [];
  });
  const ahead = times.filter((x) => (dir === 1 ? x > t + 0.004 : x < t - 0.004));
  if (!ahead.length) return null;
  return dir === 1 ? Math.min(...ahead) : Math.max(...ahead);
}
