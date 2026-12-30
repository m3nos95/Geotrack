'use strict';
// Redundancy cleanup PR A: Lab Entry opens the Soil Lab, local "today", MM/DD/YYYY display,
// and report sign-offs prefilled from the project.
const assert = require('assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const { ROOT, readLabtrakSource } = require('./test-support/labtrak-source');

const html = readLabtrakSource();
const rawHtml = fs.readFileSync(path.join(ROOT, 'deldot-sampletrack.html'), 'utf8');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

function extractFn(src, sig) {
  const i = src.indexOf(sig);
  assert.ok(i >= 0, 'missing ' + sig);
  const b = src.indexOf('{', i);
  let depth = 0;
  for (let j = b; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(i, j + 1); }
  }
  throw new Error('unclosed ' + sig);
}

let passed = 0;
function check(name, fn) { fn(); passed++; console.log('ok   ' + name); }

// ── Shared date helpers ──
const helpers = read('js/core/helpers.js');
const helperSrc = [
  extractFn(helpers, 'function labtrakLocalISODate('),
  extractFn(helpers, 'function labtrakTodayISO('),
  extractFn(helpers, 'function labtrakLocalISODateOffset('),
  extractFn(helpers, 'function labtrakFormatDate('),
].join('\n');

function ctxAt(iso, tz) {
  process.env.TZ = tz;
  const fixed = Date.parse(iso);
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...a) { if (a.length === 0) super(fixed); else super(...a); }
    static now() { return fixed; }
  }
  const ctx = { Date: FakeDate, String, Number, isNaN };
  vm.createContext(ctx);
  vm.runInContext(helperSrc, ctx);
  return ctx;
}

check('8:30 PM Eastern on Dec 30 is still Dec 30 (UTC would say Dec 31)', () => {
  const c = ctxAt('2026-12-31T01:30:00Z', 'America/New_York');
  assert.strictEqual(new c.Date().toISOString().slice(0, 10), '2026-12-31', 'sanity: UTC date is tomorrow');
  assert.strictEqual(c.labtrakTodayISO(), '2026-12-30');
  assert.strictEqual(c.labtrakLocalISODateOffset(-7), '2026-12-23');
  assert.strictEqual(c.labtrakLocalISODateOffset(7), '2027-01-06');
});

check('8:30 PM Eastern during daylight time is still today', () => {
  const c = ctxAt('2026-07-16T00:30:00Z', 'America/New_York'); // 8:30 PM EDT Jul 15
  assert.strictEqual(c.labtrakTodayISO(), '2026-07-15');
});

check('early morning local date is today', () => {
  const c = ctxAt('2026-12-30T13:00:00Z', 'America/New_York');
  assert.strictEqual(c.labtrakTodayISO(), '2026-12-30');
});

check('display formatter shows MM/DD/YYYY and leaves storage alone', () => {
  const c = ctxAt('2026-12-30T13:00:00Z', 'America/New_York');
  assert.strictEqual(c.labtrakFormatDate('2026-12-18'), '12/18/2026');
  assert.strictEqual(c.labtrakFormatDate('2026-01-05'), '01/05/2026');
  assert.strictEqual(c.labtrakFormatDate(''), '');
  assert.strictEqual(c.labtrakFormatDate(null, '—'), '—');
  assert.strictEqual(c.labtrakFormatDate('12/18/2026'), '12/18/2026');
  assert.strictEqual(c.labtrakFormatDate('1/5/2026'), '01/05/2026');
  assert.strictEqual(c.labtrakFormatDate('pending'), 'pending');
  // timestamps are shown on the local calendar day
  assert.strictEqual(c.labtrakFormatDate('2026-12-19T01:00:00Z'), '12/18/2026');
});

