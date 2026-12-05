import type { FurnaceTuning } from '@/content/tuning';
import { evenShares, rescale, setShare } from './mix';

/** One stack inside a furnace: a pack key and how many. */
export interface Stack {
  key: number;
  count: number;
}

/** A furnace smelts and casts metal; a kiln fires minerals into wares. Both run the same fire. */
export type Station = 'furnace' | 'kiln';

/** What a furnace is made of, which never changes once it's built. */
export interface FurnaceSpec {
  station: Station;
  walls: number;
  mortar: number;
  /** The hottest it runs without strain, in degrees. Past this it leaks heat and cracks. */
  hold: number;
  /** Footprint in tiles. Every furnace is 1×1 for now; bigger ones are meant for later. */
  w: number;
  h: number;
}

/** What the furnace needs to know about the things put in it. */
export interface FurnaceRules {
  /** The fuel value of an item, or 0 if it doesn't burn. */
  fuelOf(key: number): number;
  /** The temperature an ore smelts at, or null if it isn't an ore. */
  meltOf(key: number): number | null;
  /** The ingot an ore smelts into. */
  ingotOf(key: number): number;
  /** The temperature an ingot (of a metal or an alloy) melts at, or null if it isn't one. */
  castMeltOf(key: number): number | null;
  /** What a mix makes, by share (an alloy ingot, or a kiln ware); null if nothing new can be made. */
  alloyOf(mix: readonly (readonly [key: number, pct: number])[]): number | null;
  /** How hot a mix must run. Missing: the hottest-melting thing in it, as for an alloy. */
  mixMeltOf?(mix: readonly (readonly [key: number, pct: number])[]): number;
  /** Whether a mix makes anything at all, as a kiln mix with too little clay won't. */
  canMix?(mix: readonly (readonly [key: number, pct: number])[]): boolean;
}

/** Ingots of one kind in the crucible, their share of the mix, and how much of them is molten. */
export interface MetalStack extends Stack {
  /** Whole percent of the mix; the shares of everything in the crucible sum to 100. */
  share: number;
  /** Ingots already melted but not yet cast, fractional. */
  melt: number;
}

/** What's around the furnace this step. */
export interface FurnaceEnv {
  /** Ambient temperature for the furnace's row, in degrees. */
  ambient: number;
  /** Heat from lava or molten metal touching it: the sum of each side's share, 0–4. */
  hotSides: number;
}

export type FurnaceEvent =
  | { kind: 'lit' }
  | { kind: 'out' }
  | { kind: 'smelted'; ingot: number }
  | { kind: 'cast'; ingot: number }
  | { kind: 'cracked' };

export type FurnaceSlot = 'ore' | 'fuel' | 'metals';

/** What a save keeps of one furnace. */
export interface FurnaceSnapshot {
  /** Missing in saves from before kilns: a furnace. */
  station?: Station;
  walls: number;
  mortar: number;
  temp: number;
  ore: [key: number, count: number] | null;
  fuel: [key: number, count: number] | null;
  out: [key: number, count: number][];
  burnLeft: number;
  burnHeat: number;
  progress: number;
  draft: number;
  strain: number;
  /** Missing in saves from before alloys: an empty crucible. */
  metals?: [key: number, count: number, share: number, melt: number][];
}

/**
 * One furnace's fire, load and heat. Burning fuel pulls its temperature toward
 * a target set by the fuel and the draft (how hard the air is pushed), plus
 * any lava touching it. At or above an ore's melting point the ore turns into
 * ingots, faster the hotter it runs. Loaded with ingots of two or more kinds
 * instead, it casts alloy ingots at the mix the player sets, once it's hot
 * enough for every metal in the mix. Above the walls' hold it strains, and if
 * the strain fills it cracks. No rendering, timing or world access: callers
 * pass the time step and surroundings in.
 */
