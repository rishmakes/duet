import type { ReactNode } from "react";

/**
 * A side panel, one piece for both sides and every kind of panel: the top (its bar or tabs), which never moves,
 * and the body under it, the only part that scrolls, so the scroll bar starts under the top (#489, #447).
 * `scrolls` false for a body that scrolls its own insides, like the chat.
 */
export default function SidePanel({ side, top, children, className, name, scrolls = true }: {
  side: "left" | "right";
  top: ReactNode;
  children: ReactNode;
  className?: string;
  name?: string;
  scrolls?: boolean;
}) {
  return (
    <aside className={`${side}${className ? ` ${className}` : ""}`} data-name={name}>
      {top}
      <div className={scrolls ? "side-body" : "side-body still"}>{children}</div>
    </aside>
  );
}
