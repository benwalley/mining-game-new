# Where the build stands

Update this at the end of every slice: what's done, what's next, and the questions to ask
before starting it. The README's Status section has the detail on what each finished slice
built.

## Done

- **Phase 0, Feel:** movement, digging, the mole, feedback, resume.
- **Phase 1, Living rock:** world gen and light (slice 1), water and lava (2), gas (4),
  simulation zones and save hardening (5), heat with warnings only (6). Slice 3, falling sand
  and cave-ins, was built and then removed: nothing in the world falls.

Phase 1's gate: the owner called it good on 2026-11-27 without the phone bench run.

## Phase 2, Hands (slices 1, 2, 4, 5 and 6a–6c done; slice 3 dropped; the UI redesign next, then the phase 2 gate)

Planned slices, in order:

1. **Pack and corner fan (done):** dug material goes into the pack, there's a weight limit, a corner
   fan replaces the hotbar, and blocks can be placed. Decisions are below.
2. **Crafting, chests and torches (done):** a craft mode, the pick (upgrade and sharpen), chests and
   torches. No workbench and no camp yet. Decisions are below.
3. **Ladders (dropped):** see "Decided before slice 4" below.
4. **Fire and melting (done):** tiles burn or melt at their heat limit (N×100°), and heat starts to
   do damage. Torches can be dug back up and dim near the end.
5. **Gear (done):** rocket boots and the heat suit, worn from a gear row.
   The parachute was left for later. Long falls now hurt.
6. **Furnace, kiln and alloys**, split in three (quenching is dropped for now):
   - **6a, the furnace and ingots (done):** see below.
   - **6b, alloys (done):** see below.
   - **6c, the kiln (done):** glass, brick, fired clay and stoneware, for stronger furnace walls
     and suit parts. See below.

### Decided before slice 4 (owner, 2026-11-02)

- **No ladders and no ropes.** The mole already climbs one-wide shafts and clings to any wall
  or ceiling, so they would add little. Vertical movement should come from cooler gear instead:
  **rocket boots and parachutes**, in a later slice (not yet placed in the plan). The ladder
  and rope templates are gone from the design.
- **Burning:** things that burn (fuel above 0: rootwood, coal, glowcap, spore-silk, ember
  crystal) catch fire past their heat limit and spread **very slowly**.
- **Melting:** metals past their heat limit become **molten metal**, a glowing liquid that
  flows and sets back into a block of that metal when it cools.
- **Rock** does nothing at its heat limit in this slice, so lava doesn't eat its walls.
- **Heat damage** starts at 100° and gets worse the hotter it is; touching flame or lava
  hurts a lot. Health still stops at its floor (no dying yet). The warnings come first.
- **Suits wait** for slice 5, the gear slice, with rocket boots and a parachute. The furnace
  slice moves to 6.
- **Torches** can be dug back up (into the pack, keeping the burn time left) and dim over
  the last part of their burn. No flicker.
- **The slice 2 numbers are fine** (recipes, pick dulling, sharpening, torch burn times).

Design sections to read: [02](design/02-core-loop.md) (pack weight sets the trip),
[03](design/03-controls.md) (placing, the corner fan),
[04](design/04-look-sound-ui.md) (UI: pack button, fan, full pack),
[07](design/07-materials.md) (weight), [08](design/08-crafting.md),
[09](design/09-building.md).

### Decided for slice 1 (owner, 2026-11-02)

- **The pack:** every dug tile goes straight into the pack, dirt and stone too. No items lie
  in the world. You can carry any number of kinds; only total weight limits you.
- **Capacity is weight only,** using each material's weight. Past the limit you can still
  dig; the pack bulges and you slow down.
