# UI redesign: the plan

The owner approved this on 2026-11-28 after a UI review and a mockup. It comes **before the
phase 2 gate**. Build it as four slices, **UI-1 to UI-4**, each with an owner check, in order.
Don't start the next slice until the owner says so.

- **Mockup:** https://claude.ai/artifact/8pEZiCx4kvEn9KJtQAPbXb (live and clickable; read it with
  the Artifact tool's `read` action). A copy of its source is in [`ui-mockup/`](ui-mockup/README.md),
  with screenshots of the old UI in `ui-mockup/before/`.
- **Why:** the old sheets were text-heavy (11–13 px monospace), each laid out differently, and
  hard to use with a thumb. The furnace mixed up its order, its pack strip got cut off, and a
  tap loaded a whole stack. Craft materials were unnamed grey squares. Pack rows had five
  buttons each, with a one-tap "All" discard.

## How to start a session on this

1. Read `docs/status.md` to find which UI slice is next, then this file. Don't read the whole
   design doc.
2. Open the matching mockup board: the file in `docs/ui-mockup/`, or the live canvas.
3. Ask the slice's open questions below, if any, before building.
4. Say whether the slice is routine enough for Sonnet. UI-1 is not, because it changes the
   furnace's rules. UI-3 and UI-4 mostly are.

## Decisions (owner, 2026-11-28)

- **Look: pixel-framed.** Chunky 2 px dark borders with a bevel and notched corners, a warm
  stone palette, a pixel font for titles, numbers and buttons, a plain font for body text, and
  bigger item tiles with names.
- **Stations are a full-screen screen that freezes the world.** Smelting and firing don't run
  while it's open; they start only when you close it. While it's open the fire may warm up to
  its target without burning fuel. You can always close it, even if the job can't run
  (too cool, no fuel); the button then just says "Close".
- **Loading:** tapping a pack item adds it to the station's list. You set amounts with sliders,
  never by loading a whole stack.
- **Mixes use 1% steps** (alloys and kiln mixes), and the shares always sum to 100.
- **Craft discovery keeps the blind slots, and adds hints** for things you could make here but
  haven't found yet. Known recipes become a proper list.
- **Pack tabs:** All, Blocks, Ore, Metal, Wares, Stations, for now.

## The UI kit (UI-1 builds it; every later slice uses it)

Copy the tokens from `ui-mockup/ui.css` into `src/styles.css` as custom properties and classes,
and remove the old sheet styles each slice replaces.

- **Palette:** background `#17120f`, header and footer `#1d1613`, panel `#241c17`, inset
  `#120d0b`, outline `#0b0807`, bevel light `#4a3b30`. Text `#f3e9da`, secondary `#c4b39c`,
  tertiary `#9a8a77`. Furnace accent (fire) `#ff8a2a`, kiln accent (glaze) `#4fc1ae`, gold for
  counts and "melts at" `#f2c14e`, danger `#ff6b4a`, air and "better" `#7cc4ff`, OK `#9fdc7c`,
  worse `#ff8f73`. Better and worse are blue and orange, which tell apart by lightness too.
- **Fonts:** Pixelify Sans for titles, numbers, labels and buttons; Rubik for body text.
  **Bundle both as woff2 files** (both are under the SIL Open Font License; ship the licence
  text). The game runs fully offline, so it can't load them from Google Fonts like the mockup
  does.
- **Pieces:**
  - `.pf`: a panel with a bevel and notched corners.
  - `.inset`: a sunken well.
  - `.pbtn`: a raised button that presses down 2 px. The variants are `fire`, `glaze` and
    `ghost`.
  - `.tile`: a pack tile with an icon, its name and a gold count.
  - `.pxr`: a chunky range slider whose fill is its background.
  - `.chip` and `.lbl`: small tags and uppercase labels.
  - Icons are drawn at 32 px with `image-rendering: pixelated`.
- **Touch:** every target is at least 44 px, except the × to remove an item (36 px, away from
  the slider). A slider is always paired with − and + buttons where single steps matter,
  because at phone width 1% is about 2 px of travel.
- **Motion:** pixel-stepped animations (`steps()`): the fire's glow flickers and a finished
  badge bobs. There are no haptics, so every cue also needs a sound or a visual.

## UI-1: the kit and the station screen (furnace and kiln)

Board: `Main.dc.html` (the kiln is the same component with `station="kiln"`).

**Layout, top to bottom:**

- **Header:** the station's icon, its name, "World paused. Nothing burns until you close.",
  and a close ×.
