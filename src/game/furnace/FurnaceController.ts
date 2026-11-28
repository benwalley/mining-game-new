import type { EventBus } from '@/core/events/EventBus';
import { FLUID_MAX, type FluidRegistry } from '@/content/fluids';
import type { MaterialRegistry } from '@/content/materials';
import type { FurnaceTuning } from '@/content/tuning';
import type { SimClient } from '@/protocol/SimClient';
import { furnaceView, type PackItemView } from '@/ui/stores/gameStore';
import { keyMaterial, keyVariant, madeOf } from '../craft/itemKey';
import type { GameEvents } from '../events';
import type { Pack } from '../pack/Pack';
import { fluidAmount, fluidType, type ChunkMirror } from '../world/ChunkMirror';
import type { Furnace, FurnaceEnv, FurnaceRules } from './Furnace';
import type { Furnaces } from './Furnaces';

export interface FurnaceControllerDeps {
  tuning: FurnaceTuning;
  materials: MaterialRegistry;
  fluids: FluidRegistry;
  furnaces: Furnaces;
  rules: FurnaceRules;
  pack: Pack;
  mirror: ChunkMirror;
  sim: SimClient;
  events: EventBus<GameEvents>;
  ambientAt(y: number): number;
  /** The tile the player's body is in. */
  body(): { x: number; y: number };
  itemView(key: number, count: number): PackItemView;
}

/** What one furnace looks like this frame, for the renderer. */
export interface FurnaceGlow {
  x: number;
  y: number;
  /** How hot, 0 (cold) to 1 (white hot), and 0–1 strain. */
  heat: number;
  strain: number;
  burning: boolean;
}

/** Tiles a hot fluid can touch the furnace from. */
const SIDES = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;
/** The gauge always reaches at least this far, so a cold furnace's markers still fit. */
const MIN_SCALE = 1000;

/**
 * Runs every placed furnace while the world runs, and the furnace sheet. Taps
 * load and unload between the pack and the open furnace; the draft slider sets
 * how hard the fire burns. Heat past a furnace's hold goes to the sim, which
 * warms the tiles around it, and a crack tells the sim to open the tile and
 * spill whatever metal was inside.
 */
export class FurnaceController {
  private open: { x: number; y: number } | null = null;
  private shown = '';
  /** Last heat sent to the sim per furnace tile, and seconds until the next send. */
  private readonly sentHeat = new Map<string, number | null>();
  private sendIn = 0;
  private overheatTick = 0;
  /** Furnaces past the strain warning, so it sounds once per climb. */
  private readonly warned = new Set<string>();

  constructor(private readonly d: FurnaceControllerDeps) {}

  get isOpen(): boolean {
    return this.open !== null;
  }

  /** Whether the player is close enough to work this furnace. */
  inReach(x: number, y: number, slack = 0): boolean {
    const b = this.d.body();
    const r = this.d.tuning.openRangeTiles + slack;
    return Math.abs(x - b.x) <= r && Math.abs(y - b.y) <= r;
  }

  openAt(x: number, y: number): void {
    if (!this.d.furnaces.get(x, y)) return;
    this.open = { x, y };
    this.shown = '';
    this.d.events.emit('furnaceOpened', { x, y });
    this.publish();
  }

  close(): void {
    if (!this.open) return;
    this.open = null;
    furnaceView.value = null;
    this.d.events.emit('furnaceClosed', {});
  }

  load(key: number): void {
    const f = this.current();
    if (!f) return;
    const n = f.load(key, this.d.pack.count(key), this.d.rules);
    if (n === 0) return this.d.events.emit('craftDenied', {});
    this.d.pack.take(key, n);
    this.changed(key, n);
  }

  unload(slot: 'ore' | 'fuel' | 'out', key: number): void {
    const f = this.current();
    if (!f) return;
    const have = slot === 'out' ? (f.out.find((s) => s.key === key)?.count ?? 0) : f[slot]?.count;
    const n = Math.min(have ?? 0, this.d.pack.room(key));
    if (n <= 0)
      return this.d.events.emit('packFull', { ...this.open!, material: keyMaterial(key) });
    f.unload(slot, key, n);
    this.d.pack.add(key, n);
    this.changed(key, n);
  }

  setDraft(draft: number): void {
    const f = this.current();
    if (!f) return;
    f.draft = Math.max(0, Math.min(1, draft));
    this.d.furnaces.revision++;
    this.publish();
  }

