'use strict';
// Disk IO fix: delta merge never wipes heavy fields, hidden tabs skip background refreshes,
// keyset paging, borelog registry reuse, and the slower polls.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const D = require('./labtrak-delta.js');
const { readLabtrakSource, EXPECTED_APP_BUILD } = require('./test-support/labtrak-source');
const root = path.join(__dirname, '..');
const page = readLabtrakSource();
const sw = fs.readFileSync(path.join(root, 'labtrak-sw.js'), 'utf8');
const fc = fs.readFileSync(path.join(root, 'js/modules/field-control.js'), 'utf8');
const map = fs.readFileSync(path.join(root, 'js/modules/maptrak.js'), 'utf8');
const ticket = fs.readFileSync(path.join(root, 'js/concrete-ticket-page.js'), 'utf8');
const psa = fs.readFileSync(path.join(root, 'psa/psa-app.js'), 'utf8');

function fnSource(src, name) {
  const re = new RegExp('(?:async\\s+)?function ' + name + '\\s*\\(');
  const m = re.exec(src);
  assert.ok(m, 'function ' + name + ' exists');
  let i = src.indexOf('{', m.index), depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (!depth) return src.slice(m.index, j + 1); }
  }
  throw new Error('unbalanced ' + name);
}

(async () => {
  // ---- stamps
  assert.ok(D.sameStamp('2026-12-15T10:00:00+00:00', '2026-12-15T10:00:00Z'));
  assert.ok(!D.sameStamp('2026-12-15T10:00:00Z', '2026-12-15T10:00:01Z'));
  assert.ok(!D.sameStamp(null, null), 'no stamp is never "same"');

  // ---- keepHeavy: a slim row never wipes a heavy field of the same version
  const prev = { id: 'a', updated_at: 'T1', lab_data: { mc: 12 }, nuclear_data: { d: 1 } };
  const slim = { id: 'a', updated_at: 'T1', status: 'Testing' };
  const kept = D.keepHeavy(slim, prev, ['lab_data', 'nuclear_data', 'density_data']);
  assert.deepStrictEqual(kept.lab_data, { mc: 12 });
  assert.deepStrictEqual(kept.nuclear_data, { d: 1 });
  assert.ok(!('density_data' in kept), 'absent on both stays absent');
  assert.strictEqual(slim.lab_data, undefined, 'input row not mutated');
  // a newer version does not inherit old heavy data
  assert.strictEqual(D.keepHeavy({ id: 'a', updated_at: 'T2' }, prev, ['lab_data']).lab_data, undefined);
  // a key the server sent (even null) wins
  assert.strictEqual(D.keepHeavy({ id: 'a', updated_at: 'T1', lab_data: null }, prev, ['lab_data']).lab_data, null);

  // ---- mergeManifest
  const held = D.toMap([
    { id: 1, updated_at: 'T1', lab_data: { x: 1 } },
    { id: 2, updated_at: 'T1', lab_data: { x: 2 } },
    { id: 3, updated_at: 'T1', lab_data: { x: 3 } },
  ]);
  const manifest = [{ id: 1, updated_at: 'T1' }, { id: 2, updated_at: 'T2' }, { id: 4, updated_at: 'T1' }];
  assert.deepStrictEqual(D.changedIds(held, manifest), [2, 4]);
  const fresh = D.toMap([{ id: 2, updated_at: 'T2', lab_data: { x: 22 } }, { id: 4, updated_at: 'T1', lab_data: null }]);
  const merged = D.mergeManifest(held, manifest, fresh, ['lab_data']);
  assert.deepStrictEqual(merged.map(r => r.id), [1, 2, 4], 'deleted id 3 dropped, new id 4 added');
  assert.strictEqual(merged[0], held.get('1'), 'unchanged row reused as-is (heavy data kept)');
  assert.deepStrictEqual(merged[1].lab_data, { x: 22 });

  // ---- deltaPull reads only changed rows
  const asked = [];
  const out = await D.deltaPull({
    prevById: held, heavyKeys: ['lab_data'],
    fetchManifest: async () => manifest,
    fetchByIds: async (ids) => { asked.push(ids.slice()); return [...fresh.values()].filter(r => ids.includes(r.id)); },
  });
  assert.deepStrictEqual(asked, [[2, 4]]);
  assert.strictEqual(out.length, 3);
  assert.deepStrictEqual(out[0].lab_data, { x: 1 });
  assert.strictEqual(await D.deltaPull({ prevById: new Map(), fetchManifest: async () => [], fetchByIds: async () => [] }), null, 'nothing held -> full pull');
  // nothing changed -> no row reads at all
  let calls = 0;
  const same = await D.deltaPull({ prevById: held, fetchManifest: async () => [{ id: 1, updated_at: 'T1' }], fetchByIds: async () => { calls++; return []; } });
  assert.strictEqual(calls, 0);
  assert.strictEqual(same[0], held.get('1'));

  // ---- hidden-tab decisions
  assert.strictEqual(D.liveRefreshAllowed('poll', true), false);
  assert.strictEqual(D.liveRefreshAllowed('realtime', true), false);
  assert.strictEqual(D.liveRefreshAllowed('realtime-concrete', true), false);
  assert.strictEqual(D.liveRefreshAllowed('poll', false), true);
  assert.strictEqual(D.liveRefreshAllowed('manual', true), true, 'user actions still run');

  // ---- registry cache
  assert.ok(D.registryCacheUsable(true, { rows: [], at: 1000 }, 1000 + 60000, 600000));
  assert.ok(!D.registryCacheUsable(false, { rows: [], at: 1000 }, 1001, 600000), 'foreground loads read fresh');
  assert.ok(!D.registryCacheUsable(true, { rows: [], at: 1000 }, 1000 + 600000, 600000), 'max age');
  assert.ok(!D.registryCacheUsable(true, null, 1, 600000));

  // ---- page: hidden realtime/poll skip, then exactly one refresh on becoming visible
  const ctx = {
    window: { LabtrakDelta: D }, document: { hidden: true }, console,
    scheduled: [], refreshed: [],
    scheduleLabtrakSampleLive(r) { ctx.scheduled.push(r); },
    refreshLabtrakSampleLive(o) { ctx.refreshed.push(o); return Promise.resolve(); },
  };
  vm.createContext(ctx);
  vm.runInContext('let _sampleLiveMissedWhileHidden = false;\n' +
    fnSource(page, 'labtrakLiveDeferWhileHidden') + '\n' +
    fnSource(page, 'onLabtrakSampleLiveWake') + '\n' +
    fnSource(page, 'onLabtrakSampleLiveTick') + '\n' +
    'this.defer = labtrakLiveDeferWhileHidden; this.wake = onLabtrakSampleLiveWake; this.tick = onLabtrakSampleLiveTick;', ctx);
  assert.strictEqual(ctx.defer('realtime'), true);
  ctx.tick();
  assert.strictEqual(ctx.refreshed.length, 0, 'hidden poll does nothing');
  ctx.document.hidden = false;
  ctx.wake();
  assert.deepStrictEqual(ctx.refreshed.map(o => [o.reason, o.force]), [['wake', true]], 'one forced refresh on show');
  ctx.wake();
  assert.deepStrictEqual(ctx.scheduled, ['wake'], 'later wakes go back to the normal throttled path');
  assert.strictEqual(ctx.defer('realtime'), false);
  // the realtime handlers use it
  const rt = fnSource(page, 'subscribeLabtrakSampleRealtime');
  assert.ok(rt.includes("labtrakLiveDeferWhileHidden('realtime')"));
  assert.ok(rt.includes("labtrakLiveDeferWhileHidden('realtime-concrete')"));

  // ---- page: keyset paging, continues past short pages, falls back without ids
  function mockQuery(rows, log) {
    const st = { gt: null, lim: null, range: null };
    const q = {
      order() { return q; },
      gt(c, v) { st.gt = v; return q; },
      limit(n) { st.lim = n; return run(); },
      range(a, b) { st.range = [a, b]; return run(); },
    };
    function run() {
      log.push(Object.assign({}, st));
      let out = rows.slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      if (st.range) out = out.slice(st.range[0], st.range[1] + 1);
      else { if (st.gt != null) out = out.filter(r => r.id > st.gt); out = out.slice(0, st.lim); }
      return Promise.resolve({ data: out.slice(0, 3), error: null }); // db-max-rows = 3
    }
    return q;
  }
  const pctx = { console, LABTRAK_PAGE: 1000, LABTRAK_PAGE_MIN: 20, labtrakRangeNotAllowed: () => false };
  vm.createContext(pctx);
  vm.runInContext(fnSource(page, 'fetchAllLabtrakRows') + '\nthis.fetchAll = fetchAllLabtrakRows;', pctx);
  const ids = ['e', 'a', 'c', 'b', 'g', 'd', 'f'].map(id => ({ id }));
  const log = [];
  const got = await pctx.fetchAll(() => mockQuery(ids, log));
  assert.deepStrictEqual(Array.from(got, r => r.id), ['a', 'b', 'c', 'd', 'e', 'f', 'g']);
  assert.deepStrictEqual(Array.from(log, l => l.gt), [null, 'c', 'f', 'g'], 'id > last on every page after the first');
  assert.ok(log.every(l => !l.range), 'no OFFSET ranges when ordered by id');
  const log2 = [];
  const byKey = await pctx.fetchAll(() => mockQuery(ids.map(r => ({ id: r.id, plant_key: r.id })), log2), null, 'plant_key');
  assert.strictEqual(byKey.length, 7);
  assert.ok(log2.every(l => l.range), 'other order columns keep range paging');

  // ---- wiring
  assert.ok(page.includes('const SAMPLE_LIVE_POLL_MS = 60000;'));
  assert.ok(page.includes('js/labtrak-delta.js?v=' + EXPECTED_APP_BUILD));
  assert.ok(sw.includes("'js/labtrak-delta.js?v=" + EXPECTED_APP_BUILD + "'"));
  assert.ok(fnSource(page, '_loadSamplesImpl').includes("labtrakDeltaOrFull('samples'"));
  assert.ok(fnSource(page, 'loadAllFieldTestsFromCloud').includes("labtrakDeltaOrFull('field_tests'"));
  const coreLoad = fnSource(page, 'loadAllCoreDrillsFromCloud');
  assert.ok(coreLoad.includes('FC_CORE_DRILL_LIST_SELECT') && coreLoad.includes("heavyKeys: ['photo_data']"));
  assert.ok(/FC_CORE_DRILL_LIST_SELECT = FC_CORE_DRILL_SELECT\.split/.test(fc));
  assert.ok(/fcLoadSessionCores[\s\S]{0,800}FC_CORE_DRILL_SELECT\b/.test(fc), 'opening a session loads cores with photos');
  assert.ok(map.includes('photo_data: core.photo_data') && map.includes('photo_data: c.photo_data'), 'map dedupe adopts photos');
  const reg = fnSource(page, 'loadBorelogRegistryRows');
  assert.ok(reg.indexOf('registryCacheUsable') < reg.indexOf('loadCloudDeletedBorelogIds'), 'cache checked before any borelog read');
  assert.ok(reg.includes('if (cloudOk) _borelogRegistryCache'));
  const live = fnSource(page, 'refreshLabtrakSampleLive');
  assert.ok(live.includes('_labtrakBackgroundRefresh++') && live.includes('_labtrakBackgroundRefresh - 1'));
  assert.ok(ticket.includes('document.hidden) return;') && ticket.includes("addEventListener('visibilitychange'"));
  assert.ok(/pullCloud\(\);\s*\}, 60000\)/.test(psa));
  assert.ok(psa.includes('(sourceHadCloud && !who.locked)'));
  console.log('labtrak-delta tests passed');
})().catch(e => { console.error(e); process.exit(1); });
