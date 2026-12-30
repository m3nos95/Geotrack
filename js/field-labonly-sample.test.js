'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { readLabtrakSource, EXPECTED_APP_BUILD, EXPECTED_BORELOG_BUILD } = require('./test-support/labtrak-source');

const root = path.join(__dirname, '..');
const html = readLabtrakSource();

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

function extractConst(src, name) {
  const sig = 'const ' + name + ' = ';
  const i = src.indexOf(sig);
  assert.ok(i >= 0, 'missing ' + name);
  const end = src.indexOf('\n', i);
  return src.slice(i, end);
}

function extractStubRemarks(src) {
  const i = src.indexOf('const FC_LAB_STUB_REMARKS = [');
  assert.ok(i >= 0);
  const end = src.indexOf('];', i);
  return src.slice(i, end + 2);
}

function runFns(fns, extra) {
  const sandbox = Object.assign({
    console,
    Date,
    JSON,
    Object,
    String,
    Array,
    Promise,
    isFinite,
    Error,
    setTimeout,
    localStorage: extra && extra.localStorage,
  }, extra || {});
  vm.createContext(sandbox);
  // Shared local-date helpers (js/core/helpers.js) used by the default dates.
  vm.runInContext(require('fs').readFileSync(require('path').join(__dirname, 'core', 'helpers.js'), 'utf8').split('// DATES')[1].replace(/^[^\n]*\n/, ''), sandbox);
  fns.forEach(fn => vm.runInContext(fn, sandbox));
  return sandbox;
}

function makeEl(init) {
  const el = Object.assign({
    value: '',
    textContent: '',
    innerHTML: '',
    disabled: false,
    checked: false,
    style: {},
    dataset: {},
    classList: { toggle() {}, add() {}, remove() {} },
    getAttribute(k) { return el['data-' + k] || ''; },
  }, init || {});
  return el;
}

function makeDoc(map) {
  const els = Object.assign({}, map);
  return {
    getElementById(id) {
      if (!els[id]) els[id] = makeEl();
      return els[id];
    },
    querySelector(sel) {
      if (sel === '#fc_start_state .btn-success' || sel === '#fc_density_start') {
        return els.fc_density_start || null;
      }
      return null;
    },
    querySelectorAll() { return []; },
  };
}

const startState = html.slice(html.indexOf('id="fc_start_state"'), html.indexOf('id="fc_labonly_state"'));
const densityBtn = html.slice(html.indexOf('id="fc_density_start"'), html.indexOf('</button>', html.indexOf('id="fc_density_start"')) + 9);
const labBtn = html.slice(html.indexOf('id="fc_labonly_start"'), html.indexOf('</button>', html.indexOf('id="fc_labonly_start"')) + 9);
const sampleTab = html.slice(html.indexOf('id="fctab-sample"'), html.indexOf('</button>', html.indexOf('id="fctab-sample"')) + 9);

// 12. Two start buttons, no intent grid
assert.ok(!html.includes('id="fc_intent_grid"'), 'no fc_intent_grid');
assert.ok(!html.includes('id="fc_intent_both"'), 'no fc_intent_both');
assert.ok(!html.includes('STEP 1 — WHAT ARE YOU DOING?'), 'no STEP 1');
assert.ok(html.includes('id="fc_labonly_start"'));
assert.ok(html.includes('id="fc_density_start"'));
assert.ok(/Lab sample/.test(labBtn), 'labonly button text is Lab sample');
assert.ok(/Density test/.test(densityBtn), 'density button text is Density test');
assert.ok(!startState.includes('⚡ START TEST'), 'START TEST gone from start screen');
assert.ok(!html.includes('id="fcmode-core"'), 'Core Drill is no longer a Field Control tab');
assert.ok(html.includes('id="coredrill-view"') && html.includes('id="fc_core_start_card"'), 'core drill markup lives in its own view');
assert.ok(/3 Lab bag/.test(sampleTab), 'tab still 3 Lab bag');
assert.ok(html.includes('SUBMIT LAB SAMPLE &amp; GET QR CODE'), 'submit button unchanged');
assert.ok(!/\bgrab\b/i.test(densityBtn + labBtn), 'no grab on start buttons');

