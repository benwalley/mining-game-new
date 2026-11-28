import { describe, expect, it } from 'vitest';
import { loadMaterials } from '@/content/materials';
import tuningData from '@/data/tuning.json';
import {
  AlloyBook,
  FIRST_ALLOY_ID,
  LAST_ALLOY_ID,
  alloyResult,
  defaultAlloyName,
  normalize,
  twistFor,
  type Composition,
} from './alloys';
import { evenShares, setShare } from './mix';

const t = tuningData.alloy;
const fresh = () => loadMaterials();
const materials = fresh();
const id = (key: string) => materials.require(key).numId;
const CU = id('copper');
const SN = id('tin');
const FE = id('iron');
const AU = id('gold');

/** The combination's best ratio for this seed, as a composition. */
function bestMix(metals: number[], seed: string): Composition {
  const sorted = [...metals].sort((a, b) => a - b);
  const { best } = twistFor(sorted, seed, t);
  return normalize(sorted.map((m, i) => [m, best[i]!]));
}

/** A mix `offset` percent away from the best, moved from the last metal to the first. */
function offBy(best: Composition, offset: number): Composition {
  const c = best.map(([m, p]) => [m, p] as [number, number]);
  const move = Math.min(offset, c.at(-1)![1] - 1);
  c[0]![1] += move;
  c.at(-1)![1] -= move;
  return normalize(c);
}

describe('normalize', () => {
  it('rounds to whole percents summing to 100, merges repeats and sorts by metal', () => {
    const c = normalize([
      [SN, 1],
      [CU, 1],
      [SN, 1],
    ]);
    expect(c).toEqual([
      [CU, 33],
      [SN, 67],
    ]);
    expect(normalize([[CU, 0]])).toEqual([]);
  });
});

describe('alloyResult', () => {
  it('is the plain average for one metal, and the same twist every time for a seed', () => {
    const solo = alloyResult([[CU, 100]], materials, 's', t);
    expect(solo.props.hardness).toBe(materials.get(CU)!.hardness);
    expect(twistFor([CU, SN], 'seed-a', t)).toEqual(twistFor([SN, CU], 'seed-a', t));
    expect(twistFor([CU, SN], 'seed-a', t)).not.toEqual(twistFor([CU, SN], 'seed-b', t));
  });

  it('twists hardest at the best ratio and fades away from it', () => {
    const best = bestMix([CU, SN], 'w');
    const at = alloyResult(best, materials, 'w', t);
    expect(at.quality).toBe('excellent');
    const { nudge } = twistFor([CU, SN], 'w', t);
    const ratio = at.props.hardness / at.average.hardness - 1;
    expect(ratio).toBeCloseTo(nudge.hardness * at.closeness, 1);
    const far = alloyResult(offBy(best, 40), materials, 'w', t);
    expect(far.closeness).toBeLessThan(0.2);
    expect(Math.abs(far.props.hardness - far.average.hardness)).toBeLessThan(
      Math.abs(at.props.hardness - at.average.hardness) + 1e-9,
    );
  });

  it('narrows the sweet spot with each metal past two, and a missed mix of three is brittle', () => {
    const two = bestMix([CU, SN], 'w');
    const three = bestMix([CU, SN, FE], 'w');
    const near2 = alloyResult(offBy(two, 10), materials, 'w', t).closeness;
    const near3 = alloyResult(offBy(three, 10), materials, 'w', t).closeness;
    expect(near3).toBeLessThan(near2);
    const missed = alloyResult(offBy(three, 30), materials, 'w', t);
    expect(missed.quality).toBe('brittle');
    expect(missed.props.toughness).toBeLessThan(missed.average.toughness * 0.85);
  });

  it('an even mix of five metals is almost always brittle, and very occasionally great', () => {
    const five = normalize([CU, SN, FE, AU, id('starsilver')].map((m) => [m, 20]));
    const results = Array.from({ length: 40 }, (_, n) => alloyResult(five, materials, `w${n}`, t));
    const brittle = results.filter((r) => r.quality === 'brittle');
    expect(brittle.length).toBeGreaterThanOrEqual(36);
    for (const r of brittle) expect(r.props.toughness).toBeLessThan(r.average.toughness * 0.5);
  });
});

