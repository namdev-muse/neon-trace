// Neon Trace v1.0.0 — smoke tests for the pure sim (physics.js).
// Run: node tests/smoke.js
import {
  VERSION, CHAMBERS, chamberById, createRun, startRun, tapTile,
  solve, solveFrom, connectionsFor, rankFor, coresLit, computePowered,
  computePowerFlow, endlessChamber, endlessParams,
} from '../physics.js';

let passed = 0;
let failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}

console.log('smoke: Neon Trace ' + VERSION);
check('version is 1.0.0', VERSION === '1.0.0', VERSION);

// --- connections -------------------------------------------------------------
check('straight rot 0 connects W-E', JSON.stringify(connectionsFor('straight', 0)) === '[3,1]');
check('straight rot 1 connects N-S', JSON.stringify(connectionsFor('straight', 1)) === '[0,2]');
check('straight rot 2 is horizontal again (period 2)', JSON.stringify(connectionsFor('straight', 2)) === '[1,3]');
check('elbow rot 0 connects N-E', JSON.stringify(connectionsFor('elbow', 0)) === '[0,1]');
check('elbow rot 1 connects E-S', JSON.stringify(connectionsFor('elbow', 1)) === '[1,2]');
check('tee rot 0 misses N', !connectionsFor('tee', 0).includes(0) && connectionsFor('tee', 0).length === 3);
check('tee rot 2 misses S', !connectionsFor('tee', 2).includes(2) && connectionsFor('tee', 2).length === 3);
check('cross connects all four at any rotation', [0, 1, 2, 3].every((r) => connectionsFor('cross', r).length === 4));
check('block and empty connect nothing', connectionsFor('block', 0).length === 0 && connectionsFor('empty', 0).length === 0);
check('rotation wraps around', JSON.stringify(connectionsFor('elbow', 4)) === '[0,1]' && JSON.stringify(connectionsFor('elbow', -1)) === '[3,0]');

// --- chamber data sanity ------------------------------------------------------
check('12 chambers defined (M2)', CHAMBERS.length === 12);
check('solver pars strictly increasing (difficulty curve)', CHAMBERS.every((c, i) => i === 0 || c.parMoves > CHAMBERS[i - 1].parMoves),
  CHAMBERS.map((c) => c.parMoves).join(','));
for (const c of CHAMBERS) {
  const cells = new Set();
  let overlap = false;
  for (const row of c.tiles) {
    for (const t of row) {
      if (t.x < 0 || t.x >= c.cols || t.y < 0 || t.y >= c.rows) overlap = true;
    }
  }
  for (const t of c.tiles.flat()) {
    if (t.type === 'empty') continue;
    const k = t.x + ',' + t.y;
    if (cells.has(k)) overlap = true;
    cells.add(k);
  }
  check(`chamber ${c.id} ${c.name}: no overlapping/out-of-bounds tiles`, !overlap);
  check(`chamber ${c.id}: budget above par`, c.budget > c.parMoves, `budget=${c.budget} par=${c.parMoves}`);
  check(`chamber ${c.id}: has a source and cores`, c.sources.length >= 1 && c.cores.length >= 2);
  const run = startRun(c.id);
  check(`chamber ${c.id}: starting state is NOT won (no-input loses)`, run.phase === 'playing' && run.litCount < c.cores.length,
    `phase=${run.phase} lit=${run.litCount}/${c.cores.length}`);
  const sol = solve(c);
  check(`chamber ${c.id}: solver finds a solution`, sol !== null);
  if (sol) {
    check(`chamber ${c.id}: solver moves match parMoves`, sol.moves === c.parMoves, `solver=${sol.moves} par=${c.parMoves}`);
    check(`chamber ${c.id}: solver moves within budget`, sol.moves <= c.budget);
  }
}

