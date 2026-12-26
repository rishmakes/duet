import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@tauri-apps/api/core", () => ({ invoke: async () => undefined }));

import { answerApproval, askDesigner, declineAllWaiting, getChat } from "../ai/chat";
import AskBox from "./AskBox";

const box = () => renderToStaticMarkup(createElement(AskBox));

// an outside AI's question sat only in Duet's chat, which that designer never looks at, and the AI waited (#521)
describe("a question from an AI in its own window", () => {
  it("shows in the middle of Duet, and answering it there answers the chat's question", async () => {
    const asked = askDesigner("Export Frame 1 as a video", "Claude Code (outside)");
    expect(getChat().asking).toHaveLength(1);
    const html = box();
    expect(html).toContain("Claude Code, from its own window wants to: Export Frame 1 as a video");
    expect(html).toContain("Allow");
    answerApproval(getChat().asking[0].id, true);
    expect(await asked).toBe(true);
    expect(getChat().asking).toHaveLength(0);
    expect(getChat().messages.slice(-1)[0].approval?.status).toBe("allowed");
    expect(box()).toBe("");
  });

  it("lines several up, oldest first, and says how many more wait", async () => {
    const one = askDesigner("Delete Rectangle 1", "Antigravity (outside)");
    const two = askDesigner("Bring in photo.jpg", "Antigravity (outside)");
    expect(box()).toContain("Delete Rectangle 1");
    expect(box()).toContain("One more question waits.");
    answerApproval(getChat().asking[0].id, false);
    expect(await one).toBe(false);
    expect(box()).toContain("Bring in photo.jpg");
    declineAllWaiting();
    expect(await two).toBe(false);
    expect(getChat().asking).toHaveLength(0);
  });

  it("stays in the chat only when Duet's own chat asks, as the designer is looking there", async () => {
    const asked = askDesigner("Delete Rectangle 1", "Claude Code");
    expect(getChat().asking).toHaveLength(0);
    expect(box()).toBe("");
    declineAllWaiting();
    await asked;
  });
});
