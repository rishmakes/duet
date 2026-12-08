import { describe, expect, it, vi } from "vitest";
vi.mock("./dialog", () => ({ open: vi.fn() }));
import { DUET_EXPORTS, folderName } from "./exportFolder";

describe("folder names in the Export menu", () => {
  it("names Duet's own folder when none was chosen", () => {
    expect(folderName()).toBe(DUET_EXPORTS);
  });
  it("shows the last three parts, on the Mac and on Windows", () => {
    expect(folderName("/Users/rish/Documents/Duet/Exports")).toBe("Documents › Duet › Exports");
    expect(folderName("C:\\Users\\Soumya\\Videos\\Reels\\")).toBe("Soumya › Videos › Reels");
    expect(folderName("D:/Work\\Clients/Mercury")).toBe("Work › Clients › Mercury");
  });
});
