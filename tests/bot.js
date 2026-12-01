// Neon Trace v0.1.0 — bot harness (anti-slop gates).
// Run: node tests/bot.js
//
// Gates:
//  - Decision bot (real BFS search over tile rotations, replayed
//    through tapTile()) clears every chamber within budget, in
//    exactly parMoves.
//  - No-input bot loses every chamber (starting state unwon).
//  - Spam-one-tile bots (same tile every move) lose every chamber —
//    cycling one wire blindly never routes power to every core.
//  - Random-tap bot (uniform random rotatable tile each move, 50
//    seeds per chamber) wins 0/50 on every chamber: connectivity
//    routing is the skill, flailing is not. Budgets sit just above
//    par so wrong rotations spend the budget before luck can align
//    every wire (verified 0/200 during M1 chamber tuning).
import { CHAMBERS, startRun, tapTile, solve, mulberry32 } from '../physics.js';

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log('  PASS ' + name);
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}

for (const chamber of CHAMBERS) {
  const sol = solve(chamber);
  check(`chamber ${chamber.id} ${chamber.name}: solver finds a solution`, sol !== null);
  if (sol) {
    const run = startRun(chamber.id);
    for (const p of sol.path) tapTile(run, p.x, p.y);
    check(`chamber ${chamber.id}: decision bot clears within budget`, run.phase === 'won' && run.moves <= chamber.budget,
      `phase=${run.phase} moves=${run.moves}/${chamber.budget}`);
    check(`chamber ${chamber.id}: decision bot moves == parMoves (${chamber.parMoves})`, sol.moves === chamber.parMoves,
      `solver=${sol.moves}`);
  }

  const idle = startRun(chamber.id);
  check(`chamber ${chamber.id}: no-input bot loses`, idle.phase !== 'won');

  for (const t of chamber.rotatable) {
    const spam = startRun(chamber.id);
    while (spam.phase === 'playing') tapTile(spam, t.x, t.y);
    check(`chamber ${chamber.id}: spam tile (${t.x},${t.y}) bot loses`, spam.phase === 'lost', `phase=${spam.phase}`);
  }

  let wins = 0;
  const SEEDS = 50;
  for (let s = 0; s < SEEDS; s++) {
    const rng = mulberry32(1000 + chamber.id * 101 + s);
    const run = startRun(chamber.id);
    while (run.phase === 'playing') {
      const t = chamber.rotatable[Math.floor(rng() * chamber.rotatable.length)];
      tapTile(run, t.x, t.y);
    }
    if (run.phase === 'won') wins++;
  }
  check(`chamber ${chamber.id}: random-tap bot wins 0/${SEEDS}`, wins === 0, `wins=${wins}`);
}

if (failed > 0) { console.error(`bot: ${failed} failure(s)`); process.exit(1); }
console.log('bot: all gates pass');
