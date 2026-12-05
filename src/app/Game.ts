import { EventBus } from '@/core/events/EventBus';
import { lerp } from '@/core/math/util';
import { createRng } from '@/core/random/rng';
import { CHUNK_SHIFT } from '@/core/world/constants';
import type { FluidRegistry } from '@/content/fluids';
import { loadCrafting } from '@/content/crafting';
import { loadStarterPack } from '@/content/starterPack';
import type { MaterialRegistry } from '@/content/materials';
import type { Tuning } from '@/content/tuning';
import { AudioService } from '@/feedback/AudioService';
import { FeedbackDirector } from '@/feedback/FeedbackDirector';
import { createHaptics, type Haptics } from '@/feedback/haptics';
import { Particles } from '@/fx/Particles';
import { Camera } from '@/game/camera/Camera';
import { CraftController } from '@/game/craft/CraftController';
import { itemKey, keyMaterial, keyVariant, keyVariant2 } from '@/game/craft/itemKey';
import { AlloyBook, isAlloyId } from '@/game/furnace/alloys';
import { furnaceHold, type FurnaceRules } from '@/game/furnace/Furnace';
import { WareBook, isWareId, loadMinerals } from '@/game/furnace/wares';
import { FurnaceController } from '@/game/furnace/FurnaceController';
import { Furnaces } from '@/game/furnace/Furnaces';
import { Pick } from '@/game/craft/Pick';
import { Recipes } from '@/game/craft/recipes';
import { DigSystem } from '@/game/dig/DigSystem';
import { Boots } from '@/game/gear/Boots';
import { Gear } from '@/game/gear/Gear';
import { gearParts } from '@/game/gear/gearStats';
import type { GameEvents } from '@/game/events';
import { DEFAULT_APPEARANCE } from '@/game/player/appearance';
import { Player } from '@/game/player/Player';
import { PlayerController, type MoveIntent } from '@/game/player/PlayerController';
import { HeatSense } from '@/game/player/HeatSense';
import { Vitals } from '@/game/player/Vitals';
import { LightField } from '@/game/light/LightField';
import { Chests } from '@/game/pack/Chests';
import { Pack } from '@/game/pack/Pack';
import { PackController } from '@/game/pack/PackController';
import { ChunkMirror, fluidAmount, fluidType } from '@/game/world/ChunkMirror';
import { ChunkStreamer } from '@/game/world/ChunkStreamer';
import { KeyboardInput } from '@/input/KeyboardInput';
import { PointerGestureInput } from '@/input/PointerGestureInput';
import { PROTOCOL_VERSION, type WorldInfo, type WorldKind } from '@/protocol/messages';
import type { SimClient } from '@/protocol/SimClient';
import { CanvasRenderer } from '@/render/canvas2d/CanvasRenderer';
import { orientationFor, type GearTints } from '@/render/canvas2d/playerSprite';
import type { FreezeFx, Renderer } from '@/render/Renderer';
import {
  debugGrid,
  debugHeat,
  debugInfo,
  debugLighting,
  benchReport,
  benchStatus,
  debugPour,
  debugVisible,
  hud,
  hurtPulse,
  pickView,
  toastView,
  toolPower,
} from '@/ui/stores/gameStore';
import type { PackActions } from '@/ui/pack/packActions';
import { Benchmark } from './Benchmark';
import { GameLoop } from './GameLoop';

const STEP = 1 / 60;
const STREAM_EVERY_FRAMES = 10;
const DEBUG_EVERY_MS = 200;
/** Sim events further than this many tiles outside the view are not shown or heard. */
const EVENT_MARGIN_TILES = 4;

export interface GameDeps {
  canvas: HTMLCanvasElement;
  sim: SimClient;
  materials: MaterialRegistry;
  fluids: FluidRegistry;
  tuning: Tuning;
  worldId: string;
  worldKind: WorldKind;
}

/** Composition root for one running world: builds every system and runs the loop. */
export class Game {
  private readonly events = new EventBus<GameEvents>();
  private readonly mirror: ChunkMirror;
  private readonly renderer: Renderer;
  private readonly light: LightField;
  private readonly streamer: ChunkStreamer;
  private readonly player: Player;
  private readonly controller: PlayerController;
  private readonly vitals: Vitals;
  private readonly heat: HeatSense;
  private readonly dig: DigSystem;
  private readonly pack: Pack;
  private readonly pick: Pick;
  private readonly recipes = new Recipes();
  private readonly chests: Chests;
  private readonly furnaces: Furnaces;
  private readonly alloys: AlloyBook;
  private readonly wares: WareBook;
  private readonly furnaceCtl: FurnaceController;
  private readonly gear: Gear;
  private readonly boots: Boots;
  private gearShown = -1;
  private gearTints: GearTints = {};
  private readonly packCtl: PackController;
  private readonly craftCtl: CraftController;
  private readonly camera: Camera;
  private readonly particles: Particles;
  private readonly audio = new AudioService();
  private readonly haptics: Haptics;
  private readonly pointer: PointerGestureInput;
  private readonly keyboard: KeyboardInput;
  private readonly loop: GameLoop;
  private readonly disposers: (() => void)[] = [];

