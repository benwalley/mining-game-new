import craftingData from '@/data/crafting.json';
import { itemKey } from '@/game/craft/itemKey';
import type { MaterialRegistry } from './materials';

export interface PartDef {
  key: string;
  name: string;
  count: number;
  /** Pack keys that fit this part: plain materials, or ingots of a metal. */
  accepts: readonly number[];
}

export interface TemplateDef {
  key: string;
  name: string;
  /** The material numId the template makes. */
  makes: number;
  yield: number;
  /** Where it can be made. Only "anywhere" exists so far. */
  place: string;
  /** Indexes of the parts whose materials the item keeps (at most two), in order. */
  variantParts: readonly number[];
  parts: readonly PartDef[];
}

export interface CraftingData {
  slots: number;
  templates: readonly TemplateDef[];
  pick: PickFits;
}

export interface PickFits {
  /** Materials a part can be made of. */
  head: readonly number[];
  handle: readonly number[];
  /** What a material is paid in, where that isn't the material itself (metal parts take ingots). */
  pay: ReadonlyMap<number, number>;
}

const INGOT_PREFIX = 'ingot:';

/** Parses the bundled crafting data, resolving material keys to numIds. */
export function loadCrafting(materials: MaterialRegistry): CraftingData {
  const ingot = materials.require('ingot').numId;
  /** "stone" is plain stone; "ingot:copper" is a copper ingot. */
  const key = (name: string) =>
    name.startsWith(INGOT_PREFIX)
      ? itemKey(ingot, materials.require(name.slice(INGOT_PREFIX.length)).numId)
      : materials.require(name).numId;
  const ids = (names: readonly string[]) => names.map(key);
  const pay = new Map<number, number>();
  const fits = (names: readonly string[]) =>
    names.map((name) => {
      const material = materials.require(name.replace(INGOT_PREFIX, '')).numId;
      if (name.startsWith(INGOT_PREFIX)) pay.set(material, key(name));
      return material;
    });
  const templates = craftingData.templates.map((raw): TemplateDef => {
    const parts = raw.parts.map((p) => ({ ...p, accepts: ids(p.accepts) }));
    const keeps: readonly string[] = ('keeps' in raw ? raw.keeps : undefined) ?? [];
    if (keeps.length > 2) throw new Error(`Template "${raw.key}": keeps at most two parts`);
    const variantParts = keeps.map((key) => {
      const i = parts.findIndex((p) => p.key === key);
      if (i < 0) throw new Error(`Template "${raw.key}": no part "${key}"`);
      return i;
    });
    return {
      key: raw.key,
      name: raw.name,
      makes: materials.require(raw.makes).numId,
      yield: raw.yield,
      place: raw.place,
      variantParts,
      parts,
    };
  });
  return {
    slots: craftingData.slots,
    templates,
    pick: { head: fits(craftingData.pick.head), handle: fits(craftingData.pick.handle), pay },
  };
}