// --- run mechanics ------------------------------------------------------------
{
  const run = startRun(1);
  const sol = solve(run.chamber);
  const first = sol.path[0];
  const before = run.tiles[first.y][first.x].rot;
  const ok = tapTile(run, first.x, first.y);
  check('tap rotates the tile 90° clockwise and counts a move',
    ok && run.moves === 1 && run.tiles[first.y][first.x].rot === (before + 1) % 4);
  check('one tap does not yet clear chamber 1', run.phase === 'playing');
  check('lastTap names the tapped tile', run.lastTap && run.lastTap.x === first.x && run.lastTap.y === first.y);
}
{
  // Full solution replay through the public hook.
  const run = startRun(1);
  const sol = solve(run.chamber);
  for (const p of sol.path) tapTile(run, p.x, p.y);
  check('replaying the solver path wins chamber 1', run.phase === 'won', `phase=${run.phase}`);
  check('won run lit every core', coresLit(run) === run.chamber.cores.length);
  check('won run has a positive score', run.score > 1000, `score=${run.score}`);
  check('optimal play ranks S', rankFor(run) === 'S', `rank=${rankFor(run)}`);
  check('won run names its score parts', run.scoreParts && run.scoreParts.clear === 1000);
  check('score parts sum to the score',
    run.scoreParts.clear + run.scoreParts.cores + run.scoreParts.efficiency + run.scoreParts.time === run.score,
    JSON.stringify(run.scoreParts) + ' vs ' + run.score);
  const after = tapTile(run, 1, 2);
  check('tapping after the run ends is denied (named reason)', after === false && run.deniedReason === 'none');
}
{
  // Denied taps name their reason; state untouched.
  const run = startRun(1);
  const src = run.chamber.sources[0];
  check('tapping the source is denied as fixed', tapTile(run, src.x, src.y) === false && run.deniedReason === 'fixed' && run.moves === 0);
  const core = run.chamber.cores[0];
  check('tapping a core is denied as fixed', tapTile(run, core.x, core.y) === false && run.deniedReason === 'fixed' && run.moves === 0);
  check('tapping outside the grid is denied as bounds', tapTile(run, -1, 0) === false && run.deniedReason === 'bounds' && run.moves === 0);
  check('startRun rejects unknown chamber', startRun(999) === null);
}
{
  // Budget exhaustion loses; winning on the final move still wins.
  const run = startRun(1);
  const decoy = run.chamber.rotatable.find((p) => {
    const sol = solve(run.chamber);
    return !sol.path.some((s) => s.x === p.x && s.y === p.y);
  });
  for (let i = 0; i < run.chamber.budget; i++) tapTile(run, decoy.x, decoy.y);
  check('wasting the budget on a decoy loses with named reason',
    run.phase === 'lost' && run.failReason === 'budget', `phase=${run.phase} fail=${run.failReason}`);
  check('lost run scores lit cores only', run.scoreParts && run.scoreParts.cores === run.score);

  const run2 = startRun(2);
  const sol2 = solve(run2.chamber);
  // Waste slack taps on a decoy first, then play the solution: the
  // winning tap lands exactly on the budget and must still win.
  const slack = run2.chamber.budget - sol2.moves;
  const decoy2 = run2.chamber.rotatable.find((p) => !sol2.path.some((s) => s.x === p.x && s.y === p.y));
  for (let i = 0; i < slack; i++) tapTile(run2, decoy2.x, decoy2.y);
  for (const p of sol2.path) tapTile(run2, p.x, p.y);
  check('winning on the final budgeted move wins (not a budget loss)',
    run2.phase === 'won' && run2.moves === run2.chamber.budget, `phase=${run2.phase} moves=${run2.moves}/${run2.chamber.budget}`);
}
{
  // Cores are sinks: adjacent cores never chain-light (synthetic chamber).
  const chamber = {
    id: 97, name: 'Sink Test', hint: '', accent: '#fff', cols: 4, rows: 3,
    tiles: [
      { x: 0, y: 1, type: 'source' },
      { x: 1, y: 1, type: 'straight', rot: 0 },
      { x: 2, y: 1, type: 'core' },
      { x: 3, y: 1, type: 'core' },
    ],
    budget: 5, parMoves: 0, parTime: 10,
  };
  // Rebuild derived fields the way parseChamber does.
  const grid = [];
  for (let y = 0; y < chamber.rows; y++) {
    const row = [];
    for (let x = 0; x < chamber.cols; x++) row.push({ x, y, type: 'empty', rot: 0 });
    grid.push(row);
  }
  for (const t of chamber.tiles) grid[t.y][t.x] = { x: t.x, y: t.y, type: t.type, rot: t.rot || 0 };
  chamber.tiles = grid;
  chamber.sources = [{ x: 0, y: 1 }];
  chamber.cores = [{ x: 2, y: 1 }, { x: 3, y: 1 }];
  chamber.rotatable = [{ x: 1, y: 1 }];
  const powered = computePowered(chamber, chamber.tiles);
  check('core next to a powered core stays dark (cores are sinks)',
    powered.has('2,1') && !powered.has('3,1'), [...powered].join(' '));
  const run = createRun(chamber);
  check('sink test: only the wired core is lit', run.litCount === 1 && run.phase === 'playing');
}
{
  // Determinism: same taps, same powered set.
  const a = startRun(2);
  const b = startRun(2);
  const sol = solve(a.chamber);
  for (const p of sol.path.slice(0, 3)) { tapTile(a, p.x, p.y); tapTile(b, p.x, p.y); }
  check('power propagation is deterministic',
    JSON.stringify([...a.powered].sort()) === JSON.stringify([...b.powered].sort()) && a.litCount === b.litCount);
}
{
  // solveFrom recovers from a mid-run state (autopilot/demo brain).
  const run = startRun(2);
  const sol = solve(run.chamber);
  tapTile(run, sol.path[0].x, sol.path[0].y); // one correct tap
  const rec = solveFrom(run);
  check('solveFrom finds a recovery path mid-run', rec !== null);
  if (rec) {
    for (const p of rec.path) tapTile(run, p.x, p.y);
    check('solveFrom path wins from the mid-run state', run.phase === 'won', `phase=${run.phase}`);
  }
}
{
  // Ranks: all three tiers reachable inside the budget.
  const base = startRun(1);
  const sol = solve(base.chamber);
  const mk = (extraMoves, time) => {
    const run = startRun(1);
    for (const p of sol.path) tapTile(run, p.x, p.y);
    run.time = time;
    run.moves = run.chamber.parMoves + extraMoves;
    return run;
  };
  check('rank S: par moves, fast', rankFor(mk(0, 10)) === 'S');
  check('rank A: par moves, slow', rankFor(mk(0, 999)) === 'A');
  check('rank A: slack moves, brisk', rankFor(mk(1, 10)) === 'A');
  check('rank B: slack moves, slow', rankFor(mk(1, 999)) === 'B');
  check('rank null when not won', rankFor(startRun(1)) === null);
}
{
  // M3 power-flow field: BFS distances + parent edges for pulses.
  const run = startRun(1);
  const sol = solve(run.chamber);
  for (const p of sol.path) tapTile(run, p.x, p.y);
  check('flow test: solved run is won', run.phase === 'won');
  const flow = computePowerFlow(run.chamber, run.tiles);
  const src = run.chamber.sources[0];
  check('flow: source distance is 0 with no parent',
    flow.dist.get(src.x + ',' + src.y) === 0 && !flow.parent.has(src.x + ',' + src.y));
  check('flow: distances cover exactly the powered set',
    flow.dist.size === run.powered.size && [...run.powered].every((k) => flow.dist.has(k)),
    `flow=${flow.dist.size} powered=${run.powered.size}`);
  let edgesOk = true;
  for (const [key, parentKey] of flow.parent) {
    const [x, y] = key.split(',').map(Number);
    const [qx, qy] = parentKey.split(',').map(Number);
    if (Math.abs(x - qx) + Math.abs(y - qy) !== 1) edgesOk = false;
    if (flow.dist.get(key) !== flow.dist.get(parentKey) + 1) edgesOk = false;
    if (run.tiles[qy][qx].type === 'core') edgesOk = false; // cores never forward
  }
  check('flow: parent edges are adjacent, +1 hop, never from a core', edgesOk);
  check('flow: every lit core has a finite distance (pulses reach it)',
    run.chamber.cores.every((c) => flow.dist.has(c.x + ',' + c.y)));
  // Unsolved start: flow still matches powered (partial route).
  const fresh = startRun(1);
  const flow0 = computePowerFlow(fresh.chamber, fresh.tiles);
  check('flow: start-state flow matches start-state powered',
    flow0.dist.size === fresh.powered.size);
  check('flow: dark cores have no distance at start',
    fresh.chamber.cores.every((c) => !flow0.dist.has(c.x + ',' + c.y)));
}

