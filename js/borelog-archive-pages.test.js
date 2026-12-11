'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { readLabtrakSource, EXPECTED_BORELOG_BUILD } = require('./test-support/labtrak-source');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'deldot-borelog-v6-uscs.html'), 'utf8');
const sampletrack = readLabtrakSource();

assert.ok(html.includes("BORELOG_BUILD = '2026.12.11-list'"));
assert.ok(sampletrack.includes(`BORELOG_BUILD = '${EXPECTED_BORELOG_BUILD}'`));
assert.ok(html.includes('from += batch.length'));
assert.ok(!/const fallback = await makeQuery\(\)/.test(html), 'unpaginated range fallback would reintroduce the 30-row cap');
assert.ok(html.includes('A short page is not "the last page"'));
assert.ok(html.includes('migrateLocalArchivePacksToCloud()'));
assert.ok(html.includes('Archive is not the shared Drive folder'));
assert.ok(html.includes('Lab-database projects taken off the open list — not Google Drive'));

const start = html.indexOf('const BORELOG_PAGE =');
const end = html.indexOf('async function pushBorelogRows(');
assert.ok(start > 0 && end > start, 'fetchAllBorelogRows block not found');
const ctx = {};
vm.createContext(ctx);
vm.runInContext(html.slice(start, end) + '\nthis.fetchAllBorelogRows = fetchAllBorelogRows;', ctx);

function silentMaxRows(allRows, maxRows) {
  return function makeQuery() {
    const q = {
      order: function () { return q; },
      range: async function (from, to) {
        const want = Math.max(0, to - from + 1);
        return { data: allRows.slice(from, from + Math.min(want, maxRows)), error: null };
      }
    };
    return q;
  };
}

function rangeErrorThenPage(allRows, maxRows) {
  return function makeQuery() {
    const q = {
      order: function () { return q; },
      range: async function (from, to) {
        const want = Math.max(0, to - from + 1);
        if (want > maxRows) {
          return { data: null, error: { code: 'PGRST103', message: 'Requested range not satisfiable' } };
        }
        return { data: allRows.slice(from, to + 1), error: null };
      }
    };
    return q;
  };
}

(async function run() {
  const borings = Array.from({ length: 412 }, (_, i) => ({
    id: 'b' + String(i).padStart(4, '0'),
    project_id: 'p' + String(Math.floor(i / 20)).padStart(3, '0')
  }));

  const oldCap = borings.slice(0, 30);
  assert.strictEqual(oldCap.length, 30, 'control: first page of 30');

  const gotSilent = await ctx.fetchAllBorelogRows(silentMaxRows(borings, 30));
  assert.strictEqual(gotSilent.length, 412, 'silent db-max-rows=30 must still return every boring');
  assert.strictEqual(gotSilent[0].id, 'b0000');
  assert.strictEqual(gotSilent[411].id, 'b0411');

  const gotErr = await ctx.fetchAllBorelogRows(rangeErrorThenPage(borings, 30));
  assert.strictEqual(gotErr.length, 412, 'PGRST103 oversize range must shrink and page through all rows');

  const empty = await ctx.fetchAllBorelogRows(silentMaxRows([], 30));
  assert.strictEqual(empty.length, 0);

  const small = await ctx.fetchAllBorelogRows(silentMaxRows(borings.slice(0, 12), 30));
  assert.strictEqual(small.length, 12);

  function statementTimeoutThenPage(allRows, maxRows) {
    let failed = false;
    return function makeQuery() {
      const q = {
        order: function () { return q; },
        range: async function (from, to) {
          const want = Math.max(0, to - from + 1);
          if (!failed && want > maxRows) {
            failed = true;
            return { data: null, error: { code: '57014', message: 'statement timeout' } };
          }
          return { data: allRows.slice(from, from + Math.min(want, maxRows)), error: null };
        }
      };
      return q;
    };
  }
  const gotTimeout = await ctx.fetchAllBorelogRows(statementTimeoutThenPage(borings, 30));
  assert.strictEqual(gotTimeout.length, 412, 'statement timeout on a fat page must shrink and page through all rows');

  console.log('borelog-archive-pages.test.js: 412 borings past a 30-row cap and statement timeout');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
