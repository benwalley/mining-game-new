import { describe, expect, it } from 'vitest';
import tuningData from '@/data/tuning.json';
import { Furnace, furnaceHold, type FurnaceEvent, type FurnaceRules } from './Furnace';
import { Furnaces } from './Furnaces';

const t = tuningData.furnace;
// Keys: 8 copper ore (melts at 500°), 11 iron ore (700°), 7 coal (fuel 9), 5 rootwood (fuel 5).
const COPPER = 8;
const IRON = 11;
const COAL = 7;
const ROOTWOOD = 5;
const melt: Record<number, number> = { [COPPER]: 500, [IRON]: 700 };
const fuel: Record<number, number> = { [COAL]: 9, [ROOTWOOD]: 5 };
// Ingots are 1000 + their ore's key; an alloy ingot is 5000 + the copper share of its mix.
const cast: { mix: (readonly [number, number])[] }[] = [];
const rules: FurnaceRules = {
  fuelOf: (k) => fuel[k] ?? 0,
  meltOf: (k) => melt[k] ?? null,
  ingotOf: (k) => 1000 + k,
  castMeltOf: (k) => melt[k - 1000] ?? null,
  alloyOf: (mix) => {
    cast.push({ mix: [...mix] });
    return 5000 + (mix.find(([k]) => k === 1000 + COPPER)?.[1] ?? 0);
  },
};
const CU_INGOT = 1000 + COPPER;
const FE_INGOT = 1000 + IRON;
const cool = { ambient: 20, hotSides: 0 };
const stoneSpec = { station: 'furnace' as const, walls: 6, mortar: 4, hold: 800, w: 1, h: 1 };

function run(f: Furnace, seconds: number, env = cool): FurnaceEvent[] {
  const events: FurnaceEvent[] = [];
  for (let s = 0; s < seconds; s += 0.1) events.push(...f.step(0.1, env, rules));
  return events;
}

function loaded(ore: number, fuelKey: number, draft: number, n = 20): Furnace {
  const f = new Furnace(stoneSpec, t, 20);
  f.load(ore, n, rules);
  f.load(fuelKey, n, rules);
  f.draft = draft;
  return f;
}

const ingots = (f: Furnace, ore: number) => f.out.find((s) => s.key === 1000 + ore)?.count ?? 0;