- **No hotbar, and two modes.** The game has **dig** (the world runs) and **build** (the world
  is frozen; tap a tile to place, hold anywhere to start a ghost on the facing tile and drag it; undo lasts one second
  and covers only the last block). The pack button is a window onto an endless strip of modes
  (the pick for dig, the held block for build): a tap slides to the next, and an up or down
  swipe drags the strip behind it; swipe left for the block picker fan. A block can go on any
  on-screen tile the player could reach through open tiles without breaking anything, and may
  push fluid out. The gestures are in [design 03](design/03-controls.md) and the HUD in
  [design 04](design/04-look-sound-ui.md), both under "Decided since". The mode list is
  `src/game/pack/modes.ts`, so a third mode is one entry.
- **Pausing:** build mode, the fan and the full pack all freeze the world. Freezing time to
  build (catching a fall with a platform) is intended, not a bug.
- **The full pack** is a full-screen, scrollable list of everything carried, with weights.
  You rearrange items there, and the fan follows that order. New items go at the end, and
  the game never reorders anything. You can discard a stack or part of one. Inspecting an
  item happens here.
- **Chests and the first camp** move to slice 2.

Starting numbers are in `tuning.json` under `pack` and `placing` (not yet confirmed by the
owner): capacity 200 weight (about 66 dirt or 33 stone); no slowdown up to the limit, then speed
and jump height fall in a straight line to 45% at 1.5× capacity; at 1.5× digging is blocked
until you make room, with a "pack full" thud and buzz.

Save and protocol: the pack and its order are saved (`SAVE_VERSION` 4, old saves start with
an empty pack). `placeTile` and `unplaceTile` (undo, which restores the fluid) are sim
messages (`PROTOCOL_VERSION` 9), and the sim accepts them while paused. The mode isn't saved.

### What slice 1 left out, for the owner's check

- **Not tried on a real phone.** It was checked in the browser pane (real taps and clicks, the
  rest through pointer events and the gesture code) and by tests. Please playtest the swipes,
  the hold and the ghost, and the numbers in `placing` (hold times, mode step, fan radius and
  arc, ghost offset, undo time).
- **The full pack reorders with up and down buttons,** not by dragging. Inspect shows only the
  count and weight; properties come with discovery.
