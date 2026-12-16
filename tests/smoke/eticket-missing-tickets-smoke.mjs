#!/usr/bin/env node
// Field Loads tab: Missing tickets view against expected ticket/truck numbers.
// ETICKET_MISSING_SHOT_DIR=dir writes phone (412) and desktop (1280) screenshots.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.env.LABTRAK_ROOT || path.join(here, '..', '..'));
const shotDir = process.env.ETICKET_MISSING_SHOT_DIR || '';

const MOCK = {
  supplier_profiles: [],
  mix_designs: [],
  concrete_sets: [],
  concrete_tickets: [
    { id: 't-1', status: 'received', ticket_no: 'T-1', truck_no: '17', contract: 'T201904', ticket_date: '2026-12-14', quantity_cy: 8, material_kind: 'concrete' },
    { id: 't-3', status: 'issued', ticket_no: 'T-3', truck_no: '22', contract: 'T201904', ticket_date: '2026-12-14', quantity_cy: 9, material_kind: 'concrete' }
  ]
};

async function setupField(M) {
  const q = (t) => { const b = {
    select() { return b; }, order() { return b; }, limit() { return b; }, gt() { return b; }, eq() { return b; }, in() { return b; }, range() { return b; },
    is() { return b; }, gte() { return b; }, neq() { return b; }, match() { return b; }, single() { return b; }, maybeSingle() { return b; },
    upsert() { return b; }, insert() { return b; }, update() { return b; }, delete() { return b; },
    then(res, rej) { return Promise.resolve({ data: (M[t] || []).slice(), error: null, count: (M[t] || []).length }).then(res, rej); } }; return b; };
  db = { from: q, rpc: () => q('rpc'), channel() { return { on() { return this; }, subscribe() { return this; } }; }, removeChannel() {},
    auth: { getSession: async () => ({ data: { session: null } }), getUser: async () => ({ data: { user: null } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; } },
    storage: { from() { return { createSignedUrl: async () => ({ data: null }) }; } } };
  if (typeof _labtrakSourceState !== 'undefined') _labtrakSourceState = 'ok';
  currentUser = { id: 'admin_1', name: 'Admin (fake)', role: 'admin' };
  if (typeof applyRoleUI === 'function') applyRoleUI('admin');
  switchView('concrete');
  if (typeof switchConcreteTab === 'function') switchConcreteTab('loads');
  if (window.LabTrakTickets && typeof LabTrakTickets.renderLoads === 'function') {
    await LabTrakTickets.renderLoads();
  }
  document.querySelectorAll('#setupOverlay,#userOverlay').forEach(e => e.style.display = 'none');
  document.querySelectorAll('.toast, [class*="source-banner"], [id*="SourceBanner"]').forEach(e => e.style.display = 'none');
  const moreBtn = document.getElementById('ltMoreBtn');
  if (moreBtn) moreBtn.click();
  const missBtn = document.getElementById('ltMissingBtn');
  if (missBtn) missBtn.click();
  const box = document.getElementById('lt_miss_expected');
  if (box) box.value = 'T-1\nT-2\n4\n17';
  const contract = document.getElementById('lt_miss_contract');
  if (contract) contract.value = 'T201904';
  const day = document.getElementById('lt_miss_day');
  if (day) day.value = '2026-12-14';
  const findBtn = document.getElementById('ltMissFind');
  if (findBtn) findBtn.click();
  await new Promise(r => setTimeout(r, 300));
  return true;
}
const SETUP_CALL = '(' + setupField.toString() + ')(' + JSON.stringify(MOCK) + ')';

const run = await withLabtrakPage(root, async ({ evaluate, send }) => {
  const shoot = async (w, h, mobile, name) => {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
    await evaluate(SETUP_CALL);
    const st = JSON.parse(await evaluate(`JSON.stringify((function(){
      const list = document.getElementById('ltMissList');
      const items = list ? Array.from(list.querySelectorAll('li')).map(li => li.textContent.trim()) : [];
      const plant = (document.querySelector('[data-lt-df="plant"]') || {}).value || '';
      return {
        loads: !!document.getElementById('ltLoadsRoot'),
        missingBtn: !!document.getElementById('ltMissingBtn'),
        panel: !!(document.getElementById('ltMissingPanel') && !document.getElementById('ltMissingPanel').hidden),
        title: !!(document.getElementById('ltMissingCard')),
        expected: (document.getElementById('lt_miss_expected') || {}).value || '',
        items: items,
        results: (document.getElementById('ltMissResults') || {}).innerText || '',
        plant: plant
      };
    })())`));
    assert.ok(st.loads, 'Loads tab is rendered');
    assert.ok(st.missingBtn, 'Missing tickets is in the office More menu');
    assert.ok(st.panel, 'Missing tickets panel is visible');
    assert.ok(st.title, 'Missing tickets card is visible');
    assert.ok(st.expected.indexOf('T-2') >= 0, 'expected list is filled');
    assert.ok(st.items.indexOf('T-2') >= 0, 'T-2 is missing');
    assert.ok(st.items.indexOf('4') >= 0, 'truck 4 is missing');
    assert.ok(st.items.indexOf('T-1') < 0, 'T-1 is on a received ticket');
    assert.ok(st.items.indexOf('17') < 0, 'truck 17 is on a received ticket');
    if (shotDir) {
      const height = Number(await evaluate('Math.min(6000, Math.max(document.documentElement.scrollHeight, (document.getElementById("ltLoadsRoot")||{}).scrollHeight||0, (document.querySelector(".view.active")||{}).scrollHeight||0, ' + h + '))'));
      await send('Emulation.setDeviceMetricsOverride', { width: w, height, deviceScaleFactor: 1, mobile });
      await new Promise(r => setTimeout(r, 300));
      const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
      fs.mkdirSync(shotDir, { recursive: true });
      fs.writeFileSync(path.join(shotDir, name), Buffer.from(shot.data, 'base64'));
    }
  };
  await shoot(1280, 900, false, 'after-desktop-1280.png');
  await shoot(412, 900, true, 'after-phone-412.png');
  return 'ok';
});
if (run && run.skipped) { console.log('SKIP eticket-missing-tickets-smoke (no Chrome)'); process.exit(0); }
console.log('ok   eticket-missing-tickets-smoke');
