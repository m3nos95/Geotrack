'use strict';
process.env.TZ = 'America/New_York';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');
const { readLabtrakSource, EXPECTED_APP_BUILD, EXPECTED_BORELOG_BUILD } = require('./test-support/labtrak-source');

const root = path.join(__dirname, '..');
const html = readLabtrakSource();
const migPath = path.join(root, 'supabase/migrations/20261212_source_supply_hardening.sql');
const mig = fs.readFileSync(migPath, 'utf8');

function extractFn(src, sig) {
  const i = src.indexOf(sig);
  assert.ok(i >= 0, 'missing ' + sig);
  const b = src.indexOf('{', i);
  let depth = 0;
  for (let j = b; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') {
      depth--;
      if (depth === 0) return src.slice(i, j + 1);
    }
  }
  throw new Error('unclosed ' + sig);
}

function extractConstObj(src, name) {
  const sig = 'const ' + name + ' = {';
  const i = src.indexOf(sig);
  assert.ok(i >= 0, 'missing ' + name);
  let depth = 0;
  const b = src.indexOf('{', i);
  for (let j = b; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') {
      depth--;
      if (depth === 0) return src.slice(i, j + 1) + ';';
    }
  }
  throw new Error('unclosed const ' + name);
}

function extractContrakSql(src) {
  const i = src.indexOf('const CONTRAK_SQL = `');
  assert.ok(i >= 0, 'CONTRAK_SQL missing');
  const start = src.indexOf('`', i) + 1;
  const end = src.indexOf('\n`;', start);
  assert.ok(end > start, 'CONTRAK_SQL unterminated');
  return src.slice(start, end);
}