- **No haptics are assumed** (the owner's phone has none): every cue also has a sound or a
  visual. Swiping down from the control button has little room at the bottom of the screen,
  which is fine with two modes since up wraps.
- **Build mode doesn't pan,** so building further means leaving it and walking.
- **Left-handed mirroring** (a Could) isn't built.

### Decided for slice 2 (owner, 2026-11-02)

- **Crafting happens anywhere, but only simple things.** Better things need special places
  found in the world later (creature cities, forges); rocket boots or x-ray vision need
  special equipment. What you can make should make sense for where you are.
- **Craft mode** is a third mode on the control button (dig → build → craft). It opens the
  crafting sheet and freezes time, like build mode.
- **No workbench in this slice.** Craft mode works anywhere for the simple set.
- **Recipes are stumbled on.** You can make anything your place and abilities allow, even
  without knowing it. The sheet has open slots: put materials in, and if they fit a template
  that can be made here, its silhouette and stats appear and you can craft it. Once made, a
  template is remembered and listed by name, and the sheet fills its slots next time. You
  don't start knowing everything. Parts aren't items: you pick a material per slot and craft
  in one step.
- **Slice 2 crafts the pick, the chest and the torch.**
- **The pick:** you always have one; picks don't break. You start with a stone head and wood
  handle, which digs like today (power 3). Digging slowly dulls it, so dig time goes up to a
  limit. In craft mode, **sharpen** costs a little stone and restores it, and **upgrade**
  swaps a part's material (a harder head digs harder rock) using that material, through the
  pick's stat formulas in design 08.
- **Torches** are shaft plus fuel. They light the area through the existing light system and
  burn out after a time set by the fuel.
- **Placing items:** torches and chests are held from the same fan as blocks. In **dig mode**
  a tap on a reachable tile places the held torch or chest. With a block held, a tap in dig
  mode still does nothing; blocks are placed in build mode as before.
- **Chests** have their own weight limit, a few times the pack's (start at 5×). Tap a chest
  in reach in dig mode to open a paused sheet with the pack on one side and the chest on the
  other: tap a stack to move it across, hold to choose an amount, and "store all" moves
  everything but the held item. A chest can be dug only when empty (otherwise it thuds and
  shows a lock); then it goes back into the pack.
- **Crafting uses only the pack,** never chests. Chests just hold things. This overrides the
  design doc's "crafting reads from chests within about 8 tiles".
- **The pack gets bigger:** capacity goes from 200 to 1000 weight.
- **No camp yet.** A new world starts with nothing placed.
- **Slice 1 feedback:** the `placing` numbers are fine, and up and down buttons for
  reordering the full pack are fine.

### What slice 2 built, and choices made for the owner to check

The README's Status section has the detail. Choices made without asking, to overrule freely:

- **Recipes** (`src/data/crafting.json`): a torch is a rootwood shaft plus one fuel (coal,
  rootwood, glowcap, spore-silk or ember crystal) and makes 4; a chest is 6 of rootwood, stone,
  clay, slate, mudstone, copper or iron. Torches of different fuels stack apart ("Torch (coal)").
- **The pick** (`tuning.json` `pick`): power is head hardness − 1, so the stone head digs like
  the old power 3. Speed comes from head plus handle weight, against the starting pick. Wear
  per tile is 0.01 ÷ head toughness (stone: fully dull after 500 tiles), and full dullness
  makes digging 60% slower. Sharpen costs 2 stone; a new head costs 3, a new handle 2, and the
  old part isn't returned. Heads take stone and harder rock, metals and crystals; handles take
  rootwood and metals. Binding (design 08) is left out for now. The dig button's pick turns
  grey with an orange sharpness bar once it's a quarter dull, and a message says to sharpen.
- **Torches** (`tuning.json` `torch`): burn `fuel × 60` s (rootwood 5 min, coal 9 min), light
  level 12, go out in liquid with a fizzle and smoke. Placed in dig or build mode; they hang on
  any solid neighbour and the player can stand in them. They can't be picked up again.
- **Chests** (`tuning.json` `chest`): hold 5000 weight, open within 3 tiles, need a floor.
  Their contents live with the pack on the main thread and save with the player, not in the
  sim, so moving things is instant. The design rule that crafting reads nearby chests is off,
  per the owner.
- **Discovery**: an unknown match shows as a glowing grey silhouette, "Something new…", with
  its stats and cost; making it shows "New recipe: …" and a chime.

Not checked: none of it on a phone. In the browser pane, crafting a chest from clay, placing
it from the fan with a tap, opening it, "store all", and the locked-dig message all worked.
The torch sprite and its light were not seen in the browser (no coal turned up); tests cover
placing and burning out. No flicker animation on torches yet.

### What slice 4 built, and choices made for the owner to check

The README's Status section has the detail. Choices made without asking, to overrule freely:

- **How fire starts and spreads:** a tile with fuel catches when it's past its heat limit **or
  touches** a torch, flame or lava, with a 4% chance each second. Touch counts because lava
  barely conducts: a lava tile only warms its neighbour to about 225°, so wood (300°) beside
  lava would otherwise never light. A coal seam burns along at roughly a tile every 25 s. A
  torch hung on coal will set it alight; a torch isn't a heat source itself (the mole can stand
  in a torch tile, and a hot torch would burn it).
- **Burn times:** `fuel × 15` s (coal about 2 minutes, rootwood about 1.5). Water next to a
  burning tile puts it out; digging a burning tile smothers it and gives you the material.
- **Molten metal** sets the moment its tile is below the melting point, so it drips a tile or
  two out of the heat and hardens there. Less than half a tile of it cools to nothing. It hurts
  like lava (40 hp/s) and glows.
- **Heat damage:** 0.15 hp per second for each degree over 100°: about 9/s at the bottom of
  the Magma belt (160°) and 18/s in The Deep (220°). Those depths are now hostile until suits.
