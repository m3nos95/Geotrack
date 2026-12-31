#!/usr/bin/env node
// Approved Sources chart redesign smoke: theme, company grouping + Unassigned,
// by-material and flat views, search/filters, days-left flags, No contact count,
// phone cards, touch-action, print root (full + one company), cell editor opens.
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SHOTS = process.env.FOC_SHOT_DIR || '';
import { PRE } from './sos-chart-fixture.mjs';
const sleep = ms => new Promise(r => setTimeout(r, ms));

const res = await withLabtrakPage(ROOT, async ({ evaluate, send }) => {
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
  await evaluate("(() => { document.querySelectorAll('#setupOverlay,#userOverlay,#authOverlay').forEach(e => e.style.display = 'none'); currentUser = window.currentUser = { id: 'adm-1', name: 'Aaron Admin', role: 'admin' }; if (typeof applyRoleUI === 'function') applyRoleUI('admin'); setAppTheme('dark'); switchView('appsources'); })()");
  await evaluate('srcLoad()');
  await sleep(800);

  const base = await evaluate("(() => { const v = document.getElementById('appsources-view'); return { themed: v.classList.contains('lt-theme'), bg: getComputedStyle(v).backgroundColor, groups: [...document.querySelectorAll('#src-tbody .srcx-group .srcx-group-name')].map(e => e.textContent), noc: document.getElementById('src-count-nocontact').textContent, chips: [...document.querySelectorAll('#src-tbody .src-chip')].map(e => e.textContent), del: document.querySelectorAll('#src-tbody .srcx-del').length, view: srcChartView }; })()");
  assert.ok(base.themed, 'chart view carries lt-theme');
  assert.equal(base.bg, 'rgb(7, 19, 33)', 'chart background uses the Dark palette');
  assert.equal(base.view, 'company', 'group by company is the default');
  assert.ok(base.groups.includes('Allan Myers'), 'Allan Myers group');
  assert.equal(base.groups[base.groups.length - 1], 'Unassigned', 'Unassigned group last');
  assert.equal(base.noc, '3', 'No contact on file count');
  assert.ok(base.chips.some(t => /in \d+d/.test(t)), 'expiring chip shows days left');
  assert.ok(base.chips.some(t => /expired/.test(t)), 'expired chip says expired');
  assert.ok(base.del > 0, 'remove-source buttons kept');

  // search by company name + status filter
  const search = await evaluate("(() => { const s = document.getElementById('src-search'); s.value = 'diamond'; srcRender(); const names = [...document.querySelectorAll('#src-tbody .srcx-group .srcx-group-name')].map(e => e.textContent); s.value = ''; document.getElementById('src-filter-status').value = 'failed'; srcRender(); const failedRows = document.querySelectorAll('#src-tbody .srcx-row').length; document.getElementById('src-filter-status').value = ''; srcRender(); return { names, failedRows }; })()");
  assert.deepEqual(search.names, ['Diamond Materials'], 'search matches company name');
  assert.ok(search.failedRows > 0 && search.failedRows < 15, 'status filter narrows rows');

  const mat = await evaluate("(() => { srcSetChartView('material'); return { heads: [...document.querySelectorAll('#src-thead th')].map(e => e.textContent.trim()), groups: document.querySelectorAll('#src-tbody .srcx-group').length }; })()");
  assert.ok(mat.heads.includes('COMPANY') && mat.groups > 1, 'by material view groups by material');
  const flat = await evaluate("(() => { srcSetChartView('flat'); return { groups: document.querySelectorAll('#src-tbody .srcx-group').length, rows: document.querySelectorAll('#src-tbody .srcx-row').length, first: document.querySelector('#src-tbody .srcx-pit').textContent }; })()");
  assert.equal(flat.groups, 0, 'flat list has no group rows');
  assert.equal(flat.rows, 15, 'flat list shows every source');
  await evaluate("srcSetChartView('company')");

  const edit = await evaluate("(() => { document.querySelector('#src-tbody .src-chip').click(); const open = document.getElementById('src-cell-modal').style.display; srcCloseModal(); return open; })()");
  assert.equal(edit, 'flex', 'cell editor still opens');

  // print: full and one company
  const pr = await evaluate("(() => { window.print = () => {}; srcOpenPrintDialog(); srcPrintChart(); const full = document.getElementById('src-print-root').innerText; document.body.classList.remove('src-printing'); srcOpenPrintDialog(); const r = document.querySelector('input[name=\"src-print-scope\"][value=\"company\"]'); r.checked = true; srcPrintScopeChanged(); document.getElementById('src-print-company').value = 'c-am'; srcPrintChart(); const one = document.getElementById('src-print-root').innerText; const parent = document.getElementById('src-print-root').parentElement.tagName; document.body.classList.remove('src-printing'); return { full, one, parent }; })()");
  assert.ok(pr.full.includes('Full chart') && pr.full.includes('Penn MD') && /Printed/.test(pr.full), 'full chart print has header and date');
  assert.ok(pr.one.includes('Allan Myers only') && !pr.one.includes('Penn MD'), 'company print has only that company');
  assert.equal(pr.parent, 'BODY', 'print root moved to body');

  // phone cards
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await sleep(300);
  const phone = await evaluate("(() => { const cards = document.getElementById('src-cards'); const grid = document.getElementById('src-grid-wrap'); const card = cards.querySelector('.srcx-card'); const chip = cards.querySelector('.src-chip'); return { cards: getComputedStyle(cards).display, grid: getComputedStyle(grid).display, n: cards.querySelectorAll('.srcx-card').length, pits: cards.querySelectorAll('.srcx-card-pit').length, mats: cards.querySelectorAll('.srcx-card-mat').length, ta: [getComputedStyle(card).touchAction, getComputedStyle(chip).touchAction, getComputedStyle(document.querySelector('.srcx-stat')).touchAction], overflowX: document.getElementById('appsources-view').scrollWidth <= document.getElementById('appsources-view').clientWidth + 1 }; })()");
  assert.equal(phone.cards, 'block', 'phone shows cards');
  assert.equal(phone.grid, 'none', 'phone hides sideways grid');
  assert.ok(phone.n >= 9 && phone.pits === 15 && phone.mats > 0, 'company cards list pits with material chips');
  phone.ta.forEach(t => assert.ok(t === 'auto' || t === 'manipulation' || (t.includes('pan-x') && t.includes('pan-y')), 'touch-action allows panning, got ' + t));
  assert.ok(phone.overflowX, 'no horizontal overflow on phone');
  return true;
}, { preScript: PRE });
if (res && res.skipped) { console.log('SKIP sos-chart-smoke: ' + res.skipped); process.exit(0); }
console.log('PASS sos-chart-smoke');
