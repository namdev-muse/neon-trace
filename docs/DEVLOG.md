# Neon Trace — devlog

## v0.3.0 — M3 feel & juice (2026-12-01)

The game now shows power moving, not just power present. Live at https://namdev-muse.github.io/neon-trace/.

**What's new**:
- Power-flow pulses: bright energy dots stream from the source along every live route toward the cores, phase-offset by BFS hop distance (new pure `computePowerFlow` in physics.js — distances + parent edges, cores receive but never forward), plus a flowing dash overlay on powered wires. Routing reads at a glance: you see where power is going, never where it should go.
- Newly-powered flash: every tile that gains power on a tap flares white for ~0.4s, so a tap that extends the route visibly surges outward. Tiles that lose power simply go dark.
- Full feedback tier for every event, all firing in the input frame: rotate (sound + wire spin + sparks + tap ring), core lit (sound + gold burst + shockwave + CORE pop + shake), chamber clear (hit-stop + slow-mo + flash + zoom + shockwaves + score pop), budget fail (buzz + red flash + shake + burst), denied (buzz + red sparks + shake + red ring + named reason — never silence).
- HUD polish: cores/moves/score readouts pulse when they change; the moves bar warns amber at ≤3 left before turning magenta at ≤1. Pointer hover highlights the tile a tap would hit (position only, no oracle).
- Generative music thickens with cores lit: melody only at 0 cores, +harmony at 1, +bass pulse at 2+, on top of the existing octave lift.
- Wire-spin animation (eased cumulative quarter-turns) now also plays in the menu demo with flashes and rings, so the attract mode shows the same juice as play.

**Gates**: smoke 131/131 (7 new flow checks: distances cover exactly the powered set, parent edges adjacent/+1 hop/never from a core); bot gates unchanged and passing on all 12; render check asserts every bundle counter, pulses alive, flashes, rings, music lift/voices, HUD tracking, and the fail path headlessly.

**Honest limits**: pulses are presentational — the sim (run.powered) still decides what is live, and the flow field is recomputed from the same mutual-connection rule, so visuals cannot drift from rules. Par times still run tight under playtest-tool latency (M2 nit, unchanged); portrait framing bands remain an M5 item.

## v0.2.0 — M2 chamber craft (2026-12-01)

Twelve chambers now: the full difficulty curve from First Trace (par 7) to Final Circuit (par 19), solver pars strictly increasing with no cliff. Live at https://namdev-muse.github.io/neon-trace/.

**What's new**:
- 9 new hand-crafted chambers (Double Fork, Serpentine, Crossroads, Twin Spines, The Gauntlet, Triple Fork, Labyrinth, Overload, Final Circuit), each with its own layout, wire mix, core count (3–5) and par. Budgets sit at par+2 throughout.
- New exact solver: the M1 level-order BFS over rotation vectors ran out of memory on the larger chambers (4^n states). Replaced with branch and bound — an upper-bound win built from per-core min-cost paths, proven optimal by a dominator forced-taps lower bound (tiles that dominate a core must satisfy fixed side constraints in every winning vector) plus a per-core Dijkstra bound. On the shipped tree-shaped chambers the bound certifies par at the root; the whole 12-chamber bot suite now runs in under a second.
- Chamber-design rule learned from the bound: cores must touch only their own branch tile, and branch tiles must not sit adjacent to other path tiles — pairwise adjacency creates alternate routes that weaken both the proof and (in the real game) the puzzle's forced decisions. Three chambers (Gauntlet, Labyrinth, Final Circuit) were redesigned around this rule.
- Gates on all 12: solver clears in exactly par; random-tap 0/50 per chamber; spam-one-tile 0; no-input never wins. Smoke suite grew to 124 checks.

**Honest limits**: budgets at par+2 are deliberately tight — one overshot tile (3 extra taps to come back around) can make a chamber unwinnable; restart is the recovery. Whether late chambers (par 17–19) feel fair to a first-time human hand is exactly what the live playtest spread checks.

## v0.1.0 — M1 core (2026-12-01, local build)

First build of Neon Trace, game #22 in the sprint chain (the 2D game of the current loop). Built locally by the Neon Magnet finale run; the GitHub repo, Pages deploy and live FUN playtest land at the first milestone run.

**The game**: 2D neon circuit-routing puzzle. Tap wire tiles to rotate them 90° and route power from the source to every energy core within the move budget. Tees fork power, elbows turn it, the cross joins all four sides, and cores are sinks — they light but never conduct onward.

**What's in M1**:
- Pure deterministic sim (`physics.js`): grid tiles (source/core/straight/elbow/tee/cross/block), clockwise rotations, power BFS through mutually-connected ends, move budget, score parts + S/A/B ranks, BFS solver over rotation vectors.
- 3 hand-crafted chambers (First Trace / Forked Path / The Lattice), pars 7/8/10, budgets 8/10/12.
- Live Canvas menu with the solver playing behind it (attract mode), screen stack, HUD (chamber/cores/moves/time/score), tap tiles directly or keyboard cursor + Space.
- Feedback bundles per event (sound/particles/shake/flash/pop), Web Audio synth SFX + generative music lifting with cores lit, accessibility toggles, FPS guard.
- Tests: smoke (61 checks), bot anti-slop gates, headless render check, size-sweep screenshots.

**Tuning notes (bot-driven)**: taps commute (final state depends only on per-tile tap counts mod 4), so a random-tap bot wins more often than in fall-based puzzles — the first teaching chamber let random win 3/50. Fixed by deepening pars (more elbow/tee path tiles that need exact residues), adding decoy wires, and tightening budgets to par+1/par+2. Two design bugs caught by the solver during tuning: cores originally conducted power onward (adjacent cores chain-lit, a 2-move shortcut in chamber 1) — cores are now sinks; and chamber 3's spine fork needed four connections (a cross, not a tee). Final gates: solver clears all 3 in exactly par (7/8/10); random-tap 0/200 per chamber in extended checks; spam-one-tile 0; no-input never lights every core.

**Honest limits**: no human hand has played this yet. The FUN verdict rests on the solver clearing all 3 chambers headlessly plus screenshot eye-checks until the first milestone live playtest. Known tuning risks for that playtest: budgets at par+1/par+2 may feel tight for first-time players exploring by trial, and whether the power glow reads clearly enough to plan routes without a hint system (by design there is none).