- **Taking a torch back:** a tap in dig mode within 3 tiles. With at least half its burn left
  it comes back as a fresh torch of its fuel; otherwise it's spent and gone. The pack can't
  hold a part-burnt torch, so this rounds instead of keeping the exact time left.
- **Dimming:** a torch's light fades over its last 60 s, whatever its fuel.

Not checked: none of it on a phone, and **not seen in the browser either**: the burning-tile
art (flickering glow and flame tongues), the molten-metal colours and the new sounds were only
type-checked. Tests cover catching, spreading slowly, burning out, dousing, melting and
setting, thin films, rock staying put, heat damage, and taking torches back.

### Decided for slice 5, gear (owner, 2026-11-02)

- **No parachute for now.** The slice is rocket boots and the heat suit.
- **Rocket boots** run on a thrust meter that drains while firing and **refills on the
  ground**. In the air, a **tap** on the screen gives a short burst and **holding** after the
  touch fires at full power, so taps give control and a hold gives height. The drag still
  steers.
- **One air-tool slot.** Boots go in a slot for tools fired by tapping in the air; later
  air tools (a parachute, a glider) would swap into the same slot.
- **Long falls hurt** (health still has its floor). Boots are how you stop a fall.
- **Gear is worn from a gear row** at the top of the full pack.
- **The heat suit** (shell + lining) both **raises the temperature** where heat damage
  starts and **cuts the damage** above it, by material.
- **The slice 4 choices stay** (fire spread, heat damage numbers, torch take-back).

### What slice 5 built, and choices made for the owner to check

The README's Status section has the detail. Choices made without asking, to overrule freely:

- **Recipes** (`src/data/crafting.json`): rocket boots are a casing of 3 metal (copper, tin,
  iron, gold, starsilver) and a core of 2 coal or ember crystal. The heat suit is a shell of 4
  (clay, stone, slate, mudstone, basalt, obsidian, elderstone, copper, iron) and a lining of 2
  (spore-silk, rootwood, glowcap, clay). So a fresh player can make boots from copper and coal,
  and a suit from stone and rootwood, near the top. Both are discovered like the others.
- **Boots numbers** (`tuning.json` `boots`): thrust = 80 + core fuel × 4 − casing weight × 3,
  against gravity 50. Seconds of thrust = casing toughness × 0.3. Copper and coal: thrust 98
  and 1.5 s; iron lasts 2.1 s but is weaker; starsilver and ember crystal is the best. A tap fires
  for 0.15 s, the first touch cancels 60% of the fall speed (one tap nearly stops a full-speed
  fall), the climb is capped at 10 tiles/s, and the meter refills in 0.6 s. A full hold
  takes copper boots about 14 tiles up.
- **Where boots fire:** any finger landing in the air, in dig mode only, including a second
  finger while the first steers. That touch is never also a tap (no torch pick-ups by
  accident) or a long press. The meter refills on the ground and also while clinging to a wall
  or climbing a shaft. Opening the fan or stopping time cuts the boots.
- **Suit numbers** (`suit`): the shell raises where heat starts to hurt by (heat limit − 5) ×
  20°: clay, stone and slate 160°, basalt 180°, obsidian and elderstone 200°, iron 140°, copper
  100°. The lining cuts heat and hot-fluid damage (lava, flame, molten metal) by 80% × (1 −
  (conductivity − 1) / 5): spore-silk 80%, rootwood and glowcap 64%, clay 48%. Spore gas isn't
  cut. The sweat, haze and crackle warnings move up with the suit.
- **Falls** (`player.fallSafeSpeed`, `vitals.fallSafeTiles`, `fallDamagePerTile`): a fall
  counts from the last moment the mole was held up or moving slower than 8 tiles/s. Past 5
  tiles, each tile costs 7 hp (a 10-tile drop costs about 30). Landing in water, grabbing a
  wall or a burst of the boots resets it. A hard landing makes a heavy thump and a dust burst,
  and the red flash.
- **Gear in the pack:** worn gear weighs nothing; in the pack it weighs 5 (boots) or 8 (suit).
  Gear is never the held block. Tapping it in the fan wears it.
