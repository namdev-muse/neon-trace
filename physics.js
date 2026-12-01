// Neon Trace v0.1.0 — pure simulation core (no DOM, no Canvas).
//
// A 2D neon circuit-routing puzzle: a power source sits on a grid of
// wire tiles, cores and blockers. The ONE mechanic: tap a wire tile to
// rotate it 90 degrees clockwise (a discrete tap, never a hold — so
// tap-only playtest tooling can genuinely play it). Power flows from
// the source through mutually-connected wire ends. Light every core
// to clear the chamber. Each rotation costs a move against the
// chamber's move budget; spend the budget without lighting every core
// and the chamber fails.
//
// Powered wires glow live as feedback of the player's own routing —
// never a prediction oracle: the glow shows where power IS, not which
// tile to rotate next. There is no auto-route and no hint that names
// the next rotation.
//
// Coordinates: grid cells (x east, y south, matching canvas rows).
// Directions: N=0, E=1, S=2, W=3 (clockwise). A tile's connections at
// rotation r are its base connections each stepped r times clockwise.
//
// Deterministic: chambers are hand-built from fixed definitions; power
// propagation and the solver give identical results for identical
// inputs. No randomness in the sim itself.

export const VERSION = '0.1.0';

export const DIRS = [
  { name: 'N', x: 0, y: -1 },
  { name: 'E', x: 1, y: 0 },
  { name: 'S', x: 0, y: 1 },
  { name: 'W', x: -1, y: 0 },
];

export function oppositeDir(d) {
  return (d + 2) % 4;
}

// Base connections at rotation 0 (before clockwise steps).
export const BASE_CONNECTIONS = {
  source: [0, 1, 2, 3],
  core: [0, 1, 2, 3],
  straight: [3, 1], // W-E horizontal
  elbow: [0, 1], // N-E corner
  tee: [3, 1, 2], // W-E-S, missing N
  cross: [0, 1, 2, 3],
  block: [],
  empty: [],
};

export const ROTATABLE = new Set(['straight', 'elbow', 'tee']);

export function connectionsFor(type, rot) {
  const base = BASE_CONNECTIONS[type] || [];
  const r = ((rot % 4) + 4) % 4;
  return base.map((d) => (d + r) % 4);
}

export function tileConnections(tile) {
  return connectionsFor(tile.type, tile.rot || 0);
}

// ---------------------------------------------------------------- chambers
// Each chamber: grid size, tile map (type per cell), start rotations,
// move budget, pars. parMoves is the solver's minimum (verified by
// tests/bot.js); budget gives the player slack above it. The starting
// rotations never light every core (no-input loses).

function buildTiles(def) {
  // def.tiles: array of {x, y, type, rot} for every non-empty cell.
  const grid = [];
  for (let y = 0; y < def.rows; y++) {
    const row = [];
    for (let x = 0; x < def.cols; x++) row.push({ x, y, type: 'empty', rot: 0 });
    grid.push(row);
  }
  for (const t of def.tiles) {
    grid[t.y][t.x] = { x: t.x, y: t.y, type: t.type, rot: t.rot || 0 };
  }
  return grid;
}

function parseChamber(def) {
  const tiles = buildTiles(def);
  const sources = [];
  const cores = [];
  const rotatable = [];
  for (const row of tiles) {
    for (const t of row) {
      if (t.type === 'source') sources.push({ x: t.x, y: t.y });
      if (t.type === 'core') cores.push({ x: t.x, y: t.y });
      if (ROTATABLE.has(t.type)) rotatable.push({ x: t.x, y: t.y });
    }
  }
  return { ...def, tiles, sources, cores, rotatable };
}