describe('Furnace', () => {
  it('does nothing to ore without a fire', () => {
    const f = new Furnace(stoneSpec, t, 20);
    f.load(COPPER, 5, rules);
    run(f, 60);
    expect(f.out).toEqual([]);
    expect(f.temp).toBeCloseTo(20);
  });

  it('smelts copper ore into ingots within seconds on a coal fire', () => {
    const f = loaded(COPPER, COAL, 0.5);
    const events = run(f, 20);
    expect(events[0]).toEqual({ kind: 'lit' });
    expect(ingots(f, COPPER)).toBeGreaterThanOrEqual(3);
    expect(f.ore!.count + ingots(f, COPPER)).toBe(20);
    expect(f.cracked).toBe(false);
  });

  it('smelts faster with more draft', () => {
    const slow = loaded(COPPER, COAL, 0.2);
    const fast = loaded(COPPER, COAL, 0.7);
    run(slow, 20);
    run(fast, 20);
    expect(ingots(fast, COPPER)).toBeGreaterThan(ingots(slow, COPPER) + 2);
  });

  it('needs enough draft to reach a hotter ore', () => {
    const lazy = loaded(IRON, COAL, 0);
    run(lazy, 30);
    expect(ingots(lazy, IRON)).toBe(0);
    const pushed = loaded(IRON, COAL, 0.6);
    run(pushed, 30);
    expect(ingots(pushed, IRON)).toBeGreaterThan(0);
  });

  it('a wood fire is too cool for copper unless pushed hard', () => {
    const gentle = loaded(COPPER, ROOTWOOD, 0.3);
    run(gentle, 30);
    expect(ingots(gentle, COPPER)).toBe(0);
    const hard = loaded(COPPER, ROOTWOOD, 1);
    run(hard, 30);
    expect(ingots(hard, COPPER)).toBeGreaterThan(0);
  });

  it('cracks when run far past what its walls hold, but not just under it', () => {
    const blasting = loaded(COPPER, COAL, 1);
    const events = run(blasting, 40);
    expect(events).toContainEqual({ kind: 'cracked' });
    expect(blasting.cracked).toBe(true);
    // A cracked furnace is dead: it stops changing.
    const temp = blasting.temp;
    run(blasting, 5);
    expect(blasting.temp).toBe(temp);

    const careful = loaded(COPPER, COAL, 0.55);
    run(careful, 60);
    expect(careful.cracked).toBe(false);
    expect(careful.temp).toBeLessThanOrEqual(stoneSpec.hold);
  });

  it('strains while too hot and recovers once cooled', () => {
    const f = loaded(COPPER, COAL, 1);
    run(f, 9);
    expect(f.strain).toBeGreaterThan(0);
    expect(f.overHold).toBeGreaterThan(0);
    const strained = f.strain;
    f.draft = 0;
    run(f, 20);
    expect(f.overHold).toBe(0);
    expect(f.strain).toBeLessThan(strained);
  });

  it('runs on lava touching it, without fuel', () => {
    const f = new Furnace(stoneSpec, t, 120);
    f.load(COPPER, 3, rules);
    run(f, 30, { ambient: 120, hotSides: 3 });
    expect(f.temp).toBeGreaterThan(500);
    expect(ingots(f, COPPER)).toBeGreaterThan(0);
  });

  it('goes out when the fuel is spent, and cools back down', () => {
    const f = new Furnace(stoneSpec, t, 20);
    f.load(COAL, 1, rules);
    const events = run(f, 40);
    expect(events.map((e) => e.kind)).toEqual(['lit', 'out']);
    run(f, 40);
    expect(f.temp).toBeLessThan(25);
    expect(f.holdsAnything).toBe(false);
  });

  it('holds one kind of ore and one of fuel, up to its capacity', () => {
    const f = new Furnace(stoneSpec, t, 20);
    expect(f.load(COPPER, 50, rules)).toBe(t.oreCapacity);
    expect(f.load(IRON, 1, rules)).toBe(0);
    expect(f.load(COAL, 3, rules)).toBe(3);
    expect(f.load(ROOTWOOD, 1, rules)).toBe(0);
    expect(f.load(999, 1, rules)).toBe(0);
    expect(f.unload('ore', COPPER, 5)).toBe(5);
    expect(f.ore!.count).toBe(t.oreCapacity - 5);
  });

  it('stops smelting when the output is full', () => {
    const f = new Furnace(stoneSpec, { ...t, outputCapacity: 2 }, 20);
    f.load(COPPER, 10, rules);
    f.load(COAL, 10, rules);
    f.draft = 0.5;
    run(f, 40);
    expect(ingots(f, COPPER)).toBe(2);
    expect(f.unload('out', 1000 + COPPER, 2)).toBe(2);
    run(f, 10);
    expect(ingots(f, COPPER)).toBeGreaterThan(0);
  });

  it('round-trips through a snapshot in the store', () => {
    const store = new Furnaces(
      t,
      (walls, mortar) => ({ ...stoneSpec, walls, mortar }),
      () => 20,
    );
    const f = store.create(3, 4, 6, 4);
    f.load(COPPER, 5, rules);
    f.load(COAL, 2, rules);
    run(f, 6);
    expect(store.isLocked(3, 4)).toBe(true);
    const copy = new Furnaces(
      t,
      (walls, mortar) => ({ ...stoneSpec, walls, mortar }),
      () => 20,
    );
    copy.restore(store.snapshot());
    expect(copy.snapshot()).toEqual(store.snapshot());
  });
});

