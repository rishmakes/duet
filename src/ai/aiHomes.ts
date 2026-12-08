/**
 * Where each AI from outside works, kept in Duet's saved settings so it survives a restart (#491).
 * Duet holds one half of the handshake: this note. The AI's go-between holds the other: it says
 * which session it is and which folder its AI works from, and that does not change when Duet restarts.
 */

/** Who an AI is beyond its tool's name: its go-between's session, and the folder its AI works from. */
export interface Seat {
  bridge?: string;
  place?: string;
}

/** One AI's project, as kept between restarts. */
export interface HomeNote extends Seat {
  by: string;
  file: string;
  at: number;
  chosen?: boolean;
}

/** An AI quiet for this long is taken to have finished. When it comes back it works on the project on screen. */
export const HOME_KEPT_MS = 10 * 60 * 1000;
/** A project the AI chose itself is kept this long after its last step. */
export const CHOSEN_KEPT_MS = 24 * 60 * 60 * 1000;
const MOST = 30;

/** "<session>@<folder>", as the go-between sends it, the folder written safely for a header. */
export function readSeat(raw: string | null | undefined): Seat {
  if (!raw) return {};
  const at = raw.indexOf("@");
  const bridge = (at < 0 ? raw : raw.slice(0, at)).trim();
  let place = at < 0 ? "" : raw.slice(at + 1);
  try {
    place = decodeURIComponent(place);
  } catch {
    /* kept as it came */
  }
  return { ...(bridge ? { bridge } : {}), ...(place ? { place } : {}) };
}

/** The key an AI's project is kept under while Duet runs: one per go-between, so two windows of one tool keep their own. */
export const homeKey = (by: string, seat: Seat) => (seat.bridge ? `${by}#${seat.bridge}@${seat.place ?? ""}` : by);

const sameSeat = (n: HomeNote, by: string, seat: Seat) => n.by === by && n.bridge === seat.bridge && n.place === seat.place;
const fresh = (n: HomeNote, now: number) => now - n.at < (n.chosen ? CHOSEN_KEPT_MS : HOME_KEPT_MS);

/** The note an AI comes back to: its own session first, else the same tool from the same folder, the newest. */
export function findNote(notes: HomeNote[], by: string, seat: Seat, now: number): HomeNote | undefined {
  const mine = notes.filter((n) => n.by === by && fresh(n, now));
  const own = mine.find((n) => sameSeat(n, by, seat));
  if (own) return own;
  if (!seat.place) return undefined;
  return mine.filter((n) => n.place === seat.place).sort((a, b) => b.at - a.at)[0];
}

/** The notes with this one kept: it replaces the same AI's last note, and old notes go. */
export function keepNote(notes: HomeNote[], note: HomeNote): HomeNote[] {
  const others = notes.filter((n) => !sameSeat(n, note.by, note) && fresh(n, note.at));
  return [note, ...others].slice(0, MOST);
}

/** The notes without this AI's. */
export const dropNote = (notes: HomeNote[], note: HomeNote) => notes.filter((n) => !sameSeat(n, note.by, note));
