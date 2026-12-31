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
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await evaluate(setup);
  if (shotDir) {
    fs.mkdirSync(shotDir, { recursive: true });
    const png = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(shotDir, 'home-tiles-before.png'), Buffer.from(png.data, 'base64'));
  }
  const desktopStyle = await evaluate(`getComputedStyle(document.querySelector('#home-view .home-app')).touchAction`);
  assert.strictEqual(desktopStyle, 'none', 'desktop keeps its existing drag styling');
  const out = await evaluate(dragScript);
  if (shotDir) {
    const png = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(shotDir, 'home-tiles-after-drag.png'), Buffer.from(png.data, 'base64'));
  }
  out.saved = await evaluate(`localStorage.getItem(homeTileOrderKey())`);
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

assert.strictEqual(out.saves, 1, 'desktop drop saves the new order');
assert.deepStrictEqual(JSON.parse(out.saved), out.after, 'desktop saves the arranged order');

// Phone: saved order stays, swipes scroll natively, taps still open modules.
const savedPhone = JSON.stringify([
  'home-app-dash', 'home-app-field', 'home-app-soil', 'home-app-concrete', 'home-app-etickets',
  'home-app-projects', 'home-app-sources', 'home-app-scan', 'home-app-map', 'home-app-r18',
  'home-app-samples', 'home-app-arrival', 'home-app-core', 'home-app-contrak', 'home-app-geotrak'
]);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const shot = process.env.HOME_HUB_SHOT_DIR || process.env.FOC_SHOT_DIR || '';