- **Looks:** boots are chunky blocks over the claws in the casing's colour with two flame jets
  while firing; the suit is an apron and shoulder pad in the shell's colour with a stripe of
  the lining. A thrust bar sits to the left of the mole while it isn't full, gold while firing,
  blinking red when empty.
- **No keyboard key** for the boots yet; on desktop a mouse click in the air fires them.

Checked in the browser pane (test world): crafting both from a fresh pack through the craft
sheet ("Thrust 98 · 1.5 s" and "Safe to 160° · 64% less burn" on the silhouettes), wearing them
from the pack sheet, gear surviving a reload, a jump then a held touch climbing about 9 tiles at
the cap with the meter half used, the drop back costing 22 hp, the meter refilling on landing,
and the flame and exhaust art mid-boost. Not checked: none of it on a phone, so not how a thumb
tap in the air feels, or the roar and other new sounds (no audio in the pane).

### Decided for slice 6 (owner, 2026-11-27)

- **Building with blocks is minor.** You can still place blocks, but the game isn't about
  building like Minecraft. The player makes whole things, or trades for them.
- **Furnaces are made from materials that set the heat they can take.** Stone and mortar can
  melt copper; hotter metals need better walls. **Size is flexible:** 1×1 by default, and late
  in the game a big one (say 5×10) for huge pieces. Keep the code open to that.
- **Ingots are needed for metal.** Dug metal is ore; the furnace smelts it into ingots, and
  metal parts take ingots.
- **Cooking is real time and short,** and there are ways to speed it up.
- **A furnace holds its heat up to a point.** Past it, it heats the world; far past it, it
  breaks, and you need a better furnace.
- **Alloys:** smelting joins ingots into new metals that might be strong, weak or brittle.
  The result is the weighted average plus a twist from the world seed, with "basically
  unending possibilities" and a percentage mix the player sets with sliders.
- **The kiln** makes glass, brick, fired clay and more, to trade or for later fabrication.
  Kiln mixes at set ratios could make stronger furnaces.
- **Later:** pipe molten metal from one furnace to another with the right tools.
- **No quenching for now.**

### What slice 6a built, and choices made for the owner to check

The README's Status section has the detail and the formulas. Choices made without asking, to
overrule freely:

- **The split:** slice 6 became 6a (furnace and ingots), 6b (alloys) and 6c (kiln), each
  with an owner check.
- **The recipe:** a furnace is 6 wall stone (stone, slate, mudstone, basalt, obsidian,
  elderstone or quartz) and 2 clay mortar. Its safe limit is the parts' heat limits averaged
  by count: stone and clay hold 800° (tin, gold, copper and iron), obsidian and clay 950°
  (starsilver too). Clay mortar caps every furnace until the kiln makes better mortar.
- **Clay is no longer a heat-suit lining,** because stone and clay would otherwise make a
  suit, never a furnace. A test now catches any recipe hiding another.
- **The fire:** heat comes from the fuel (110° per fuel point at full air: rootwood up to
  about 550°, coal about 1000°, ember crystal 1100°) and the **Air** slider (half the heat at
  0%, all of it at 100%; more air also burns fuel faster). Lava or molten metal touching it
  adds up to 150° a side, even with no fuel. It warms over about 5 s.
- **Speeding it up:** hotter runs faster: one ingot takes 12 s at the melting point, and
  each 100° over that adds another 12 s worth of speed. Copper on coal at 60% air: the first
  ingot about 12 s after lighting, then about 3.5 s each. So the speed-ups are more air,
  hotter fuel, lava beside it, and better walls that let you run hotter without cracking.
- **Too hot:** past its limit the furnace strains (the bar fills in about 12 s at full air
  on coal in stone walls), leaks heat that warms the tiles around it (the mole beside it gets
  hot), and its bricks glow red. A warning toast and a groan come at a quarter strain. At full
  strain it cracks: the tile opens, the ore or ingots inside spill as one tile of molten
  metal (which sets into a lump you can dig back), and the fuel is lost.
