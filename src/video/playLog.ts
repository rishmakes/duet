import { spanOf, frameTimeAt } from "../document/time";
import type { Doc, El } from "../document/types";
import { clockNow } from "./audioClock";
import { clipMoment, clipsIn } from "./clips";

/**
 * What the last few plays looked like, picture by picture, whoever pressed Play. When someone says it froze, this says
 * where and for how long, instead of trying to make it happen again (#531). Duet dev reads it with its test tools.
 */
type Row = { now: number; heard: number; clip: string; at: number | null };
let plays: { began: Date; rows: Row[] }[] = [];
let playing = false;
/** A picture standing still, or the window stopping, this many ms is noticed. */
const STILL = 120;
const SLOW = 60;

/** Note what is on screen now. Called each time the playhead moves. */
export function notePlay(doc: Doc, scene: El | null, t: number, lead: boolean) {
  if (lead && !playing) plays = [...plays.slice(-5), { began: new Date(), rows: [] }];
  playing = lead;
  if (!lead || !scene) return;
  const el = clipsIn(doc, scene.id)
    .map((id) => doc.elements[id])
    .find((e) => e.type === "video" && t >= spanOf(e, scene).start && t < spanOf(e, scene).end);
  if (!el) return;
  const at = clipMoment(el.id);
  plays[plays.length - 1].rows.push({ now: performance.now(), heard: clockNow() ?? t, clip: el.id, at: at === null ? null : frameTimeAt(el, spanOf(el, scene).start, at) });
}

/** One play in words: how far the picture was from the voice, and where either of them stopped. */
export function playInWords(rows: Row[]): string {
  if (!rows.length) return "no clip on screen";
  const last = rows[rows.length - 1];
  // until the voice is heard, a moment after Play, the picture waits for it
  const heard = rows.filter((r) => r.heard >= rows[0].heard + 0.3 || r.heard >= last.heard);
  const off = heard.flatMap((r) => (r.at === null ? [] : [Math.round(Math.abs(r.at - r.heard) * 1000)])).sort((a, b) => a - b);
  const still: string[] = [];
  const slow: string[] = [];
  const slips: string[] = [];
  let from = rows[0];
  let lead = -Infinity;
  rows.forEach((r, i) => {
    const same = r.at === from.at && r.clip === from.clip;
    if ((!same || r === last) && r.now - from.now > STILL) still.push(`${from.heard.toFixed(2)} s for ${Math.round(r.now - from.now)} ms${from.at === null ? " (no picture yet)" : ""}`);
    if (!same) from = r;
    if (i && r.now - rows[i - 1].now > SLOW) slow.push(`${r.heard.toFixed(2)} s for ${Math.round(r.now - rows[i - 1].now)} ms`);
    // the voice's clock moves in steps, so it is behind the real one only when it stays behind
    const ahead = Math.max(...rows.slice(i, i + 6).map((x) => x.heard - x.now / 1000));
    if (lead - ahead > 0.02) slips.push(`${r.heard.toFixed(2)} s by ${Math.round((lead - ahead) * 1000)} ms`);
    lead = lead - ahead > 0.02 ? ahead : Math.max(lead, ahead);
  });
  const part = (n: number) => off[Math.min(off.length - 1, Math.floor(off.length * n))] ?? "?";
  const seconds = (last.now - rows[0].now) / 1000 || 1;
  return [
    `${rows[0].heard.toFixed(2)} to ${last.heard.toFixed(2)} s, ${Math.round(rows.length / seconds)} pictures a second`,
    `from the voice: half within ${part(0.5)} ms, 1 in 20 worse than ${part(0.95)}, worst ${part(1)}`,
    `picture stood still: ${still.join(", ") || "never"}`,
    `window stopped: ${slow.join(", ") || "never"}`,
    `voice slipped: ${slips.join(", ") || "never"}`,
  ].join("; ");
}

export const lastPlays = () => plays.map((p) => `${p.began.toTimeString().slice(0, 8)}: ${playInWords(p.rows)}`);
