import { describe, expect, it } from "vitest";
import { agrees, fall, listFollows, pastNext, together, tracksFollow, type Lane, type Layer, type Stack } from "./oneList";

/** A stack from tracks as they look in Edit, top first ("a 0 5" is a layer from second 0 to 5), and the list as Motion shows it, front first. */
function stackOf(tracks: string[], list?: string, more: Record<number, Partial<Lane>> = {}): Stack {
  const layers = tracks.flatMap((t, i) =>
    t
      .split(",")
      .filter((s) => s.trim())
      .map((s): Layer => {
        const [id, start, end] = s.trim().split(" ");
        return { id, start: +start, end: +end, track: `t${i}`, ...(id.startsWith("M") ? { sound: true } : {}) };
      }),
  );
  const order = list?.split(" ") ?? layers.map((l) => l.id);
  return { list: order.map((id) => layers.find((l) => l.id === id)!), lanes: tracks.map((_, i) => ({ id: `t${i}`, ...more[i] })) };
}
const motion = (s: Stack) => s.list.map((l) => l.id).join(" ");
const edit = (s: Stack) =>
  s.lanes.map((lane) =>
    s.list
      .filter((l) => l.track === lane.id)
      .sort((a, b) => a.start - b.start)
      .map((l) => l.id)
      .join(" "),
  );
/** Motion: pull a layer to a place in the list, counted from the front once it is taken out. */
function pull(s: Stack, id: string, to: number, span?: { start: number; end: number }) {
  const from = s.list.findIndex((l) => l.id === id);
  const list = s.list.filter((l) => l.id !== id);
  list.splice(to, 0, { ...s.list[from], ...span });
  return tracksFollow({ ...s, list }, [id], to < from ? "front" : "back");
}
/** Edit: put a layer on a track at a time. */
const put = (s: Stack, id: string, track: string, span?: { start: number; end: number }) => listFollows(s, { ...s, list: s.list.map((l) => (l.id === id ? { ...l, ...span, track } : l)) }, [id]);

const STAIRS = "1 0 1,2 1 2,3 2 3,4 3 4,5 4 5";