{
  // M4 Endless Trace: seeded scaling chambers.
  const a = endlessChamber(42, 5);
  const b = endlessChamber(42, 5);
  check('endless: same seed + depth generates the identical chamber',
    JSON.stringify(a.tiles) === JSON.stringify(b.tiles) && a.parMoves === b.parMoves && a.budget === b.budget);
  const c = endlessChamber(43, 5);
  check('endless: a different seed generates a different chamber',
    JSON.stringify(a.tiles) !== JSON.stringify(c.tiles));
  for (let d = 1; d <= 8; d++) {
    const ch = endlessChamber(7, d);
    const P = endlessParams(d);
    check(`endless depth ${d}: grid matches scaling params`, ch.cols === P.cols && ch.rows === P.rows,
      `${ch.cols}x${ch.rows} vs ${P.cols}x${P.rows}`);
    check(`endless depth ${d}: has a source and >=2 cores`, ch.sources.length === 1 && ch.cores.length >= 2,
      `cores=${ch.cores.length}`);
    check(`endless depth ${d}: budget sits just above par`, ch.budget > ch.parMoves && ch.budget - ch.parMoves <= 3,
      `budget=${ch.budget} par=${ch.parMoves}`);
    check(`endless depth ${d}: par inside the depth window`, ch.parMoves >= P.minPar && ch.parMoves <= 8 + d * 3,
      `par=${ch.parMoves}`);
    const run = createRun(ch);
    check(`endless depth ${d}: starting state is NOT won`, run.phase === 'playing' && run.litCount < ch.cores.length);
    const sol = solve(ch);
    check(`endless depth ${d}: solver certifies par`, sol !== null && sol.moves === ch.parMoves,
      sol ? `solver=${sol.moves} par=${ch.parMoves}` : 'no solution');
    if (sol) {
      for (const p of sol.path) tapTile(run, p.x, p.y);
      check(`endless depth ${d}: solver path replay wins within budget`,
        run.phase === 'won' && run.moves <= ch.budget, `phase=${run.phase} moves=${run.moves}/${ch.budget}`);
    }
  }
  check('endless: grid grows with depth', endlessParams(8).cols > endlessParams(1).cols
    && endlessParams(8).rows > endlessParams(1).rows);
  check('endless: target cores grow with depth', endlessParams(7).targetCores > endlessParams(1).targetCores);
  check('endless: chamber carries its seed/depth tag', a.endless && a.endless.seed === 42 && a.endless.depth === 5);
}

console.log(`smoke: ${passed}/${passed + failed} passed`);
if (failed > 0) process.exit(1);
