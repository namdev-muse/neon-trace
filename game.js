// Neon Trace v0.2.0 — game shell (Canvas 2D rendering, screens, feel).
// Pure sim lives in physics.js; this file owns presentation + input.
import {
  VERSION, CHAMBERS, chamberById, startRun, tapTile,
  solve, solveFrom, rankFor, coresLit, connectionsFor, DIRS,
} from './physics.js';

const SAVE_KEY = 'neon-trace-save-v1';
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

function defaultSave() {
  return {
    version: 1,
    best: {},
    unlocked: 1,
    settings: { volume: 0.8, shake: 1, music: true, sfx: true, flash: true, muted: false, textSize: 'normal', contrast: false },
  };
}
function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return defaultSave();
    const s = JSON.parse(raw);
    const d = defaultSave();
    return { ...d, ...s, settings: { ...d.settings, ...(s.settings || {}) } };
  } catch { return defaultSave(); }
}
const save = loadSave();
function persist() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* private mode */ }
}

// ------------------------------------------------------------------ audio
let audioCtx = null;
let masterGain = null;
let musicTimer = null;
let musicStep = 0;
const audioState = { hasAudio: false, musicOn: false, musicPlaying: false };

function ensureAudio() {
  if (audioCtx) { if (audioCtx.state === 'suspended') audioCtx.resume(); return; }
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = save.settings.muted ? 0 : save.settings.volume;
    masterGain.connect(audioCtx.destination);
    audioState.hasAudio = true;
  } catch { audioCtx = null; }
}
function tone(freq, dur, type = 'sine', vol = 0.2, when = 0, slideTo = null) {
  if (!audioCtx || !save.settings.sfx || save.settings.muted) return;
  const t = audioCtx.currentTime + when;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(g); g.connect(masterGain);
  osc.start(t); osc.stop(t + dur + 0.05);
}
const sfx = {
  tick() { tone(1200, 0.05, 'square', 0.06); },
  rotate() { tone(520, 0.1, 'triangle', 0.16, 0, 780); },
  denied() { tone(160, 0.16, 'sawtooth', 0.16); },
  core() { tone(880, 0.14, 'sine', 0.22); tone(1320, 0.18, 'sine', 0.16, 0.06); },
  win() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, 'triangle', 0.2, i * 0.09)); },
  lose() { tone(220, 0.3, 'sawtooth', 0.18); tone(147, 0.4, 'sawtooth', 0.16, 0.12); },
};
const CHORDS = [[220, 261.6, 329.6], [174.6, 220, 261.6], [130.8, 164.8, 196], [196, 246.9, 293.7]];
function musicLift() {
  // Generative music lifts with cores lit: base octave, +1 with one
  // core, +2 with two or more.
  const run = state.run || state.demoRun;
  const cores = run ? coresLit(run) : 0;
  return cores === 0 ? 1 : cores === 1 ? 2 : 4;
}
function musicTick() {
  if (!audioCtx || !save.settings.music || save.settings.muted) return;
  const chord = CHORDS[Math.floor(musicStep / 4) % CHORDS.length];
  const lift = musicLift();
  const note = chord[musicStep % chord.length] * lift;
  const t = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = 'sine';
  osc.frequency.value = note;
  g.gain.setValueAtTime(0.05, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
  osc.connect(g); g.connect(masterGain);
  osc.start(t); osc.stop(t + 0.55);
  musicStep++;
}
function setMusic(on) {
  save.settings.music = on;
  audioState.musicOn = on;
  if (on && audioCtx && !musicTimer) {
    musicTimer = setInterval(musicTick, 280);
    audioState.musicPlaying = true;
  } else if (!on && musicTimer) {
    clearInterval(musicTimer);
    musicTimer = null;
    audioState.musicPlaying = false;
  }
  persist();
}

// ------------------------------------------------------------------ state
const state = {
  phase: 'menu', // menu | chambers | howto | settings | playing | pause | complete | gameover
  chamberId: 1,
  run: null,
  demoRun: null,
  demoChamber: 1,
  demoTimer: 0,
  demoPath: [],
  autopilot: false,
  autopilotTimer: 0,
  autopilotPath: [],
  done: false,
  won: false,
  sessionUnlock: false,
  cursor: { x: 0, y: 0 },
};
const feel = {
  trauma: 0, timeScale: 1, slowMoT: 0, hitStopT: 0,
  flashT: 0, flashMax: 0, flashColor: '255,255,255', zoomT: 0,
  particles: [], pops: [], shockwaves: [],
  // Visual tile rotations: cumulative quarter-turns per cell, eased
  // toward the sim rotation so wires spin instead of snapping.
  visTurns: new Map(), // "x,y" -> { turns, angle }
  // Cumulative feedback-bundle counters: every game event fires its
  // bundle within the same frame as the input; the render check
  // asserts these move so no event can silently go dead.
  fxCounts: { tap: 0, core: 0, solve: 0, fail: 0, denied: 0 },
};
let dprCap = 2;
let fpsLowT = 0;
let fpsFrames = 0;
let fpsTime = 0;
let fpsShown = 0;

const $ = (id) => document.getElementById(id);
const screens = ['menu', 'chambers', 'howto', 'settings', 'pause', 'complete', 'gameover'];
function showScreen(name) {
  for (const s of screens) $(s).classList.toggle('hidden', s !== name);
  $('hud').classList.toggle('hidden', !(name === null || state.phase === 'playing' || state.phase === 'pause'));
  if (name === 'menu') refreshMenu();
  if (name === 'chambers') refreshChambers();
  const focusMap = { menu: 'btn-play', chambers: null, howto: 'btn-howto-back', settings: 'btn-settings-back', pause: 'btn-resume', complete: 'btn-next', gameover: 'btn-retry' };
  const f = focusMap[name];
  if (f) { const el = $(f); if (el) el.focus(); }
  if (name === 'chambers') {
    const first = document.querySelector('#chamber-grid .level-card:not(:disabled)');
    if (first) first.focus();
    const panel = document.querySelector('#chambers .panel');
    if (panel) panel.scrollTop = 0;
  }
}

function toast(msg, ms = 2200) {
  const el = $('hud-toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add('hidden'), ms);
}
function clearTransient() {
  $('hud-toast').classList.add('hidden');
  clearTimeout(toast._t);
  feel.pops.length = 0;
}

function refreshMenu() {
  const cleared = Object.keys(save.best).length;
  $('menu-best').textContent = cleared > 0 ? `${cleared} chamber${cleared === 1 ? '' : 's'} cleared` : 'No chambers cleared yet — Play starts Chamber 1.';
}
function refreshChambers() {
  const grid = $('chamber-grid');
  grid.innerHTML = '';
  for (const c of CHAMBERS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'level-card';
    const locked = c.id > save.unlocked && !state.sessionUnlock;
    b.disabled = locked;
    const best = save.best[c.id];
    b.innerHTML = `<span class="card-name">${c.id}. ${c.name}</span>` +
      (locked ? '<span class="card-best">Locked</span>' :
        best ? `<span class="card-best">Best ${best.score}</span><span class="card-rank rank-${best.rank}">RANK ${best.rank}</span>` :
        '<span class="card-best">Not cleared</span>');
    b.addEventListener('click', () => { sfx.tick(); startChamber(c.id); });
    b.addEventListener('mouseenter', () => sfx.tick());
    grid.appendChild(b);
  }
}

// ------------------------------------------------------------------ visual rotations
function resetVisTurns(run) {
  feel.visTurns.clear();
  for (const row of run.tiles) {
    for (const t of row) {
      feel.visTurns.set(t.x + ',' + t.y, { turns: t.rot, angle: t.rot * Math.PI / 2 });
    }
  }
}
function noteTapVisual(x, y) {
  const key = x + ',' + y;
  const v = feel.visTurns.get(key);
  if (v) v.turns += 1;
}
function visAngleFor(tile) {
  const v = feel.visTurns.get(tile.x + ',' + tile.y);
  return v ? v.angle : tile.rot * Math.PI / 2;
}

// ------------------------------------------------------------------ run control
function beginRun(run) {
  state.run = run;
  state.chamberId = run.chamber.id;
  state.phase = 'playing';
  state.done = false;
  state.won = false;
  state.autopilotPath = [];
  state.autopilotTimer = 0;
  state.cursor = { ...run.chamber.rotatable[0] };
  clearTransient();
  resetVisTurns(run);
  showScreen(null);
  $('hud').classList.remove('hidden');
  updateHud();
  toast(run.chamber.hint, 3400);
  if (save.settings.music) setMusic(true);
}

function startChamber(id) {
  ensureAudio();
  const run = startRun(id);
  if (!run) return;
  beginRun(run);
}

function restartCurrent() {
  startChamber(state.chamberId);
}

function fireFailBundle(run) {
  feel.fxCounts.fail++;
  sfx.lose();
  feel.trauma = Math.min(1, feel.trauma + 0.6);
  feel.flashColor = '255,60,60';
  feel.flashT = save.settings.flash ? 0.35 : 0;
  feel.flashMax = 0.35;
  const src = run.chamber.sources[0];
  burst(src.x + 0.5, src.y + 0.5, '#ff3df0', 24);
  if (run.score > 0) feel.pops.push({ x: run.chamber.cols / 2, y: 1.2, text: '+' + run.score, t: 0 });
}
function endRun() {
  const run = state.run;
  if (!run) return;
  state.done = true;
  state.won = run.phase === 'won';
  if (run.phase === 'won') {
    const rank = rankFor(run);
    const prev = save.best[run.chamber.id];
    if (!prev || run.score > prev.score) {
      save.best[run.chamber.id] = { score: run.score, moves: run.moves, time: Math.round(run.time * 10) / 10, rank };
    }
    if (run.chamber.id >= save.unlocked) save.unlocked = Math.min(CHAMBERS.length, run.chamber.id + 1);
    persist();
    // Solve bundle: hit-stop + slow-mo + flash + zoom + shockwaves
    // + gold bursts on every core + the score as a number pop.
    feel.fxCounts.solve++;
    sfx.win();
    feel.hitStopT = 0.12;
    feel.slowMoT = 0.5;
    feel.flashColor = '255,255,255';
    feel.flashT = save.settings.flash ? 0.4 : 0;
    feel.flashMax = 0.4;
    feel.zoomT = 0.4;
    for (const c of run.chamber.cores) {
      feel.shockwaves.push({ x: c.x + 0.5, y: c.y + 0.5, t: 0, life: 0.6 });
      burst(c.x + 0.5, c.y + 0.5, '#ffd23d', 18);
    }
    feel.pops.push({ x: run.chamber.cols / 2, y: 1.2, text: '+' + run.score, t: 0 });
    setTimeout(() => {
      if (state.phase !== 'playing' || state.run !== run) return;
      state.phase = 'complete';
      const isLast = run.chamber.id >= CHAMBERS.length;
      const rank = rankFor(run);
      $('complete-title').textContent = isLast ? 'All Chambers Clear' : 'Chamber Clear';
      $('complete-rank').textContent = 'RANK ' + rank;
      $('complete-rank').className = 'rank-' + rank;
      $('complete-score').textContent = 'Score ' + run.score;
      $('complete-detail').textContent = `${run.chamber.name} cleared in ${run.moves} moves (par ${run.chamber.parMoves})`;
      const parts = run.scoreParts;
      $('complete-parts').textContent = parts
        ? `Clear ${parts.clear} + Cores ${parts.cores} + Efficiency ${parts.efficiency} + Time ${parts.time} = ${run.score}`
        : '';
      $('btn-next').classList.toggle('hidden', isLast);
      $('btn-next').disabled = isLast;
      $('btn-next').textContent = 'Next Chamber';
      showScreen('complete');
      if (isLast) $('btn-complete-menu').focus();
    }, 1500);
  } else {
    fireFailBundle(run);
    setTimeout(() => {
      if (state.phase !== 'playing' || state.run !== run) return;
      state.phase = 'gameover';
      $('gameover-title').textContent = 'Out of Moves';
      $('gameover-detail').textContent = `${run.chamber.name}: no moves left. ${coresLit(run)}/${run.chamber.cores.length} cores lit in ${run.moves} moves. Score ${run.score}.`;
      $('btn-retry').textContent = 'Try Again';
      showScreen('gameover');
    }, 1200);
  }
}

function quitToMenu() {
  state.phase = 'menu';
  state.run = null;
  state.autopilot = false;
  clearTransient();
  showScreen('menu');
}

function formatTime(t) {
  const s = Math.floor(t);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
function updateHud() {
  const run = state.run;
  if (!run) return;
  // HUD shows current chamber state only (Tide lesson).
  $('hud-chamber').textContent = `Chamber ${run.chamber.id}: ${run.chamber.name}`;
  $('hud-cores').textContent = `Cores ${coresLit(run)}/${run.chamber.cores.length}`;
  const left = run.chamber.budget - run.moves;
  $('hud-moves').textContent = `Moves left ${left}`;
  const fill = $('hud-moves-fill');
  fill.style.width = `${Math.max(0, (left / run.chamber.budget) * 100)}%`;
  fill.classList.toggle('low', left <= 1);
  $('hud-time').textContent = `Time ${formatTime(run.time)}`;
  $('hud-score').textContent = `Score ${run.score}`;
}

// ------------------------------------------------------------------ input
const DENIED_TEXT = {
  fixed: 'That tile never rotates.',
  bounds: 'Outside the chamber.',
  budget: 'No moves left.',
  none: 'Chamber over.',
};
function tryTap(x, y) {
  const run = state.run;
  if (!run || state.phase !== 'playing') return false;
  state.cursor = { x, y };
  const ok = tapTile(run, x, y);
  if (!ok) {
    feel.fxCounts.denied++;
    sfx.denied();
    // Every denied tap names its reason — never silence (Tide lesson).
    toast(DENIED_TEXT[run.deniedReason] || 'Tap denied.');
    return false;
  }
  // Tap bundle: sound + wire spin + spark puff at the tile, all in
  // the same frame as input.
  feel.fxCounts.tap++;
  sfx.rotate();
  noteTapVisual(x, y);
  burst(x + 0.5, y + 0.5, '#7df2ff', 6);
  if (run.lastTap && run.lastTap.newlyLit.length > 0) {
    for (const idx of run.lastTap.newlyLit) {
      feel.fxCounts.core++;
      const c = run.chamber.cores[idx];
      burst(c.x + 0.5, c.y + 0.5, '#ffd23d', 18);
      feel.pops.push({ x: c.x + 0.5, y: c.y, text: 'CORE', t: 0 });
    }
    sfx.core();
    feel.trauma = Math.min(1, feel.trauma + 0.1);
    if (run.phase !== 'won') toast(`Core lit — ${coresLit(run)}/${run.chamber.cores.length}`);
  }
  updateHud();
  if (run.phase !== 'playing') endRun();
  return true;
}

function cellFromEvent(ev) {
  const run = state.run;
  if (!run) return null;
  const rect = canvas.getBoundingClientRect();
  const sx = (ev.clientX - rect.left) * (canvas.width / rect.width);
  const sy = (ev.clientY - rect.top) * (canvas.height / rect.height);
  const layout = computeLayout(run.chamber);
  const gx = Math.floor((sx - layout.ox) / layout.cell);
  const gy = Math.floor((sy - layout.oy) / layout.cell);
  if (gx < 0 || gy < 0 || gx >= run.chamber.cols || gy >= run.chamber.rows) return null;
  return { x: gx, y: gy };
}
canvas.addEventListener('pointerdown', (ev) => {
  ensureAudio();
  if (state.phase !== 'playing') return;
  const cell = cellFromEvent(ev);
  if (cell) tryTap(cell.x, cell.y);
});

window.addEventListener('keydown', (ev) => {
  ensureAudio();
  const k = ev.key;
  if (k === 'm' || k === 'M') {
    save.settings.muted = !save.settings.muted;
    if (masterGain) masterGain.gain.value = save.settings.muted ? 0 : save.settings.volume;
    persist();
    return;
  }
  if (state.phase === 'playing') {
    if (k === 'p' || k === 'P' || k === 'Escape') { pauseGame(); return; }
    if (k === 'r' || k === 'R') { restartCurrent(); return; }
    if (ev.repeat) return; // discrete taps only — never a hold
    const run = state.run;
    if (!run) return;
    if (k === 'ArrowLeft' || k === 'a' || k === 'A') {
      ev.preventDefault();
      state.cursor.x = Math.max(0, state.cursor.x - 1);
    } else if (k === 'ArrowRight' || k === 'd' || k === 'D') {
      ev.preventDefault();
      state.cursor.x = Math.min(run.chamber.cols - 1, state.cursor.x + 1);
    } else if (k === 'ArrowUp' || k === 'w' || k === 'W') {
      ev.preventDefault();
      state.cursor.y = Math.max(0, state.cursor.y - 1);
    } else if (k === 'ArrowDown' || k === 's' || k === 'S') {
      ev.preventDefault();
      state.cursor.y = Math.min(run.chamber.rows - 1, state.cursor.y + 1);
    } else if (k === ' ' || k === 'Enter') {
      ev.preventDefault();
      tryTap(state.cursor.x, state.cursor.y);
    }
  } else if (state.phase === 'pause' && (k === 'p' || k === 'P' || k === 'Escape' || k === 'Enter')) {
    resumeGame();
  }
});

function pauseGame() {
  if (state.phase !== 'playing') return;
  state.phase = 'pause';
  showScreen('pause');
}
function resumeGame() {
  if (state.phase !== 'pause') return;
  state.phase = 'playing';
  showScreen(null);
  $('hud').classList.remove('hidden');
}

// Buttons (hover tick + press feedback via CSS).
function bind(id, fn) {
  const el = $(id);
  el.addEventListener('click', () => { ensureAudio(); sfx.tick(); fn(); });
  el.addEventListener('mouseenter', () => sfx.tick());
}
bind('btn-play', () => startChamber(Math.min(save.unlocked, CHAMBERS.length)));
bind('btn-chambers', () => { state.phase = 'chambers'; showScreen('chambers'); });
bind('btn-howto', () => { state.phase = 'howto'; showScreen('howto'); });
bind('btn-settings', () => { state.phase = 'settings'; showScreen('settings'); });
bind('btn-chambers-back', () => { state.phase = 'menu'; showScreen('menu'); });
bind('btn-howto-back', () => { state.phase = 'menu'; showScreen('menu'); });
bind('btn-settings-back', () => { state.phase = 'menu'; showScreen('menu'); });
bind('btn-pause', () => pauseGame());
bind('btn-resume', () => resumeGame());
bind('btn-restart', () => restartCurrent());
bind('btn-quit', () => quitToMenu());
bind('btn-next', () => startChamber(Math.min(state.chamberId + 1, CHAMBERS.length)));
bind('btn-complete-menu', () => quitToMenu());
bind('btn-retry', () => startChamber(state.chamberId));
bind('btn-gameover-menu', () => quitToMenu());

// Settings wiring.
function applySettings() {
  const s = save.settings;
  $('set-volume').value = Math.round(s.volume * 100);
  $('set-shake').value = Math.round(s.shake * 100);
  $('set-music').checked = s.music;
  $('set-sfx').checked = s.sfx;
  $('set-flash').checked = s.flash;
  $('set-textlarge').checked = s.textSize === 'large';
  $('set-contrast').checked = s.contrast;
  document.body.classList.toggle('text-large', s.textSize === 'large');
  document.body.classList.toggle('high-contrast', s.contrast);
  if (masterGain) masterGain.gain.value = s.muted ? 0 : s.volume;
}
$('set-volume').addEventListener('input', (e) => { save.settings.volume = e.target.value / 100; applySettings(); persist(); });
$('set-shake').addEventListener('input', (e) => { save.settings.shake = e.target.value / 100; persist(); });
$('set-music').addEventListener('change', (e) => setMusic(e.target.checked));
$('set-sfx').addEventListener('change', (e) => { save.settings.sfx = e.target.checked; persist(); });
$('set-flash').addEventListener('change', (e) => { save.settings.flash = e.target.checked; persist(); });
$('set-textlarge').addEventListener('change', (e) => { save.settings.textSize = e.target.checked ? 'large' : 'normal'; applySettings(); persist(); });
$('set-contrast').addEventListener('change', (e) => { save.settings.contrast = !!e.target.checked; applySettings(); persist(); });

// ------------------------------------------------------------------ particles
function burst(gx, gy, color, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 0.5 + Math.random() * 2.5;
    feel.particles.push({
      x: gx, y: gy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
      t: 0, life: 0.4 + Math.random() * 0.4, color,
    });
  }
  if (feel.particles.length > 400) feel.particles.splice(0, feel.particles.length - 400);
}

// ------------------------------------------------------------------ layout + render
function computeLayout(chamber) {
  const W = canvas.width;
  const H = canvas.height;
  const portrait = H > W;
  // Portrait framing: trim side padding to grow the cells and centre
  // the chamber below the HUD. On menu screens the demo chamber uses
  // the full height so the live game reads around the panel.
  const menuMode = state.phase === 'menu' || state.phase === 'chambers' || state.phase === 'howto' || state.phase === 'settings';
  const sidePad = portrait ? 0.4 : 1;
  const bottomReserve = menuMode ? 0 : Math.round(H * 0.04);
  const cell = Math.floor(Math.min(W / (chamber.cols + sidePad), (H - bottomReserve) / (chamber.rows + 2.2)));
  const gw = cell * chamber.cols;
  const gh = cell * chamber.rows;
  const hudReserve = portrait ? Math.round(H * 0.14) : 0;
  const oy = portrait
    ? hudReserve + (H - hudReserve - bottomReserve - gh) / 2
    : (H - bottomReserve - gh) / 2 + cell * 0.4;
  return { cell, ox: (W - gw) / 2, oy, gw, gh, portrait };
}

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
}
window.addEventListener('resize', resize);

// Base wire direction angles (canvas coords, y south): N up, E right.
const DIR_ANGLES = [-Math.PI / 2, 0, Math.PI / 2, Math.PI];

function drawWires(run, tile, cx, cy, cell) {
  const powered = run.powered.has(tile.x + ',' + tile.y);
  const accent = run.chamber.accent;
  const base = connectionsFor(tile.type, 0);
  if (base.length === 0) return;
  const angle = visAngleFor(tile);
  ctx.lineCap = 'round';
  // Glow underlay for powered wires.
  if (powered) {
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = cell * 0.26;
    ctx.beginPath();
    for (const d of base) {
      const a = DIR_ANGLES[d] + angle;
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * cell * 0.5, cy + Math.sin(a) * cell * 0.5);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.strokeStyle = powered ? accent : '#3d3d75';
  ctx.lineWidth = cell * (powered ? 0.14 : 0.11);
  ctx.beginPath();
  for (const d of base) {
    const a = DIR_ANGLES[d] + angle;
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * cell * 0.5, cy + Math.sin(a) * cell * 0.5);
  }
  ctx.stroke();
  // Centre hub.
  ctx.fillStyle = powered ? '#ffffff' : '#5555aa';
  ctx.beginPath();
  ctx.arc(cx, cy, cell * 0.09, 0, Math.PI * 2);
  ctx.fill();
}

function draw(run, dt) {
  const W = canvas.width;
  const H = canvas.height;
  ctx.fillStyle = '#070718';
  ctx.fillRect(0, 0, W, H);
  // Backdrop: soft nebula glow + deterministic starfield so letterbox
  // bands read as sky, not dead space.
  const now = performance.now() / 1000;
  const glow = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) * 0.7);
  glow.addColorStop(0, 'rgba(34, 34, 90, 0.55)');
  glow.addColorStop(0.6, 'rgba(12, 12, 40, 0.25)');
  glow.addColorStop(1, 'rgba(7, 7, 24, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#c7d2fe';
  for (let i = 0; i < 110; i++) {
    const sx = ((i * 7919) % 1000) / 1000 * W;
    const sy = ((i * 104729) % 1000) / 1000 * H;
    ctx.globalAlpha = 0.15 + 0.3 * (0.5 + 0.5 * Math.sin(now * (0.5 + (i % 5) * 0.25) + i * 1.7));
    ctx.beginPath();
    ctx.arc(sx, sy, 0.7 + (i % 3) * 0.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  if (!run) return;
  const chamber = run.chamber;
  const { cell, ox, oy } = computeLayout(chamber);
  const px = (gx) => ox + gx * cell;
  const py = (gy) => oy + gy * cell;

  // Shake + zoom punch.
  const shakeAmp = feel.trauma * feel.trauma * 14 * save.settings.shake;
  const sx = (Math.random() - 0.5) * 2 * shakeAmp;
  const sy = (Math.random() - 0.5) * 2 * shakeAmp;
  ctx.save();
  ctx.translate(W / 2 + sx, H / 2 + sy);
  const zoom = 1 + (feel.zoomT > 0 ? feel.zoomT * 0.06 : 0);
  ctx.scale(zoom, zoom);
  ctx.translate(-W / 2, -H / 2);

  // Grid.
  ctx.strokeStyle = 'rgba(80, 80, 200, 0.25)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= chamber.cols; x++) {
    ctx.beginPath(); ctx.moveTo(px(x), py(0)); ctx.lineTo(px(x), py(chamber.rows)); ctx.stroke();
  }
  for (let y = 0; y <= chamber.rows; y++) {
    ctx.beginPath(); ctx.moveTo(px(0), py(y)); ctx.lineTo(px(chamber.cols), py(y)); ctx.stroke();
  }
  ctx.strokeStyle = chamber.accent;
  ctx.lineWidth = 3;
  ctx.strokeRect(px(0), py(0), cell * chamber.cols, cell * chamber.rows);

  // Tiles: blocks first, then wires, then source/cores on top.
  for (const row of run.tiles) {
    for (const t of row) {
      if (t.type !== 'block') continue;
      ctx.fillStyle = '#2a2a5e';
      ctx.fillRect(px(t.x) + 2, py(t.y) + 2, cell - 4, cell - 4);
      ctx.strokeStyle = '#5555aa';
      ctx.lineWidth = 1;
      ctx.strokeRect(px(t.x) + 2, py(t.y) + 2, cell - 4, cell - 4);
    }
  }
  for (const row of run.tiles) {
    for (const t of row) {
      if (t.type === 'block' || t.type === 'empty') continue;
      drawWires(run, t, px(t.x + 0.5), py(t.y + 0.5), cell);
    }
  }

  // Sources (pulsing nodes).
  for (const s of chamber.sources) {
    const cx = px(s.x + 0.5), cy = py(s.y + 0.5);
    const pulse = 1 + 0.12 * Math.sin(now * 5);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, cell * 0.3 * pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = chamber.accent;
    ctx.beginPath();
    ctx.arc(cx, cy, cell * 0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, cell * 0.08, 0, Math.PI * 2);
    ctx.fill();
  }

  // Cores (gold diamonds when lit, dim outlines when dark).
  chamber.cores.forEach((c, i) => {
    const lit = run.powered.has(c.x + ',' + c.y);
    const cx = px(c.x + 0.5), cy = py(c.y + 0.5);
    const r = cell * (lit ? 0.3 + 0.03 * Math.sin(now * 4 + i) : 0.24);
    ctx.strokeStyle = lit ? '#ffd23d' : 'rgba(255,210,61,0.45)';
    ctx.fillStyle = lit ? 'rgba(255,210,61,0.55)' : 'rgba(255,210,61,0.08)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r, cy); ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r, cy);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    if (lit) {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cx, cy, cell * 0.07, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  // Keyboard cursor (playing only).
  if (state.phase === 'playing' && state.run === run) {
    ctx.strokeStyle = '#ffd23d';
    ctx.lineWidth = 3;
    ctx.strokeRect(px(state.cursor.x) + 3, py(state.cursor.y) + 3, cell - 6, cell - 6);
  }

  // Shockwave rings (grid space).
  for (const s of feel.shockwaves) {
    const k = s.t / s.life;
    ctx.globalAlpha = Math.max(0, 1 - k) * 0.8;
    ctx.strokeStyle = '#ffd23d';
    ctx.lineWidth = Math.max(1, cell * 0.08 * (1 - k));
    ctx.beginPath();
    ctx.arc(px(s.x), py(s.y), k * cell * 5, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Particles (grid space).
  for (const p of feel.particles) {
    ctx.globalAlpha = Math.max(0, 1 - p.t / p.life);
    ctx.fillStyle = p.color;
    ctx.fillRect(px(p.x) - 2, py(p.y) - 2, 4, 4);
  }
  ctx.globalAlpha = 1;

  // Score pops.
  ctx.font = `bold ${Math.max(14, cell * 0.4)}px sans-serif`;
  ctx.textAlign = 'center';
  for (const pop of feel.pops) {
    ctx.globalAlpha = Math.max(0, 1 - pop.t / 0.9);
    ctx.fillStyle = '#ffd23d';
    ctx.fillText(pop.text, px(pop.x), py(pop.y) - pop.t * 30);
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  // Flash overlay.
  if (feel.flashT > 0 && save.settings.flash) {
    ctx.fillStyle = `rgba(${feel.flashColor},${(feel.flashT / Math.max(0.01, feel.flashMax)) * 0.35})`;
    ctx.fillRect(0, 0, W, H);
  }
}

// ------------------------------------------------------------------ main loop
let lastT = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const rawDt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;

  // FPS guard: sustained <28fps drops the DPR cap.
  fpsFrames++; fpsTime += rawDt;
  if (fpsTime >= 1) {
    fpsShown = Math.round(fpsFrames / fpsTime);
    fpsFrames = 0; fpsTime = 0;
    if (fpsShown < 28 && dprCap > 1) { fpsLowT++; if (fpsLowT >= 2) triggerFpsGuard(); }
    else fpsLowT = 0;
    const pr = $('perf-readout');
    if (pr) pr.textContent = `${fpsShown} fps · render scale ${dprCap}x${dprCap < 2 ? ' · FPS guard active' : ''}`;
  }

  // Feel timers run on real seconds.
  feel.trauma = Math.max(0, feel.trauma - rawDt * 1.6);
  feel.flashT = Math.max(0, feel.flashT - rawDt);
  feel.zoomT = Math.max(0, feel.zoomT - rawDt);
  feel.slowMoT = Math.max(0, feel.slowMoT - rawDt);
  feel.hitStopT = Math.max(0, feel.hitStopT - rawDt);
  feel.timeScale = feel.hitStopT > 0 ? 0.05 : (feel.slowMoT > 0 ? 0.35 : 1);
  for (let i = feel.particles.length - 1; i >= 0; i--) {
    const p = feel.particles[i];
    p.t += rawDt; p.x += p.vx * rawDt; p.y += p.vy * rawDt;
    if (p.t >= p.life) feel.particles.splice(i, 1);
  }
  for (let i = feel.pops.length - 1; i >= 0; i--) {
    feel.pops[i].t += rawDt;
    if (feel.pops[i].t >= 0.9) feel.pops.splice(i, 1);
  }
  for (let i = feel.shockwaves.length - 1; i >= 0; i--) {
    feel.shockwaves[i].t += rawDt;
    if (feel.shockwaves[i].t >= feel.shockwaves[i].life) feel.shockwaves.splice(i, 1);
  }

  // Ease visual wire rotations toward their cumulative targets.
  for (const v of feel.visTurns.values()) {
    const target = v.turns * Math.PI / 2;
    const diff = target - v.angle;
    if (Math.abs(diff) < 0.001) v.angle = target;
    else v.angle += diff * Math.min(1, rawDt * 14);
  }

  const dt = rawDt * feel.timeScale;

  if (state.phase === 'playing' && state.run) {
    state.run.time += dt;
    // HUD clock ticks with the run (current state only — resets with
    // every chamber; text set only when the displayed second changes).
    const timeText = `Time ${formatTime(state.run.time)}`;
    const timeEl = $('hud-time');
    if (timeEl.textContent !== timeText) timeEl.textContent = timeText;
    if (state.autopilot) {
      state.autopilotTimer -= rawDt;
      if (state.autopilotTimer <= 0) {
        if (state.autopilotPath.length === 0 && state.run.phase === 'playing') {
          const sol = solveFrom(state.run);
          state.autopilotPath = sol ? [...sol.path] : [];
        }
        const next = state.autopilotPath.shift();
        if (next !== undefined) { tryTap(next.x, next.y); state.autopilotTimer = 0.45; }
      }
    }
    draw(state.run, dt);
  } else if (state.phase === 'menu' || state.phase === 'chambers' || state.phase === 'howto' || state.phase === 'settings') {
    // Live attract demo: the solver plays each chamber behind the
    // menu, cycling through all chambers. The solution path is solved ONCE
    // per chamber and replayed tap by tap — re-solving every step
    // would saturate the main thread on the largest chamber.
    if (!state.demoRun) {
      state.demoRun = startRun(state.demoChamber);
      resetVisTurns(state.demoRun);
      const sol = solve(state.demoRun.chamber);
      state.demoPath = sol ? [...sol.path] : [];
      state.demoTimer = 0.8;
    }
    state.demoTimer -= rawDt;
    if (state.demoTimer <= 0) {
      if (state.demoRun.phase === 'won' || state.demoRun.phase === 'lost' || state.demoPath.length === 0) {
        state.demoChamber = state.demoChamber >= CHAMBERS.length ? 1 : state.demoChamber + 1;
        state.demoRun = startRun(state.demoChamber);
        resetVisTurns(state.demoRun);
        const sol = solve(state.demoRun.chamber);
        state.demoPath = sol ? [...sol.path] : [];
        state.demoTimer = 1.1;
      } else {
        const next = state.demoPath.shift();
        tapTile(state.demoRun, next.x, next.y);
        noteTapVisual(next.x, next.y);
        state.demoTimer = 0.8;
      }
    }
    draw(state.demoRun, dt);
  } else if (state.run) {
    draw(state.run, dt);
  }
}

function triggerFpsGuard() {
  if (dprCap <= 1) return;
  dprCap = 1;
  resize();
}

// ------------------------------------------------------------------ hooks (tests + playtests)
function info() {
  const run = state.run || state.demoRun;
  if (!run) return { time: 0, cores: 0, total: 0, moves: 0, score: 0, phase: 'menu', cursor: { x: 0, y: 0 }, poweredCount: 0 };
  const layout = computeLayout(run.chamber);
  return {
    time: run.time,
    cores: coresLit(run),
    total: run.chamber.cores.length,
    moves: run.moves,
    score: run.score,
    phase: run.phase,
    cursor: { ...state.cursor },
    poweredCount: run.powered.size,
    layout: { cell: layout.cell, ox: layout.ox, oy: layout.oy, gw: layout.gw, gh: layout.gh, portrait: layout.portrait, W: canvas.width, H: canvas.height },
  };
}

window.__trace = {
  version: VERSION,
  state,
  save,
  get dprCap() { return dprCap; },
  fps: () => ({ fps: fpsShown, dprCap, guardActive: dprCap < 2 }),
  chambers: () => CHAMBERS.map((c) => ({ id: c.id, name: c.name })),
  info,
  feel: () => ({
    trauma: feel.trauma, timeScale: feel.timeScale, flashT: feel.flashT, flashMax: feel.flashMax,
    zoomT: feel.zoomT, slowMoT: feel.slowMoT, particlesAlive: feel.particles.length,
    pops: feel.pops.length, shockwaves: feel.shockwaves.length,
    shakeSetting: save.settings.shake,
    shakeAmp: feel.trauma * feel.trauma * 14 * save.settings.shake,
    flashEnabled: save.settings.flash,
    fxCounts: { ...feel.fxCounts },
  }),
  audio: () => ({ ...audioState, musicOn: save.settings.music, lift: musicLift() }),
  startChamber,
  tap: (x, y) => tryTap(x, y),
  autopilot: (on) => { state.autopilot = !!on; state.autopilotPath = []; state.autopilotTimer = 0; },
  pause: pauseGame,
  resume: resumeGame,
  quitToMenu,
  setShake: (v) => { save.settings.shake = v; persist(); },
  setFlash: (v) => { save.settings.flash = !!v; persist(); },
  setMusic,
  setTextSize: (v) => { save.settings.textSize = v; applySettings(); persist(); },
  setContrast: (v) => { save.settings.contrast = !!v; applySettings(); persist(); },
  triggerFpsGuard,
  debugFlash: () => { feel.flashT = 0.3; feel.flashMax = 0.3; },
  debugToast: (msg, ms) => toast(msg, ms),
};

// ------------------------------------------------------------------ boot
resize();
applySettings();
// Create the attract demo before the first frame so the menu's first
// paint already shows the live chamber.
state.demoRun = startRun(state.demoChamber);
resetVisTurns(state.demoRun);
{ const sol = solve(state.demoRun.chamber); state.demoPath = sol ? [...sol.path] : []; }
state.demoTimer = 0.8;
{ const pr = $('perf-readout'); if (pr) pr.textContent = '— fps · render scale 2x'; }
const params = new URLSearchParams(location.search);
if (params.get('unlock') === '1') state.sessionUnlock = true;
const deepChamber = parseInt(params.get('chamber') || '', 10);
if (deepChamber >= 1 && deepChamber <= CHAMBERS.length) {
  state.sessionUnlock = true;
  startChamber(deepChamber);
} else {
  state.phase = 'menu';
  showScreen('menu');
}
requestAnimationFrame(frame);
