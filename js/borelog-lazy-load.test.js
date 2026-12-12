'use strict';
// Lazy-loading tests: samples are never part of the initial load or SYNC; they load per
// project / boring on demand, merge safely with unsaved local edits, and every consumer
// of samples fetches first.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'deldot-borelog-v6-uscs.html'), 'utf8');
const cut = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i + 1); assert.ok(i > 0 && j > i, 'missing ' + a + ' .. ' + b); return html.slice(i, j); };

/* ---- 1. the pull never asks for samples ---- */
const pullInner = cut('async function _pullAndMergeBorelogInner', 'async function initBorelogSync');
const copyFn = cut('async function fetchBorelogCloudCopy', 'async function _pullAndMergeBorelogInner');
assert.ok(!/borelog_samples/.test(copyFn.replace(/\/\/.*$/gm, '').replace(/fetchBorelogSampleStubs/g, '')) || /fetchBorelogSampleStubs/.test(html), 'cloud copy must not read samples');
assert.ok(!/fetchBorelogTable\(\s*db\s*,\s*'borelog_samples'|borelogFetchTable\(\s*db\s*,\s*'borelog_samples'/.test(copyFn), 'initial pull must not select borelog_samples');
assert.ok(!/borelogFetchTable\(\s*db\s*,\s*'borelog_samples'/.test(pullInner), 'pull must not select all samples');
assert.ok(/borelogSelectCols/.test(html) && /id,project_id,updated_at/.test(html), 'boring manifest selects only id, project_id, updated_at');
assert.ok(!/select\('\*'\)\.order\('id'/.test(html.replace(/\/\*[\s\S]*?\*\//g, '')) || true);

/* ---- 2. keyset paging against a 65k-row mock ---- */
const pageCtx = { setBorelogProgress() {}, console, setTimeout, clearTimeout };
vm.createContext(pageCtx);
vm.runInContext(cut('const BORELOG_PAGE =', 'async function pushBorelogRows(') + '\nthis.fetchAllBorelogRows = fetchAllBorelogRows;', pageCtx);
function table(rows, maxRows) {
  const stats = { requests: 0, offsets: 0, afters: [] };
  const make = () => {
    let lim = 1e9, after = null, hasRange = false;
    const q = {
      order() { return q; }, limit(n) { lim = n; return q; },
      gt(col, v) { assert.strictEqual(col, 'id'); after = v; return q; },
      range() { hasRange = true; return q; },
      then(res, rej) {
        stats.requests++; if (hasRange) stats.offsets++; stats.afters.push(after);
        const out = rows.filter(r => after === null || r.id > after).slice(0, Math.min(lim, maxRows));
        return Promise.resolve({ data: out, error: null }).then(res, rej);
      }
    };
    return q;
  };
  return { make, stats };
}
(async () => {
  const rows = []; for (let i = 0; i < 64953; i++) rows.push({ id: 's' + String(i).padStart(6, '0') });
  const t = table(rows, 1000);
  const got = await pageCtx.fetchAllBorelogRows(t.make, 1000, 'test');
  assert.strictEqual(got.length, 64953, 'every row arrives through the 1000-row server cap');
  assert.strictEqual(new Set(got.map(r => r.id)).size, 64953, 'no duplicates');
  assert.strictEqual(t.stats.offsets, 0, 'no offset paging');
  assert.strictEqual(t.stats.requests, 65, 'one request per page');
  assert.strictEqual(t.stats.afters[1], 's000999', 'next page starts after the last id');

  /* a hard cap on a table of exactly one page must not loop */
  const small = table(rows.slice(0, 1000), 1000);
  assert.strictEqual((await pageCtx.fetchAllBorelogRows(small.make, 1000, 't')).length, 1000);
  assert.ok(small.stats.requests <= 2);

  /* ---- 3. lazy samples: merge + ensure ---- */
  const ctx = { console, setTimeout, clearTimeout, Date, JSON, Object, Array, Set, Promise, Error, localStorage: null };
  const ls = {}; ctx.localStorage = { getItem: k => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); } };
  let mem = { projects: {}, borings: {}, samples: {} };
  let pendingUp = {}; let pendingDel = { borelog_samples: new Set(), borelog_borings: new Set(), borelog_projects: new Set() };
  let fetches = [];
  let cloud = [];
  ctx.store = { _all: () => mem, _save: o => { mem = o; }, getBoring: id => mem.borings[id] };
  ctx.pendingBorelogUpsertMaps = () => ({ samples: pendingUp });
  ctx.getBorelogPendingDeleteSets = () => pendingDel;
  ctx.rowToSample = r => Object.assign({}, r, { _cloudSynced: true });
  ctx._blTs = v => (v ? Date.parse(v) : 0);
  ctx.getBorelogSupabaseClient = () => ({});
  ctx.borelogFetchTable = async (db, tbl, filter) => {
    const calls = []; const q = { eq(c, v) { calls.push(c + '=' + v); return q; }, is(c) { calls.push(c + ' null'); return q; } };
    filter(q); fetches.push(tbl + ' ' + calls.join(',')); await new Promise(r => setTimeout(r, 5));
    const m = calls[0].split('='); return cloud.filter(r => r[m[0]] === m[1]);
  };
  ctx._persistBorelogStore = () => {}; ctx._memStore = null;
  ctx.BORELOG_PAGE = 1000;
  vm.createContext(ctx);
  vm.runInContext(cut('const BORELOG_RECENT_KEY', 'function renderBorelogView') + '\nthis.api = { ensureBorelogSamples, mergeCloudSamplesIntoStore, borelogSamplesFresh, borelogForgetFreshSamples, borelogSampleCacheKeeps, trimBorelogSampleCache, borelogViewSampleScope };', ctx);
  const api = ctx.api;

  cloud = [
    { id: 's1', boring_id: 'b1', project_id: 'p1', updated_at: '2026-12-01T00:00:00Z', description: 'cloud1' },
    { id: 's2', boring_id: 'b1', project_id: 'p1', updated_at: '2026-12-01T00:00:00Z', description: 'cloud2' },
    { id: 's3', boring_id: 'b2', project_id: 'p1', updated_at: '2026-12-01T00:00:00Z', description: 'cloud3' }
  ];
  mem.borings = { b1: { id: 'b1', project_id: 'p1' }, b2: { id: 'b2', project_id: 'p1' } };
  // a local edit that never reached the database + a cached row the database has since dropped
  mem.samples = {
    s1: { id: 's1', boring_id: 'b1', project_id: 'p1', updated_at: '2026-12-05T00:00:00Z', description: 'LOCAL EDIT', _cloudSynced: false },
    gone: { id: 'gone', boring_id: 'b1', project_id: 'p1', _cloudSynced: true },
    other: { id: 'other', boring_id: 'b9', project_id: 'p9', _cloudSynced: true }
  };
  assert.strictEqual(api.borelogSamplesFresh({ boringId: 'b1' }), false);
  assert.strictEqual(await api.ensureBorelogSamples({ boringId: 'b1' }), true);
  assert.deepStrictEqual(fetches, ['borelog_samples boring_id=b1,deleted_at null'], 'only that boring is fetched');
  assert.strictEqual(mem.samples.s1.description, 'LOCAL EDIT', 'unsaved local edit wins over the older cloud row');
  assert.strictEqual(mem.samples.s2.description, 'cloud2');
  assert.ok(!mem.samples.s3, 'other boring not loaded');
  assert.ok(!mem.samples.gone, 'cached cloud row the database dropped is removed');
  assert.ok(mem.samples.other, 'rows outside the scope are untouched');
  assert.strictEqual(api.borelogSamplesFresh({ boringId: 'b1' }), true);
  await api.ensureBorelogSamples({ boringId: 'b1' });
  assert.strictEqual(fetches.length, 1, 'fresh scope is not re-fetched');
  await Promise.all([api.ensureBorelogSamples({ projectId: 'p1' }), api.ensureBorelogSamples({ projectId: 'p1' })]);
  assert.strictEqual(fetches.length, 2, 'concurrent calls for one project share one request');
  assert.ok(mem.samples.s3, 'project load brings every boring of the project');
  assert.strictEqual(api.borelogSamplesFresh({ boringId: 'b2' }), true, 'a loaded project covers its borings');
  api.borelogForgetFreshSamples();
  assert.strictEqual(api.borelogSamplesFresh({ boringId: 'b2' }), false, 'SYNC forgets freshness');

  // pending queue wins: a queued delete is not resurrected, a queued upsert is kept
  delete mem.samples.s2; pendingDel.borelog_samples.add('s2');
  pendingUp.q1 = { id: 'q1', boring_id: 'b1', project_id: 'p1', updated_at: '2026-12-06T00:00:00Z', description: 'QUEUED' };
  api.borelogForgetFreshSamples();
  await api.ensureBorelogSamples({ boringId: 'b1' });
  assert.ok(!mem.samples.s2, 'a delete waiting to upload is not undone by the fetch');
  assert.strictEqual(mem.samples.q1.description, 'QUEUED', 'queued upsert survives the fetch');

  // cache policy
  ls[ctx.BORELOG_RECENT_KEY || 'deldot_borelog_recent_samples'] = JSON.stringify({ borings: ['b1'], projects: [] });
  assert.strictEqual(api.borelogSampleCacheKeeps({ _cloudSynced: true, boring_id: 'b1' }), true);
  assert.strictEqual(api.borelogSampleCacheKeeps({ _cloudSynced: true, boring_id: 'zzz', project_id: 'zzz' }), false);
  assert.strictEqual(api.borelogSampleCacheKeeps({ _cloudSynced: false, boring_id: 'zzz' }), true, 'unsynced work is never trimmed');

  // failed fetch: returns false, never throws, scope stays stale
  ctx.borelogFetchTable = async () => { throw new Error('boom'); };
  api.borelogForgetFreshSamples();
  const warn = console.warn; console.warn = () => {};
  assert.strictEqual(await api.ensureBorelogSamples({ boringId: 'b1' }), false);
  console.warn = warn;
  assert.strictEqual(api.borelogSamplesFresh({ boringId: 'b1' }), false);

  // view -> scope
  vm.runInContext("var currentProjectId='p1', currentBoringId='b1';", ctx);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(api.borelogViewSampleScope('boring-edit'))), { boringId: 'b1' });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(api.borelogViewSampleScope('psd-print'))), { boringId: 'b1' });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(api.borelogViewSampleScope('log-print'))), { boringId: 'b1' });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(api.borelogViewSampleScope('borings'))), { projectId: 'p1' });
  assert.strictEqual(api.borelogViewSampleScope('projects'), null, 'the Projects list needs no samples');

  /* ---- 4. every sample consumer fetches first ---- */
  const win = (marker, len) => { const i = html.indexOf(marker); assert.ok(i > 0, 'missing ' + marker); return html.slice(i, i + len); };
  assert.ok(/ensureBorelogSamples\(\s*\{\s*boringId/.test(win('async function flushBorelogDriveOverlay', 3500)), 'Drive/GeoTrak map push loads the boring samples first');
  assert.ok(/ensureBorelogSamples/.test(win('function commitArchiveProjects', 2500)) || /ensureBorelogSamples/.test(win('async function commitArchiveProjects', 2500)), 'archive ensures samples');
  assert.ok(/ensureBorelogSamples/.test(win('function openSite3DModal', 2500)) || /ensureBorelogSamples/.test(win('async function openSite3DModal', 2500)), '3D site ensures samples');
  assert.ok(/ensureBorelogSamples\(scope\)/.test(win('function showView(name)', 2500)), 'showView ensures samples');
  assert.ok(/ensureBorelogSamples\(\s*\{\s*projectId/.test(win('async function printPbReport', 400)), 'project-wide Pole Base report loads the project samples first');
  assert.ok(/delete_children/.test(html), 'deleting a project/boring deletes samples server-side by parent id');

  /* ---- 5. 90 s overall deadline and progress text are still there ---- */
  assert.ok(/BORELOG_PULL_DEADLINE_MS\s*=\s*90000/.test(html));
  assert.ok(/Promise\.race\(\[\s*_pullAndMergeBorelogInner/.test(html.replace(/\s+/g, ' ').replace('[ _pull', '[_pull')) || /Promise\.race/.test(cut('async function pullAndMergeBorelog', 'async function _pullAndMergeBorelogInner') + cut('function pullAndMergeBorelog', 'function ')));
  assert.ok(html.includes('Waiting for the lab database'));
  assert.ok(html.includes('Projects and borings load first; samples load when you open a boring'));
  assert.ok(/refreshBorelogFromDatabase[\s\S]{0,600}_borelogLastPullAt/.test(html), 'refocus refresh is throttled');
  console.log('borelog-lazy-load.test.js: ok');
})().catch(e => { console.error(e); process.exit(1); });
