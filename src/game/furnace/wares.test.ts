import { describe, expect, it } from 'vitest';
import { loadCrafting } from '@/content/crafting';
import { loadMaterials } from '@/content/materials';
import tuningData from '@/data/tuning.json';
import { itemKey, keyMaterial, keyVariant } from '../craft/itemKey';
import { matchSlots } from '../craft/recipes';
import { Furnace, furnaceHold, type FurnaceRules } from './Furnace';
import { normalize, twistFor } from './mixes';
import {
  defaultWareName,
  fireHeat,
  FIRST_WARE_ID,
  isWareId,
  loadMinerals,
  WareBook,
  wareKind,
  wareResult,
} from './wares';

const t = tuningData.kiln;
const materials = loadMaterials();
const minerals = loadMinerals(t, materials);
const id = (key: string) => materials.require(key).numId;
const CLAY = id('clay');
const SAND = id('sand');
const QUARTZ = id('quartz');
const STONE = id('stone');
const BASALT = id('basalt');
const kindOf = (mix: [number, number][]) => wareKind(normalize(mix), minerals, t)?.key ?? null;

describe('kiln ware kinds', () => {
  it('fires mostly sand or quartz to glass, clay with stone to brick, clay with sand to stoneware', () => {
    expect(kindOf([[SAND, 100]])).toBe('glass');
    expect(
      kindOf([
        [QUARTZ, 70],
        [CLAY, 30],
      ]),
    ).toBe('glass');
    expect(
      kindOf([
        [CLAY, 50],
        [BASALT, 50],
      ]),
    ).toBe('brick');
    expect(
      kindOf([
        [CLAY, 60],
        [QUARTZ, 40],
      ]),
    ).toBe('stoneware');
    expect(kindOf([[CLAY, 100]])).toBe('fired-clay');
    expect(
      kindOf([
        [CLAY, 85],
        [STONE, 15],
      ]),
    ).toBe('fired-clay');
  });

  it('won’t fire a mix with too little clay or sand to hold it together', () => {
    expect(
      kindOf([
        [CLAY, 20],
        [STONE, 80],
      ]),
    ).toBeNull();
    expect(
      kindOf([
        [CLAY, 25],
        [STONE, 75],
      ]),
    ).toBe('brick');
    expect(kindOf([[STONE, 100]])).toBeNull();
  });

  it('needs the mix’s firing heats averaged by share', () => {
    const comp = normalize([
      [CLAY, 50],
      [BASALT, 50],
    ]);
    expect(fireHeat(comp, minerals)).toBe((550 + 800) / 2);
  });
});

describe('ware results', () => {
  it('fires clay into something that takes more heat than raw clay', () => {
    const fired = wareResult(normalize([[CLAY, 100]]), materials, minerals, 'w', t);
    expect(fired.kind).toBe('fired-clay');
    expect(fired.props.heatLimit).toBeGreaterThan(materials.require('clay').heatLimit);
    expect(fired.props.hardness).toBeGreaterThan(materials.require('clay').hardness);
  });

  it('makes glass hard but brittle, and a poor conductor for linings', () => {
    const glass = wareResult(normalize([[SAND, 100]]), materials, minerals, 'w', t);
    const sand = materials.require('sand');
    expect(glass.props.hardness).toBeGreaterThan(sand.hardness);
    expect(glass.props.toughness).toBeLessThan(sand.toughness);
    expect(glass.props.conductivity).toBeLessThanOrEqual(sand.conductivity);
  });

  it('twists a blend by the world seed, apart from any alloy of the same ids', () => {
    const comp = normalize([
      [CLAY, 50],
      [BASALT, 50],
    ]);
    const a = wareResult(comp, materials, minerals, 'seed-a', t);
    expect(wareResult(comp, materials, minerals, 'seed-a', t)).toEqual(a);
    expect(wareResult(comp, materials, minerals, 'seed-b', t).props).not.toEqual(a.props);
    expect(twistFor([CLAY, BASALT], 's', t.twist, 'ware')).not.toEqual(
      twistFor([CLAY, BASALT], 's', t.twist, 'alloy'),
    );
  });

  it('names wares by their minerals and kind', () => {
    expect(defaultWareName(normalize([[CLAY, 100]]), 'Fired clay', materials)).toBe('Fired clay');
    expect(defaultWareName(normalize([[SAND, 100]]), 'Glass', materials)).toBe('Sand glass');
    expect(
      defaultWareName(
        normalize([
          [CLAY, 60],
          [BASALT, 40],
        ]),
        'Brick',
        materials,
      ),
    ).toBe('Clay-basalt brick 60/40');
  });
});

