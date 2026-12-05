import { createRng } from '@/core/random/rng';
import type { MaterialDef, MaterialRegistry } from '@/content/materials';
import type { AlloyTuning } from '@/content/tuning';

/**
 * What alloys and kiln wares share: a mix of ingredients by whole percent, a
 * seeded twist that's strongest at a hidden best ratio, and a book that gives
 * each distinct mix made in a world its own material id.
 */

/** Ingredients (material ids) and whole percentages summing to 100, sorted by id. */
export type Composition = readonly (readonly [material: number, pct: number])[];

/** The properties a mix changes. */
export const MIX_PROPS = ['hardness', 'toughness', 'weight', 'heatLimit', 'conductivity'] as const;
export type MixProp = (typeof MIX_PROPS)[number];
export type MixProps = Record<MixProp, number>;

/** The sweet-spot numbers; alloys and the kiln each have their own set. */
export type TwistTuning = AlloyTuning;

/** Which way is better for each property, or 0 where it's a trade-off. */
const GOOD_SIGN: MixProps = {
  hardness: 1,
  toughness: 1,
  weight: -1,
  heatLimit: 1,
  conductivity: 0,
};

export type MixQuality = 'excellent' | 'good' | 'ordinary' | 'brittle';

export interface MixResult {
  props: MixProps;
  /** The properties before the twist, so the sheet can show what the twist did. */
  average: MixProps;
  /** How near the mix is to its combination's best ratio, 0–1. */
  closeness: number;
  quality: MixQuality;
}

/**
 * Rounds shares to whole percentages that sum to 100 (largest remainder first),
 * merges repeats, drops zeros and sorts by id, so equal mixes compare equal.
 */
