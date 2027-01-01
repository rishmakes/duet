/**
 * One list for Edit and Motion (#399). Every thing in a scene is a layer with two facts: when it plays, and what it
 * is above. Motion shows the list as it is. Edit shows the same list on tracks, things side by side.
 *
 * The rule: of two layers that play at the same time, the one higher in the list is on the higher track. Layers that
 * never play together may share a track, in any order. Sound, video, text, pictures and shapes all follow it.
 *
 * In Motion the list is what the designer set, and the tracks follow (tracksFollow). In Edit the tracks are what the
 * designer set, and the list follows (listFollows). A scene built only in Motion has its tracks worked out whole (fall).
 */
export interface Layer {
  id: string;
  start: number;
  end: number;
  /** The track it is on, or null when it is new and none was asked for. */
  track: string | null;
  sound?: boolean;
  /** Layers with the same bond stay on one track: the captions of a video, or clips joined by a transition. */
  bond?: string;
}

/** A track, as far as the rule needs to know it. */
export interface Lane {
  id: string;
  /** Its switches (hidden, silent, how loud) as one word. A layer that changes track by itself only goes to one with the same, so nothing goes quiet or is heard unasked. */
  switches?: string;
  /** Nothing goes on it by itself, and what is on it is never moved to make room: the Captions track. */
  closed?: boolean;
  /** Made by Duet, not by the designer: it goes when it is empty. */
  auto?: boolean;
  /** For a new track: the one its switches come from. */
  like?: string;
}

/** A scene's layers, front first, and its tracks, top first. */
export interface Stack {
  list: Layer[];
  lanes: Lane[];
}

/** Seconds two layers may touch by and still count as beside each other, not over each other. */
export const TOUCH = 0.03;

/** Whether two layers play at the same time. Ones that only touch do not. */
export function together(a: Pick<Layer, "start" | "end">, b: Pick<Layer, "start" | "end">): boolean {
  // something as short as a flash still counts, so it may only touch by half of itself
  const slack = Math.min(TOUCH + 0.0001, (a.end - a.start) / 2, (b.end - b.start) / 2);
  return Math.min(a.end, b.end) - Math.max(a.start, b.start) > slack;
}

const rowsOf = (lanes: Lane[]) => new Map(lanes.map((l, i) => [l.id, i]));

/** Whether the list and the tracks say the same: the rule holds for every two layers. */
export function agrees({ list, lanes }: Stack): boolean {
  const rows = rowsOf(lanes);
  const row = list.map((l) => rows.get(l.track ?? "") ?? -1);
  return list.every((a, i) => row[i] >= 0 && list.every((b, j) => j <= i || row[i] < row[j] || !together(a, b)));
}

/** Tracks Duet made go when nothing is on them any more. */
const tidy = (stack: Stack): Stack => {
  const used = new Set(stack.list.map((l) => l.track));
  return stack.lanes.every((l) => !l.auto || used.has(l.id)) ? stack : { ...stack, lanes: stack.lanes.filter((l) => !l.auto || used.has(l.id)) };
};

/** Layers that share one track whatever happens: the ones of a bond, or a layer by itself. */
type Block = Layer[];

/** What plays together with each block, in front of it and behind it, by the order of the list. */
function around(list: Layer[], bonds: boolean) {
  const blocks = new Map<string, Block>();
  const blockOf = new Map<Layer, Block>();
  for (const l of list) {
    const key = bonds && l.bond ? `bond ${l.bond} ${l.track}` : `layer ${l.id}`;
    const block = blocks.get(key) ?? [];
    if (!block.length) blocks.set(key, block);
    block.push(l);
    blockOf.set(l, block);
  }
  const place = new Map(list.map((l, i) => [l, i]));
  const look = (front: boolean) => {
    const known = new Map<Block, Block[]>();
    return (block: Block): Block[] => {
      const had = known.get(block);
      if (had) return had;
      const out = new Set<Block>();
      for (const l of block) {
        const at = place.get(l)!;
        for (const o of front ? list.slice(0, at) : list.slice(at + 1)) if (blockOf.get(o) !== block && together(l, o)) out.add(blockOf.get(o)!);
      }
      known.set(block, [...out]);
      return [...out];
    };
  };
  return { blocks: [...blocks.values()], blockOf, front: look(true), behind: look(false) };
}

