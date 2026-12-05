import { createRng, type Rng } from '@/core/random/rng';
import { TILE_PX } from '@/core/world/constants';
import type { MaterialVisual } from '@/content/materials';
import { palette, type ColorName } from '@/content/palette';
import type { Ctx2D } from './surface';

/**
 * Draws 16×16 placeholder tiles in code. Each pattern has its own texture, not
 * just its own color, so materials stay distinguishable for colorblind players.
 */

const N = TILE_PX;

function px(ctx: Ctx2D, color: ColorName, x: number, y: number, w = 1, h = 1): void {
  ctx.fillStyle = palette[color];
  ctx.fillRect(x, y, w, h);
}

function specks(ctx: Ctx2D, rng: Rng, color: ColorName, count: number, ox: number, oy: number) {
  for (let i = 0; i < count; i++) px(ctx, color, ox + rng.int(0, N), oy + rng.int(0, N));
}

function cracks(ctx: Ctx2D, rng: Rng, v: MaterialVisual, ox: number, oy: number): void {
  // Two irregular seams that split the tile into rough blocks.
  let y = rng.int(5, 10);
  for (let x = 0; x < N; x++) {
    px(ctx, v.dark, ox + x, oy + y);
    if (y > 0) px(ctx, v.light, ox + x, oy + y - 1);
    if (rng.chance(0.3)) y = Math.max(2, Math.min(N - 3, y + rng.int(-1, 2)));
  }
  const x0 = rng.int(3, 7);
  const x1 = rng.int(9, 14);
  for (let yy = 0; yy < y; yy++) px(ctx, v.dark, ox + x0, oy + yy);
  for (let yy = y + 1; yy < N; yy++) px(ctx, v.dark, ox + x1, oy + yy);
}

function nugget(ctx: Ctx2D, rng: Rng, v: MaterialVisual, ox: number, oy: number): void {
  const accent = v.accent ?? v.light;
  const w = rng.int(2, 4);
  const h = rng.int(2, 3);
  const x = rng.int(1, N - w - 1);
  const y = rng.int(1, N - h - 1);
  px(ctx, v.dark, ox + x - 1, oy + y + h, w + 1, 1);
  px(ctx, accent, ox + x, oy + y, w, h);
  px(ctx, v.accentLight ?? v.light, ox + x, oy + y);
}

