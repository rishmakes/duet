import { describe, expect, it } from "vitest";
import { forgetWarmUp, isWarm, isWarming, takeOver, warmUp } from "./warmUp";

const player = (o: Partial<{ paused: boolean; muted: boolean; currentTime: number; fails: boolean }> = {}) => {
  const p = {
    paused: o.paused ?? true,
    muted: o.muted ?? false,
    currentTime: o.currentTime ?? 2,
    played: [] as boolean[],
    async play() {
      if (o.fails) throw new Error("not allowed");
      p.played.push(p.muted);
      p.paused = false;
      p.currentTime += 0.15;
    },
    pause() {
      p.paused = true;
    },
  };
  return p;
};
const now = () => Promise.resolve();

describe("warm-up of a freshly loaded video (#484)", () => {
  it("plays silently for an instant, then is paused, unmuted and back where it was, and warm", async () => {
    const p = player();
    expect(isWarm(p)).toBe(false);
    let told = 0;
    await warmUp(p, () => told++, now);
    expect(p.played).toEqual([true]);
    expect(p).toMatchObject({ paused: true, muted: false, currentTime: 2 });
    expect(isWarm(p)).toBe(true);
    expect(told).toBe(1);
  });

  it("is not warm when it could not play, so a still keeps waiting", async () => {
    const p = player({ fails: true });
    await warmUp(p, () => {}, now);
    expect(isWarm(p)).toBe(false);
    expect(p).toMatchObject({ paused: true, muted: false, currentTime: 2 });
  });

  it("leaves a player played for real meanwhile playing", async () => {
    const p = player();
    let go!: () => void;
    const running = warmUp(p, () => {}, () => new Promise<void>((r) => (go = r)));
    await Promise.resolve();
    expect(isWarming(p)).toBe(true);
    takeOver(p);
    go();
    await running;
    expect(p.paused).toBe(false);
    expect(isWarm(p)).toBe(true);
  });

  it("has to warm up again when a new file loads", async () => {
    const p = player();
    await warmUp(p, () => {}, now);
    forgetWarmUp(p);
    expect(isWarm(p)).toBe(false);
  });
});
