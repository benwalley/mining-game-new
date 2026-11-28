import type { GearSlotKind } from '@/content/materials';
import type { PickPart } from '@/game/craft/Pick';
import type { Point } from '@/game/pack/fanLayout';
import type { Mode } from '@/game/pack/modes';

/** What the pack UI asks of the game. Points are viewport CSS pixels. */
export interface PackActions {
  /** Where the pack button's center is, for laying out the fan. */
  setButton(center: Point): void;
  /** False if the touch isn't for the button or fan. */
  down(p: Point): boolean;
  move(p: Point): void;
  up(): void;
  cancel(): void;
  /** Call while a finger is down, to catch holds. */
  tick(): void;
  /** Takes back the last block placed. */
  undo(): void;
  closeSheet(): void;
  select(numId: number): void;
  moveItem(from: number, to: number): void;
  discard(numId: number, count: number): void;
  /** Put on gear from the pack, or take it off back into the pack. */
  wear(key: number): void;
  takeOff(slot: GearSlotKind): void;
  setMode(mode: Mode): void;
  closeChest(): void;
  /** Moves up to `n` of a stack between the pack and the open chest. */
  stow(key: number, n: number, into: 'chest' | 'pack'): void;
  /** Everything but the held item goes in the chest. */
  stowAll(): void;
  closeFurnace(): void;
  /** Puts as much of a pack stack as fits into the open furnace. */
  furnaceLoad(key: number): void;
  /** Takes a stack back out of the open furnace into the pack. */
  furnaceUnload(slot: 'ore' | 'fuel' | 'metals' | 'out', key: number): void;
  /** Slides one metal's share of the mix (whole percent); the others make room. */
  furnaceShare(key: number, pct: number): void;
  /** Sets the mix from a saved recipe. */
  furnaceRecipe(name: string): void;
  /** Names an alloy and saves its mix; or forgets a saved mix. */
  nameAlloy(alloy: number, name: string): void;
  forgetRecipe(name: string): void;
  /** How hard the air is pushed, 0–1. */
  furnaceDraft(draft: number): void;
  /** Craft mode: put a pack material in the first empty slot, or empty a slot. */
  craftPut(key: number): void;
  craftClearSlot(index: number): void;
  /** Fill the slots the way a known recipe was made last. */
  craftFill(template: string): void;
  craftMake(): void;
  sharpen(): void;
  upgrade(part: PickPart, material: number): void;
}
