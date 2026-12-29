// Multipoint Atterberg limits smoke: enter a 3-trial LL (T 89 Method A) and a 2-trial PL (T 90),
// save, reload, and check the LB-44 report, at 1440x900 and 390x844. Also checks a legacy one-point record.
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SHOTS = process.env.MULTILL_SHOT_DIR || '';

const mockDb = `(() => {
  const KEY = 'multill_mock_rows';
  const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
  const rows = saved || {
    'samp-multi': { id: 'samp-multi', test_no: 'S-26-201', contract: 'T202601', sample_type: 'Soil', test_category: 'soil', status: 'in_progress', date_sampled: '2026-12-12', material_type: 'Borrow Type C', lab_data: {}, updated_at: '2026-12-20T10:00:00Z' },
    'samp-legacy': { id: 'samp-legacy', test_no: 'S-26-101', contract: 'T202601', sample_type: 'Soil', test_category: 'soil', status: 'in_progress', date_sampled: '2026-12-12', material_type: 'Borrow Type C', updated_at: '2026-12-20T10:00:00Z',
      lab_data: { liquid_limit: { bottle_no: 'B', wt_wet_soil_bottle: 30.68, wt_dry_bottle: 27.42, wt_bottle: 20.11, blows: 24 }, plastic_limit: { bottle_no: 'C', wt_wet_soil_bottle: 30.00, wt_dry_bottle: 29.01, wt_bottle: 20.10 }, sieves: { '2in': 0, '1in': 0, '0.375in': 10, no4: 40, no10: 75, no40: 300, no200: 420 }, total_sample_wt: 1026.7, wash_sample_wt: 114.3 } },
  };
  const persist = () => localStorage.setItem(KEY, JSON.stringify(rows));
  window.__rows = rows;
  function q(tbl) {
    let filterId = null; let pendingUpdate = null;
    const list = () => tbl === 'samples' ? Object.values(rows) : [];
    const match = () => list().filter(r => filterId == null || r.id === filterId).map(r => JSON.parse(JSON.stringify(r)));
    const o = {
      select() { return o; }, eq(k, v) { if (k === 'id') filterId = v; return o; }, neq() { return o; }, in() { return o; },
      ilike() { return o; }, or() { return o; }, is() { return o; }, not() { return o; }, gte() { return o; }, lte() { return o; },
      order() { return o; }, limit() { return o; }, range() { return o; },
      single() { const m = match(); return Promise.resolve({ data: m[0] || null, error: m[0] ? null : { message: 'not found' } }); },
      maybeSingle() { const m = match(); return Promise.resolve({ data: m[0] || null, error: null }); },
      insert(body) { return Promise.resolve({ data: body, error: null }); },
      update(body) { pendingUpdate = body; return o; },
      upsert() { return Promise.resolve({ data: [], error: null }); },
      delete() { return o; },
      then(res, rej) {
        if (pendingUpdate) {
          const r = rows[filterId];
          if (!r) return Promise.resolve({ data: [], error: null }).then(res, rej);
          Object.assign(r, JSON.parse(JSON.stringify(pendingUpdate)));
          r.updated_at = new Date().toISOString();
          persist();
          return Promise.resolve({ data: [JSON.parse(JSON.stringify(r))], error: null }).then(res, rej);
        }
        const m = match();
        return Promise.resolve({ data: m, error: null, count: m.length }).then(res, rej);
      },
    };
    return o;
  }
  window.supabase = { createClient: () => window.db };
  const install = () => {
    window.db = {
      from: q,
      rpc: () => Promise.resolve({ data: [], error: null }),
      auth: { getSession: () => Promise.resolve({ data: { session: null }, error: null }), getUser: () => Promise.resolve({ data: { user: null }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
      storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: '' } }) }) },
    };
  };
  install();
  document.addEventListener('DOMContentLoaded', install);
  window.addEventListener('load', install);
})()`;

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const w = (n) => 50 - 10 * Math.log10(n);
const llTrials = [[32, w(32), 'A1'], [25, w(25), 'A2'], [18, w(18), 'A3']];
const plTrials = [[18.2, 'P1'], [18.6, 'P2']];
const wet = (m) => (30 + m / 10).toFixed(2);