/**
 * Motion: the list is as the designer set it, and the layers in `moved` find their track. Each keeps its own track when
 * that still fits, or goes to the nearest one that does; a new layer goes to the lowest. Only when a layer is put between two that share a
 * track do others move, and then the fewest that can. Between layers of one bond it cannot stay: it goes on past them, the way it was going.
 */
export function tracksFollow(stack: Stack, moved: string[], way: "front" | "back" = "front"): Stack {
  const going = new Set(moved);
  let list = stack.list.map((l) => ({ ...l }));
  let lanes = [...stack.lanes];
  const waiting = new Set(list.filter((l) => going.has(l.id) || !l.track));
  // the way it goes decides who is first, so layers moved together stay in order when they go past a bond
  const queue = way === "front" ? [...waiting] : [...waiting].reverse();
  for (const x of queue) {
    waiting.delete(x);
    // a layer the designer moves is on its own, also when it has a bond
    const here = () => list.filter((l) => !waiting.has(l));
    const bond = x.bond;
    delete x.bond;
    let near = around(here(), true);
    while (torn(near, x)) {
      const at = list.indexOf(x);
      const next = way === "front" ? at - 1 : at + 1;
      [list[at], list[next]] = [list[next], list[at]];
      near = around(here(), true);
    }
    lanes = settle(lanes, near, x);
    if (bond) x.bond = bond;
  }
  return tidy({ list, lanes });
}

type Around = ReturnType<typeof around>;

/** Whether a layer sits between layers that must share a track, so that no order of tracks can be right. */
function torn(near: Around, x: Layer): boolean {
  const own = near.blockOf.get(x)!;
  const seen = new Set<Block>();
  const todo = [...near.behind(own)];
  while (todo.length) {
    const block = todo.pop()!;
    if (seen.has(block)) continue;
    if (block === own) return true;
    seen.add(block);
    todo.push(...near.behind(block));
  }
  return near.front(own).some((block) => seen.has(block));
}

/** Give one layer its track, and the ones that have to make room theirs. Changes the layers' tracks; answers with the tracks. */
function settle(from: Lane[], near: Around, x: Layer): Lane[] {
  const rows = rowsOf(from);
  const row = (block: Block) => rows.get(block[0].track!)!;
  const own = near.blockOf.get(x)!;
  const was = x.track !== null ? (rows.get(x.track) ?? null) : null;
  const same = (a: Lane | undefined, b: Lane | undefined) => (a?.switches ?? "") === (b?.switches ?? "");
  const mayLand = (lane: Lane, old: Lane | undefined) => lane === old || (!lane.closed && same(lane, old));

  // what has to move when x sits at a height: everything in front of it that is not above, and what is in front of that, and the same behind
  const inTheWay = (next: (b: Block) => Block[], wrong: (r: number) => boolean) => {
    const out = new Set<Block>();
    const todo = [own];
    while (todo.length) for (const b of next(todo.pop()!)) if (b !== own && !out.has(b) && wrong(row(b))) out.add(b), todo.push(b);
    return [...out];
  };
  const weight = (blocks: Block[]) => blocks.reduce((sum, b) => sum + (from[row(b)].closed ? 1e6 : b.length), 0);

  // every track, and every gap between two; the best moves the fewest, then needs no new track, then is the nearest
  let best: { cost: number[]; at: number; gap: boolean; up: Block[]; down: Block[] } | null = null;
  for (let at = 0; at <= from.length; at++) {
    for (const gap of [false, true]) {
      if (!gap && (at === from.length || !mayLand(from[at], was === null ? undefined : from[was]))) continue;
      const up = inTheWay(near.front, (r) => r >= at);
      const down = inTheWay(near.behind, (r) => (gap ? r < at : r <= at));
      // a gap is as near as the track beside it on the side of the old place
      const far = was === null ? from.length - at : gap ? (at <= was ? was - at : at - 1 - was) : Math.abs(at - was);
      const cost = [weight(up) + weight(down), gap ? 1 : 0, far];
      const d = best ? cost.map((c, i) => c - best!.cost[i]).find((n) => n !== 0) ?? 0 : -1;
      if (d < 0) best = { cost, at, gap, up, down };
    }
  }

  const lanes = [...from];
  const make = (at: number, like: Lane | undefined) => {
    const lane: Lane = { id: freshId(lanes), auto: true, ...(like?.switches ? { switches: like.switches, like: like.like ?? like.id } : {}) };
    lanes.splice(at, 0, lane);
    return lane;
  };
  const { at, gap, up, down } = best!;
  const mine = gap ? make(at, was === null ? undefined : from[was]) : from[at];
  // sorted before anything moves: the ones furthest from x first, as the next have to fit between them and x
  const order = [...up.sort((a, b) => row(a) - row(b)).map((b) => ({ b, above: true })), ...down.sort((a, b) => row(b) - row(a)).map((b) => ({ b, above: false }))];
  const olds = new Map(order.map(({ b }) => [b, from[row(b)]]));
  x.track = mine.id;
  const height = (id: string) => lanes.findIndex((l) => l.id === id);
  for (const { b, above } of order) {
    const old = olds.get(b)!;
    const x0 = height(mine.id);
    const walls = (above ? near.front(b) : near.behind(b)).filter((o) => o !== own).map((o) => height(o[0].track!));
    const wall = above ? Math.max(-1, ...walls) : Math.min(lanes.length, ...walls);
    let to: Lane | undefined;
    for (let r = above ? x0 - 1 : x0 + 1; above ? r > wall : r < wall; r += above ? -1 : 1) {
      if (lanes[r] !== old && mayLand(lanes[r], old)) {
        to = lanes[r];
        break;
      }
    }
    to ??= make(above ? x0 : x0 + 1, old);
    for (const l of b) l.track = to.id;
  }
  return lanes;
}