describe("one list for Edit and Motion (#399)", () => {
  it("a staircase in Motion is one track in Edit, and a layer above step 5 that plays with step 1 gets a track above", () => {
    const s = pull(stackOf([STAIRS, "X 0 1"], "5 4 3 2 1 X", { 1: { auto: true } }), "X", 0);
    expect(motion(s)).toBe("X 5 4 3 2 1");
    expect(edit(s)).toEqual(["X", "1 2 3 4 5"]);
  });

  it("a staircase going down is the same track in Edit, and the layer above step 5 goes under it, as step 1 is above", () => {
    const s = pull(stackOf([STAIRS, "X 0 1"], "1 2 3 4 5 X"), "X", 4);
    expect(motion(s)).toBe("1 2 3 4 X 5");
    expect(edit(s)).toEqual(["1 2 3 4 5", "X"]);
  });

  it("a long layer put between steps 4 and 5 stays there, and only step 5 makes room", () => {
    const s = pull(stackOf([STAIRS, "X 0 5"], "1 2 3 4 5 X"), "X", 4);
    expect(motion(s)).toBe("1 2 3 4 X 5");
    expect(edit(s)).toEqual(["1 2 3 4", "X", "5"]);
    const back = pull(s, "X", 5);
    expect(motion(back)).toBe("1 2 3 4 5 X");
    expect(agrees(back)).toBe(true);
  });

  it("music pulled to the top or the bottom in Motion goes to the top or bottom track in Edit, and the other way round", () => {
    const s = stackOf([STAIRS, "M 0 5"], "5 4 3 2 1 M");
    const up = pull(s, "M", 0);
    expect(motion(up)).toBe("M 5 4 3 2 1");
    expect(edit(up).filter(Boolean)).toEqual(["M", "1 2 3 4 5"]);
    const down = put(stackOf(["M 0 5", STAIRS, ""], "M 5 4 3 2 1"), "M", "t2");
    expect(motion(down)).toBe("5 4 3 2 1 M");
    expect(edit(down)).toEqual(["", "1 2 3 4 5", "M"]);
  });

  it("a clip made longer in Motion keeps its place in the list and is the one that finds a track", () => {
    const s = pull(stackOf([STAIRS], "5 4 3 2 1"), "3", 2, { start: 2, end: 5 });
    expect(motion(s)).toBe("5 4 3 2 1");
    expect(edit(s)).toEqual(["1 2 4 5", "3"]);
  });

  describe("a storyboard of 5 sections: a clip, a text, an icon and a text on top in each", () => {
    const sections = [1, 2, 3, 4, 5];
    const layer = (kind: string, n: number): Layer => ({ id: `${kind}${n}`, start: n - 1, end: n, track: null });
    const bySection = [...sections].reverse().flatMap((n) => ["H", "I", "T", "C"].map((k) => layer(k, n)));
    const tidyTracks = ["H1 H2 H3 H4 H5", "I1 I2 I3 I4 I5", "T1 T2 T3 T4 T5", "C1 C2 C3 C4 C5"];

    it("built in Motion it falls into 4 tracks, not 16", () => {
      expect(edit(fall({ list: bySection, lanes: [] }))).toEqual(tidyTracks);
    });

    it("the order things are added in makes no difference", () => {
      const next = dice(3);
      for (let k = 0; k < 40; k++) {
        const order = bySection.map((l) => ({ l, at: next(1000) })).sort((a, b) => a.at - b.at);
        let s: Stack = { list: [], lanes: [] };
        for (const { l } of order) s = fall({ ...s, list: bySection.filter((o) => o.id === l.id || s.list.some((h) => h.id === o.id)).map((o) => s.list.find((h) => h.id === o.id) ?? o) });
        expect(edit(s)).toEqual(tidyTracks);
      }
    });

    it("built in Edit, a new section added in Motion lands on the same 4 tracks and nothing else moves", () => {
      let s = stackOf(["H1 0 1,H2 1 2", "I1 0 1,I2 1 2", "T1 0 1,T2 1 2", "C1 0 1,C2 1 2"]);
      for (const kind of ["C", "T", "I", "H"]) s = tracksFollow({ ...s, list: [layer(kind, 3), ...s.list] }, [`${kind}3`]);
      expect(edit(s)).toEqual(["H1 H2 H3", "I1 I2 I3", "T1 T2 T3", "C1 C2 C3"]);
    });
  });

  describe("special cases", () => {
    it("captions are never split: a layer put between two goes past them, the way it was going", () => {
      const caps = (s: Stack): Stack => ({ ...s, list: s.list.map((l) => (l.id.startsWith("c") ? { ...l, bond: "captions" } : l)) });
      const s = caps(stackOf(["c1 0 1,c2 1 2,c3 2 3", "X 0 3", "v 0 3"], "c3 c2 c1 X v", { 0: { closed: true } }));
      const up = pull(s, "X", 1);
      expect(motion(up)).toBe("X c3 c2 c1 v");
      expect(edit(up).filter(Boolean)).toEqual(["X", "c1 c2 c3", "v"]);
      expect(motion(pull(up, "X", 2))).toBe("c3 c2 c1 X v");
    });

    it("clips joined by a transition stay on one track", () => {
      const s = stackOf(["a 0 2,b 2 4", "X 0 4"], "b a X");
      s.list = s.list.map((l) => (l.id === "X" ? l : { ...l, bond: "ab" }));
      const up = pull(s, "X", 1);
      expect(motion(up)).toBe("X b a");
      expect(edit(up).filter(Boolean)).toEqual(["X", "a b"]);
    });

    it("nothing goes on the Captions track by itself, and captions never make room", () => {
      const s = stackOf(["c1 0 1", "v 0 3"], "c1 v", { 0: { closed: true } });
      const added = tracksFollow({ ...s, list: [{ id: "n", start: 2, end: 3, track: null }, ...s.list] }, ["n"]);
      expect(added.list.find((l) => l.id === "n")!.track).not.toBe("t0");
      expect(edit(added).filter((t) => t !== "n")).toEqual(["c1", "v"]);
    });

    it("one caption stays even when moving it would be less work than moving two clips", () => {
      const s = pull(stackOf(["c1 0 1", "a 1 2,b 2 3", "X 0 3"], "a b c1 X", { 0: { closed: true } }), "X", 2);
      expect(motion(s)).toBe("a b X c1");
      expect(s.list.find((l) => l.id === "c1")!.track).toBe("t0");
      expect(edit(s).filter(Boolean)).toEqual(["a b", "X", "c1"]);
    });

    it("a clip that gets a track of its own keeps the switches of the one it left", () => {
      const s = pull(stackOf([STAIRS, "X 0 5"], "1 2 3 4 5 X", { 0: { switches: "silent" } }), "X", 4);
      const lane = (id: string) => s.lanes.find((t) => t.id === s.list.find((l) => l.id === id)!.track)!;
      expect(lane("5")).toMatchObject({ switches: "silent", like: "t0" });
      expect(lane("X").switches).toBeUndefined();
    });

    it("a new layer never lands on a hidden or silent track by itself", () => {
      const s = stackOf(["v 0 3", "M 0 2"], "v M", { 1: { switches: "silent" } });
      const added = tracksFollow({ ...s, list: [{ id: "n", start: 4, end: 5, track: null }, ...s.list] }, ["n"]);
      expect(edit(added)).toEqual(["v n", "M"]);
    });

    it("sound dropped on a clip goes to the nearest free track, below when it can, and a clip dropped on sound above", () => {
      const s = stackOf(["v 0 3", "M 0 3", ""], "v M");
      expect(edit(put(s, "M", "t0"))).toEqual(["v", "M", ""]);
      expect(edit(put(stackOf(["", "M 0 3", "v 0 3"], "M v"), "v", "t1"))).toEqual(["v", "M", ""]);
      expect(edit(put(stackOf(["v 0 3", "w 0 3", "M 0 3"], "v w M"), "M", "t0"))).toEqual(["v", "w", "M"]);
      // with room on both sides
      expect(edit(put(stackOf(["", "v 0 3", "", "M 0 3"], "v M"), "M", "t1"))).toEqual(["", "v", "M", ""]);
      expect(edit(put(stackOf(["v 0 3", "", "M 0 3", ""], "v M"), "v", "t2"))).toEqual(["", "v", "M", ""]);
    });

    it("a track Duet made goes when it is empty, one the designer made stays", () => {
      const s = (auto: boolean) => pull(stackOf(["a 0 2", "b 0 2"], "a b", { 1: { auto } }), "b", 0, { start: 2, end: 4 });
      expect(edit(s(false))).toHaveLength(2);
      const joined = put(stackOf(["a 0 2", "b 0 2"], "a b", { 1: { auto: true } }), "b", "t0", { start: 2, end: 4 });
      expect(edit(joined)).toEqual(["a b"]);
    });

    it("bring forward goes past the next layer that is on screen at the same time", () => {
      const s = stackOf([STAIRS, "X 0 1"], "1 2 3 4 5 X");
      expect(pastNext(s.list, ["X"], "front").map((l) => l.id).join(" ")).toBe("X 1 2 3 4 5");
      expect(pastNext(s.list, ["1"], "back").map((l) => l.id).join(" ")).toBe("2 3 4 5 X 1");
      expect(pastNext(s.list, ["1"], "front")).toEqual(s.list);
      // over two that share a track, one at a time where Duet works the tracks out, past both where the tracks are the designer's
      const long = stackOf(["a 0 2,b 2 4", "X 0 4"], "a b X").list;
      expect(pastNext(long, ["X"], "front").map((l) => l.id).join(" ")).toBe("a X b");
      expect(pastNext(long, ["X"], "front", true).map((l) => l.id).join(" ")).toBe("X a b");
    });
  });

  it("every small arrangement and every move in it: the list is as asked, the rule holds, and the fewest layers make room", () => {
    const spans = [0, 1, 2].flatMap((start) => [1, 2, 3].filter((end) => end > start).map((end) => ({ start, end })));
    let moves = 0;
    const go = (list: Layer[]) => {
      if (list.length < 3) {
        for (const span of spans) for (const t of [0, 1, 2]) go([...list, { id: "abc"[list.length], ...span, track: `t${t}` }]);
        return;
      }
      const s: Stack = { list, lanes: [0, 1, 2].map((t) => ({ id: `t${t}` })) };
      if (!agrees(s)) return;
      for (const x of list) {
        for (const to of [0, 1, 2]) for (const span of [undefined, ...spans]) check(s, x.id, to, span), moves++;
        for (const lane of s.lanes) checkEdit(s, x.id, lane.id, { start: x.start, end: x.end }), moves++;
      }
    };
    go([]);
    expect(moves).toBeGreaterThan(20000);
  });

  it("long sessions that go back and forth between Edit and Motion never break the rule", () => {
    const next = dice(7);
    for (let k = 0; k < 150; k++) {
      const n = 5 + next(4);
      let s: Stack = { list: Array.from({ length: n }, (_, i) => ({ id: `e${i}`, start: i * 4, end: i * 4 + 4, track: "t0", sound: next(5) === 0 })), lanes: [{ id: "t0" }] };
      for (let m = 0; m < 25; m++) {
        const x = s.list[next(n)];
        const start = next(n * 4);
        const span = next(3) ? { start, end: start + 1 + next(12) } : { start: x.start, end: x.end };
        s = next(2) ? check(s, x.id, next(n), span) : checkEdit(s, x.id, s.lanes[next(s.lanes.length)].id, span);
      }
    }
  });

  it("long sessions with captions, transitions and silent tracks keep each bond on one track", () => {
    const next = dice(11);
    for (let k = 0; k < 300; k++) {
      const list: Layer[] = [0, 1, 2, 3].map((i) => ({ id: `c${i}`, start: i * 3, end: i * 3 + 3, track: "caps", bond: "captions" }));
      for (let i = 0; i < 4; i++) list.push({ id: `v${i}`, start: i * 3, end: i * 3 + 3, track: "clips", ...(i < 2 ? { bond: "cut" } : {}) });
      list.push({ id: "M", start: 0, end: 12, track: "music", sound: true }, { id: "X", start: 0, end: 12, track: "x" }, { id: "Y", start: 2, end: 7, track: "y" });
      let s: Stack = { list, lanes: [{ id: "caps", closed: true }, { id: "clips" }, { id: "music", switches: "silent" }, { id: "x" }, { id: "y" }] };
      for (let m = 0; m < 15; m++) {
        const id = ["X", "Y", "M", "v2", "v3"][next(5)];
        const start = next(10);
        s = pull(s, id, next(s.list.length), next(2) ? { start, end: start + 1 + next(8) } : undefined);
        expect(agrees(s)).toBe(true);
        for (const bond of ["captions", "cut"]) expect(new Set(s.list.filter((l) => l.bond === bond).map((l) => l.track)).size).toBe(1);
        expect(s.list.filter((l) => l.track === "caps").map((l) => l.id).sort().join(" ")).toBe("c0 c1 c2 c3");
        expect(s.lanes.find((t) => t.id === s.list.find((l) => l.id === "M")!.track)!.switches).toBe("silent");
        expect(s.list.every((l) => l.id === "M" || !s.lanes.find((t) => t.id === l.track)!.switches)).toBe(true);
        const fallen = fall(s);
        expect(agrees(fallen)).toBe(true);
        expect(fallen.list.filter((l) => l.track === "caps")).toHaveLength(4);
      }
    }
  }, 20000);
});

