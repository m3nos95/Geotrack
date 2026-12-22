'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { readLabtrakSource } = require('../js/test-support/labtrak-source');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(__dirname, 'sos-app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'deldot-sos.html'), 'utf8');
const sampletrack = readLabtrakSource();
const sql = fs.readFileSync(path.join(root, 'supabase/migrations/20261207_contrak_sos_source.sql'), 'utf8');
const borelog = fs.readFileSync(path.join(root, 'deldot-borelog-v6-uscs.html'), 'utf8');

assert.ok(html.includes("sos-app.js?v=2026.12.81-qr-sticker-select"));
assert.ok(html.includes('id="sos-source-banner"'));
assert.ok(sampletrack.includes('Copy SoS SQL'));
assert.ok(sampletrack.includes('supabase/migrations/20261207_contrak_sos_source.sql'));
assert.ok(sql.includes('public.sos_letters'));
assert.ok(sql.includes('created_by'));
assert.ok(sql.includes('updated_by'));
assert.ok(sql.includes('st_current_role()'));
assert.ok(app.includes('fetchAllSosRows'));
assert.ok(app.includes('buildSosWorkingWorkspace'));
assert.ok(app.includes('setSosSourceUnreachable'));
assert.ok(app.includes('pushLeftoverSos'));
assert.ok(app.includes('leftoverWorkspaceFromCache'));
assert.ok(app.includes('Source of Supply will not use this device'));
assert.ok(!/Letters stay in this browser until that table exists/.test(app), 'must not silently keep local letters as the working copy');
assert.ok(!/if \(cached\) return \{ found: true, project: cached/.test(app), 'must not treat the project cache as truth');
assert.strictEqual(borelog.includes('fetchAllSosRows'), false, 'do not edit BoreLog');

const pageStart = app.indexOf('async function fetchAllSosRows');
const pageEnd = app.indexOf('function leftoverWorkspaceFromCache');
assert.ok(pageStart > 0 && pageEnd > pageStart, 'sos pager block not found');
const pageCtx = {
  SOS_PAGE: 1000,
  SOS_PAGE_MIN: 20,
  sosRangeNotAllowed: function (err) {
    const msg = String((err && (err.message || err.details || err.code || err)) || '');
    return /PGRST103|416|not satisfiable|max.rows|requested range|range header/i.test(msg);
  }
};
vm.createContext(pageCtx);
vm.runInContext(
  'const SOS_PAGE = 1000; const SOS_PAGE_MIN = 20;\n' +
  'function sosRangeNotAllowed(err) { const msg = String((err && (err.message || err.details || err.code || err)) || ""); return /PGRST103|416|not satisfiable|max.rows|requested range|range header/i.test(msg); }\n' +
  app.slice(pageStart, pageEnd) +
  '\nthis.fetchAllSosRows = fetchAllSosRows;',
  pageCtx
);

const buildStart = app.indexOf('function leftoverWorkspaceFromCache');
const buildEnd = app.indexOf('function sosUnreachableMessage');
assert.ok(buildStart > 0 && buildEnd > buildStart, 'sos working-workspace builder not found');
const buildCtx = {
  STORE: {
    items: 'deldot_sos_items_v2',
    cc: 'deldot_sos_cc_v2',
    revisions: 'deldot_sos_revisions_v2',
    rev: 'deldot_sos_currentrev_v2',
    warnings: 'deldot_sos_warnings_v2',
    project: 'deldot_sos_project_v2',
    author: 'deldot_sos_author_v1',
    contractors: 'deldot_sos_contractors',
    projects: 'deldot_sos_projects_lib',
    contacts: 'deldot_sos_contacts_lib',
    sources: 'deldot_sos_sources',
    specs: 'deldot_sos_specs',
    cc_lib: 'deldot_sos_cc_lib',
    cc_retired: 'deldot_sos_cc_retired',
    cc_lib_sort: 'deldot_sos_cc_lib_sort',
    cc_rules: 'deldot_sos_cc_rules_v1',
    cc_samplers: 'deldot_sos_cc_samplers_v1',
    letter: 'deldot_sos_letter_html_v1',
    lists: 'deldot_sos_lists_v1',
    filed: 'deldot_sos_filed_v1'
  },
  ls_get: function (_key, fallback) { return fallback; },
  sessionWorkspaceDirty: false,
  workspaceHasWork: function (payload) {
    if (!payload) return false;
    if (Array.isArray(payload.items) && payload.items.length) return true;
    if (payload.project && payload.project.contract) return true;
    return false;
  }
};
vm.createContext(buildCtx);
vm.runInContext(
  app.slice(buildStart, buildEnd) +
  '\nthis.buildSosWorkingWorkspace = buildSosWorkingWorkspace;\nthis.leftoverWorkspaceFromCache = leftoverWorkspaceFromCache;',
  buildCtx
);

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
  const letters = Array.from({ length: 55 }, (_, i) => ({ id: 'l' + String(i).padStart(3, '0') }));
  const projects = Array.from({ length: 41 }, (_, i) => ({ id: 'p' + String(i).padStart(3, '0'), contract: 'T' + i }));

  const gotLetters = await pageCtx.fetchAllSosRows(silentMaxRows(letters, 30), null, 'id');
  assert.strictEqual(gotLetters.length, 55, 'sos letters past a 30-row cap');

  const gotProjects = await pageCtx.fetchAllSosRows(silentMaxRows(projects, 30), null, 'id');
  assert.strictEqual(gotProjects.length, 41, 'sos/labtrak projects past a 30-row cap');

  const cloud = { items: [{ id: 'cloud' }], project: { contract: 'T2017001' } };
  const leftover = { items: [{ id: 'onlyLocal' }], project: { contract: 'LOCAL' } };
  buildCtx.sessionWorkspaceDirty = false;
  const working = buildCtx.buildSosWorkingWorkspace(cloud, leftover);
  assert.strictEqual(working.project.contract, 'T2017001', 'cloud is the working copy');
  assert.ok(!working.items.some(r => r.id === 'onlyLocal'), 'local-only leftovers are not the working list');

  buildCtx.sessionWorkspaceDirty = true;
  const pending = buildCtx.buildSosWorkingWorkspace(cloud, {
    items: [{ id: 'just' }],
    project: { contract: 'T2017001' }
  });
  assert.strictEqual(pending.items[0].id, 'just', 'in-flight save overlays cloud');

  console.log('sos-source.test.js: cloud working workspace, leftover not shown, paging past 30-row cap');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