export function normalize(
  shares: readonly (readonly [material: number, share: number])[],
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

export const sameComposition = (a: Composition, b: Composition): boolean =>
  compositionKey(a) === compositionKey(b);

/** The weighted average of each property over the mix. */
export function averageProps(comp: Composition, materials: MaterialRegistry): MixProps {
  const average = {} as MixProps;
  for (const prop of MIX_PROPS) {
    average[prop] =
      comp.reduce((sum, [m, pct]) => sum + (materials.get(m)?.[prop] ?? 0) * pct, 0) / 100;
  }
  return average;
}

/**
 * What the world seed decides for one combination of ingredients: the ratio
 * where its twist is strongest, and how far, and which way, it pushes each
 * property. Most pushes go the useful way, so a sweet spot is usually worth
 * finding. `salt` keeps alloys and kiln wares of the same ids apart.
 */
export function twistFor(
  ids: readonly number[],
  seed: string,
  t: TwistTuning,
  salt = 'alloy',
): { best: number[]; nudge: MixProps } {
  const rng = createRng(`${salt}/${seed}/${[...ids].sort((a, b) => a - b).join('-')}`);
  const raw = ids.map(() => rng.range(t.bestMinShare, 1));
  const sum = raw.reduce((a, b) => a + b, 0);
  const boost = 1 + t.extraMetalBoost * Math.max(0, ids.length - 2);
  const nudge = {} as MixProps;
  for (const prop of MIX_PROPS) {
    const max = prop === 'heatLimit' ? t.heatNudgeMax : t.nudgeMax;
    const size = rng.range(Math.min(t.nudgeMin, max), max) * boost;
    const sign = GOOD_SIGN[prop] || 1;
    nudge[prop] = (rng.chance(t.goodChance) ? sign : -sign) * size;
  }
  return { best: raw.map((r) => r / sum), nudge };
}

/**
 * Pushes a mix's starting properties by its combination's twist, in proportion
 * to how near the mix is to the best ratio. The sweet spot narrows with every
 * ingredient past two, and a mix of three or more that misses it comes out
 * brittle.
 */
export function twisted(
  comp: Composition,
  average: MixProps,
  seed: string,
  t: TwistTuning,
  salt?: string,
): MixResult {
  const n = comp.length;
  if (n < 2) return { props: rounded(average), average, closeness: 0, quality: 'ordinary' };
  const { best, nudge } = twistFor(
    comp.map(([m]) => m),
    seed,
    t,
    salt,
  );
  const dist = Math.hypot(...comp.map(([, pct], i) => pct / 100 - best[i]!));
  const width = t.width2 * Math.pow(t.narrowPerExtra, n - 2);
  const closeness = Math.exp(-((dist / width) ** 2));
  const props = {} as MixProps;
  for (const prop of MIX_PROPS) props[prop] = average[prop] * (1 + nudge[prop] * closeness);
  const brittle =
    n >= 3 ? Math.min(t.maxBrittle, t.brittlePerExtra * (n - 2)) * (1 - closeness) : 0;
  props.toughness *= 1 - brittle;
  const quality: MixQuality =
    closeness >= t.excellentAt
      ? 'excellent'
      : closeness >= t.goodAt
        ? 'good'
        : n >= 3
          ? 'brittle'
          : 'ordinary';
  return { props: rounded(props), average, closeness, quality };
}

/** One decimal, at least 0.1, and conductivity on the 1–10 scale every material uses. */
function rounded(p: MixProps): MixProps {
  const out = {} as MixProps;
  for (const prop of MIX_PROPS) out[prop] = Math.max(0.1, Math.round(p[prop] * 10) / 10);
  out.conductivity = Math.max(1, Math.min(10, out.conductivity));
  return out;
}

/** What a save keeps of a book: every mix made in the world, and the ones the player saved. */
export interface MixBookSnapshot {
  alloys: [id: number, comp: [material: number, pct: number][], name: string | null][];
  recipes: [name: string, comp: [material: number, pct: number][]][];
}

export interface MixDef<R extends MixResult> {
  id: number;
  comp: Composition;
  /** The player's name for it, or null for the default. */
  name: string | null;
  result: R;
}

/**
 * Every mix made in this world, registered as a material so the pick, gear,
 * furnaces and chests read its properties like any other material's, plus the
 * mixes the player chose to save under a name. Nothing is saved as a recipe on
 * its own; the mixes themselves are kept so the items made of them stay valid.
 */
export abstract class MixBook<R extends MixResult> {
  revision = 0;
  protected readonly byId = new Map<number, MixDef<R>>();
  private readonly byKey = new Map<string, number>();
  private readonly saved: { name: string; comp: Composition }[] = [];

  constructor(
    protected readonly materials: MaterialRegistry,
    private readonly firstId: number,
    private readonly lastId: number,
    /** Ids still used by something (pack, chests, gear, the pick), so a full book can reuse the rest. */
    private readonly inUse: () => ReadonlySet<number>,
  ) {}

  /** What a mix makes, before it's given an id. */
  protected abstract resultOf(comp: Composition): R;
  protected abstract defaultName(comp: Composition): string;
  /** The mix as a material, with its own properties and look. */
  protected abstract materialFor(def: MixDef<R>): MaterialDef;

  owns(id: number): boolean {
    return id >= this.firstId && id <= this.lastId;
  }

  get(id: number): MixDef<R> | undefined {
    return this.byId.get(id);
  }

  get recipes(): readonly { name: string; comp: Composition }[] {
    return this.saved;
  }

  /** The entry for a mix: the same one again if this exact mix was made before. Null if the book is full. */
  defFor(comp: Composition): MixDef<R> | null {
    const known = this.byKey.get(compositionKey(comp));
    if (known !== undefined) return this.byId.get(known)!;
    const id = this.freeId();
    if (id === null) return null;
    return this.add(id, comp, null);
  }

  /** What a mix would make, without making it. */
  preview(comp: Composition): R {
    return this.resultOf(comp);
  }

  nameOf(id: number): string {
    const a = this.byId.get(id);
    return a ? (a.name ?? this.defaultName(a.comp)) : '?';
  }

  /** Names a mix and saves it under that name, replacing a saved mix of the same name. */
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

  snapshot(): MixBookSnapshot {
    return {
      alloys: [...this.byId.values()].map((a) => [a.id, a.comp.map(([m, p]) => [m, p]), a.name]),
      recipes: this.saved.map((r) => [r.name, r.comp.map(([m, p]) => [m, p])]),
    };
  }

  restore(s: MixBookSnapshot): void {
    for (const id of this.byId.keys()) this.materials.unregister(id);
    this.byId.clear();
    this.byKey.clear();
    this.saved.length = 0;
    for (const [id, comp, name] of s.alloys) {
      if (this.owns(id)) this.add(id, normalize(comp), name);
    }
    for (const [name, comp] of s.recipes) this.saved.push({ name, comp: normalize(comp) });
    this.revision++;
  }

  private add(id: number, comp: Composition, name: string | null): MixDef<R> {
    const def: MixDef<R> = { id, comp, name, result: this.resultOf(comp) };
    this.byId.set(id, def);
    this.byKey.set(compositionKey(comp), id);
    this.materials.register(this.materialFor(def));
    this.revision++;
    return def;
  }

  private freeId(): number | null {
    for (let id = this.firstId; id <= this.lastId; id++) if (!this.byId.has(id)) return id;
    // Full: reuse a mix nothing holds any more (and no saved recipe names).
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
}
