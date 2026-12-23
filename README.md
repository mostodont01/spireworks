# Spireworks

A relaxed but deep 3D low-poly factory game. Every **seed** is a new island and a new set of
five contracts. Mine ore, belt it through smelters, constructors, foundries, assemblers and
manufacturers, and deliver to the Spire. Finish the last contract to light the Spire.
**Your score is the in-game time it took.** Nothing can fail and nothing runs out, and you
can pause and build while paused, so it's all about how well you plan.

**Play:** https://mostodont01.github.io/spireworks/ · locally: `tools/spireworks` (builds, serves on
localhost:4517 and opens the browser; also in the app menu as *Spireworks*). Progress saves in the browser.

## Controls
| | |
|---|---|
| `1`–`9` | pick a building (belt, miner, smelter, constructor, splitter, tunnel, foundry, assembler, manufacturer) |
| `R` / `Shift+R` | rotate |
| drag (belt tool) | lay a belt line that bends once |
| right-click | leave build mode |
| `C` | copy the building under the mouse (with its recipe) |
| `X` | remove (drag an area; everything is refunded) |
| `Ctrl+Z` | undo |
| `WASD`, drag | move camera · `Q`/`E`, right-drag: rotate · scroll: zoom |
| `Space` | pause · `[` `]` slower / faster (up to 16×) |
| `T` | codex and rate calculator · `M` menu, seeds and best times · `H` help |

## Rules in short
- Belts move 2 tiles/s (120 items/min). A belt pointing into the side of another belt merges into it.
- Machines take input from the back and sides and output at the front (yellow arrow).
- Miners go on ore: 20 / 40 / 80 per min on impure / normal / pure tiles (more rocks = purer).
  Purer deposits tend to be further from the Spire.
- Contract items count toward the contract; everything else is stored in the Spire and pays for
  advanced buildings.
- Contract 1 unlocks the foundry and assembler, contract 3 the manufacturer.
- Every seed also has an island trait: Calm Plains, Highlands, Rich Veins, Scattered Ore or Deep Deposits.
- Time stops while a menu is open. Graphics can be set to Low in the menu (automatic without a GPU).

## Develop
```bash
npm install
npm run dev          # play at http://localhost:5173
npm test             # simulation tests (vitest)
npm run e2e          # browser smoke test (Playwright, Firefox)
npm run sim -- map <seed>        # ASCII map of an island
npm run sim -- contracts <seed>  # the five contracts of a seed
npm run sim -- recipes           # all recipes with per-minute rates
npm run sim -- check 1000        # validate 1000 seeds
```
The simulation (`src/sim`) is headless and deterministic, separate from the renderer
(`src/game`, three.js).
