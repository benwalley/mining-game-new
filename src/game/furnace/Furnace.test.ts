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
const rules: FurnaceRules = {
  fuelOf: (k) => fuel[k] ?? 0,
  meltOf: (k) => melt[k] ?? null,
  ingotOf: (k) => 1000 + k,
};
const cool = { ambient: 20, hotSides: 0 };
const stoneSpec = { walls: 6, mortar: 4, hold: 800, w: 1, h: 1 };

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
