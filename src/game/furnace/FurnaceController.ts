import type { EventBus } from '@/core/events/EventBus';
import { FLUID_MAX, type FluidRegistry } from '@/content/fluids';
import type { MaterialRegistry } from '@/content/materials';
import type { FurnaceTuning } from '@/content/tuning';
import type { SimClient } from '@/protocol/SimClient';
import { furnaceView, type AlloyStatView, type PackItemView } from '@/ui/stores/gameStore';
import { itemKey, keyMaterial, keyVariant, madeOf } from '../craft/itemKey';
import type { AlloyBook, AlloyQuality } from './alloys';
import { isWareId, type WareBook } from './wares';
import type { GameEvents } from '../events';
import type { Pack } from '../pack/Pack';
import { fluidAmount, fluidType, type ChunkMirror } from '../world/ChunkMirror';
import type { Furnace, FurnaceEnv, FurnaceRules, Station } from './Furnace';
import type { Furnaces } from './Furnaces';

export interface FurnaceControllerDeps {
  tuning: FurnaceTuning;
  materials: MaterialRegistry;
  fluids: FluidRegistry;
  furnaces: Furnaces;
  /** What goes in and what comes out, for each kind of station. */
  rules: Record<Station, FurnaceRules>;
  pack: Pack;
  mirror: ChunkMirror;
  sim: SimClient;
  events: EventBus<GameEvents>;
  ambientAt(y: number): number;
  /** The tile the player's body is in. */
  body(): { x: number; y: number };
  itemView(key: number, count: number): PackItemView;
  alloys: AlloyBook;
  wares: WareBook;
  /** The ingot material, to turn a saved recipe's metals back into ingot keys. */
  ingot: number;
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
  /** The last alloy each furnace cast, for the sheet's result card. */
  private readonly lastCast = new Map<string, number>();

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
    const n = f.load(key, this.d.pack.count(key), this.rulesOf(f));
    if (n === 0) return this.d.events.emit('craftDenied', {});
    this.d.pack.take(key, n);
    this.changed(key, n);
  }

  unload(slot: 'ore' | 'fuel' | 'metals' | 'out', key: number): void {
    const f = this.current();
    if (!f) return;
    const have =
      slot === 'out'
        ? f.out.find((s) => s.key === key)?.count
        : slot === 'metals'
          ? f.metals.find((m) => m.key === key)?.count
          : f[slot]?.count;
    const n = Math.min(have ?? 0, this.d.pack.room(key));
    if (n <= 0)
      return this.d.events.emit('packFull', { ...this.open!, material: keyMaterial(key) });
    f.unload(slot, key, n);
    this.d.pack.add(key, n);
    this.changed(key, n);
  }

  /** Slides one metal's share of the open furnace's mix. */
  setShare(key: number, pct: number): void {
    const f = this.current();
    if (!f) return;
    f.setShare(key, pct);
    this.d.furnaces.revision++;
    this.publish();
  }

  /** Sets the mix from a saved recipe, if the crucible holds plain ingots (or minerals) of all of it. */
  useRecipe(name: string): void {
    const f = this.current();
    const recipe = f && this.bookOf(f).recipes.find((r) => r.name === name);
    if (!f || !recipe) return;
    const shares = new Map(recipe.comp.map(([m, pct]) => [this.mixKey(f, m), pct]));
    if (![...shares.keys()].every((k) => f.metals.some((m) => m.key === k))) {
      return this.d.events.emit('craftDenied', {});
    }
    f.setMix(shares);
    this.d.furnaces.revision++;
    this.publish();
  }

  /** Names the alloy (or kiln ware) and saves its mix as a recipe. */
  nameAlloy(alloy: number, name: string): void {
    (isWareId(alloy) ? this.d.wares : this.d.alloys).nameAndSave(alloy, name);
    this.d.events.emit('alloyNamed', { alloy });
    this.shown = '';
    this.publish();
  }

  forgetRecipe(name: string): void {
    const f = this.current();
    if (!f) return;
    this.bookOf(f).forget(name);
    this.shown = '';
    this.publish();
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
    const { furnaces, events, tuning } = this.d;
    this.sendIn -= dt;
    this.overheatTick += dt;
    const send = this.sendIn <= 0;
    if (send) this.sendIn = tuning.heatSendEverySeconds;
    const tick = this.overheatTick >= 1;
    if (tick) this.overheatTick = 0;

    for (const { x, y, furnace } of [...furnaces.all()]) {
      const env: FurnaceEnv = { ambient: this.d.ambientAt(y), hotSides: this.hotSides(x, y) };
      const metal = this.metalInside(furnace);
      const kiln = furnace.spec.station === 'kiln';
      for (const e of furnace.step(dt, env, this.rulesOf(furnace))) {
        // The save follows what's inside, not every degree.
        furnaces.revision++;
        if (e.kind === 'lit') events.emit('furnaceLit', { x, y });
        else if (e.kind === 'out') events.emit('furnaceOut', { x, y });
        else if (e.kind === 'smelted') events.emit('smelted', { x, y, ingot: e.ingot });
        else if (e.kind === 'cast') {
          this.lastCast.set(`${x},${y}`, e.ingot);
          const book = kiln ? this.d.wares : this.d.alloys;
          const def = book.get(keyVariant(e.ingot));
          // One mineral alone has no sweet spot to hint at, so it sounds like plain smelting.
          if (def && def.comp.length >= 2) {
            events.emit('alloyCast', { x, y, ingot: e.ingot, quality: def.result.quality });
          } else events.emit('smelted', { x, y, ingot: e.ingot });
        } else if (e.kind === 'cracked') this.crack(x, y, metal, kiln);
      }
      if (furnace.cracked) continue;
      const id = `${x},${y}`;
      if (furnace.strain >= tuning.strainWarnAt && !this.warned.has(id)) {
        this.warned.add(id);
        events.emit('furnaceStrain', { x, y, kiln });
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

  /**
   * The metal of the ore or ingots inside, which spills out if it cracks; an
   * alloy spills as its main metal. A kiln's minerals don't melt into anything.
   */
  private metalInside(f: Furnace): number {
    if (f.spec.station === 'kiln') return 0;
    if (f.ore) return f.ore.key;
    const ingot = f.metals[0] ?? f.out[0];
    if (!ingot) return 0;
    const metal = madeOf(ingot.key);
    const comp = this.d.alloys.get(metal)?.comp;
    return comp ? [...comp].sort((a, b) => b[1] - a[1])[0]![0] : metal;
  }

  private crack(x: number, y: number, metal: number, kiln: boolean): void {
    const molten = metal ? (this.d.fluids.moltenOf(metal)?.id ?? 0) : 0;
    this.sentHeat.delete(`${x},${y}`);
    this.warned.delete(`${x},${y}`);
    this.d.furnaces.remove(x, y);
    this.lastCast.delete(`${x},${y}`);
    this.d.sim.send({ type: 'crackFurnace', x, y, molten });
    this.d.events.emit('furnaceCracked', { x, y, kiln });
    if (this.open?.x === x && this.open.y === y) this.close();
  }

  private current(): Furnace | undefined {
    return this.open ? this.d.furnaces.get(this.open.x, this.open.y) : undefined;
  }

  private rulesOf(f: Furnace): FurnaceRules {
    return this.d.rules[f.spec.station];
  }

  private bookOf(f: Furnace): AlloyBook | WareBook {
    return f.spec.station === 'kiln' ? this.d.wares : this.d.alloys;
  }

  /** The pack key a recipe's ingredient goes in as: a plain mineral in a kiln, an ingot in a furnace. */
  private mixKey(f: Furnace, material: number): number {
    return f.spec.station === 'kiln' ? material : itemKey(this.d.ingot, material);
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
    const { materials, pack } = this.d;
    const rules = this.rulesOf(f);
    const kiln = f.spec.station === 'kiln';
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
      f.metals.map((m) => `${m.count}:${m.share}`).join(),
      this.bookOf(f).revision,
      pack.revision,
    ].join('/');
    if (stamp === this.shown) return;
    this.shown = stamp;
    const view = (key: number, count: number) => this.d.itemView(key, count);
    const walls = materials.get(f.spec.walls)?.name ?? 'Stone';
    furnaceView.value = {
      x: at.x,
      y: at.y,
      station: f.spec.station,
      name: `${walls} ${kiln ? 'kiln' : 'furnace'}`,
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
      status: kiln
        ? kilnStatus(f, rules, target, this.d.wares, this.d.tuning.outputCapacity)
        : furnaceStatus(
            f,
            rules,
            target,
            (k) => materials.get(madeOf(k))?.metalName ?? this.d.itemView(k, 0).name,
            this.d.tuning.outputCapacity,
          ),
      loadable: pack.items
        .filter(({ numId }) => f.room(numId, rules) !== null)
        .map(({ numId, count }) => view(numId, count)),
      ...this.alloyView(f, at),
    };
  }

  /** The crucible, the mix and what it would make, the last alloy cast, and the saved recipes. */
  private alloyView(f: Furnace, at: { x: number; y: number }) {
    const rules = this.rulesOf(f);
    const book = this.bookOf(f);
    const kiln = f.spec.station === 'kiln';
    const nameOf = (m: number) =>
      (kiln ? this.d.materials.get(m)?.name : this.d.materials.get(m)?.metalName) ?? '?';
    const metals = f.metals.map((m) => ({
      item: this.d.itemView(m.key, m.count),
      share: m.share,
    }));
    const comp = book.compositionOf(f.mix);
    const mix =
      f.mix.length >= f.minMix && comp.length >= f.minMix
        ? {
            name: alloyMixName(comp, nameOf),
            melt: f.meltPoint(rules),
            known: book.recipes.find((r) => sameComp(r.comp, comp))?.name ?? null,
            ...(kiln ? { kind: this.d.wares.kindOf(comp)?.name ?? null } : {}),
          }
        : null;
    const lastKey = this.lastCast.get(`${at.x},${at.y}`);
    const last = lastKey !== undefined ? book.get(keyVariant(lastKey)) : undefined;
    return {
      metals,
      mix,
      lastCast: last
        ? {
            alloy: last.id,
            item: this.d.itemView(lastKey!, 0),
            named: last.name !== null,
            quality: last.result.quality,
            stats: alloyStats(last.result.props, last.result.average, kiln),
          }
        : null,
      recipes: book.recipes.map((r) => ({
        name: r.name,
        ready: r.comp.every(([m]) => f.metals.some((x) => x.key === this.mixKey(f, m))),
        parts: alloyMixName(r.comp, nameOf),
      })),
    };
  }
}

const sameComp = (a: readonly (readonly number[])[], b: readonly (readonly number[])[]) =>
  a.length === b.length && a.every(([m, p], i) => b[i]![0] === m && b[i]![1] === p);

/** "Copper 70 · Tin 30". */
function alloyMixName(
  comp: readonly (readonly [number, number])[],
  name: (metal: number) => string,
): string {
  return [...comp]
    .sort((a, b) => b[1] - a[1])
    .map(([m, p]) => `${name(m)} ${p}`)
    .join(' · ');
}

const STAT_LABELS = [
  ['hardness', 'Strength', 1],
  ['toughness', 'Toughness', 1],
  ['weight', 'Weight', -1],
  ['heatLimit', 'Melts at', 1],
  ['conductivity', 'Conducts', 0],
] as const;

/**
 * Each property against the plain average, so the twist shows; `better` says
 * which way helps. A ware's heat limit is the heat it takes, not a melting point.
 */
function alloyStats(
  props: Record<string, number>,
  average: Record<string, number>,
  ware = false,
): AlloyStatView[] {
  return STAT_LABELS.map(([prop, metalLabel, good]) => {
    const label = ware && prop === 'heatLimit' ? 'Takes heat' : metalLabel;
    const v = props[prop]!;
    const avg = average[prop]!;
    const change = avg > 0 ? Math.round((v / avg - 1) * 100) : 0;
    return {
      label,
      value: prop === 'heatLimit' ? `${Math.round(v * 100)}°` : v.toFixed(1),
      change,
      better: change === 0 || good === 0 ? null : Math.sign(change) === good,
    };
  });
}

export const QUALITY_TEXT: Record<AlloyQuality, string> = {
  excellent: 'A superb mix: right on the sweet spot',
  good: 'A good mix: close to something',
  ordinary: 'An ordinary mix',
  brittle: 'Brittle: too many metals, badly balanced',
};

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
  if (f.metals.length) return alloyStatus(f, melt, target, metalName, outputCapacity);
  if (!f.ore) return f.out.length ? 'Done. Take the ingots' : 'Put in ore, or ingots to mix';
  const metal = metalName(f.ore.key);
  if (f.outCount >= outputCapacity) return 'Full. Take the ingots out';
  if (melt !== null && f.temp >= melt) return `Smelting ${metal.toLowerCase()}`;
  if (!f.burning && !f.fuel && target < (melt ?? 0)) return 'Add fuel to light it';
  if (melt !== null && target < melt)
    return `Too cool for ${metal.toLowerCase()} (${melt}°). More air or hotter fuel`;
  return `Heating up to ${melt}°`;
}

