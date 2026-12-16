'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { readLabtrakSource } = require('./test-support/labtrak-source');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'psa/psa-app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'psa/index.html'), 'utf8');
const sampletrack = readLabtrakSource();
const sosApp = fs.readFileSync(path.join(root, 'sos/sos-app.js'), 'utf8');
const sql = fs.readFileSync(path.join(root, 'supabase/migrations/20261207_contrak_sos_source.sql'), 'utf8');
const borelog = fs.readFileSync(path.join(root, 'deldot-borelog-v6-uscs.html'), 'utf8');

assert.ok(html.includes('psa-app.js?v=20261215-diskio'));
assert.ok(html.includes('psa-manager.js?v=20261209-open'));
assert.ok(sampletrack.includes('supabase/migrations/20261207_contrak_sos_source.sql'));
assert.ok(sampletrack.includes('Copy SoS SQL'));
assert.ok(sampletrack.includes('copySosSql'));
assert.ok(sampletrack.includes('copyContrakSql'));
assert.ok(sampletrack.includes('labtrak_sb_url'));
assert.ok(sampletrack.includes('labtrak_sb_anon_key'));
assert.ok(sql.includes('created_by'));
assert.ok(sql.includes('updated_by'));
assert.ok(sql.includes('updated_at'));
assert.ok(sql.includes('st_current_role()'));
assert.ok(sql.includes('public.contrak_books'));
assert.ok(sql.includes('public.contrak_access'));
assert.ok(sql.includes('public.sos_letters'));
assert.ok(sql.includes('public.labtrak_shared'));
assert.ok(/GeoTrak/i.test(sql) && /Google Drive/i.test(sql));
assert.ok(!sql.includes('borelog_projects'), 'do not redo BoreLog SQL');
assert.ok(app.includes('fetchAllContrakRows'));
assert.ok(app.includes('buildContrakWorkingBooks'));
assert.ok(app.includes('setContrakSourceUnreachable'));
assert.ok(app.includes('pushLeftoverContrakBooks'));
assert.ok(app.includes('UNREACHABLE'));
assert.ok(app.includes('ConTrak will not use this device'));
assert.ok(!/Saved on this browser only/.test(app), 'must not silently keep local books as the working copy');
assert.ok(sampletrack.includes('fetchAllContrakSosRows'));
assert.ok(sosApp.includes('fetchAllSosRows'));
assert.strictEqual(borelog.includes('fetchAllContrakRows'), false, 'do not edit BoreLog');
assert.strictEqual(borelog.includes('buildSosWorkingWorkspace'), false, 'do not edit BoreLog');

const pageStart = app.indexOf('var CONTRAK_PAGE = 1000;');
const pageEnd = app.indexOf('function leftoverLocalBooks');
assert.ok(pageStart > 0 && pageEnd > pageStart, 'contrak pager block not found');
const pageCtx = {};
vm.createContext(pageCtx);
vm.runInContext(
  app.slice(pageStart, pageEnd) + '\nthis.fetchAllContrakRows = fetchAllContrakRows;',
  pageCtx
);

const buildStart = app.indexOf('function buildContrakWorkingBooks');
const buildEnd = app.indexOf('function leftoverLocalBooks');
assert.ok(buildStart > 0 && buildEnd > buildStart, 'working-books builder not found');
const buildCtx = {};
vm.createContext(buildCtx);
vm.runInContext(app.slice(buildStart, buildEnd) + '\nthis.buildContrakWorkingBooks = buildContrakWorkingBooks;', buildCtx);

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

(async function run() {
  const books = Array.from({ length: 40 }, (_, i) => ({
    user_id: 'u' + String(i).padStart(3, '0'),
    state: { n: i },
    updated_at: '2026-12-01T00:00:00Z'
  }));
  const got = await pageCtx.fetchAllContrakRows(silentMaxRows(books, 30), null, 'user_id');
  assert.strictEqual(got.length, 40, 'contrak books past a 30-row cap');

  const cloud = [
    { user_id: 'keep', state: { name: 'Cloud book' }, updated_at: '2026-12-01T00:00:00Z' }
  ];
  const working = buildCtx.buildContrakWorkingBooks(cloud, {
    keep: { state: { name: 'Stale local' }, updatedAt: '2026-11-01T00:00:00Z' }
  });
  assert.strictEqual(working.keep.state.name, 'Cloud book', 'cloud is the working copy when it is newer');
  assert.ok(!working.onlyLocal, 'local-only leftovers are not the working list');

  const leftoverOut = buildCtx.buildContrakWorkingBooks(cloud, {});
  assert.ok(!leftoverOut.onlyLocal, 'leftover local books are not the working list');

  const pendingNewer = buildCtx.buildContrakWorkingBooks(cloud, {
    keep: { state: { name: 'Just saved' }, updatedAt: '2026-12-07T12:00:00Z' }
  });
  assert.strictEqual(pendingNewer.keep.state.name, 'Just saved', 'in-flight save overlays cloud');

  console.log('contrak-source.test.js: cloud working books, leftover not shown, paging past 30-row cap');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