export function drawMaterialTile(
  ctx: Ctx2D,
  key: string,
  v: MaterialVisual,
  ox: number,
  oy: number,
): void {
  const rng = createRng(`tile/${key}`);
  // Torches and chests are objects drawn over the backdrop, not tiles that fill their square.
  if (v.pattern === 'torch') return drawTorch(ctx, v, ox, oy);
  if (v.pattern === 'chest') return drawChest(ctx, v, ox, oy);
  if (v.pattern === 'boots') return drawBoots(ctx, v, ox, oy);
  if (v.pattern === 'suit') return drawSuit(ctx, v, ox, oy);
  if (v.pattern === 'furnace') return drawFurnace(ctx, v, ox, oy);
  if (v.pattern === 'ingot') return drawIngot(ctx, v, ox, oy);
  if (v.pattern === 'kiln') return drawKiln(ctx, v, ox, oy);
  if (v.pattern === 'ware') return drawWare(ctx, v, 'brick', ox, oy);
  px(ctx, v.base, ox, oy, N, N);

  switch (v.pattern) {
    case 'soil':
      specks(ctx, rng, v.dark, 26, ox, oy);
      specks(ctx, rng, v.light, 12, ox, oy);
      for (let i = 0; i < 4; i++) px(ctx, v.dark, ox + rng.int(0, N - 2), oy + rng.int(0, N), 2, 1);
      break;
    case 'grain':
      specks(ctx, rng, v.light, 40, ox, oy);
      specks(ctx, rng, v.dark, 14, ox, oy);
      break;
    case 'smooth':
      for (let y = 2; y < N; y += 5) {
        for (let x = 0; x < N; x++) {
          if (rng.chance(0.8)) px(ctx, v.light, ox + x, oy + y);
          if (rng.chance(0.5)) px(ctx, v.dark, ox + x, oy + y + 2);
        }
      }
      break;
    case 'fiber':
      for (let x = 0; x < N; x += rng.int(2, 4)) {
        const start = rng.int(0, N / 2);
        const len = rng.int(5, N);
        px(ctx, v.dark, ox + x, oy + start, 1, Math.min(len, N - start));
        if (x + 1 < N) px(ctx, v.light, ox + x + 1, oy + rng.int(0, N - 3), 1, 3);
      }
      break;
    case 'block':
      cracks(ctx, rng, v, ox, oy);
      specks(ctx, rng, v.light, 6, ox, oy);
      specks(ctx, rng, v.dark, 6, ox, oy);
      break;
    case 'vein':
      cracks(ctx, rng, v, ox, oy);
      for (let i = 0; i < 4; i++) nugget(ctx, rng, v, ox, oy);
      break;
    case 'crystal':
      for (let i = 0; i < 4; i++) {
        const x = rng.int(0, N);
        const len = rng.int(4, 9);
        for (let d = 0; d < len; d++) {
          const cx = (x + d) % N;
          const cy = N - 1 - ((d * 2 + i * 3) % N);
          px(ctx, v.accent ?? v.light, ox + cx, oy + cy, 1, 2);
          px(ctx, v.dark, ox + ((cx + 1) % N), oy + cy);
        }
      }
      specks(ctx, rng, v.light, 5, ox, oy);
      break;
    case 'spots':
      specks(ctx, rng, v.dark, 20, ox, oy);
      for (let i = 0; i < 5; i++) {
        const x = rng.int(1, N - 3);
        const y = rng.int(1, N - 2);
        px(ctx, v.accent ?? v.light, ox + x, oy + y, 3, 2);
        px(ctx, v.light, ox + x + 1, oy + y + 2);
      }
      break;
    case 'bedrock':
      for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
          if ((x + y * 3) % 5 === 0) px(ctx, v.dark, ox + x, oy + y);
          else if (rng.chance(0.08)) px(ctx, v.light, ox + x, oy + y);
        }
      }
      break;
  }
}

/** A stick with a wrapped head and a flame, on a clear tile. */
function drawTorch(ctx: Ctx2D, v: MaterialVisual, ox: number, oy: number): void {
  const flame = v.accent ?? 'ember';
  const core = v.accentLight ?? 'gold';
  px(ctx, v.dark, ox + 6, oy + 7, 4, 9);
  px(ctx, v.base, ox + 7, oy + 8, 2, 8);
  px(ctx, v.light, ox + 7, oy + 8, 1, 7);
  // The wrapped head.
  px(ctx, v.dark, ox + 5, oy + 6, 6, 3);
  px(ctx, 'soil', ox + 6, oy + 7, 4, 1);
  // The flame: a teardrop of ember around a gold core.
  px(ctx, flame, ox + 6, oy + 3, 4, 3);
  px(ctx, flame, ox + 7, oy + 1, 2, 2);
  px(ctx, flame, ox + 5, oy + 4, 1, 2);
  px(ctx, flame, ox + 10, oy + 4, 1, 2);
  px(ctx, core, ox + 7, oy + 3, 2, 3);
  px(ctx, 'bone', ox + 7, oy + 4, 1, 1);
}

/** A banded wooden box with a lid seam and a latch, standing on the tile's floor. */
function drawChest(ctx: Ctx2D, v: MaterialVisual, ox: number, oy: number): void {
  const band = v.accent ?? v.dark;
  const latch = v.accentLight ?? v.light;
  px(ctx, v.dark, ox + 1, oy + 3, 14, 13);
  px(ctx, v.base, ox + 2, oy + 4, 12, 11);
  // Planks.
  for (let y = 7; y < 15; y += 3) px(ctx, v.dark, ox + 2, oy + y, 12, 1);
  px(ctx, v.light, ox + 2, oy + 4, 12, 1);
  // The lid's seam, then the metal corners and the latch.
  px(ctx, v.dark, ox + 1, oy + 7, 14, 1);
  px(ctx, band, ox + 2, oy + 4, 2, 11);
  px(ctx, band, ox + 12, oy + 4, 2, 11);
  px(ctx, v.dark, ox + 6, oy + 6, 4, 4);
  px(ctx, latch, ox + 7, oy + 7, 2, 2);
}

