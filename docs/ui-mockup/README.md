# UI mockup source

The approved mockup for the UI redesign (owner, 2026-11-28). The build plan is
[`../ui-redesign.md`](../ui-redesign.md); read that first.

The live, clickable canvas is at https://claude.ai/artifact/8pEZiCx4kvEn9KJtQAPbXb (private to
the owner; a session can read it with the Artifact tool's `read` action). These files are a copy
of its source, kept here so the repo doesn't depend on it. They don't run on their own: they
need the canvas runtime (`support.js`) and load images from the canvas by `/_blob/…` URLs. Use
them as the reference for exact colours, sizes, copy and the station's maths, not as code to
import.

| File             | Screen                                                                             |
| ---------------- | ---------------------------------------------------------------------------------- |
| `Main.dc.html`   | The furnace station (interactive). The kiln uses the same file with `station="kiln"` |
| `Kiln.dc.html`   | The kiln board: just imports `Main` with `station="kiln"`                          |
| `World.dc.html`  | Back in the world: station badges, the finished banner                             |
| `Result.dc.html` | The card when a new alloy is collected                                             |
| `Craft.dc.html`  | Craft mode: bench, hints, known recipes, materials, pick row                       |
| `Pack.dc.html`   | The full pack: weight, gear, tabs, grid, detail bar                                |
| `ui.css`         | The pixel UI kit the boards share (panels, buttons, tiles, sliders, chips)         |
| `glyphs/`        | Stand-in pixel art for the torch, chest, boots, suit and pick                      |
| `before/`        | Screenshots of the old UI showing the problems the review found                    |

The logic in `Main.dc.html`'s script (`apportion`, `needs`, `maxMake`, `plan`) is the model the
station should follow; the numbers come from `tuning.json` (`furnace`, `kiln`).