describe('defaultAlloyName', () => {
  it('lists metals largest share first', () => {
    expect(
      defaultAlloyName(
        [
          [CU, 30],
          [SN, 70],
        ],
        materials,
      ),
    ).toBe('Tin-copper 70/30');
  });
});

describe('AlloyBook', () => {
  const mix: Composition = [
    [CU, 70],
    [SN, 30],
  ];

  it('gives the same mix the same alloy, and registers it as a material', () => {
    const m = fresh();
    const book = new AlloyBook(m, 'w', t);
    const a = book.alloyFor(mix)!;
    expect(a.id).toBe(FIRST_ALLOY_ID);
    expect(
      book.alloyFor(
        normalize([
          [CU, 7],
          [SN, 3],
        ]),
      )!.id,
    ).toBe(a.id);
    expect(
      book.alloyFor([
        [CU, 60],
        [SN, 40],
      ])!.id,
    ).toBe(FIRST_ALLOY_ID + 1);
    const def = m.get(a.id)!;
    expect(def.name).toBe('Copper-tin 70/30');
    expect(def.hardness).toBe(a.result.props.hardness);
    expect(def.toughness).toBe(a.result.props.toughness);
  });

  it('saves a recipe only when the player names it', () => {
    const m = fresh();
    const book = new AlloyBook(m, 'w', t);
    const a = book.alloyFor(mix)!;
    expect(book.recipes).toEqual([]);
    book.nameAndSave(a.id, '  Bellmetal ');
    expect(book.recipes).toEqual([{ name: 'Bellmetal', comp: mix }]);
    expect(book.nameOf(a.id)).toBe('Bellmetal');
    expect(m.get(a.id)!.name).toBe('Bellmetal');
    book.forget('Bellmetal');
    expect(book.recipes).toEqual([]);
  });

  it('round-trips through a snapshot, registering the alloys again', () => {
    const book = new AlloyBook(fresh(), 'w', t);
    const a = book.alloyFor(mix)!;
    book.nameAndSave(a.id, 'Bellmetal');
    const m2 = fresh();
    const copy = new AlloyBook(m2, 'w', t);
    copy.restore(book.snapshot());
    expect(copy.snapshot()).toEqual(book.snapshot());
    expect(m2.get(a.id)!.name).toBe('Bellmetal');
  });

  it('when full, reuses an alloy nothing holds, but never a saved one', () => {
    const m = fresh();
    const used = new Set<number>();
    const book = new AlloyBook(m, 'w', t, () => used);
    // Distinct two-metal mixes until every id is taken.
    const ids: number[] = [];
    const pairs = [
      [CU, SN],
      [CU, AU],
      [SN, AU],
      [FE, SN],
      [FE, AU],
      [id('starsilver'), SN],
    ];
    for (const [a, b] of pairs) {
      for (let p = 1; p < 100 && ids.length <= LAST_ALLOY_ID - FIRST_ALLOY_ID; p++) {
        ids.push(
          book.alloyFor(
            normalize([
              [a!, p],
              [b!, 100 - p],
            ]),
          )!.id,
        );
      }
    }
    expect(new Set(ids).size).toBe(LAST_ALLOY_ID - FIRST_ALLOY_ID + 1);
    for (const x of ids) used.add(x);
    book.nameAndSave(ids[1]!, 'Keep');
    expect(
      book.alloyFor([
        [CU, 99],
        [FE, 1],
      ]),
    ).toBeNull();
    used.delete(ids[1]!);
    used.delete(ids[2]!);
    expect(
      book.alloyFor([
        [CU, 99],
        [FE, 1],
      ])!.id,
    ).toBe(ids[2]);
  });
});

describe('setShare', () => {
  it('keeps the total at 100, scaling the others in proportion', () => {
    expect(setShare([50, 30, 20], 0, 80)).toEqual([80, 12, 8]);
    expect(setShare([70, 30], 1, 45)).toEqual([55, 45]);
    expect(setShare([100, 0, 0], 0, 40)).toEqual([40, 30, 30]);
    expect(setShare([100], 0, 30)).toEqual([100]);
    for (const shares of [setShare([33, 33, 34], 2, 7), setShare([1, 2, 97], 1, 0)]) {
      expect(shares.reduce((a, b) => a + b, 0)).toBe(100);
    }
  });

  it('splits evenly', () => {
    expect(evenShares(3)).toEqual([34, 33, 33]);
    expect(evenShares(2)).toEqual([50, 50]);
  });
});
