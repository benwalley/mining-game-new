import type { ChunkData } from '@/core/world/chunk';
import type { WorldDims } from '@/core/world/constants';
import type { SimEventKind } from '@/content/fluids';
import type { PickSnapshot } from '@/game/craft/Pick';
import type { ChestsSnapshot } from '@/game/pack/Chests';
import type { FurnacesSnapshot } from '@/game/furnace/Furnaces';
import type { AlloyBookSnapshot } from '@/game/furnace/alloys';
import type { WareBookSnapshot } from '@/game/furnace/wares';

/**
 * Messages between the main thread (input, rendering, player) and the
 * simulation worker (world state, generation, saving). Keep every message
 * plain, structured-cloneable data so the same protocol could later be carried
 * over a network.
 */
export const PROTOCOL_VERSION = 15;

/** Which generator builds a world: the real layered world or the flat test world. */
export type WorldKind = 'layered' | 'test';

/** What a save keeps of the pack: stacks in display order, and the held block. */
export interface PackSnapshot {
  items: [numId: number, count: number][];
  held: number | null;
}

/** Worn gear by slot, as pack keys. */
export interface GearSnapshot {
  air: number | null;
  body: number | null;
}

export interface PlayerSnapshot {
  x: number;
  y: number;
  facing: 1 | -1;
  /** Missing in saves from before slice 5; restore treats them as full. */
  health?: number;
  breath?: number;
  /** Missing in saves from before the pack; restore starts empty. */
  pack?: PackSnapshot;
  /** Missing in saves from before crafting (v5 adds them): a fresh pick, nothing known, no chests. */
  pick?: PickSnapshot;
  recipes?: [template: string, materials: number[]][];
  chests?: ChestsSnapshot;
  /** Missing in saves from before gear (v6 adds it): nothing worn. */
  gear?: GearSnapshot;
  /** Missing in saves from before furnaces (v7 adds them): none placed. */
  furnaces?: FurnacesSnapshot;
  /** Missing in saves from before alloys (v8 adds them): none made, no recipes saved. */
  alloys?: AlloyBookSnapshot;
  /** Missing in saves from before kilns (v9 adds them): no wares fired, no kiln mixes saved. */
  wares?: WareBookSnapshot;
}

export interface WorldInfo {
  worldId: string;
  seed: string;
  dims: WorldDims;
  spawn: { x: number; y: number };
  generatorId: string;
  /** Ambient degrees for each world row; a furnace cools toward its row's. */
  ambient: Float32Array;
}

export type ChunkCoord = readonly [cx: number, cy: number];

export interface TileChange {
  x: number;
  y: number;
  material: number;
  /** Set when the damage byte matters too: a burning tile's cracks, a torch's burn left. */
  damage?: number;
}

export interface DamageChange {
  x: number;
  y: number;
  /** 0–254; 255 would mean broken, which is sent as `digTile` instead. */
  damage: number;
}

/** A rectangle of one chunk's fluid layer, in local tile coords; arrays are row-major w×h. */
export interface FluidPatch {
  cx: number;
  cy: number;
  x0: number;
  y0: number;
  w: number;
  h: number;
  type: Uint8Array;
  amount: Uint8Array;
}

/** A rectangle of one chunk's temperatures (whole degrees), like `FluidPatch`. */
export interface HeatPatch {
  cx: number;
  cy: number;
  x0: number;
  y0: number;
  w: number;
  h: number;
  temperature: Int16Array;
}

/** Something that happened in the world that the main thread may want to show or play. */
export interface SimEvent {
  kind: SimEventKind;
  x: number;
  y: number;
}

export type ToSim =
  | { type: 'init'; protocol: number; worldId: string; kind: WorldKind }
  | { type: 'requestChunks'; chunks: ChunkCoord[] }
  | { type: 'releaseChunks'; chunks: ChunkCoord[] }
  | { type: 'digTile'; x: number; y: number; toolPower: number }
  /** Partial dig progress, so half-dug tiles stay half-dug. */
  | { type: 'damageTiles'; changes: DamageChange[] }
  /**
   * Put a block, torch or chest into an empty tile. Works while paused. `variant` is
   * the material an item remembers (a torch's fuel). Answered with `tilesChanged`, or
   * `placeRejected`.
   */
  | { type: 'placeTile'; x: number; y: number; material: number; variant?: number }
  /** Undo a `placeTile`: take the block out again and put back the fluid it pushed aside. */
  | {
      type: 'unplaceTile';
      x: number;
      y: number;
      material: number;
      fluidType: number;
      fluidAmount: number;
    }
  /** Take a placed torch back. Answered with `torchTaken` and `tilesChanged`. */
  | { type: 'takeTorch'; x: number; y: number }
  /**
   * A furnace running hotter than its walls hold leaks heat: hold its tile at
   * `degrees`, or let it go with null once it's back under.
   */
  | { type: 'furnaceHeat'; x: number; y: number; degrees: number | null }
  /** A furnace cracked: open its tile and spill `molten` (a fluid id, or 0) into it. */
  | { type: 'crackFurnace'; x: number; y: number; molten: number }
  | { type: 'playerState'; player: PlayerSnapshot }
  | { type: 'setPaused'; paused: boolean }
  /** Save everything dirty right now (page is hiding or closing). */
  | { type: 'flush' }
  | { type: 'resetWorld' }
  /** Debug: fill a tile with fluid. */
  | { type: 'pourFluid'; x: number; y: number; fluid: number; amount: number };

export type FromSim =
  | { type: 'ready'; world: WorldInfo; player: PlayerSnapshot | null; playTimeMs: number }
  | { type: 'chunk'; chunk: ChunkData }
  /** Authoritative tile values; the main thread overwrites its mirror with these. */
  | { type: 'tilesChanged'; changes: TileChange[] }
  /** A `placeTile` the sim refused (solid or unloaded tile); the block goes back in the pack. */
  | { type: 'placeRejected'; x: number; y: number; material: number; variant: number }
  /**
   * A torch was taken back. `variant` is its fuel. A torch with less than half its
   * burn left is `spent` and doesn't go back in the pack.
   */
  | { type: 'torchTaken'; x: number; y: number; variant: number; spent: boolean }
  /** Fluid that moved this tick, for chunks the main thread holds. */
  | { type: 'fluidsChanged'; patches: FluidPatch[] }
  /** Temperatures that changed, a few times a second, for chunks the main thread holds. */
  | { type: 'heatChanged'; patches: HeatPatch[] }
  | { type: 'simEvents'; events: SimEvent[] }
  /** About once a second: how much work the simulation is doing. */
  | {
      type: 'simStats';
      /** Average and worst time per tick since the last report. */
      tickMs: number;
      tickMsMax: number;
      awakeTiles: number;
      /** Chunks whose heat is still changing. */
      heatChunks: number;
      /** Chunks the sim holds in memory. */
      chunks: number;
    }
  | { type: 'saved'; at: number; chunks: number }
  | { type: 'worldReset' }
  | { type: 'error'; message: string };

/** A bidirectional message channel. Implemented by Worker, worker scope, or an in-memory pair for tests. */
export interface MessagePort<In, Out> {
  post(message: Out, transfer?: Transferable[]): void;
  onMessage(handler: (message: In) => void): void;
}
