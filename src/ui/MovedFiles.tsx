import { useSyncExternalStore } from "react";
import { answerMovedBox, movedBox, movedVersion, subscribeMoved } from "../project/movedFiles";

/** Duet's own box for footage that moved outside Duet (#314): it asks, shows a loading line while it searches, then says what it found. */
export default function MovedFiles() {
  useSyncExternalStore(subscribeMoved, movedVersion);
  const box = movedBox();
  if (!box) return null;
  return (
    <div className="sheet-back" data-name="moved-files">
      <div className="sheet" role="dialog" aria-label="Missing footage">
        <div className="sheet-title">{box.stage === "found" ? "Found" : box.stage === "searching" ? "Searching" : "Missing footage"}</div>
        <p className="sheet-lead">{box.text}</p>
        {box.stage === "searching" && <div className="moved-loading" role="progressbar" aria-label="Searching" />}
        {(box.stage === "ask" || box.stage === "left") && (
          <div className="sheet-actions">
            <button className="mini" onClick={() => answerMovedBox(false)}>
              Later
            </button>
            <button className="mini primary" autoFocus onClick={() => answerMovedBox(true)}>
              {box.stage === "ask" ? "Search" : "Find it"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
