/**
 * The colour of whoever did something. The history line and the chat both use it, so an agent has
 * one colour everywhere: the designer is white, Duet's own AI is orange, and any AI that says its
 * name gets a colour of its own that never changes for that name.
 */
// soft colours, a little more than pastel: they say who without pulling the eye (Rish, 5 Dec 2026)
const AI_PALETTE = ["#8fd3c7", "#9cc3f0", "#e3cc8c", "#c3aeee", "#a9d69b"];

/** The agents designers meet most keep a colour of their own, the same on every computer. */
const KNOWN: Record<string, string> = { "Claude Code": "#f0a98c", Claude: "#f0a98c", Antigravity: "#8fd3c7", Codex: "#9cc3f0", Gemini: "#c3aeee", Cursor: "#e3cc8c" };

export function agentColour(name: string): string {
  if (KNOWN[name]) return KNOWN[name];
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return AI_PALETTE[(h >>> 0) % AI_PALETTE.length];
}

export function whoColour(actor: "you" | "ai", by?: string): string {
  if (actor === "you") return "var(--text)";
  // the same tool working from its own window is another AI, so it has a colour of its own
  return by ? agentColour(by) : "var(--duet)";
}