// 11-ish build tags live in field-control-flow; pin here too
assert.ok(html.includes(`const APP_BUILD = '${EXPECTED_APP_BUILD}'`));
assert.ok(html.includes(`const BORELOG_BUILD = '${EXPECTED_BORELOG_BUILD}'`));

const stubConst = extractStubRemarks(html);
const labSubmittedFn = extractFn(html, 'function fcHasLabSampleSubmitted(s)');
const payloadFn = extractFn(html, 'function fcBuildLabonlyPayload(opts)');
const catFn = extractFn(html, 'function fcLabonlyCategoryForPurpose(purpose, switchCategory, carriedCategory)');
const findFn = extractFn(html, 'function srcFindReferenceProject(projects)');
const normFn = extractFn(html, 'function srcNormRefText(s)');
const nameFn = extractFn(html, 'function srcProjectNameForRef(p)');
const cardFn = extractFn(html, 'function srcProjectCardName(p)');
const eqFn = extractFn(html, 'function srcContractsEqual(a, b)');
const cacheWriteFn = extractFn(html, 'function srcWriteReferenceProjectCache(project)');
const cacheReadFn = extractFn(html, 'function srcReadReferenceProjectCache()');
const cacheKey = extractConst(html, 'ST_REFERENCE_PROJECT_CACHE');
const pickerKey = extractConst(html, 'ST_PROJECTS_PICKER_CACHE');
const chartLineFn = extractFn(html, 'function fcLabonlyChartLine(isReference)');
const badgeFn = extractFn(html, 'function fcLabonlyBadgeLabel(status)');
const sortFn = extractFn(html, 'function fcLabonlySortedProjects(projects, refProject)');
const defFn = extractFn(html, 'function fcLabonlyDefaultProject(purpose, projects, refProject, jobContract)');
const projHtmlFn = extractFn(html, 'function fcLabonlyRenderProjectHtml(projects, selectedId, refProject)');
const srcHtmlFn = extractFn(html, 'function fcLabonlyRenderSourceHtml(rows, query, offlineFrom)');
const missingFn = extractFn(html, 'function fcIsPushToSourcesMissing(err)');
const insertFn = extractFn(html, 'async function fcInsertLabonlySample(payload, insertFn, toastFn)');
const openFn = extractFn(html, 'async function fcOpenLabonlyPanel(opts)');
const showFn = extractFn(html, 'function fcShowLabonlyState(show)');
const addBagFn = extractFn(html, 'async function fcAddLinkedBag()');
const startFn = extractFn(html, 'async function startFC_Session(kind)');
const densityStartFn = extractFn(html, 'function fcStartDensityTest()');
const prefillFn = extractFn(html, 'function fcPrefillSampleForm(s)');
const srcEscFn = extractFn(html, 'function srcEsc(s)');
const badgeOldFn = extractFn(html, 'function srcBadgeLabel(worst)');

assert.ok(html.includes("localStorage.setItem(ST_REFERENCE_PROJECT_CACHE"), 'caches reference project');
assert.ok(html.includes("'st_reference_project_cache'"));
assert.ok(!html.includes('placeholder="Ref, T201709502"'));
assert.ok(!html.includes("s.contract || 'Reference'"));

const store = {};
const ls = {
  getItem: k => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
};

const box = runFns([
  cacheKey, pickerKey, stubConst, normFn, nameFn, cardFn, eqFn,
  cacheWriteFn, cacheReadFn, findFn, catFn, payloadFn, chartLineFn,
  badgeFn, sortFn, defFn, srcEscFn, projHtmlFn, srcHtmlFn, missingFn,
  labSubmittedFn, badgeOldFn,
], { localStorage: ls, console });

const P_REF = { id: 'p-ref', contract: 'REF', road: 'Reference' };
const P_T = { id: 'p-t', contract: 'T201709502', road: 'Some Road' };

