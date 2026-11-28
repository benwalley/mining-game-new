import { createRng } from '@/core/random/rng';
import type { MaterialDef, MaterialRegistry } from '@/content/materials';
import type { AlloyTuning } from '@/content/tuning';
import { keyVariant } from '../craft/itemKey';

/**
 * Alloys get material ids from here up, one per distinct mix made in a world.
 * They fit the 10 bits an item key keeps for a remembered material, so an alloy
 * ingot is `itemKey(ingot, alloyId)` like any other. Never generated, never a
 * tile; the world's save keeps what each id means.
 */
export const FIRST_ALLOY_ID = 512;
export const LAST_ALLOY_ID = 1023;

export const isAlloyId = (id: number): boolean => id >= FIRST_ALLOY_ID && id <= LAST_ALLOY_ID;

/** Base metals and whole percentages summing to 100, sorted by metal id. */
export type Composition = readonly (readonly [metal: number, pct: number])[];

/** The properties a mix changes. */
export const ALLOY_PROPS = [
  'hardness',
  'toughness',
  'weight',
  'heatLimit',
  'conductivity',
] as const;
export type AlloyProp = (typeof ALLOY_PROPS)[number];
export type AlloyProps = Record<AlloyProp, number>;

/** Which way is better for each property, or 0 where it's a trade-off. */
const GOOD_SIGN: AlloyProps = {
  hardness: 1,
  toughness: 1,
  weight: -1,
  heatLimit: 1,
  conductivity: 0,
};

export type AlloyQuality = 'excellent' | 'good' | 'ordinary' | 'brittle';

export interface AlloyResult {
  props: AlloyProps;
  /** The plain weighted average, before the twist, so the sheet can show what the twist did. */
  average: AlloyProps;
  /** How near the mix is to its combination's best ratio, 0–1. */
  closeness: number;
  quality: AlloyQuality;
}

/**
 * Rounds shares to whole percentages that sum to 100 (largest remainder first),
 * merges repeats, drops zeros and sorts by metal, so equal mixes compare equal.
 */
export function normalize(
  shares: readonly (readonly [metal: number, share: number])[],
): Composition {
  const merged = new Map<number, number>();
  for (const [m, s] of shares) if (s > 0) merged.set(m, (merged.get(m) ?? 0) + s);
  const total = [...merged.values()].reduce((a, b) => a + b, 0);
  if (total <= 0) return [];
  const raw = [...merged].map(([m, s]) => ({ m, exact: (s / total) * 100 }));
  const out = raw.map((r) => ({
    m: r.m,
    pct: Math.floor(r.exact),
    rem: r.exact - Math.floor(r.exact),
  }));
  let left = 100 - out.reduce((a, r) => a + r.pct, 0);
  for (const r of [...out].sort((a, b) => b.rem - a.rem || a.m - b.m)) {
    if (left-- <= 0) break;
    r.pct++;
  }
  return out
    .filter((r) => r.pct > 0)
    .sort((a, b) => a.m - b.m)
    .map((r) => [r.m, r.pct] as const);
}

export const compositionKey = (c: Composition): string => c.map(([m, p]) => `${m}:${p}`).join(',');

/**
 * What the world seed decides for one combination of metals: the ratio where
 * its twist is strongest, and how far, and which way, it pushes each property.
 * Most pushes go the useful way, so a sweet spot is usually worth finding.
 */
export function twistFor(
  metals: readonly number[],
  seed: string,
  t: AlloyTuning,
): { best: number[]; nudge: AlloyProps } {
  const rng = createRng(`alloy/${seed}/${[...metals].sort((a, b) => a - b).join('-')}`);
  const raw = metals.map(() => rng.range(t.bestMinShare, 1));
  const sum = raw.reduce((a, b) => a + b, 0);
  const boost = 1 + t.extraMetalBoost * Math.max(0, metals.length - 2);
  const nudge = {} as AlloyProps;
  for (const prop of ALLOY_PROPS) {
    const max = prop === 'heatLimit' ? t.heatNudgeMax : t.nudgeMax;
    const size = rng.range(Math.min(t.nudgeMin, max), max) * boost;
    const sign = GOOD_SIGN[prop] || 1;
    nudge[prop] = (rng.chance(t.goodChance) ? sign : -sign) * size;
  }
  return { best: raw.map((r) => r / sum), nudge };
}

/**
 * A mix's properties: the weighted average of its metals, pushed by its
 * combination's twist in proportion to how near the mix is to the best ratio.
 * The sweet spot narrows with every metal past two, and a mix of three or more
 * that misses it comes out brittle.
 */
