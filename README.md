# Neon Trace

A 2D neon circuit-routing puzzle built with vanilla Canvas 2D. Tap wire tiles to rotate them and route power from the source to every energy core before your moves run out. Connectivity routing is the skill — tees fork power, elbows turn it, and cores are loads that light but never pass power onward.

**Status: v0.5.0 — M5 polish & robustness, live.** 12 hand-crafted chambers with solver-verified pars in a strict difficulty curve, plus **Endless Trace**: seeded scaling chambers (bigger grids, more cores, tighter budgets with depth) where every clear banks its score and running out of moves ends the run — best run score/depth saved. A live animated menu (the solver plays behind it), power-flow pulses streaming along live routes, newly-powered tile flashes, full feedback bundles for every event (tap / core / clear / fail / denied), eased wire-spin animation, HUD with pulsing readouts that shows current run state only (never a stale max), low-moves tension cues, S-rank transparency (par time on the clear screen, HUD clock colour vs par), Web Audio SFX + generative music that lifts and thickens as cores light, particles/trauma shake/hit-stop, per-chamber best scores with S/A/B clear ranks shown as badges on the chamber cards and the clear screen, accessibility toggles + settings performance readout, FPS guard, portrait framing, and bot-verified sim rules. Play it: https://namdev-muse.github.io/neon-trace/

## How to play

- **Tap a wire tile** (or move the cursor with the arrow keys / WASD and press **Space** or **Enter**): rotate it 90° clockwise. Discrete taps only, never holds.
- **Power** flows from the source through wires whose ends meet — glowing wires are live. Work outward from the source, core by core.
- **Cores**: light every energy core to clear the chamber. Cores are sinks: they light when power reaches them but never conduct onward, so adjacent cores cannot chain-light.
- **Tees** fork power two ways; the **cross** joins all four sides and never rotates; **blocks** carry no wire.
- Each rotation costs a move — run out of moves and the chamber fails. Winning on the final budgeted move still wins.
- Score: clear 1000 + 500 per core + 100 per move remaining + time bonus. Best score and rank (S/A/B) are saved per chamber and shown as badges on the chamber cards; clearing unlocks the next.
- **Endless Trace**: a fresh seeded circuit at every depth — the grid grows (5×5 → 9×8), cores multiply, and budgets stay tight just above solver par. Each clear banks its score into the run total; out of moves ends the run. Best run score and depth are saved.

## Chambers (12)

| # | Chamber | Cores | Par moves | Budget | Identity |
|---|---------|-------|-----------|--------|----------|
| 1 | First Trace | 2 | 7 | 8 | Teaching chamber — one tee forks to two cores |
| 2 | Forked Path | 3 | 8 | 10 | Two tees: east fork + north branch + south core |
| 3 | The Lattice | 3 | 10 | 12 | Cross spine with elbow branches north and south |
| 4 | Double Fork | 3 | 11 | 13 | Two tees on one spine, branches bent north and south |
| 5 | Serpentine | 3 | 12 | 14 | The wire bends twice before it forks |
| 6 | Crossroads | 3 | 13 | 15 | One cross, three routes bent around it |
| 7 | Twin Spines | 4 | 14 | 16 | Two spines off one cross, each with its own fork |
| 8 | The Gauntlet | 4 | 15 | 17 | Long detour around the blocks, twin east cores |
| 9 | Triple Fork | 4 | 16 | 18 | Cross plus a tee: three routes, none optional |
| 10 | Labyrinth | 4 | 17 | 19 | Four cores hidden in successive bends |
| 11 | Overload | 5 | 18 | 20 | Five cores off one cross — every branch at once |
| 12 | Final Circuit | 5 | 19 | 21 | Three tees and a cross; spend nothing twice |

## Design rules

- **One mechanic: connectivity routing.** Discrete taps only, never holds — so tap-only playtest tooling can genuinely play it.
- **No assist**: no auto-route for the player, no hint that names the next rotation. The power glow shows where power *is*, never where it should go.
- **Every denied tap names its reason** (fixed tile, outside the chamber, no moves left, chamber over) — never silence.
- Budgets sit just above solver par, so flailing spends the budget before luck can align every wire.

## Tech

- Vanilla Canvas 2D, no build step, static files.
- `physics.js` is a pure, deterministic simulation core (grid, rotation, power BFS, exact branch-and-bound solver with dominator + per-core Dijkstra lower bounds — no DOM/Canvas). `game.js` is the presentation layer (rendering, input, audio, feel, screen stack).
- Web Audio synth SFX + generative music that lifts as cores light. Accessibility toggles: shake %, reduce flashing, text size, high contrast, plus a performance readout and an FPS guard.

## Tests

```sh
npm test              # smoke + bot gates
npm run smoke         # sim rules (192 checks, incl. endless generation)
npm run bot           # anti-slop gates: solver clears all 12 chambers in
                      # exactly par moves; no-input / spam-one-tile /
                      # random-tap bots fail; endless: solver rides 8
                      # depths, random bot fails at depth 1
npm run render-check  # headless Chromium: menu, tap routes power,
                      # autopilot clears, FPS guard, portrait, zero errors
npm run screenshots   # size sweep 1280x720 / 2560x1080 / 1080x2340
npm run serve         # local server on port 8947
```

## Playtest path (not in the player UI)

- `?chamber=N` jumps straight into chamber N; `?unlock=1` unlocks all chambers; `?endless=1&seed=S` starts a seeded Endless run.

## License

MIT — see [LICENSE](LICENSE).
