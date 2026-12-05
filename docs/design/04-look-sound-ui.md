## 4. Look, sound and UI

The look is simple pixel art, and light is the main visual effect. The world should feel cozy and curious near the surface, full of awe in big caverns, and tense when it is deep and hot.

### Visual style

- **Tiles:** 16×16 px source art, drawn at a whole-number scale for crisp pixels. Each material has a distinct color _and_ texture pattern, so it reads for colorblind players too.
- **Palette:** a limited palette (about 32 colors) shared by everything, so the world looks cohesive with little art.
- **Light:** underground is dark by default. Torches, lanterns, lava and glowing materials light the area around them, spreading tile by tile. Darkness is a gameplay mechanic, not just mood.
- **Player:** small (1 tile wide, 2 tall) with a simple, readable silhouette. A lantern glow follows them.
- **Creatures:** each species has a distinct silhouette and color family. Individuals vary through palette swaps and one accessory (a hat, a scarf, a tool) so friends are recognizable.
- **Animation:** few frames, lots of personality. Squash on landing, a little bounce on walking, idle fidgets. Creatures emote with small icon bubbles.
- **Hazard readability:** heat shimmers, gas is a faint drifting haze, unstable ceilings drop dust and show cracks. A player should be able to read danger without any UI.

### Camera

- **Portrait orientation by default**, since the game is about going down. Landscape should work but isn't a priority.
- Smooth follow with slight look-ahead in the movement direction. When the player stops, the camera settles to center.
- Zoom out a little in large caverns so their scale lands; zoom back in tight tunnels.

### UI

The HUD shows almost nothing. State is communicated through the world and screen effects.

| Information           | How it's shown                                                                                        |
| --------------------- | ----------------------------------------------------------------------------------------------------- |
| Health                | No bar. A red vignette that grows as health drops; gone when healthy.                                 |
| Heat, cold, bad air   | Screen tint (orange, blue, green-gray) and character animation (sweating, shivering, coughing).       |
| Pack fullness         | A small pack icon that fills; it bulges and the character slows when full.                            |
| Hotbar                | 5 slots along the bottom edge.                                                                        |
| Backpack and crafting | A sheet that slides up from the bottom when the pack icon is tapped. Gameplay pauses while it's open. |
| Journal               | A book icon; opens the codex, bestiary, people, map and ambitions.                                    |

No numbers appear in the HUD. Numbers are fine inside the crafting sheet and journal, where players compare items.

> **Decided since (owner, 2026-11-02):** the hotbar is replaced by a single pack button in
> the bottom-right corner (gestures in section 3). The button is a round window onto an
> endless vertical strip of modes: it shows the pick in dig mode and the held block in build
> mode, and swiping up or down slides the strip behind it, following the finger. A ring around
> it fills with pack weight, with no numbers; it swells and changes colour when overloaded. Its
> border shows the mode: white for dig, blue for build. A small tag at
> the bottom left says "Build" while building, and a faint blue tint marks the tiles a block
> can go on. After a placement, an undo chip with a 1-second ring appears beside the button.
> The block picker is a dark quarter-circle track that sweeps open around the button, with
> round beads carrying each block's tile sliding inside it; the held block glows, and the name
> of the block under the finger (or the held one) sits in the curve. Build mode greys the world
> behind a spreading ring, leaving the player in colour. The picker fan and the full pack pause
> the game, and so does build mode. The full pack is a
> full-screen, scrollable list where the player rearranges and discards items, and inspects
> them.
>
> **Decided since (owner, 2026-11-02):** the full pack opens with a **gear row**: an Air slot
> (rocket boots) and a Body slot (heat suit). Gear in the list has a Wear button instead of
> Hold, tapping a worn slot takes it off, and tapping gear in the fan wears it.
>
> **Decided since (owner, 2026-11-28):** the menus get a **pixel-framed** look: chunky beveled
> panels, a warm stone palette, a pixel font for titles and numbers, and named item tiles. The
> full pack becomes a grid with tabs (All, Blocks, Ore, Metal, Wares, Stations) and one detail
> bar for the selected item, and dropping asks how many first. Not built yet; the plan and
> mockup are in [`docs/ui-redesign.md`](../ui-redesign.md).

### Talking to creatures

Creatures speak in **picture icons** at first: an item they want, a heart for gratitude, a warning symbol, a location pin. As bonds grow, the player learns words of that species' language and short text phrases start to appear (Could). This makes communication itself a form of progress.

### Audio

- **Ambience by depth:** dripping water and soft wind near the top; deep rumbles and hiss further down. Each layer has its own bed.
- **Material sounds:** every material has its own dig and break sound. Experienced players should be able to tell ore from stone by ear.
- **Danger cues:** a creak before a cave-in, a hiss before gas, a crackle near extreme heat. These always come at least 2 seconds before the danger hits.
- **Creatures:** each species has its own voice of chirps, hums or clicks.
- **Music:** sparse. Quiet most of the time, with short swells at discoveries, first contact and rescues.