async function shot(send, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  const s = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(s.data, 'base64'));
}

async function openSample(evaluate, id) {
  await evaluate(`(() => {
    document.querySelectorAll('#setupOverlay,#userOverlay,#splashScreen,#ltSplash').forEach(e => e.style.display = 'none');
    currentUser = window.currentUser = { id: 'u-1', name: 'Lab Tech', role: 'lab', can_approve: true };
    if (typeof applyRoleUI === 'function') applyRoleUI('lab');
    
    return true;
  })()`);
  await evaluate(`switchView('soillab')`);
  await evaluate(`slLoadSample(${JSON.stringify(id)}).then(() => true)`);
  await sleep(400);
  await evaluate(`(() => { if (typeof slSetMobileDetail === 'function') slSetMobileDetail(true); return true; })()`);
}

async function typeInto(evaluate, id, value) {
  const ok = await evaluate(`(() => { const el = document.getElementById(${JSON.stringify(id)}); if (!el) return false; el.value = ${JSON.stringify(String(value))}; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  assert.ok(ok, 'field ' + id + ' exists');
}

const results = {};
for (const vp of [{ n: 'desktop', w: 1440, h: 900, m: false }, { n: 'mobile', w: 390, h: 844, m: true }]) {
  const run = await withLabtrakPage(ROOT, async ({ evaluate, send, reload }) => {
    await send('Emulation.setDeviceMetricsOverride', { width: vp.w, height: vp.h, deviceScaleFactor: vp.m ? 2 : 1, mobile: vp.m });
    await evaluate(`localStorage.removeItem('multill_mock_rows'); true`);
    await reload();
    await sleep(1500);
    await openSample(evaluate, 'samp-multi');

    // New sample defaults to Multipoint (Method A) with 3 LL trials and 2 PL trials.
    const init = await evaluate(`({ method: atlState.sl.method, ll: document.querySelectorAll('#sl_ll_multi .atl-trial').length, pl: document.querySelectorAll('#sl_pl_multi .atl-trial').length, oneShown: getComputedStyle(document.getElementById('sl_ll_onepoint')).display !== 'none' })`);
    assert.deepStrictEqual(init, { method: 'A', ll: 3, pl: 2, oneShown: false }, vp.n + ': new sample opens in multipoint with 3 LL + 2 PL trials');

    for (let i = 0; i < 3; i++) {
      const [n, m, b] = llTrials[i];
      await typeInto(evaluate, `sl_llm_${i}_blows`, n);
      await typeInto(evaluate, `sl_llm_${i}_bottle_no`, b);
      await typeInto(evaluate, `sl_llm_${i}_wt_wet_soil_bottle`, wet(m));
      await typeInto(evaluate, `sl_llm_${i}_wt_dry_bottle`, '30.00');
      await typeInto(evaluate, `sl_llm_${i}_wt_bottle`, '20.00');
    }
    for (let i = 0; i < 2; i++) {
      const [m, b] = plTrials[i];
      await typeInto(evaluate, `sl_plm_${i}_bottle_no`, b);
      await typeInto(evaluate, `sl_plm_${i}_wt_wet_soil_bottle`, wet(m));
      await typeInto(evaluate, `sl_plm_${i}_wt_dry_bottle`, '30.00');
      await typeInto(evaluate, `sl_plm_${i}_wt_bottle`, '20.00');
    }
    // Add / remove a 4th LL trial and a 3rd PL trial
    await evaluate(`document.getElementById('sl_ll_add_trial').click(); document.getElementById('sl_pl_add_trial').click(); true`);
    const added = await evaluate(`[document.querySelectorAll('#sl_ll_multi .atl-trial').length, document.querySelectorAll('#sl_pl_multi .atl-trial').length]`);
    assert.deepStrictEqual(added, [4, 3], vp.n + ': add trial');
    await evaluate(`document.querySelector('#sl_ll_multi [data-atl-act="remove"][data-atl-i="3"]').click(); document.querySelector('#sl_pl_multi [data-atl-act="remove"][data-atl-i="2"]').click(); true`);
    const removed = await evaluate(`[document.querySelectorAll('#sl_ll_multi .atl-trial').length, document.querySelectorAll('#sl_pl_multi .atl-trial').length]`);
    assert.deepStrictEqual(removed, [3, 2], vp.n + ': remove trial');

    const live = await evaluate(`({ ll: document.getElementById('sl_ll_value').textContent, fi: document.getElementById('sl_ll_flow_index').textContent, pl: document.getElementById('sl_pl_value').textContent, pi: document.getElementById('sl_pi_value').textContent, chart: !!document.querySelector('#sl_ll_results svg.atl-chart'), warn: !!document.getElementById('sl_ll_warnings'), m1: document.querySelector('#sl_ll_multi [data-atl-moist="ll-0"]').textContent })`);
    assert.strictEqual(live.ll, '36', vp.n + ': live LL');
    assert.strictEqual(live.fi, '10.0', vp.n + ': flow index');
    assert.strictEqual(live.pl, '18', vp.n + ': live PL');
    assert.strictEqual(live.pi, '18', vp.n + ': live PI');
    assert.ok(live.chart, vp.n + ': flow curve chart drawn');
    assert.ok(!live.warn, vp.n + ': no range warnings for 32/25/18');

    const layout = await evaluate(`(() => {
      const card = document.querySelector('#soillab-view [data-r18-test="soil_liquid_limit"]');
      const inputs = Array.from(document.querySelectorAll('#sl_ll_limits_ui input, #sl_pl_limits_ui input'));
      const over = inputs.filter(i => { const r = i.getBoundingClientRect(); return r.width > 0 && (r.right > window.innerWidth + 1 || r.left < -1); }).length;
      return { scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth, over, cardW: card.getBoundingClientRect().width };
    })()`);
    assert.ok(layout.scrollW <= layout.innerW + 1, vp.n + ': no horizontal overflow ' + JSON.stringify(layout));
    assert.strictEqual(layout.over, 0, vp.n + ': inputs inside viewport');
    await evaluate(`document.querySelector('#soillab-view [data-r18-test="soil_liquid_limit"]').scrollIntoView({ block: 'start' }); true`);
    await sleep(300);
    await shot(send, 'after-limits-' + vp.n);
    if (vp.m) {
      await evaluate(`document.querySelector('#soillab-view [data-r18-test="soil_plastic_limit"]').scrollIntoView({ block: 'start' }); true`);
      await sleep(300);
      await shot(send, 'after-limits-pl-mobile');
    }

    // Save limits
    await evaluate(`slSaveLabSection('limits').then(() => true)`);
    await sleep(300);
    const saved = await evaluate(`JSON.stringify(window.__rows['samp-multi'].lab_data)`);
    const savedLab = JSON.parse(saved);
    assert.strictEqual(savedLab.liquid_limit.method, 'A', vp.n + ': saved method A');
    assert.strictEqual(savedLab.liquid_limit.trials.length, 3, vp.n + ': saved 3 LL trials');
    assert.strictEqual(savedLab.plastic_limit.trials.length, 2, vp.n + ': saved 2 PL trials');

    // Reload the page and reopen
    await reload();
    await sleep(1500);
    await openSample(evaluate, 'samp-multi');
    const re = await evaluate(`({ method: atlState.sl.method, blows: [0,1,2].map(i => document.getElementById('sl_llm_' + i + '_blows').value), pl2: document.getElementById('sl_plm_1_wt_wet_soil_bottle').value, ll: document.getElementById('sl_ll_value').textContent, pl: document.getElementById('sl_pl_value').textContent })`);
    assert.strictEqual(re.method, 'A', vp.n + ': method A after reload');
    assert.deepStrictEqual(re.blows.map(Number), [32, 25, 18], vp.n + ': LL trials after reload');
    assert.strictEqual(Number(re.pl2), Number(wet(18.6)), vp.n + ': PL trial 2 after reload');
    assert.strictEqual(re.ll, '36');
    assert.strictEqual(re.pl, '18');

    // Grain size so the report can be generated, then report
    for (const [id, v] of [['sl_total_wt', 1026.7], ['sl_wash_wt', 114.3]]) await typeInto(evaluate, id, v);
    await evaluate(`(async () => { await slGenerateFromManual(); return true; })()`);
    await sleep(800);
    const rep = await evaluate(`(() => { const rv = document.getElementById('report-view'); const t = rv ? rv.innerText : ''; return { t, trials: document.querySelectorAll('#report-view .atterberg-trials tr').length, status: window.__rows['samp-multi'].status }; })()`);
    assert.ok(/LIQUID LIMIT \(T-89 A\)/.test(rep.t), vp.n + ': report shows Method A');
    assert.ok(/LIQUID LIMIT TRIALS — T-89 METHOD A \(MULTIPOINT\)/.test(rep.t), vp.n + ': report lists LL trials');
    assert.ok(/PLASTIC LIMIT TRIALS — T-90 \(AVERAGE OF 2 TRIALS\)/.test(rep.t), vp.n + ': report lists PL trials');
    assert.ok(/FLOW INDEX: 10\.0/.test(rep.t), vp.n + ': report shows flow index');
    assert.strictEqual(rep.trials, 7, vp.n + ': header rows + 3 LL + 2 PL trial rows');
    const llLine = rep.t.split('\n').find(l => /LIQUID LIMIT \(T-89 A\)/.test(l)) || '';
    assert.ok(/\b36\b/.test(rep.t), vp.n + ': report LL 36');
    await evaluate(`(() => { const el = document.querySelector('#report-view .atterberg-trials'); if (el) el.scrollIntoView({ block: 'center' }); return true; })()`);
    await sleep(300);
    await shot(send, 'after-report-' + vp.n);

    // Legacy one-point record: opens in One-point (Method B) with the same values and result
    await openSample(evaluate, 'samp-legacy');
    const leg = await evaluate(`({ method: atlState.sl.method, bottle: document.getElementById('sl_ll_bottle').value, blows: document.getElementById('sl_ll_blows').value, ll: document.getElementById('sl_ll_value').textContent, pl: document.getElementById('sl_pl_value').textContent, pi: document.getElementById('sl_pi_value').textContent, plRows: document.querySelectorAll('#sl_pl_multi .atl-trial').length, oneShown: getComputedStyle(document.getElementById('sl_ll_onepoint')).display !== 'none', multiShown: getComputedStyle(document.getElementById('sl_ll_multi')).display !== 'none' })`);
    assert.deepStrictEqual(leg, { method: 'B', bottle: 'B', blows: '24', ll: '44', pl: '11', pi: '33', plRows: 1, oneShown: true, multiShown: false }, vp.n + ': legacy one-point record unchanged');
    await evaluate(`(async () => { const s = slCurrentSample; await renderLB44(s, s.lab_data, calculateSieve(s.lab_data, s.lab_data.soil_sieve_nest, atterbergCalc(s.lab_data))); switchView('report'); return true; })()`);
    await sleep(500);
    const legRep = await evaluate(`(() => { const rv = document.getElementById('report-view'); return { t: rv.innerText, trials: rv.querySelectorAll('.atterberg-trials').length }; })()`);
    assert.ok(/LIQUID LIMIT \(T-89 B\)/.test(legRep.t), vp.n + ': legacy report keeps T-89 B');
    assert.strictEqual(legRep.trials, 0, vp.n + ': legacy report has no trials block');
    return { live, saved: { ll: savedLab.liquid_limit, pl: savedLab.plastic_limit }, re, layout, status: rep.status, llLine };
  }, { preScript: mockDb });
  if (run.skipped) { console.log('SKIP soil-multipoint-limits-smoke: ' + run.skipped); process.exit(0); }
  const real = run.errors.filter(e => !/Failed to load resource|InjectContentScripts|favicon|supabase/i.test(e));
  assert.strictEqual(real.length, 0, vp.n + ' page errors: ' + real.join(' | '));
  results[vp.n] = run.value;
  console.log(vp.n, JSON.stringify({ live: run.value.live, re: run.value.re, layout: run.value.layout, status: run.value.status }));
}
console.log('PASS soil-multipoint-limits-smoke');
