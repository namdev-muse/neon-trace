# Neon Trace

A 2D neon circuit-routing puzzle built with vanilla Canvas 2D. Tap wire tiles to rotate them and route power from the source to every energy core before your moves run out. Connectivity routing is the skill — tees fork power, elbows turn it, and cores are loads that light but never pass power onward.

**Status: v0.1.0 — M1 core (local build, sprint in flight).** 3 hand-crafted chambers with solver-verified pars, a live animated menu (the solver plays behind it), HUD, Web Audio SFX + generative music, particles/trauma shake/hit-stop, per-chamber best scores with S/A/B clear ranks, settings, FPS guard, and bot-verified sim rules. The GitHub repo, Pages deploy and live FUN playtest land at the first milestone run of the sprint.

## How to play

- **Tap a wire tile** (or move the cursor with the arrow keys / WASD and press **Space** or **Enter**): rotate it 90° clockwise. Discrete taps only, never holds.
- **Power** flows from the source through wires whose ends meet — glowing wires are live. Work outward from the source, core by core.
- **Cores**: light every energy core to clear the chamber. Cores are sinks: they light when power reaches them but never conduct onward, so adjacent cores cannot chain-light.
- **Tees** fork power two ways; the **cross** joins all four sides and never rotates; **blocks** carry no wire.
- Each rotation costs a move — run out of moves and the chamber fails. Winning on the final budgeted move still wins.
- Score: clear 1000 + 500 per core + 100 per move remaining + time bonus. Best score and rank (S/A/B) are saved per chamber; clearing unlocks the next.

## Chambers (M1 — 3 chambers)

| # | Chamber | Cores | Par moves | Budget | Identity |
|---|---------|-------|-----------|--------|----------|
| 1 | First Trace | 2 | 7 | 8 | Teaching chamber — one tee forks to two cores |
| 2 | Forked Path | 3 | 8 | 10 | Two tees: east fork + north branch + south core |
| 3 | The Lattice | 3 | 10 | 12 | Cross spine with elbow branches north and south |

## Design rules

- **One mechanic: connectivity routing.** Discrete taps only, never holds — so tap-only playtest tooling can genuinely play it.
- **No assist**: no auto-route for the player, no hint that names the next rotation. The power glow shows where power *is*, never where it should go.
- **Every denied tap names its reason** (fixed tile, outside the chamber, no moves left, chamber over) — never silence.
- Budgets sit just above solver par, so flailing spends the budget before luck can align every wire.

## Tech

- Vanilla Canvas 2D, no build step, static files.
- `physics.js` is a pure, deterministic simulation core (grid, rotation, power BFS, solver — no DOM/Canvas). `game.js` is the presentation layer (rendering, input, audio, feel, screen stack).
- Web Audio synth SFX + generative music that lifts as cores light. Accessibility toggles: shake %, reduce flashing, text size, high contrast, plus a performance readout and an FPS guard.

## Tests

```sh
npm test              # smoke + bot gates
npm run smoke         # sim rules (61 checks)
npm run bot           # anti-slop gates: solver clears all 3 chambers in
                      # exactly par moves; no-input / spam-one-tile /
                      # random-tap bots fail
npm run render-check  # headless Chromium: menu, tap routes power,
                      # autopilot clears, FPS guard, portrait, zero errors
npm run screenshots   # size sweep 1280x720 / 2560x1080 / 1080x2340
npm run serve         # local server on port 8947
```

## Playtest path (not in the player UI)

- `?chamber=N` jumps straight into chamber N; `?unlock=1` unlocks all chambers.

## License

MIT — see [LICENSE](LICENSE).