  private frameCount = 0;
  private fpsFrames = 0;
  private fpsSince = performance.now();
  private fps = 0;
  private lastDebugAt = 0;
  private lastPlayerSync = 0;
  private lastSyncedX = NaN;
  private lastSyncedY = NaN;
  private lastSyncedHealth = NaN;
  /** Pack, pick, recipes and chests together, to tell when the save needs them again. */
  private lastSyncedStuff = '';
  private toastId = 0;
  private pickShown = -1;
  private wasDull = false;
  private hidden = false;
  /** When the time-stop ring last started, on real time (gameplay time is what's frozen). */
  private freezeRingAt = -Infinity;
  private freezeRingDir: 1 | -1 = 1;
  private lastSave = 'never';
  private inspected: string | null = null;
  private simStats = '—';
  private bench: Benchmark | null = null;

  /** Connects to the sim, waits for the world, and starts playing. */
  static async start(deps: GameDeps): Promise<Game> {
    const ready = deps.sim.once('ready');
    deps.sim.send({
      type: 'init',
      protocol: PROTOCOL_VERSION,
      worldId: deps.worldId,
      kind: deps.worldKind,
    });
    const { world, player } = await ready;
    const game = new Game(deps, world);
    if (player) {
      game.player.restore(player);
      // Alloys and wares first: the pack, pick, gear and furnaces may be made of them.
      if (player.alloys) game.alloys.restore(player.alloys);
      if (player.wares) game.wares.restore(player.wares);
      if (player.pack) game.pack.restore(player.pack);
      if (player.pick) game.pick.restore(player.pick);
      if (player.recipes) game.recipes.restore(player.recipes);
      if (player.chests) game.chests.restore(player.chests);
      if (player.furnaces) game.furnaces.restore(player.furnaces);
      if (player.gear) game.gear.restore(player.gear);
      game.wasDull = game.pick.dull;
    } else {
      game.player.placeAt(world.spawn.x + 0.5, world.spawn.y);
      // A fresh test world starts with things to try, so testing doesn't start with a dig.
      if (deps.worldKind === 'test') {
        for (const [key, count] of loadStarterPack(deps.materials)) game.pack.add(key, count);
      }
    }
    game.camera.snapTo(game.player.x, game.player.y - game.player.h / 2);
    game.streamTick();
    game.loop.start();
    return game;
  }

