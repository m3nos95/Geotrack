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
assert.strictEqual(borelog.includes('fetchAllLabtrakRows'), false, 'do not edit BoreLog');
assert.strictEqual(borelog.includes('paintAllSamplesViews'), false, 'do not edit BoreLog');
assert.ok(!sampletrack.includes('cursor/photograph-camera-or-file'));
assert.ok(!sampletrack.includes('20261116_geotrak_lab_borings'));

const loadStart = sampletrack.indexOf('async function _loadSamplesImpl');
// Step 8: _loadSamplesImpl lives in js/modules/samples.js; the next function there is unarchiveSample.
const loadEnd = sampletrack.indexOf('async function unarchiveSample', loadStart);
assert.ok(loadStart > 0 && loadEnd > loadStart, '_loadSamplesImpl not found');
const impl = sampletrack.slice(loadStart, loadEnd);

assert.ok(impl.includes('function onSamplePage(soFar)'), 'first sample page must paint before later pages');
assert.ok(impl.includes('applyCloudSamples(soFar, { partial: true })'));
assert.ok(impl.includes('paintNow()'));
assert.ok(impl.includes('startExtras()'));
assert.ok(impl.includes('await extrasPromise'));
assert.ok(impl.includes('setLabtrakSourceUnreachable'));
assert.ok(impl.includes('allSamples = []'));
assert.ok(!impl.includes('offlineLoadCached'), 'unreachable DB is not a silent local list');

const fetchAt = impl.indexOf("await labtrakDeltaOrFull('samples'");
const extrasAwaitAt = impl.lastIndexOf('await extrasPromise');
const firstPaintAt = impl.indexOf('function onSamplePage');
const paintNowAt = impl.indexOf('const paintNow = () =>');
assert.ok(fetchAt > 0 && firstPaintAt > 0 && firstPaintAt < extrasAwaitAt);
assert.ok(extrasAwaitAt > fetchAt, 'do not wait on extras before samples pages finish');
assert.ok(paintNowAt > 0 && impl.slice(paintNowAt, paintNowAt + 120).includes('startExtras()'),
  'extras start from first paint, not before the first samples page');

const applyStart = sampletrack.indexOf('function applyCloudSamples');
const applyEnd = sampletrack.indexOf('async function loadAllFieldTestsFromCloud');
assert.ok(applyStart > 0 && applyEnd > applyStart);
const applyFn = sampletrack.slice(applyStart, applyEnd);
assert.ok(applyFn.includes('_samplesCloudComplete = !partial'));
assert.ok(applyFn.includes('cacheLabtrakSamples'));
assert.ok(/if \(!partial\)/.test(applyFn), 'complete pages still cache the sample list');

const extrasFnStart = sampletrack.indexOf('async function loadSampleRegistryExtras');
const extrasFnEnd = sampletrack.indexOf('const REGISTRY_HIDE_KEY');
assert.ok(extrasFnStart > 0 && extrasFnEnd > extrasFnStart);
const extrasFn = sampletrack.slice(extrasFnStart, extrasFnEnd);
assert.ok(extrasFn.includes('Promise.all(SAMPLE_REGISTRY_SOURCES.map'));
assert.ok(!/for \(const source of SAMPLE_REGISTRY_SOURCES\)/.test(extrasFn), 'extras must not load one table at a time');

assert.ok(sampletrack.includes("fetchAllLabtrakRows(() => db.from('borelog_samples')"));
assert.ok(!/borelog_samples'\)\.select\([^)]+\)\.is\('deleted_at', null\)\.order\('created_at', \{ ascending: false \}\)\.limit\(500\)/.test(sampletrack),
  'All Samples borelog extras must page until empty');

assert.ok(sampletrack.includes('setLabtrakSourceUnreachable'));
assert.ok(sampletrack.includes('LabTrak will not use this device'));
assert.ok(!/if \(!allSamples \|\| !allSamples.length\) offlineLoadCached\(\)/.test(sampletrack),
  'must not silently fill samples from this device after a cloud error');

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

function delayedSilentMaxRows(allRows, maxRows, delayMsAfterFirst) {
  let pages = 0;
  return function makeQuery() {
    let col = null, after = null;
    const wait = async () => {
      pages += 1;
      if (pages > 1 && delayMsAfterFirst) {
        await new Promise(resolve => setTimeout(resolve, delayMsAfterFirst));
      }
    };
    const q = {
      order: function (c) { col = c; return q; },
      gt: function (c, v) { after = v; return q; },
      limit: async function (n) {
        await wait();
        return { data: orderedRows(allRows, col, after).slice(0, Math.min(n, maxRows)), error: null };
      },
      range: async function (from, to) {
        await wait();
        const want = Math.max(0, to - from + 1);
        return { data: orderedRows(allRows, col).slice(from, from + Math.min(want, maxRows)), error: null };
      }
    };
    return q;
  };
}

(async function run() {
  const all = Array.from({ length: 87 }, (_, i) => ({ id: 's' + String(i).padStart(4, '0'), test_category: 'soil' }));

  const paints = [];
  let resolveFirst;
  const firstPaint = new Promise(resolve => { resolveFirst = resolve; });
  const resultP = ctx.fetchAllLabtrakRows(
    delayedSilentMaxRows(all, 30, 60),
    null,
    null,
    function onPage(soFar) {
      paints.push(soFar.length);
      if (paints.length === 1) resolveFirst(soFar.length);
    }
  );
  const firstCount = await firstPaint;
  assert.strictEqual(firstCount, 30, 'first paint is the first PostgREST page');
  assert.strictEqual(paints.length, 1, 'later pages must not block the first paint');
  const got = await resultP;
  assert.strictEqual(got.length, 87, 'still page until empty past db-max-rows=30');
  assert.ok(paints.length > 1, 'later pages keep arriving after first paint');
  assert.strictEqual(paints[paints.length - 1], 87);

  const silent = await ctx.fetchAllLabtrakRows(silentMaxRows(all, 30));
  assert.strictEqual(silent.length, 87);

  console.log('labtrak-all-samples-speed.test.js: first 30 rows paint before remaining pages; page until empty');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