/** The rocket boots' icon: a boot with a nozzle under the heel and a lick of flame. */
function drawBoots(ctx: Ctx2D, v: MaterialVisual, ox: number, oy: number): void {
  px(ctx, v.dark, ox + 3, oy + 2, 7, 10);
  px(ctx, v.dark, ox + 3, oy + 8, 11, 5);
  px(ctx, v.base, ox + 4, oy + 3, 5, 9);
  px(ctx, v.base, ox + 4, oy + 9, 9, 3);
  px(ctx, v.light, ox + 4, oy + 3, 5, 1);
  px(ctx, v.light, ox + 4, oy + 9, 9, 1);
  px(ctx, v.accent ?? v.light, ox + 4, oy + 6, 5, 1);
  // Nozzle and flame.
  px(ctx, v.dark, ox + 4, oy + 13, 3, 1);
  px(ctx, v.accentLight ?? v.light, ox + 4, oy + 14, 3, 1);
  px(ctx, v.accent ?? v.light, ox + 5, oy + 15, 1, 1);
}

/** The heat suit's icon: a heavy coat with a glowing seam down the front. */
function drawSuit(ctx: Ctx2D, v: MaterialVisual, ox: number, oy: number): void {
  px(ctx, v.dark, ox + 2, oy + 2, 12, 13);
  px(ctx, v.base, ox + 3, oy + 3, 10, 11);
  px(ctx, v.dark, ox + 6, oy + 2, 4, 2);
  px(ctx, v.light, ox + 3, oy + 3, 3, 1);
  px(ctx, v.light, ox + 10, oy + 3, 3, 1);
  px(ctx, v.accent ?? v.light, ox + 7, oy + 5, 2, 9);
  px(ctx, v.accentLight ?? v.light, ox + 7, oy + 5, 1, 9);
  px(ctx, v.dark, ox + 3, oy + 10, 10, 1);
}

/** Where a furnace's mouth is in its 16×16 tile, so the glow can be drawn into it. */
export const FURNACE_MOUTH = { x: 4, y: 8, w: 8, h: 6 } as const;

/**
 * A squat brick oven with a chimney and an arched mouth, standing on the tile's
 * floor. The mouth is drawn dark; the renderer fills it with fire as it heats.
 */
function drawFurnace(ctx: Ctx2D, v: MaterialVisual, ox: number, oy: number): void {
  // Chimney.
  px(ctx, v.dark, ox + 10, oy, 4, 4);
  px(ctx, v.base, ox + 11, oy, 2, 4);
  // Body, with a lit top edge and staggered brick courses.
  px(ctx, v.dark, ox + 1, oy + 3, 14, 13);
  px(ctx, v.base, ox + 2, oy + 4, 12, 11);
  px(ctx, v.light, ox + 2, oy + 4, 12, 1);
  for (let row = 0; row < 3; row++) {
    const y = oy + 7 + row * 3;
    px(ctx, v.dark, ox + 2, y, 12, 1);
    for (let x = 3 + (row % 2) * 3; x < 14; x += 6) px(ctx, v.dark, ox + x, y - 2, 1, 2);
  }
  // The arched mouth and its grate.
  const m = FURNACE_MOUTH;
  px(ctx, v.dark, ox + m.x, oy + m.y - 1, m.w, m.h + 1);
  px(ctx, 'ink', ox + m.x + 1, oy + m.y, m.w - 2, m.h);
  px(ctx, 'ink', ox + m.x, oy + m.y + 1, m.w, m.h - 1);
  px(ctx, 'pebble', ox + m.x, oy + m.y + m.h - 1, m.w, 1);
  px(ctx, 'slate', ox + m.x + 1, oy + m.y + m.h - 1, 1, 1);
  px(ctx, 'slate', ox + m.x + 4, oy + m.y + m.h - 1, 1, 1);
  // Floor stones.
  px(ctx, v.dark, ox, oy + 15, 16, 1);
}

/**
 * A beehive kiln: a plastered clay dome with a short flue, its mouth in the
 * same place as a furnace's so the same fire fills it. Round where the furnace
 * is square, so the two read apart at a glance.
 */
