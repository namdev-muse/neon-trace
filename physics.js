// Neon Trace v0.4.0 — pure simulation core (no DOM, no Canvas).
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

export const VERSION = '0.4.0';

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
  parseChamber({
    id: 4,
    name: 'Double Fork',
    hint: 'Two forks, three cores. Set the spine first, then the branches.',
    accent: '#22e6ff',
    cols: 6, rows: 6,
    tiles: [
      { x: 0, y: 3, type: 'source' },
      { x: 0, y: 0, type: 'elbow', rot: 1 },
      { x: 5, y: 0, type: 'straight', rot: 0 },
      { x: 2, y: 1, type: 'elbow', rot: 3 },
      { x: 3, y: 1, type: 'straight', rot: 3 },
      { x: 4, y: 1, type: 'core' },
      { x: 2, y: 2, type: 'straight', rot: 0 },
      { x: 1, y: 3, type: 'straight', rot: 3 },
      { x: 2, y: 3, type: 'tee', rot: 0 },
      { x: 3, y: 3, type: 'straight', rot: 3 },
      { x: 4, y: 3, type: 'tee', rot: 2 },
      { x: 5, y: 3, type: 'core' },
      { x: 4, y: 4, type: 'straight', rot: 0 },
      { x: 0, y: 5, type: 'elbow', rot: 2 },
      { x: 1, y: 5, type: 'block' },
      { x: 4, y: 5, type: 'core' },
      { x: 5, y: 5, type: 'block' },
    ],
    budget: 13, parMoves: 11, parTime: 150,
  }),
  parseChamber({
    id: 5,
    name: 'Serpentine',
    hint: 'The wire bends twice before it forks. Follow the power, turn by turn.',
    accent: '#ff3df0',
    cols: 7, rows: 6,
    tiles: [
      { x: 0, y: 1, type: 'source' },
      { x: 6, y: 0, type: 'elbow', rot: 0 },
      { x: 1, y: 1, type: 'straight', rot: 3 },
      { x: 2, y: 1, type: 'elbow', rot: 0 },
      { x: 5, y: 1, type: 'block' },
      { x: 2, y: 2, type: 'straight', rot: 0 },
      { x: 2, y: 3, type: 'tee', rot: 1 },
      { x: 3, y: 3, type: 'straight', rot: 3 },
      { x: 4, y: 3, type: 'tee', rot: 2 },
      { x: 5, y: 3, type: 'straight', rot: 3 },
      { x: 6, y: 3, type: 'core' },
      { x: 1, y: 4, type: 'block' },
      { x: 2, y: 4, type: 'straight', rot: 0 },
      { x: 4, y: 4, type: 'straight', rot: 0 },
      { x: 0, y: 5, type: 'straight', rot: 1 },
      { x: 2, y: 5, type: 'core' },
      { x: 4, y: 5, type: 'core' },
    ],
    budget: 14, parMoves: 12, parTime: 160,
  }),
  parseChamber({
    id: 6,
    name: 'Crossroads',
    hint: 'The cross never rotates. Bend both branches around it.',
    accent: '#b26bff',
    cols: 7, rows: 7,
    tiles: [
      { x: 0, y: 3, type: 'source' },
      { x: 6, y: 0, type: 'elbow', rot: 3 },
      { x: 2, y: 1, type: 'elbow', rot: 3 },
      { x: 3, y: 1, type: 'straight', rot: 3 },
      { x: 4, y: 1, type: 'straight', rot: 3 },
      { x: 5, y: 1, type: 'core' },
      { x: 2, y: 2, type: 'straight', rot: 0 },
      { x: 1, y: 3, type: 'straight', rot: 3 },
      { x: 2, y: 3, type: 'cross' },
      { x: 3, y: 3, type: 'straight', rot: 3 },
      { x: 4, y: 3, type: 'straight', rot: 3 },
      { x: 5, y: 3, type: 'straight', rot: 3 },
      { x: 6, y: 3, type: 'core' },
      { x: 2, y: 4, type: 'straight', rot: 0 },
      { x: 2, y: 5, type: 'elbow', rot: 2 },
      { x: 3, y: 5, type: 'straight', rot: 3 },
      { x: 4, y: 5, type: 'core' },
      { x: 0, y: 6, type: 'straight', rot: 0 },
      { x: 6, y: 6, type: 'block' },
    ],
    budget: 15, parMoves: 13, parTime: 170,
  }),
  parseChamber({
    id: 7,
    name: 'Twin Spines',
    hint: 'Two spines off one cross. Each carries a fork of its own.',
    accent: '#22e6ff',
    cols: 7, rows: 7,
    tiles: [
      { x: 0, y: 3, type: 'source' },
      { x: 0, y: 0, type: 'block' },
      { x: 3, y: 0, type: 'core' },
      { x: 6, y: 0, type: 'straight', rot: 1 },
      { x: 1, y: 1, type: 'elbow', rot: 3 },
      { x: 2, y: 1, type: 'straight', rot: 3 },
      { x: 3, y: 1, type: 'tee', rot: 0 },
      { x: 4, y: 1, type: 'straight', rot: 3 },
      { x: 5, y: 1, type: 'core' },
      { x: 1, y: 2, type: 'straight', rot: 0 },
      { x: 1, y: 3, type: 'cross' },
      { x: 2, y: 3, type: 'block' },
      { x: 6, y: 3, type: 'elbow', rot: 1 },
      { x: 1, y: 4, type: 'straight', rot: 0 },
      { x: 1, y: 5, type: 'elbow', rot: 2 },
      { x: 2, y: 5, type: 'straight', rot: 3 },
      { x: 3, y: 5, type: 'tee', rot: 2 },
      { x: 4, y: 5, type: 'straight', rot: 3 },
      { x: 5, y: 5, type: 'core' },
      { x: 3, y: 6, type: 'core' },
      { x: 6, y: 6, type: 'block' },
    ],
    budget: 16, parMoves: 14, parTime: 180,
  }),
  parseChamber({
    id: 8,
    name: 'The Gauntlet',
    hint: 'Blocks force the long way round. Trace the detour before you tap.',
    accent: '#ff3df0',
    cols: 8, rows: 7,
    tiles: [
      { x: 0, y: 3, type: 'source' },
      { x: 0, y: 0, type: 'elbow', rot: 0 },
      { x: 4, y: 0, type: 'core' },
      { x: 7, y: 0, type: 'block' },
      { x: 2, y: 1, type: 'elbow', rot: 3 },
      { x: 3, y: 1, type: 'straight', rot: 3 },
      { x: 4, y: 1, type: 'tee', rot: 1 },
      { x: 5, y: 1, type: 'straight', rot: 3 },
      { x: 6, y: 1, type: 'elbow', rot: 1 },
      { x: 2, y: 2, type: 'straight', rot: 0 },
      { x: 6, y: 2, type: 'straight', rot: 0 },
      { x: 1, y: 3, type: 'straight', rot: 3 },
      { x: 2, y: 3, type: 'elbow', rot: 1 },
      { x: 4, y: 3, type: 'block' },
      { x: 6, y: 3, type: 'tee', rot: 2 },
      { x: 7, y: 3, type: 'core' },
      { x: 6, y: 4, type: 'tee', rot: 2 },
      { x: 7, y: 4, type: 'core' },
      { x: 1, y: 5, type: 'block' },
      { x: 4, y: 5, type: 'core' },
      { x: 5, y: 5, type: 'straight', rot: 3 },
      { x: 6, y: 5, type: 'elbow', rot: 2 },
      { x: 7, y: 6, type: 'straight', rot: 0 },
    ],
    budget: 17, parMoves: 15, parTime: 190,
  }),
  parseChamber({
    id: 9,
    name: 'Triple Fork',
    hint: 'One cross, three routes out. No route is optional.',
    accent: '#b26bff',
    cols: 8, rows: 7,
    tiles: [
      { x: 0, y: 3, type: 'source' },
      { x: 5, y: 0, type: 'block' },
      { x: 7, y: 0, type: 'elbow', rot: 2 },
      { x: 2, y: 1, type: 'elbow', rot: 3 },
      { x: 3, y: 1, type: 'straight', rot: 3 },
      { x: 4, y: 1, type: 'core' },
      { x: 6, y: 1, type: 'core' },
      { x: 2, y: 2, type: 'straight', rot: 0 },
      { x: 6, y: 2, type: 'straight', rot: 0 },
      { x: 1, y: 3, type: 'straight', rot: 3 },
      { x: 2, y: 3, type: 'cross' },
      { x: 3, y: 3, type: 'straight', rot: 3 },
      { x: 4, y: 3, type: 'tee', rot: 3 },
      { x: 5, y: 3, type: 'straight', rot: 3 },
      { x: 6, y: 3, type: 'elbow', rot: 1 },
      { x: 2, y: 4, type: 'straight', rot: 0 },
      { x: 4, y: 4, type: 'straight', rot: 0 },
      { x: 2, y: 5, type: 'straight', rot: 0 },
      { x: 4, y: 5, type: 'elbow', rot: 2 },
      { x: 5, y: 5, type: 'core' },
      { x: 0, y: 6, type: 'straight', rot: 1 },
      { x: 2, y: 6, type: 'core' },
      { x: 7, y: 6, type: 'block' },
    ],
    budget: 18, parMoves: 16, parTime: 200,
  }),
  parseChamber({
    id: 10,
    name: 'Labyrinth',
    hint: 'Four cores hidden in the bends. Light them one route at a time.',
    accent: '#22e6ff',
    cols: 8, rows: 8,
    tiles: [
      { x: 0, y: 1, type: 'source' },
      { x: 7, y: 0, type: 'elbow', rot: 1 },
      { x: 1, y: 1, type: 'tee', rot: 3 },
      { x: 2, y: 1, type: 'straight', rot: 3 },
      { x: 3, y: 1, type: 'elbow', rot: 0 },
      { x: 5, y: 1, type: 'block' },
      { x: 1, y: 2, type: 'straight', rot: 0 },
      { x: 3, y: 2, type: 'straight', rot: 0 },
      { x: 1, y: 3, type: 'core' },
      { x: 3, y: 3, type: 'tee', rot: 2 },
      { x: 4, y: 3, type: 'straight', rot: 3 },
      { x: 5, y: 3, type: 'core' },
      { x: 6, y: 3, type: 'core' },
      { x: 3, y: 4, type: 'straight', rot: 0 },
      { x: 6, y: 4, type: 'straight', rot: 0 },
      { x: 3, y: 5, type: 'elbow', rot: 2 },
      { x: 4, y: 5, type: 'tee', rot: 3 },
      { x: 5, y: 5, type: 'straight', rot: 3 },
      { x: 6, y: 5, type: 'elbow', rot: 1 },
      { x: 4, y: 6, type: 'straight', rot: 0 },
      { x: 0, y: 7, type: 'straight', rot: 0 },
      { x: 4, y: 7, type: 'core' },
      { x: 7, y: 7, type: 'block' },
    ],
    budget: 19, parMoves: 17, parTime: 210,
  }),
  parseChamber({
    id: 11,
    name: 'Overload',
    hint: 'Five cores, one cross. Every branch must hold at once.',
    accent: '#ff3df0',
    cols: 8, rows: 8,
    tiles: [
      { x: 0, y: 4, type: 'source' },
      { x: 0, y: 0, type: 'straight', rot: 1 },
      { x: 4, y: 0, type: 'core' },
      { x: 7, y: 0, type: 'elbow', rot: 0 },
      { x: 4, y: 1, type: 'straight', rot: 0 },
      { x: 2, y: 2, type: 'elbow', rot: 3 },
      { x: 3, y: 2, type: 'straight', rot: 3 },
      { x: 4, y: 2, type: 'tee', rot: 0 },
      { x: 5, y: 2, type: 'straight', rot: 3 },
      { x: 6, y: 2, type: 'core' },
      { x: 2, y: 3, type: 'straight', rot: 0 },
      { x: 1, y: 4, type: 'straight', rot: 3 },
      { x: 2, y: 4, type: 'cross' },
      { x: 3, y: 4, type: 'straight', rot: 3 },
      { x: 4, y: 4, type: 'core' },
      { x: 6, y: 4, type: 'block' },
      { x: 2, y: 5, type: 'straight', rot: 0 },
      { x: 2, y: 6, type: 'elbow', rot: 1 },
      { x: 3, y: 6, type: 'straight', rot: 3 },
      { x: 4, y: 6, type: 'tee', rot: 2 },
      { x: 5, y: 6, type: 'straight', rot: 3 },
      { x: 6, y: 6, type: 'core' },
      { x: 4, y: 7, type: 'core' },
      { x: 7, y: 7, type: 'block' },
    ],
    budget: 20, parMoves: 18, parTime: 220,
  }),
  parseChamber({
    id: 12,
    name: 'Final Circuit',
    hint: 'The last circuit: three tees, one cross, five cores. Spend nothing twice.',
    accent: '#b26bff',
    cols: 9, rows: 8,
    tiles: [
      { x: 0, y: 3, type: 'source' },
      { x: 2, y: 0, type: 'core' },
      { x: 8, y: 0, type: 'elbow', rot: 2 },
      { x: 2, y: 1, type: 'straight', rot: 0 },
      { x: 4, y: 1, type: 'core' },
      { x: 7, y: 1, type: 'core' },
      { x: 2, y: 2, type: 'straight', rot: 0 },
      { x: 4, y: 2, type: 'straight', rot: 0 },
      { x: 7, y: 2, type: 'straight', rot: 0 },
      { x: 1, y: 3, type: 'straight', rot: 3 },
      { x: 2, y: 3, type: 'tee', rot: 3 },
      { x: 3, y: 3, type: 'tee', rot: 1 },
      { x: 4, y: 3, type: 'cross' },
      { x: 5, y: 3, type: 'straight', rot: 3 },
      { x: 6, y: 3, type: 'tee', rot: 3 },
      { x: 7, y: 3, type: 'elbow', rot: 0 },
      { x: 3, y: 4, type: 'straight', rot: 0 },
      { x: 4, y: 4, type: 'block' },
      { x: 6, y: 4, type: 'straight', rot: 0 },
      { x: 3, y: 5, type: 'straight', rot: 0 },
      { x: 6, y: 5, type: 'core' },
      { x: 3, y: 6, type: 'core' },
      { x: 6, y: 6, type: 'block' },
      { x: 0, y: 7, type: 'straight', rot: 0 },
      { x: 8, y: 7, type: 'block' },
    ],
    budget: 21, parMoves: 19, parTime: 240,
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

// Power-flow field for the M3 pulse visuals: BFS distances from the
// sources through mutually-connected wire ends (same traversal as
// computePowered), plus the parent edge each tile receives power
// through. Returns { dist: Map "x,y" -> hops, parent: Map "x,y" ->
// "x,y" } — sources have dist 0 and no parent. Cores are sinks: they
// receive a distance (pulses can travel INTO a lit core) but never
// pass power onward, so no tile's parent is ever a core. Pure and
// deterministic; the presentation layer animates pulses along the
// parent edges so live routing reads as energy moving source→core.
export function computePowerFlow(chamber, tiles) {
  const dist = new Map();
  const parent = new Map();
  const queue = [];
  for (const s of chamber.sources) {
    const key = s.x + ',' + s.y;
    if (!dist.has(key)) {
      dist.set(key, 0);
      queue.push(s);
    }
  }
  while (queue.length > 0) {
    const cur = queue.shift();
    const curTile = tiles[cur.y][cur.x];
    if (curTile.type === 'core') continue; // sink: receives, never forwards
    const curKey = cur.x + ',' + cur.y;
    for (const d of tileConnections(curTile)) {
      const nx = cur.x + DIRS[d].x;
      const ny = cur.y + DIRS[d].y;
      if (nx < 0 || ny < 0 || nx >= chamber.cols || ny >= chamber.rows) continue;
      const key = nx + ',' + ny;
      if (dist.has(key)) continue;
      const nextTile = tiles[ny][nx];
      if (!tileConnections(nextTile).includes(oppositeDir(d))) continue;
      dist.set(key, dist.get(curKey) + 1);
      parent.set(key, curKey);
      queue.push({ x: nx, y: ny });
    }
  }
  return { dist, parent };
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
// Exact minimum-tap solver: branch and bound over the rotation vector
// of rotatable tiles. Actions: rotate one tile (+90°). Returns
// { moves, path } — the fewest taps from the chamber's start rotations
// (solve) or from a live run's current rotations (solveFrom) — or null
// if unsolvable within budget. This is the decision bot's brain: real
// search decisions, replayed through the same tapTile() hook the
// player uses (tests/bot.js).
//
// Why not plain BFS: the rotation space is 4^n and M2 chambers reach
// n=15 with par 19 — level-order BFS exhausts memory long before it
// proves a par (measured: OOM at 2GB on chamber 8). Taps commute, so
// cost is additive per tile; two admissible lower bounds make the
// search tiny in practice:
//  - Dominator forced-taps bound: in the can-connect graph (adjacent
//    power-carrying cells; cores are sinks), a tile that dominates a
//    core must, in every winning vector, take power from a
//    non-dominated neighbour and pass it toward that core. The min
//    taps for each such tile to reach a rotation satisfying those
//    side constraints sums to a lower bound. For the shipped
//    tree-shaped chambers this bound equals par at the start state,
//    certifying optimality without search.
//  - Per-core Dijkstra bound: min additional taps to light the
//    hardest single core (shortest path where entering a tile costs
//    the taps to rotate it onto the path).
// An upper-bound solution is constructed first (union of per-core
// min-cost paths); DFS then proves nothing cheaper exists, or finds
// better. Tiles that can never be powered are excluded from search.
// A node cap guards pathological mid-run states: on cap, the best
// solution found so far (usually the construction) is returned.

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

// Lit-core count + powered count for a rotation vector, no tile clones.
function litInfoForRots(chamber, rotIndexByCell, rots) {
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
  return { lit, poweredCount: powered.size };
}

// Min taps to rotate a tile from curRot to a rotation whose
// connections include every side in `sides`. Infinity if impossible.
function tileCostFor(type, curRot, sides) {
  if (type === 'source' || type === 'core' || type === 'cross') return 0;
  if (type === 'block' || type === 'empty') return Infinity;
  let best = Infinity;
  for (let r = 0; r < 4; r++) {
    if (sides.every((s) => CONN_TABLE[type][r].includes(s))) {
      const d = ((r - curRot) % 4 + 4) % 4;
      if (d < best) best = d;
    }
  }
  return best;
}

// Dijkstra over (cell, entrySide) states from the sources: min
// additional taps to light each core from the given rotations.
// Optionally also returns, per core, the required sides per tile
// along one min-cost path (used to construct an upper-bound win).
function coreCosts(chamber, rotIndexByCell, rots, wantPaths) {
  const { cols, rows } = chamber;
  const N = cols * rows;
  const dist = new Array(N * 5).fill(Infinity);
  const prev = wantPaths ? new Array(N * 5).fill(-1) : null;
  const rotAt = (x, y) => {
    const idx = rotIndexByCell.get(x + ',' + y);
    return idx === undefined ? (chamber.tiles[y][x].rot || 0) : rots[idx];
  };
  for (const s of chamber.sources) dist[(s.y * cols + s.x) * 5 + 4] = 0;
  const done = new Array(N * 5).fill(false);
  for (;;) {
    let best = Infinity, bi = -1;
    for (let i = 0; i < N * 5; i++) if (!done[i] && dist[i] < best) { best = dist[i]; bi = i; }
    if (bi === -1) break;
    done[bi] = true;
    const cell = Math.floor(bi / 5), e = bi % 5;
    const ux = cell % cols, uy = Math.floor(cell / cols);
    const uTile = chamber.tiles[uy][ux];
    if (uTile.type === 'core') continue; // sink: no onward flow
    for (let d = 0; d < 4; d++) {
      const vx = ux + DIRS[d].x, vy = uy + DIRS[d].y;
      if (vx < 0 || vy < 0 || vx >= cols || vy >= rows) continue;
      const vTile = chamber.tiles[vy][vx];
      if (vTile.type === 'block' || vTile.type === 'empty') continue;
      const sides = e === 4 ? [d] : [e, d];
      const c = tileCostFor(uTile.type, rotAt(ux, uy), sides);
      if (!isFinite(c)) continue;
      const vi = (vy * cols + vx) * 5 + oppositeDir(d);
      if (dist[bi] + c < dist[vi]) { dist[vi] = dist[bi] + c; if (prev) prev[vi] = bi; }
    }
  }
  const costs = chamber.cores.map((c) => {
    let m = Infinity;
    for (let e = 0; e < 4; e++) m = Math.min(m, dist[(c.y * cols + c.x) * 5 + e]);
    return m;
  });
  let paths = null;
  if (wantPaths) {
    paths = chamber.cores.map((c) => {
      let be = -1, bd = Infinity;
      for (let e = 0; e < 4; e++) {
        const dd = dist[(c.y * cols + c.x) * 5 + e];
        if (dd < bd) { bd = dd; be = e; }
      }
      if (be === -1 || !isFinite(bd)) return null;
      const required = new Map(); // "x,y" -> Set of dirs the tile must connect
      let cur = (c.y * cols + c.x) * 5 + be;
      while (cur !== -1) {
        const cell = Math.floor(cur / 5);
        const x = cell % cols, y = Math.floor(cell / cols);
        const p = prev[cur];
        if (p === -1) break;
        const pcell = Math.floor(p / 5);
        const px = pcell % cols, py = Math.floor(pcell / cols);
        let d = -1;
        for (let dd = 0; dd < 4; dd++) if (px + DIRS[dd].x === x && py + DIRS[dd].y === y) d = dd;
        const pe = p % 5;
        const key = px + ',' + py;
        if (!required.has(key)) required.set(key, new Set());
        required.get(key).add(d);
        if (pe !== 4) required.get(key).add(pe);
        const key2 = x + ',' + y;
        if (!required.has(key2)) required.set(key2, new Set());
        required.get(key2).add(oppositeDir(d));
        cur = p;
      }
      return required;
    });
  }
  return { costs, paths };
}

// Dominator side constraints per rotatable tile (see solver header).
// Returns Map rotIndex -> array of side-sets; a winning rotation must
// connect at least one side from each set.
function buildForcedConstraints(chamber) {
  const { cols, rows } = chamber;
  const id = (x, y) => y * cols + x;
  const isNode = (x, y) => {
    const t = chamber.tiles[y][x].type;
    return t !== 'block' && t !== 'empty';
  };
  const nodes = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (isNode(x, y)) nodes.push(id(x, y));
  const nodeSet = new Set(nodes);
  const SRC = cols * rows; // super-source
  const succ = new Map(), pred = new Map();
  const addEdge = (a, b) => {
    if (!succ.has(a)) succ.set(a, []);
    if (!pred.has(b)) pred.set(b, []);
    succ.get(a).push(b); pred.get(b).push(a);
  };
  for (const s of chamber.sources) addEdge(SRC, id(s.x, s.y));
  for (const n of nodes) {
    const x = n % cols, y = Math.floor(n / cols);
    if (chamber.tiles[y][x].type === 'core') continue; // sink: no outgoing
    for (let d = 0; d < 4; d++) {
      const nx = x + DIRS[d].x, ny = y + DIRS[d].y;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      if (!nodeSet.has(id(nx, ny))) continue;
      addEdge(n, id(nx, ny));
    }
  }
  const all = [SRC, ...nodes];
  const reach = new Set([SRC]);
  const q = [SRC];
  while (q.length) {
    const u = q.pop();
    for (const v of succ.get(u) || []) if (!reach.has(v)) { reach.add(v); q.push(v); }
  }
  // Dominators by iterative intersection (graph is tiny).
  const dom = new Map();
  for (const n of all) dom.set(n, n === SRC ? new Set([SRC]) : new Set(reach));
  let changed = true;
  while (changed) {
    changed = false;
    for (const n of all) {
      if (n === SRC || !reach.has(n)) continue;
      const ps = (pred.get(n) || []).filter((p) => reach.has(p));
      if (!ps.length) continue;
      let inter = new Set(dom.get(ps[0]));
      for (const p of ps.slice(1)) inter = new Set([...inter].filter((x) => dom.get(p).has(x)));
      inter.add(n);
      if (inter.size !== dom.get(n).size || [...inter].some((x) => !dom.get(n).has(x))) {
        dom.set(n, inter); changed = true;
      }
    }
  }
  const strictlyDominates = (a, b) => a !== b && dom.get(b) && dom.get(b).has(a);
  function reachFrom(starts, removed) {
    const seen = new Set();
    const qq = [];
    for (const s of starts) if (s !== removed) { seen.add(s); qq.push(s); }
    while (qq.length) {
      const u = qq.pop();
      for (const v of succ.get(u) || []) if (v !== removed && !seen.has(v)) { seen.add(v); qq.push(v); }
    }
    return seen;
  }
  function canReach(target, removed) {
    const seen = new Set([target]);
    const qq = [target];
    while (qq.length) {
      const u = qq.pop();
      for (const p of pred.get(u) || []) if (p !== removed && !seen.has(p)) { seen.add(p); qq.push(p); }
    }
    return seen;
  }
  const constraints = new Map();
  chamber.rotatable.forEach((p, idx) => {
    const t = id(p.x, p.y);
    if (!reach.has(t)) { constraints.set(idx, []); return; }
    const dominatedCores = chamber.cores.filter((c) => strictlyDominates(t, id(c.x, c.y)));
    if (!dominatedCores.length) { constraints.set(idx, []); return; }
    const sets = [];
    const fromSrc = reachFrom([SRC], t);
    const entry = new Set();
    for (let d = 0; d < 4; d++) {
      const nx = p.x + DIRS[d].x, ny = p.y + DIRS[d].y;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      if (fromSrc.has(id(nx, ny))) entry.add(d);
    }
    if (entry.size) sets.push(entry);
    for (const c of dominatedCores) {
      const toCore = canReach(id(c.x, c.y), t);
      const s = new Set();
      for (let d = 0; d < 4; d++) {
        const nx = p.x + DIRS[d].x, ny = p.y + DIRS[d].y;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        if (toCore.has(id(nx, ny))) s.add(d);
      }
      if (s.size) sets.push(s);
    }
    constraints.set(idx, sets);
  });
  return constraints;
}

// Sum of per-tile min remaining taps to satisfy the dominator side
// constraints. Admissible: every winning vector satisfies them and
// taps are additive per tile.
function forcedBound(chamber, constraints, rots) {
  let sum = 0;
  for (const [idx, sets] of constraints) {
    if (!sets.length) continue;
    const p = chamber.rotatable[idx];
    const type = chamber.tiles[p.y][p.x].type;
    let best = Infinity;
    for (let r = 0; r < 4; r++) {
      const conns = CONN_TABLE[type][r];
      if (sets.every((s) => [...s].some((d) => conns.includes(d)))) {
        const d = ((r - rots[idx]) % 4 + 4) % 4;
        if (d < best) best = d;
      }
    }
    if (!isFinite(best)) return Infinity;
    sum += best;
  }
  return sum;
}

// Rotatable tiles that can ever be powered (reachable from a source
// through can-connect edges). Tapping any other tile can never help,
// so optimal solutions never tap them.
function usefulRotatableIdx(chamber) {
  const seen = new Set();
  const queue = [];
  for (const s of chamber.sources) { seen.add(s.x + ',' + s.y); queue.push(s); }
  const canConnect = (x, y, d) => {
    const t = chamber.tiles[y][x];
    for (let r = 0; r < 4; r++) if (CONN_TABLE[t.type][r].includes(d)) return true;
    return false;
  };
  while (queue.length) {
    const cur = queue.shift();
    if (chamber.tiles[cur.y][cur.x].type === 'core') continue;
    for (let d = 0; d < 4; d++) {
      if (!canConnect(cur.x, cur.y, d)) continue;
      const nx = cur.x + DIRS[d].x, ny = cur.y + DIRS[d].y;
      if (nx < 0 || ny < 0 || nx >= chamber.cols || ny >= chamber.rows) continue;
      if (!canConnect(nx, ny, oppositeDir(d))) continue;
      const key = nx + ',' + ny;
      if (seen.has(key)) continue;
      seen.add(key); queue.push({ x: nx, y: ny });
    }
  }
  return chamber.rotatable
    .map((p, i) => i)
    .filter((i) => seen.has(chamber.rotatable[i].x + ',' + chamber.rotatable[i].y));
}

const solverCache = new WeakMap();
function solverData(chamber) {
  let data = solverCache.get(chamber);
  if (!data) {
    data = {
      rotIndexByCell: new Map(chamber.rotatable.map((p, i) => [p.x + ',' + p.y, i])),
      searchIdx: usefulRotatableIdx(chamber),
      constraints: buildForcedConstraints(chamber),
    };
    solverCache.set(chamber, data);
  }
  return data;
}

const SOLVER_NODE_CAP = 1000000;

function solveFromRotations(chamber, startRots, maxDepth) {
  const totalCores = chamber.cores.length;
  const { rotIndexByCell, searchIdx, constraints } = solverData(chamber);

  if (litInfoForRots(chamber, rotIndexByCell, startRots).lit === totalCores) {
    return { moves: 0, path: [] };
  }

  // Upper-bound construction: union of per-core min-cost paths.
  let best = null;
  {
    const { costs, paths } = coreCosts(chamber, rotIndexByCell, startRots, true);
    if (costs.every(isFinite) && paths.every(Boolean)) {
      const required = new Map();
      for (const p of paths) {
        for (const [k, set] of p) {
          if (!required.has(k)) required.set(k, new Set());
          for (const d of set) required.get(k).add(d);
        }
      }
      const targetRots = [...startRots];
      let ok = true, total = 0;
      const path = [];
      for (const [k, set] of required) {
        const idx = rotIndexByCell.get(k);
        if (idx === undefined) continue;
        const [x, y] = k.split(',').map(Number);
        const type = chamber.tiles[y][x].type;
        let bestR = -1, bestD = Infinity;
        for (let r = 0; r < 4; r++) {
          if ([...set].every((s) => CONN_TABLE[type][r].includes(s))) {
            const d = ((r - startRots[idx]) % 4 + 4) % 4;
            if (d < bestD) { bestD = d; bestR = r; }
          }
        }
        if (bestR === -1) { ok = false; break; }
        targetRots[idx] = bestR;
        total += bestD;
        for (let i = 0; i < bestD; i++) path.push({ x, y });
      }
      if (ok && total <= maxDepth
        && litInfoForRots(chamber, rotIndexByCell, targetRots).lit === totalCores) {
        best = { moves: total, path };
      }
    }
  }
  const ub = () => (best ? best.moves : maxDepth + 1);

  // DFS branch and bound: prove the construction optimal or beat it.
  const seenAt = new Map(); // rotation code -> min taps visited
  let nodes = 0;
  const rots = [...startRots];
  const path = [];

  function dfs(g) {
    if (nodes > SOLVER_NODE_CAP) return;
    nodes++;
    if (g >= ub()) return;
    const { lit } = litInfoForRots(chamber, rotIndexByCell, rots);
    if (lit === totalCores) { best = { moves: g, path: [...path] }; return; }
    const hF = forcedBound(chamber, constraints, rots);
    if (!isFinite(hF) || g + hF >= ub()) return;
    const { costs } = coreCosts(chamber, rotIndexByCell, rots, false);
    const hD = Math.max(...costs);
    if (!isFinite(hD) || g + hD >= ub()) return;
    const code = encodeRots(rots);
    if (seenAt.has(code) && seenAt.get(code) <= g) return;
    seenAt.set(code, g);
    // Order candidate taps by resulting (lit cores, powered tiles).
    const cands = [];
    for (const i of searchIdx) {
      rots[i] = (rots[i] + 1) % 4;
      const r = litInfoForRots(chamber, rotIndexByCell, rots);
      rots[i] = (rots[i] + 3) % 4;
      cands.push({ i, lit: r.lit, pw: r.poweredCount });
    }
    cands.sort((a, b) => (b.lit - a.lit) || (b.pw - a.pw));
    for (const c of cands) {
      rots[c.i] = (rots[c.i] + 1) % 4;
      path.push({ x: chamber.rotatable[c.i].x, y: chamber.rotatable[c.i].y });
      dfs(g + 1);
      path.pop();
      rots[c.i] = (rots[c.i] + 3) % 4;
      if (nodes > SOLVER_NODE_CAP) return;
    }
  }
  dfs(0);
  return best;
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

// ---------------------------------------------------------------- endless
// Endless Trace (M4): seeded scaling chambers. endlessChamber(seed,
// depth) grows a wire tree from the source — the same tree shape the
// hand-crafted chambers use (spine + branches, cores as leaves) —
// with grid size, core count and tree length scaling with depth.
// A no-shortcut growth rule (a new cell may touch only its parent
// among tree cells) keeps the layout a clean tree: cores touch only
// their branch tile and no alternate route weakens the puzzle (the
// M2 design rule). Tile types come from tree degree (2 opposite =
// straight, 2 corner = elbow, 3 = tee, 4 = cross); rotations start
// scrambled off the solved state. The exact solver then certifies
// par, and the budget sits just above it — the same anti-flail
// tuning as the campaign (random taps spend the budget long before
// luck aligns every wire). Deterministic: same seed + depth always
// yields the same chamber. If generation ever exhausts its attempts
// (tiny grids at high depth), it falls back to a re-scrambled clone
// of a campaign chamber so Endless never dead-ends.

const ENDLESS_ACCENTS = ['#22e6ff', '#ff3df0', '#b26bff', '#3dff8e', '#ffd23d'];
const ENDLESS_HINTS = [
  'Work outward from the source, core by core.',
  'Every branch must reach its core. No route is optional.',
  'Trace the detour before you tap.',
  'Set the spine first, then the branches.',
  'Spend nothing twice — the budget tightens as you descend.',
];

export function endlessParams(depth) {
  const d = Math.max(1, Math.floor(depth) || 1);
  const cols = Math.min(9, 5 + Math.floor((d - 1) / 2));
  const rows = Math.min(8, 5 + Math.floor((d - 1) / 3));
  const targetCores = Math.min(5, 2 + Math.floor((d - 1) / 2));
  const targetCells = Math.min(cols * rows - 6, 9 + d * 2);
  const slack = d <= 2 ? 3 : 2;
  const minPar = 3 + d;
  return { depth: d, cols, rows, targetCores, targetCells, slack, minPar };
}

function rotationForDirs(type, dirs) {
  const want = new Set(dirs);
  for (let r = 0; r < 4; r++) {
    const conns = connectionsFor(type, r);
    if (conns.length === want.size && conns.every((d) => want.has(d))) return r;
  }
  return 0;
}

function growEndlessTree(rng, cols, rows, targetCells) {
  const src = { x: 0, y: Math.floor(rows / 2) };
  const key = (x, y) => x + ',' + y;
  const inTree = new Set([key(src.x, src.y)]);
  const cells = [src];
  const treeNeighbors = (x, y) => {
    const out = [];
    for (let d = 0; d < 4; d++) {
      const nx = x + DIRS[d].x, ny = y + DIRS[d].y;
      if (inTree.has(key(nx, ny))) out.push(d);
    }
    return out;
  };
  let guard = 0;
  while (cells.length < targetCells && guard++ < 600) {
    const parent = cells[Math.floor(rng() * cells.length)];
    const d = Math.floor(rng() * 4);
    const nx = parent.x + DIRS[d].x, ny = parent.y + DIRS[d].y;
    if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
    if (inTree.has(key(nx, ny))) continue;
    // No-shortcut rule: the candidate may touch only its parent.
    if (treeNeighbors(nx, ny).length !== 1) continue;
    inTree.add(key(nx, ny));
    cells.push({ x: nx, y: ny });
  }
  // Degree of each tree cell (dirs toward tree neighbours).
  const dirsByKey = new Map();
  for (const c of cells) dirsByKey.set(key(c.x, c.y), treeNeighbors(c.x, c.y));
  return { src, cells, dirsByKey, inTree };
}

export function endlessChamber(seed, depth) {
  const P = endlessParams(depth);
  const rng = mulberry32(((seed >>> 0) ^ Math.imul(P.depth, 0x9E3779B9)) >>> 0);
  const accent = ENDLESS_ACCENTS[(P.depth - 1) % ENDLESS_ACCENTS.length];
  const hint = ENDLESS_HINTS[(P.depth - 1) % ENDLESS_HINTS.length];

  for (let attempt = 0; attempt < 80; attempt++) {
    const { src, cells, dirsByKey, inTree } = growEndlessTree(rng, P.cols, P.rows, P.targetCells);
    if (cells.length < 8) continue;
    const leaves = cells.filter((c) => !(c.x === src.x && c.y === src.y) && dirsByKey.get(c.x + ',' + c.y).length === 1);
    if (leaves.length < P.targetCores || leaves.length > P.targetCores + 2) continue;

    const tiles = [];
    let ok = true;
    for (const c of cells) {
      const dirs = dirsByKey.get(c.x + ',' + c.y);
      if (c.x === src.x && c.y === src.y) { tiles.push({ x: c.x, y: c.y, type: 'source' }); continue; }
      if (dirs.length === 1) { tiles.push({ x: c.x, y: c.y, type: 'core' }); continue; }
      let type;
      if (dirs.length === 2) type = (dirs[0] + 2) % 4 === dirs[1] ? 'straight' : 'elbow';
      else if (dirs.length === 3) type = 'tee';
      else if (dirs.length === 4) type = 'cross';
      else { ok = false; break; }
      const solvedRot = type === 'cross' ? 0 : rotationForDirs(type, dirs);
      const offset = type === 'cross' ? 0 : 1 + Math.floor(rng() * 3); // 1..3: never starts solved on this tile
      tiles.push({ x: c.x, y: c.y, type, rot: (solvedRot + offset) % 4 });
    }
    if (!ok) continue;

    // Decoys: isolated wire tiles touching no tree cell (visual noise
    // the player must learn to ignore, as in the campaign chambers).
    const occupied = new Set(tiles.map((t) => t.x + ',' + t.y));
    const decoyCount = 1 + Math.floor(rng() * 2);
    for (let i = 0; i < decoyCount; i++) {
      for (let tries = 0; tries < 20; tries++) {
        const x = Math.floor(rng() * P.cols), y = Math.floor(rng() * P.rows);
        const k = x + ',' + y;
        if (occupied.has(k)) continue;
        let touchesTree = false;
        for (let d = 0; d < 4; d++) if (inTree.has((x + DIRS[d].x) + ',' + (y + DIRS[d].y))) touchesTree = true;
        if (touchesTree) continue;
        tiles.push({ x, y, type: rng() < 0.5 ? 'elbow' : 'straight', rot: Math.floor(rng() * 4) });
        occupied.add(k);
        break;
      }
    }
    // Blocks: inert obstacles on empty cells.
    const blockCount = 1 + Math.floor(rng() * 2);
    for (let i = 0; i < blockCount; i++) {
      for (let tries = 0; tries < 20; tries++) {
        const x = Math.floor(rng() * P.cols), y = Math.floor(rng() * P.rows);
        const k = x + ',' + y;
        if (occupied.has(k)) continue;
        tiles.push({ x, y, type: 'block' });
        occupied.add(k);
        break;
      }
    }

    const chamber = parseChamber({
      id: 1000 + P.depth,
      name: 'Depth ' + P.depth,
      hint,
      accent,
      cols: P.cols, rows: P.rows,
      tiles,
      budget: 999, parMoves: 0, parTime: 60,
    });
    // Start state must not already be won.
    const start = createRun(chamber);
    if (start.phase !== 'playing') continue;
    const sol = solve(chamber);
    // Par window: deep enough to be a real routing problem, capped so
    // early depths stay approachable while later depths can grow.
    if (!sol || sol.moves < P.minPar || sol.moves > 8 + P.depth * 3) continue;
    chamber.parMoves = sol.moves;
    chamber.budget = sol.moves + P.slack;
    chamber.parTime = 45 + sol.moves * 8;
    chamber.endless = { seed: seed >>> 0, depth: P.depth };
    return chamber;
  }

  // Fallback (never expected): re-scramble a campaign chamber with
  // the same rng so Endless always has a playable, solver-certified
  // chamber. Deterministic in seed + depth.
  const base = CHAMBERS[Math.min(CHAMBERS.length, P.depth) - 1];
  const tiles = [];
  for (const row of base.tiles) {
    for (const t of row) {
      if (t.type === 'empty') continue;
      const rot = ROTATABLE.has(t.type) ? (t.rot + 1 + Math.floor(rng() * 3)) % 4 : t.rot;
      tiles.push({ x: t.x, y: t.y, type: t.type, rot });
    }
  }
  const chamber = parseChamber({
    id: 1000 + P.depth, name: 'Depth ' + P.depth, hint, accent,
    cols: base.cols, rows: base.rows, tiles,
    budget: 999, parMoves: 0, parTime: 60,
  });
  const sol = solve(chamber) || { moves: base.parMoves };
  chamber.parMoves = sol.moves;
  chamber.budget = sol.moves + P.slack;
  chamber.parTime = 45 + sol.moves * 8;
  chamber.endless = { seed: seed >>> 0, depth: P.depth };
  return chamber;
}
