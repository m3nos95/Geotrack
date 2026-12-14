#!/usr/bin/env node
// Home hub tile drag: rearranging must not hang (no full-page hit-test, no swap
// on every pointermove). Headless Chrome, hermetic. SKIP when Chrome is missing.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.env.LABTRAK_ROOT || path.join(here, '..', '..'));
const shotDir = process.env.HOME_HUB_SHOT_DIR || '';

const setup = `(() => {
  document.querySelectorAll('#userOverlay,#setupOverlay,#toast,#labtrakSourceBanner,#offlineBanner')
    .forEach(el => { if (!el) return; el.classList.remove('open'); el.style.display = 'none'; });
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  const home = document.getElementById('home-view');
  if (home) home.classList.add('active');
  const app = document.getElementById('app');
  if (app) {
    app.style.display = 'grid';
    app.classList.add('on-home');
  }
  if (typeof initHomeHubTiles === 'function') initHomeHubTiles();
  return true;
})()`;

const dragScript = `(() => new Promise(async (resolve) => {
  const grid = document.querySelector('#home-view .home-app-grid');
  if (!grid) return resolve({ error: 'no grid' });
  const tiles = [...grid.querySelectorAll('.home-app')].filter(el => !el.hidden && el.getBoundingClientRect().width > 0);
  if (tiles.length < 2) return resolve({ error: 'need two tiles', n: tiles.length });
  const a = tiles[0];
  const b = tiles[1];
  const ra = a.getBoundingClientRect();
  const rb = b.getBoundingClientRect();
  const before = [...grid.children].map(el => el.id);
  let inserts = 0;
  const orig = grid.insertBefore.bind(grid);
  grid.insertBefore = function (el, ref) { inserts += 1; return orig(el, ref); };
  let saves = 0;
  const prevSave = typeof saveHomeTileOrder === 'function' ? saveHomeTileOrder : null;
  saveHomeTileOrder = function () { saves += 1; if (prevSave) return prevSave.apply(this, arguments); };
  const fire = (el, type, x, y) => {
    el.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 1, button: 0, clientX: x, clientY: y,
    }));
  };
  const t0 = performance.now();
  fire(a, 'pointerdown', ra.left + 12, ra.top + 12);
  for (let i = 0; i < 40; i++) {
    fire(grid, 'pointermove', rb.left + 16, rb.top + 16);
    await new Promise(r => requestAnimationFrame(r));
  }
  const mid = [...grid.children].map(el => el.id);
  fire(grid, 'pointerup', rb.left + 16, rb.top + 16);
  const ms = Math.round(performance.now() - t0);
  resolve({
    before, mid, after: [...grid.children].map(el => el.id),
    inserts, saves, ms, build: typeof APP_BUILD === 'string' ? APP_BUILD : null,
    ids: tiles.slice(0, 2).map(el => el.id),
    usedFromPoint: /elementFromPoint/.test(String(initHomeHubTiles)),
  });
}))()`;

const run = await withLabtrakPage(root, async ({ evaluate, send }) => {
  await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 860, deviceScaleFactor: 2, mobile: true });
  await evaluate(setup);
  if (shotDir) {
    fs.mkdirSync(shotDir, { recursive: true });
    const png = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(shotDir, 'home-tiles-before.png'), Buffer.from(png.data, 'base64'));
  }
  const out = await evaluate(dragScript);
  if (shotDir) {
    const png = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(shotDir, 'home-tiles-after-drag.png'), Buffer.from(png.data, 'base64'));
  }
  return out;
}, { settleMs: Number(process.env.SMOKE_SETTLE_MS || 2500) });

if (run.skipped) { console.log('SKIP home-hub-drag-smoke: ' + run.skipped); process.exit(0); }
if (run.errors && run.errors.length) {
  console.error('FAIL home-hub-drag-smoke console\n  ' + run.errors.join('\n  '));
  process.exit(1);
}
const out = run.value;
if (out.error) {
  console.error('FAIL home-hub-drag-smoke: ' + out.error);
  process.exit(1);
}
assert.strictEqual(out.inserts, 1, '40 moves over the same tile must rearrange once, got ' + out.inserts);
assert.ok(out.saves <= 1, 'persist at most once on drop, got ' + out.saves);
assert.ok(out.ms < 2500, '40-frame drag must finish quickly, took ' + out.ms + 'ms');
assert.notDeepStrictEqual(out.mid, out.before, 'tiles must actually rearrange');
assert.deepStrictEqual(out.after, out.mid, 'drop must not shuffle again');
assert.ok(!out.usedFromPoint, 'live handler must not use elementFromPoint');
console.log('home-hub-drag-smoke: ok inserts=' + out.inserts + ' saves=' + out.saves +
  ' ms=' + out.ms + ' ' + out.ids[0] + '→' + out.ids[1] + ' build=' + out.build);
console.log('PASS home-hub-drag-smoke');
