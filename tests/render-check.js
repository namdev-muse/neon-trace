// Neon Trace v0.2.0 — headless browser render check.
// Serves the game dir over local HTTP, loads it in a headless browser,
// and asserts the M2 build by hook and by eye:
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
//     browser; the complete screen shows score + parts + rank; the
//     best score is saved; chamber 2 unlocks
//   - pause focuses Resume; Enter resumes
//   - ?chamber=2 / ?chamber=12 jump straight into those chambers (the
//     playtest path); chamber 12 is the last chamber (All Chambers Clear)
//   - feel state returns to rest; shake/flash/music toggles work; the
//     FPS guard steps the DPR cap down on a 2x-DPI page
//   - portrait layout fits with the HUD visible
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
  check('no version text on the player-facing menu', !/v0\.2\.0|0\.2\.0/.test(menuText), menuText.slice(0, 200));
  check('no engine text on the player-facing menu', !/three\.js|canvas 2d|webgl/i.test(menuText));
  check('menu lists 12 chambers (M2)', await page.evaluate(() => window.__trace.chambers().length === 12));
  check('hook reports version 0.2.0', await page.evaluate(() => window.__trace.version === '0.2.0'));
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

  // Denied tap names its reason (source never rotates).
  const denied = await page.evaluate(() => {
    const ok = window.__trace.tap(0, 2); // the source
    const toast = document.getElementById('hud-toast');
    return { ok, toast: toast.textContent, hidden: toast.classList.contains('hidden'), deniedFx: window.__trace.feel().fxCounts.denied };
  });
  check('tapping the source is denied with a named reason (never silence)',
    denied.ok === false && denied.deniedFx >= 1 && !denied.hidden && /never rotates/.test(denied.toast), JSON.stringify(denied));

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
  check('complete screen names the score parts', await page.evaluate(() =>
    /Clear \d+ \+ Cores \d+ \+ Efficiency \d+ \+ Time \d+ = \d+/.test(document.getElementById('complete-parts').textContent)),
    await page.evaluate(() => document.getElementById('complete-parts').textContent));
  check('complete screen shows a rank', await page.evaluate(() => /RANK [SAB]/.test(document.getElementById('complete-rank').textContent)));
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

  // Deep links.
  await page.goto(`http://127.0.0.1:${port}/?chamber=12`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__trace && window.__trace.state.phase === 'playing' && window.__trace.state.chamberId === 12, null, { timeout: 10000 });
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

  // Portrait layout fits with the HUD visible.
  await page.setViewportSize({ width: 540, height: 1170 });
  await page.goto(`http://127.0.0.1:${port}/?chamber=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__trace && window.__trace.state.phase === 'playing', null, { timeout: 10000 });
  await page.waitForTimeout(1200);
  const portrait = await page.evaluate(() => {
    const i = window.__trace.info();
    const hud = document.getElementById('hud');
    return { layout: i.layout, hudVisible: !hud.classList.contains('hidden') };
  });
  check('portrait layout fits (grid inside viewport, HUD visible)',
    portrait.hudVisible && portrait.layout.ox >= 0 && portrait.layout.ox + portrait.layout.gw <= portrait.layout.W + 2,
    JSON.stringify(portrait));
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