// 14. Lab sample payload
{
  const soil = box.fcBuildLabonlyPayload({
    purpose: 'source_approval',
    category: 'soil',
    project: P_REF,
    isReference: true,
    source: 'York Principio',
    material: 'GABC',
    whereKind: 'Stockpile',
    whereText: 'SP-2 north side',
    tech: 'Mills',
    date: '2026-12-10',
  });
  assert.strictEqual(soil.contract, 'REF');
  assert.strictEqual(soil.push_to_sources, true);
  assert.strictEqual(soil.record_kind, 'lab_sample');
  assert.strictEqual(soil.sample_type, 'Field Control');
  assert.strictEqual(soil.test_category, 'soil');
  assert.strictEqual(soil.source, 'York Principio');
  assert.ok(soil.location.startsWith('Stockpile:'));
  const stubs = ['FC lab-only field event — no gauge data.', 'FC linked field event — density + lab bag.'];
  assert.ok(stubs.indexOf(soil.remarks) < 0);
  assert.strictEqual(soil.remarks, null);
  ['agg_type', 'size_no', 'lab_no', 'est_quantity', 'sampled_at', 'examined_for',
    'sampled_from', 'supply_location', 'project_contract', 'sync_to_chart'].forEach(k => {
    assert.ok(!Object.prototype.hasOwnProperty.call(soil, k), 'payload must not have ' + k);
  });

  const other = box.fcBuildLabonlyPayload({
    purpose: 'source_approval',
    category: 'soil',
    project: P_T,
    isReference: false,
    source: 'York',
    whereKind: 'Face',
    whereText: 'north',
  });
  assert.strictEqual(other.contract, 'T201709502');
  assert.strictEqual(other.push_to_sources, false);
  assert.strictEqual(other.record_kind, 'lab_sample');
  assert.ok(other.location.startsWith('Face:'));

  const agg = box.fcBuildLabonlyPayload({
    purpose: 'aggregate',
    category: 'aggregate',
    project: P_REF,
    isReference: true,
    source: 'Hanson',
    whereKind: 'Station',
    whereText: '12+00',
  });
  assert.strictEqual(agg.test_category, 'aggregate');
  assert.strictEqual(agg.supplied_by, 'Hanson');

  const none = box.fcBuildLabonlyPayload({
    purpose: 'source_approval',
    category: 'soil',
    project: null,
    isReference: false,
    jobContract: 'T201709502',
    source: 'X',
    whereKind: 'Stockpile',
  });
  assert.strictEqual(none.contract, 'T201709502');
  assert.strictEqual(none.push_to_sources, false);

  // 17. payload counts as submitted lab bag
  assert.strictEqual(box.fcHasLabSampleSubmitted(soil), true);
}

// 15. Finding the Reference project
{
  function found(list) {
    return box.srcFindReferenceProject(list);
  }
  ['Reference', 'reference', ' Reference ', 'REFERENCE'].forEach(name => {
    const r = found([{ id: '1', contract: 'X', road: name }]);
    assert.ok(r.project, 'should find ' + JSON.stringify(name));
    assert.strictEqual(r.ambiguous, false);
  });
  const byContract = found([{ id: '2', contract: 'Reference', road: 'Some Road' }]);
  assert.ok(byContract.project, 'contract fallback');
  assert.strictEqual(byContract.project.id, '2');

  ['T201709502', 'Ref', 'Reference Samples'].forEach(name => {
    const r = found([{ id: 'n', contract: 'T9', road: name }]);
    assert.ok(!r.project, 'should not find ' + name);
  });

  const two = found([
    { id: 'a', contract: 'A', road: 'Reference' },
    { id: 'b', contract: 'B', road: 'reference' },
  ]);
  assert.ok(!two.project);
  assert.strictEqual(two.ambiguous, true);
  assert.ok(/more than one/i.test(two.message));

  const deleted = found([
    { id: 'd', contract: 'REF', road: 'Reference', deleted_at: '2020-01-01' },
    { id: 'live', contract: 'T', road: 'Some Road' },
  ]);
  assert.ok(!deleted.project, 'deleted ignored');
}

