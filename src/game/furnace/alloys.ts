import type { MaterialDef, MaterialRegistry } from '@/content/materials';
import type { AlloyTuning } from '@/content/tuning';
import { keyVariant } from '../craft/itemKey';
import {
  averageProps,
  MixBook,
  normalize,
  twisted,
  type Composition,
  type MixBookSnapshot,
  type MixDef,
  type MixQuality,
  type MixResult,
} from './mixes';

export { compositionKey, normalize, twistFor, type Composition } from './mixes';

/**
 * Alloys get material ids from here up, one per distinct mix made in a world.
 * They fit the 10 bits an item key keeps for a remembered material, so an alloy
 * ingot is `itemKey(ingot, alloyId)` like any other. Never generated, never a
 * tile; the world's save keeps what each id means.
 */
export const FIRST_ALLOY_ID = 512;
export const LAST_ALLOY_ID = 1023;

export const isAlloyId = (id: number): boolean => id >= FIRST_ALLOY_ID && id <= LAST_ALLOY_ID;

export type AlloyQuality = MixQuality;
export type AlloyResult = MixResult;
export type AlloyDef = MixDef<AlloyResult>;
export type AlloyBookSnapshot = MixBookSnapshot;

/**
 * A mix's properties: the weighted average of its metals, pushed by its
 * combination's twist in proportion to how near the mix is to the best ratio.
 */
export function alloyResult(
  comp: Composition,
  materials: MaterialRegistry,
  seed: string,
  t: AlloyTuning,
): AlloyResult {
  return twisted(comp, averageProps(comp, materials), seed, t);
}

/** "Copper-tin 70/30": the metals by share, largest first. */
export function defaultAlloyName(comp: Composition, materials: MaterialRegistry): string {
  const parts = [...comp].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const names = parts.map(([m], i) => {
    const name = materials.get(m)?.metalName ?? materials.get(m)?.name ?? '?';
    return i === 0 ? name : name.toLowerCase();
  });
  return `${names.join('-')} ${parts.map(([, p]) => p).join('/')}`;
}

/** Every alloy made in this world, and the mixes the player saved under a name. */
export class AlloyBook extends MixBook<AlloyResult> {
  constructor(
    materials: MaterialRegistry,
    private readonly seed: string,
    private readonly t: AlloyTuning,
    inUse: () => ReadonlySet<number> = () => new Set(),
  ) {
    super(materials, FIRST_ALLOY_ID, LAST_ALLOY_ID, inUse);
  }

  /** The alloy for a mix: the same one again if this exact mix was made before. Null if the book is full. */
  alloyFor(comp: Composition): AlloyDef | null {
    return this.defFor(comp);
  }

  /**
   * The base metals a furnace mix comes to. Keys are ingots; an alloy ingot
   * counts as the metals it's made of, so alloys can be mixed again.
   */
  compositionOf(mix: readonly (readonly [key: number, pct: number])[]): Composition {
    const shares: [number, number][] = [];
    for (const [key, pct] of mix) {
      const metal = keyVariant(key);
      const alloy = this.byId.get(metal);
      if (alloy) for (const [m, p] of alloy.comp) shares.push([m, (pct * p) / 100]);
      else shares.push([metal, pct]);
    }
    return normalize(shares);
  }

  protected resultOf(comp: Composition): AlloyResult {
    return alloyResult(comp, this.materials, this.seed, this.t);
  }

  protected defaultName(comp: Composition): string {
    return defaultAlloyName(comp, this.materials);
  }

  /** The alloy as a material: its own properties, drawn in its main metal's colours with the second's shine. */
  protected materialFor(a: AlloyDef): MaterialDef {
    const parts = [...a.comp].sort((x, y) => y[1] - x[1]);
    const main = this.materials.get(parts[0]![0])!;
    const second = parts[1] ? this.materials.get(parts[1][0]) : undefined;
    const p = a.result.props;
    return {
      ...main,
      numId: a.id,
      key: `alloy-${a.id}`,
      name: a.name ?? defaultAlloyName(a.comp, this.materials),
      hardness: p.hardness,
      toughness: p.toughness,
      weight: p.weight,
      heatLimit: p.heatLimit,
      conductivity: p.conductivity,
      metalName: null,
      trait: null,
      visual: main.visual && {
        ...main.visual,
        accentLight: second?.visual?.accent ?? main.visual.accentLight,
      },
    };
  }
}
