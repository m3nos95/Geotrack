'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { readLabtrakSource, EXPECTED_BORELOG_BUILD } = require('./test-support/labtrak-source');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'deldot-borelog-v6-uscs.html'), 'utf8');
const sampletrack = readLabtrakSource();
const sql = fs.readFileSync(path.join(root, 'supabase/migrations/20261206_borelog_source.sql'), 'utf8');

assert.ok(html.includes("BORELOG_BUILD = '2026.12.09-drive-fix'"));
assert.ok(sampletrack.includes(`BORELOG_BUILD = '${EXPECTED_BORELOG_BUILD}'`));
assert.ok(sampletrack.includes('supabase/migrations/20261206_borelog_source.sql'));
assert.ok(sql.includes('created_by'));
assert.ok(sql.includes('updated_by'));
assert.ok(sql.includes('updated_at'));
assert.ok(sql.includes('st_current_role()'));
assert.ok(/GeoTrak/i.test(sql) && /Google Drive/i.test(sql));
assert.ok(html.includes('from += batch.length'));
assert.ok(!/const fallback = await makeQuery\(\)/.test(html), 'unpaginated range fallback would reintroduce the 30-row cap');
assert.ok(html.includes('BoreLog will not use this device'));
assert.ok(html.includes('buildBorelogWorkingStoreFromCloud'));
assert.ok(html.includes('setBorelogSourceState'));
assert.ok(!html.includes("updateBlSyncChip('pending', 'OFFLINE')"));
assert.ok(!html.includes("updateBlSyncChip('off', 'LOCAL')"));

const pageStart = html.indexOf('const BORELOG_PAGE =');
const pageEnd = html.indexOf('async function pushBorelogRows(');
assert.ok(pageStart > 0 && pageEnd > pageStart);
const pageCtx = {};
vm.createContext(pageCtx);
vm.runInContext(html.slice(pageStart, pageEnd) + '\nthis.fetchAllBorelogRows = fetchAllBorelogRows;', pageCtx);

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

const buildStart = html.indexOf('function buildBorelogWorkingStoreFromCloud');
const buildEnd = html.indexOf('async function fetchBorelogCloudCopy');
assert.ok(buildStart > 0 && buildEnd > buildStart, 'working-store builder not found');
const buildCtx = { _blTs: function (v) { return v ? new Date(v).getTime() : 0; } };
vm.createContext(buildCtx);
vm.runInContext(html.slice(buildStart, buildEnd) + '\nthis.buildBorelogWorkingStoreFromCloud = buildBorelogWorkingStoreFromCloud;', buildCtx);

(async function run() {
  const borings = Array.from({ length: 412 }, (_, i) => ({
    id: 'b' + String(i).padStart(4, '0'),
    project_id: 'p' + String(Math.floor(i / 20)).padStart(3, '0')
  }));
  const gotSilent = await pageCtx.fetchAllBorelogRows(silentMaxRows(borings, 30));
  assert.strictEqual(gotSilent.length, 412, 'silent db-max-rows=30 must still return every boring');

  const cloud = {
    projects: {
      keep: { id: 'keep', name: 'Cloud Project', updated_at: '2026-12-01T00:00:00Z' }
    },
    borings: {
      b1: { id: 'b1', project_id: 'keep', boring_no: 'B-1', updated_at: '2026-12-01T00:00:00Z' }
    },
    samples: {
      s1: { id: 's1', project_id: 'keep', boring_id: 'b1', sample_no: 1, updated_at: '2026-12-01T00:00:00Z' }
    }
  };
  const working = buildCtx.buildBorelogWorkingStoreFromCloud(
    cloud,
    {
      projects: {
        keep: { id: 'keep', name: 'Stale local', updated_at: '2026-11-01T00:00:00Z' }
      },
      borings: {},
      samples: {}
    },
    { borelog_projects: new Set(), borelog_borings: new Set(), borelog_samples: new Set() },
    new Set(['archived'])
  );
  assert.strictEqual(working.projects.keep.name, 'Cloud Project', 'cloud is the working copy when it is newer');
  assert.ok(!working.projects.onlyLocal, 'local-only leftovers are not the working list; they upload first');
  assert.strictEqual(working.borings.b1.boring_no, 'B-1');
  assert.strictEqual(working.samples.s1.sample_no, 1);

  const archivedOut = buildCtx.buildBorelogWorkingStoreFromCloud(
    { projects: { archived: { id: 'archived', name: 'Archived', updated_at: '2026-12-01T00:00:00Z' } }, borings: {}, samples: {} },
    { projects: {}, borings: {}, samples: {} },
    { borelog_projects: new Set(), borelog_borings: new Set(), borelog_samples: new Set() },
    new Set(['archived'])
  );
  assert.ok(!archivedOut.projects.archived, 'archived cloud projects stay off the open list');

  const pendingNewer = buildCtx.buildBorelogWorkingStoreFromCloud(
    cloud,
    {
      projects: { keep: { id: 'keep', name: 'Just saved', updated_at: '2026-12-06T12:00:00Z' } },
      borings: {},
      samples: {}
    },
    { borelog_projects: new Set(), borelog_borings: new Set(), borelog_samples: new Set() },
    new Set()
  );
  assert.strictEqual(pendingNewer.projects.keep.name, 'Just saved', 'in-flight save overlays cloud');

  console.log('borelog-source.test.js: cloud working list, leftover not shown, 412 past 30-row cap');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
