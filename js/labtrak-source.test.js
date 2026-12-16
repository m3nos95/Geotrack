'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { readLabtrakSource, EXPECTED_APP_BUILD, EXPECTED_BORELOG_BUILD } = require('./test-support/labtrak-source');

const root = path.join(__dirname, '..');
const sampletrack = readLabtrakSource();
const borelog = fs.readFileSync(path.join(root, 'deldot-borelog-v6-uscs.html'), 'utf8');
const sql = fs.readFileSync(path.join(root, 'supabase/migrations/20261207_labtrak_source.sql'), 'utf8');

assert.ok(sampletrack.includes(`APP_BUILD = '${EXPECTED_APP_BUILD}'`));
assert.ok(sampletrack.includes(`BORELOG_BUILD = '${EXPECTED_BORELOG_BUILD}'`), 'do not regress BoreLog cache bust');
assert.ok(sampletrack.includes('Copy LabTrak SQL'));
assert.ok(sampletrack.includes('copyLabtrakSourceSql'));
const copyFnStart = sampletrack.indexOf('async function copyLabtrakSourceSql');
const copyFnEnd = sampletrack.indexOf('window.LabTrakGlossaryRows', copyFnStart);
assert.ok(copyFnStart > 0 && copyFnEnd > copyFnStart, 'copyLabtrakSourceSql not found');
const copyFn = sampletrack.slice(copyFnStart, copyFnEnd);
assert.ok(!copyFn.includes('fetch('), 'Settings copy must use the inlined SQL, not a fetch of a stale sql file');
assert.ok(copyFn.includes('labtrakSourceSql'));
assert.ok(copyFn.includes('CREATE TABLE IF NOT EXISTS public.supplier_profiles'));
assert.ok(sampletrack.includes('labtrak_sb_url'));
assert.ok(sampletrack.includes('labtrak_sb_anon_key'));
assert.ok(sql.includes('created_by'));
assert.ok(sql.includes('updated_by'));
assert.ok(sql.includes('updated_at'));
assert.ok(sql.includes('st_current_role()'));
assert.ok(sql.includes('public.samples'));
assert.ok(sql.includes('public.field_tests'));
assert.ok(sql.includes('public.core_drills'));
assert.ok(sql.includes('public.concrete_sets'));
assert.ok(sql.includes('public.concrete_cylinders'));
assert.ok(sql.includes('public.projects'));
assert.ok(sql.includes('public.mix_designs'));
assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.supplier_profiles'));
assert.ok(
  sql.indexOf('CREATE TABLE IF NOT EXISTS public.supplier_profiles')
    < sql.indexOf('ALTER TABLE public.supplier_profiles'),
  'create supplier_profiles before ALTER'
);
assert.ok(sql.includes('ALTER TABLE public.supplier_profiles ENABLE ROW LEVEL SECURITY'));
assert.ok(sql.includes('supplier_profiles_supplier_read'));
assert.ok(sql.includes('supplier_profiles_mix_reader'));
assert.ok(sql.includes('st_app_user_id()'));
assert.ok(sql.includes('ADD COLUMN IF NOT EXISTS created_by'));
assert.ok(sql.includes('ADD COLUMN IF NOT EXISTS owner_id'));
assert.ok(sql.includes('concrete_sets supplier read'));
assert.ok(sql.includes('concrete_cylinders supplier read'));
assert.ok(sql.includes("public.st_current_role() != 'supplier'"));
assert.ok(sql.includes('owner_id = public.st_app_user_id()'));
assert.ok(sql.includes('public.supplier_profiles'));
const patch = fs.readFileSync(path.join(root, 'supabase/migrations/20261210_concrete_sets_supplier_read.sql'), 'utf8');
assert.ok(patch.includes('concrete_sets supplier read'));
assert.ok(patch.includes('concrete_cylinders supplier read'));
assert.ok(patch.includes('ADD COLUMN IF NOT EXISTS owner_id'));
assert.ok(sql.includes('DROP POLICY IF EXISTS "concrete_sets supplier read"'));
assert.ok(sql.includes('DROP POLICY IF EXISTS "concrete_cylinders supplier read"'));
const soilAggPatch = fs.readFileSync(path.join(root, 'supabase/migrations/20261211_soil_aggregate_rls_hardening.sql'), 'utf8');
assert.ok(soilAggPatch.includes('lab_spec_config staff read'));
assert.ok(soilAggPatch.includes('lab_spec_config admin insert'));
assert.ok(soilAggPatch.includes('samples authenticated read'));
assert.ok(soilAggPatch.includes("NOT IN ('pm', 'supplier')"));
assert.ok(soilAggPatch.includes('r18_test_methods'));
assert.ok(soilAggPatch.includes('r18_procedures'));
assert.ok(soilAggPatch.includes('r18_procedure_records'));
assert.ok(soilAggPatch.includes('r18_form_templates'));
assert.ok(soilAggPatch.includes('sample_history authenticated insert'));
assert.ok(soilAggPatch.includes('st_profile_name()'));
assert.ok(sql.includes('lab_spec_config staff read'));
assert.ok(sql.includes('DROP POLICY IF EXISTS "samples authenticated read"'));
assert.ok(sql.includes('r18_form_templates authenticated write'));
assert.ok(sql.includes('sample_history authenticated insert'));
const preStart = sampletrack.indexOf('id="labtrakSourceSql"');
const preEnd = sampletrack.indexOf('</pre>', preStart);
assert.ok(preStart > 0 && preEnd > preStart, 'Copy LabTrak SQL pre not found');
const preSql = require('fs').readFileSync(require('path').join(__dirname, '..', 'sql', 'labtrak-source.sql'), 'utf8');
assert.ok(preSql.includes('CREATE TABLE IF NOT EXISTS public.supplier_profiles'));
assert.ok(preSql.includes('ALTER TABLE public.supplier_profiles ENABLE ROW LEVEL SECURITY'));
assert.ok(preSql.includes('supplier_profiles_supplier_read'));
assert.ok(preSql.includes('ADD COLUMN IF NOT EXISTS created_by'));
assert.ok(preSql.includes('ADD COLUMN IF NOT EXISTS owner_id'));
assert.ok(preSql.includes('concrete_sets supplier read'));
assert.ok(preSql.includes('concrete_cylinders supplier read'));
assert.ok(preSql.includes('owner_id = public.st_app_user_id()'));
assert.ok(preSql.includes('lab_spec_config staff read'));
assert.ok(preSql.includes('lab_spec_config admin insert'));
assert.ok(preSql.includes("NOT IN ('pm', 'supplier')"));
assert.ok(preSql.includes('r18_test_methods authenticated read'));
assert.ok(preSql.includes('r18_procedures authenticated write'));
assert.ok(preSql.includes('sample_history authenticated insert'));
assert.ok(preSql.includes('st_profile_name()'));
assert.ok(sampletrack.includes('limits a supplier login to that plant'));
assert.ok(
  preSql.indexOf('CREATE TABLE IF NOT EXISTS public.supplier_profiles')
    < preSql.indexOf('ALTER TABLE public.supplier_profiles\n  ADD COLUMN IF NOT EXISTS created_by'),
  'Settings copy creates supplier_profiles before ADD COLUMN'
);
assert.ok(
  preSql.indexOf('CREATE TABLE IF NOT EXISTS public.supplier_profiles')
    < preSql.indexOf('ALTER TABLE public.supplier_profiles ENABLE ROW LEVEL SECURITY'),
  'inlined Copy LabTrak SQL creates supplier_profiles before ENABLE RLS'
);
assert.ok(/GeoTrak/i.test(sql) && /Google Drive/i.test(sql));
assert.ok(!sql.includes('borelog_projects'), 'do not redo BoreLog SQL');
assert.strictEqual(borelog.includes('fetchAllLabtrakRows'), false, 'do not edit BoreLog');
assert.ok(sampletrack.includes('LabTrak will not use this device'));
assert.ok(sampletrack.includes('buildLabtrakWorkingList'));
assert.ok(sampletrack.includes('setLabtrakSourceUnreachable'));
assert.ok(sampletrack.includes('pushLeftoverProjects'));
assert.ok(sampletrack.includes('pushLeftoverMixDesigns'));
assert.ok(sampletrack.includes('pushLeftoverSupplierProfiles'));
assert.ok(!/if \(!allSamples \|\| !allSamples.length\) offlineLoadCached\(\)/.test(sampletrack),
  'must not silently fill samples from this device after a cloud error');