export class Furnace {
  temp: number;
  ore: Stack | null = null;
  fuel: Stack | null = null;
  out: Stack[] = [];
  /** The crucible: ingots to cast into an alloy. Never alongside ore. */
  metals: MetalStack[] = [];
  /** Burn seconds left in the fuel unit on the fire, at a draft of 0.5. */
  burnLeft = 0;
  /** Degrees above ambient the unit on the fire gives at full draft. */
  burnHeat = 0;
  /** How far the current ore unit (or alloy ingot) is toward done, 0–1. */
  progress = 0;
  /** How hard the air is pushed, 0–1. More draft runs hotter and burns fuel faster. */
  draft = 0.5;
  /** Damage from running too hot, 0–1; it cracks at 1 and recovers slowly once cooler. */
  strain = 0;
  cracked = false;

  constructor(
    readonly spec: FurnaceSpec,
    private readonly t: FurnaceTuning,
    ambient: number,
  ) {
    this.temp = ambient;
  }

  get burning(): boolean {
    return this.burnLeft > 0;
  }

  /** The fewest things a mix takes: two metals for an alloy, but a kiln fires one mineral alone. */
  get minMix(): number {
    return this.spec.station === 'kiln' ? 1 : 2;
  }

  get outCount(): number {
    return this.out.reduce((n, s) => n + s.count, 0);
  }

  /** Whether there's anything inside, which stops it being dug up. */
  get holdsAnything(): boolean {
    return (
      this.ore !== null ||
      this.fuel !== null ||
      this.out.length > 0 ||
      this.metals.some((m) => m.count > 0) ||
      this.burning
    );
  }

  /** How many of this would go in, and into which slot. Ore and ingots never share the furnace. */
  room(key: number, rules: FurnaceRules): { slot: FurnaceSlot; n: number } | null {
    if (rules.meltOf(key) !== null) {
      if ((this.ore && this.ore.key !== key) || this.metals.length) return { slot: 'ore', n: 0 };
      return { slot: 'ore', n: this.t.oreCapacity - (this.ore?.count ?? 0) };
    }
    if (rules.castMeltOf(key) !== null) {
      if (this.ore) return { slot: 'metals', n: 0 };
      const held = this.metals.reduce((n, m) => n + m.count, 0);
      return { slot: 'metals', n: this.t.oreCapacity - held };
    }
    if (rules.fuelOf(key) > 0) {
      if (this.fuel && this.fuel.key !== key) return { slot: 'fuel', n: 0 };
      return { slot: 'fuel', n: this.t.fuelCapacity - (this.fuel?.count ?? 0) };
    }
    return null;
  }

  /** Puts up to `n` in its slot. Returns how many went in. */
  load(key: number, n: number, rules: FurnaceRules): number {
    const room = this.room(key, rules);
    const moved = room ? Math.max(0, Math.min(n, room.n)) : 0;
    if (!room || moved === 0) return 0;
    if (room.slot === 'metals') {
      const metal = this.metals.find((m) => m.key === key);
      if (metal) {
        metal.count += moved;
      } else {
        // A new metal: the mix starts even, ready to be slid.
        this.metals.push({ key, count: moved, share: 0, melt: 0 });
        const even = evenShares(this.metals.length);
        this.metals.forEach((m, i) => (m.share = even[i]!));
      }
      return moved;
    }
    const stack = this[room.slot];
    if (stack) stack.count += moved;
    else this[room.slot] = { key, count: moved };
    return moved;
  }

  /** Takes up to `n` back out of a slot, or of one output stack. Returns how many. */
  unload(slot: FurnaceSlot | 'out', key: number, n: number): number {
    if (slot === 'metals') {
      const i = this.metals.findIndex((m) => m.key === key);
      const metal = this.metals[i];
      if (!metal) return 0;
      const moved = Math.min(n, metal.count);
      metal.count -= moved;
      if (metal.count === 0) {
        // What was molten of it goes with it, and the rest of the mix closes up.
        this.metals.splice(i, 1);
        const fixed = rescale(this.metals.map((m) => m.share));
        this.metals.forEach((m, j) => (m.share = fixed[j]!));
        this.progress = 0;
      }
      return moved;
    }
    if (slot === 'out') {
      const i = this.out.findIndex((s) => s.key === key);
      const stack = this.out[i];
      if (!stack) return 0;
      const moved = Math.min(n, stack.count);
      stack.count -= moved;
      if (stack.count === 0) this.out.splice(i, 1);
      return moved;
    }
    const stack = this[slot];
    if (!stack || stack.key !== key) return 0;
    const moved = Math.min(n, stack.count);
    stack.count -= moved;
    if (stack.count === 0) this[slot] = null;
    if (slot === 'ore' && !this.ore) this.progress = 0;
    return moved;
  }

