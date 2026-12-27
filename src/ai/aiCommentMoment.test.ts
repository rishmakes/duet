import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: async () => undefined }));

import { callTool } from "./tools";
import { setMode } from "./chat";
import { runCommand } from "../commands";
import { emptyDoc } from "../document/types";
import { currentDoc, loadDoc, resetStore, setClock } from "../state/store";

describe("a note the AI pins (#386)", () => {
  beforeEach(() => {
    resetStore();
    setMode("auto");
    let doc = runCommand(emptyDoc(), "create_element", { type: "frame", id: "f", x: 0, y: 0, width: 1920, height: 1080 });
    doc = runCommand(doc, "set_duration", { id: "f", seconds: 10 });
    loadDoc(doc);
  });

  it("belongs to the moment the playhead is on while a video is open", async () => {
    setClock({ scene: "f", t: 4.25 });
    await callTool("add_comment", { x: 100, y: 100, text: "This cut feels early" });
    const c = currentDoc().comments?.slice(-1)[0];
    expect(c?.by).toBe("ai");
    expect(c?.scene).toBe("f");
    expect(c?.t).toBe(4.25);
  });

  it("stays a spot on the page when no video is open", async () => {
    await callTool("add_comment", { x: 100, y: 100, text: "Too tight here" });
    const c = currentDoc().comments?.slice(-1)[0];
    expect(c?.scene).toBeUndefined();
    expect(c?.t).toBeUndefined();
  });
});