// 18. Pickers, badges, lines
{
  const sorted = box.fcLabonlySortedProjects([P_T, P_REF], P_REF);
  assert.strictEqual(sorted[0].id, 'p-ref');
  const def = box.fcLabonlyDefaultProject('source_approval', [P_T, P_REF], P_REF, 'T201709502');
  assert.strictEqual(def.id, 'p-ref');
  const htmlProj = box.fcLabonlyRenderProjectHtml([P_T, P_REF], 'p-ref', P_REF);
  assert.ok(htmlProj.indexOf('p-ref') < htmlProj.indexOf('p-t') || htmlProj.indexOf('Reference') >= 0);
  assert.ok(/Reference/.test(htmlProj));

  assert.strictEqual(box.fcLabonlyChartLine(true), 'Tested under Reference — updates the chart');
  assert.strictEqual(box.fcLabonlyChartLine(false), "Not under Reference — won't update the chart");

  assert.strictEqual(box.fcLabonlyBadgeLabel('approved'), 'Approved');
  assert.strictEqual(box.fcLabonlyBadgeLabel('expiring'), 'Expiring');
  assert.strictEqual(box.fcLabonlyBadgeLabel('expired'), 'Expired');
  assert.strictEqual(box.fcLabonlyBadgeLabel('failed'), 'Failed');
  assert.strictEqual(box.fcLabonlyBadgeLabel('untested'), 'Never tested');
  assert.strictEqual(box.fcLabonlyBadgeLabel('none_on_site'), 'Never tested');

  // srcBadgeLabel unchanged
  assert.ok(badgeOldFn.includes("'No test'") || badgeOldFn.includes('"No test"'));
  assert.ok(badgeOldFn.includes('Approved · exp'));
  assert.strictEqual(box.srcBadgeLabel({ status: 'untested' }), 'No test');

  const nasty = { id: 'p<', contract: "O'Brien", road: '<img>' };
  const escHtml = box.fcLabonlyRenderProjectHtml([nasty], null, null);
  assert.ok(!escHtml.includes('<img>'));
  assert.ok(escHtml.includes('&lt;img&gt;') || escHtml.includes('&lt;'));
  assert.ok(escHtml.includes('&#39;') || escHtml.includes('O&#39;Brien'));

  const srcHtml = box.fcLabonlyRenderSourceHtml(
    [{ stockpile_location: "O'Brien <pit>", material_type: 'GABC', status: 'approved', expire_date: '2026-11-04' }],
    '',
    '2026-12-09T00:00:00.000Z'
  );
  assert.ok(/offline copy/.test(srcHtml));
  assert.ok(!srcHtml.includes('<pit>'));
  assert.ok(!/Reference/.test(srcHtml) || srcHtml.includes('offline'));
}

