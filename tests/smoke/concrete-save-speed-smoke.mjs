#!/usr/bin/env node
// Concrete approve/cast: fewer sequential round trips, no whole-table hammering.
// Headless Chrome, hermetic mock db. SKIP when Chrome is missing.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.env.LABTRAK_ROOT || path.join(here, '..', '..'));

const script = `(() => new Promise(async (resolve) => {
  const DELAY = 50;
  const log = [];
  const handlers = {};
  const tables = { concrete_sets: [], concrete_cylinders: [], field_tests: [], samples: [] };

  function makeBuilder(table) {
    const st = { table: table, op: 'select', logged: false };
    function rec(op) {
      st.op = op || st.op;
      if (st.logged) return;
      st.logged = true;
      st.idx = log.length;
      log.push({ table: st.table, op: st.op, start: Date.now(), id: log.length });
    }
    const b = {
      select() { if (st.op !== 'delete') st.op = 'select'; return b; },
      upsert(payload) { st.payload = payload; rec('upsert'); return b; },
      insert(payload) { st.payload = payload; rec('insert'); return b; },
      update(payload) { st.payload = payload; rec('update'); return b; },
      delete() { st.op = 'delete'; return b; },
      eq(k, v) { st.eq = st.eq || {}; st.eq[k] = v; return b; },
      in(k, v) { st.in = v; if (st.op === 'delete') rec('delete'); return b; },
      is() { return b; },
      not() { return b; },
      or() { return b; },
      gte() { return b; },
      neq() { return b; },
      match() { return b; },
      order() { return b; },
      range(from, to) { st.from = from; st.to = to; rec(st.op); return b; },
      gt(k, v) { st.gt = v; return b; },
      limit(n) { st.from = 0; st.to = n - 1; rec(st.op); return b; },
      maybeSingle() { st.maybeSingle = true; rec(st.op); return b; },
      single() { return b.maybeSingle(); },
      then(ok, err) {
        if (!st.logged) rec(st.op);
        return new Promise(function (res) {
          setTimeout(function () {
            var rows = tables[st.table] || [];
            var data;
            if (st.op === 'delete') {
              data = null;
              if (st.in && st.table === 'concrete_cylinders' && st.idx != null) {
                log[st.idx].deleted = (st.in || []).slice();
              }
            } else if (st.maybeSingle) {
              data = null;
            } else if (st.table === 'concrete_cylinders' && st.op === 'select' && st.eq && st.eq.set_id) {
              var extras = [{ id: 'gone-cyl', set_id: st.eq.set_id }];
              data = extras;
            } else if (st.from != null) {
              data = rows.slice(st.from, (st.to == null ? st.from : st.to) + 1);
            } else {
              data = rows.slice();
            }
            res({ data: data, error: null, count: Array.isArray(data) ? data.length : 0 });
          }, DELAY);
        }).then(ok, err);
      }
    };
    return b;
  }

  function waves(calls) {
    const sorted = calls.slice().sort((a, b) => a.start - b.start);
    const out = [];
    sorted.forEach(c => {
      const last = out[out.length - 1];
      if (!last || c.start - last[0].start > 8) out.push([c]);
      else last.push(c);
    });
    return out;
  }

  db = {
    from: (t) => makeBuilder(t),
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }),
      getUser: async () => ({ data: { user: { id: 'u1' } } }),
      onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }
    },
    channel() {
      return {
        on(evt, filter, handler) { handlers[filter.table] = handler; return this; },
        subscribe() { return this; }
      };
    },
    removeChannel() {}
  };

  document.querySelectorAll('#userOverlay,#setupOverlay').forEach(el => {
    if (!el) return;
    el.classList.remove('open');
    el.style.display = 'none';
  });
  currentUser = { id: 'u1', name: 'Test', role: 'admin', can_approve_reports: true };
  _supabaseAuthSession = { user: { id: 'u1' } };
  _labtrakSourceState = 'ok';
  ensureWritableDbSession = async function () { return { ok: true }; };
  renderConcreteLog = function () {};
  renderBreakSchedule = function () {};
  if (typeof renderConcreteHub === 'function') renderConcreteHub = function () {};
  _anonBlocked = false;
  _samplesCloudComplete = true;
  allSamples = [{ id: 'agg1', test_no: 'A-1', test_category: 'aggregate', status: 'complete' }];
  _approvalRoutes = { routes: [
    { id: 'field-compaction', section_approver_id: 'u1', final_approver_id: 'u2', materials: ['compaction'] }
  ] };
  _approvalRoutesPromise = Promise.resolve(_approvalRoutes);
  _approvalFieldTestsCache = { at: 0, rows: null };
  _sampleLiveChannel = null;
  _sampleLiveDebounce = null;
  _lastSampleLiveAt = 0;
  _sampleLiveInFlight = null;
  window._sampleLiveNeedsFull = false;
  window._lastConcreteWriteAt = 0;
  try { localStorage.removeItem(CONCRETE_SYNC_QUEUE_KEY); } catch (e) {}
  try { localStorage.removeItem(CONCRETE_KEY); } catch (e) {}

  const set = {
    id: 'CON-TEST',
    testNo: 'T-1',
    contract: 'T201904',
    pourLocation: 'Pier 1',
    castDate: '2026-01-01',
    cylinders: [
      { cylId: 'c1', breakAge: 7, status: 'pending' },
      { cylId: 'c2', breakAge: 14, status: 'pending' },
      { cylId: 'c3', breakAge: 28, status: 'pending' }
    ],
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z'
  };
  saveConcreteSets([set]);

  // 1. syncConcreteSetToCloud: <= 3 sequential waves before delete; cyl upsert + select same tick; still deletes
  log.length = 0;
  const sync1 = await syncConcreteSetToCloud(set);
  const syncCalls = log.slice();
  const cylUpsert = syncCalls.find(c => c.table === 'concrete_cylinders' && c.op === 'upsert');
  const cylSelect = syncCalls.find(c => c.table === 'concrete_cylinders' && c.op === 'select');
  const cylDelete = syncCalls.find(c => c.table === 'concrete_cylinders' && c.op === 'delete');
  const beforeDelete = syncCalls.filter(c => c.op !== 'delete');
  const w = waves(beforeDelete);

  // 2. writeApprovalStatus returns before mocked cloud calls finish
  log.length = 0;
  const t0 = performance.now();
  const approved = await writeApprovalStatus(
    { id: 'CON-TEST', _approvalTable: 'concrete', _concreteSetId: 'CON-TEST', _approvalKind: 'concrete' },
    { dist_status: 'approved', dist_approved_by: 'u1', dist_approved_at: new Date().toISOString() }
  );
  const approveMs = performance.now() - t0;
  const stored = JSON.parse(localStorage.getItem(CONCRETE_KEY) || '[]');
  const storedSet = stored.find(s => s.id === 'CON-TEST');

  // 3. refreshApprovalBadge shares one in-flight run + 20s field_tests cache; no samples download
  log.length = 0;
  _approvalFieldTestsCache = { at: 0, rows: null };
  const p1 = refreshApprovalBadge();
  const p2 = refreshApprovalBadge();
  const p3 = refreshApprovalBadge();
  await Promise.all([p1, p2, p3]);
  await refreshApprovalBadge();
  const fieldTests = log.filter(c => c.table === 'field_tests');
  const samples = log.filter(c => c.table === 'samples');

  // 4. own concrete realtime echo does not loadSamples; samples event + poll still do
  let loadCalls = 0;
  const origLoad = loadSamples;
  loadSamples = async function () { loadCalls += 1; return allSamples; };
  _sampleLiveChannel = null;
  subscribeLabtrakSampleRealtime();
  const afterSync = Date.now();
  window._lastConcreteWriteAt = afterSync;
  _lastSampleLiveAt = 0;
  _sampleLiveInFlight = null;
  window._sampleLiveNeedsFull = false;
  const beforeEcho = loadCalls;
  if (handlers.concrete_sets) handlers.concrete_sets({ table: 'concrete_sets' });
  await new Promise(r => setTimeout(r, 500));
  const afterEcho = loadCalls;
  _lastSampleLiveAt = 0;
  if (handlers.samples) handlers.samples({ table: 'samples' });
  await new Promise(r => setTimeout(r, 500));
  const afterSamplesEvent = loadCalls;
  _lastSampleLiveAt = 0;
  _sampleLiveInFlight = null;
  window._sampleLiveNeedsFull = false;
  await refreshLabtrakSampleLive({ reason: 'poll' });
  const afterPoll = loadCalls;
  loadSamples = origLoad;

  await new Promise(r => setTimeout(r, DELAY * 6));
  try { localStorage.removeItem(CONCRETE_SYNC_QUEUE_KEY); } catch (e) {}

  // 5. pullAndMergeConcreteSets with unchanged data skips localStorage write
  const pullSet = storedSet || set;
  pullSet._cloudSynced = true;
  saveConcreteSets([pullSet]);
  tables.concrete_sets = [concreteSetToRow(pullSet)];
  tables.concrete_cylinders = concreteCylindersToRows(pullSet);
  await pullAndMergeConcreteSets();
  let writes = 0;
  const origSetItem = localStorage.setItem.bind(localStorage);
  localStorage.setItem = function (k, v) {
    if (k === CONCRETE_KEY) writes += 1;
    return origSetItem(k, v);
  };
  await pullAndMergeConcreteSets();
  localStorage.setItem = origSetItem;

  resolve({
    syncOk: !!(sync1 && sync1.ok),
    waves: w.map(group => group.map(c => c.table + '.' + c.op)),
    waveCount: w.length,
    sameTick: !!(cylUpsert && cylSelect && Math.abs(cylUpsert.start - cylSelect.start) <= 8),
    deleted: (cylDelete && cylDelete.deleted) || [],
    approveMs,
    approvalStatus: storedSet && storedSet.approval && storedSet.approval.status,
    approvedId: approved && approved.id,
    fieldTests: fieldTests.length,
    samples: samples.length,
    beforeEcho, afterEcho, afterSamplesEvent, afterPoll,
    pullWrites: writes,
    build: typeof APP_BUILD === 'string' ? APP_BUILD : null
  });
}))()`;