assert.ok(sampletrack.includes("labelEl.textContent = 'UNREACHABLE'"));

const fnStart = sampletrack.indexOf('async function fetchAllLabtrakRows');
const fnEnd = sampletrack.indexOf('function buildLabtrakWorkingList');
assert.ok(fnStart > 0 && fnEnd > fnStart, 'fetchAllLabtrakRows block not found');
const pageCtx = {};
vm.createContext(pageCtx);
vm.runInContext(
  "const LABTRAK_PAGE = 1000; const LABTRAK_PAGE_MIN = 20;\n" +
  "function labtrakRangeNotAllowed(err) { const msg = String((err && (err.message || err.details || err.code || err)) || ''); return /PGRST103|416|not satisfiable|max.rows|requested range|range header/i.test(msg); }\n" +
  sampletrack.slice(fnStart, fnEnd) +
  '\nthis.fetchAllLabtrakRows = fetchAllLabtrakRows;',
  pageCtx
);

const buildStart = sampletrack.indexOf('function buildLabtrakWorkingList');
const buildEnd = sampletrack.indexOf('async function labtrakUpsertRow');
assert.ok(buildStart > 0 && buildEnd > buildStart, 'working-list builder not found');
const buildCtx = {};
vm.createContext(buildCtx);
vm.runInContext(sampletrack.slice(buildStart, buildEnd) + '\nthis.buildLabtrakWorkingList = buildLabtrakWorkingList;', buildCtx);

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

