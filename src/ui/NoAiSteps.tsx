import { openUrl } from "@tauri-apps/plugin-opener";
import { useState } from "react";
import { detectAgent } from "../ai/agent";
import { AGENTS } from "../ai/chat";
import { CONNECT_GUIDE } from "./menuList";

/**
 * What the chat shows when no AI app is found on this computer (#20): numbered steps in plain words, a button for
 * each AI app's own page, and a button to look again once it is installed, so no restart is needed.
 */
export default function NoAiSteps() {
  const [looking, setLooking] = useState(false);
  const apps = AGENTS.filter((a) => a.runnable);
  return (
    <div className="m no-ai" data-name="no-ai-steps">
      <div>Duet works with an AI app you already use, so it costs nothing extra. None is on this computer yet. Three steps:</div>
      <ol>
        <li>
          Get one of these AI apps:
          <span className="no-ai-apps">
            {apps.map((a) => (
              <button key={a.id} className="mini" data-name={`get-${a.id}`} onClick={() => void openUrl(a.install)}>
                Get {a.name}
              </button>
            ))}
          </span>
        </li>
        <li>Open it once and sign in with your account. Its page shows how.</li>
        <li>
          Come back here and press{" "}
          <button
            className="mini primary"
            data-name="look-again"
            disabled={looking}
            onClick={() => {
              setLooking(true);
              void detectAgent().finally(() => setLooking(false));
            }}
          >
            {looking ? "Looking…" : "Look again"}
          </button>
        </li>
      </ol>
      <button className="link-like" data-name="connect-guide" onClick={() => void openUrl(CONNECT_GUIDE)}>
        The same steps on the Duet website
      </button>
    </div>
  );
}