export const CHAMBERS = [
  parseChamber({
    id: 1,
    name: 'First Trace',
    hint: 'Tap a wire tile to rotate it. Route power from the source to every core.',
    accent: '#22e6ff',
    cols: 5, rows: 5,
    tiles: [
      { x: 0, y: 2, type: 'source' },
      { x: 1, y: 2, type: 'straight', rot: 1 },
      { x: 2, y: 2, type: 'tee', rot: 0 },
      { x: 3, y: 2, type: 'straight', rot: 1 },
      { x: 4, y: 2, type: 'core' },
      { x: 2, y: 1, type: 'elbow', rot: 0 },
      { x: 3, y: 1, type: 'straight', rot: 1 },
      { x: 4, y: 1, type: 'elbow', rot: 2 },
      { x: 4, y: 0, type: 'core' },
      { x: 0, y: 0, type: 'elbow', rot: 0 },
      { x: 0, y: 4, type: 'straight', rot: 0 },
      { x: 4, y: 4, type: 'elbow', rot: 2 },
      { x: 1, y: 0, type: 'block' },
      { x: 2, y: 4, type: 'block' },
    ],
    budget: 8, parMoves: 7, parTime: 60,
  }),
  parseChamber({
    id: 2,
    name: 'Forked Path',
    hint: 'A tee forks power two ways. Every branch must reach its core.',
    accent: '#ff3df0',
    cols: 6, rows: 6,
    tiles: [
      { x: 0, y: 3, type: 'source' },
      { x: 1, y: 3, type: 'straight', rot: 1 },
      { x: 2, y: 3, type: 'tee', rot: 2 },
      { x: 3, y: 3, type: 'straight', rot: 1 },
      { x: 4, y: 3, type: 'tee', rot: 0 },
      { x: 5, y: 3, type: 'core' },
      { x: 4, y: 2, type: 'straight', rot: 0 },
      { x: 4, y: 1, type: 'core' },
      { x: 2, y: 4, type: 'straight', rot: 0 },
      { x: 2, y: 5, type: 'core' },
      { x: 0, y: 0, type: 'elbow', rot: 1 },
      { x: 5, y: 5, type: 'elbow', rot: 0 },
      { x: 0, y: 5, type: 'straight', rot: 1 },
      { x: 1, y: 1, type: 'block' },
      { x: 3, y: 5, type: 'block' },
    ],
    budget: 10, parMoves: 8, parTime: 90,
  }),
  parseChamber({
    id: 3,
    name: 'The Lattice',
    hint: 'One spine, two branches. Work outward from the source, core by core.',
    accent: '#b26bff',
    cols: 7, rows: 7,
    tiles: [
      { x: 0, y: 3, type: 'source' },
      { x: 1, y: 3, type: 'straight', rot: 1 },
      { x: 2, y: 3, type: 'cross' },
      { x: 3, y: 3, type: 'straight', rot: 1 },
      { x: 4, y: 3, type: 'straight', rot: 1 },
      { x: 5, y: 3, type: 'straight', rot: 1 },
      { x: 6, y: 3, type: 'core' },
      { x: 2, y: 2, type: 'straight', rot: 0 },
      { x: 2, y: 1, type: 'elbow', rot: 0 },
      { x: 3, y: 1, type: 'straight', rot: 1 },
      { x: 4, y: 1, type: 'core' },
      { x: 2, y: 4, type: 'straight', rot: 0 },
      { x: 2, y: 5, type: 'elbow', rot: 3 },
      { x: 3, y: 5, type: 'straight', rot: 1 },
      { x: 4, y: 5, type: 'core' },
      { x: 0, y: 0, type: 'block' },
      { x: 6, y: 6, type: 'block' },
      { x: 5, y: 0, type: 'elbow', rot: 2 },
      { x: 0, y: 6, type: 'elbow', rot: 1 },
    ],
    budget: 12, parMoves: 10, parTime: 120,
  }),
];

export function chamberById(id) {
  return CHAMBERS.find((c) => c.id === id) || null;
}

// ---------------------------------------------------------------- power
// BFS from every source through mutually-connected wire ends. Returns
// a Set of "x,y" keys for powered tiles (sources included). Cores are
// loads, not wires: a powered core lights but never conducts power
// onward (adjacent cores cannot chain-light each other).
export function computePowered(chamber, tiles) {
  const powered = new Set();
  const queue = [];
  for (const s of chamber.sources) {
    powered.add(s.x + ',' + s.y);
    queue.push(s);
  }
  while (queue.length > 0) {
    const cur = queue.shift();
    const curTile = tiles[cur.y][cur.x];
    if (curTile.type === 'core') continue; // sink: lit, but no onward flow
    for (const d of tileConnections(curTile)) {
      const nx = cur.x + DIRS[d].x;
      const ny = cur.y + DIRS[d].y;
      if (nx < 0 || ny < 0 || nx >= chamber.cols || ny >= chamber.rows) continue;
      const key = nx + ',' + ny;
      if (powered.has(key)) continue;
      const nextTile = tiles[ny][nx];
      if (!tileConnections(nextTile).includes(oppositeDir(d))) continue;
      powered.add(key);
      queue.push({ x: nx, y: ny });
    }
  }
  return powered;
}

export function litCoreCount(chamber, powered) {
  let n = 0;
  for (const c of chamber.cores) if (powered.has(c.x + ',' + c.y)) n++;
  return n;
}