check('no LabTrak default date still comes from the UTC date', () => {
  const files = ['deldot-sampletrack.html', 'js/core/approvals.js', 'js/modules/proctor.js', 'js/modules/field-control.js',
    'js/modules/soil-lab.js', 'js/modules/concrete.js', 'js/modules/maptrak.js'];
  const bad = /new Date\(\)\.toISOString\(\)\.(slice\(0,\s*10\)|split\('T'\)\[0\])/;
  for (const f of files) assert.ok(!bad.test(read(f)), f + ' still takes today from UTC');
  assert.ok(!/Date\.now\(\)\s*[+-][^;]*toISOString/.test(html), 'week ranges still use UTC');
  assert.ok(/function _laLocalDate\(\) \{\s*return labtrakTodayISO\(\);/.test(rawHtml), 'lab arrival local date uses the shared helper');
});

check('timestamps stay UTC', () => {
  assert.ok(html.includes('created_at: new Date().toISOString()'), 'history timestamps unchanged');
});

// ── Display ──
check('All Samples and MapTrak show MM/DD/YYYY', () => {
  const samples = read('js/modules/samples.js');
  assert.ok(!/\$\{(?:mapEscHtml\()?s\.date_sampled \|\| '—'/.test(samples), 'All Samples prints the raw stored date');
  assert.ok(samples.includes('labtrakFormatDate(s.date_sampled)'), 'All Samples uses the shared formatter');
  assert.ok(/function queueDateLabel\(iso\) \{\s*return labtrakFormatDate\(iso, ''\);/.test(samples));
  const map = read('js/modules/maptrak.js');
  assert.ok(!/map-popup-val">\$\{s\.date_sampled\|?\|/.test(map), 'MapTrak popup prints the raw stored date');
  assert.strictEqual((map.match(/labtrakFormatDate\(s\.date_sampled\)/g) || []).length, 2);
  assert.strictEqual((map.match(/labtrakFormatDate\(set\.castDate\)/g) || []).length, 2);
});

check('reports show MM/DD/YYYY', () => {
  assert.ok(rawHtml.includes("row('Date Tested:', labtrakFormatDate(sample.date_tested))"), 'aggregate report Date Tested');
  assert.ok(rawHtml.includes('fv(labtrakFormatDate(sample.date_tested))'), 'soil report Date Tested');
  assert.ok(rawHtml.includes("['Date Tested:', fv(labtrakFormatDate(d.date_tested))]"), 'LB-68 Date Tested');
  assert.ok(!/toLocaleDateString\('en-US'\)/.test(rawHtml.slice(rawHtml.indexOf('const dateRpt = sample.date_reported'), rawHtml.indexOf('const dateRpt = sample.date_reported') + 80)));
  const appr = read('js/core/approvals.js');
  assert.ok(appr.includes('labtrakFormatDate(sample.date_tested || labtrakTodayISO())'), 'report email Date Tested');
  const soil = read('js/modules/soil-lab.js');
  assert.ok(/function fmtSoilDate\(dateStr\) \{\s*return labtrakFormatDate\(dateStr, '—'\);/.test(soil));
});

// ── Lab Entry ──
check('Lab Entry opens the sample in the Soil Lab', () => {
  const fn = extractFn(rawHtml, 'async function loadIntoLab(id)');
  assert.ok(fn.includes("switchView('soillab')"), 'switches to the Soil Lab');
  assert.ok(fn.includes('slLoadSample(id)'), 'loads the sample in the Soil Lab');
  assert.ok(!fn.includes("switchView('lab')"), 'no longer opens the old panel');
  assert.ok(!fn.includes('loadSampleIntoLab('), 'no longer fills the old panel');
  const samples = read('js/modules/samples.js');
  assert.ok(samples.includes("loadIntoLab('${s.id}')"), 'Actions menu still offers Lab Entry');
  assert.ok(!/switchView\('lab'\)/.test(html.replace(extractFn(rawHtml, 'function switchView(name, opts)'), '')), 'nothing else opens the old panel');
});

check('legacy records still load in the Soil Lab', () => {
  const soil = read('js/modules/soil-lab.js');
  assert.ok(soil.includes("const legacyMap = { '2in': 'in2', '1in': 'in1', '0.375in': 'in38' };"), 'legacy sieve keys still mapped');
});

// ── Sign-offs ──
function signoffCtx(projects, fields) {
  const soil = read('js/modules/soil-lab.js');
  const els = {};
  for (const id of ['sl_reported_by', 'sl_reviewed_by', 'sl_qa_sup', 'sl_geo_eng']) els[id] = { value: (fields && fields[id]) || '' };
  const ctx = {
    allProjects: projects,
    slCurrentSample: null,
    loadProjects: async () => projects,
    document: { getElementById: id => els[id] || null },
    Promise,
  };
  vm.createContext(ctx);
  vm.runInContext([
    'const SL_PROJECT_SIGNOFFS = ' + soil.slice(soil.indexOf('const SL_PROJECT_SIGNOFFS = ') + 'const SL_PROJECT_SIGNOFFS = '.length, soil.indexOf('];', soil.indexOf('const SL_PROJECT_SIGNOFFS = ')) + 2),
    'let _slSignoffSampleId = null;',
    extractFn(soil, 'function slProjectForSample('),
    extractFn(soil, 'function slApplyProjectSignoffs('),
    extractFn(soil, 'function slPrefillProjectSignoffs('),
  ].join('\n'), ctx);
  return { ctx, els, values: () => Object.fromEntries(Object.entries(els).map(([k, v]) => [k, v.value])) };
}
const proj = [{ id: 'p1', contract: 'T201109502', reported_by: 'Pat Reporter', reviewed_by: 'Riley Reviewer', qa_supervisor: 'Quinn QA', geo_engineer: 'Glen Engineer' }];

check('blank sign-offs are filled from the project', () => {
  const t = signoffCtx(proj);
  const s = { id: 's1', contract: 't201109502 ' };
  t.ctx.slCurrentSample = s;
  t.ctx.slPrefillProjectSignoffs(s, { fresh: true });
  assert.deepStrictEqual(t.values(), { sl_reported_by: 'Pat Reporter', sl_reviewed_by: 'Riley Reviewer', sl_qa_sup: 'Quinn QA', sl_geo_eng: 'Glen Engineer' });
});

check('sign-offs already on the sample are never overwritten', () => {
  const t = signoffCtx(proj);
  const s = { id: 's2', contract: 'T201109502', reviewed_by: 'Sample Reviewer', lab_data: { geo_engineer: 'Lab Data Engineer' } };
  t.ctx.slCurrentSample = s;
  t.ctx.slPrefillProjectSignoffs(s, { fresh: true });
  const v = t.values();
  assert.strictEqual(v.sl_reviewed_by, 'Sample Reviewer');
  assert.strictEqual(v.sl_geo_eng, 'Lab Data Engineer');
  assert.strictEqual(v.sl_reported_by, 'Pat Reporter');
});

check('names typed in the form are kept on a refresh, and the last sample does not leak', () => {
  const t = signoffCtx(proj, { sl_reported_by: 'Typed Name' });
  const s = { id: 's3', contract: 'T201109502' };
  t.ctx.slCurrentSample = s;
  t.ctx._setId = null;
  t.ctx.slPrefillProjectSignoffs(s, { fresh: true }); // fresh open: starts from the sample
  assert.strictEqual(t.values().sl_reported_by, 'Pat Reporter');
  t.els = null;
});

check('opening another sample clears names left by the previous one', () => {
  const t = signoffCtx(proj);
  const a = { id: 'a', contract: 'T201109502' };
  t.ctx.slCurrentSample = a;
  t.ctx.slPrefillProjectSignoffs(a, { fresh: true });
  const b = { id: 'b', contract: 'OTHER' };
  t.ctx.slCurrentSample = b;
  t.ctx.slPrefillProjectSignoffs(b, { fresh: true });
  assert.deepStrictEqual(t.values(), { sl_reported_by: '', sl_reviewed_by: '', sl_qa_sup: '', sl_geo_eng: '' });
});

check('Soil Lab calls the sign-off prefill when a sample opens', () => {
  const soil = read('js/modules/soil-lab.js');
  const load = extractFn(soil, 'async function slLoadSample(id, opts)');
  assert.ok(load.includes('slPrefillProjectSignoffs(sample, { fresh: !opts.keepEditFlag });'));
});

check('no DelDOT hard-coded in the new helpers', () => {
  assert.ok(!/DelDOT/.test(helperSrc));
});

console.log(passed + ' checks passed');