export function alloyResult(
  comp: Composition,
  materials: MaterialRegistry,
  seed: string,
  t: AlloyTuning,
): AlloyResult {
  const average = {} as AlloyProps;
  for (const prop of ALLOY_PROPS) {
    average[prop] =
      comp.reduce((sum, [m, pct]) => sum + (materials.get(m)?.[prop] ?? 0) * pct, 0) / 100;
  }
  const n = comp.length;
  if (n < 2) return { props: { ...average }, average, closeness: 0, quality: 'ordinary' };
  const metals = comp.map(([m]) => m);
  const { best, nudge } = twistFor(metals, seed, t);
  const dist = Math.hypot(...comp.map(([, pct], i) => pct / 100 - best[i]!));
  const width = t.width2 * Math.pow(t.narrowPerExtra, n - 2);
  const closeness = Math.exp(-((dist / width) ** 2));
  const props = {} as AlloyProps;
  for (const prop of ALLOY_PROPS) props[prop] = average[prop] * (1 + nudge[prop] * closeness);
  const brittle =
    n >= 3 ? Math.min(t.maxBrittle, t.brittlePerExtra * (n - 2)) * (1 - closeness) : 0;
  props.toughness *= 1 - brittle;
  for (const prop of ALLOY_PROPS) props[prop] = Math.max(0.1, Math.round(props[prop] * 10) / 10);
  // Conductivity is a 1–10 scale like every material's.
  props.conductivity = Math.max(1, Math.min(10, props.conductivity));
  const quality: AlloyQuality =
    closeness >= t.excellentAt
      ? 'excellent'
      : closeness >= t.goodAt
        ? 'good'
        : n >= 3
          ? 'brittle'
          : 'ordinary';
  return { props, average, closeness, quality };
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

/** What a save keeps of the alloys: every one made in the world, and the recipes the player saved. */
export interface AlloyBookSnapshot {
  alloys: [id: number, comp: [metal: number, pct: number][], name: string | null][];
  recipes: [name: string, comp: [metal: number, pct: number][]][];
}

export interface AlloyDef {
  id: number;
  comp: Composition;
  /** The player's name for it, or null for the default. */
  name: string | null;
  result: AlloyResult;
}

/**
 * Every alloy made in this world, registered as a material so the pick, boots,
 * suit and chest read its properties like any other metal's, plus the mixes
 * the player chose to save under a name. Nothing is saved as a recipe on its
 * own; the alloys themselves are kept so the items made of them stay valid.
 */
export class AlloyBook {
  revision = 0;
  private readonly byId = new Map<number, AlloyDef>();
  private readonly byKey = new Map<string, number>();
  private readonly saved: { name: string; comp: Composition }[] = [];

  constructor(
    private readonly materials: MaterialRegistry,
    private readonly seed: string,
    private readonly t: AlloyTuning,
    /** Alloy ids still used by something (pack, chests, gear, the pick), so full books can reuse the rest. */
    private readonly inUse: () => ReadonlySet<number> = () => new Set(),
  ) {}

  get(id: number): AlloyDef | undefined {
    return this.byId.get(id);
  }

  get recipes(): readonly { name: string; comp: Composition }[] {
    return this.saved;
  }

  /** The alloy for a mix: the same one again if this exact mix was made before. Null if the book is full. */
  alloyFor(comp: Composition): AlloyDef | null {
    const key = compositionKey(comp);
    const known = this.byKey.get(key);
    if (known !== undefined) return this.byId.get(known)!;
    const id = this.freeId();
    if (id === null) return null;
    return this.add(id, comp, null);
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

  /** What a mix would make, without making it. */
  preview(comp: Composition): AlloyResult {
    return alloyResult(comp, this.materials, this.seed, this.t);
  }

  nameOf(id: number): string {
    const a = this.byId.get(id);
    return a ? (a.name ?? defaultAlloyName(a.comp, this.materials)) : '?';
  }

  /** Names an alloy and saves its mix under that name, replacing a saved mix of the same name. */
  nameAndSave(id: number, name: string): void {
    const a = this.byId.get(id);
    const clean = name.trim().slice(0, 24);
    if (!a || !clean) return;
    a.name = clean;
    this.materials.get(id)!.name = clean;
    const i = this.saved.findIndex((r) => r.name.toLowerCase() === clean.toLowerCase());
    if (i >= 0) this.saved.splice(i, 1);
    this.saved.push({ name: clean, comp: a.comp });
    this.revision++;
  }

  forget(name: string): void {
    const i = this.saved.findIndex((r) => r.name === name);
    if (i < 0) return;
    this.saved.splice(i, 1);
    this.revision++;
  }

  snapshot(): AlloyBookSnapshot {
    return {
      alloys: [...this.byId.values()].map((a) => [a.id, a.comp.map(([m, p]) => [m, p]), a.name]),
      recipes: this.saved.map((r) => [r.name, r.comp.map(([m, p]) => [m, p])]),
    };
  }

  restore(s: AlloyBookSnapshot): void {
    for (const id of this.byId.keys()) this.materials.unregister(id);
    this.byId.clear();
    this.byKey.clear();
    this.saved.length = 0;
    for (const [id, comp, name] of s.alloys) {
      if (isAlloyId(id)) this.add(id, normalize(comp), name);
    }
    for (const [name, comp] of s.recipes) this.saved.push({ name, comp: normalize(comp) });
    this.revision++;
  }

  private add(id: number, comp: Composition, name: string | null): AlloyDef {
    const result = alloyResult(comp, this.materials, this.seed, this.t);
    const def: AlloyDef = { id, comp, name, result };
    this.byId.set(id, def);
    this.byKey.set(compositionKey(comp), id);
    this.materials.register(this.materialFor(def));
    this.revision++;
    return def;
  }

  private freeId(): number | null {
    for (let id = FIRST_ALLOY_ID; id <= LAST_ALLOY_ID; id++) if (!this.byId.has(id)) return id;
    // Full: reuse an alloy nothing holds any more (and no saved recipe names).
    const used = this.inUse();
    const named = new Set(this.saved.map((r) => compositionKey(r.comp)));
    for (const [id, a] of this.byId) {
      if (used.has(id) || named.has(compositionKey(a.comp))) continue;
      this.byId.delete(id);
      this.byKey.delete(compositionKey(a.comp));
      this.materials.unregister(id);
      return id;
    }
    return null;
  }

  /** The alloy as a material: its own properties, drawn in its main metal's colours with the second's shine. */
  private materialFor(a: AlloyDef): MaterialDef {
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
