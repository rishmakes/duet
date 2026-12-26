import { answerApproval, useChat } from "../ai/chat";
import { toolLabel } from "../ai/who";

/**
 * A question from an AI working from its own window, in the middle of Duet (#521). That designer works in the AI's
 * window, not Duet's chat, so a question only in the chat was never seen and the AI waited without end.
 * Allow and Not now answer the same question the chat shows; several wait their turn, oldest first.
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
          {toolLabel(ask.by)} wants to: {ask.summary}
        </p>
        {more > 0 && <p className="sheet-lead">{more === 1 ? "One more question waits." : `${more} more questions wait.`}</p>}
        <div className="sheet-actions">
          <button className="mini" onClick={() => answerApproval(ask.id, false)}>
            Not now
          </button>
          <button className="mini primary" autoFocus onClick={() => answerApproval(ask.id, true)}>
            Allow
          </button>
        </div>
      </div>
    </div>
  );
}
