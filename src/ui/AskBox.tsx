import { allowAllFrom, answerApproval, useChat } from "../ai/chat";
import { plainName, toolLabel } from "../ai/who";

/**
 * A question the designer would not see in the chat, in the middle of Duet (#521): from an AI working in its own window,
 * or while the chat is folded away or under a page. Only in the chat, it was never seen and the AI waited without end.
 * Allow and Not now answer the same question the chat shows; Allow all trusts that AI until Duet closes.
 * Several wait their turn, oldest first.
 */
export default function AskBox() {
  const ask = useChat((s) => s.asking[0]);
  const more = useChat((s) => s.asking.length - 1);
  if (!ask) return null;
  return (
    <div className="sheet-back" data-name="ask-box">
      <div className="sheet" role="dialog" aria-label="Duet is asking">
        <div className="sheet-title">Duet is asking</div>
        <p className="sheet-lead">
          {ask.by ? `${toolLabel(ask.by)} wants to: ` : ""}{ask.summary}
        </p>
        {more > 0 && <p className="sheet-lead">{more === 1 ? "One more question waits." : `${more} more questions wait.`}</p>}
        <div className="sheet-actions">
          <button className="mini" onClick={() => answerApproval(ask.id, false)}>
            Not now
          </button>
          {ask.by && (
            <button className="mini" title="Allow this and everything from this AI until Duet closes" onClick={() => allowAllFrom(ask.id, ask.by)}>
              Allow all from {plainName(ask.by)}
            </button>
          )}
          <button className="mini primary" autoFocus onClick={() => answerApproval(ask.id, true)}>
            Allow
          </button>
        </div>
      </div>
    </div>
  );
}
