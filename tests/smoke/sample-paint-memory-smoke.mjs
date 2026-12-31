#!/usr/bin/env node
// Home must not rebuild the hidden Samples table. Headless Chrome, hermetic.
// SKIP when Chrome is missing.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.env.LABTRAK_ROOT || path.join(here, '..', '..'));
const shotDir = process.env.MEMORY_FIX_SHOT_DIR || '';

const setup = `(() => {
  document.querySelectorAll('#userOverlay,#setupOverlay,#toast,#labtrakSourceBanner,#offlineBanner')
    .forEach(el => { if (!el) return; el.classList.remove('open'); el.style.display = 'none'; });
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  const home = document.getElementById('home-view');
  if (home) home.classList.add('active');
  const dash = document.getElementById('dashboard-view');
  if (dash) dash.classList.remove('active');
  const app = document.getElementById('app');
  if (app) {
    app.style.display = 'grid';
    app.classList.add('on-home');
  }
  currentView = 'home';
  currentUser = { id: 'u1', name: 'Test', role: 'admin', can_approve_reports: true };
  _labtrakSourceState = 'ok';
  _samplesCloudComplete = true;
  _samplesCloudAt = Date.now();
  if (typeof initHomeHubTiles === 'function') initHomeHubTiles();
  const tbody = document.getElementById('sampleTableBody');
  if (tbody) tbody.innerHTML = '';
  return true;
})()`;

const paintScript = `(() => {
  allSamples = Array.from({ length: 2000 }, (_, i) => ({
    id: 's' + i,
    test_no: 'T-' + String(i).padStart(4, '0'),
    contract: 'T201904',
    location: 'Sta ' + i,
    material_type: 'Soil',
    sampled_by: 'Tech',
    date_sampled: '2026-01-01',
    created_at: '2026-01-01T00:00:00Z',
    status: i % 3 === 0 ? 'complete' : 'pending',
    test_category: 'soil',
  }));
  for (let i = 0; i < 5; i++) paintAllSamplesViews();
  const dataRows = document.querySelectorAll('#sampleTableBody tr td.test-no').length;
  return {
    dataRows,
    stale: window._sampleTableStale === true,
    homeActive: !!(document.getElementById('home-view') && document.getElementById('home-view').classList.contains('active')),
    dashActive: !!(document.getElementById('dashboard-view') && document.getElementById('dashboard-view').classList.contains('active')),
    build: typeof APP_BUILD === 'string' ? APP_BUILD : null,
  };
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
  const fire = (el, type, x, y) => {
    el.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 1, button: 0, clientX: x, clientY: y,
    }));
  };
  fire(a, 'pointerdown', ra.left + 12, ra.top + 12);
  fire(grid, 'pointermove', ra.left + 12 + 20, ra.top + 12);
  await new Promise(r => requestAnimationFrame(r));
  const midDrag = window._homeHubDragging === true;
  fire(grid, 'pointermove', rb.left + 16, rb.top + 16);
  await new Promise(r => requestAnimationFrame(r));
  fire(grid, 'pointerup', rb.left + 16, rb.top + 16);
  resolve({
    midDrag,
    draggingAfter: window._homeHubDragging === true,
  });
}))()`;

const openSamples = `(() => {
  switchView('dashboard');
  const dataRows = document.querySelectorAll('#sampleTableBody tr td.test-no').length;
  return {
    dataRows,
    stale: window._sampleTableStale === true,
    dashActive: !!(document.getElementById('dashboard-view') && document.getElementById('dashboard-view').classList.contains('active')),
  };
})()`;

const run = await withLabtrakPage(root, async ({ evaluate, send }) => {
  await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 860, deviceScaleFactor: 2, mobile: true });
  await evaluate(setup);
  if (shotDir) {
    fs.mkdirSync(shotDir, { recursive: true });
    const png = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(shotDir, 'home-before-paints.png'), Buffer.from(png.data, 'base64'));
  }
  const painted = await evaluate(paintScript);
  // Only desktop rearranges tiles; return to the phone viewport afterwards.
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');
  const dragged = await evaluate(dragScript);
  await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 860, deviceScaleFactor: 2, mobile: true });
  await evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');
  const opened = await evaluate(openSamples);
  if (shotDir) {
    const png = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(shotDir, 'samples-after-switch.png'), Buffer.from(png.data, 'base64'));
  }
  return { painted, dragged, opened };
}, { settleMs: Number(process.env.SMOKE_SETTLE_MS || 2500) });

if (run.skipped) { console.log('SKIP sample-paint-memory-smoke: ' + run.skipped); process.exit(0); }
if (run.errors && run.errors.length) {
  console.error('FAIL sample-paint-memory-smoke console\n  ' + run.errors.join('\n  '));
  process.exit(1);
}
const { painted, dragged, opened } = run.value;
if (dragged && dragged.error) {
  console.error('FAIL sample-paint-memory-smoke: ' + dragged.error);
  process.exit(1);
}
assert.strictEqual(painted.dataRows, 0, 'Home must not build Samples table rows, got ' + painted.dataRows);
assert.strictEqual(painted.stale, true, 'window._sampleTableStale must be true on Home');
assert.ok(painted.homeActive, 'home view must stay active during paints');
assert.ok(!painted.dashActive, 'dashboard view must not be active during Home paints');
assert.ok(dragged.draggingAfter === false, 'window._homeHubDragging must be false after drop');
assert.strictEqual(opened.dataRows, 2000, 'opening Samples must paint 2000 rows, got ' + opened.dataRows);
assert.strictEqual(opened.stale, false, 'stale flag clears once the table paints');
assert.ok(opened.dashActive, 'dashboard view is active after switchView');
console.log('sample-paint-memory-smoke: ok homeRows=' + painted.dataRows + ' stale=' + painted.stale +
  ' dashRows=' + opened.dataRows + ' dragAfter=' + dragged.draggingAfter + ' build=' + painted.build);
console.log('PASS sample-paint-memory-smoke');
