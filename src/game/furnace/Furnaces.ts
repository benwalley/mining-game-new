import type { FurnaceTuning } from '@/content/tuning';
import { Furnace, type FurnaceSnapshot, type FurnaceSpec, type Station } from './Furnace';

/** What a save keeps of the furnaces: where each one is and its state. */
export type FurnacesSnapshot = [x: number, y: number, furnace: FurnaceSnapshot][];

/**
 * Every placed furnace and kiln, by tile. Like chests, furnaces live on the main thread
 * with the pack, so loading and unloading is instant; the sim only knows the
 * tile, and hears from here when a furnace leaks heat or cracks.
 */
export class Furnaces {
  /** Bumped when a furnace is added or removed, or on any load or unload. */
  revision = 0;
  private readonly byTile = new Map<string, { x: number; y: number; furnace: Furnace }>();

  constructor(
    private readonly tuning: FurnaceTuning,
    /** What a furnace (or kiln) of these walls and mortar is like. */
    private readonly specOf: (walls: number, mortar: number, station: Station) => FurnaceSpec,
    private readonly ambientAt: (y: number) => number,
  ) {}

  get(x: number, y: number): Furnace | undefined {
    return this.byTile.get(tileKey(x, y))?.furnace;
  }

  all(): IterableIterator<{ x: number; y: number; furnace: Furnace }> {
    return this.byTile.values();
  }

  /** A furnace with anything inside, or still burning, can't be dug. */
  isLocked(x: number, y: number): boolean {
    return this.get(x, y)?.holdsAnything ?? false;
  }

  create(
    x: number,
    y: number,
    walls: number,
    mortar: number,
    station: Station = 'furnace',
  ): Furnace {
    const existing = this.get(x, y);
    if (existing) return existing;
    const furnace = new Furnace(
      this.specOf(walls, mortar, station),
      this.tuning,
      this.ambientAt(y),
    );
    this.byTile.set(tileKey(x, y), { x, y, furnace });
    this.revision++;
    return furnace;
  }

  remove(x: number, y: number): void {
    if (this.byTile.delete(tileKey(x, y))) this.revision++;
  }

  snapshot(): FurnacesSnapshot {
    return [...this.byTile.values()].map(({ x, y, furnace }) => [x, y, furnace.snapshot()]);
  }

  restore(s: FurnacesSnapshot): void {
    this.byTile.clear();
    for (const [x, y, f] of s) this.create(x, y, f.walls, f.mortar, f.station).restore(f);
    this.revision++;
  }
}

const tileKey = (x: number, y: number): string => `${x},${y}`;