  private constructor(
    private readonly deps: GameDeps,
    readonly world: WorldInfo,
  ) {
    const { canvas, sim, materials, fluids, tuning } = deps;
    this.mirror = new ChunkMirror(world.dims, materials);
    this.renderer = new CanvasRenderer(
      canvas,
      this.mirror,
      materials,
      fluids,
      tuning.camera,
      tuning.dig.crackStages,
      tuning.light,
      tuning.heat,
    );
    this.light = new LightField(this.mirror, materials, fluids, tuning.torch);
    this.mirror.addListener(this.light);
    this.streamer = new ChunkStreamer(
      this.mirror,
      sim,
      tuning.streaming.loadMarginChunks,
      tuning.streaming.unloadMarginChunks,
    );
    this.player = new Player(tuning.player, tuning.vitals);
    this.controller = new PlayerController(tuning.player, tuning.input, this.events, {
      swim: tuning.swim,
      fluids,
      boots: tuning.boots,
    });
    this.vitals = new Vitals(tuning.vitals, fluids, this.events);
    this.heat = new HeatSense(tuning.heat, this.events, createRng(`heat/${world.seed}`));
    this.events.on('hurt', () => (hurtPulse.value += 1));
    // An ingot weighs what its metal weighs.
    const weightOf = (key: number) => {
      const m = materials.get(keyMaterial(key));
      return (m?.kind === 'ingot' ? materials.get(keyVariant(key)) : m)?.weight ?? 0;
    };
    const crafting = loadCrafting(materials);
    // Gear is worn and ingots are crafted with; neither is ever the held thing.
    const holdable = (key: number) => {
      const kind = materials.get(keyMaterial(key))?.kind;
      return kind !== 'gear' && kind !== 'ingot';
    };
    this.pack = new Pack(tuning.pack, weightOf, holdable);
    this.gear = new Gear(materials, { ...tuning, heatDamageFrom: tuning.vitals.heatDamageFrom });
    this.boots = new Boots(tuning.boots, this.events);
    this.pick = new Pick(tuning.pick, materials, crafting.pick);
    this.chests = new Chests(
      {
        ...tuning.pack,
        capacity: tuning.pack.capacity * tuning.chest.capacityTimesPack,
        hardLimit: 1,
      },
      weightOf,
    );
    const ambientAt = (y: number) =>
      world.ambient[Math.max(0, Math.min(world.ambient.length - 1, Math.floor(y)))] ?? 20;
    const furnaceParts = crafting.templates.find(
      (t) => t.makes === materials.require('furnace').numId,
    )?.parts ?? [{ count: 6 }, { count: 2 }];
    const holdOf = (walls: number, mortar: number) =>
      furnaceHold(
        [walls, mortar].map((m, i) => ({
          count: furnaceParts[i]?.count ?? 1,
          heatLimit: materials.get(m)?.heatLimit ?? 8,
        })),
      );
    this.furnaces = new Furnaces(
      tuning.furnace,
      (walls, mortar, station) => ({
        station,
        walls,
        mortar,
        hold: holdOf(walls, mortar),
        w: 1,
        h: 1,
      }),
      ambientAt,
    );
    const ingot = materials.require('ingot').numId;
    this.alloys = new AlloyBook(materials, world.seed, tuning.alloy, () =>
      this.idsInUse(isAlloyId),
    );
    const minerals = loadMinerals(tuning.kiln, materials);
    this.wares = new WareBook(materials, minerals, world.seed, tuning.kiln, () =>
      this.idsInUse(isWareId),
    );
    const ware = materials.require('ware').numId;
    // Only plain ores melt into ingots, and only plain materials burn.
    const furnaceRules: FurnaceRules = {
      fuelOf: (key) =>
        keyVariant(key) === 0 && materials.get(key)?.kind === 'block'
          ? (materials.get(key)?.fuel ?? 0)
          : 0,
      meltOf: (key) =>
        keyVariant(key) === 0 && fluids.moltenOf(key)
          ? (materials.get(key)?.heatLimit ?? 0) * 100
          : null,
      ingotOf: (key) => itemKey(ingot, key),
      castMeltOf: (key) =>
        keyMaterial(key) === ingot ? (materials.get(keyVariant(key))?.heatLimit ?? 0) * 100 : null,
      alloyOf: (mix) => {
        const comp = this.alloys.compositionOf(mix);
        // Mixing an alloy back with its own metals can come out as one metal again.
        if (comp.length === 1) return itemKey(ingot, comp[0]![0]);
        const alloy = this.alloys.alloyFor(comp);
        return alloy ? itemKey(ingot, alloy.id) : null;
      },
    };
    // A kiln takes plain minerals only, and fires any mix that holds together.
    const kilnRules: FurnaceRules = {
      fuelOf: furnaceRules.fuelOf,
      meltOf: () => null,
      ingotOf: () => 0,
      castMeltOf: (key) => (keyVariant(key) === 0 ? (minerals.get(key)?.fires ?? null) : null),
      alloyOf: (mix) => {
        const w = this.wares.wareFor(this.wares.compositionOf(mix));
        return w ? itemKey(ware, w.id) : null;
      },
      mixMeltOf: (mix) => this.wares.fireHeat(this.wares.compositionOf(mix)),
      canMix: (mix) => this.wares.kindOf(this.wares.compositionOf(mix)) !== null,
    };
    const isStation = (m: number) => materials.get(m)?.kind === 'furnace';
    this.dig = new DigSystem(
      tuning.dig,
      tuning.input,
      materials,
      this.mirror,
      sim,
      this.events,
      this.pack,
      this.pick,
      (x, y) => this.chests.isLocked(x, y) || this.furnaces.isLocked(x, y),
      (x, y, m) => {
        const f = isStation(m) ? this.furnaces.get(x, y) : undefined;
        return f ? itemKey(m, f.spec.walls, f.spec.mortar) : m;
      },
    );
    const chest = materials.require('chest').numId;
    this.events.on('tileBroken', (e) => {
      if (e.material === chest) this.chests.remove(e.x, e.y);
      if (isStation(e.material)) this.furnaceCtl.removed(e.x, e.y);
    });
    this.furnaceCtl = new FurnaceController({
      tuning: tuning.furnace,
      materials,
      fluids,
      furnaces: this.furnaces,
      rules: { furnace: furnaceRules, kiln: kilnRules },
      pack: this.pack,
      mirror: this.mirror,
      sim,
      events: this.events,
      ambientAt,
      body: () => ({
        x: Math.floor(this.player.x),
        y: Math.floor(this.player.y - this.player.h / 2),
      }),
      itemView: (key, count) => this.packCtl.itemView(key, count),
      alloys: this.alloys,
      wares: this.wares,
      ingot,
    });
    toolPower.value = this.dig.toolPower;
    this.camera = new Camera(tuning.camera, tuning.player, world.dims);
    this.packCtl = new PackController({
      tuning: tuning.placing,
      materials,
      mirror: this.mirror,
      sim,
      events: this.events,
      player: this.player,
      pack: this.pack,
      chests: this.chests,
      furnaces: this.furnaces,
      furnace: this.furnaceCtl,
      gear: this.gear,
      chestRange: tuning.chest.openRangeTiles,
      liquidAt: (x, y) => {
        const f = this.mirror.fluidAt(x, y);
        return fluidAmount(f) > 0 && !fluids.isGas(fluidType(f));
      },
      view: () => {
        const v = this.renderer.viewTiles;
        return {
          x0: Math.floor(this.camera.x - v.w / 2),
          y0: Math.floor(this.camera.y - v.h / 2),
          x1: Math.ceil(this.camera.x + v.w / 2),
          y1: Math.ceil(this.camera.y + v.h / 2),
        };
      },
      tileAt: (cssX, cssY) => {
        const t = this.renderer.screenToTile(cssX, cssY, this.camera.x, this.camera.y);
        return { x: Math.floor(t.x), y: Math.floor(t.y) };
      },
      tilePx: () => canvas.clientWidth / this.renderer.viewTiles.w,
      iconOf: (key) => this.renderer.tileIcon(key),
      onPausedChange: (paused) => {
        // Time stopping mid-boost cuts the boots; the next touch in the air relights them.
        if (paused) this.boots.stop();
        this.syncSimPause();
      },
      onModeChange: (mode, from) => {
        // Leaving dig mode saves a half-dug tile; build mode turns touches on the world into placing.
        // Build and craft both stop time, so only going to or from dig mode plays the ring.
        this.dig.flush();
        if (mode === 'dig' || from === 'dig') {
          this.freezeRingAt = performance.now();
          this.freezeRingDir = mode === 'dig' ? -1 : 1;
          this.events.emit(mode === 'dig' ? 'timeResumed' : 'timeFrozen', {});
        }
        if (mode === 'craft') this.craftCtl.publish();
        this.pointer.setBuildMode(
          mode === 'build' ? tuning.placing.holdMs : null,
          tuning.placing.holdSlopPx,
        );
      },
    });
    this.craftCtl = new CraftController({
      crafting,
      materials,
      pack: this.pack,
      pick: this.pick,
      recipes: this.recipes,
      events: this.events,
      tuning,
      itemView: (key, count) => this.packCtl.itemView(key, count),
      furnaceHold: holdOf,
    });
    this.wireToasts();
    this.particles = new Particles(256, createRng(`fx/${world.seed}`), tuning.fx.particleGravity);
    this.haptics = createHaptics();
    new FeedbackDirector(
      this.events,
      materials,
      fluids,
      this.audio,
      this.haptics,
      this.particles,
      tuning.fx,
    );

    this.pointer = new PointerGestureInput(canvas, tuning.input, {
      onGesture: () => this.audio.unlock(),
      onTap: (x, y) => this.onTap(x, y),
      onPress: () => this.pressBoots(),
      onRelease: () => this.boots.release(),
      onLongPress: (x, y) => this.inspectAt(x, y),
      onHold: (x, y) => this.packCtl.holdStart(x, y),
      onHoldMove: (x, y) => this.packCtl.holdMove(x, y),
      onHoldEnd: (x, y, commit) => this.packCtl.holdEnd(x, y, commit),
    });
    this.keyboard = new KeyboardInput(
      window,
      () => this.audio.unlock(),
      (code) => this.onKey(code),
    );
    this.loop = new GameLoop(
      STEP,
      (dt) => this.update(dt),
      (alpha, frameDt) => this.render(alpha, frameDt),
    );

    this.wireSim();
    this.wireLifecycle();
  }