(async function run() {
  const soil = Array.from({ length: 40 }, (_, i) => ({ id: 's' + String(i).padStart(3, '0') }));
  const projects = Array.from({ length: 55 }, (_, i) => ({ id: 'p' + String(i).padStart(3, '0') }));
  const mixes = Array.from({ length: 37 }, (_, i) => ({ id: 'm' + String(i).padStart(3, '0') }));
  const suppliers = Array.from({ length: 21 }, (_, i) => ({ plant_key: 'sup_' + String(i).padStart(3, '0') }));

  const gotSoil = await pageCtx.fetchAllLabtrakRows(silentMaxRows(soil, 30));
  assert.strictEqual(gotSoil.length, 40, 'soil past a 30-row cap');

  const gotProjects = await pageCtx.fetchAllLabtrakRows(silentMaxRows(projects, 30));
  assert.strictEqual(gotProjects.length, 55, 'projects past a 30-row cap');

  const gotMix = await pageCtx.fetchAllLabtrakRows(silentMaxRows(mixes, 30));
  assert.strictEqual(gotMix.length, 37, 'mix designs past a 30-row cap');

  const gotSup = await pageCtx.fetchAllLabtrakRows(silentMaxRows(suppliers, 30), null, 'plant_key');
  assert.strictEqual(gotSup.length, 21, 'supplier profiles past a 30-row cap');

  const cloud = [
    { id: 'keep', name: 'Cloud sample', updated_at: '2026-12-01T00:00:00Z' }
  ];
  const working = buildCtx.buildLabtrakWorkingList(
    cloud,
    { keep: { id: 'keep', name: 'Stale local', updated_at: '2026-11-01T00:00:00Z' } },
    new Set()
  );
  assert.strictEqual(working[0].name, 'Cloud sample', 'cloud is the working copy when it is newer');

  const leftoverOut = buildCtx.buildLabtrakWorkingList(
    cloud,
    {},
    new Set()
  );
  assert.ok(!leftoverOut.some(r => r.id === 'onlyLocal'), 'local-only leftovers are not the working list');

  const pendingNewer = buildCtx.buildLabtrakWorkingList(
    cloud,
    { keep: { id: 'keep', name: 'Just saved', updated_at: '2026-12-07T12:00:00Z' } },
    new Set()
  );
  assert.strictEqual(pendingNewer[0].name, 'Just saved', 'in-flight save overlays cloud');

  const deleted = buildCtx.buildLabtrakWorkingList(
    cloud,
    {},
    new Set(['keep'])
  );
  assert.strictEqual(deleted.length, 0, 'pending deletes stay off the working list');

  console.log('labtrak-source.test.js: cloud working list, leftover not shown, paging past 30-row cap');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
