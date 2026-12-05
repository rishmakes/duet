import { beforeAll, describe, expect, it, vi } from "vitest";
import { emptyDoc } from "../document/types";
import { serializeDoc } from "../document/serialize";

const design = serializeDoc(emptyDoc());
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string, args?: { path?: string }) => {
    if (cmd === "path_exists") return !args?.path?.endsWith(".json") || args.path.endsWith("design.json");
    if (cmd === "is_directory") return false;
    if (cmd === "unpack_project") return "/work/ai-poster";
    if (cmd === "read_text_file") return design;
    if (cmd === "git_history") return [];
    return undefined;
  }),
}));
vi.mock("../ui/dialog", () => ({ ask: vi.fn(), message: vi.fn(), open: vi.fn(), save: vi.fn(), showDialogsInWindow: vi.fn() }));

describe("an AI opens a file off screen (#461)", () => {
  beforeAll(() => {
    // Duet's own window, as the app has it
    const win = new EventTarget() as EventTarget & Record<string, unknown>;
    win.__TAURI_INTERNALS__ = {};
    vi.stubGlobal("window", win);
  });

  it("opens it in a tab of its own and leaves the screen as it was", async () => {
    const { openInBackground, getTabs } = await import("./project");
    const { getState, isParked, parkedState } = await import("../state/store");
    const before = getState();
    expect(await openInBackground("/files/AI poster.duet")).toBe(true);
    expect(getState().project).toBe(before.project);
    expect(getState().timeline).toBe(before.timeline);
    expect(isParked("/files/AI poster.duet")).toBe(true);
    expect(parkedState("/files/AI poster.duet")?.project).toMatchObject({ path: "/work/ai-poster", name: "AI poster", status: "saved" });
    expect(getTabs()).toContain("/files/AI poster.duet");
  });

  it("does nothing more when the file is already open", async () => {
    const { openInBackground, getTabs } = await import("./project");
    const tabs = getTabs().length;
    expect(await openInBackground("/files/AI poster.duet")).toBe(true);
    expect(getTabs().length).toBe(tabs);
  });
});
