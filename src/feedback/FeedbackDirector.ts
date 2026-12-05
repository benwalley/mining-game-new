import type { EventBus } from '@/core/events/EventBus';
import type { FluidRegistry } from '@/content/fluids';
import type { MaterialRegistry } from '@/content/materials';
import { palette } from '@/content/palette';
import type { FxTuning } from '@/content/tuning';
import type { Particles } from '@/fx/Particles';
import type { GameEvents } from '@/game/events';
import type { AudioService } from './AudioService';
import type { Haptics } from './haptics';

/**
 * Minimum gap between repeats of a sound. Quenching and igniting can
 * happen dozens of times a tick; one per window is plenty.
 */
const SOUND_GAP_MS = {
  hiss: 90,
  whoomph: 250,
  vent: 400,
  packFull: 500,
  fire: 300,
  melt: 250,
};

const DIR_VECTORS = {
  left: [1, 0],
  right: [-1, 0],
  up: [0, 1],
  down: [0, -1],
} as const;

/** Turns gameplay events into sound, haptics and particles. Gameplay never calls these directly. */
export class FeedbackDirector {
  private readonly lastSoundAt = new Map<keyof typeof SOUND_GAP_MS, number>();

  constructor(
    events: EventBus<GameEvents>,
    private readonly materials: MaterialRegistry,
    private readonly fluids: FluidRegistry,
    private readonly audio: AudioService,
    private readonly haptics: Haptics,
    private readonly particles: Particles,
    private readonly fx: FxTuning,
  ) {
    events.on('digHit', (e) => {
      const m = this.materials.get(e.material);
      if (!m) return;
      this.audio.digHit(m);
      // Chips fly back toward the player.
      const [dx, dy] = DIR_VECTORS[e.dir];
      this.debris(e.x, e.y, e.material, this.fx.hitParticles, 3, dx * 0.5, dy * 0.5);
    });
    events.on('tileBroken', (e) => {
      const m = this.materials.get(e.material);
      if (!m) return;
      this.audio.tileBreak(m);
      this.haptics.tick();
      this.debris(e.x, e.y, e.material, this.fx.breakParticles, 5);
    });
    events.on('placed', (e) => {
      const m = this.materials.get(e.material);
      if (!m) return;
      if (m.kind === 'torch') {
        this.audio.torchLit();
        this.particles.burst(e.x + 0.5, e.y + 0.3, 6, [palette.ember, palette.gold], {
          speed: 3,
          life: 0.4,
          dirY: -1,
        });
        return;
      }
      this.audio.place(m);
      this.haptics.tick();
      this.debris(e.x, e.y, e.material, 5, 2);
    });
    events.on('ghostStep', () => this.haptics.tick());
    events.on('timeFrozen', () => {
      this.audio.freeze();
      this.haptics.pulse();
    });
    events.on('timeResumed', () => this.audio.thaw());
    events.on('packFull', () =>
      this.throttled('packFull', () => {
        this.audio.packFull();
        this.haptics.pulse();
      }),
    );
    events.on('digBlocked', (e) => {
      this.audio.blocked();
      this.particles.burst(e.x + 0.5, e.y + 0.5, 2, [palette.bone, palette.ember], {
        speed: 5,
        life: 0.25,
      });
    });
    events.on('digLocked', (e) => {
      this.audio.blocked();
      this.particles.burst(e.x + 0.5, e.y + 0.5, 3, [palette.gold, palette.bone], {
        speed: 4,
        life: 0.3,
      });
    });
    events.on('crafted', (e) => this.audio.crafted(e.first));
    events.on('craftDenied', () => this.audio.blocked());
    events.on('sharpened', () => this.audio.sharpened());
    events.on('upgraded', () => this.audio.upgraded());
    events.on('chestOpened', () => this.audio.chestOpen());
    events.on('furnaceOpened', () => this.audio.furnaceOpen());
    events.on('furnaceClosed', () => this.audio.chestClose());
    events.on('furnaceLoaded', () => this.audio.stow());
    events.on('furnaceLit', (e) => {
      this.audio.furnaceLit();
      this.particles.burst(e.x + 0.5, e.y + 0.65, 8, [palette.ember, palette.gold, palette.lava], {
        speed: 2.2,
        life: 0.5,
        dirY: -1,
      });
    });
    events.on('furnaceOut', (e) => {
      this.audio.torchOut();
      this.particles.burst(e.x + 0.75, e.y, 4, [palette.pebble, palette.fog], {
        speed: 1.2,
        life: 1,
        dirY: -1.5,
      });
    });
    events.on('smelted', (e) => {
      this.audio.smelted();
      this.particles.burst(e.x + 0.5, e.y + 0.7, 6, [palette.gold, palette.bone, palette.ember], {
        speed: 2.5,
        life: 0.45,
        dirY: -0.6,
      });
    });
    events.on('furnaceTick', (e) => {
      // Smoke from the chimney while it burns; red sparks and hissing past its limit.
      this.particles.burst(e.x + 0.75, e.y - 0.1, 2, [palette.pebble, palette.slate], {
        speed: 1,
        life: 1.2,
        dirY: -1.8,
      });
      if (e.over <= 0) return;
      this.audio.furnaceHiss(e.strain);
      this.particles.burst(
        e.x + 0.5,
        e.y + 0.5,
        3 + Math.round(e.strain * 8),
        [palette.blood, palette.lava, palette.ember],
        {
          speed: 2 + 2 * e.strain,
          life: 0.5,
        },
      );
    });
    events.on('furnaceStrain', () => this.audio.furnaceStrain());
    events.on('alloyCast', (e) => {
      this.audio.alloyCast(e.quality);
      const superb = e.quality === 'excellent';
      const colors =
        e.quality === 'brittle'
          ? [palette.pebble, palette.slate]
          : superb
            ? [palette.gold, palette.bone, palette.gold, palette.ember]
            : [palette.gold, palette.bone, palette.ember];
      this.particles.burst(e.x + 0.5, e.y + 0.7, superb ? 16 : 6, colors, {
        speed: superb ? 3.5 : 2.5,
        life: superb ? 0.7 : 0.45,
        dirY: -0.8,
      });
    });
    events.on('alloyNamed', () => this.audio.alloyNamed());
    events.on('furnaceCracked', (e) => {
      this.audio.furnaceCracked();
      this.haptics.tick();
      this.debris(e.x, e.y, this.materials.require(e.kiln ? 'kiln' : 'furnace').numId, 16, 6);
      this.particles.burst(
        e.x + 0.5,
        e.y + 0.5,
        18,
        [palette.lava, palette.ember, palette.gold, palette.bone],
        {
          speed: 5,
          life: 0.8,
        },
      );
    });
    events.on('chestClosed', () => this.audio.chestClose());
    events.on('stowed', () => this.audio.stow());
    events.on('torchOut', (e) => {
      this.throttled('hiss', () => this.audio.torchOut());
      this.particles.burst(e.x + 0.5, e.y + 0.3, 4, [palette.pebble, palette.fog], {
        speed: 1.5,
        life: 0.8,
        dirY: -1,
      });
    });
    events.on('landed', (e) => this.audio.land(e.speed));
    events.on('splash', (e) => {
      const f = this.fluids.get(e.fluid);
      if (!f) return;
      this.audio.splash(e.speed, f.flowEvery > 1);
      const count = Math.min(14, Math.round(4 + e.speed));
      this.particles.burst(e.x, e.y, count, [palette[f.visual.color], palette[f.visual.surface]], {
        speed: 4 + e.speed * 0.3,
        life: 0.45,
        dirY: -1,
      });
    });
    events.on('hurt', (e) => {
      if (e.cause === 'gas') this.audio.cough();
      else if (e.cause !== 'fall') this.audio.hurt();
      if (e.cause === 'heat') this.audio.crackle(1);
      this.haptics.tick();
    });
    events.on('sweat', (e) => {
      this.particles.burst(e.x, e.y, 1, [palette.sky, palette.bone], {
        speed: 1.5,
        life: 0.5,
        dirY: -0.3,
      });
    });
    events.on('crackle', (e) => this.audio.crackle(e.strength));
    events.on('bootsFired', (e) => {
      this.audio.bootsIgnite();
      this.audio.roarStart();
      this.particles.burst(e.x, e.y, 8, [palette.bone, palette.gold, palette.ember], {
        speed: 6,
        life: 0.3,
        dirY: 1.4,
      });
    });
    events.on('thrust', (e) => {
      // Exhaust from both heels, thrown down and trailing behind the way the mole moves.
      this.particles.burst(e.x, e.y, 2, [palette.gold, palette.ember, palette.bone], {
        speed: 7,
        life: 0.28,
        dirX: -e.vx * 0.04,
        dirY: 1.6,
      });
    });
    events.on('bootsStopped', (e) => {
      this.audio.roarStop();
      if (e.empty) this.audio.bootsSputter();
    });
    events.on('bootsReady', () => this.audio.bootsReady());
    events.on('gearWorn', () => this.audio.gearOn());
    events.on('gearRemoved', () => this.audio.stow());
    events.on('hardLanding', (e) => {
      this.audio.heavyLanding(e.damage);
      this.haptics.pulse();
      this.particles.burst(e.x, e.y, 14, [palette.soil, palette.pebble, palette.fog], {
        speed: 5,
        life: 0.5,
        dirY: -0.4,
      });
    });
    events.on('ignite', (e) => {
      this.throttled('whoomph', () => {
        this.audio.whoomph();
        this.haptics.pulse();
      });
      this.particles.burst(e.x + 0.5, e.y + 0.5, 6, [palette.ember, palette.gold], {
        speed: 4,
        life: 0.4,
        dirY: -1,
      });
    });
    events.on('catchFire', (e) => {
      this.throttled('fire', () => this.audio.catchFire());
      this.particles.burst(e.x + 0.5, e.y + 0.5, 8, [palette.ember, palette.gold, palette.lava], {
        speed: 3,
        life: 0.6,
        dirY: -1,
      });
    });
    events.on('burnOut', (e) => {
      this.throttled('fire', () => this.audio.burnOut());
      this.particles.burst(e.x + 0.5, e.y + 0.5, 10, [palette.ember, palette.slate, palette.coal], {
        speed: 2.5,
        life: 0.9,
        dirY: -1,
      });
    });
    events.on('douse', (e) => {
      this.throttled('hiss', () => this.audio.hiss());
      this.particles.burst(e.x + 0.5, e.y + 0.3, 6, [palette.fog, palette.bone], {
        speed: 1.5,
        life: 0.9,
        dirY: -1,
      });
    });
    events.on('melt', (e) => {
      this.throttled('melt', () => this.audio.melt());
      this.particles.burst(e.x + 0.5, e.y + 0.8, 6, [palette.ember, palette.gold], {
        speed: 2,
        life: 0.5,
        dirY: 1,
      });
    });
    events.on('set', (e) => {
      this.throttled('melt', () => this.audio.setHard());
      this.particles.burst(e.x + 0.5, e.y + 0.2, 5, [palette.fog, palette.bone], {
        speed: 1.2,
        life: 0.8,
        dirY: -1,
      });
    });
    events.on('torchTaken', (e) => {
      this.audio.torchTaken(e.spent);
      this.particles.burst(e.x + 0.5, e.y + 0.4, 3, [palette.ember, palette.gold], {
        speed: 1.5,
        life: 0.4,
        dirY: -1,
      });
    });
    events.on('vent', () => this.throttled('vent', () => this.audio.vent()));
    events.on('quench', () => this.throttled('hiss', () => this.audio.hiss()));
  }

  private throttled(sound: keyof typeof SOUND_GAP_MS, play: () => void): void {
    const now = performance.now();
    if (now - (this.lastSoundAt.get(sound) ?? -Infinity) < SOUND_GAP_MS[sound]) return;
    this.lastSoundAt.set(sound, now);
    play();
  }

  private debris(
    x: number,
    y: number,
    material: number,
    count: number,
    speed: number,
    dirX = 0,
    dirY = 0,
  ): void {
    const colors = [
      this.materials.colorOf(material, 'base'),
      this.materials.colorOf(material, 'dark'),
      this.materials.colorOf(material, 'light'),
      this.materials.colorOf(material, 'accent'),
    ];
    this.particles.burst(x + 0.5, y + 0.5, count, colors, {
      speed,
      life: this.fx.particleLife,
      dirX,
      dirY,
    });
  }
}