// ---------------------------------------------------------------- runs
function cloneTiles(chamber) {
  return chamber.tiles.map((row) => row.map((t) => ({ ...t })));
}

export function createRun(chamber) {
  const tiles = cloneTiles(chamber);
  const powered = computePowered(chamber, tiles);
  const run = {
    chamber,
    tiles,
    moves: 0,
    time: 0,
    phase: 'playing', // 'playing' | 'won' | 'lost'
    failReason: null, // 'budget'
    deniedReason: null, // 'none' | 'fixed' | 'budget' | 'bounds'
    powered,
    litCount: litCoreCount(chamber, powered),
    lastTap: null, // {x, y, newlyLit: [coreIndex...]}
    score: 0,
    scoreParts: null,
  };
  run.score = run.litCount * 500;
  if (run.litCount === chamber.cores.length && chamber.cores.length > 0) {
    // Defensive: a chamber must never start won. If data ever does,
    // surface it as won rather than silently playing a solved grid.
    run.phase = 'won';
    finishScore(run);
  }
  return run;
}

export function startRun(chamberId) {
  const chamber = chamberById(chamberId);
  if (!chamber) return null;
  return createRun(chamber);
}

export function coresLit(run) {
  return run.litCount;
}

export function finishScore(run) {
  const cores = run.litCount;
  if (run.phase === 'won') {
    const eff = Math.max(0, run.chamber.budget - run.moves) * 100;
    const timeBonus = Math.max(0, Math.round((run.chamber.parTime - run.time) * 10));
    run.scoreParts = { clear: 1000, cores: cores * 500, efficiency: eff, time: timeBonus };
    run.score = 1000 + cores * 500 + eff + timeBonus;
  } else {
    run.scoreParts = { cores: cores * 500 };
    run.score = cores * 500;
  }
  return run.score;
}

// Clear ranks: all three tiers must be reachable inside the move
// budget. S = par moves, fast; B = spent slack moves AND slow;
// everything else is A (same rule as Neon Pivot / Prism).
export function rankFor(run) {
  if (run.phase !== 'won') return null;
  const { parMoves, parTime } = run.chamber;
  const efficient = run.moves <= parMoves;
  const swift = run.time <= parTime;
  if (efficient && swift) return 'S';
  if (!efficient && run.time > parTime * 1.5) return 'B';
  return 'A';
}

// Tap a tile: rotate it 90 degrees clockwise. Returns true if the
// rotation happened. Every denial names its reason (never silence):
// 'none' (run over), 'bounds' (outside grid), 'fixed' (source/core/
// block/empty/cross cannot rotate), 'budget' (no moves left).
export function tapTile(run, x, y) {
  run.deniedReason = null;
  run.lastTap = null;
  if (run.phase !== 'playing') { run.deniedReason = 'none'; return false; }
  if (x < 0 || y < 0 || x >= run.chamber.cols || y >= run.chamber.rows) {
    run.deniedReason = 'bounds';
    return false;
  }
  const tile = run.tiles[y][x];
  if (!ROTATABLE.has(tile.type)) { run.deniedReason = 'fixed'; return false; }
  if (run.moves >= run.chamber.budget) { run.deniedReason = 'budget'; return false; }

  const beforeLit = new Set(
    run.chamber.cores
      .map((c, i) => (run.powered.has(c.x + ',' + c.y) ? i : -1))
      .filter((i) => i >= 0),
  );

  tile.rot = (tile.rot + 1) % 4;
  run.moves++;
  run.powered = computePowered(run.chamber, run.tiles);
  run.litCount = litCoreCount(run.chamber, run.powered);

  const newlyLit = [];
  run.chamber.cores.forEach((c, i) => {
    if (run.powered.has(c.x + ',' + c.y) && !beforeLit.has(i)) newlyLit.push(i);
  });
  run.lastTap = { x, y, newlyLit };

  if (run.litCount === run.chamber.cores.length) {
    run.phase = 'won';
    finishScore(run);
  } else if (run.moves >= run.chamber.budget) {
    run.phase = 'lost';
    run.failReason = 'budget';
    finishScore(run);
  } else {
    run.score = run.litCount * 500;
  }
  return true;
}

// ---------------------------------------------------------------- solver
// Uniform-cost search (BFS) over the rotation vector of rotatable
// tiles. Actions: rotate one tile (+90°). Returns { moves, path }
// where path is the sequence of {x, y} taps for the fewest moves from
// the chamber's start rotations (solve) or from a live run's current
// rotations (solveFrom), or null if unsolvable within budget. This is
// the decision bot's brain: real search decisions, replayed through
// the same tapTile() hook the player uses (tests/bot.js).
//
// States are base-4 integers (one digit per rotatable tile) with a
// parent map for path reconstruction — no tile clones per node, so
// the full 4^n space stays cheap for M1-sized chambers. Power is
// checked against precomputed connection tables. Expansion is
// ordered by powered-core count (best first within each depth level)
// so the goal is typically found early; uniform cost keeps the
// result minimal.