let count = 0;
const freshId = (lanes: Lane[]) => {
  let id = "";
  do id = `new-${count++}`;
  while (lanes.some((l) => l.id === id));
  return id;
};

/**
 * Edit: the layers in `moved` are on the track the designer put them on, and the list follows. No other layer changes track, ever.
 * Where one still plays over another on its track (a sound put on a clip, as neither cuts the other), it goes to the nearest free track:
 * a sound below, anything seen above, or on a new one there.
 */
export function listFollows(before: Stack, stack: Stack, moved: string[]): Stack {
  const going = new Set(moved);
  let lanes = [...stack.lanes];
  const list = stack.list.map((l) => ({ ...l }));
  const placed = list.filter((l) => !going.has(l.id));
  for (const x of list.filter((l) => going.has(l.id))) {
    const own = lanes.findIndex((l) => l.id === x.track);
    const free = (lane: Lane) => !placed.some((o) => o.track === lane.id && together(o, x));
    if (!free(lanes[own])) {
      // the nearest on its side, so a clip is never put under what it was dropped on, out of sight
      const side = lanes.map((_, r) => r).filter((r) => (x.sound ? r > own : r < own));
      const to = (x.sound ? side : side.reverse()).find((r) => !lanes[r].closed && (lanes[r].switches ?? "") === (lanes[own].switches ?? "") && free(lanes[r]));
      if (to !== undefined) x.track = lanes[to].id;
      else {
        const old = lanes[own];
        const made: Lane = { id: freshId(lanes), auto: true, ...(old.switches ? { switches: old.switches, like: old.like ?? old.id } : {}) };
        lanes = [...lanes.slice(0, x.sound ? own + 1 : own), made, ...lanes.slice(x.sound ? own + 1 : own)];
        x.track = made.id;
      }
    }
    placed.push(x);
  }

  const rows = rowsOf(lanes);
  const row = (l: Layer) => rows.get(l.track!)!;
  const waiting = new Set(list.filter((l) => going.has(l.id)));
  for (const x of [...waiting]) {
    waiting.delete(x);
    const old = before.list.find((l) => l.id === x.id);
    const from = list.indexOf(x);
    list.splice(from, 1);
    const sure = (o: Layer) => !waiting.has(o);
    // on the same track it stays where it was in the list, as near as the rule allows
    let at = from;
    if (!old || old.track !== x.track) {
      // on another one it goes beside its neighbour there, the later in front, or between what the track sits between
      const mates = list.filter((o) => sure(o) && o.track === x.track).sort((a, b) => Math.abs(a.start - x.start) - Math.abs(b.start - x.start));
      const below = list.findIndex((o) => sure(o) && row(o) > row(x));
      at = mates.length ? list.indexOf(mates[0]) + (mates[0].start > x.start ? 1 : 0) : below < 0 ? list.length : below;
    }
    list.forEach((o, i) => {
      if (sure(o) && row(o) < row(x) && together(o, x)) at = Math.max(at, i + 1);
    });
    const under = list.findIndex((o) => sure(o) && row(o) > row(x) && together(o, x));
    if (under >= 0) at = Math.min(at, under);
    list.splice(at, 0, x);
  }
  return tidy({ list: inOrder(list, row), lanes });
}