/** The same numbers every time, so a failure can be run again. */
function dice(seed: number) {
  return (n: number) => (seed = (seed * 48271) % 2147483647) % n;
}

/** One Motion move, held against the rule and against every other way to make room. */
function check(s: Stack, id: string, to: number, span?: { start: number; end: number }): Stack {
  const want = s.list.map((l) => l.id).filter((i) => i !== id);
  want.splice(to, 0, id);
  const out = pull(s, id, to, span);
  const moved = out.list.filter((l) => l.id !== id && l.track !== s.list.find((o) => o.id === l.id)!.track).length;
  const say = () => `${id} to ${to} ${JSON.stringify(span)} in ${JSON.stringify(s)}\n${JSON.stringify(out)}`;
  if (motion(out) !== want.join(" ") || !agrees(out) || moved !== fewest(s, out.list, id)) throw new Error(`moved ${moved}, needed ${fewest(s, out.list, id)}: ${say()}`);
  return out;
}

/** One Edit move: no other layer changes track, and the rule holds. */
function checkEdit(s: Stack, id: string, track: string, span: { start: number; end: number }): Stack {
  const out = put(s, id, track, span);
  const others = out.list.every((l) => l.id === id || l.track === s.list.find((o) => o.id === l.id)!.track);
  const x = out.list.find((l) => l.id === id)!;
  const wasFree = !s.list.some((l) => l.id !== id && l.track === track && together(l, x));
  if (!agrees(out) || !others || (wasFree && x.track !== track)) throw new Error(`${id} on ${track} ${JSON.stringify(span)} in ${JSON.stringify(s)}\n${JSON.stringify(out)}`);
  return out;
}

/** The fewest other layers that must leave their track for this list to be right, found by trying every choice of who stays. */
function fewest(s: Stack, list: Layer[], id: string): number {
  const row = new Map(s.list.map((l) => [l.id, s.lanes.findIndex((t) => t.id === l.track)]));
  const others = list.filter((l) => l.id !== id);
  let best = Infinity;
  for (let mask = 0; mask < 1 << others.length; mask++) {
    const loose = new Set([id, ...others.filter((_, i) => (mask >> i) & 1).map((l) => l.id)]);
    if (loose.size - 1 >= best) continue;
    // how low the lowest staying track above each layer reaches: a staying one must be below it
    const reach = new Map<string, number>();
    const right = list.every((b, j) => {
      const wall = Math.max(-1, ...list.slice(0, j).filter((a) => together(a, b)).map((a) => (loose.has(a.id) ? reach.get(a.id)! : row.get(a.id)!)));
      reach.set(b.id, wall);
      return loose.has(b.id) || row.get(b.id)! > wall;
    });
    if (right) best = loose.size - 1;
  }
  return best;
}