- **The panel doesn't stop time,** unlike the chest, so you can watch the fire climb and
  pump the air live. It closes if you walk more than 5 tiles away.
- **Loading:** a tap loads the whole stack (up to 20 ore and 20 fuel), and tapping a slot
  takes it back. One kind of ore and one of fuel at a time, up to 40 ingots out.
- **Furnaces cook while you're away** (they run on the main thread with the pack, like
  chests), but not while the game is closed.
- **Old saves:** raw copper and iron already in a pack stay as ore. Picks and boots already
  made from metal keep working.

Checked in a headless phone-sized browser (test world): crafting a furnace from stone and
clay through the craft sheet ("Holds 800° · Smelts tin, gold, copper, iron"), placing it with
a tap, opening it, loading copper ore and coal, the temperature climbing to the first ingot,
taking ingots, pushing to 100% air until it strained and cracked with the toast, pulling the
coal back out, and the boots recipe matching copper ingots. Tests cover the furnace model,
the store, digging a furnace back up, the sim holding a tile hot, and the recipe changes.
**Not checked:** none of it on a phone; the new sounds (no audio in headless); the furnace's
light underground (it was tried on the surface in daylight); a crack's molten spill setting.

### Decided for slice 6b, alloys (owner, 2026-11-28)

- **Any number of metals can go into a mix,** but past 2 or 3 it's much harder to land on one
  that works, as in real life. The mix is set with **sliders that sum to 100%**.
- **An alloy is made in one furnace** loaded with several ingot kinds, run hot enough for
  the hottest metal's melting point.
- **The twists aren't settled yet.** They'll move properties like strength, weight and
  conductivity; the full list is still open.
- **Players can name an alloy and save its recipe if they choose.** Nothing is saved
  automatically.

- **Twists (owner agreed 2026-11-28):** start from the properties materials already have
  (strength/hardness, toughness, weight, conductivity, heat limit). The world seed nudges each
  property for each combination of metals, and each combination has a hidden best ratio
  where its twist is strongest, fading away from it. More kinds of twist can be added later as data.
- **Why more metals is harder (owner agreed 2026-11-28):** with 2 metals the best ratio is
  easy to find. Each extra metal narrows it, and a mix that misses comes out brittle (low
  toughness). Mixes of 4 or 5 metals are usually junk, occasionally great.

### What slice 6b built, and choices made for the owner to check

The README's Status section has the detail and the formulas. Choices made without asking, to
overrule freely:

- **Loading:** ingots go in the crucible (never alongside ore), up to 20. A new metal resets
  the mix to an even split. A metal slid to 0% stays loaded but isn't used.
- **The heat:** a mix casts once it passes the hottest metal's melting point, at the same
  speed rule as smelting. Copper and tin at 55% air on coal: about 3.4 s an ingot.
- **No preview of the twist.** Before casting, the sheet shows the mix in base metals and the
  heat it needs, not the result, so finding a sweet spot means casting and reading the card.
  Once cast, an alloy's stats show on its ingots in the pack.
- **The result card** shows the quality (superb, good, ordinary, brittle) and each property
  against the plain average. That's a hot-and-cold hint for hunting the sweet spot.
- **Numbers:** the sweet spot for two metals is about ±10% wide; three metals about ±6%; each
  extra metal narrows it more. Missing it with three or more costs up to 80% toughness. Seven
  pushes in ten go the useful way. Mixes of five metals at even shares come out brittle
  almost every time.
- **Saving:** the result card has a name field; Save names the alloy (its ingots take the
  name) and keeps the mix as a recipe chip on every furnace. A chip works when the crucible
  holds plain ingots of each metal in it. Nothing is saved without a name.
- **Alloys anywhere metal goes:** boots casings, suit shells, chests and pick parts all take
  alloy ingots. An alloy ingot put back in the furnace counts as its metals, so alloys can be
  mixed again.