  /** Advances every furnace. `running` is false while time is stopped. */
  update(dt: number, running: boolean): void {
    if (running && dt > 0) this.stepAll(dt);
    if (
      this.open &&
      (!this.d.furnaces.get(this.open.x, this.open.y) || !this.inReach(this.open.x, this.open.y, 2))
    ) {
      this.close();
    }
    if (this.open) this.publish();
  }

  /** A furnace was dug up or taken back. */
  removed(x: number, y: number): void {
    this.d.furnaces.remove(x, y);
    this.releaseHeat(x, y);
    if (this.open?.x === x && this.open.y === y) this.close();
  }

  /** Visible furnaces' glow, for the renderer. */
  glows(x0: number, y0: number, x1: number, y1: number): FurnaceGlow[] {
    const out: FurnaceGlow[] = [];
    for (const { x, y, furnace } of this.d.furnaces.all()) {
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      const ambient = this.d.ambientAt(y);
      out.push({
        x,
        y,
        heat: Math.max(0, Math.min(1, (furnace.temp - ambient - 80) / 900)),
        strain: furnace.strain,
        burning: furnace.burning,
      });
    }
    return out;
  }

  private stepAll(dt: number): void {
    const { furnaces, rules, events, tuning } = this.d;
    this.sendIn -= dt;
    this.overheatTick += dt;
    const send = this.sendIn <= 0;
    if (send) this.sendIn = tuning.heatSendEverySeconds;
    const tick = this.overheatTick >= 1;
    if (tick) this.overheatTick = 0;

    for (const { x, y, furnace } of [...furnaces.all()]) {
      const env: FurnaceEnv = { ambient: this.d.ambientAt(y), hotSides: this.hotSides(x, y) };
      const metal = this.metalInside(furnace);
      for (const e of furnace.step(dt, env, rules)) {
        // The save follows what's inside, not every degree.
        furnaces.revision++;
        if (e.kind === 'lit') events.emit('furnaceLit', { x, y });
        else if (e.kind === 'out') events.emit('furnaceOut', { x, y });
        else if (e.kind === 'smelted') events.emit('smelted', { x, y, ingot: e.ingot });
        else if (e.kind === 'cracked') this.crack(x, y, metal);
      }
      if (furnace.cracked) continue;
      const id = `${x},${y}`;
      if (furnace.strain >= tuning.strainWarnAt && !this.warned.has(id)) {
        this.warned.add(id);
        events.emit('furnaceStrain', { x, y });
      } else if (furnace.strain === 0) {
        this.warned.delete(id);
      }
      if (tick && (furnace.burning || furnace.overHold > 0)) {
        events.emit('furnaceTick', {
          x,
          y,
          burning: furnace.burning,
          over: furnace.overHold,
          strain: furnace.strain,
        });
      }
      if (send) this.sendHeat(x, y, furnace, env.ambient);
    }
  }

  /** Lava or molten metal against the furnace's sides, as a share of a full hot tile each. */
  private hotSides(x: number, y: number): number {
    let sum = 0;
    for (const [dx, dy] of SIDES) {
      const f = this.d.mirror.fluidAt(x + dx, y + dy);
      const amount = fluidAmount(f);
      if (amount === 0) continue;
      const def = this.d.fluids.get(fluidType(f));
      if (!def || def.temperature === null || this.d.fluids.isGas(def.id)) continue;
      sum += (Math.min(def.temperature, 1000) / 1000) * (amount / FLUID_MAX);
    }
    return sum;
  }

  /** Past its hold, a furnace leaks heat into its tile; back under, the tile is let go. */
  private sendHeat(x: number, y: number, f: Furnace, ambient: number): void {
    const id = `${x},${y}`;
    const want = f.overHold > 0 ? Math.round(ambient + f.overHold * this.d.tuning.leakScale) : null;
    const had = this.sentHeat.get(id) ?? null;
    if (want === had) return;
    if (want !== null && had !== null && Math.abs(want - had) < this.d.tuning.heatSendStep) return;
    this.sentHeat.set(id, want);
    this.d.sim.send({ type: 'furnaceHeat', x, y, degrees: want });
  }