const run = await withLabtrakPage(root, async ({ evaluate }) => {
  return evaluate(script);
}, { settleMs: Number(process.env.SMOKE_SETTLE_MS || 2500) });

if (run.skipped) { console.log('SKIP concrete-save-speed-smoke: ' + run.skipped); process.exit(0); }
if (run.errors && run.errors.length) {
  const allow = [/concrete approval sync/i];
  const bad = run.errors.filter(e => !allow.some(r => r.test(e)));
  if (bad.length) {
    console.error('FAIL concrete-save-speed-smoke console\n  ' + bad.join('\n  '));
    process.exit(1);
  }
}
const out = run.value;
assert.ok(out && out.syncOk, 'syncConcreteSetToCloud must succeed');
assert.ok(out.waveCount <= 3, 'at most 3 sequential waves before delete, got ' + out.waveCount + ' ' + JSON.stringify(out.waves));
assert.ok(out.sameTick, 'cylinder upsert and existing-ids select must start in the same tick');
assert.ok(out.deleted.includes('gone-cyl'), 'must delete cylinder ids no longer in the set, got ' + JSON.stringify(out.deleted));
assert.ok(out.approveMs < 40, 'writeApprovalStatus must resolve before cloud round trips, took ' + out.approveMs + 'ms');
assert.strictEqual(out.approvalStatus, 'approved', 'localStorage set must have the new approval');
assert.strictEqual(out.approvedId, 'CON-TEST');
assert.strictEqual(out.fieldTests, 1, 'one field_tests download, got ' + out.fieldTests);
assert.strictEqual(out.samples, 0, 'no samples download when the in-memory list is complete, got ' + out.samples);
assert.strictEqual(out.afterEcho, out.beforeEcho, 'own concrete realtime echo must not call loadSamples');
assert.ok(out.afterSamplesEvent > out.afterEcho, 'samples table event must still loadSamples');
assert.ok(out.afterPoll > out.afterSamplesEvent, '20s poll must still loadSamples');
assert.strictEqual(out.pullWrites, 0, 'unchanged pullAndMergeConcreteSets must not write localStorage');
console.log('concrete-save-speed-smoke: ok waves=' + out.waveCount + ' approveMs=' + Math.round(out.approveMs) +
  ' field_tests=' + out.fieldTests + ' samples=' + out.samples + ' echo=' + out.afterEcho +
  ' event=' + out.afterSamplesEvent + ' poll=' + out.afterPoll + ' build=' + out.build);
console.log('PASS concrete-save-speed-smoke');