function drawKiln(ctx: Ctx2D, v: MaterialVisual, ox: number, oy: number): void {
  // A sooty vent on the right shoulder, where the furnace's chimney is, so smoke lines up.
  px(ctx, v.dark, ox + 10, oy, 3, 4);
  px(ctx, 'coal', ox + 11, oy, 1, 2);
  // The dome, row by row from its crown: [y, left, right].
  const rows: [number, number, number][] = [
    [1, 6, 9],
    [2, 4, 11],
    [3, 3, 12],
    [4, 2, 13],
    [5, 2, 13],
  ];
  for (let y = 6; y < 15; y++) rows.push([y, 1, 14]);
  for (const [y, x0, x1] of rows) {
    px(ctx, v.dark, ox + x0, oy + y, x1 - x0 + 1, 1);
    if (x1 - x0 > 1) px(ctx, v.base, ox + x0 + 1, oy + y, x1 - x0 - 1, 1);
  }
  px(ctx, v.dark, ox + 6, oy + 1, 4, 1);
  // Coiled courses that follow the curve: short near the crown, wider below.
  for (const [y, x0, x1] of [
    [3, 5, 10],
    [6, 3, 12],
  ] as const) {
    for (let x = x0; x <= x1; x += 2) px(ctx, v.dark, ox + x, oy + y);
  }
  // Light catching the dome's left shoulder.
  px(ctx, v.light, ox + 6, oy + 2, 3, 1);
  px(ctx, v.light, ox + 4, oy + 3, 1, 1);
  px(ctx, v.light, ox + 3, oy + 4, 1, 2);
  px(ctx, v.light, ox + 2, oy + 6, 1, 3);
  // The arched mouth, as on the furnace, with a lintel of the dome's dark.
  const m = FURNACE_MOUTH;
  px(ctx, v.dark, ox + m.x, oy + m.y - 1, m.w, m.h + 1);
  px(ctx, v.dark, ox + m.x + 1, oy + m.y - 2, m.w - 2, 1);
  px(ctx, 'ink', ox + m.x + 1, oy + m.y, m.w - 2, m.h);
  px(ctx, 'ink', ox + m.x, oy + m.y + 1, m.w, m.h - 1);
  px(ctx, 'sandLight', ox + m.x, oy + m.y + m.h - 1, m.w, 1);
  px(ctx, v.dark, ox, oy + 15, 16, 1);
}

/**
 * A kiln ware, shaped by its kind so they tell apart without colour: brick is
 * two stacked bricks, fired clay a pot, stoneware a glazed jug, glass a flask.
 */
