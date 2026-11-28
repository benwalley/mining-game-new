import type { EventBus } from '@/core/events/EventBus';
import type { MaterialDef, MaterialRegistry } from '@/content/materials';
import type { DigTuning, InputTuning } from '@/content/tuning';
import type { SimClient } from '@/protocol/SimClient';
import type { GameEvents } from '../events';
import type { Contact, MoveIntent } from '../player/PlayerController';
import type { Player } from '../player/Player';
import type { Pick } from '../craft/Pick';
import type { Pack } from '../pack/Pack';
import type { ChunkMirror } from '../world/ChunkMirror';
import { crackStage, damageFromProgress, MAX_DAMAGE } from './crack';
import { chooseDigTarget, type DigTarget } from './digTarget';

/** Read-only view of the current dig, for rendering cracks and the debug overlay. */
export interface DigState {
  target: DigTarget | null;
  material: MaterialDef | null;
  /** 0–1. */
  progress: number;
  /** 0 = no cracks, up to `crackStages`. */
  stage: number;
  blocked: boolean;
  digTime: number;
}

export function digTimeFor(material: MaterialDef, toolPower: number, t: DigTuning): number {
  return Math.max(t.minDigTime, (material.hardness * t.secondsPerHardness) / toolPower);
}

export function canDig(material: MaterialDef, toolPower: number, t: DigTuning): boolean {
  return (
    material.solid && !material.indestructible && toolPower >= material.hardness - t.gateOffset
  );
}

/**
 * Turns "pushing into a solid tile" into dig progress, crack stages and breaks.
 * Progress lives in the tile's damage, so a half-dug tile stays half-dug when
 * the player walks away (and across reloads). Changes are applied to the local
 * mirror immediately and sent to the sim.
 */
export class DigSystem {
  /** Debug: dig with this power instead of the pick's. */
  powerOverride: number | null = null;
  private target: DigTarget | null = null;
  private progress = 0;
  private swingTimer = 0;
  private blocked = false;
  /** Damage not yet sent to the sim, keyed by "x,y". */
  private readonly pendingDamage = new Map<string, { x: number; y: number; damage: number }>();

  constructor(
    private readonly tuning: DigTuning,
    private readonly input: InputTuning,
    private readonly materials: MaterialRegistry,
    private readonly mirror: ChunkMirror,
    private readonly sim: SimClient,
    private readonly events: EventBus<GameEvents>,
    private readonly pack: Pack,
    private readonly pick: Pick,
    /** A tile that can't be dug yet, such as a chest with things in it. */
    private readonly isLocked: (x: number, y: number) => boolean = () => false,
    /** What a dug tile goes into the pack as: a furnace comes back remembering its walls. */
    private readonly pickupKey: (x: number, y: number, material: number) => number = (_x, _y, m) =>
      m,
  ) {}

  get toolPower(): number {
    return this.powerOverride ?? this.pick.stats.power;
  }

  /** Seconds to dig this material with the pick as it is now, dulled or not. */
  digTime(material: MaterialDef): number {
    const { heft, dullness } = this.pick.stats;
    return digTimeFor(material, this.toolPower, this.tuning) * heft * dullness;
  }

  get isDigging(): boolean {
    return this.target !== null;
  }

  get state(): DigState {
    const material = this.target
      ? (this.materials.get(this.mirror.materialAt(this.target.x, this.target.y)) ?? null)
      : null;
    return {
      target: this.target,
      material,
      progress: this.progress,
      stage: this.stage,
      blocked: this.blocked,
      digTime: material ? this.digTime(material) : 0,
    };
  }

  private get stage(): number {
    return crackStage(damageFromProgress(this.progress), this.tuning.crackStages);
  }

  /** Sends unsaved tile damage to the sim. Called on target changes, crack stages and page hide. */
  flush(): void {
    if (this.pendingDamage.size === 0) return;
    this.sim.send({ type: 'damageTiles', changes: [...this.pendingDamage.values()] });
    this.pendingDamage.clear();
  }

  update(player: Player, intent: MoveIntent, contact: Contact, dt: number): void {
    const next = chooseDigTarget({
      box: player.box,
      intentX: intent.x,
      intentY: intent.y,
      grounded: contact.grounded,
      climbing: player.climbing,
      clinging: player.cling !== 'none',
      solid: this.mirror.isSolid,
      flushTolerance: this.tuning.flushTolerance,
      diagonalMinRatio: this.input.diagonalMinRatio,
    });
    // Never dig into chunks that haven't arrived yet.
    const target = next && this.mirror.isLoaded(next.x, next.y) ? next : null;

    if (!sameTile(target, this.target)) {
      this.flush();
      this.target = target;
      this.progress = target
        ? Math.max(0, this.mirror.damageAt(target.x, target.y)) / MAX_DAMAGE
        : 0;
      this.swingTimer = 0;
      this.blocked = false;
    }

    player.digDir = target?.dir ?? null;
    player.centerColumn =
      target && (target.dir === 'up' || target.dir === 'down') ? target.x : null;
    if (!target) return;

    const material = this.materials.get(this.mirror.materialAt(target.x, target.y));
    if (!material) return;

    player.swingTime += dt;
    this.swingTimer -= dt;
    const swing = this.swingTimer <= 0;
    if (swing) {
      this.swingTimer += this.tuning.swingInterval;
      player.swingTime = 0;
    }

    if (!canDig(material, this.toolPower, this.tuning)) {
      this.blocked = true;
      if (swing) this.events.emit('digBlocked', { ...tilePos(target), material: material.numId });
      return;
    }

    if (this.isLocked(target.x, target.y)) {
      this.blocked = true;
      if (swing) this.events.emit('digLocked', { ...tilePos(target), material: material.numId });
      return;
    }

    // Past the hard limit nothing more fits: the tile stays where it is until there's room.
    if (!this.pack.canAdd(this.pickupKey(target.x, target.y, material.numId))) {
      this.blocked = true;
      if (swing) this.events.emit('packFull', { ...tilePos(target), material: material.numId });
      return;
    }

    const stageBefore = this.stage;
    this.progress += dt / this.digTime(material);
    if (this.progress >= 1) {
      this.breakTile(target, material);
      return;
    }
    const damage = damageFromProgress(this.progress);
    const stageChanged = this.stage !== stageBefore;
    this.mirror.setDamage(target.x, target.y, damage, stageChanged);
    this.pendingDamage.set(`${target.x},${target.y}`, { ...tilePos(target), damage });
    if (stageChanged) this.flush();
    if (swing) {
      this.events.emit('digHit', {
        ...tilePos(target),
        material: material.numId,
        stage: this.stage,
        dir: target.dir,
      });
    }
  }

  private breakTile(target: DigTarget, material: MaterialDef): void {
    // Breaking clears the tile's damage on both sides; no need to send it.
    this.pendingDamage.delete(`${target.x},${target.y}`);
    const key = this.pickupKey(target.x, target.y, material.numId);
    this.mirror.setMaterial(target.x, target.y, this.materials.air.numId);
    this.pack.add(key);
    this.pick.wearOne();
    this.sim.send({ type: 'digTile', x: target.x, y: target.y, toolPower: this.toolPower });
    this.events.emit('tileBroken', { ...tilePos(target), material: material.numId });
    this.target = null;
    this.progress = 0;
    // Let the next tile's first swing land right away so continuous digging has rhythm.
    this.swingTimer = 0;
  }
}

const tilePos = (t: DigTarget) => ({ x: t.x, y: t.y });

const sameTile = (a: DigTarget | null, b: DigTarget | null): boolean =>
  a === b || (a !== null && b !== null && a.x === b.x && a.y === b.y);
