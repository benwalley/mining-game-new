import { describe, expect, it } from 'vitest';
import tuningData from '@/data/tuning.json';
import { itemKey } from '@/game/craft/itemKey';
import { loadMaterials } from './materials';
import { loadStarterPack } from './starterPack';

describe('loadStarterPack', () => {
  it('resolves items and what they remember, and fits in the pack', () => {
    const m = loadMaterials();
    const id = (k: string) => m.require(k).numId;
    const pack = new Map(loadStarterPack(m));
    expect(pack.get(id('copper'))).toBeGreaterThan(0);
    expect(pack.get(itemKey(id('ingot'), id('tin')))).toBeGreaterThan(0);
    expect(pack.get(itemKey(id('furnace'), id('stone'), id('clay')))).toBe(1);
    // Ingots weigh what their metal weighs.
    const weight = [...pack].reduce((sum, [key, n]) => {
      const variant = key >> 10 && (key >> 10) & 1023;
      const own = m.get(key & 1023)!;
      return sum + (own.kind === 'ingot' ? m.get(variant)!.weight : own.weight) * n;
    }, 0);
    expect(weight).toBeLessThanOrEqual(tuningData.pack.capacity);
  });
});