  /** Slides one metal's share of the mix; the others make room in proportion. */
  setShare(key: number, pct: number): void {
    const i = this.metals.findIndex((m) => m.key === key);
    if (i < 0) return;
    const shares = setShare(
      this.metals.map((m) => m.share),
      i,
      pct,
    );
    this.metals.forEach((m, j) => (m.share = shares[j]!));
  }

  /** Sets the whole mix at once, as when a saved recipe is picked; metals not named go to 0. */
  setMix(shares: ReadonlyMap<number, number>): void {
    const raw = this.metals.map((m) => shares.get(m.key) ?? 0);
    if (raw.every((r) => r <= 0)) return;
    const fixed = rescale(raw);
    this.metals.forEach((m, j) => (m.share = fixed[j]!));
  }

  /** The metals in the mix (share above 0), as pack key and share. */
  get mix(): [key: number, pct: number][] {
    return this.metals.filter((m) => m.share > 0).map((m) => [m.key, m.share]);
  }

  /** Whether the crucible holds enough of each metal in the mix for one more alloy ingot. */
  get canCast(): boolean {
    const active = this.metals.filter((m) => m.share > 0);
    return (
      active.length >= this.minMix && active.every((m) => m.melt + m.count + 1e-9 >= m.share / 100)
    );
  }

  /** The temperature the fire is pulling toward. */
  target(env: FurnaceEnv): number {
    const t = this.t;
    const draftHeat = t.lowDraftHeat + (1 - t.lowDraftHeat) * this.draft;
    const fire = this.burning ? this.burnHeat * draftHeat : 0;
    return env.ambient + fire + env.hotSides * t.lavaHeatPerSide;
  }

  /** How hot it needs to be: the ore's melting point, or what the mix needs. */
  meltPoint(rules: FurnaceRules): number | null {
    if (this.ore) return rules.meltOf(this.ore.key);
    const active = this.metals.filter((m) => m.share > 0);
    if (active.length < this.minMix) return null;
    if (rules.mixMeltOf) return rules.mixMeltOf(this.mix);
    return Math.max(...active.map((m) => rules.castMeltOf(m.key) ?? 0));
  }

  /** Ingots per second right now, 0 when too cold or full. */
  smeltRate(rules: FurnaceRules): number {
    const melt = this.meltPoint(rules);
    if (melt === null || this.temp < melt || this.outCount >= this.t.outputCapacity) return 0;
    if (!this.ore && (!this.canCast || !(rules.canMix?.(this.mix) ?? true))) return 0;
    return (1 + (this.temp - melt) / this.t.degreesPerSpeedup) / this.t.smeltSeconds;
  }