- **"Ready from last time" tray** (only when there's output): the output's icon and count,
  and **Take all**.
- **Fire card:**
  - The station sprite large in a firebox, glowing by the target heat, beside "Fire will
    reach 782°" and a verdict chip.
  - The gauge, with **"melts 500°" above the bar and "walls crack 800°" below it**, so the
    labels can't collide. The zone past the walls is hatched red.
  - **Air:** a big slider with its % and the line "More air: hotter and faster, but fuel
    burns quicker."
- **Crucible card** (or **Mix** in the kiln):
  - With two or more inputs, a stacked bar of the shares, and a row per input: icon, name,
    "uses 14 of 16", its share in big numbers, × to take it out, and **− slider +**
    (1% steps).
  - With one input, just the row without a share.
  - Saved mixes as chips; one is disabled unless its metals are all in.
  - The kiln also shows a 2×2 map of the four kinds (Glass, Stoneware, Brick, Fired clay) with
    their rules, and lights the one the mix fires to.
  - **Make:** the output's icon and name, a big count, and **− slider +** from 1 up to the most
    possible, with the reason for the limit ("Limited by tin: you have 10.", "Up to 20 at a
    time.").
- **Fuel card:** icon, name, an amount slider, ×, and "each burns 17 s · lasts 1 m 43 s".
- **From your pack:** what this station takes, as 4-column tiles grouped by kind (Fuel / Ore /
  Ingots; for the kiln, Fuel / Clay and glass / Stone). A tile already in use is outlined in
  gold. A message chip above the tiles explains a refused tap ("One kind of ore at a time.",
  "Ore and ingots don't mix. Take the ingots out first.").
- **Footer:**
  - The **plan line**, coloured by verdict. For example: "Takes about 1 m 8 s for 20. Fuel
    lasts 1 m 43 s. Close to start."; "Fuel runs out after about 17 of 20. Add 1 more coal.";
    "Too cool: it needs 700° and the fire reaches 627°. More air, or a hotter fuel."; "Past
    800° the walls strain…"; "Won't hold together: needs at least 25% clay, sand or quartz."
  - The big button: **Fire it up** when the job can run, otherwise **Close**.

**Rules:**

- **Opening pauses the world**, like the chest. Furnaces already step only when not paused
  (`Game.ts`: `furnaceCtl.update(dt, !packCtl.isPaused && !hidden)`), so the open station must
  count as paused. While it's open, the open station's temperature may ease toward its target
  without using fuel. Nothing smelts, casts, fires or strains. On close, the real fire takes
  over from that temperature.
- **Remove what full screen makes pointless:** the camera lift (`furnace.cameraLiftScreens`)
  and closing when the player walks away. Opening still needs the player within
  `openRangeTiles`.
- **Adding:**
  - **Ore:** one kind, and never alongside ingots. Make is set to as many as fit.
  - **Ingots and kiln minerals:** a new kind resets the mix to an even split, as today.
    Tapping something already in does nothing except show a message.
  - **Fuel:** one kind. Adding it sizes the amount to the job:
    `ceil(jobSeconds / secondsPerFuel) + 1`, capped by what you have and `fuelCapacity`. The
    message says "Sized to the job: 7 coal". Tapping the same fuel again adds one; a different
    fuel swaps.
- **Mix and amount are separate:**
  - **The mix:** shares are whole percents. Moving one share makes the others give way in
    proportion (`setShare` in `mix.ts` already does this).
  - **Make:** a run of N pieces needs `ceil(N × share / 100)` of each input. The station keeps
    exactly that loaded, moving items between pack and station as the sliders change. Max N
    is the largest N where every input is covered and the total fits `oreCapacity` (20).
  - The sim already casts by share with fractions held molten, so the casting maths doesn't
    change.
- **The numbers on screen come from the furnace model, not separate formulas:**
  - Target heat: ambient + fuel × `heatPerFuel` × (`lowDraftHeat` + (1 − `lowDraftHeat`) × air).
  - Seconds per piece: `smeltSeconds` / (1 + (T − melt) / `degreesPerSpeedup`).
  - Each fuel lasts fuel × `burnSecondsPerFuel` / (0.5 + air).
  - The job takes N × seconds per piece + `heatSeconds`.

  Put the plan maths in a pure, tested module (for example `src/game/furnace/plan.ts`).

- **Saves:** if the station now persists a planned count (Make), bump `SAVE_VERSION` and add a
  migration that sets it from what's loaded. Bump `PROTOCOL_VERSION` only if sim messages
  change.
- **Replaces:** `src/ui/pack/FurnaceSheet.tsx` and its styles, `LastCast` included (the result
  card moves to UI-2). This also fixes three bugs from the review: the kiln's "fires" and
  "walls" labels overlapping, the mix line running off the edge, and a tap loading a whole
  stack or silently stopping at the 20 cap.

**Tests:** the plan module covers the verdicts (empty, one metal, too cool, too hot, fuel
short, won't hold, OK), the fuel sizing, max Make and what limits it, 1% share steps summing to
100, and an even reset when a kind is added. The station covers opening (it pauses), warming
up without using fuel, nothing cooking while open, and the job starting on close.

**Check:** go through a fresh test world with real taps: place a furnace, open it, add copper
ore and coal, close, and watch it run. Then do an alloy at 1% steps and a kiln mix. Take two
screenshots at most. Real-phone feel is the owner's check.

## UI-2: back in the world: badges, collecting, the result card

Boards: `World.dc.html`, `Result.dc.html`.

- **A badge over each station** that has a job, drawn by the renderer (or as a UI overlay that
  tracks the station's screen position):
  - **Running:** a small panel with a progress ring around the output's icon, the current heat
    and "6 / 20".
  - **Finished:** an accent-coloured button with the output's icon and "×20 TAP", bobbing in
    steps.
  - **Placement:** a short leader line points from the badge to its station. Neighbouring
    badges lean apart so they don't overlap; the mockup shows a kiln and a furnace side by
    side.
- **Tapping a finished badge collects everything into the pack**, without opening the station.
  It works only within the station's `openRangeTiles`, like opening; from further away the tap
  falls through to the world. A tap on the station itself still opens it.
- **When a job finishes,** a banner at the top shows the station's icon, "Furnace finished"
  and "20 copper-tin 50/50", with the existing chime.
- **The result card for a new alloy or kiln mix** (one not made before) appears on collect,
  over the dimmed world:
  - The icon large, the name, and "20 ingots · Copper 50 · Tin 50".
  - A 4-step quality strip (Brittle, Ordinary, Good, Superb) with the current one lit, and a
    hint line.
  - Each stat as a bar with a white tick at the plain average, its change in blue (better) or
    orange (worse), and the line "White tick: the plain average. Blue is better, orange is
    worse."
  - A name field with **Save**, which keeps the mix as it does today, and a big **Into the
    pack** button.
  - Mixes made before go straight into the pack, with a short "+20 …" message.
- **Tests:** badge state from a furnace (running, finished, none); collect-in-range rules; the
  card shows once per new mix.

## UI-3: craft

Board: `Craft.dc.html`. It replaces `CraftSheet.tsx`.

**Order, top to bottom:**

- **The header.**
- **The bench:** three 64 px slots, an arrow and a 76 px result.
  - A known match shows its name and yield, its stats and "Uses 6 stone (20), 2 clay (16)",
    with a **Make** button.
  - An unknown match shows a silhouette glowing gold and "Something new…", and the button says
    **Try it**.
  - No match says "Nothing comes of that. The hints below might help."
- **"Could make here":** one card per template that can be made here and isn't known yet. Each
  has a silhouette, "Something to wear" or "Something to place", a clue, and a **"Have it"**
  chip when the pack holds enough for some valid fill.
- **Known:** one row per known recipe with its icon, name, cost ("6 stone + 2 clay") and
  yield. A row is dimmed when you can't afford it, and a tap fills the bench.
- **Your materials:** named tiles in groups: Stone and earth, Wood and fuel, Metal, Ore, plus
  Wares once they're craft inputs. A tile on the bench is outlined in gold; tapping it again
  takes it off.
- **The pick in one row:** its glyph, name, "Power 3 · Speed 100%", a sharpness bar and
  **Sharpen**. Changing the head or handle opens from that row (the part options as today).

**Clues are data:** add a `hint` (clue text) and a `kind` ("wear" or "place") to each template
in `crafting.json`. The mockup's clues are:

- Rocket boots: "Something metal, and something that burns hot."
- Heat suit: "A hard shell, and something soft to line it."
- Kiln: "Like a furnace, but standing on sand."

The torch, chest and furnace need clues too; ask the owner whether they like the tone.

**Tests:** which hints show (makeable here, not known), the "Have it" check, and filling from a
known row.

## UI-4: the pack, the chest, the fan and the pack button

Board: `Pack.dc.html`. It replaces the old `PackSheet.tsx` layout and restyles `ChestSheet.tsx`.

- **Pack header:**
  - The title, and "793 / 1000 weight" with the number in the pixel font.
  - A 20-segment weight bar: gold, then orange near full.
  - The gear row as two compact slots (Air, Body).
- **Tabs:** All, Blocks, Ore, Metal, Wares, Stations, each with its count, as 40 px buttons.
  The selected tab is in the fire accent.
  - Blocks are dug materials, including fuel and sand.
  - Metal is ingots and alloys.
  - Stations are the furnace, kiln, chest and torch.
- **A 4-column grid of tiles.** The held item has a small gold HELD tag, and the selected
  item is outlined in gold. The order is still the owner's manual order, within each tab.
- **A detail bar for the selected item:**
  - A large icon, the name, its stats, and "20 × 6 = 120 weight".
  - The buttons: **Hold** (or **Wear** for gear), **◀** and **▶** to move it earlier or later
    in the order (which the fan follows), and **Drop…**.
  - Drop opens − count + with **Drop N** in red and **Keep**. The old one-tap "−1" and "All"
    buttons go.
- **The chest sheet:** same two columns and behaviour (tap moves the stack, hold picks an
  amount, store all), restyled in the kit with named tiles.
- **The fan:** move the name label off the slot icons (above the arc, or inside the button's
  corner), and use the kit's tiles.
- **The pack button and HUD:** restyle the ring and the health bar in the kit (see
  `World.dc.html`). Gestures don't change.
- **Open question for UI-4:** where unworn gear goes, in All only or in a Gear tab.

## Don't change

- **Gestures:** the pack button's strip, the fan swipe, and build mode.
- **The pack:** the pack never reorders itself, and crafting uses only the pack.
- **Chests:** they hold 5× the pack.
- **The furnace sim:** its heat, strain, crack and casting rules. Only when it runs changes:
  not while its screen is open.