- **Each distinct mix is its own alloy** (whole percents). A world holds 512; when that fills,
  an alloy nothing holds and no recipe names is reused.
- **A crack** spills an alloy as its main metal.
- **The camera** rides up while a furnace is open, so the fire stays visible above the panel.

Checked in a headless phone-sized browser (fresh test world): placing a furnace, loading
copper and tin ingots and coal, the mix starting at 50/50, sliding to 70/30, casting
"Copper-tin 70/30" ingots, the result card, typing a name (letters like W, A, S, D now go into
the field instead of moving the mole), saving it, and the mix then showing as that recipe.
Tests cover the twist, sweet-spot narrowing, brittleness, the alloy book (reuse, naming,
saving, saves), the slider maths, casting in the furnace, and alloys in recipes and the pick.
**Not checked:** none of it on a phone; the new sounds; how hard sweet spots are to find in
practice.

**Test world (owner, 2026-11-28):** a fresh test world starts with a starter pack
(`starterPack` in `test-world.json`): 12 stone, 4 clay, 12 coal, 6 rootwood, ore of copper,
tin, gold and iron, 10 copper and 10 tin ingots, 5 gold and 5 iron ingots, and a stone
furnace. It's only given once, to a new player; reloading keeps whatever the pack holds.

### Decided for slice 6c, the kiln (owner, 2026-11-28)

- **Like the furnace, there are no set recipes:** what goes in, and at what mix, sets what
  comes out and how good it is.
- **The kiln is its own station,** crafted and placed like the furnace.
- **The mix sets the kind:** clay, sand, quartz and stones go in on sliders that sum to 100%.
  Mostly sand or quartz fires to glass, clay with lots of stone to brick, and so on; the rest
  of the mix moves the stats. Like alloys, each blend has a hidden seeded sweet spot, and a
  mix can be named and saved.
- **What kiln goods are for now:** better furnace walls and mortar, gear parts, and better
  kilns. Not placeable blocks (yet). Trade waits for creatures.
- **Heat works as in the furnace:** fuel, the air slider, a bonus from lava beside it, and
  the same strain and crack rules.

### What slice 6c built, and choices made for the owner to check

The README's Status section has the detail. Choices made without asking, to overrule freely:

- **The recipe:** a kiln is a furnace's 6 walls and 2 mortar on a floor of 2 sand. The sand
  keeps the two recipes apart in the three craft slots. Its heat limit comes from the walls and
  mortar, as a furnace's does: stone and clay hold 800°.
- **What goes in:** clay, sand, quartz, and the wall stones (stone, slate, mudstone, basalt,
  obsidian, elderstone), up to 20, one slider each. Each has a role: clay binds, sand and quartz
  melt into glass, stone is filler ("grog").
- **The kinds, first match wins:** **glass** if sand and quartz are 60% or more; **stoneware**
  if clay is 30%+ and sand or quartz 20%+; **brick** if stone is 30%+; otherwise **fired clay**.
  A mix with under 25% clay, sand and quartz together won't hold together and doesn't fire (the
  sheet says so in red). One mineral alone fires fine (pure clay, pure sand).
- **The heat:** a mix fires at its minerals' firing heats averaged by share: clay 550°,
  mudstone 600°, stone and slate 650°, sand 700°, obsidian 750°, basalt 800°, quartz 900°,
  elderstone 1000°. A stone-and-clay kiln can fire clay, sand and most stone mixes on coal at
  half air (about 4 s a piece for clay). Quartz and elderstone want a kiln with better walls.
- **What firing does:** a ware starts from its minerals' average, then fired clay gains 2
  strength, 1 toughness and 150° of heat; brick 2, 1 and 250°; stoneware 3, 2 and 200°. Glass
  gains 2 strength but loses half its toughness and conductivity, so it insulates. Then the
  seeded twist applies, with the same numbers as alloys but its own seed.