/** The list with every two layers that play together in the order of their tracks, and all else as it was. */
function inOrder(list: Layer[], row: (l: Layer) => number): Layer[] {
  const above = list.map((b) => list.filter((a) => row(a) < row(b) && together(a, b)).length);
  if (list.every((b, i) => above[i] === 0 || list.slice(i + 1).every((a) => row(a) >= row(b) || !together(a, b)))) return list;
  const out: Layer[] = [];
  const left = list.map((l, i) => ({ l, i }));
  while (left.length) {
    const [{ l }] = left.splice(left.findIndex(({ i }) => above[i] === 0), 1);
    out.push(l);
    for (const o of left) if (row(l) < row(o.l) && together(l, o.l)) above[o.i]--;
  }
  return out;
}

/**
 * Gravity, only for a scene built in Motion: every layer falls until it lands on one that plays at the same time, so the tracks are as few
 * as can be, whatever order things were added in. What is on a closed track keeps that track to itself.
 */
export function fall(stack: Stack): Stack {
  const heights = (bonds: boolean) => {
    const near = around(stack.list, bonds);
    const height = new Map<Block, number>();
    const open = new Set<Block>();
    const of = (b: Block): number => {
      if (height.has(b)) return height.get(b)!;
      if (open.has(b)) return NaN; // something sits inside a bond
      open.add(b);
      const h = Math.max(0, ...near.behind(b).map((o) => of(o) + 1));
      height.set(b, h);
      return h;
    };
    for (const b of near.blocks) of(b);
    return height;
  };
  let height = heights(true);
  if ([...height.values()].some(Number.isNaN)) height = heights(false);

  const lane = new Map(stack.lanes.map((l) => [l.id, l]));
  const shut = (b: Block) => !!lane.get(b[0].track ?? "")?.closed;
  const floors: Block[][] = [];
  for (const [b, h] of height) (floors[h] ??= []).push(b);
  // a closed track holds only its own: the rest of that floor goes just under it
  const alone = floors.flatMap((floor) => {
    const own = floor.filter(shut);
    const rest = floor.filter((b) => !shut(b));
    const byLane = [...new Set(own.map((b) => b[0].track))].map((id) => own.filter((b) => b[0].track === id));
    return [...(rest.length ? [rest] : []), ...byLane];
  });
  const lanes: Lane[] = [];
  const track = new Map<string, string>();
  for (const floor of alone) {
    // the track most of it was on already, so tracks keep who they are
    const old = floor.flat().map((l) => l.track).find((id) => id !== null && lane.has(id) && !lanes.some((l) => l.id === id) && (shut(floor[0]) || !lane.get(id)!.closed));
    const mine = old ? lane.get(old)! : { id: freshId([...stack.lanes, ...lanes]), auto: true };
    lanes.unshift(mine);
    for (const l of floor.flat()) track.set(l.id, mine.id);
  }
  return { list: stack.list.map((l) => ({ ...l, track: track.get(l.id)! })), lanes };
}

/**
 * Bring forward or send back one step: past the next layer that plays at the same time, as going past any other would show nothing.
 * With `whole`, past all it plays with on that layer's track too, so a step never stops between two that share a track and splits them.
 */
export function pastNext(list: Layer[], ids: string[], way: "front" | "back", whole = false): Layer[] {
  const going = new Set(ids);
  const out = way === "front" ? [...list] : [...list].reverse();
  // front first, so layers moved together do not leapfrog
  for (const x of out.filter((l) => going.has(l.id))) {
    const at = out.indexOf(x);
    let to = at - 1;
    while (to >= 0 && !together(out[to], x)) to--;
    if (to < 0 || going.has(out[to].id)) continue;
    if (whole) to = out.findIndex((o) => o.track === out[to].track && !going.has(o.id) && together(o, x));
    out.splice(at, 1);
    out.splice(to, 0, x);
  }
  return way === "front" ? out : out.reverse();
}