export function drawWare(
  ctx: Ctx2D,
  v: MaterialVisual,
  kind: string,
  ox: number,
  oy: number,
): void {
  const fleck = v.accent ?? v.dark;
  if (kind === 'glass') {
    px(ctx, 'slate', ox + 6, oy + 1, 4, 5);
    px(ctx, v.base, ox + 7, oy + 2, 2, 4);
    px(ctx, 'slate', ox + 3, oy + 5, 10, 10);
    px(ctx, 'slate', ox + 2, oy + 7, 12, 6);
    px(ctx, v.base, ox + 4, oy + 6, 8, 8);
    px(ctx, v.base, ox + 3, oy + 8, 10, 4);
    // The tint of what it was melted from, and a bright streak of shine.
    px(ctx, fleck, ox + 4, oy + 10, 8, 3);
    px(ctx, fleck, ox + 5, oy + 13, 6, 1);
    px(ctx, 'bone', ox + 4, oy + 7, 1, 4);
    px(ctx, 'bone', ox + 5, oy + 6, 1, 1);
    return;
  }
  if (kind === 'fired-clay' || kind === 'stoneware') {
    const jug = kind === 'stoneware';
    // Rim, neck and a round body on a foot.
    px(ctx, 'ink', ox + 4, oy + 2, 8, 2);
    px(ctx, v.light, ox + 5, oy + 2, 6, 1);
    px(ctx, 'ink', ox + 5, oy + 4, 6, 2);
    px(ctx, 'ink', ox + 2, oy + 6, 12, 8);
    px(ctx, 'ink', ox + 4, oy + 14, 8, 1);
    px(ctx, v.base, ox + 6, oy + 4, 4, 2);
    px(ctx, v.base, ox + 3, oy + 6, 10, 7);
    px(ctx, v.dark, ox + 4, oy + 13, 8, 1);
    px(ctx, v.dark, ox + 11, oy + 7, 2, 6);
    px(ctx, v.light, ox + 4, oy + 7, 1, 4);
    if (jug) {
      // A glaze over the shoulder, and a handle.
      px(ctx, fleck, ox + 3, oy + 6, 10, 3);
      px(ctx, 'bone', ox + 4, oy + 6, 2, 1);
      px(ctx, 'ink', ox + 13, oy + 5, 2, 6);
      px(ctx, v.base, ox + 14, oy + 6, 1, 4);
    } else {
      px(ctx, fleck, ox + 6, oy + 9, 1, 1);
      px(ctx, fleck, ox + 9, oy + 11, 1, 1);
      px(ctx, v.dark, ox + 3, oy + 9, 10, 1);
    }
    return;
  }
  // Brick: one on top of another, offset, with flecks of what was mixed in.
  for (const [x, y] of [
    [1, 9],
    [4, 4],
  ] as const) {
    px(ctx, 'ink', ox + x, oy + y, 11, 6);
    px(ctx, v.base, ox + x + 1, oy + y + 1, 9, 4);
    px(ctx, v.light, ox + x + 1, oy + y + 1, 9, 1);
    px(ctx, v.dark, ox + x + 1, oy + y + 4, 9, 1);
    px(ctx, fleck, ox + x + 3, oy + y + 2, 1, 1);
    px(ctx, fleck, ox + x + 7, oy + y + 3, 1, 1);
  }
  px(ctx, v.dark, ox + 12, oy + 10, 2, 4);
}

/**
 * An ingot: a trapezoid bar of metal with a bright top face. Drawn in the
 * metal's own accent colours, so a copper ingot is copper-coloured.
 */
export function drawIngot(ctx: Ctx2D, v: MaterialVisual, ox: number, oy: number): void {
  const body = v.accent ?? v.base;
  const shine = v.accentLight ?? v.light;
  px(ctx, 'ink', ox + 1, oy + 7, 14, 6);
  px(ctx, body, ox + 2, oy + 8, 12, 4);
  // Top face, narrower, catching the light.
  px(ctx, 'ink', ox + 3, oy + 5, 10, 3);
  px(ctx, shine, ox + 4, oy + 6, 8, 2);
  px(ctx, 'bone', ox + 5, oy + 6, 2, 1);
  px(ctx, v.dark, ox + 2, oy + 11, 12, 1);
}

/** Background wall shown behind dug-out and cave tiles underground. */
export function drawBackdropTile(ctx: Ctx2D, ox: number, oy: number): void {
  const rng = createRng('tile/backdrop');
  px(ctx, 'coal', ox, oy, N, N);
  specks(ctx, rng, 'ink', 18, ox, oy);
  specks(ctx, rng, 'deep', 10, ox, oy);
}

/** Crack overlay for a dig stage (1-based). Later stages add to earlier ones. */
export function drawCrackTile(ctx: Ctx2D, stage: number, ox: number, oy: number): void {
  const rng = createRng('tile/cracks');
  const c = N / 2;
  for (let s = 1; s <= stage; s++) {
    const rays = s === 1 ? 2 : 3;
    for (let r = 0; r < rays; r++) {
      let x = c + rng.int(-2, 3);
      let y = c + rng.int(-2, 3);
      const dx = rng.pick([-1, 0, 1]);
      const dy = dx === 0 ? rng.pick([-1, 1]) : rng.pick([-1, 0, 1]);
      const len = 2 + s * 2;
      for (let i = 0; i < len; i++) {
        if (x < 0 || y < 0 || x >= N || y >= N) break;
        px(ctx, 'ink', ox + x, oy + y);
        x += dx + (rng.chance(0.3) ? rng.int(-1, 2) : 0);
        y += dy + (rng.chance(0.3) ? rng.int(-1, 2) : 0);
      }
    }
  }
}
