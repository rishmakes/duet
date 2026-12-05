import { useEffect, useState, useSyncExternalStore } from "react";
import { onAiStep } from "../state/store";
import { nameAgentsIn, namesIn } from "./chat";
import { nameOf } from "./names";
import { agentColour } from "./colours";

/**
 * Which AI last changed each open file, and when, so Home and the projects list can say
 * "Maple working" and later "Maple finished · 5 min ago" until the designer looks. Kept while
 * Duet is open.
 */

/** An AI that has changed nothing for this long has finished. */
export const QUIET_MS = 2 * 60 * 1000;

interface Seen {
  by: string;
  /** Its last change. */
  at: number;
  /** When the designer last had this file on screen. */
  looked: number;
}

const files = new Map<string, Seen>();
const listeners = new Set<() => void>();
let version = 0;
const changed = () => {
  version++;
  listeners.forEach((l) => l());
};

/** The file on screen in front of the designer. Null while Home covers it. */
let lookingAt: string | null = null;

export function noteAiChange(file: string, by: string, at = Date.now()) {
  files.set(file, { by, at, looked: file === lookingAt ? at : (files.get(file)?.looked ?? 0) });
  changed();
}

/** The designer now sees this file, or none while Home covers it. A finished sign goes once they have looked. */
export function lookAt(file: string | null, at = Date.now()) {
  lookingAt = file;
  const seen = file ? files.get(file) : undefined;
  if (seen) {
    files.set(file as string, { ...seen, looked: at });
    changed();
  }
}

/** A file was closed: its sign goes with it. */
export function forgetActivity(file: string) {
  if (files.delete(file)) changed();
}

export type AiSign = { by: string; working: true } | { by: string; working: false; at: number };

/** What the sign on a file says: an AI at work, one that finished since the designer last looked, or nothing. */
export function aiSign(file: string, now = Date.now()): AiSign | null {
  const seen = files.get(file);
  if (!seen) return null;
  if (now - seen.at < QUIET_MS) return { by: seen.by, working: true };
  return seen.looked >= seen.at ? null : { by: seen.by, working: false, at: seen.at };
}

/** "2 min ago", for a finished sign. */
export function agoShort(at: number, now = Date.now()): string {
  const min = Math.floor((now - at) / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  return h < 24 ? `${h} h ago` : `${Math.floor(h / 24)} d ago`;
}

/** The words of a file's sign, with the name the AI goes by in that file and its colour from the chat and history. Null when there is nothing to say. */
export function signWords(file: string, now = Date.now()): { who: string; text: string; working: boolean; colour: string } | null {
  const sign = aiSign(file, now);
  if (!sign) return null;
  const who = nameOf(sign.by, namesIn(file)) || "AI";
  const colour = agentColour(sign.by);
  return sign.working ? { who, text: `${who} working`, working: true, colour } : { who, text: `${who} finished · ${agoShort(sign.at, now)}`, working: false, colour };
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** A file's sign, kept up to date: it turns from working to finished by itself, and its time moves on. */
export function useAiSign(file: string) {
  useSyncExternalStore(subscribe, () => version);
  const [now, setNow] = useState(Date.now());
  const sign = aiSign(file, now);
  useEffect(() => {
    if (!sign) return;
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, [!!sign]);
  return signWords(file, Math.max(now, Date.now()));
}

// every change an AI makes in an open file is noted, and the AI is named there from its first change
onAiStep((file, by) => {
  if (!file || !by) return;
  nameAgentsIn(file, [by]);
  noteAiChange(file, by);
});