const phone = await withLabtrakPage(root, async ({ evaluate, send }) => {
  const phoneMetrics = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true };
  const desktopMetrics = { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false };
  const setPhone = async (metrics = phoneMetrics) => {
    await send('Emulation.setDeviceMetricsOverride', metrics);
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await sleep(150);
  };
  await setPhone();
  await evaluate(setup);
  await evaluate(`(() => {
    window.__tileEvents = { moves: 0, prevented: [], opened: [] };
    ['touchstart','touchmove','pointerdown','pointermove'].forEach(type => {
      window.addEventListener(type, e => {
        if (type === 'touchmove') window.__tileEvents.moves++;
        if (e.defaultPrevented && type !== 'pointerdown') window.__tileEvents.prevented.push(type);
      }, { passive: true });
    });
    window.switchView = function (name) { window.__tileEvents.opened.push(name); };
    return true;
  })()`);

  const state = () => evaluate(`(() => {
    const grid = document.querySelector('#home-view .home-app-grid');
    const tiles = [...grid.querySelectorAll('.home-app')];
    const els = [grid, ...tiles, ...grid.querySelectorAll('.home-app *')];
    return {
      order: [...grid.children].map(e => e.id).filter(Boolean),
      saved: localStorage.getItem(homeTileOrderKey()),
      locked: grid.classList.contains('is-tile-locked'),
      draggable: tiles.filter(e => e.draggable || e.getAttribute('draggable') !== 'false').map(e => e.id),
      touch: [...new Set(els.map(e => getComputedStyle(e).touchAction))],
      dragging: !!document.querySelector('#home-view .is-dragging, #home-view .is-reordering') || !!window._homeHubDragging,
      scrollTop: document.getElementById('home-view').scrollTop + document.scrollingElement.scrollTop,
      scrollLeft: document.getElementById('home-view').scrollLeft + document.scrollingElement.scrollLeft,
      opened: window.__tileEvents.opened.slice(),
      moves: window.__tileEvents.moves,
      prevented: window.__tileEvents.prevented.slice()
    };
  })()`);

  const checkLocked = async (label) => {
    const s = await state();
    assert.strictEqual(s.locked, true, label + ': tiles locked');
    assert.deepStrictEqual(s.draggable, [], label + ': no draggable tiles');
    for (const t of s.touch) {
      assert.ok(t === 'auto' || t === 'manipulation' || (t.includes('pan-x') && t.includes('pan-y')), label + ': touch-action allows panning, got ' + t);
    }
    assert.strictEqual(s.dragging, false, label + ': not dragging');
    assert.deepStrictEqual(s.order, JSON.parse(savedPhone), label + ': saved order displayed');
    assert.strictEqual(s.saved, savedPhone, label + ': saved order unchanged');
    return s;
  };

  const point = () => evaluate(`(() => {
    for (const t of document.querySelectorAll('#home-view .home-app')) {
      const r = t.getBoundingClientRect();
      if (t.hidden || !r.width) continue;
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      if (x < 140 || x > innerWidth - 40 || y < 180 || y > innerHeight - 100) continue;
      const hit = document.elementFromPoint(x, y);
      if (hit && hit.closest('.home-app') === t) return { x, y, id: t.id, view: t.dataset.view };
    }
    return null;
  })()`);

  const swipe = async (dx, dy, hold = 0) => {
    const p = await point();
    assert.ok(p, 'a visible tile to swipe');
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y }] });
    if (hold) await sleep(hold);
    for (let i = 1; i <= 10; i++) {
      await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p.x + dx * i / 10, y: p.y + dy * i / 10 }] });
      await sleep(16);
    }
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(600);
  };
  const takeShot = async (name) => {
    if (!shot) return;
    fs.mkdirSync(shot, { recursive: true });
    const png = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(shot, name), Buffer.from(png.data, 'base64'));
  };

  await evaluate(setup);
  const before = await checkLocked('phone');
  await takeShot('home-tiles-phone-before-swipe.png');
  await swipe(0, -180);
  const after = await checkLocked('phone vertical swipe');
  assert.ok(after.scrollTop > before.scrollTop + 20, 'swiping on a tile scrolls Home, before=' + before.scrollTop + ' after=' + after.scrollTop);
  assert.deepStrictEqual(after.opened, [], 'swipe does not open a module');
  await takeShot('home-tiles-phone-after-swipe.png');

  await swipe(0, 180, 800);
  const back = await checkLocked('phone long press then swipe');
  assert.ok(back.scrollTop < after.scrollTop, 'long press does not prevent scrolling');

  // A horizontal swipe over a tile scrolls when the Home content is wider than the screen.
  await evaluate(`(() => {
    const grid = document.querySelector('#home-view .home-app-grid');
    grid.style.setProperty('min-width', '900px', 'important');
    grid.style.setProperty('width', '900px', 'important');
    grid.style.setProperty('grid-template-columns', 'repeat(4, 210px)', 'important');
  })()`);
  await sleep(100);
  const hBefore = await state();
  await swipe(-140, 0);
  const hAfter = await checkLocked('phone horizontal swipe');
  assert.ok(hAfter.scrollLeft > hBefore.scrollLeft, 'horizontal swipe scrolls, before=' + hBefore.scrollLeft + ' after=' + hAfter.scrollLeft);
  await evaluate(`(() => {
    const grid = document.querySelector('#home-view .home-app-grid');
    ['min-width','width','grid-template-columns'].forEach(k => grid.style.removeProperty(k));
    document.getElementById('home-view').scrollLeft = 0;
    document.getElementById('home-view').scrollTop = 0;
    document.scrollingElement.scrollLeft = 0;
  })()`);
  await sleep(100);

  // Synthetic mouse events on a phone must not rearrange either.
  await evaluate(dragScript);
  const synthetic = await checkLocked('phone pointer events');
  assert.deepStrictEqual(synthetic.prevented, [], 'phone swipes are not prevented');
  assert.ok(synthetic.moves > 0, 'touch movement was observed');

  // Landscape phone and wide touch device remain locked.
  await setPhone({ width: 844, height: 390, deviceScaleFactor: 2, mobile: true });
  await checkLocked('landscape phone');
  await setPhone({ width: 1200, height: 900, deviceScaleFactor: 1, mobile: true });
  await checkLocked('wide touch device');

  // Narrow desktop window is locked; widening it restores desktop dragging without reload.
  await send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await send('Emulation.setDeviceMetricsOverride', { ...phoneMetrics, mobile: false });
  await sleep(150);
  await checkLocked('narrow window');
  await send('Emulation.setDeviceMetricsOverride', desktopMetrics);
  await sleep(150);
  const desk = await state();
  assert.strictEqual(desk.locked, false, 'desktop unlocks after resize');
  assert.strictEqual(await evaluate(`getComputedStyle(document.querySelector('#home-view .home-app')).touchAction`), 'none');

  // Resizing to a phone in the middle of a desktop drag cancels it without saving.
  await evaluate(`(() => new Promise(async resolve => {
    const grid = document.querySelector('#home-view .home-app-grid');
    const tiles = [...grid.querySelectorAll('.home-app')].filter(e => !e.hidden && e.getBoundingClientRect().width);
    const a = tiles[0].getBoundingClientRect(), b = tiles[1].getBoundingClientRect();
    const fire = (el, type, x, y) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', button: 0, clientX: x, clientY: y }));
    fire(tiles[0], 'pointerdown', a.left + 12, a.top + 12);
    fire(grid, 'pointermove', b.left + 16, b.top + 16);
    await new Promise(requestAnimationFrame);
    resolve(true);
  }))()`);
  assert.strictEqual((await state()).dragging, true, 'desktop drag starts after resizing back');
  await setPhone();
  await checkLocked('resize during desktop drag');
  await evaluate(`document.querySelector('#home-view .home-app-grid').dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 }))`);
  await checkLocked('release after canceled drag');

  const p = await point();
  assert.ok(p, 'a visible tile to tap');
  await evaluate(`window.__tileEvents.opened.length = 0`);
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y }] });
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(300);
  const tapped = await checkLocked('phone tap');
  assert.deepStrictEqual(tapped.opened, [p.view], 'tapping a tile opens its module');
  return { before: before.scrollTop, after: after.scrollTop, horizontal: hAfter.scrollLeft };
}, {
  settleMs: Number(process.env.SMOKE_SETTLE_MS || 2500),
  preScript: `try { localStorage.setItem('labtrak_home_tile_order_browser', ${JSON.stringify(savedPhone)}); } catch (e) {}`
});

if (phone.skipped) throw new Error(phone.skipped);
assert.deepStrictEqual(phone.errors, [], 'phone test has no console errors');
console.log('PASS home-hub phone lock', JSON.stringify(phone.value));