describe('WareBook', () => {
  it('gives each mix its own ware, registered as a material of its kind', () => {
    const m = loadMaterials();
    const book = new WareBook(m, loadMinerals(t, m), 'w', t);
    const comp = normalize([
      [CLAY, 60],
      [BASALT, 40],
    ]);
    const w = book.wareFor(comp)!;
    expect(w.id).toBe(FIRST_WARE_ID);
    expect(isWareId(w.id)).toBe(true);
    expect(book.wareFor(comp)!.id).toBe(w.id);
    expect(m.get(w.id)?.ware).toBe('brick');
    expect(m.get(w.id)?.heatLimit).toBe(w.result.props.heatLimit);
    expect(book.wareFor(normalize([[STONE, 100]]))).toBeNull();
  });

  it('keeps wares and saved mixes through a save', () => {
    const m = loadMaterials();
    const book = new WareBook(m, loadMinerals(t, m), 'w', t);
    const w = book.wareFor(normalize([[SAND, 100]]))!;
    book.nameAndSave(w.id, 'Window');
    const m2 = loadMaterials();
    const again = new WareBook(m2, loadMinerals(t, m2), 'w', t);
    again.restore(book.snapshot());
    expect(m2.get(w.id)?.name).toBe('Window');
    expect(m2.get(w.id)?.ware).toBe('glass');
    expect(again.recipes.map((r) => r.name)).toEqual(['Window']);
  });
});

describe('the kiln', () => {
  const m = loadMaterials();
  const book = new WareBook(m, loadMinerals(t, m), 'w', t);
  const ware = m.require('ware').numId;
  const COAL = id('coal');
  const kilnRules: FurnaceRules = {
    fuelOf: (k) => (k === COAL ? 9 : 0),
    meltOf: () => null,
    ingotOf: () => 0,
    castMeltOf: (k) => minerals.get(k)?.fires ?? null,
    alloyOf: (mix) => {
      const w = book.wareFor(book.compositionOf(mix));
      return w ? itemKey(ware, w.id) : null;
    },
    mixMeltOf: (mix) => book.fireHeat(book.compositionOf(mix)),
    canMix: (mix) => book.kindOf(book.compositionOf(mix)) !== null,
  };
  const kiln = () =>
    new Furnace(
      { station: 'kiln', walls: STONE, mortar: CLAY, hold: 800, w: 1, h: 1 },
      tuningData.furnace,
      20,
    );
  const run = (f: Furnace, seconds: number) => {
    for (let s = 0; s < seconds; s += 0.1) f.step(0.1, { ambient: 20, hotSides: 0 }, kilnRules);
  };

  it('fires plain clay alone into wares, where a furnace would want two metals', () => {
    const f = kiln();
    f.load(CLAY, 10, kilnRules);
    f.load(COAL, 10, kilnRules);
    expect(f.meltPoint(kilnRules)).toBe(550);
    run(f, 40);
    expect(f.outCount).toBeGreaterThan(0);
    const key = f.out[0]!.key;
    expect(keyMaterial(key)).toBe(ware);
    expect(m.get(keyVariant(key))?.ware).toBe('fired-clay');
  });

  it('won’t take ore or ingots, and fires nothing from a mix that won’t hold together', () => {
    const f = kiln();
    expect(f.room(id('copper'), kilnRules)).toBeNull();
    f.load(STONE, 10, kilnRules);
    f.load(COAL, 10, kilnRules);
    run(f, 40);
    expect(f.temp).toBeGreaterThan(650);
    expect(f.outCount).toBe(0);
    expect(f.smeltRate(kilnRules)).toBe(0);
  });
});

describe('kiln wares in crafting', () => {
  const m = loadMaterials();
  const { templates } = loadCrafting(m);
  const book = new WareBook(m, loadMinerals(t, m), 'w', t);
  const ware = (mix: [number, number][]) =>
    itemKey(m.require('ware').numId, book.wareFor(normalize(mix))!.id);
  const brick = ware([
    [CLAY, 50],
    [BASALT, 50],
  ]);
  const firedClay = ware([[CLAY, 100]]);
  const glass = ware([[SAND, 100]]);

  it('builds a kiln from a furnace’s walls and mortar on a sand floor', () => {
    const match = matchSlots([STONE, CLAY, SAND], templates)!;
    expect(match.template.key).toBe('kiln');
    expect([keyVariant(match.result)]).toEqual([STONE]);
    expect(matchSlots([STONE, CLAY, null], templates)!.template.key).toBe('furnace');
  });

  it('takes brick and fired clay as furnace walls and mortar, and holds more heat for it', () => {
    const match = matchSlots([brick, firedClay, null], templates)!;
    expect(match.template.key).toBe('furnace');
    const hold = (walls: number, mortar: number) =>
      furnaceHold([
        { count: 6, heatLimit: m.get(walls)!.heatLimit },
        { count: 2, heatLimit: m.get(mortar)!.heatLimit },
      ]);
    expect(hold(keyVariant(brick), keyVariant(firedClay))).toBeGreaterThan(
      hold(id('obsidian'), CLAY),
    );
    expect(matchSlots([brick, firedClay, SAND], templates)!.template.key).toBe('kiln');
  });

  it('makes a heat suit of a ceramic shell and a glass lining, never a furnace', () => {
    expect(matchSlots([brick, glass, null], templates)!.template.key).toBe('heat-suit');
    expect(matchSlots([STONE, glass, null], templates)!.template.key).toBe('heat-suit');
    // Glass isn't walls or mortar: with clay it lines a clay suit.
    expect(matchSlots([glass, CLAY, null], templates)!.template.key).toBe('heat-suit');
    expect(matchSlots([glass, glass, SAND], templates)).toBeNull();
  });
});
