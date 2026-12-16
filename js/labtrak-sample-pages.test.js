'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { readLabtrakSource, EXPECTED_APP_BUILD, EXPECTED_BORELOG_BUILD } = require('./test-support/labtrak-source');

const root = path.join(__dirname, '..');
const sampletrack = readLabtrakSource();
const borelog = fs.readFileSync(path.join(root, 'deldot-borelog-v6-uscs.html'), 'utf8');

assert.ok(sampletrack.includes(`APP_BUILD = '${EXPECTED_APP_BUILD}'`));
assert.ok(sampletrack.includes(`BORELOG_BUILD = '${EXPECTED_BORELOG_BUILD}'`), 'do not regress BoreLog cache bust');
assert.ok(sampletrack.includes('from += batch.length'));
assert.ok(sampletrack.includes('A short page is not "the last page"'));
assert.ok(sampletrack.includes('async function fetchAllLabtrakRows('));
assert.ok(sampletrack.includes('async function pushLeftoverConcreteSets('));
assert.ok(sampletrack.includes('function startLabtrakSampleLive('));
assert.ok(sampletrack.includes('pushLeftoverLabtrakLocalRows'));
assert.ok(sampletrack.includes("channel('labtrak-sample-live')"));
assert.ok(!/select\('\*'\)\.is\('deleted_at', null\)\.order\('created_at', \{ ascending: false \}\)\.limit\(500\)/.test(sampletrack),
  'sample list must not stop at a 500/30 row cap');
assert.ok(sampletrack.includes("fetchAllLabtrakRows(() => db.from('concrete_sets')"));
assert.ok(sampletrack.includes("fetchAllLabtrakRows(() => db.from('concrete_cylinders')"));
assert.ok(sampletrack.includes('Promise.all(['), 'concrete_sets and concrete_cylinders download in parallel');
assert.ok(sampletrack.includes('loadAllFieldTestsFromCloud'));
assert.ok(sampletrack.includes('loadAllCoreDrillsFromCloud'));
assert.strictEqual(borelog.includes('fetchAllLabtrakRows'), false, 'do not edit BoreLog');

const fnStart = sampletrack.indexOf('async function fetchAllLabtrakRows');
const fnEnd = sampletrack.indexOf('function buildLabtrakWorkingList');
assert.ok(fnStart > 0 && fnEnd > fnStart, 'fetchAllLabtrakRows block not found');
const ctx = {};
vm.createContext(ctx);
vm.runInContext(
  "const LABTRAK_PAGE = 1000; const LABTRAK_PAGE_MIN = 20;\n" +
  "function labtrakRangeNotAllowed(err) { const msg = String((err && (err.message || err.details || err.code || err)) || ''); return /PGRST103|416|not satisfiable|max.rows|requested range|range header/i.test(msg); }\n" +
  sampletrack.slice(fnStart, fnEnd) +
  '\nthis.fetchAllLabtrakRows = fetchAllLabtrakRows;',
  ctx
);

// Behaves like PostgREST: order(col) sorts, range() is an offset window, gt()+limit() is
// keyset paging, and every response is silently capped at db-max-rows.
function orderedRows(allRows, col, after) {
  const key = col || 'id';
  let rows = allRows.slice().sort((a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0));
  if (after != null) rows = rows.filter(r => r.id > after);
  return rows;
}

function silentMaxRows(allRows, maxRows) {
  return function makeQuery() {
    let col = null, after = null;
    const q = {
      order: function (c) { col = c; return q; },
      gt: function (c, v) { after = v; return q; },
      limit: async function (n) {
        return { data: orderedRows(allRows, col, after).slice(0, Math.min(n, maxRows)), error: null };
      },
      range: async function (from, to) {
        const want = Math.max(0, to - from + 1);
        return { data: orderedRows(allRows, col).slice(from, from + Math.min(want, maxRows)), error: null };
      }
    };
    return q;
  };
}

function rangeErrorThenPage(allRows, maxRows) {
  return function makeQuery() {
    let col = null, after = null;
    const tooBig = { data: null, error: { code: 'PGRST103', message: 'Requested range not satisfiable' } };
    const q = {
      order: function (c) { col = c; return q; },
      gt: function (c, v) { after = v; return q; },
      limit: async function (n) {
        if (n > maxRows) return tooBig;
        return { data: orderedRows(allRows, col, after).slice(0, n), error: null };
      },
      range: async function (from, to) {
        const want = Math.max(0, to - from + 1);
        if (want > maxRows) return tooBig;
        return { data: orderedRows(allRows, col).slice(from, to + 1), error: null };
      }
    };
    return q;
  };
}

(async function run() {
  const soil = Array.from({ length: 87 }, (_, i) => ({ id: 's' + String(i).padStart(4, '0'), test_category: 'soil' }));
  const agg = Array.from({ length: 41 }, (_, i) => ({ id: 'a' + String(i).padStart(4, '0'), test_category: 'aggregate' }));
  const field = Array.from({ length: 63 }, (_, i) => ({ id: 'f' + String(i).padStart(4, '0') }));
  const cores = Array.from({ length: 55 }, (_, i) => ({ id: 'c' + String(i).padStart(4, '0') }));
  const concrete = Array.from({ length: 74 }, (_, i) => ({ id: 'k' + String(i).padStart(4, '0') }));
  const all = soil.concat(agg, field, cores, concrete);

  assert.strictEqual(all.slice(0, 30).length, 30, 'control: first page of 30');

  const gotSilent = await ctx.fetchAllLabtrakRows(silentMaxRows(all, 30));
  assert.strictEqual(gotSilent.length, 87 + 41 + 63 + 55 + 74, 'silent db-max-rows=30 must still return every sample type');
  // Pages come back in id order (keyset paging on id).
  assert.strictEqual(gotSilent[0].id, 'a0000');
  assert.strictEqual(gotSilent[gotSilent.length - 1].id, 's0086');

  const gotErr = await ctx.fetchAllLabtrakRows(rangeErrorThenPage(all, 30));
  assert.strictEqual(gotErr.length, all.length, 'PGRST103 oversize range must shrink and page through all rows');

  const empty = await ctx.fetchAllLabtrakRows(silentMaxRows([], 30));
  assert.strictEqual(empty.length, 0);

  const small = await ctx.fetchAllLabtrakRows(silentMaxRows(soil.slice(0, 12), 30));
  assert.strictEqual(small.length, 12);

  const soilOnly = await ctx.fetchAllLabtrakRows(silentMaxRows(soil, 30));
  assert.strictEqual(soilOnly.length, 87);

  console.log('labtrak-sample-pages.test.js: ' + all.length + ' soil/agg/field/core/concrete rows past a 30-row cap');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