  private releaseHeat(x: number, y: number): void {
    const id = `${x},${y}`;
    if ((this.sentHeat.get(id) ?? null) !== null) {
      this.d.sim.send({ type: 'furnaceHeat', x, y, degrees: null });
    }
    this.sentHeat.delete(id);
    this.warned.delete(id);
  }

  /** The metal of the ore or ingots inside, which spills out if it cracks. */
  private metalInside(f: Furnace): number {
    if (f.ore) return f.ore.key;
    const ingot = f.out[0];
    return ingot ? madeOf(ingot.key) : 0;
  }

  private crack(x: number, y: number, metal: number): void {
    const molten = metal ? (this.d.fluids.moltenOf(metal)?.id ?? 0) : 0;
    this.sentHeat.delete(`${x},${y}`);
    this.warned.delete(`${x},${y}`);
    this.d.furnaces.remove(x, y);
    this.d.sim.send({ type: 'crackFurnace', x, y, molten });
    this.d.events.emit('furnaceCracked', { x, y });
    if (this.open?.x === x && this.open.y === y) this.close();
  }

  private current(): Furnace | undefined {
    return this.open ? this.d.furnaces.get(this.open.x, this.open.y) : undefined;
  }

  private changed(key: number, count: number): void {
    this.d.furnaces.revision++;
    this.d.events.emit('furnaceLoaded', { key, count });
    this.publish();
  }

  private publish(): void {
    const at = this.open;
    const f = this.current();
    if (!at || !f) return;
    const { rules, materials, pack } = this.d;
    const ambient = this.d.ambientAt(at.y);
    const env = { ambient, hotSides: this.hotSides(at.x, at.y) };
    const melt = f.meltPoint(rules);
    const rate = f.smeltRate(rules);
    const temp = Math.round(f.temp);
    const target = Math.round(f.target(env));
    const stamp = [
      temp,
      target,
      Math.round(f.draft * 100),
      f.ore?.count,
      f.fuel?.count,
      f.out.map((s) => s.count).join(),
      Math.round(f.progress * 50),
      Math.round(f.strain * 50),
      pack.revision,
    ].join('/');
    if (stamp === this.shown) return;
    this.shown = stamp;
    const view = (key: number, count: number) => this.d.itemView(key, count);
    const walls = materials.get(f.spec.walls)?.name ?? 'Stone';
    furnaceView.value = {
      x: at.x,
      y: at.y,
      name: `${walls} furnace`,
      temp,
      target,
      hold: Math.round(f.spec.hold),
      melt,
      scale: Math.max(MIN_SCALE, Math.ceil((f.spec.hold + 200) / 100) * 100),
      draft: f.draft,
      burning: f.burning,
      ore: f.ore ? view(f.ore.key, f.ore.count) : null,
      fuel: f.fuel ? view(f.fuel.key, f.fuel.count) : null,
      out: f.out.map((s) => view(s.key, s.count)),
      progress: f.progress,
      secondsEach: rate > 0 ? 1 / rate : 0,
      strain: f.strain,
      danger: f.strain >= this.d.tuning.strainWarnAt || f.overHold > 0,
      status: furnaceStatus(
        f,
        rules,
        target,
        (k) => materials.get(k)?.metalName ?? '?',
        this.d.tuning.outputCapacity,
      ),
      loadable: pack.items
        .filter(({ numId }) => keyVariant(numId) === 0 && f.room(numId, rules) !== null)
        .map(({ numId, count }) => view(numId, count)),
    };
  }
}

/** The sheet's one line: what the furnace is doing, or the one thing it needs next. */
export function furnaceStatus(
  f: Furnace,
  rules: FurnaceRules,
  target: number,
  metalName: (ore: number) => string,
  outputCapacity: number,
): string {
  const melt = f.meltPoint(rules);
  if (f.overHold > 0) return 'Too hot for these walls! Ease off the air before it cracks';
  if (!f.ore) return f.out.length ? 'Done. Take the ingots' : 'Put in ore to smelt';
  const metal = metalName(f.ore.key);
  if (f.outCount >= outputCapacity) return 'Full. Take the ingots out';
  if (melt !== null && f.temp >= melt) return `Smelting ${metal.toLowerCase()}`;
  if (!f.burning && !f.fuel && target < (melt ?? 0)) return 'Add fuel to light it';
  if (melt !== null && target < melt)
    return `Too cool for ${metal.toLowerCase()} (${melt}°). More air or hotter fuel`;
  return `Heating up to ${melt}°`;
}
