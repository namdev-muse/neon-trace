// Neon Trace v0.5.0 — headless browser render check.
// Serves the game dir over local HTTP, loads it in a headless browser,
// and asserts the M5 build by hook and by eye:
//   - the menu renders over a LIVE demo (the solver plays chambers
//     behind the menu), with no version/engine text anywhere the
//     player can see, one clear primary Play action, and 12 chamber
//     cards
//   - Play starts chamber 1 with the HUD; tapping a wire rotates it
//     (move counted, tap bundle fired) and power visibly routes
//     (powered count grows toward the cores)
//   - named denied cues: tapping the source names the reason (Tide
//     lesson), never silence
//   - the autopilot (solver, real taps) clears chamber 1 in the real
//     browser; the complete screen shows score + parts + rank + par
//     time (S transparency); the best score is saved; chamber 2 unlocks
//   - pause focuses Resume; Enter resumes
//   - ?chamber=2 / ?chamber=12 jump straight into those chambers (the
//     playtest path); chamber 12 is the last chamber (All Chambers Clear)
//   - M5: HUD shows current run state only (never best/max), low-moves
//     warn/low classes + dynamic hint + time-vs-par colour, accessibility
//     toggles (shake/flash/music/text/contrast) + settings perf readout,
//     FPS guard steps the DPR cap down on a 2x-DPI page
//   - portrait layout fits with the HUD visible (grid below stacked HUD)
//   - zero console errors and zero page errors
//
// Run: node tests/render-check.js (chromium headless shell).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS_DIR = path.join(os.tmpdir(), 'neon-trace-render-check');

