import type { ReactNode } from "react";

/**
 * The right panel, one piece for every kind of it: the top bar, which never moves, and the body under it,
 * the only part that scrolls, so the scroll bar starts under the top bar (#489).
 * `scrolls` false for a body that scrolls its own insides, like the chat.
 */
export default function RightPanel({ top, children, className, name, scrolls = true }: {
  top: ReactNode;
  children: ReactNode;
  className?: string;
  name?: string;
  scrolls?: boolean;
}) {
  return (
    <aside className={`right${className ? ` ${className}` : ""}`} data-name={name}>
      {top}
      <div className={scrolls ? "right-body" : "right-body still"}>{children}</div>
    </aside>
  );
}
