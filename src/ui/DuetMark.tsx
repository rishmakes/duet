/**
 * Duet's mark: two rings, yours and the AI's, linked. Drawn here so it stays sharp and follows the
 * light and dark look. `working` sets them moving while an AI is at work: the rings meet, become
 * one, split and join again. With motion turned off on the computer they stay still. `colour` is
 * the AI's own colour for its ring, so the mark says which AI is at work; Duet's purple without it.
 */
export default function DuetMark({ working = false, colour = "var(--accent)" }: { working?: boolean; colour?: string }) {
  return (
    <svg className={`duet-mark ${working ? "working" : ""}`} width="22" height="16" viewBox="0 0 22 16" fill="none" strokeWidth="2.2" aria-hidden="true">
      <circle className="duet-ring-you" cx="7" cy="8" r="6" stroke="var(--text)" />
      <circle className="duet-ring-ai" cx="14.6" cy="8" r="6" stroke={colour} />
      {/* the first ring passes over the second at the bottom, so they link instead of lying on top of each other */}
      <path className="duet-ring-link" d="M11.915 11.441A6 6 0 0 1 9.536 13.438" stroke="var(--text)" />
    </svg>
  );
}
