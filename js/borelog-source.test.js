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

assert.ok(html.includes("BORELOG_BUILD = '2026.12.12-lazy1'"));
assert.ok(sampletrack.includes(`BORELOG_BUILD = '${EXPECTED_BORELOG_BUILD}'`));
assert.ok(sampletrack.includes('supabase/migrations/20261206_borelog_source.sql'));
assert.ok(sql.includes('created_by'));
assert.ok(sql.includes('updated_by'));
assert.ok(sql.includes('updated_at'));
assert.ok(sql.includes('st_current_role()'));
assert.ok(/GeoTrak/i.test(sql) && /Google Drive/i.test(sql));
assert.ok(html.includes("q.gt('id', last)"), 'paging is keyset (id > last), not an offset');
assert.ok(!/const fallback = await makeQuery\(\)/.test(html), 'unpaginated range fallback would reintroduce the 30-row cap');
assert.ok(html.includes('BoreLog will not use this device'));
assert.ok(html.includes('buildBorelogWorkingStoreFromCloud'));
assert.ok(html.includes('setBorelogSourceState'));
assert.ok(html.includes('setBorelogSourceFromError'));
assert.ok(html.includes('borelogBannerTitle'));
assert.ok(html.includes('borelogListVsDriveCopy'));
assert.ok(html.includes('bl-source-banner hint'));
assert.ok(html.includes('Does not import Drive files into this list'));
assert.ok(html.includes('does not scan the shared Drive folder'));
assert.ok(!/listDriveGeo|downloadDriveGeo|importDriveGeo/i.test(html), 'do not invent a Drive .GEO scan');
assert.ok(html.includes("updateBlSyncChip('pending', 'CACHE')"));
assert.ok(html.includes("updateBlSyncChip('err', 'SIGN-IN')"));
assert.ok(!html.includes("updateBlSyncChip('pending', 'OFFLINE')"));
assert.ok(!html.includes("updateBlSyncChip('off', 'LOCAL')"));

const pullStart = html.indexOf('async function pullAndMergeBorelog');
const pullEnd = html.indexOf('async function initBorelogSync');
assert.ok(pullStart > 0 && pullEnd > pullStart, 'pullAndMergeBorelog not found');
const pull = html.slice(pullStart, pullEnd);
assert.ok(pull.indexOf('fetchBorelogCloudCopy') < pull.indexOf('migrateLocalOpenCacheToCloud'),
  'cloud read must run before leftover upload so a leftover write cannot paint UNREACHABLE');
assert.ok(pull.includes("console.warn('migrateLocalOpenCacheToCloud:'"));
assert.ok(pull.includes("leftoverOpen = { projects: [], borings: [], samples: [] }"));
assert.ok(pull.includes("console.warn('rememberBorelogArchiveCards:'"));
assert.ok(html.includes('_idbOpenPromise = null'), 'IndexedDB open timeout must retry, not stick as lab UNREACHABLE');

const pageStart = html.indexOf('const BORELOG_PAGE =');
const pageEnd = html.indexOf('async function pushBorelogRows(');
assert.ok(pageStart > 0 && pageEnd > pageStart);
const pageCtx = {};
vm.createContext(pageCtx);
vm.runInContext(html.slice(pageStart, pageEnd) + '\nthis.fetchAllBorelogRows = fetchAllBorelogRows;', pageCtx);

function keysetMock(allRows, opts) {
  opts = opts || {};
  const state = { failed: false, requests: 0 };
  const make = function makeQuery() {
    let lim = 1e9, after = null;
    const q = {
      order: function () { return q; },
      limit: function (n) { lim = n; return q; },
      gt: function (col, v) { after = v; return q; },
      then: function (res, rej) {
        return Promise.resolve().then(function () {
          state.requests++;
          if (opts.failOver && lim > opts.failOver && !state.failed) { state.failed = true; return { data: null, error: { code: '57014', message: 'statement timeout' } }; }
          if (opts.throwOver && lim > opts.throwOver && !state.failed) { state.failed = true; throw new Error('Failed to fetch'); }
          if (opts.rangeOver && lim > opts.rangeOver) return { data: null, error: { code: 'PGRST103', message: 'Requested range not satisfiable' } };
          const rows = allRows.filter(function (r) { return after == null || r.id > after; }).slice(0, Math.min(lim, opts.maxRows || 1e9));
          return { data: rows, error: null };
        }).then(res, rej);
      }
    };
    return q;
  };
  make.state = state;
  return make;
}
function silentMaxRows(allRows, maxRows) { return keysetMock(allRows, { maxRows: maxRows }); }

