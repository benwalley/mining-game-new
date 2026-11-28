import type { FurnaceTuning } from '@/content/tuning';

/** One stack inside a furnace: a pack key and how many. */
export interface Stack {
  key: number;
  count: number;
}

/** What a furnace is made of, which never changes once it's built. */
export interface FurnaceSpec {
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
}

/** What's around the furnace this step. */
export interface FurnaceEnv {
  /** Ambient temperature for the furnace's row, in degrees. */
  ambient: number;
  /** Heat from lava or molten metal touching it: the sum of each side's share, 0–4. */
  hotSides: number;
}

export type FurnaceEvent =
  { kind: 'lit' } | { kind: 'out' } | { kind: 'smelted'; ingot: number } | { kind: 'cracked' };

/** What a save keeps of one furnace. */
export interface FurnaceSnapshot {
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
}

/**
 * One furnace's fire, load and heat. Burning fuel pulls its temperature toward
 * a target set by the fuel and the draft (how hard the air is pushed), plus
 * any lava touching it. At or above an ore's melting point the ore turns into
 * ingots, faster the hotter it runs. Above the walls' hold it strains, and if
 * the strain fills it cracks. No rendering, timing or world access: callers
 * pass the time step and surroundings in.
 */
export class Furnace {
  temp: number;
  ore: Stack | null = null;
  fuel: Stack | null = null;
  out: Stack[] = [];
  /** Burn seconds left in the fuel unit on the fire, at a draft of 0.5. */
  burnLeft = 0;
  /** Degrees above ambient the unit on the fire gives at full draft. */
  burnHeat = 0;
  /** How far the current ore unit is toward an ingot, 0–1. */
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

  get outCount(): number {
    return this.out.reduce((n, s) => n + s.count, 0);
  }

  /** Whether there's anything inside, which stops it being dug up. */
  get holdsAnything(): boolean {
    return this.ore !== null || this.fuel !== null || this.out.length > 0 || this.burning;
  }

  /** How many of this would go in, and into which slot. */
  room(key: number, rules: FurnaceRules): { slot: 'ore' | 'fuel'; n: number } | null {
    if (rules.meltOf(key) !== null) {
      if (this.ore && this.ore.key !== key) return { slot: 'ore', n: 0 };
      return { slot: 'ore', n: this.t.oreCapacity - (this.ore?.count ?? 0) };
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
    const stack = this[room.slot];
    if (stack) stack.count += moved;
    else this[room.slot] = { key, count: moved };
    return moved;
  }

  /** Takes up to `n` back out of a slot, or of one output stack. Returns how many. */
  unload(slot: 'ore' | 'fuel' | 'out', key: number, n: number): number {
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

  /** The temperature the fire is pulling toward. */
  target(env: FurnaceEnv): number {
    const t = this.t;
    const draftHeat = t.lowDraftHeat + (1 - t.lowDraftHeat) * this.draft;
    const fire = this.burning ? this.burnHeat * draftHeat : 0;
    return env.ambient + fire + env.hotSides * t.lavaHeatPerSide;
  }

  /** The ore's melting point, if there's ore in. */
  meltPoint(rules: FurnaceRules): number | null {
    return this.ore ? rules.meltOf(this.ore.key) : null;
  }

  /** Ingots per second right now, 0 when too cold or full. */
  smeltRate(rules: FurnaceRules): number {
    const melt = this.meltPoint(rules);
    if (melt === null || this.temp < melt || this.outCount >= this.t.outputCapacity) return 0;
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
        const stack = this.out.find((s) => s.key === ingot);
        if (stack) stack.count++;
        else this.out.push({ key: ingot, count: 1 });
        events.push({ kind: 'smelted', ingot });
      }
      if (!this.ore) this.progress = 0;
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

  /** Degrees above its hold, or 0: how much heat escapes into the world. */
  get overHold(): number {
    return Math.max(0, this.temp - this.spec.hold);
  }

  snapshot(): FurnaceSnapshot {
    const pair = (s: Stack | null): [number, number] | null => (s ? [s.key, s.count] : null);
    return {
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
