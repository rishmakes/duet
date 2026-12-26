import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@tauri-apps/api/core", () => ({ invoke: async () => undefined }));

import { allowAllFrom, answerApproval, askAgain, askDesigner, declineAllWaiting, getChat, setMinimized } from "../ai/chat";
import { ASK_WAIT_MS, ask, outOfChat, tellsComputer } from "../ai/tools";
import { closePage, goHome } from "./pages";
import AskBox from "./AskBox";

const box = () => renderToStaticMarkup(createElement(AskBox));
const last = () => getChat().messages.slice(-1)[0];

// a question only in the chat was missed when the designer was not looking at it, and the AI waited (#521)
describe("a question the designer would not see in the chat", () => {
  it("shows in the middle of Duet, and answering it there answers the chat's question", async () => {
    const asked = askDesigner("Export Frame 1 as a video", "Claude Code (outside)", true);
    const html = box();
    expect(html).toContain("Claude Code, from its own window wants to: Export Frame 1 as a video");
    expect(html).toContain("Allow all from Claude Code");
    answerApproval(getChat().asking[0].id, true);
    expect(await asked).toBe(true);
    expect(getChat().asking).toHaveLength(0);
    expect(last().approval?.status).toBe("allowed");
    expect(box()).toBe("");
  });

  it("lines several up, oldest first, and says how many more wait", async () => {
    const one = askDesigner("Delete Rectangle 1", "Antigravity (outside)", true);
    const two = askDesigner("Bring in photo.jpg", "Antigravity (outside)", true);
    expect(box()).toContain("Delete Rectangle 1");
    expect(box()).toContain("One more question waits.");
    answerApproval(getChat().asking[0].id, false);
    expect(await one).toBe(false);
    expect(box()).toContain("Bring in photo.jpg");
    declineAllWaiting();
    expect(await two).toBe(false);
    expect(getChat().asking).toHaveLength(0);
  });

  it("is for an AI in its own window, a folded chat, or a page over the work; not for the open chat", () => {
    setMinimized(false);
    closePage();
    expect(outOfChat("Claude Code")).toBe(false);
    expect(outOfChat("Claude Code (outside)")).toBe(true);
    setMinimized(true);
    expect(outOfChat("Claude Code")).toBe(true);
    setMinimized(false);
    goHome();
    expect(outOfChat("Claude Code")).toBe(true);
    closePage();
  });

  it("stays in the chat only when the chat is in view", async () => {
    const asked = askDesigner("Delete Rectangle 1", "Claude Code");
    expect(getChat().asking).toHaveLength(0);
    expect(box()).toBe("");
    declineAllWaiting();
    await asked;
  });
});

describe("Allow all", () => {
  it("allows this question and the AI's other waiting ones, then stops asking that AI until asked again", async () => {
    const one = askDesigner("Delete Rectangle 1", "Codex (outside)", true);
    const two = askDesigner("Delete Rectangle 2", "Codex (outside)", true);
    const other = askDesigner("Delete Ellipse 1", "Antigravity (outside)", true);
    allowAllFrom(getChat().asking[0].id, "Codex (outside)");
    expect(await one).toBe(true);
    expect(await two).toBe(true);
    expect(getChat().asking.map((a) => a.summary)).toEqual(["Delete Ellipse 1"]);
    const before = getChat().messages.length;
    expect(await askDesigner("Delete Rectangle 3", "Codex (outside)", true)).toBe(true);
    expect(getChat().messages.length).toBe(before);
    askAgain("Codex (outside)");
    const again = askDesigner("Delete Rectangle 4", "Codex (outside)", true);
    expect(last().approval?.status).toBe("waiting");
    declineAllWaiting();
    expect(await again).toBe(false);
    expect(await other).toBe(false);
  });
});

// with Duet behind other apps, a question in Duet was not enough either (#521)
describe("a notification from the computer", () => {
  it("comes with a question only while the designer is in another app, and never for a trusted AI", async () => {
    const was = globalThis.document;
    let focused = true;
    globalThis.document = { hasFocus: () => focused } as unknown as Document;
    try {
      expect(tellsComputer("Claude Code (outside)")).toBe(false);
      focused = false;
      expect(tellsComputer("Claude Code (outside)")).toBe(true);
      const asked = askDesigner("Delete Rectangle 1", "Zed (outside)", true);
      allowAllFrom(getChat().asking[0].id, "Zed (outside)");
      await asked;
      expect(tellsComputer("Zed (outside)")).toBe(false);
      askAgain("Zed (outside)");
    } finally {
      globalThis.document = was;
    }
  });
});

// an AI in its own window waited on an unanswered question without end, and looked stuck (#521)
describe("an AI in its own window, waiting on the designer", () => {
  it("hears after a while that the question is still open, and asking again picks up the late answer", async () => {
    vi.useFakeTimers();
    try {
      const first = ask("Delete Rectangle 9", "Cursor (outside)");
      await vi.advanceTimersByTimeAsync(ASK_WAIT_MS);
      expect(await first).toBe(null);
      // the question stays open, once, and the designer answers it later
      expect(getChat().asking.filter((q) => q.summary === "Delete Rectangle 9")).toHaveLength(1);
      answerApproval(getChat().asking[0].id, true);
      await vi.advanceTimersByTimeAsync(0);
      expect(await ask("Delete Rectangle 9", "Cursor (outside)")).toBe(true);
      // used once: the next time it is asked afresh
      const again = ask("Delete Rectangle 9", "Cursor (outside)");
      await vi.advanceTimersByTimeAsync(0);
      expect(getChat().asking.filter((q) => q.summary === "Delete Rectangle 9")).toHaveLength(1);
      declineAllWaiting();
      expect(await again).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("asking again while it still waits joins the same question, not a second one", async () => {
    vi.useFakeTimers();
    try {
      const first = ask("Delete Ellipse 9", "Cursor (outside)");
      await vi.advanceTimersByTimeAsync(ASK_WAIT_MS);
      expect(await first).toBe(null);
      const second = ask("Delete Ellipse 9", "Cursor (outside)");
      await vi.advanceTimersByTimeAsync(1000);
      expect(getChat().asking.filter((q) => q.summary === "Delete Ellipse 9")).toHaveLength(1);
      answerApproval(getChat().asking[0].id, false);
      expect(await second).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("Duet's own chat keeps waiting, since its question is in the chat the designer is using", async () => {
    vi.useFakeTimers();
    try {
      let done = false;
      const asked = ask("Delete Star 9", "Claude Code").then((a) => ((done = true), a));
      await vi.advanceTimersByTimeAsync(ASK_WAIT_MS * 3);
      expect(done).toBe(false);
      declineAllWaiting();
      expect(await asked).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
