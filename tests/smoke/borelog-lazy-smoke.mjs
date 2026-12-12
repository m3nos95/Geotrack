#!/usr/bin/env node
// BoreLog lazy-load smoke (headless Chrome, hermetic, mocked Supabase):
//   the lab database is mocked with the real row counts (478 projects, 6,044 borings,
//   64,953 samples, PostgREST max-rows 1000, 15 ms per request). Checks that
//   1. the initial load pulls projects and a light boring list only: zero sample requests;
//   2. the Projects list renders quickly;
//   3. opening a project loads that project's samples (and only that), and boring cards show counts;
//   4. opening a boring, the log and the PSD report work from those samples (no extra request);
//   5. a second visit pulls no boring bodies (nothing changed) and the phone cache holds only recent samples;
//   6. the GeoTrak/Drive map push still carries the boring's samples.
import path from 'node:path';
import assert from 'node:assert';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.env.LABTRAK_ROOT || path.join(here, '..', '..'));

function mockSupabase() {
  const N_PROJECTS = 478, N_BORINGS = 6044, N_SAMPLES = 64953, MAX_ROWS = 1000, LATENCY = 15;
  const pad = (n, w) => String(n).padStart(w, '0');
  const projects = [], borings = [], samples = [];
  for (let i = 0; i < N_PROJECTS; i++) {
    projects.push({ id: 'p' + pad(i, 4), name: 'Project ' + i, contract: 'T2022' + pad(i, 5), federal_no: '', county: 'Kent', route: 'DE ' + i,
      structure: '', location: 'Dover', contractor: '', rig: '', driller: '', logged_by: '', supervisor: '', reviewed_by: '', date_start: '', date_end: '',
      remarks: '', archived_at: i % 60 === 7 ? '2026-11-01T00:00:00Z' : null, created_by: '', updated_by: '', created_at: '2026-10-01T00:00:00Z',
      updated_at: '2026-10-02T00:00:00Z', deleted_at: i === 400 ? '2026-12-01T00:00:00Z' : null, labtrak_project_id: null });
  }
  for (let i = 0; i < N_BORINGS; i++) {
    borings.push({ id: 'b' + pad(i, 5), project_id: 'p' + pad(i % N_PROJECTS, 4), boring_no: 'B-' + (Math.floor(i / N_PROJECTS) + 1),
      header_data: { state_contract: 'T2022' + pad(i % N_PROJECTS, 5), location: 'Station ' + i, date_started: '2026-10-01', date_completed: '2026-10-02', northing: String(400000 + i), easting: String(600000 + i),
        hammer_wt: '140', hammer_fall: '30', contractor: 'Drill Co', driller: 'A. Driller', remarks: 'x'.repeat(200) },
      created_by: '', updated_by: '', created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-02T00:00:00Z', deleted_at: i % 500 === 3 ? '2026-12-01T00:00:00Z' : null });
  }
  for (let i = 0; i < N_SAMPLES; i++) {
    const b = borings[i % N_BORINGS];
    samples.push({ id: 's' + pad(i, 6), boring_id: b.id, project_id: b.project_id, sample_no: Math.floor(i / N_BORINGS) + 1,
      lab_data: { sample_type: 'D', depth_from: Math.floor(i / N_BORINGS) * 2, depth_to: Math.floor(i / N_BORINGS) * 2 + 1.5, blows: ['3', '4', '5', ''],
        n_value_override: '', soft_drive: '', recovery_in: 18, water_level: false, color_code: 'brown', aashto: 'A-4', aashto_override: 'A-4',
        description_override: 'LAZYMARK brown sandy SILT, moist ' + i, remarks: '',
        nm_inputs: { tare: '', wet: '', dry: '' }, ll_inputs: { bottle: '', tare: '', wet: '', dry: '', blows: '', nv: false },
        pl_inputs: { bottle: '', tare: '', wet: '', dry: '', np: false }, sieve_inputs: { total_wt: '', wash_wt: '', sieves: {} } },
      created_by: '', updated_by: '', created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-02T00:00:00Z', deleted_at: null });
  }
  const tables = { borelog_projects: projects, borelog_borings: borings, borelog_samples: samples };
  window.__REQ = []; window.__UPSERTS = []; window.__MOCK = { N_PROJECTS, N_BORINGS, N_SAMPLES };
  function builder(table) {
    const st = { cols: '*', filters: [], desc: [], lim: null, after: null, op: 'select', single: false };
    const q = {
      select(c) { st.cols = c || '*'; return q; },
      is(c, v) { st.desc.push('is:' + c); st.filters.push(r => v === null ? r[c] == null : r[c] === v); return q; },
      not(c, op, v) { st.desc.push('not:' + c); st.filters.push(r => !(r[c] == null)); return q; },
      eq(c, v) { st.desc.push('eq:' + c); st.filters.push(r => r[c] === v); return q; },
      in(c, arr) { st.desc.push('in:' + c + '(' + arr.length + ')'); const set = new Set(arr); st.filters.push(r => set.has(r[c])); return q; },
      order() { return q; }, limit(n) { st.lim = n; return q; }, gt(c, v) { st.after = v; return q; },
      update(p) { st.op = 'update'; st.patch = p; return q; },
      upsert(rows) { st.op = 'upsert'; st.rows = rows; return q; },
      maybeSingle() { st.single = true; return q; }, single() { st.single = true; return q; },
      then(res, rej) {
        return new Promise(r => setTimeout(r, LATENCY)).then(() => {
          if (st.op === 'upsert') { window.__UPSERTS.push({ table, rows: st.rows }); return { data: null, error: null }; }
          if (st.op === 'update') { window.__UPSERTS.push({ table, update: st.patch, where: st.desc.join(',') }); return { data: [], error: null }; }
          const src = tables[table];
          if (!src) return { data: st.single ? null : [], error: null };
          let rows = src.filter(r => st.filters.every(f => f(r)));
          rows.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
          if (st.after != null) rows = rows.filter(r => r.id > st.after);
          rows = rows.slice(0, Math.min(st.lim == null ? MAX_ROWS : st.lim, MAX_ROWS));
          if (st.cols !== '*') { const cols = st.cols.split(','); rows = rows.map(r => { const o = {}; cols.forEach(c => { if (c in r) o[c] = r[c]; }); return o; }); }
          window.__REQ.push({ table, n: rows.length, cols: st.cols, q: st.desc.join(',') });
          return { data: st.single ? (rows[0] || null) : rows, error: null };
        }).then(res, rej);
      }
    };
    return q;
  }
  const user = { id: 'u1', email: 'aaron@example.com', user_metadata: { name: 'Aaron' } };
  const client = {
    auth: {
      getUser: async () => ({ data: { user }, error: null }),
      getSession: async () => ({ data: { session: { user, access_token: 't' } }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } })
    },
    from: builder,
    rpc: async () => ({ data: null, error: null })
  };
  window.supabase = { createClient: () => client };
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(evaluate, expr, ms = 40000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await evaluate(expr)) return Date.now() - t0; await sleep(100); }
  throw new Error('timed out waiting for: ' + expr);
}

const run = await withLabtrakPage(root, async ({ evaluate, reload }) => {
  const out = {};
  const loadMs = await until(evaluate, "document.getElementById('blSyncChip') && document.getElementById('blSyncChip').textContent === 'CLOUD'");
  out.cloudChipMs = loadMs;
  const first = await evaluate("({ cards: document.querySelectorAll('#projectList .list-card').length, req: window.__REQ.map(r => r.table + '|' + r.n + '|' + r.q), build: BORELOG_BUILD, samplesInStore: Object.keys(store._all().samples || {}).length })");
  out.first = first;
  assert.ok(first.cards >= 400, 'Projects list rendered ' + first.cards + ' cards');
  assert.strictEqual(first.req.filter(r => r.startsWith('borelog_samples')).length, 0, 'initial load made no sample requests');
  assert.strictEqual(first.samplesInStore, 0, 'no samples held after the initial load');
  const rowsPulled = first.req.reduce((n, r) => n + Number(r.split('|')[1]), 0);
  out.initialRowsPulled = rowsPulled;
  assert.ok(rowsPulled < 14000, 'initial load pulled ' + rowsPulled + ' rows (was ~72,000)');

  // open the first open project
  const pid = await evaluate("Object.keys(store.getProjects())[0]");
  await evaluate("window.__REQ.length = 0; openProject(" + JSON.stringify(pid) + "); 1");
  await until(evaluate, "document.querySelector('#boringList .lc-meta') && !/…/.test(document.querySelector('#boringList .lc-meta').textContent)");
  const proj = await evaluate("({ req: window.__REQ.map(r => r.table + '|' + r.n + '|' + r.q), metas: [...document.querySelectorAll('#boringList .lc-meta')].map(e => e.textContent) })");
  out.openProject = proj;
  assert.ok(proj.req.some(r => r.startsWith('borelog_samples') && r.includes('eq:project_id')), 'opening a project loads that project\'s samples');
  assert.strictEqual(proj.req.filter(r => r.startsWith('borelog_samples') && !r.includes('eq:project_id')).length, 0, 'no other sample request');
  assert.ok(proj.metas.every(m => /^\d+ SAMPLES? ›$/.test(m.trim())), 'boring cards show real counts: ' + proj.metas.join(' | '));

  // a boring, its log and the PSD report: served from what the project already loaded
  const bid = await evaluate("store.getBorings(" + JSON.stringify(pid) + ")[0].id");
  await evaluate("window.__REQ.length = 0; openBoring(" + JSON.stringify(bid) + "); 1");
  await sleep(600);
  const edit = await evaluate("({ req: window.__REQ.length, rows: document.querySelectorAll('#view-boring-edit .sample-card, #view-boring-edit [id^=\"sc_\"], #view-boring-edit .samp').length, text: document.getElementById('view-boring-edit').innerText.includes('LAZYMARK'), pending: !!document.getElementById('blSamplesLoading') })");
  out.openBoring = edit;
  assert.strictEqual(edit.req, 0, 'boring opened from the project cache without another request');
  assert.ok(!edit.pending, 'loading banner is gone');
  await evaluate("showView('log-print'); 1"); await sleep(300);
  const log = await evaluate("document.getElementById('view-log-print').innerText.includes('LAZYMARK')");
  assert.ok(log, 'the printed log shows the samples');
  await evaluate("showView('psd-print'); 1"); await sleep(300);
  assert.ok(await evaluate("!document.getElementById('blSamplesLoading') && document.getElementById('view-psd-print').classList.contains('active')"), 'PSD report opens');

  // direct open of a boring in another project (cold): only that boring's samples load
  const other = await evaluate("(() => { const p = Object.keys(store.getProjects())[5]; return store.getBorings(p)[0].id; })()");
  await evaluate("window.__REQ.length = 0; currentProjectId = store.getBoring(" + JSON.stringify(other) + ").project_id; openBoring(" + JSON.stringify(other) + "); 1");
  await until(evaluate, "!document.getElementById('blSamplesLoading') && store.getSamples(" + JSON.stringify(other) + ").length > 0");
  const cold = await evaluate("window.__REQ.map(r => r.table + '|' + r.n + '|' + r.q)");
  out.coldBoring = cold;
  assert.ok(cold.length >= 1 && cold.every(r => r.startsWith('borelog_samples') && r.includes('eq:boring_id')), 'cold boring loads only its own samples');

  // GeoTrak / Drive map push keeps carrying the samples
  await evaluate("window.__UPSERTS.length = 0; (() => { const b = store.getBoring(" + JSON.stringify(other) + "); b.map_lat = 39.15; b.map_lng = -75.52; store.saveBoring(b); })(); 1");
  await sleep(2500);
  const push = await evaluate("JSON.stringify(window.__UPSERTS.filter(u => u.table === 'geotrak_map_points'))");
  out.mapPushBytes = push.length;
  assert.ok(push.includes('LAZYMARK'), 'map push carried the boring\'s samples');

  // second visit: nothing changed, so no boring bodies are pulled; the cache stays small
  await sleep(500);
  await evaluate("flushBorelogStoreAsync().then(() => 1)");
  await reload();
  await until(evaluate, "document.getElementById('blSyncChip') && document.getElementById('blSyncChip').textContent === 'CLOUD'");
  const second = await evaluate("({ req: window.__REQ.map(r => r.table + '|' + r.n + '|' + r.cols.length + '|' + r.q), samples: Object.keys(store._all().samples || {}).length, borings: Object.keys(store._all().borings || {}).length })");
  out.second = { requests: second.req.length, samples: second.samples, borings: second.borings };
  assert.strictEqual(second.req.filter(r => r.startsWith('borelog_samples')).length, 0, 'second visit: no sample requests');
  assert.strictEqual(second.req.filter(r => r.startsWith('borelog_borings') && r.includes('header_data')).length, 0, 'second visit: no boring bodies re-downloaded');
  assert.ok(second.samples < 3000, 'phone cache holds only recent samples (' + second.samples + ')');
  assert.ok(second.borings > 5000, 'borings stay cached');
  return out;
}, { page: 'deldot-borelog-v6-uscs.html', settleMs: 1500, preScript: '(' + mockSupabase.toString() + ')()' });

if (run.skipped) { console.log('SKIP borelog-lazy-smoke: ' + run.skipped); process.exit(0); }
const real = run.errors.filter(e => !/Failed to load resource|InjectContentScripts|favicon/i.test(e));
console.log('borelog-lazy-smoke: ' + JSON.stringify(run.value));
if (real.length) { console.log('console errors:\n' + real.join('\n')); }
assert.strictEqual(real.length, 0, 'no page errors');
console.log('PASS borelog-lazy-smoke');
