/** Which AI tool is at work. Each one says a short name for itself when it connects; this turns it into the name a designer knows. */

const KNOWN: [RegExp, string][] = [
  [/claude[\s-]*code/i, "Claude Code"],
  [/claude/i, "Claude"],
  [/antigravity|^agy\b|jetski/i, "Antigravity"],
  [/codex/i, "Codex"],
  [/cursor/i, "Cursor"],
  [/opencode/i, "OpenCode"],
  [/gemini/i, "Gemini"],
  [/copilot|vscode|visual studio code/i, "VS Code"],
  [/windsurf/i, "Windsurf"],
  [/zed/i, "Zed"],
];

/** A tool started from Duet's own chat marks itself this way, so it is not taken for one working from outside. */
export const FROM_CHAT = "chat:";

export const fromChat = (client: string | null | undefined) => !!client && client.startsWith(FROM_CHAT);

/** What an AI from outside that did not say its name is called (#521). */
export const NAMELESS = "An AI tool";

/**
 * Who is calling Duet's tools: the name a designer knows, or NAMELESS for an AI from outside that gave none. Duet's own
 * chat always marks the AI it starts, so a call with no name is from outside, and its questions must reach the designer
 * (#521); taken for the chat's, they waited in the chat and its AI was never told. Undefined only for the chat's own.
 */
export const callerName = (client: string | null | undefined) => toolName(client) ?? (fromChat(client) ? undefined : NAMELESS);

/** Added to the name kept on a step when the AI worked from its own window, not from Duet's chat. */
export const OUTSIDE = " (outside)";
export const isOutside = (by: string | null | undefined) => !!by && by.endsWith(OUTSIDE);
/** The name without that mark. */
export const plainName = (by: string) => (by.endsWith(OUTSIDE) ? by.slice(0, -OUTSIDE.length) : by);
/** The tool, said for a designer: "Claude Code", or "Claude Code, from its own window". */
export const toolLabel = (by: string) => (isOutside(by) ? `${plainName(by)}, from its own window` : by);

/** The name to show for an AI tool, or undefined when it did not say who it is. */
export function toolName(client: string | null | undefined): string | undefined {
  const raw = (client ?? "").replace(FROM_CHAT, "").trim();
  if (!raw) return undefined;
  for (const [like, name] of KNOWN) if (like.test(raw)) return name;
  // an unknown tool keeps its own name, tidied: "my-mcp-client" reads "My mcp client"
  const words = raw.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
  return words.charAt(0).toUpperCase() + words.slice(1);
}