const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};
function findHeadlessShell() {
  const base = path.join(os.homedir(), '.cache', 'ms-playwright');
  try {
    for (const entry of fs.readdirSync(base)) {
      const candidate = path.join(base, entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
      if (fs.existsSync(candidate)) return candidate;
    }
  } catch { /* cache dir missing */ }
  return null;
}
function loadPlaywright() {
  const require = createRequire(import.meta.url);
  const candidates = [
    '../node_modules/playwright-core',
    '../../neon-surge/node_modules/playwright-core',
    '../../neon-hexfall/node_modules/playwright-core',
  ];
  for (const c of candidates) {
    try { return require(fileURLToPath(new URL(c, import.meta.url))); } catch { /* try next */ }
  }
  throw new Error('playwright-core not found (looked in neon-trace, neon-surge and neon-hexfall node_modules)');
}

let passed = 0;
let failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}
// Headless-shell screenshots over the animated canvas are slow under
// software rendering (tens of seconds; occasionally past timeout —
// the compositor starves while the JS main thread stays responsive).
// Try a real screenshot once; on timeout fall back to a canvas
// capture so the eye-check record still exists. A slow compositor
// is infra flake, not a game failure; assertions are unchanged.
async function shot(page, name) {
  try {
    await page.screenshot({ timeout: 45000, path: path.join(SHOTS_DIR, name) });
    return;
  } catch (err) {
    console.log(`  (screenshot ${name} timed out — falling back to canvas capture)`);
  }
  const dataUrl = await page.evaluate(() => document.getElementById('game').toDataURL('image/png'));
  fs.writeFileSync(path.join(SHOTS_DIR, name), Buffer.from(dataUrl.split(',')[1], 'base64'));
}

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const file = path.join(GAME_DIR, urlPath === '/' ? 'index.html' : urlPath);
  if (!file.startsWith(GAME_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

const { chromium } = loadPlaywright();
const errors = [];
let browser;
try {
  const executablePath = findHeadlessShell();
  browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
  });
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 2,
    timezoneId: 'Asia/Bangkok',
  });
  const page = await context.newPage();
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
  page.on('pageerror', (err) => errors.push(`pageerror: ${String(err)}`));

  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__trace, null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  const menuText = await page.evaluate(() => document.body.innerText);
  check('menu shows the game title', /NEON\s*TRACE/i.test(menuText));
  check('menu has one clear primary Play action', await page.evaluate(() => {
    const primaries = [...document.querySelectorAll('#menu button.primary')];
    return primaries.length === 1 && primaries[0].id === 'btn-play';
  }));
  check('no version text on the player-facing menu', !/v0\.[0-9]\.0|0\.[0-9]\.0/.test(menuText), menuText.slice(0, 200));
  check('no engine text on the player-facing menu', !/three\.js|canvas 2d|webgl/i.test(menuText));
  check('menu lists 12 chambers (M2)', await page.evaluate(() => window.__trace.chambers().length === 12));
  check('hook reports version 0.5.0', await page.evaluate(() => window.__trace.version === '0.5.0'));
  check('menu offers Endless Trace (M4)', await page.evaluate(() =>
    !!document.getElementById('btn-endless') && /Endless/.test(document.getElementById('btn-endless').textContent)));
  const demo1 = await page.evaluate(() => window.__trace.info());
  check('live demo runs behind the menu (powered source, cores present)', demo1.poweredCount >= 1 && demo1.total >= 2, JSON.stringify(demo1));
  await page.waitForTimeout(4500);
  const demo2 = await page.evaluate(() => window.__trace.info());
  check('live demo plays behind the menu (moves advance / power grows)',
    demo2.moves !== demo1.moves || demo2.poweredCount !== demo1.poweredCount || demo2.cores !== demo1.cores,
    JSON.stringify({ demo1, demo2 }));
  await shot(page, 'menu-1280x720.png');

  await page.click('#btn-chambers');
  await page.waitForFunction(() => !document.getElementById('chambers').classList.contains('hidden'), null, { timeout: 5000 });
  await page.waitForTimeout(1200);
  check('chamber select shows 12 chamber cards', await page.evaluate(() => document.querySelectorAll('#chamber-grid .level-card').length === 12));
  check('chamber 1 unlocked, chambers 2-12 locked on a fresh save', await page.evaluate(() => {
    const cards = [...document.querySelectorAll('#chamber-grid .level-card')];
    return cards.length === 12 && !cards[0].disabled && cards[1].disabled && cards[11].disabled;
  }));
  await shot(page, 'chambers-1280x720.png');
  await page.click('#btn-chambers-back');
  await page.waitForFunction(() => window.__trace.state.phase === 'menu', null, { timeout: 5000 });

  await page.click('#btn-play');
  await page.waitForFunction(() => window.__trace.state.phase === 'playing', null, { timeout: 5000 });
  check('Play starts chamber 1', await page.evaluate(() => window.__trace.state.chamberId === 1));
  check('HUD is visible while playing', await page.evaluate(() => !document.getElementById('hud').classList.contains('hidden')));
  check('HUD clock shows run time (Time M:SS)', await page.evaluate(() =>
    /^Time \d+:\d{2}$/.test(document.getElementById('hud-time').textContent)));
  // M5 HUD readability: current run state only — never a stale best/max
  // in the HUD (Tide lesson); dynamic hint + time-vs-par colour live.
  check('M5 HUD shows current state only (no best/max in HUD)', await page.evaluate(() => {
    const hud = document.getElementById('hud').textContent;
    return !/best|max/i.test(hud) && /Cores \d+\/\d+/.test(hud) && /Moves left \d+/.test(hud) && /Score \d+/.test(hud);
  }), await page.evaluate(() => document.getElementById('hud').textContent.slice(0, 200)));
  check('M5 dynamic hint names cores to light (current state, no oracle)', await page.evaluate(() =>
    /cores to light|core to light/.test(document.getElementById('hud-hint').textContent)),
    await page.evaluate(() => document.getElementById('hud-hint').textContent));
  check('M5 time colour vs par is set (fast at start)', await page.evaluate(() =>
    document.getElementById('hud-time').classList.contains('time-fast')));
  const audio = await page.evaluate(() => window.__trace.audio());
  check('music loop runs after Play (audio live, scheduler on)', audio.hasAudio && audio.musicOn && audio.musicPlaying, JSON.stringify(audio));
  check('chamber 1 starts unwon with cores dark', await page.evaluate(() => {
    const i = window.__trace.info();
    return i.phase === 'playing' && i.cores === 0 && i.total === 2;
  }));

  // Tap the first wire on the solver path via the hook: move counts,
  // tap bundle fires, power reaches further.
  const tapResult = await page.evaluate(() => {
    const before = window.__trace.info();
    // Chamber 1 solution starts by rotating (1,2) vertical -> horizontal.
    const ok = window.__trace.tap(1, 2);
    const after = window.__trace.info();
    const feel = window.__trace.feel();
    return { ok, before, after, tapFx: feel.fxCounts.tap, particles: feel.particlesAlive };
  });
  check('tapping a wire rotates it (move counted)', tapResult.ok && tapResult.after.moves === tapResult.before.moves + 1, JSON.stringify(tapResult));
  check('tap bundle fires its spark puff in the same frame', tapResult.tapFx >= 1 && tapResult.particles >= 3, JSON.stringify(tapResult));
  check('screen space: power routes further after the tap (powered count grows)',
    tapResult.after.poweredCount > tapResult.before.poweredCount, JSON.stringify(tapResult));
  check('HUD moves counter follows the tap', await page.evaluate(() =>
    /Moves left 7/.test(document.getElementById('hud-moves').textContent)));
  // M3: newly-powered flash + tap ring fire with the tap bundle.
  const m3tap = await page.evaluate(() => window.__trace.feel());
  check('M3 newly-powered flash fires when power extends (flash count > 0)',
    m3tap.powerFlashCount > 0, JSON.stringify(m3tap));
  check('M3 tap ring fires at the tapped tile', m3tap.tapRings >= 1, JSON.stringify(m3tap));
  // M3: power-flow pulses stream along live routes (needs a drawn
  // frame — wait for one; headless CPU starvation can delay rAF
  // well past a fixed sleep, see probe notes in milestone-M3).
  await page.waitForFunction(() => window.__trace.feel().pulsesAlive > 0, null, { timeout: 60000 });
  const pulses = await page.evaluate(() => window.__trace.feel());
  check('M3 power-flow pulses are alive on live routes', pulses.pulsesAlive > 0, JSON.stringify(pulses));

  // Denied tap names its reason (source never rotates).
  const denied = await page.evaluate(() => {
    const ok = window.__trace.tap(0, 2); // the source
    const toast = document.getElementById('hud-toast');
    const feel = window.__trace.feel();
    return { ok, toast: toast.textContent, hidden: toast.classList.contains('hidden'), deniedFx: feel.fxCounts.denied, trauma: feel.trauma, particles: feel.particlesAlive, rings: feel.tapRings };
  });
  check('tapping the source is denied with a named reason (never silence)',
    denied.ok === false && denied.deniedFx >= 1 && !denied.hidden && /never rotates/.test(denied.toast), JSON.stringify(denied));
  check('M3 denied bundle includes shake + sparks + ring (full tier)',
    denied.trauma > 0.05 && denied.particles >= 3 && denied.rings >= 1, JSON.stringify(denied));

  // Autopilot clears chamber 1 through real taps.
  await page.evaluate(() => window.__trace.startChamber(1));
  await page.evaluate(() => window.__trace.autopilot(true));
  await shot(page, 'gameplay-1280x720.png');
  await page.waitForFunction(() => window.__trace.state.phase === 'complete', null, { timeout: 90000 });
  const final = await page.evaluate(() => window.__trace.state);
  check('autopilot (solver) clears chamber 1 in the real browser', final.won === true && final.chamberId === 1, JSON.stringify(final));
  check('complete screen shows the score', await page.evaluate(() => /Score \d/.test(document.getElementById('complete-score').textContent)));
  check('solve bundle fired (solve counter)', await page.evaluate(() => window.__trace.feel().fxCounts.solve >= 1));
  check('core bundle fired (core counter)', await page.evaluate(() => window.__trace.feel().fxCounts.core >= 1));
  check('M3 music lifts with cores lit (2 cores: lift 4, 3 voices)', await page.evaluate(() => {
    const a = window.__trace.audio();
    return a.lift === 4 && a.voices === 3;
  }), JSON.stringify(await page.evaluate(() => window.__trace.audio())));
  check('M3 HUD tracks cores/score at clear', await page.evaluate(() =>
    /Cores 2\/2/.test(document.getElementById('hud-cores').textContent) &&
    /Score \d+/.test(document.getElementById('hud-score').textContent)));
  check('complete screen names the score parts', await page.evaluate(() =>
    /Clear \d+ \+ Cores \d+ \+ Efficiency \d+ \+ Time \d+ = \d+/.test(document.getElementById('complete-parts').textContent)),
    await page.evaluate(() => document.getElementById('complete-parts').textContent));
  check('complete screen shows a rank', await page.evaluate(() => /RANK [SAB]/.test(document.getElementById('complete-rank').textContent)));
  // M5 S-rank transparency: the clear screen names both S gates with
  // actuals (moves vs par AND time vs par time).
  check('M5 complete screen names par moves + par time (S transparency)', await page.evaluate(() =>
    /moves \(par \d+\) in \d+:\d{2} \(S ≤ \d+:\d{2}\)/.test(document.getElementById('complete-detail').textContent)),
    await page.evaluate(() => document.getElementById('complete-detail').textContent));
  check('best score saved and chamber 2 unlocked', await page.evaluate(() =>
    !!window.__trace.save.best[1] && window.__trace.save.unlocked >= 2));

  // Pause focuses Resume; Enter resumes.
  await page.click('#btn-next');
  await page.waitForFunction(() => window.__trace.state.phase === 'playing' && window.__trace.state.chamberId === 2, null, { timeout: 5000 });
  check('Next Chamber starts chamber 2', true);
  await page.evaluate(() => window.__trace.pause());
  await page.waitForFunction(() => window.__trace.state.phase === 'pause', null, { timeout: 5000 });
  check('pause focuses Resume', await page.evaluate(() => document.activeElement && document.activeElement.id === 'btn-resume'));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__trace.state.phase === 'playing', null, { timeout: 5000 });
  check('Enter resumes from pause', true);

  // M3 fail bundle: waste chamber 1's budget on a decoy wire.
  await page.evaluate(() => window.__trace.startChamber(1));
  await page.waitForFunction(() => window.__trace.state.phase === 'playing' && window.__trace.state.chamberId === 1, null, { timeout: 5000 });
  await page.evaluate(() => { for (let i = 0; i < 8; i++) window.__trace.tap(0, 4); });
  await page.waitForFunction(() => window.__trace.state.phase === 'gameover', null, { timeout: 10000 });
  check('M3 budget-fail bundle fired (fail counter + game-over screen)', await page.evaluate(() =>
    window.__trace.feel().fxCounts.fail >= 1 &&
    !document.getElementById('gameover').classList.contains('hidden') &&
    /Out of Moves/.test(document.getElementById('gameover-title').textContent)));

  // M4 Endless Trace: seeded run, banked score, depth descent, run-over.
  await page.evaluate(() => window.__trace.startEndless(42));
  await page.waitForFunction(() => window.__trace.state.phase === 'playing' && window.__trace.state.mode === 'endless', null, { timeout: 10000 });
  check('M4 Endless starts at depth 1 with HUD label', await page.evaluate(() =>
    /Endless · Depth 1/.test(document.getElementById('hud-chamber').textContent) &&
    window.__trace.info().endless.depth === 1));
  await page.evaluate(() => window.__trace.autopilot(true));
  await shot(page, 'endless-1280x720.png');
  await page.waitForFunction(() => window.__trace.state.phase === 'complete', null, { timeout: 90000 });
  check('M4 autopilot clears endless depth 1; complete screen banks the run', await page.evaluate(() =>
    /Depth 1 Clear/.test(document.getElementById('complete-title').textContent) &&
    /Run total \d+/.test(document.getElementById('complete-score').textContent) &&
    /RANK [SAB]/.test(document.getElementById('complete-rank').textContent)),
    await page.evaluate(() => document.getElementById('complete-score').textContent));
  check('M4 endless best score/depth saved on clear', await page.evaluate(() =>
    window.__trace.save.endless.bestScore > 0 && window.__trace.save.endless.bestDepth >= 1),
    JSON.stringify(await page.evaluate(() => window.__trace.save.endless)));
  await page.click('#btn-next');
  await page.waitForFunction(() => window.__trace.state.phase === 'playing' && window.__trace.info().endless.depth === 2, null, { timeout: 10000 });
  check('M4 Next descends to depth 2', await page.evaluate(() =>
    /Endless · Depth 2/.test(document.getElementById('hud-chamber').textContent)));
  // Waste depth 2's budget spamming one wire: the run must end.
  await page.evaluate(() => {
    const t = window.__trace.state.run.chamber.rotatable[0];
    const budget = window.__trace.state.run.chamber.budget;
    for (let i = 0; i < budget + 2; i++) window.__trace.tap(t.x, t.y);
  });
  await page.waitForFunction(() => window.__trace.state.phase === 'gameover', null, { timeout: 10000 });
  check('M4 running out of moves ends the run with a summary', await page.evaluate(() =>
    /Run Over — Depth 2/.test(document.getElementById('gameover-title').textContent) &&
    /best \d+/.test(document.getElementById('gameover-detail').textContent) &&
    /New Run/.test(document.getElementById('btn-retry').textContent)),
    await page.evaluate(() => document.getElementById('gameover-detail').textContent));
  await page.evaluate(() => window.__trace.quitToMenu());
  await page.waitForFunction(() => window.__trace.state.phase === 'menu', null, { timeout: 5000 });
  check('M4 quitting Endless returns to campaign menu state', await page.evaluate(() =>
    window.__trace.state.mode === 'campaign' && window.__trace.state.endless === null));
  check('M4 menu shows the endless best', await page.evaluate(() =>
    /Endless best \d+/.test(document.getElementById('menu-best').textContent)),
    await page.evaluate(() => document.getElementById('menu-best').textContent));
  // M4 ranks: the chamber-1 card carries its saved RANK badge.
  await page.click('#btn-chambers');
  await page.waitForFunction(() => !document.getElementById('chambers').classList.contains('hidden'), null, { timeout: 5000 });
  check('M4 chamber card shows saved best + RANK badge', await page.evaluate(() => {
    const card = document.querySelectorAll('#chamber-grid .level-card')[0];
    return /Best \d+/.test(card.textContent) && /RANK [SAB]/.test(card.textContent);
  }), await page.evaluate(() => document.querySelectorAll('#chamber-grid .level-card')[0].textContent));
  await page.click('#btn-chambers-back');
  await page.waitForFunction(() => window.__trace.state.phase === 'menu', null, { timeout: 5000 });

  // Deep links.
  await page.goto(`http://127.0.0.1:${port}/?chamber=12`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  // 60s: page boot under headless CPU starvation can exceed 10s late in
  // this long run (observed 2026-12-01/02); the assertion is unchanged.
  await page.waitForFunction(() => window.__trace && window.__trace.state.phase === 'playing' && window.__trace.state.chamberId === 12, null, { timeout: 60000 });
  check('?chamber=12 jumps straight into chamber 12', true);
  await page.evaluate(() => window.__trace.autopilot(true));
  await page.waitForFunction(() => window.__trace.state.phase === 'complete', null, { timeout: 120000 });
  check('last chamber complete screen says All Chambers Clear', await page.evaluate(() =>
    /All Chambers Clear/.test(document.getElementById('complete-title').textContent)));

  // Feel returns to rest; toggles work.
  await page.waitForTimeout(2500);
  const rest = await page.evaluate(() => window.__trace.feel());
  check('feel state returns to rest (trauma/flash/zoom settled)',
    rest.trauma < 0.05 && rest.flashT === 0 && rest.zoomT === 0, JSON.stringify(rest));
  await page.evaluate(() => { window.__trace.setShake(0); window.__trace.setFlash(false); window.__trace.setMusic(false); });
  const toggled = await page.evaluate(() => ({ feel: window.__trace.feel(), audio: window.__trace.audio() }));
  check('shake/flash/music toggles take effect',
    toggled.feel.shakeSetting === 0 && toggled.feel.flashEnabled === false && toggled.audio.musicOn === false, JSON.stringify(toggled));
  await page.evaluate(() => { window.__trace.setShake(1); window.__trace.setFlash(true); window.__trace.setMusic(true); });

  // FPS guard steps the DPR cap down.
  const guard = await page.evaluate(() => {
    const before = window.__trace.dprCap;
    window.__trace.triggerFpsGuard();
    return { before, after: window.__trace.dprCap, fps: window.__trace.fps() };
  });
  check('FPS guard steps the render scale down on demand', guard.before === 2 && guard.after === 1 && guard.fps.guardActive === true, JSON.stringify(guard));

  // M5 polish & robustness: accessibility toggles, settings perf
  // readout, low-moves tension.
  const a11y = await page.evaluate(() => {
    window.__trace.setTextSize('large');
    window.__trace.setContrast(true);
    const large = document.body.classList.contains('text-large');
    const contrast = document.body.classList.contains('high-contrast');
    const saved = JSON.parse(localStorage.getItem('neon-trace-save-v1'));
    window.__trace.setTextSize('normal');
    window.__trace.setContrast(false);
    const cleared = !document.body.classList.contains('text-large') && !document.body.classList.contains('high-contrast');
    return { large, contrast, savedLarge: saved.settings.textSize === 'large', savedContrast: saved.settings.contrast === true, cleared };
  });
  check('M5 accessibility toggles (large text + high contrast) apply + persist + clear',
    a11y.large && a11y.contrast && a11y.savedLarge && a11y.savedContrast && a11y.cleared, JSON.stringify(a11y));
  check('M5 settings performance readout shows fps + render scale', await page.evaluate(() =>
    /fps · render scale/.test(document.getElementById('perf-readout').textContent)),
    await page.evaluate(() => document.getElementById('perf-readout').textContent));
  // Low-moves tension: spend chamber 1 down to 3 left (warn) then 1
  // left (low) on a decoy wire; classes + hint + one-shot toasts fire.
  await page.evaluate(() => window.__trace.startChamber(1));
  await page.waitForFunction(() => window.__trace.state.phase === 'playing' && window.__trace.state.chamberId === 1, null, { timeout: 10000 });
  const low3 = await page.evaluate(() => {
    for (let i = 0; i < 5; i++) window.__trace.tap(0, 4); // budget 8 -> 3 left
    const moves = document.getElementById('hud-moves');
    const toast = document.getElementById('hud-toast');
    return {
      text: moves.textContent,
      warn: moves.classList.contains('moves-warn'),
      hint: document.getElementById('hud-hint').textContent,
      toast: toast.textContent, toastHidden: toast.classList.contains('hidden'),
      warned: window.__trace.state.warnedLow3,
    };
  });
  check('M5 low-moves warn at 3 left (class + hint + one-shot toast)',
    /Moves left 3/.test(low3.text) && low3.warn && /Low moves/.test(low3.hint) && low3.warned && !low3.toastHidden && /3 moves left/.test(low3.toast),
    JSON.stringify(low3));
  const low1 = await page.evaluate(() => {
    window.__trace.tap(0, 4); window.__trace.tap(0, 4); // -> 1 left
    const moves = document.getElementById('hud-moves');
    const toast = document.getElementById('hud-toast');
    return {
      text: moves.textContent,
      low: moves.classList.contains('moves-low'),
      hint: document.getElementById('hud-hint').textContent,
      toast: toast.textContent, toastHidden: toast.classList.contains('hidden'),
      warned: window.__trace.state.warnedLow1,
    };
  });
  check('M5 low-moves low at 1 left (pulse class + hint + toast)',
    /Moves left 1/.test(low1.text) && low1.low && /Last move/.test(low1.hint) && low1.warned && !low1.toastHidden && /Last move/.test(low1.toast),
    JSON.stringify(low1));
  await page.evaluate(() => window.__trace.quitToMenu());
  await page.waitForFunction(() => window.__trace.state.phase === 'menu', null, { timeout: 5000 });

  // Portrait layout fits with the HUD visible.
  await page.setViewportSize({ width: 540, height: 1170 });
  await page.goto(`http://127.0.0.1:${port}/?chamber=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__trace && window.__trace.state.phase === 'playing', null, { timeout: 60000 });
  await page.waitForTimeout(1200);
  const portrait = await page.evaluate(() => {
    const i = window.__trace.info();
    const hud = document.getElementById('hud');
    return { layout: i.layout, hudVisible: !hud.classList.contains('hidden') };
  });
  check('portrait layout fits (grid inside viewport, HUD visible)',
    portrait.hudVisible && portrait.layout.ox >= 0 && portrait.layout.ox + portrait.layout.gw <= portrait.layout.W + 2,
    JSON.stringify(portrait));
  // M5 portrait framing: while playing, the grid starts below the
  // stacked HUD reserve (20% of height) — never under the pills.
  check('M5 portrait grid sits below the stacked HUD (oy ≥ 20% H)',
    portrait.layout.portrait && portrait.layout.oy >= portrait.layout.H * 0.19,
    JSON.stringify(portrait.layout));
  await shot(page, 'portrait-gameplay.png');

  check('zero console/page errors', errors.length === 0, errors.join(' | '));
  console.log(`render-check: ${passed}/${passed + failed} passed — shots in ${SHOTS_DIR} — INSPECT BY EYE`);
  if (failed > 0) process.exitCode = 1;
} catch (err) {
  console.error('render-check: FAIL —', err.message);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  server.close();
}