function isoShift(days) {
  const n = new Date();
  const d = new Date(n.getFullYear(), n.getMonth(), n.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

function makeThenChain(run) {
  const q = { filters: [], op: 'select', payload: null, opts: null };
  const self = {
    select() { if (q.op === 'select') q.op = 'select'; return self; },
    insert(p) { q.op = 'insert'; q.payload = p; return self; },
    update(p) { q.op = 'update'; q.payload = p; return self; },
    upsert(p, o) { q.op = 'upsert'; q.payload = p; q.opts = o; return self; },
    delete() { q.op = 'delete'; return self; },
    eq(k, v) { q.filters.push({ type: 'eq', k, v }); return self; },
    ilike(k, v) { q.filters.push({ type: 'ilike', k, v }); return self; },
    order() { return self; },
    limit() { return self; },
    then(res, rej) { return Promise.resolve().then(() => run(q)).then(res, rej); },
  };
  return { q, self };
}

function makeDb(cfg) {
  const log = [];
  let selects = 0;
  const db = {
    from(table) {
      log.push({ method: 'from', table });
      if (cfg.throwOnFrom) throw new Error('network down');
      const { q, self } = makeThenChain((query) => {
        log.push({
          method: query.op,
          table,
          payload: query.payload,
          filters: query.filters.slice(),
          ilike: query.filters.filter(f => f.type === 'ilike'),
          eq: query.filters.filter(f => f.type === 'eq'),
          opts: query.opts,
        });
        if (query.op === 'insert') {
          if (typeof cfg.onInsert === 'function') return cfg.onInsert(query.payload, log);
          if (cfg.insertError) return { data: null, error: cfg.insertError };
          return { data: query.payload, error: null };
        }
        if (query.op === 'update') {
          if (cfg.updateError) return { data: null, error: cfg.updateError };
          return { data: query.payload, error: null };
        }
        if (query.op === 'upsert') return { data: query.payload, error: cfg.upsertError || null };
        if (table === 'approved_source_history' && cfg.historyError) {
          return { data: null, error: cfg.historyError };
        }
        selects += 1;
        if (typeof cfg.onSelect === 'function') return cfg.onSelect(query, selects, table);
        return { data: cfg.rows || [], error: cfg.selectError || null };
      });
      const origEq = self.eq;
      const origIlike = self.ilike;
      self.eq = function (k, v) { log.push({ method: 'eq', k, v, table }); return origEq(k, v); };
      self.ilike = function (k, v) { log.push({ method: 'ilike', k, v, table }); return origIlike(k, v); };
      return self;
    },
  };
  return { db, log };
}

const helperFns = [
  'function srcEsc(s)',
  'function srcParseDay(iso)',
  'function srcToday()',
  'function srcIsoFromValue(v)',
  'function srcAddDays(iso, days)',
  'function srcNormalizeName(name)',
  'function srcStockpileKey(name)',
  'function srcDefaultMaterials()',
  'function srcEnsureMaterialsLoaded()',
  'function srcResolveMaterial(raw)',
  'function srcIsMissingCol(err)',
  'function srcIsRlsError(err)',
  'function srcHistoryMissing(err)',
  'function srcToastMigrationOnce()',
  'async function srcWriteApprovedSource(op, payload, id)',
  'function srcCacheWrite(rows)',
  'function srcCacheRead()',
  'function srcCacheDay(iso)',
  'function srcNormRefText(s)',
  'function srcProjectCardName(p)',
  'function srcProjectNameForRef(p)',
  'function srcContractsEqual(a, b)',
  'function srcWriteReferenceProjectCache(project)',
  'function srcReadReferenceProjectCache()',
  'function srcWriteProjectsPickerCache(projects)',
  'function srcReadProjectsPickerCache()',
  'function srcFindReferenceProject(projects)',
  'function srcSampleIsUnderReference(sample, refProject)',
  'async function srcLoadProjectsForChart()',
  'function srcMd(iso)',
  'function srcMdy(iso)',
  'function srcStatusRank(st)',
  'function srcWorstForSource(rows)',
  'function srcGetStatus(record)',
  'function srcCsvCell(val)',
  'function srcDaysLeft(iso)',
  'function srcBuildCsv(rows)',
  'function srcBadgeLabel(worst)',
  'function srcBadgeColor(st)',
  'async function srcGetSourceRows()',
  'async function srcSuppliedBySearch(input)',
  'async function srcSyncFromSample(sample)',
];

const localStore = {};
function sandbox(extra) {
  const store = Object.assign({}, extra && extra.store, localStore);
  const toasts = extra && extra.toasts || [];
  const ctx = {
    console,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    JSON,
    Error,
    Promise,
    setTimeout,
    SRC_EXPIRING_DAYS: 30,
    SRC_CACHE_KEY: 'st_src_chart_cache',
    ST_REFERENCE_PROJECT_CACHE: 'st_reference_project_cache',
    ST_PROJECTS_PICKER_CACHE: 'st_projects_picker_cache',
    srcMaterials: extra && extra.srcMaterials || [],
    srcData: extra && extra.srcData || [],
    srcMigToastShown: false,
    srcFilterMode: '',
    srcHistoryLoaded: false,
    allProjects: extra && extra.allProjects || [],
    currentUser: extra && extra.currentUser || { name: 'Test User' },
    AGG_TYPES: extra && extra.AGG_TYPES || {},
    sampleReportConforms: extra && extra.sampleReportConforms,
    showToast(msg, kind) { toasts.push({ msg, kind }); },
    localStorage: {
      getItem(k) { return store[k] == null ? null : store[k]; },
      setItem(k, v) { store[k] = String(v); },
      removeItem(k) { delete store[k]; },
    },
    db: extra && extra.db,
    document: extra && extra.document,
    srcBuildStockpiles() {},
  };
  vm.createContext(ctx);
  vm.runInContext('const SRC_EXPIRING_DAYS = 30; const SRC_CACHE_KEY = "st_src_chart_cache"; const ST_REFERENCE_PROJECT_CACHE = "st_reference_project_cache"; const ST_PROJECTS_PICKER_CACHE = "st_projects_picker_cache";', ctx);
  helperFns.forEach(sig => {
    vm.runInContext(extractFn(html, sig), ctx);
  });
  return { ctx, toasts, store };
}

// ── 1. Migration text ──────────────────────────────────────────
assert.ok(fs.existsSync(migPath));
assert.ok(/ADD COLUMN IF NOT EXISTS source TEXT/.test(mig));
assert.ok(/ADD COLUMN IF NOT EXISTS sample_id UUID/.test(mig));
assert.ok(/ADD COLUMN IF NOT EXISTS push_to_sources/.test(mig));
assert.ok(/ADD COLUMN IF NOT EXISTS sync_to_chart/.test(mig));
assert.ok(/ADD COLUMN IF NOT EXISTS track_sources/.test(mig));
assert.ok(/CREATE UNIQUE INDEX uq_approved_sources_key_material/.test(mig));
assert.ok(/IF NOT EXISTS \(SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'uq_approved_sources_key_material'\)/.test(mig));

const policyNames = [];
for (const m of mig.matchAll(/CREATE POLICY "([^"]+)"/g)) policyNames.push(m[1]);
policyNames.forEach(name => {
  const drop = 'DROP POLICY IF EXISTS "' + name + '"';
  const create = 'CREATE POLICY "' + name + '"';
  assert.ok(mig.indexOf(drop) >= 0 && mig.indexOf(drop) < mig.indexOf(create), 'DROP before CREATE for ' + name);
});
const triggerNames = [];
for (const m of mig.matchAll(/CREATE TRIGGER (\S+)/g)) triggerNames.push(m[1]);
triggerNames.forEach(name => {
  const drop = 'DROP TRIGGER IF EXISTS ' + name;
  const create = 'CREATE TRIGGER ' + name;
  assert.ok(mig.indexOf(drop) >= 0 && mig.indexOf(drop) < mig.indexOf(create), 'DROP TRIGGER before CREATE for ' + name);
});
const staffRead = mig.slice(mig.indexOf('CREATE POLICY "approved_sources staff read"'));
assert.ok(staffRead.includes("'pm', 'supplier', 'ccrl'"));

const alters = [...mig.matchAll(/ALTER TABLE public\.(\w+)/g)].map(m => m[1]);
const allowedAlter = new Set([
  'approved_sources', 'approved_sources_dupes', 'approved_source_history',
  'sos_letter_versions', 'samples', 'projects',
]);
alters.forEach(t => assert.ok(allowedAlter.has(t), 'unexpected ALTER TABLE ' + t));
assert.ok(!/concrete_/.test(mig));
assert.ok(!/mix_designs/.test(mig));
assert.ok(!/field_tests/.test(mig));
console.log('OK migration text');

// ── 2. srcGetStatus ────────────────────────────────────────────
function runGetStatus(tz) {
  const script = [
    'process.env.TZ = ' + JSON.stringify(tz) + ';',
    'const SRC_EXPIRING_DAYS = 30;',
    extractFn(html, 'function srcParseDay(iso)'),
    extractFn(html, 'function srcToday()'),
    extractFn(html, 'function srcGetStatus(record)'),
    extractFn(html, 'function srcIsoFromValue(v)'),
    `function isoShift(days) {
      const n = new Date();
      const d = new Date(n.getFullYear(), n.getMonth(), n.getDate() + days);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return y + '-' + m + '-' + day;
    }`,
    `const out = {
      today: srcGetStatus({ status: 'approved', expire_date: isoShift(0) }),
      yesterday: srcGetStatus({ status: 'approved', expire_date: isoShift(-1) }),
      plus30: srcGetStatus({ status: 'approved', expire_date: isoShift(30) }),
      plus31: srcGetStatus({ status: 'approved', expire_date: isoShift(31) }),
      noDates: srcGetStatus({ status: 'approved' }),
    };
    if (out.today === 'expired') throw new Error('today expired under ' + process.env.TZ);
    if (out.yesterday !== 'expired') throw new Error('yesterday not expired: ' + out.yesterday);
    if (out.plus30 !== 'expiring') throw new Error('+30 not expiring: ' + out.plus30);
    if (out.plus31 !== 'approved') throw new Error('+31 not approved: ' + out.plus31);
    if (out.noDates !== 'untested') throw new Error('no dates not untested: ' + out.noDates);
    console.log(JSON.stringify(out));`,
  ].join('\n');
  const r = spawnSync(process.execPath, ['-e', script], {
    encoding: 'utf8',
    env: Object.assign({}, process.env, { TZ: tz }),
  });
  assert.strictEqual(r.status, 0, r.stderr || r.stdout || ('srcGetStatus failed under ' + tz));
  return JSON.parse(r.stdout.trim().split('\n').pop());
}

const ny = runGetStatus('America/New_York');
const utc = runGetStatus('UTC');
assert.notStrictEqual(ny.today, 'expired');
assert.strictEqual(ny.yesterday, 'expired');
assert.strictEqual(ny.plus30, 'expiring');
assert.strictEqual(ny.plus31, 'approved');
assert.strictEqual(ny.noDates, 'untested');
assert.deepStrictEqual(ny, utc);
console.log('OK srcGetStatus TZ');

// ── 3. srcSyncFromSample ───────────────────────────────────────
function syncSandbox(opts) {
  const toasts = [];
  const { db, log } = makeDb(opts.db || {});
  const srcMaterials = opts.srcMaterials || [
    { id: 'GABC', name: 'GABC', default_days: 60 },
    { id: 'Fine', name: 'Fine', default_days: 90 },
  ];
  const { ctx } = sandbox({
    db,
    toasts,
    srcMaterials,
    srcData: opts.srcData || [{ stockpile_location: 'keep' }],
    allProjects: opts.allProjects || [{ id: 'p-t1', contract: 'T1', road: 'Reference', track_sources: true }],
    sampleReportConforms: opts.sampleReportConforms,
    AGG_TYPES: opts.AGG_TYPES || {},
  });
  ctx.db = db;
  ctx.showToast = function (msg, kind) { toasts.push({ msg, kind }); };
  ctx.srcMaterials = srcMaterials;
  return { ctx, toasts, log, db, srcMaterials };
}

(async function syncTests() {
  {
    const { ctx, toasts, log } = syncSandbox({
      sampleReportConforms: () => false,
      db: { rows: [] },
    });
    await ctx.srcSyncFromSample({
      id: 's1',
      contract: 'T1',
      test_category: 'aggregate',
      supplied_by: 'York',
      material_type: 'GABC',
      date_sampled: '2026-01-01',
      dist_status: 'approved',
      test_no: '42',
      sync_to_chart: true,
    });
    const ins = log.find(e => e.method === 'insert');
    const upd = log.find(e => e.method === 'update');
    const payload = (ins && ins.payload) || (upd && upd.payload);
    assert.ok(payload, 'expected a write');
    assert.strictEqual(payload.status, 'failed');
    assert.strictEqual(payload.expire_date, null);
    assert.ok(!log.some(e => e.method === 'ilike'), 'no ilike');
  }

  {
    const { ctx, toasts, log } = syncSandbox({
      sampleReportConforms: () => true,
      db: { rows: [] },
    });
    await ctx.srcSyncFromSample({
      id: 's2',
      contract: 'T1',
      test_category: 'aggregate',
      supplied_by: 'York',
      material_type: 'GABC',
      date_sampled: '2026-01-01',
      test_no: '7',
      sync_to_chart: true,
    });
    const ins = log.find(e => e.method === 'insert');
    assert.ok(ins);
    assert.strictEqual(ins.payload.status, 'approved');
    assert.strictEqual(ins.payload.expire_date, '2026-03-02'); // +60, not +90
    assert.strictEqual(ins.payload.sample_id, 's2');
    assert.ok(toasts.some(t => /Source chart: York · GABC approved until 2026-03-02/.test(t.msg)));
  }

  {
    const { ctx, toasts, log } = syncSandbox({
      sampleReportConforms: () => null,
      db: { rows: [] },
    });
    await ctx.srcSyncFromSample({
      id: 's3',
      contract: 'T1',
      supplied_by: 'York',
      material_type: 'GABC',
      test_category: 'aggregate',
      sync_to_chart: true,
    });
    assert.ok(!log.some(e => e.method === 'insert' || e.method === 'update'));
    assert.ok(toasts.some(t => /no pass\/fail/.test(t.msg)));
  }

  {
    const { ctx, log } = syncSandbox({
      sampleReportConforms: () => true,
      db: { rows: [] },
    });
    await ctx.srcSyncFromSample({
      id: 's4',
      contract: 'T1',
      test_category: 'aggregate',
      supplied_by: 'York_Principio%',
      material_type: 'GABC',
      date_sampled: '2026-01-01',
      sync_to_chart: true,
    });
    assert.ok(!log.some(e => e.method === 'ilike'), 'York_Principio% must use equality, not ilike');
    assert.ok(log.some(e => e.method === 'eq' && e.k === 'stockpile_key'));
    assert.ok(log.some(e => e.method === 'eq' && e.k === 'material_type' && e.v === 'GABC'));
  }

  {
    const mats = [{ id: 'GABC', name: 'GABC', default_days: 60 }];
    const { ctx, srcMaterials } = syncSandbox({
      srcMaterials: mats,
      sampleReportConforms: () => true,
      db: { rows: [] },
    });
    await ctx.srcSyncFromSample({
      id: 's5',
      contract: 'T1',
      test_category: 'soil',
      source: 'Pit',
      material_type: 'Fine',
      date_sampled: '2026-01-01',
      sync_to_chart: true,
    });
    assert.ok(ctx.srcMaterials.some(m => m.id === 'Fine'), 'Fine gets a column');
  }

  {
    const { ctx, toasts, log } = syncSandbox({
      sampleReportConforms: () => true,
      db: { insertError: { code: 'XX', message: 'boom' }, rows: [] },
    });
    await ctx.srcSyncFromSample({
      id: 's6',
      contract: 'T1',
      test_category: 'aggregate',
      supplied_by: 'York',
      material_type: 'GABC',
      date_sampled: '2026-01-01',
      sync_to_chart: true,
    });
    assert.ok(toasts.some(t => t.kind === 'error' && /could not be updated/.test(t.msg)));
  }

  {
    let selects = 0;
    const { ctx, log } = syncSandbox({
      sampleReportConforms: () => true,
      db: {
        onSelect(query, n) {
          if (n === 1) return { data: [], error: null };
          return { data: [{ id: 'existing-1' }], error: null };
        },
        insertError: { code: '23505', message: 'duplicate key' },
      },
    });
    await ctx.srcSyncFromSample({
      id: 's7',
      contract: 'T1',
      test_category: 'aggregate',
      supplied_by: 'York',
      material_type: 'GABC',
      date_sampled: '2026-01-01',
      sync_to_chart: true,
    });
    assert.ok(log.some(e => e.method === 'insert'));
    assert.ok(log.some(e => e.method === 'update'), '23505 must re-select + update');
  }

  const REF_PROJECTS = [
    { id: 'p-ref', contract: 'Reference', road: 'Reference' },
    { id: 'p-t', contract: 'T201709502', road: 'Some Road', track_sources: true },
  ];
  function refSync(extra) {
    return syncSandbox(Object.assign({
      sampleReportConforms: () => true,
      db: { rows: [] },
      allProjects: REF_PROJECTS,
    }, extra || {}));
  }
  function wrote(log) {
    return log.some(e => e.method === 'insert' || e.method === 'update');
  }

  {
    const { ctx, log } = refSync();
    await ctx.srcSyncFromSample({
      id: 'r1', contract: 'Reference', test_category: 'aggregate',
      supplied_by: 'York', material_type: 'GABC', date_sampled: '2026-01-01', test_no: '1',
    });
    const ins = log.find(e => e.method === 'insert');
    assert.ok(ins, 'Reference contract writes');
    assert.strictEqual(ins.payload.status, 'approved');
    assert.strictEqual(ins.payload.sample_id, 'r1');
  }
  {
    for (const contract of [' reference ', 'REFERENCE']) {
      const { ctx, log } = refSync();
      await ctx.srcSyncFromSample({
        id: 'r-case', contract, test_category: 'aggregate',
        supplied_by: 'York', material_type: 'GABC', date_sampled: '2026-01-01',
      });
      assert.ok(wrote(log), 'charts for ' + JSON.stringify(contract));
    }
  }
  {
    const { ctx, log, toasts } = refSync({
      allProjects: [
        { id: 'p-ref', contract: 'Reference', road: 'Reference' },
        { id: 'p-t', contract: 'T201709502', road: 'Some Road' },
      ],
    });
    await ctx.srcSyncFromSample({
      id: 't1', contract: 'T201709502', test_category: 'aggregate',
      supplied_by: 'York', material_type: 'GABC', date_sampled: '2026-01-01',
    });
    assert.ok(!wrote(log), 'T201709502 does not write');
    assert.ok(!toasts.some(t => /not under the Reference/.test(t.msg)), 'untagged T201709502 is silent');
  }
  {
    const { ctx, log, toasts } = refSync();
    await ctx.srcSyncFromSample({
      id: 't2', contract: 'T201709502', push_to_sources: true,
      test_category: 'aggregate', supplied_by: 'York', material_type: 'GABC', date_sampled: '2026-01-01',
    });
    assert.ok(!wrote(log));
    assert.ok(toasts.some(t => /not under the Reference project/.test(t.msg)));
  }
  {
    const { ctx, log, toasts } = refSync();
    await ctx.srcSyncFromSample({
      id: 't3', contract: 'T201709502',
      test_category: 'aggregate', supplied_by: 'York', material_type: 'GABC', date_sampled: '2026-01-01',
    });
    assert.ok(!wrote(log), 'track_sources on T201709502 does not write');
  }
  {
    const { ctx, log, toasts } = refSync();
    await ctx.srcSyncFromSample({
      id: 't4', contract: 'T201709502', sync_to_chart: true,
      test_category: 'aggregate', supplied_by: 'York', material_type: 'GABC', date_sampled: '2026-01-01',
    });
    assert.ok(!wrote(log));
    assert.ok(toasts.some(t => /not under the Reference project/.test(t.msg)));
  }
  {
    const { ctx, log } = refSync({
      allProjects: [
        { id: 'p-ref', contract: 'REF', road: 'Reference' },
        { id: 'p-t', contract: 'T201709502', road: 'Some Road' },
      ],
    });
    await ctx.srcSyncFromSample({
      id: 'r-name', contract: 'REF', test_category: 'aggregate',
      supplied_by: 'York', material_type: 'GABC', date_sampled: '2026-01-01',
    });
    assert.ok(wrote(log), 'Reference found by name when contract is REF');
  }
  {
    const { ctx, log, toasts } = refSync({
      allProjects: [
        { id: 'a', contract: 'A', road: 'Reference' },
        { id: 'b', contract: 'B', road: 'reference' },
      ],
    });
    await ctx.srcSyncFromSample({
      id: 'amb', contract: 'A', test_category: 'aggregate',
      supplied_by: 'York', material_type: 'GABC', date_sampled: '2026-01-01',
    });
    assert.ok(!wrote(log));
    assert.ok(toasts.some(t => /more than one/i.test(t.msg)));
  }
  {
    const { ctx, log, toasts } = refSync({ allProjects: [] });
    ctx.allProjects = [];
    await ctx.srcSyncFromSample({
      id: 'none', contract: 'Reference', test_category: 'aggregate',
      supplied_by: 'York', material_type: 'GABC', date_sampled: '2026-01-01',
    });
    assert.ok(!wrote(log), 'no projects and no cache → no write');
    assert.ok(toasts.some(t => /Reference project not found/.test(t.msg)));
  }
  {
    const { ctx, log } = refSync();
    await ctx.srcSyncFromSample({
      id: 'soil-sb', contract: 'Reference', test_category: 'soil',
      supplied_by: 'York', material_type: '209C', date_sampled: '2026-01-01',
    });
    assert.ok(wrote(log), 'soil under Reference with source only in supplied_by writes');
  }
  {
    const { ctx, log } = refSync({ sampleReportConforms: () => false });
    await ctx.srcSyncFromSample({
      id: 'fail-ref', contract: 'Reference', test_category: 'aggregate',
      supplied_by: 'York', material_type: 'GABC', date_sampled: '2026-01-01',
    });
    const ins = log.find(e => e.method === 'insert');
    assert.ok(ins);
    assert.strictEqual(ins.payload.status, 'failed');
  }

  console.log('OK srcSyncFromSample');

  // ── 4. Typeahead ─────────────────────────────────────────────
  {
    const drop = { style: {}, innerHTML: '', display: '' };
    Object.defineProperty(drop.style, 'display', {
      get() { return drop.display; },
      set(v) { drop.display = v; },
    });
    const evil = `<img onerror=alert(1)>'`;
    const rows = [
      { stockpile_location: evil, material_type: 'GABC', status: 'approved', expire_date: isoShift(40), sample_date: '2026-01-01' },
      { stockpile_location: evil, material_type: '#57', status: 'failed', expire_date: null, sample_date: null },
    ];
    const { ctx } = sandbox({
      srcData: rows,
      document: {
        getElementById(id) {
          if (id === 'a_supplied_by_dropdown') return drop;
          return null;
        },
      },
    });
    ctx.document = {
      getElementById(id) {
        if (id === 'a_supplied_by_dropdown') return drop;
        return null;
      },
    };
    await ctx.srcSuppliedBySearch({ id: 'a_supplied_by', value: '' });
    assert.ok(drop.innerHTML.includes('&lt;img'), drop.innerHTML);
    assert.ok(!/<img onerror/i.test(drop.innerHTML), drop.innerHTML);
    assert.ok(drop.innerHTML.includes('&#39;') || drop.innerHTML.includes('&amp;#39;') || drop.innerHTML.includes("'") === false || drop.innerHTML.includes('&#39;'));
    assert.ok(/Failed/.test(drop.innerHTML), 'worst status badge is Failed');
  }

  {
    const drop = { style: {}, innerHTML: '', display: '' };
    Object.defineProperty(drop.style, 'display', {
      get() { return drop.display; },
      set(v) { drop.display = v; },
    });
    const { db } = makeDb({ throwOnFrom: true });
    const store = {};
    const { ctx } = sandbox({
      db,
      srcData: [],
      store,
      document: {
        getElementById(id) {
          if (id === 'a_supplied_by_dropdown') return drop;
          return null;
        },
      },
    });
    ctx.db = db;
    ctx.srcData = [];
    ctx.localStorage.setItem('st_src_chart_cache', JSON.stringify({
      at: '2026-12-09T15:00:00.000Z',
      rows: [{ stockpile_location: 'Cached Pit', material_type: 'GABC', status: 'approved', sample_date: '2026-01-01', expire_date: '2026-06-01' }],
    }));
    ctx.document = {
      getElementById(id) {
        if (id === 'a_supplied_by_dropdown') return drop;
        return null;
      },
    };
    await ctx.srcSuppliedBySearch({ id: 'a_supplied_by', value: '' });
    assert.ok(/Cached Pit/.test(drop.innerHTML), drop.innerHTML);
    assert.ok(/offline copy from 12\/09/.test(drop.innerHTML), drop.innerHTML);
    const cached = JSON.parse(ctx.localStorage.getItem('st_src_chart_cache'));
    cached.rows.forEach(r => assert.ok(!('notes' in r), 'cache must not contain notes'));
  }

  {
    const { ctx } = sandbox({ srcData: [] });
    ctx.srcCacheWrite([{
      stockpile_location: 'A', material_type: 'GABC', status: 'failed',
      sample_date: '2026-01-01', expire_date: null, notes: 'secret lab note',
    }]);
    const cached = JSON.parse(ctx.localStorage.getItem('st_src_chart_cache'));
    assert.ok(!JSON.stringify(cached).includes('secret lab note'));
    assert.ok(!('notes' in cached.rows[0]));
  }
  console.log('OK typeahead');

  // ── 5. CSV export ────────────────────────────────────────────
  {
    const { ctx } = sandbox({});
    const csv = ctx.srcBuildCsv([{
      stockpile_location: 'Pit, "North"',
      material_type: 'GABC',
      status: 'failed',
      sample_date: '2026-01-01',
      expire_date: null,
      sample_no: '1',
      notes: '=CMD()',
    }]);
    assert.ok(csv.includes('"Pit, ""North"""') || csv.includes('"Pit, \\"North\\""') || /"Pit, ""North"""/.test(csv), csv);
    assert.ok(csv.includes("'=CMD()"), csv);
    assert.ok(csv.startsWith('source,material,status,sample date,expire date,days left,sample no,notes'));
  }
  console.log('OK csv');
})().then(() => {
  // ── 6. PM frame ──────────────────────────────────────────────
  const frameIdx = html.indexOf('id="pmLetterFrame"');
  assert.ok(frameIdx > 0);
  const frameTag = html.slice(html.lastIndexOf('<', frameIdx), html.indexOf('>', frameIdx) + 1);
  assert.ok(/sandbox=/.test(frameTag), frameTag);
  assert.ok(!/allow-same-origin/.test(frameTag), frameTag);
  assert.ok(!/allow-scripts/.test(frameTag), frameTag);
  console.log('OK pm frame');

  // ── 7. Embedded SQL ──────────────────────────────────────────
  const contrak = extractContrakSql(html);
  assert.ok(!/CREATE POLICY "labtrak_shared staff all"/.test(contrak), 'must not re-create labtrak_shared staff all');
  assert.ok(!/CREATE POLICY "sos_letters staff insert"/.test(contrak), 'must not re-create sos_letters staff insert');
  assert.ok(contrak.includes('contract_key'));
  assert.ok(contrak.includes('"sos_letters office update"'));
  console.log('OK CONTRAK_SQL');

  // ── 8. Build ─────────────────────────────────────────────────
  assert.ok(html.includes(`APP_BUILD = '${EXPECTED_APP_BUILD}'`));
  assert.ok(html.includes(`BORELOG_BUILD = '${EXPECTED_BORELOG_BUILD}'`));
  assert.ok(!html.includes('placeholder="Ref, T201709502"'));
  assert.ok(!html.includes("s.contract || 'Reference'"));
  console.log('OK APP_BUILD');

  // ── 9. Scope guard ───────────────────────────────────────────
  if (process.env.LABTRAK_SCOPE_GUARD === 'source-supply') {
    const allowed = new Set([
      'deldot-sampletrack.html',
      'supabase/migrations/20261212_source_supply_hardening.sql',
      'js/source-supply.test.js',
      'sos/sos-lists.test.js',
      'sos/corpus-learn.test.js',
      '.gitignore',
      'sos/README.md',
      'js/labtrak-source.test.js',
      'js/labtrak-stuck-loading.test.js',
      'js/labtrak-all-samples-speed.test.js',
      'js/concrete-ticket-page.test.js',
      'js/labtrak-login-speed.test.js',
      'js/labtrak-offline-samples.test.js',
      'js/labtrak-sample-pages.test.js',
      'js/field-control-flow.test.js',
      'js/field-labonly-sample.test.js',
    ]);
    const git = spawnSync('git', ['diff', '--name-only', 'origin/main'], { cwd: root, encoding: 'utf8' });
    if (git.error || git.status !== 0) {
      console.log('skip scope guard (git unavailable)');
    } else {
      const files = git.stdout.split('\n').map(s => s.trim()).filter(Boolean);
      files.forEach(f => {
        assert.ok(allowed.has(f), 'file outside allowed list: ' + f);
      });
      console.log('OK scope guard', files.length, 'files');
    }
  } else {
    console.log('skip scope guard (set LABTRAK_SCOPE_GUARD=source-supply to run)');
  }

  console.log('OK source-supply.test.js');
}).catch(err => {
  console.error(err);
  process.exit(1);
});