- **What wares are for:** fired clay, brick and stoneware ("ceramic") are furnace and kiln
  walls and mortar, and heat-suit shells; glass is a suit lining. So a furnace of clay-basalt
  brick with fired-clay mortar holds about 1050° before its twist, past coal at full air, where stone and clay
  hold 800° and obsidian 950°. Wares don't go in the pick, chests or boots yet.
- **Names:** "Clay-basalt brick 60/40", "Sand glass", "Fired clay". Naming and saving a mix
  works as for alloys, with kiln mixes kept apart from alloy mixes.
- **A crack** loses whatever was inside; minerals don't spill as molten metal.
- **Sounds:** a mix of two or more minerals rings the alloy chime or clack by quality; one
  mineral clinks like smelting. No new sounds.
- **Test world:** the starter pack now also has 20 stone, 16 clay, 12 sand, 6 quartz, 6 basalt
  and a stone kiln. An existing test world keeps its pack, so use **reset** in the debug overlay
  to get them.

**Found while checking, not changed:** with two ingredients, the hidden best ratio lands near
an even split far more often than chance would: across 2000 seeds, 50/50 is "superb" 42% of
the time and at least "good" 65%. Every new mix starts at 50/50, so the first try often lands
the sweet spot. This comes from how slice 6b draws the best ratio, and alloys have it too.
Spreading the ratios out would make sweet spots worth hunting, but it would also change alloys
already made in saved worlds. **Owner to decide.**

Checked in a headless phone-sized browser (fresh test world), going through the real taps:
holding the kiln from the full pack, placing it beside the mole, opening it, loading clay and
coal (fired clay at about 4 s a piece, 950° against raw clay's 800°), taking the wares,
loading basalt (the sheet said "fires to brick · needs 675°" and fired clay-basalt brick), then
sand and clay (stoneware), and the result cards. The kiln, furnace and every ware icon were
looked at enlarged. Tests cover the kinds and the binder rule, firing heat, ware stats, the
seeded twist, names, the ware book and saves, a kiln firing one mineral, a kiln refusing ore
and a loose mix, the kiln recipe and its craft line, brick furnaces holding more heat, and
ceramic and glass suits. **Not checked:** none of it on a phone; sounds (no audio in
headless); a brick furnace or a ceramic suit built in the browser (tests only); a kiln
straining and cracking; how the kiln looks lit at night underground.

## Next: the UI redesign (UI-1 to UI-4)

The owner reviewed the UI on 2026-11-28 and approved a mockup. Build it before the phase 2
gate, one slice per session with an owner check: **UI-1** the pixel UI kit and the full-screen
furnace and kiln station, **UI-2** station badges in the world, collecting and the result card,
**UI-3** craft with hints, **UI-4** the pack, chest, fan and pack button. **Start with UI-1.**

Everything a session needs is in [`ui-redesign.md`](ui-redesign.md): the decisions, the kit's
tokens, each slice's layout, rules, tests and checks, and what not to change. The mockup's
source is in [`ui-mockup/`](ui-mockup/README.md).

The main changes to earlier decisions:

- **Stations freeze the world.** A furnace or kiln opens full screen with time stopped, and
  its job runs only after you close it. This replaces slice 6a's "the panel doesn't stop time"
  and the camera lift.
- **Loading is by amount.** Tapping adds an item, and sliders set the amounts; a tap no longer
  loads a whole stack.
- **Mixes use 1% steps** with − and + buttons.

Related: the even-split sweet spot below matters more once mixes are this easy to set. Ask
about it at the start of UI-1.

## After that: the phase 2 gate

All of phase 2's slices are built. The owner plays it through, and phase 3 (Neighbors: one
species, bonds, rescue) starts only when the owner calls phase 2 good.

### Questions to ask before phase 3

- **The even-split sweet spot** above: spread the best ratios out, for alloys and the kiln?
- **Kiln wares beyond this slice:** placeable glass and brick blocks, wares in the pick, chests
  or boots, and trade once creatures arrive.
- **Phase 3's first species:** which one, where it lives, and what the first bond is.