/** The kiln's one line: what it's firing, or the one thing it needs next. */
export function kilnStatus(
  f: Furnace,
  rules: FurnaceRules,
  target: number,
  wares: WareBook,
  outputCapacity: number,
): string {
  const melt = f.meltPoint(rules);
  if (f.overHold > 0) return 'Too hot for these walls! Ease off the air before it cracks';
  if (!f.metals.length) {
    return f.out.length ? 'Done. Take the wares out' : 'Put in clay, sand, quartz or stone';
  }
  if (!f.mix.length) return 'Slide up a mineral';
  const kind = wares.kindOf(wares.compositionOf(f.mix));
  if (!kind) return 'Too little clay or sand to hold together. Slide up clay or sand';
  if (f.outCount >= outputCapacity) return 'Full. Take the wares out';
  const short = f.metals.find((m) => m.share > 0 && m.melt + m.count + 1e-9 < m.share / 100);
  if (short) return 'Not enough left for this mix';
  const what = kind.name.toLowerCase();
  if (melt !== null && f.temp >= melt) return `Firing ${what}`;
  if (!f.burning && !f.fuel && target < (melt ?? 0)) return 'Add fuel to light it';
  if (melt !== null && target < melt)
    return `Too cool to fire this (${melt}°). More air or hotter fuel`;
  return `Heating up to ${melt}°`;
}

function alloyStatus(
  f: Furnace,
  melt: number | null,
  target: number,
  nameOf: (key: number) => string,
  outputCapacity: number,
): string {
  if (f.metals.length === 1) return 'Add a second metal to make an alloy';
  if (f.mix.length < 2) return 'Slide up a second metal';
  if (f.outCount >= outputCapacity) return 'Full. Take the ingots out';
  const short = f.metals.find((m) => m.share > 0 && m.melt + m.count + 1e-9 < m.share / 100);
  if (short) return `Not enough ${nameOf(short.key).toLowerCase()} left for this mix`;
  if (melt !== null && f.temp >= melt) return 'Casting the alloy';
  if (!f.burning && !f.fuel && target < (melt ?? 0)) return 'Add fuel to light it';
  if (melt !== null && target < melt)
    return `Too cool for this mix (${melt}°). More air or hotter fuel`;
  return `Heating up to ${melt}°`;
}