const classStart = html.indexOf('function borelogErrorText');
const classEnd = html.indexOf('function setBorelogSourceState');
assert.ok(classStart > 0 && classEnd > classStart, 'error classifiers not found');
const classCtx = {};
vm.createContext(classCtx);
vm.runInContext(
  html.slice(classStart, classEnd) +
  '\nthis.borelogUnreachableMessage = borelogUnreachableMessage;' +
  '\nthis.borelogBannerTitle = borelogBannerTitle;' +
  '\nthis.borelogListVsDriveCopy = borelogListVsDriveCopy;' +
  '\nthis.borelogIsCacheError = borelogIsCacheError;' +
  '\nthis.borelogIsAuthError = borelogIsAuthError;' +
  '\nthis.borelogIsRlsError = borelogIsRlsError;',
  classCtx
);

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

  function timeoutOnceThenSilent(allRows, maxRows) { return keysetMock(allRows, { throwOver: maxRows, maxRows: maxRows }); }
  const gotTimeout = await pageCtx.fetchAllBorelogRows(timeoutOnceThenSilent(borings, 30));
  assert.strictEqual(gotTimeout.length, 412, 'Failed to fetch on a fat page must shrink and still return every boring');

  const net = classCtx.borelogUnreachableMessage(new Error('TypeError: Failed to fetch'));
  assert.ok(/unreachable/i.test(net) && /tap SYNC/i.test(net), 'real network failure stays unreachable and recoverable via SYNC');
  assert.ok(!classCtx.borelogIsCacheError(new Error('Failed to fetch')));

  const idb = classCtx.borelogUnreachableMessage(new Error('IndexedDB open timed out'));
  assert.ok(classCtx.borelogIsCacheError(new Error('IndexedDB open timed out')));
  assert.ok(/cache/i.test(idb), 'IndexedDB timeout is not a lab-down network error');
  assert.ok(!/Check the network/i.test(idb));
  assert.strictEqual(classCtx.borelogBannerTitle('error', idb), 'This device cache failed');

  const jwt = classCtx.borelogUnreachableMessage({ message: 'JWT expired', code: 'PGRST301' });
  assert.ok(classCtx.borelogIsAuthError({ message: 'JWT expired', code: 'PGRST301' }));
  assert.ok(/sign-in expired/i.test(jwt));
  assert.ok(!/Check the network/i.test(jwt));
  assert.strictEqual(classCtx.borelogBannerTitle('auth', jwt), 'LabTrak sign-in needed');

  const rls = classCtx.borelogUnreachableMessage({ message: 'new row violates row-level security policy', code: '42501' });
  assert.ok(classCtx.borelogIsRlsError({ code: '42501', message: 'new row violates row-level security policy' }));
  assert.ok(/RLS/i.test(rls));
  assert.ok(!/Check the network/i.test(rls));
  assert.strictEqual(classCtx.borelogBannerTitle('error', rls), 'Cannot read BoreLog');

  const timed = classCtx.borelogUnreachableMessage({ message: 'canceling statement due to statement timeout', code: '57014' });
  assert.ok(/timed out/i.test(timed) && /tap SYNC/i.test(timed));
  assert.ok(!/Check the network/i.test(timed));
  assert.strictEqual(classCtx.borelogBannerTitle('error', timed), 'Lab database timed out');

  const driveLeak = classCtx.borelogUnreachableMessage(new Error('Google Drive could not be reached. Check the network, then tap DRIVE again.'));
  assert.ok(!/lab database is unreachable/i.test(driveLeak), 'Drive network wording must not become a lab UNREACHABLE banner');

  const copy = classCtx.borelogListVsDriveCopy();
  assert.ok(/lab database/i.test(copy.title) && /this list/i.test(copy.title));
  assert.ok(/does not fill this list/i.test(copy.body));
  assert.ok(/IMPORT \.GEO/i.test(copy.body));
  assert.ok(/Google Drive files are not this list/i.test(copy.notDrive));
  assert.ok(/not the shared Drive folder/i.test(copy.emptyArchive));
  assert.ok(/does not scan the shared Drive folder/i.test(copy.importSub));
  assert.ok(/~4GB refs/i.test(copy.importSub));
  assert.ok(/Does not import Drive files/i.test(copy.driveTitle));
  assert.ok(!/download the 4GB|download refs/i.test(copy.body + copy.importSub));

  console.log('borelog-source.test.js: cloud working list, leftover not shown, honest errors, 412 past timeout, list vs Drive');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
