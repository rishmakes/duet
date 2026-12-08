import { describe, expect, it } from "vitest";
import { oneAtATime } from "./scene";

describe("drawings with footage take turns (#484)", () => {
  it("never lets a second drawing read its clips while the first is still drawing", async () => {
    const steps: string[] = [];
    const tick = () => new Promise((r) => setTimeout(r, 1));
    const drawing = (name: string) =>
      oneAtATime(async () => {
        steps.push(`${name} reads`);
        await tick();
        steps.push(`${name} draws`);
        return name;
      });
    expect(await Promise.all([drawing("a"), drawing("b")])).toEqual(["a", "b"]);
    expect(steps).toEqual(["a reads", "a draws", "b reads", "b draws"]);
  });

  it("goes on after a drawing that failed", async () => {
    await expect(oneAtATime(async () => Promise.reject(new Error("file gone")))).rejects.toThrow("file gone");
    expect(await oneAtATime(async () => "next")).toBe("next");
  });
});