  step(dt: number, env: FurnaceEnv, rules: FurnaceRules): FurnaceEvent[] {
    if (this.cracked || dt <= 0) return [];
    const t = this.t;
    const events: FurnaceEvent[] = [];

    // A new unit goes on the fire as soon as the last one is spent.
    if (!this.burning && this.fuel) {
      this.burnHeat = rules.fuelOf(this.fuel.key) * t.heatPerFuel;
      this.burnLeft = rules.fuelOf(this.fuel.key) * t.burnSecondsPerFuel;
      if (--this.fuel.count === 0) this.fuel = null;
      events.push({ kind: 'lit' });
    } else if (this.burning) {
      this.burnLeft -= dt * (0.5 + this.draft);
      if (!this.burning) {
        this.burnLeft = 0;
        if (!this.fuel) events.push({ kind: 'out' });
      }
    }

    const target = this.target(env);
    this.temp += (target - this.temp) * (1 - Math.exp(-dt / t.heatSeconds));

    const rate = this.smeltRate(rules);
    if (rate > 0) {
      this.progress += dt * rate;
      while (this.progress >= 1 && this.ore && this.outCount < t.outputCapacity) {
        this.progress -= 1;
        const ingot = rules.ingotOf(this.ore.key);
        if (--this.ore.count === 0) this.ore = null;
        this.addOut(ingot);
        events.push({ kind: 'smelted', ingot });
      }
      while (this.progress >= 1 && !this.ore && this.canCast && this.outCount < t.outputCapacity) {
        const ingot = rules.alloyOf(this.mix);
        if (ingot === null) {
          this.progress = 1;
          break;
        }
        this.progress -= 1;
        for (const m of this.metals) {
          const need = m.share / 100;
          if (need <= 0) continue;
          while (m.melt + 1e-9 < need && m.count > 0) {
            m.count--;
            m.melt += 1;
          }
          m.melt = Math.max(0, m.melt - need);
        }
        this.addOut(ingot);
        events.push({ kind: 'cast', ingot });
      }
      if (!this.ore && !this.canCast) this.progress = 0;
    }

    const over = this.temp - this.spec.hold;
    if (over > 0) this.strain += (dt * over) / t.crackDegreeSeconds;
    else this.strain = Math.max(0, this.strain - dt * t.strainRecoverPerSecond);
    if (this.strain >= 1) {
      this.strain = 1;
      this.cracked = true;
      events.push({ kind: 'cracked' });
    }
    return events;
  }

  private addOut(ingot: number): void {
    const stack = this.out.find((s) => s.key === ingot);
    if (stack) stack.count++;
    else this.out.push({ key: ingot, count: 1 });
  }

  /** Degrees above its hold, or 0: how much heat escapes into the world. */
  get overHold(): number {
    return Math.max(0, this.temp - this.spec.hold);
  }

  snapshot(): FurnaceSnapshot {
    const pair = (s: Stack | null): [number, number] | null => (s ? [s.key, s.count] : null);
    return {
      ...(this.spec.station === 'kiln' ? { station: 'kiln' as const } : {}),
      walls: this.spec.walls,
      mortar: this.spec.mortar,
      temp: this.temp,
      ore: pair(this.ore),
      fuel: pair(this.fuel),
      out: this.out.map((s) => [s.key, s.count]),
      burnLeft: this.burnLeft,
      burnHeat: this.burnHeat,
      progress: this.progress,
      draft: this.draft,
      strain: this.strain,
      metals: this.metals.map((m) => [m.key, m.count, m.share, m.melt]),
    };
  }

  restore(s: FurnaceSnapshot): void {
    const stack = (p: [number, number] | null): Stack | null =>
      p && p[1] > 0 ? { key: p[0], count: p[1] } : null;
    this.temp = s.temp;
    this.ore = stack(s.ore);
    this.fuel = stack(s.fuel);
    this.out = s.out.filter(([, n]) => n > 0).map(([key, count]) => ({ key, count }));
    this.burnLeft = s.burnLeft;
    this.burnHeat = s.burnHeat;
    this.progress = s.progress;
    this.draft = Math.max(0, Math.min(1, s.draft));
    this.strain = s.strain;
    this.metals = (s.metals ?? []).map(([key, count, share, melt]) => ({
      key,
      count,
      share,
      melt,
    }));
  }
}

/**
 * How hot a furnace of these walls and mortar can run: the parts' heat limits,
 * averaged by how much of each it takes.
 */
export function furnaceHold(parts: readonly { count: number; heatLimit: number }[]): number {
  const total = parts.reduce((n, p) => n + p.count, 0);
  return (parts.reduce((n, p) => n + p.count * p.heatLimit, 0) / Math.max(1, total)) * 100;
}
