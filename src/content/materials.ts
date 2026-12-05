import materialsData from '@/data/materials.json';
import { isColorName, palette, type ColorName } from './palette';

export type TilePattern =
  | 'bedrock'
  | 'soil'
  | 'grain'
  | 'smooth'
  | 'fiber'
  | 'block'
  | 'vein'
  | 'crystal'
  | 'spots'
  | 'torch'
  | 'chest'
  | 'boots'
  | 'suit'
  | 'furnace'
  | 'kiln'
  | 'ingot'
  | 'ware';

/**
 * How a material is used: blocks are placed in build mode, torches, chests and
 * furnaces (kilns too) with a tap, gear is worn, and ingots and kiln wares are
 * only carried and crafted.
 */
export type MaterialKind = 'block' | 'torch' | 'chest' | 'furnace' | 'gear' | 'ingot' | 'ware';
const KINDS: readonly MaterialKind[] = [
  'block',
  'torch',
  'chest',
  'furnace',
  'gear',
  'ingot',
  'ware',
];

/** Where gear is worn: `air` holds the tool a tap in the air fires (rocket boots). */
export type GearSlotKind = 'air' | 'body';
const GEAR_SLOTS: readonly GearSlotKind[] = ['air', 'body'];

export interface MaterialVisual {
  base: ColorName;
  dark: ColorName;
  light: ColorName;
  accent?: ColorName;
  accentLight?: ColorName;
  pattern: TilePattern;
}

export interface MaterialDef {
  /** Stable id persisted in saves. Never change or reuse. */
  numId: number;
  key: string;
  name: string;
  solid: boolean;
  indestructible: boolean;
  hardness: number;
  toughness: number;
  weight: number;
  /** Melts, burns or cracks at heatLimit × 100°. */
  heatLimit: number;
  /** How fast heat passes through, 1–10. */
  conductivity: number;
  fuel: number;
  trait: string | null;
  /** Light emitted by the tile itself, 0–15. */
  light: number;
  kind: MaterialKind;
  /** Set for gear only. */
  gearSlot: GearSlotKind | null;
  /** Set for ores: the name of the metal they smelt into ("Copper"). */
  metalName: string | null;
  /** Set for kiln wares fired in play: their kind ("glass", "brick"…). */
  ware?: string;
  visual: MaterialVisual | null;
}

const PATTERNS: readonly TilePattern[] = [
  'bedrock',
  'soil',
  'grain',
  'smooth',
  'fiber',
  'block',
  'vein',
  'crystal',
  'spots',
  'torch',
  'chest',
  'boots',
  'suit',
  'furnace',
  'kiln',
  'ingot',
  'ware',
];

/** Lookup of all materials by numeric id and by key. */
export class MaterialRegistry {
  private readonly byNumId: MaterialDef[] = [];
  private readonly byKey = new Map<string, MaterialDef>();
  readonly air: MaterialDef;
  readonly bedrock: MaterialDef;
  private readonly dataMax: number;

  constructor(defs: readonly MaterialDef[]) {
    for (const def of defs) {
      if (this.byNumId[def.numId]) throw new Error(`Duplicate material numId ${def.numId}`);
      if (this.byKey.has(def.key)) throw new Error(`Duplicate material key "${def.key}"`);
      this.byNumId[def.numId] = def;
      this.byKey.set(def.key, def);
    }
    this.dataMax = this.byNumId.length - 1;
    this.air = this.require('air');
    this.bedrock = this.require('bedrock');
    if (this.air.numId !== 0) throw new Error('Material "air" must have numId 0');
  }

  /** Every material, from data and registered during play. */
  get all(): readonly MaterialDef[] {
    return this.byNumId.filter(Boolean);
  }

  /**
   * Adds a material made during play (an alloy) on this thread only. Its id
   * must be free; alloys use ids from 512 up, which data never does.
   */
  register(def: MaterialDef): void {
    if (this.byNumId[def.numId]) throw new Error(`Material numId ${def.numId} is taken`);
    this.byNumId[def.numId] = def;
    this.byKey.set(def.key, def);
  }

  unregister(numId: number): void {
    const def = this.byNumId[numId];
    if (!def) return;
    delete this.byNumId[numId];
    this.byKey.delete(def.key);
  }

  get(numId: number): MaterialDef | undefined {
    return this.byNumId[numId];
  }

  require(key: string): MaterialDef {
    const def = this.byKey.get(key);
    if (!def) throw new Error(`Unknown material "${key}"`);
    return def;
  }

  /**
   * The highest id from data. Data ids are dense, so this bounds lookup tables
   * indexed by what can be a tile; alloys registered during play sit above it
   * and are never tiles.
   */
  get maxNumId(): number {
    return this.dataMax;
  }

  colorOf(numId: number, tone: 'base' | 'dark' | 'light' | 'accent' = 'base'): string {
    const visual = this.byNumId[numId]?.visual;
    if (!visual) return palette.ink;
    return palette[tone === 'accent' ? (visual.accent ?? visual.base) : visual[tone]];
  }
}

type RawMaterial = (typeof materialsData.materials)[number];

function parseVisual(raw: RawMaterial): MaterialVisual | null {
  const v = raw.visual as Record<string, string> | null;
  if (!v) return null;
  const color = (field: string): ColorName | undefined => {
    const name = v[field];
    if (name === undefined) return undefined;
    if (!isColorName(name)) throw new Error(`Material "${raw.key}": unknown color "${name}"`);
    return name;
  };
  const pattern = v.pattern as TilePattern;
  if (!PATTERNS.includes(pattern)) {
    throw new Error(`Material "${raw.key}": unknown pattern "${v.pattern}"`);
  }
  const base = color('base');
  const dark = color('dark');
  const light = color('light');
  if (!base || !dark || !light) throw new Error(`Material "${raw.key}": base/dark/light required`);
  return { base, dark, light, accent: color('accent'), accentLight: color('accentLight'), pattern };
}

/** Parses and validates the bundled material data. */
export function loadMaterials(): MaterialRegistry {
  const defs = materialsData.materials.map((raw): MaterialDef => {
    if (!(raw.conductivity >= 1 && raw.conductivity <= 10)) {
      throw new Error(`Material "${raw.key}": conductivity must be 1–10`);
    }
    const kind = ('kind' in raw ? raw.kind : 'block') as MaterialKind;
    if (!KINDS.includes(kind)) throw new Error(`Material "${raw.key}": unknown kind "${kind}"`);
    const gearSlot = ('gearSlot' in raw ? raw.gearSlot : null) as GearSlotKind | null;
    if ((kind === 'gear') !== (gearSlot !== null) || (gearSlot && !GEAR_SLOTS.includes(gearSlot))) {
      throw new Error(`Material "${raw.key}": gear needs a gearSlot (air or body), and only gear`);
    }
    return {
      numId: raw.numId,
      key: raw.key,
      name: raw.name,
      solid: raw.solid,
      indestructible: 'indestructible' in raw ? Boolean(raw.indestructible) : false,
      hardness: raw.hardness,
      toughness: raw.toughness,
      weight: raw.weight,
      heatLimit: raw.heatLimit,
      conductivity: raw.conductivity,
      fuel: raw.fuel,
      trait: raw.trait,
      light: 'light' in raw ? Number(raw.light) : 0,
      kind,
      gearSlot,
      metalName: 'metalName' in raw ? String(raw.metalName) : null,
      visual: parseVisual(raw),
    };
  });
  return new MaterialRegistry(defs);
}
