import testWorld from '@/data/test-world.json';
import { itemKey } from '@/game/craft/itemKey';
import type { MaterialRegistry } from './materials';

/**
 * What a fresh test world puts in the pack, as pack keys and counts. Entries
 * name an item and the materials it remembers: "stone", "ingot:copper",
 * "furnace:stone+clay".
 */
export function loadStarterPack(materials: MaterialRegistry): [key: number, count: number][] {
  return testWorld.starterPack.map(([name, count]) => {
    const [item, remembers = ''] = String(name).split(':');
    const parts = remembers ? remembers.split('+') : [];
    if (parts.length > 2)
      throw new Error(`Starter item "${name}": remembers at most two materials`);
    const [a, b] = parts.map((k) => materials.require(k).numId);
    return [itemKey(materials.require(item!).numId, a, b), Number(count)];
  });
}