  private wireSim(): void {
    const { sim } = this.deps;
    this.disposers.push(
      sim.on('chunk', ({ chunk }) => {
        this.streamer.received(chunk.cx, chunk.cy);
        this.mirror.addChunk(chunk);
      }),
      sim.on('tilesChanged', ({ changes }) => this.mirror.applyChanges(changes)),
      sim.on('placeRejected', ({ x, y, material, variant }) =>
        this.packCtl.refund(x, y, material, variant),
      ),
      sim.on('torchTaken', (t) => this.packCtl.torchTaken(t.x, t.y, t.variant, t.spent)),
      sim.on('fluidsChanged', ({ patches }) => this.mirror.applyFluids(patches)),
      sim.on('heatChanged', ({ patches }) => this.mirror.applyHeat(patches)),
      sim.on('simEvents', ({ events }) => {
        for (const e of events) if (this.nearView(e.x, e.y)) this.events.emit(e.kind, e);
      }),
      sim.on('simStats', (s) => {
        this.simStats =
          `${s.tickMs.toFixed(2)} ms/tick (worst ${s.tickMsMax.toFixed(1)}) · ` +
          `${s.awakeTiles} fluid tiles awake · ` +
          `${s.heatChunks} heat chunks · ${s.chunks} chunks`;
        this.bench?.simStats(s);
      }),
      sim.on('saved', ({ at }) => {
        this.lastSave = new Date(at).toLocaleTimeString();
      }),
      sim.on('worldReset', () => location.reload()),
    );
  }