const CONN_TABLE = {};
for (const [type, base] of Object.entries(BASE_CONNECTIONS)) {
  CONN_TABLE[type] = [0, 1, 2, 3].map((r) => base.map((d) => (d + r) % 4));
}

function rotationsOf(chamber, tiles) {
  return chamber.rotatable.map((p) => tiles[p.y][p.x].rot);
}

function encodeRots(rots) {
  let code = 0;
  for (let i = rots.length - 1; i >= 0; i--) code = code * 4 + rots[i];
  return code;
}

function decodeRots(code, n) {
  const rots = new Array(n);
  for (let i = 0; i < n; i++) { rots[i] = code % 4; code = Math.floor(code / 4); }
  return rots;
}

// Fast lit-core count for a rotation vector, without cloning tiles.
function litCountForRots(chamber, rotIndexByCell, rots) {
  const powered = new Set();
  const queue = [];
  for (const s of chamber.sources) {
    powered.add(s.x + ',' + s.y);
    queue.push(s);
  }
  const connsAt = (x, y) => {
    const tile = chamber.tiles[y][x];
    const idx = rotIndexByCell.get(x + ',' + y);
    const rot = idx === undefined ? (tile.rot || 0) : rots[idx];
    return CONN_TABLE[tile.type][rot];
  };
  while (queue.length > 0) {
    const cur = queue.shift();
    if (chamber.tiles[cur.y][cur.x].type === 'core') continue; // sink
    for (const d of connsAt(cur.x, cur.y)) {
      const nx = cur.x + DIRS[d].x;
      const ny = cur.y + DIRS[d].y;
      if (nx < 0 || ny < 0 || nx >= chamber.cols || ny >= chamber.rows) continue;
      const key = nx + ',' + ny;
      if (powered.has(key)) continue;
      if (!connsAt(nx, ny).includes(oppositeDir(d))) continue;
      powered.add(key);
      queue.push({ x: nx, y: ny });
    }
  }
  let lit = 0;
  for (const c of chamber.cores) if (powered.has(c.x + ',' + c.y)) lit++;
  return lit;
}

function solveFromRotations(chamber, startRots, maxDepth) {
  const totalCores = chamber.cores.length;
  const n = chamber.rotatable.length;
  const rotIndexByCell = new Map(chamber.rotatable.map((p, i) => [p.x + ',' + p.y, i]));
  const startCode = encodeRots(startRots);
  if (litCountForRots(chamber, rotIndexByCell, startRots) === totalCores) {
    return { moves: 0, path: [] };
  }
  const parent = new Map(); // code -> {prev, idx}
  const visited = new Set([startCode]);
  let frontier = [{ code: startCode, lit: litCountForRots(chamber, rotIndexByCell, startRots) }];
  for (let depth = 1; depth <= maxDepth; depth++) {
    const next = [];
    frontier.sort((a, b) => b.lit - a.lit);
    for (const node of frontier) {
      const rots = decodeRots(node.code, n);
      for (let i = 0; i < n; i++) {
        const nextRots = [...rots];
        nextRots[i] = (nextRots[i] + 1) % 4;
        const code = encodeRots(nextRots);
        if (visited.has(code)) continue;
        visited.add(code);
        parent.set(code, { prev: node.code, idx: i });
        const lit = litCountForRots(chamber, rotIndexByCell, nextRots);
        if (lit === totalCores) {
          const path = [];
          let cur = code;
          while (cur !== startCode) {
            const step = parent.get(cur);
            path.push({ x: chamber.rotatable[step.idx].x, y: chamber.rotatable[step.idx].y });
            cur = step.prev;
          }
          path.reverse();
          return { moves: depth, path };
        }
        next.push({ code, lit });
      }
    }
    frontier = next;
    if (frontier.length === 0) return null;
  }
  return null;
}

export function solve(chamber) {
  return solveFromRotations(chamber, rotationsOf(chamber, chamber.tiles), chamber.budget);
}

export function solveFrom(run) {
  if (run.phase !== 'playing') return null;
  const remaining = run.chamber.budget - run.moves;
  return solveFromRotations(run.chamber, rotationsOf(run.chamber, run.tiles), remaining);
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