// 13. Density test button = old density start
(async function densityStartTests() {
  const inserts = [];
  const densityBtnEl = makeEl({ innerHTML: 'Density test' });
  const doc = makeDoc({
    fc_s_intent: makeEl({ value: '' }),
    fc_s_category: makeEl({ value: 'soil' }),
    fc_s_testno: makeEl({ value: '1143' }),
    fc_s_contract: makeEl({ value: 'T201109502' }),
    fc_s_road: makeEl({ value: 'SR-1' }),
    fc_s_fa_project: makeEl(),
    fc_s_contractor: makeEl(),
    fc_s_location: makeEl({ value: 'Willow' }),
    fc_s_material: makeEl({ value: '209C' }),
    fc_s_tech: makeEl({ value: 'Mills' }),
    fc_s_date: makeEl({ value: '2026-12-10' }),
    fc_density_start: densityBtnEl,
  });
  const ctx = runFns([
    stubConst,
    extractFn(html, 'function fcDensityStartBtnHtml()'),
    startFn,
  ], {
    document: doc,
    _fcIntent: '',
    FC_LAB_STUB_REMARKS: ['FC lab-only field event — no gauge data.', 'FC linked field event — density + lab bag.'],
    labtrakSampleCreateIsOffline: () => false,
    labtrakDraftGroup: () => 'g1',
    fcSavePrefs() {},
    async fcTryInsert(table, record) {
      inserts.push({ table, record });
      return { id: table + '-1', test_no: record.test_no || '1143', ...record };
    },
    async dbWrite() { return { data: {}, error: null }; },
    fcCacheRecord() {},
    fcActivateSession() {},
    fcRowIsDraft() { return false; },
    showToast() {},
    fcCaptureJobFromStartForm() {},
    fcInvalidateLastTestNumberCache() {},
    fcCoreSessionOpen() { return false; },
    fieldGuideAdvanceTo() {},
    renderLabtrakOfflineDrafts() {},
  });

  inserts.length = 0;
  await ctx.startFC_Session('density');
  assert.ok(inserts.some(i => i.table === 'field_tests' && i.record.field_workflow === 'density_only'));
  assert.ok(!inserts.some(i => i.table === 'samples'), 'density_only does not insert samples when field_tests succeeds');

  inserts.length = 0;
  doc.getElementById('fc_s_intent').value = 'density';
  ctx._fcIntent = 'density';
  await ctx.startFC_Session();
  assert.ok(inserts.some(i => i.table === 'field_tests' && i.record.field_workflow === 'density_only'),
    'startFC_Session() with no argument still works');
})().then(async () => {
  // 16. Opening Lab sample panel makes no insert
  const calls = [];
  const doc = makeDoc({});
  const openBox = runFns([
    cacheKey, pickerKey, stubConst, normFn, nameFn, cardFn, eqFn,
    cacheWriteFn, cacheReadFn, findFn, catFn, chartLineFn, srcEscFn, projHtmlFn, srcHtmlFn,
    extractFn(html, 'function fcReadLabonlyPurpose()'),
    extractFn(html, 'function fcLabonlyPurposeKey()'),
    extractFn(html, 'function fcPrefsKey()'),
    showFn,
    extractFn(html, 'function fcLabonlyPaintPurpose()'),
    extractFn(html, 'function fcLabonlyApplyPurposeDefaults()'),
    defFn, sortFn,
    extractFn(html, 'function fcLabonlyPaintProjects()'),
    extractFn(html, 'function fcLabonlyPaintChartLine()'),
    extractFn(html, 'function fcLabonlyPaintSources()'),
    extractFn(html, 'function fcLabonlyPaintMaterials()'),
    extractFn(html, 'function fcLabonlyPaintWhere()'),
    extractFn(html, 'async function fcLabonlyLoadPickers()'),
    openFn,
  ], {
    document: doc,
    localStorage: ls,
    currentUser: { id: 'u1', name: 'Mills' },
    allProjects: [P_REF, P_T],
    db: {
      from(table) {
        calls.push({ op: 'from', table });
        throw new Error('offline');
      },
    },
    async srcGetSourceRows() { return { rows: [], offlineFrom: null }; },
    srcWriteProjectsPickerCache() {},
    srcReadProjectsPickerCache() { return null; },
    srcDefaultMaterials() { return [{ name: 'GABC' }]; },
    srcEsc: box.srcEsc,
    fcLabonlyRenderProjectHtml: box.fcLabonlyRenderProjectHtml,
    fcReadStoredJob() { return null; },
    _fcLabonlyOpen: false,
    _fcLabonlyPurpose: 'source_approval',
    _fcLabonlyProject: null,
    _fcLabonlyRef: { project: null, ambiguous: false, message: null },
    _fcLabonlySource: '',
    _fcLabonlyMaterial: '',
    _fcLabonlyWhereKind: 'Stockpile',
    _fcLabonlyProjects: [],
    _fcLabonlySourceRows: [],
    _fcLabonlySourceOfflineFrom: null,
  });
  await openBox.fcOpenLabonlyPanel();
  assert.ok(!calls.some(c => c.op === 'insert'), 'opening lab sample panel inserts nothing');

  // 19. Pulled a bag
  assert.ok(html.includes('+ Pulled a bag?'));
  assert.ok(!html.includes('DENSITY ONLY — no lab queue'));
  const writes = [];
  const bagBox = runFns([addBagFn, extractFn(html, 'function fcFinishPulledBag()'), extractFn(html, 'function fcSyncPulledBagButtons()')], {
    document: makeDoc({}),
    _fcIntent: 'density',
    _fcLabonlyAddingBag: false,
    activeFC_linkedSampleId: null,
    activeFC_fieldTestId: 'ft-1',
    activeFC_testNo: '1143',
    activeFC_table: 'field_tests',
    activeFC_sessionId: 'ft-1',
    FC_LAB_STUB_REMARKS: ['FC lab-only field event — no gauge data.', 'FC linked field event — density + lab bag.'],
    fcGetCachedHeaderRecord() {
      return { test_no: '1143', test_category: 'soil', contract: 'T201109502' };
    },
    labtrakDraftGroup() { return 'g'; },
    async dbWrite(table, op, payload, matchId) {
      writes.push({ table, op, payload, matchId });
      if (op === 'insert') return { data: { id: 's-linked', ...payload }, error: null };
      return { data: payload, error: null };
    },
    fcCacheRecord() {},
    showToast() {},
    fcToggleLabSample() {},
    switchFCTab() {},
    updateFCSessionBanner() {},
  });
  await bagBox.fcAddLinkedBag();
  const sampleIns = writes.filter(w => w.table === 'samples' && w.op === 'insert');
  assert.strictEqual(sampleIns.length, 1);
  assert.strictEqual(sampleIns[0].payload.test_no, '1143');
  assert.strictEqual(sampleIns[0].payload.record_kind, 'linked');
  assert.strictEqual(sampleIns[0].payload.field_test_id, 'ft-1');
  assert.ok(writes.some(w => w.table === 'field_tests' && w.op === 'update'
    && w.payload.sample_id === 's-linked' && w.payload.field_workflow === 'linked'));
  await bagBox.fcAddLinkedBag();
  assert.strictEqual(writes.filter(w => w.table === 'samples' && w.op === 'insert').length, 1, 'second call does not insert');

  // 20. Missing column fallback
  const toasts = [];
  let failOnce = true;
  const insBox = runFns([missingFn, insertFn], { showToast(msg, k) { toasts.push({ msg, k }); } });
  const result = await insBox.fcInsertLabonlySample(
    { contract: 'REF', push_to_sources: true, sample_type: 'Field Control' },
    async (p) => {
      if (failOnce && p.push_to_sources) {
        failOnce = false;
        return { data: null, error: { code: 'PGRST204', message: 'column push_to_sources does not exist' } };
      }
      return { data: p, error: null };
    }
  );
  assert.ok(result && result.data);
  assert.ok(!Object.prototype.hasOwnProperty.call(result.data, 'push_to_sources')
    || result.data.push_to_sources === undefined
    || toasts.some(t => /not tagged/.test(t.msg)));
  assert.ok(toasts.some(t => /not tagged for the source chart/.test(t.msg)
    && /20261212_source_supply_hardening/.test(t.msg)));

  // 22. Reference hints removed + fcPrefillSampleForm
  const aContract = makeEl({ value: '' });
  const preDoc = makeDoc({
    a_contract: aContract,
    f_contract: makeEl(),
    f_fa_project: makeEl(),
    f_contractor: makeEl(),
    f_location: makeEl(),
    f_material_type: makeEl(),
    f_road: makeEl(),
    f_sampled_by: makeEl(),
    f_date_sampled: makeEl(),
    f_special_requests: makeEl(),
    a_sampled_by: makeEl(),
    a_date_sampled: makeEl(),
    f_test_category: makeEl(),
    f_project_search: makeEl(),
  });
  const preBox = runFns([prefillFn], {
    document: preDoc,
    updateTestCategoryUI() {},
    renderFcRequestTags() {},
    allProjects: [],
    db: null,
  });
  preBox.fcPrefillSampleForm({ contract: null, test_category: 'aggregate' });
  assert.strictEqual(aContract.value, '', 'no contract stays empty');
  preBox.fcPrefillSampleForm({ contract: 'T201709502', test_category: 'aggregate' });
  assert.strictEqual(aContract.value, 'T201709502');

  // offline caches
  store.st_src_chart_cache = JSON.stringify({
    at: '2026-12-09T12:00:00.000Z',
    rows: [{ stockpile_location: 'York', material_type: 'GABC', status: 'expired', expire_date: '2026-11-04' }],
  });
  store.st_reference_project_cache = JSON.stringify({ id: 'p-ref', contract: 'REF', name: 'Reference' });
  assert.strictEqual(box.srcReadReferenceProjectCache().id, 'p-ref');
  assert.ok(html.includes("const ST_REFERENCE_PROJECT_CACHE = 'st_reference_project_cache'"));

  console.log('field-labonly-sample.test.js ok');
}).catch(err => {
  console.error(err);
  process.exit(1);
});
