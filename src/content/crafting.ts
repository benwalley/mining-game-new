import craftingData from '@/data/crafting.json';
import { itemKey, keyMaterial, keyVariant } from '@/game/craft/itemKey';
import { isAlloyId } from '@/game/furnace/alloys';
import type { MaterialRegistry } from './materials';

export interface PartDef {
  key: string;
  name: string;
  count: number;
  /** Pack keys that fit this part: plain materials, or ingots of a metal. */
  accepts: readonly number[];
  /**
   * The ingot material's id where any alloy ingot fits too ("ingot:alloy"), else
   * null. Alloys are made in play, so they can't be listed.
   */
  alloyIngot: number | null;
  /**
   * Whether a kiln ware fits ("ware:ceramic", "ware:glass"). Wares are fired in
   * play too, so this asks the material registry for the ware's kind.
   */
  fitsWare?: (key: number) => boolean;
}

/** Whether a pack key fits a part. */
export const partFits = (part: PartDef, key: number): boolean =>
  part.accepts.includes(key) ||
  (part.alloyIngot !== null &&
    keyMaterial(key) === part.alloyIngot &&
    isAlloyId(keyVariant(key))) ||
  (part.fitsWare?.(key) ?? false);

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
  /** Whether an alloy can make each part; it's paid in its own ingots. */
  alloy: { head: boolean; handle: boolean };
  /** The ingot material, to pay for an alloy part with. */
  ingot: number;
}

const INGOT_PREFIX = 'ingot:';
const ANY_ALLOY = 'ingot:alloy';
const WARE_PREFIX = 'ware:';
/** The ware kinds each "ware:" group in the data stands for. */
const WARE_GROUPS: Readonly<Record<string, readonly string[]>> = {
  ceramic: ['fired-clay', 'brick', 'stoneware'],
  glass: ['glass'],
};

/** Parses the bundled crafting data, resolving material keys to numIds. */
export function loadCrafting(materials: MaterialRegistry): CraftingData {
  const ingot = materials.require('ingot').numId;
  const ware = materials.require('ware').numId;
  const named = (names: readonly string[]) =>
    names.filter((n) => n !== ANY_ALLOY && !n.startsWith(WARE_PREFIX));
  const wareFit = (names: readonly string[]) => {
    const kinds = names
      .filter((n) => n.startsWith(WARE_PREFIX))
      .flatMap((n) => {
        const group = WARE_GROUPS[n.slice(WARE_PREFIX.length)];
        if (!group) throw new Error(`Unknown ware group "${n}"`);
        return group;
      });
    if (!kinds.length) return undefined;
    return (key: number) =>
      keyMaterial(key) === ware && kinds.includes(materials.get(keyVariant(key))?.ware ?? '');
  };
  /** "stone" is plain stone; "ingot:copper" is a copper ingot. */
  const key = (name: string) =>
    name.startsWith(INGOT_PREFIX)
      ? itemKey(ingot, materials.require(name.slice(INGOT_PREFIX.length)).numId)
      : materials.require(name).numId;
  const ids = (names: readonly string[]) => named(names).map(key);
  const pay = new Map<number, number>();
  const fits = (names: readonly string[]) =>
    named(names).map((name) => {
      const material = materials.require(name.replace(INGOT_PREFIX, '')).numId;
      if (name.startsWith(INGOT_PREFIX)) pay.set(material, key(name));
      return material;
    });
  const templates = craftingData.templates.map((raw): TemplateDef => {
    const parts = raw.parts.map((p) => ({
      ...p,
      accepts: ids(p.accepts),
      alloyIngot: p.accepts.includes(ANY_ALLOY) ? ingot : null,
      fitsWare: wareFit(p.accepts),
    }));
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
    pick: {
      head: fits(craftingData.pick.head),
      handle: fits(craftingData.pick.handle),
      pay,
      alloy: {
        head: craftingData.pick.head.includes(ANY_ALLOY),
        handle: craftingData.pick.handle.includes(ANY_ALLOY),
      },
      ingot,
    },
  };
}
