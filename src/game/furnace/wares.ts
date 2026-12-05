import type { MaterialDef, MaterialRegistry } from '@/content/materials';
import type { KilnTuning } from '@/content/tuning';
import {
  averageProps,
  MIX_PROPS,
  MixBook,
  normalize,
  twisted,
  type Composition,
  type MixBookSnapshot,
  type MixDef,
  type MixProps,
  type MixResult,
} from './mixes';

/**
 * Kiln wares get material ids here, one per distinct mix fired in a world,
 * below the alloys. Like alloys they fit an item key's 10-bit variant, so a
 * ware is `itemKey(ware, wareId)`, and they are never tiles.
 */
export const FIRST_WARE_ID = 256;
export const LAST_WARE_ID = 511;

export const isWareId = (id: number): boolean => id >= FIRST_WARE_ID && id <= LAST_WARE_ID;

/** What a mineral does in the kiln: clay binds, sand and quartz melt into glass, stone is grog. */
export type MineralRole = 'clay' | 'glass' | 'grog';

export interface Mineral {
  role: MineralRole;
  /** The heat it fires at, in degrees; a mix needs the weighted average. */
  fires: number;
}

/** The minerals a kiln takes, by material id. */
export function loadMinerals(t: KilnTuning, materials: MaterialRegistry): Map<number, Mineral> {
  const out = new Map<number, Mineral>();
  for (const [key, m] of Object.entries(t.minerals)) {
    out.set(materials.require(key).numId, { role: m.role as MineralRole, fires: m.fires });
  }
  return out;
}

export interface WareResult extends MixResult {
  /** "glass", "stoneware", "brick" or "fired-clay". */
  kind: string;
  kindName: string;
}

export type WareDef = MixDef<WareResult>;

/** How much of a mix is clay, glass formers and grog, as fractions. */
export function roleShares(comp: Composition, minerals: ReadonlyMap<number, Mineral>) {
  const s: Record<MineralRole, number> = { clay: 0, glass: 0, grog: 0 };
  for (const [m, pct] of comp) {
    const role = minerals.get(m)?.role;
    if (role) s[role] += pct / 100;
  }
  return s;
}

/**
 * What kind of ware a mix fires to, or null if too little of it is clay or
 * glass to hold together. The kinds are tried in order and the first whose
 * minimum shares the mix meets wins, so mostly sand is glass and clay with
 * plenty of stone is brick.
 */
export function wareKind(
  comp: Composition,
  minerals: ReadonlyMap<number, Mineral>,
  t: KilnTuning,
): KilnTuning['kinds'][number] | null {
  if (!comp.length) return null;
  const s = roleShares(comp, minerals);
  if (s.clay + s.glass + 1e-9 < t.minBinder) return null;
  return (
    t.kinds.find((k) =>
      Object.entries(k.when).every(([role, min]) => s[role as MineralRole] + 1e-9 >= min),
    ) ?? null
  );
}

/** The heat a mix fires at: its minerals' firing heats, averaged by share. */
export function fireHeat(comp: Composition, minerals: ReadonlyMap<number, Mineral>): number {
  return Math.round(comp.reduce((n, [m, pct]) => n + (minerals.get(m)?.fires ?? 0) * pct, 0) / 100);
}

/**
 * A ware's properties: its minerals' average, changed by firing into its kind
 * (glass is hard and brittle, brick takes heat), then pushed by the world's
 * twist for that combination of minerals.
 */
export function wareResult(
  comp: Composition,
  materials: MaterialRegistry,
  minerals: ReadonlyMap<number, Mineral>,
  seed: string,
  t: KilnTuning,
): WareResult {
  const kind = wareKind(comp, minerals, t) ?? t.kinds[t.kinds.length - 1]!;
  const raw = averageProps(comp, materials);
  const add = kind.add as Partial<MixProps>;
  const mul = kind.mul as Partial<MixProps>;
  const fired = {} as MixProps;
  for (const p of MIX_PROPS) fired[p] = raw[p] * (mul[p] ?? 1) + (add[p] ?? 0);
  return { ...twisted(comp, fired, seed, t.twist, 'ware'), kind: kind.key, kindName: kind.name };
}

/** "Clay-basalt brick 60/40", "Sand glass", "Fired clay". */
export function defaultWareName(
  comp: Composition,
  kindName: string,
  materials: MaterialRegistry,
): string {
  const parts = [...comp].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const names = parts.map(([m]) => (materials.get(m)?.name ?? '?').toLowerCase());
  const kind = kindName.toLowerCase();
  if (names.length === 1 && kind.endsWith(names[0]!)) return kindName;
  const label = `${names.join('-')} ${kind}`;
  const cap = label[0]!.toUpperCase() + label.slice(1);
  return parts.length > 1 ? `${cap} ${parts.map(([, p]) => p).join('/')}` : cap;
}

/** Every ware fired in this world, and the kiln mixes the player saved under a name. */
export class WareBook extends MixBook<WareResult> {
  constructor(
    materials: MaterialRegistry,
    readonly minerals: ReadonlyMap<number, Mineral>,
    private readonly seed: string,
    private readonly t: KilnTuning,
    inUse: () => ReadonlySet<number> = () => new Set(),
  ) {
    super(materials, FIRST_WARE_ID, LAST_WARE_ID, inUse);
  }

  /** A kiln mix is plain minerals already, by pack key. */
  compositionOf(mix: readonly (readonly [key: number, pct: number])[]): Composition {
    return normalize(mix);
  }

  kindOf(comp: Composition) {
    return wareKind(comp, this.minerals, this.t);
  }

  fireHeat(comp: Composition): number {
    return fireHeat(comp, this.minerals);
  }

  /** The ware for a mix, or null if it won't hold together or the book is full. */
  wareFor(comp: Composition): WareDef | null {
    return this.kindOf(comp) ? this.defFor(comp) : null;
  }

  protected resultOf(comp: Composition): WareResult {
    return wareResult(comp, this.materials, this.minerals, this.seed, this.t);
  }

  protected defaultName(comp: Composition): string {
    return defaultWareName(comp, this.resultOf(comp).kindName, this.materials);
  }

  /**
   * The ware as a material. Fired kinds take their main mineral's colours with
   * the second's as flecks; glass is pale, tinted by what it was melted from.
   */
  protected materialFor(w: WareDef): MaterialDef {
    const parts = [...w.comp].sort((x, y) => y[1] - x[1]);
    const main = this.materials.get(parts[0]![0])!;
    const second = parts[1] ? this.materials.get(parts[1][0]) : undefined;
    const p = w.result.props;
    const glass = w.result.kind === 'glass';
    const mv = main.visual!;
    return {
      ...main,
      numId: w.id,
      key: `ware-${w.id}`,
      name: w.name ?? defaultWareName(w.comp, w.result.kindName, this.materials),
      solid: false,
      hardness: p.hardness,
      toughness: p.toughness,
      weight: p.weight,
      heatLimit: p.heatLimit,
      conductivity: p.conductivity,
      fuel: 0,
      light: 0,
      metalName: null,
      trait: glass ? 'clear' : null,
      ware: w.result.kind,
      visual: glass
        ? { base: 'fog', dark: 'slate', light: 'bone', accent: mv.light, pattern: 'ware' }
        : {
            base: mv.base,
            dark: mv.dark,
            light: mv.light,
            accent: second?.visual?.base ?? mv.dark,
            pattern: 'ware',
          },
    };
  }
}

export type WareBookSnapshot = MixBookSnapshot;