describe('furnaceHold', () => {
  it('averages the parts by how much of each it takes', () => {
    expect(
      furnaceHold([
        { count: 6, heatLimit: 8 },
        { count: 2, heatLimit: 8 },
      ]),
    ).toBe(800);
    expect(
      furnaceHold([
        { count: 6, heatLimit: 10 },
        { count: 2, heatLimit: 8 },
      ]),
    ).toBe(950);
  });
});

describe('Furnace alloys', () => {
  const crucible = (copper: number, iron: number, draft = 0.7) => {
    const f = new Furnace({ ...stoneSpec, hold: 2000 }, t, 20);
    f.load(CU_INGOT, copper, rules);
    f.load(FE_INGOT, iron, rules);
    f.load(COAL, 20, rules);
    f.draft = draft;
    return f;
  };

  it('starts a new metal on an even share, and keeps ore and ingots apart', () => {
    const f = new Furnace(stoneSpec, t, 20);
    f.load(CU_INGOT, 4, rules);
    expect(f.metals.map((m) => m.share)).toEqual([100]);
    f.load(FE_INGOT, 4, rules);
    expect(f.metals.map((m) => m.share)).toEqual([50, 50]);
    expect(f.load(COPPER, 1, rules)).toBe(0);
    const g = new Furnace(stoneSpec, t, 20);
    g.load(COPPER, 1, rules);
    expect(g.load(CU_INGOT, 1, rules)).toBe(0);
  });

  it('casts at the mix, using each metal by its share', () => {
    const f = crucible(10, 10);
    f.setShare(CU_INGOT, 70);
    expect(f.mix).toEqual([
      [CU_INGOT, 70],
      [FE_INGOT, 30],
    ]);
    const events = run(f, 150);
    const casts = events.filter((e) => e.kind === 'cast');
    // 10 copper at 0.7 each runs out after 14 ingots; iron (0.3 each) has some left.
    expect(casts.length).toBe(14);
    expect(f.out).toEqual([{ key: 5070, count: 14 }]);
    expect(f.metals.find((m) => m.key === FE_INGOT)!.count).toBe(5);
  });

  it('waits until it is hot enough for the hottest metal in the mix', () => {
    // Coal at no air settles near 515°: copper (500°) melts, iron (700°) doesn't.
    const f = crucible(5, 5, 0);
    run(f, 40);
    expect(f.meltPoint(rules)).toBe(700);
    expect(f.out).toEqual([]);
    f.draft = 0.8;
    run(f, 30);
    expect(f.outCount).toBeGreaterThan(0);
  });

  it('does nothing with one metal alone, or with a metal slid to 0%', () => {
    const f = crucible(5, 0);
    expect(f.metals).toHaveLength(1);
    run(f, 30);
    expect(f.out).toEqual([]);
    const g = crucible(5, 5);
    g.setShare(FE_INGOT, 0);
    run(g, 30);
    expect(g.out).toEqual([]);
  });

  it('closes the mix up when a metal is taken out, and sets a whole mix from a recipe', () => {
    const f = crucible(5, 5);
    f.setShare(CU_INGOT, 80);
    f.unload('metals', FE_INGOT, 5);
    expect(f.metals.map((m) => [m.key, m.share])).toEqual([[CU_INGOT, 100]]);
    const g = crucible(5, 5);
    g.setMix(
      new Map([
        [CU_INGOT, 25],
        [FE_INGOT, 75],
      ]),
    );
    expect(g.mix).toEqual([
      [CU_INGOT, 25],
      [FE_INGOT, 75],
    ]);
  });

  it('keeps the crucible through a snapshot', () => {
    const f = crucible(5, 5);
    f.setShare(CU_INGOT, 60);
    run(f, 20);
    const copy = new Furnace(f.spec, t, 20);
    copy.restore(f.snapshot());
    expect(copy.snapshot()).toEqual(f.snapshot());
    expect(copy.holdsAnything).toBe(true);
  });
});