  private wireLifecycle(): void {
    const onResize = (): void => this.renderer.resize();
    const onHide = (): void => {
      this.loop.stop();
      this.dig.flush();
      this.syncPlayer(true);
      this.hidden = true;
      this.syncSimPause();
      this.deps.sim.send({ type: 'flush' });
      this.audio.suspend();
    };
    const onShow = (): void => {
      this.hidden = false;
      this.syncSimPause();
      this.audio.resume();
      this.loop.start();
    };
    const onVisibility = (): void => (document.hidden ? onHide() : onShow());
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onHide);
    // Chrome may freeze a background tab without hiding it first.
    document.addEventListener('freeze', onHide);
    this.disposers.push(
      () => document.removeEventListener('freeze', onHide),
      () => window.removeEventListener('resize', onResize),
      () => document.removeEventListener('visibilitychange', onVisibility),
      () => window.removeEventListener('pagehide', onHide),
    );
  }

  /**
   * Debug: the phase 1 performance gate. Carves a room around the player,
   * floods it with water and a little lava, and reports frame timing after
   * the run. Changes the world, so it's for test saves.
   */
  runBenchmark(seconds = 20): void {
    if (this.bench) return;
    const { sim, fluids } = this.deps;
    const px = Math.floor(this.player.x);
    const floor = Math.floor(this.player.y - 0.01);
    const W = 20;
    const H = 12;
    for (let y = floor - H + 1; y <= floor; y++) {
      for (let x = px - W; x < px + W; x++) sim.send({ type: 'digTile', x, y, toolPower: 99 });
    }
    const top = floor - H + 1;
    const water = fluids.require('water').id;
    const lava = fluids.require('lava').id;
    for (let y = top; y < top + 3; y++) {
      for (let x = px - W; x < px + 6; x++) {
        sim.send({ type: 'pourFluid', x, y, fluid: water, amount: 8 });
      }
      for (let x = px + 13; x < px + 17; x++) {
        sim.send({ type: 'pourFluid', x, y, fluid: lava, amount: 8 });
      }
    }
    const dpr = window.devicePixelRatio || 1;
    const device = `${screen.width}×${screen.height} @${dpr}x · ${describeBrowser(navigator.userAgent)}`;
    const bench = new Benchmark(seconds * 1000, device);
    this.bench = bench;
    benchReport.value = null;
    this.loop.onFrame = (interval, work) => bench.frame(interval, work);
  }

  private updateBenchmark(): void {
    const bench = this.bench;
    if (!bench) return;
    const left = bench.remaining();
    if (left > 0) {
      benchStatus.value = `benchmark running… ${Math.ceil(left)} s`;
      return;
    }
    this.loop.onFrame = null;
    this.bench = null;
    benchStatus.value = null;
    benchReport.value = bench.report();
  }

  /** Debug: dig with this power (1–10) instead of the pick's. */
  setToolPower(power: number): void {
    this.dig.powerOverride = Math.max(1, Math.min(10, Math.round(power)));
    toolPower.value = this.dig.toolPower;
  }

  private publishPick(): void {
    const { materials } = this.deps;
    const pick = this.pick;
    this.pickShown = pick.revision;
    const next = {
      head: materials.colorOf(pick.head, 'light'),
      handle: materials.colorOf(pick.handle, 'light'),
      sharpness: Math.round(pick.sharpness * 20) / 20,
      dull: pick.dull,
    };
    // Digging bumps the revision every tile; only redraw the button when what it shows changes.
    const cur = pickView.value;
    const same =
      cur.head === next.head &&
      cur.handle === next.handle &&
      cur.sharpness === next.sharpness &&
      cur.dull === next.dull;
    if (!same) pickView.value = next;
  }

  /** Short messages for moments a sound alone could miss: a new recipe, a locked chest, a dull pick. */
  private wireToasts(): void {
    const toast = (text: string) => (toastView.value = { id: ++this.toastId, text });
    this.events.on('crafted', (e) => {
      if (e.first) toast(`New recipe: ${this.packCtl.itemView(e.result, 0).name}`);
    });
    let lockedAt = -Infinity;
    this.events.on('digLocked', (e) => {
      if (performance.now() - lockedAt < 2500) return;
      lockedAt = performance.now();
      const m = this.deps.materials.get(e.material);
      toast(
        m?.kind === 'furnace'
          ? `Empty the ${m.name.toLowerCase()} and let the fire go out to pick it up`
          : 'Empty the chest to pick it up',
      );
    });
    const station = (kiln: boolean) => (kiln ? 'kiln' : 'furnace');
    this.events.on('furnaceStrain', (e) =>
      toast(`The ${station(e.kiln)} is too hot! Ease off the air`),
    );
    this.events.on('furnaceCracked', (e) =>
      toast(`The ${station(e.kiln)} cracked. Its walls couldn’t hold that heat`),
    );
    this.events.on('tileBroken', () => {
      if (this.pick.dull && !this.wasDull)
        toast('Your pick is getting dull. Sharpen it in craft mode.');
      this.wasDull = this.pick.dull;
    });
    this.events.on('sharpened', () => (this.wasDull = false));
    this.events.on('upgraded', () => (this.wasDull = false));
  }

  /** Debug: delete this world's save and start fresh. */
  resetWorld(): void {
    this.loop.stop();
    this.deps.sim.send({ type: 'resetWorld' });
  }

  dispose(): void {
    this.loop.stop();
    this.pointer.dispose();
    this.keyboard.dispose();
    for (const d of this.disposers) d();
  }

  private intent(): MoveIntent {
    if (this.packCtl.isPaused) return { x: 0, y: 0 };
    return this.pointer.active ? this.pointer.intent() : this.keyboard.intent();
  }

  /** The sim stands still while the page is hidden or the fan or full pack is open. */
  private syncSimPause(): void {
    this.deps.sim.send({ type: 'setPaused', paused: this.hidden || this.packCtl.isPaused });
  }

  /** The numbers the pack UI sends back: gestures on the button and fan, and the full pack. */
  get packActions(): PackActions {
    const g = this.packCtl.gesture;
    return {
      setButton: (center) => this.packCtl.setButton(center),
      down: (p) => g.down(p, performance.now()),
      move: (p) => g.move(p, performance.now()),
      up: () => g.up(performance.now()),
      undo: () => this.packCtl.undo(),
      cancel: () => g.cancel(),
      tick: () => g.tick(performance.now()),
      closeSheet: () => this.packCtl.closeSheet(),
      select: (numId) => this.packCtl.select(numId),
      moveItem: (from, to) => this.packCtl.moveItem(from, to),
      discard: (numId, count) => this.packCtl.discard(numId, count),
      setMode: (mode) => this.packCtl.setMode(mode),
      closeChest: () => this.packCtl.closeChest(),
      stow: (key, n, into) => this.packCtl.stow(key, n, into),
      stowAll: () => this.packCtl.stowAll(),
      closeFurnace: () => this.furnaceCtl.close(),
      furnaceLoad: (key) => this.furnaceCtl.load(key),
      furnaceUnload: (slot, key) => this.furnaceCtl.unload(slot, key),
      furnaceDraft: (draft) => this.furnaceCtl.setDraft(draft),
      furnaceShare: (key, pct) => this.furnaceCtl.setShare(key, pct),
      furnaceRecipe: (name) => this.furnaceCtl.useRecipe(name),
      nameAlloy: (alloy, name) => this.furnaceCtl.nameAlloy(alloy, name),
      forgetRecipe: (name) => this.furnaceCtl.forgetRecipe(name),
      craftPut: (key) => this.craftCtl.put(key),
      craftClearSlot: (i) => this.craftCtl.clearSlot(i),
      wear: (key) => this.packCtl.wear(key),
      takeOff: (slot) => this.packCtl.takeOff(slot),
      craftFill: (template) => this.craftCtl.fill(template),
      craftMake: () => this.craftCtl.make(),
      sharpen: () => this.craftCtl.sharpen(),
      upgrade: (part, material) => this.craftCtl.upgrade(part, material),
    };
  }

  /** The player waits, frozen, until the chunks around them have arrived. */
  private worldReadyAroundPlayer(): boolean {
    const p = this.player;
    const store = this.mirror.store;
    const cx0 = Math.max(0, Math.floor(p.x - 2)) >> CHUNK_SHIFT;
    const cx1 = Math.max(0, Math.floor(p.x + 2)) >> CHUNK_SHIFT;
    const cy0 = Math.max(0, Math.floor(p.y - 4)) >> CHUNK_SHIFT;
    const cy1 = Math.max(0, Math.floor(p.y + 2)) >> CHUNK_SHIFT;
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        if (store.inBounds(cx << CHUNK_SHIFT, cy << CHUNK_SHIFT) && !store.has(cx, cy)) {
          return false;
        }
      }
    }
    return true;
  }

  private update(dt: number): void {
    const solid = this.mirror.isSolid;
    this.packCtl.update();
    if (this.packCtl.mode === 'craft') this.craftCtl.update();
    if (this.pick.revision !== this.pickShown) this.publishPick();
    if (this.gear.revision !== this.gearShown) this.applyGear();
    // Furnaces keep cooking while you walk away, and stop with the rest of the world.
    this.furnaceCtl.update(dt, !this.packCtl.isPaused && !this.hidden);
    // The fan and the full pack freeze the world; only the ghost and the UI keep moving.
    // Particles hang in the air too.
    if (this.packCtl.isPaused) {
      this.syncPlayer(false);
      this.updateHud();
      return;
    }
    if (this.worldReadyAroundPlayer()) {
      const intent = this.intent();
      this.player.speedScale = this.pack.speedFactor;
      this.player.jumpScale = this.pack.jumpFactor;
      const contact = this.controller.sense(this.player, solid, this.mirror.fluidAt);
      this.dig.update(this.player, intent, contact, dt);
      const p = this.player;
      const held = contact.grounded || p.climbing || p.cling !== 'none';
      this.boots.update(p, this.gear.boots, this.airborne(), held, dt);
      this.controller.step(this.player, intent, contact, solid, dt, this.dig.isDigging);
      this.heat.update(this.player, this.mirror.temperatureAt, dt);
      this.vitals.update(this.player, contact.fluid, dt, this.heat.felt);
    }
    this.particles.update(dt, solid);
    this.syncPlayer(false);
    this.updateHud();
  }

  /** Writes HUD signals only when a shown value changes, so Preact re-renders rarely. */
  private updateHud(): void {
    const p = this.player;
    const t = this.deps.tuning.vitals;
    const health = Math.ceil(p.health);
    const breath = Math.ceil((p.breath / t.breathSeconds) * 10) / 10;
    const heat = Math.round(this.heat.level * 20) / 20;
    const cur = hud.value;
    if (cur.health === health && cur.breath === breath && cur.heat === heat) return;
    hud.value = { health, maxHealth: t.maxHealth, breath, heat };
  }

  private nearView(x: number, y: number): boolean {
    const view = this.renderer.viewTiles;
    const m = EVENT_MARGIN_TILES;
    return (
      Math.abs(x - this.camera.x) <= view.w / 2 + m && Math.abs(y - this.camera.y) <= view.h / 2 + m
    );
  }

  /** Free in the air: not standing, holding on, climbing or swimming. */
  private airborne(): boolean {
    const p = this.player;
    const swimming = p.submersion >= this.deps.tuning.swim.minSubmersion;
    return !p.grounded && !p.climbing && p.cling === 'none' && !swimming;
  }

  /** A finger landing in the air lights the boots, in dig mode with the world running. */
  private pressBoots(): boolean {
    if (this.packCtl.mode !== 'dig' || this.packCtl.isPaused) return false;
    return this.boots.press(this.player, this.gear.boots, this.airborne());
  }

  /** What the worn gear looks like on the mole, and what the suit does for heat. */
  private applyGear(): void {
    this.gearShown = this.gear.revision;
    const { materials } = this.deps;
    const p = this.player;
    const look = { ...DEFAULT_APPEARANCE };
    const tints: GearTints = {};
    for (const [slot, key] of [
      ['feet', this.gear.get('air')],
      ['body', this.gear.get('body')],
    ] as const) {
      const parts = key === null ? null : gearParts(key, materials);
      if (!parts?.a.visual || !parts.b.visual) continue;
      look[slot] = parts.item.key;
      tints[slot] = {
        main: parts.a.visual.base,
        edge: parts.a.visual.light,
        trim: parts.b.visual.light,
      };
    }
    p.appearance = look;
    this.gearTints = tints;
    const suit = this.gear.suit;
    p.heatRaise = suit?.raise ?? 0;
    p.heatCut = suit?.cut ?? 0;
  }

  private onTap(cssX: number, cssY: number): void {
    // In build mode every tap on the world is for placing.
    if (this.packCtl.building) return this.packCtl.tapWorld(cssX, cssY);
    if (this.packCtl.isPaused) return;
    // Taps open chests and place torches and chests; debug can pour fluid instead.
    const pour = debugPour.value;
    if (pour === 'off') return this.packCtl.tapWorld(cssX, cssY);
    const t = this.renderer.screenToTile(cssX, cssY, this.camera.x, this.camera.y);
    const fluid = this.deps.fluids.require(pour).id;
    // A 3×3 block, enough to start a real flood.
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        this.deps.sim.send({
          type: 'pourFluid',
          x: Math.floor(t.x) + dx,
          y: Math.floor(t.y) + dy,
          fluid,
          amount: 8,
        });
      }
    }
  }

  private syncPlayer(force: boolean): void {
    const now = performance.now();
    if (!force && now - this.lastPlayerSync < this.deps.tuning.save.playerSyncIntervalMs) return;
    this.lastPlayerSync = now;
    const p = this.player;
    const health = Math.ceil(p.health);
    const same =
      p.x === this.lastSyncedX &&
      p.y === this.lastSyncedY &&
      health === this.lastSyncedHealth &&
      this.stuffStamp() === this.lastSyncedStuff;
    if (same && !force) return;
    this.lastSyncedX = p.x;
    this.lastSyncedY = p.y;
    this.lastSyncedHealth = health;
    this.lastSyncedStuff = this.stuffStamp();
    this.deps.sim.send({
      type: 'playerState',
      player: {
        ...p.snapshot(),
        pack: this.pack.snapshot(),
        pick: this.pick.snapshot(),
        recipes: this.recipes.snapshot(),
        chests: this.chests.snapshot(),
        gear: this.gear.snapshot(),
        furnaces: this.furnaces.snapshot(),
        alloys: this.alloys.snapshot(),
        wares: this.wares.snapshot(),
      },
    });
  }

  private stuffStamp(): string {
    return `${this.pack.revision}/${this.pick.revision}/${this.recipes.revision}/${this.chests.version}/${this.gear.revision}/${this.furnaces.revision}/${this.alloys.revision}/${this.wares.revision}`;
  }

  /** Alloys (or wares) something still holds or is made of, so a full book only reuses the rest. */
  private idsInUse(isId: (id: number) => boolean): Set<number> {
    const ids = new Set<number>();
    const note = (key: number | null) => {
      if (key === null) return;
      for (const v of [keyMaterial(key), keyVariant(key), keyVariant2(key)])
        if (isId(v)) ids.add(v);
    };
    for (const { numId } of this.pack.items) note(numId);
    for (const [, , items] of this.chests.snapshot()) for (const [key] of items) note(key);
    for (const { furnace } of this.furnaces.all()) {
      for (const s of [...furnace.metals, ...furnace.out]) note(s.key);
      // A furnace built of brick stays made of it.
      note(itemKey(0, furnace.spec.walls, furnace.spec.mortar));
    }
    note(this.gear.get('air'));
    note(this.gear.get('body'));
    note(this.pick.head);
    note(this.pick.handle);
    for (const [, keys] of this.recipes.snapshot()) keys.forEach(note);
    return ids;
  }

  private streamTick(): void {
    const view = this.renderer.viewTiles;
    this.streamer.update({
      x: this.camera.x - view.w / 2,
      y: this.camera.y - view.h / 2,
      w: view.w,
      h: view.h,
    });
  }

  private render(alpha: number, frameDt: number): void {
    const p = this.player;
    const x = lerp(p.prevX, p.x, alpha);
    const y = lerp(p.prevY, p.y, alpha);
    const view = this.renderer.viewTiles;
    // With a furnace open along the bottom, the view rides up so the fire stays above the panel.
    const lift = this.furnaceCtl.isOpen ? view.h * this.deps.tuning.furnace.cameraLiftScreens : 0;
    this.camera.update(
      { x, y: y - p.h / 2 + lift, vx: p.vx, vy: p.vy, diggingDown: p.digDir === 'down' },
      frameDt,
      view.w,
      view.h,
    );
    if (++this.frameCount % STREAM_EVERY_FRAMES === 0) this.streamTick();
    const tiles = {
      x0: Math.floor(this.camera.x - view.w / 2) - 1,
      y0: Math.floor(this.camera.y - view.h / 2) - 1,
      x1: Math.ceil(this.camera.x + view.w / 2) + 1,
      y1: Math.ceil(this.camera.y + view.h / 2) + 1,
    };
    // Light reaches further than the view, so furnaces just off screen still light it.
    const furnaces = this.furnaceCtl.glows(
      tiles.x0 - 14,
      tiles.y0 - 14,
      tiles.x1 + 14,
      tiles.y1 + 14,
    );
    if (debugLighting.value) {
      this.light.setGlows(
        furnaces
          .filter((f) => f.burning || f.heat > 0.05)
          .map((f) => ({
            x: f.x,
            y: f.y,
            level: Math.round(5 + 7 * Math.max(f.heat, f.burning ? 0.2 : 0)),
          })),
      );
      this.light.update(
        {
          x: this.camera.x - view.w / 2,
          y: this.camera.y - view.h / 2,
          w: view.w,
          h: view.h,
        },
        { x: p.x, y: p.y - p.h / 2, level: this.deps.tuning.light.lampLevel },
      );
    }

    this.renderer.render({
      cameraX: this.camera.x,
      cameraY: this.camera.y,
      player: {
        x: x + p.stepOffsetX,
        y: y + p.stepOffsetY,
        ...orientationFor(p.cling, p.clingSide, p.facing, p.climbDir),
        speed: p.cling === 'wall' ? p.vy : p.vx,
        onSurface: p.grounded || p.cling !== 'none',
        digDir: p.digDir,
        swing: Math.min(1, p.swingTime / this.deps.tuning.dig.swingInterval),
        squash: p.squashTimer / this.deps.tuning.player.landSquashTime,
        walkPhase: p.walkPhase,
        gripLoss: p.cling === 'none' ? 0 : p.gripTimer / this.deps.tuning.player.gripTime,
        time: performance.now() / 1000,
        appearance: p.appearance,
        tints: this.gearTints,
        thrust: this.boots.firing,
      },
      boots: this.gear.boots ? { meter: this.boots.meter, firing: this.boots.firing } : null,
      furnaces,
      particles: this.particles,
      ghost: this.packCtl.ghost,
      tint: this.packCtl.tint,
      freeze: this.freezeFx(x, y - p.h / 2),
      light: debugLighting.value ? this.light.view : null,
      time: performance.now() / 1000,
      debug: { grid: debugGrid.value, heat: debugHeat.value },
    });
    this.updateDebug();
  }

  /** The time-stop effect for this frame, or null when time is running and the ring has closed. */
  private freezeFx(x: number, y: number): FreezeFx | null {
    const t = this.deps.tuning.freeze;
    const ringT = (performance.now() - this.freezeRingAt) / t.ringMs;
    const ring = ringT < 1 ? ringT : null;
    const closing = ring !== null && this.freezeRingDir === -1;
    if (this.packCtl.mode === 'dig' && !closing) return null;
    return { desaturate: t.desaturate, tint: t.tint, x, y, ring, ringDir: this.freezeRingDir };
  }

  private updateDebug(): void {
    this.updateBenchmark();
    const now = performance.now();
    this.fpsFrames++;
    if (now - this.fpsSince >= 1000) {
      this.fps = Math.round((this.fpsFrames * 1000) / (now - this.fpsSince));
      this.fpsFrames = 0;
      this.fpsSince = now;
    }
    if (!debugVisible.value || now - this.lastDebugAt < DEBUG_EVERY_MS) return;
    this.lastDebugAt = now;
    const p = this.player;
    const d = this.dig.state;
    debugInfo.value = {
      fps: this.fps,
      tileX: Math.floor(p.x),
      tileY: Math.floor(p.y - 0.01),
      depth: Math.floor(p.y) - this.world.dims.surfaceY,
      grounded: p.grounded,
      climbing: p.climbing,
      chunksLoaded: this.mirror.store.size,
      target:
        d.target && d.material
          ? `${d.material.name} (hard ${d.material.hardness}) ${d.blocked ? 'too hard' : `${Math.round(d.progress * 100)}% of ${d.digTime.toFixed(2)}s`}`
          : null,
      inspected: this.inspected,
      lastSave: this.lastSave,
      haptics: this.haptics.kind,
      sim: this.simStats,
      health: `${Math.ceil(p.health)} hp · breath ${p.breath.toFixed(1)}s · in fluid ${p.submersion.toFixed(2)}`,
      heat: `${this.mirror.temperatureAt(Math.floor(p.x), Math.floor(p.y - p.h / 2))}° here · feels ${Math.round(this.heat.felt)}° (${this.heat.band})`,
    };
  }

  private inspectAt(cssX: number, cssY: number): void {
    if (this.packCtl.isPaused) return;
    const t = this.renderer.screenToTile(cssX, cssY, this.camera.x, this.camera.y);
    const x = Math.floor(t.x);
    const y = Math.floor(t.y);
    const m = this.deps.materials.get(this.mirror.materialAt(x, y));
    const f = this.mirror.fluidAt(x, y);
    const fluid = f ? ` + ${this.deps.fluids.get(fluidType(f))?.name} ${fluidAmount(f)}/8` : '';
    const temp = this.mirror.temperatureAt(x, y);
    this.inspected = m
      ? `${m.name}${fluid} @${x},${y} ${temp}°: hard ${m.hardness} tough ${m.toughness} wt ${m.weight}` +
        ` heat ${m.heatLimit} (${m.heatLimit * 100}°) cond ${m.conductivity} fuel ${m.fuel}${m.trait ? ` [${m.trait}]` : ''}`
      : `unloaded @${x},${y}`;
    this.haptics.tick();
    this.events.emit('inspect', { x, y });
  }

  private onKey(code: string): void {
    if (code === 'Backquote') debugVisible.value = !debugVisible.value;
    if (code === 'KeyG') debugGrid.value = !debugGrid.value;
    if (code === 'KeyL') debugLighting.value = !debugLighting.value;
    if (code === 'KeyH') debugHeat.value = !debugHeat.value;
    if (code === 'BracketRight') this.setToolPower(this.dig.toolPower + 1);
    if (code === 'BracketLeft') this.setToolPower(this.dig.toolPower - 1);
    if (code === 'KeyP') this.cyclePour();
    if (code === 'KeyB') this.packCtl.setMode(this.packCtl.building ? 'dig' : 'build');
    if (code === 'Escape') this.packCtl.setMode('dig');
    if (code === 'KeyU') this.packCtl.undo();
  }

  /** Debug: what a tap pours: nothing, then each fluid in turn. */
  cyclePour(): void {
    const order = [
      'off',
      ...this.deps.fluids.all.filter((f) => f.key !== 'flame').map((f) => f.key),
    ];
    debugPour.value = order[(order.indexOf(debugPour.value) + 1) % order.length]!;
  }
}

/** "iPhone; CPU iPhone OS 18_1 like Mac OS X · Version/18.1 Mobile Safari", say. */
function describeBrowser(ua: string): string {
  const platform = /\(([^)]+)\)/.exec(ua)?.[1] ?? 'unknown platform';
  const browser =
    /(CriOS|FxiOS|EdgiOS|Edg|Chrome|Firefox|Version)\/[\d.]+( Mobile)?( Safari)?/.exec(ua)?.[0] ??
    'unknown browser';
  return `${platform} · ${browser}`;
}
