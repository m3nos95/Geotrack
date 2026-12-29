'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { readLabtrakSource } = require('./test-support/labtrak-source');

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

const names = [
  'function roundHalfUp(n, decimals)',
  'function t89MethodBFactor(n)',
  'function atterbergMoistureParts(block)',
  'function atterbergLLMethod(lab)',
  'function atterbergTrialList(block)',
  'function atterbergTrialRow(t, i)',
  'function t89FlowCurveFit(points)',
  'function t89MethodAWarnings(points)',
  'function t89MultipointLL(llBlock)',
  'function t90PlasticTrials(plBlock)',
  'function atterbergCalc(inputs)',
  'function atterbergPercents(lab)',
  'function parseSieveEntry(v)',
  'function soilSieveEntry(sieves, newKey, legacyKey)',
  'function sieveReportPrecision(key)',
  'function reportPctPass(pct, key)',
  'function aggStatusFromSpec(pctPassReported, specMin, specMax)',
  'function resolveAggTypeSpec(aggType, snapshot)',
  'function aggCalcVerdict(calc)',
  'function borrowTypeVerdict(type)',
  'function formatBorrowSpecDisplay(c)',
  'function labSpecClone(obj)',
  'function getSoilSieveNest(nestId)',
  'function isNoWashSplitNest(nestId, labData)',
  'function resolveSieveNestId(nestId, labData)',
  'function aashto(p200, p10, p40, ll, pi)',
  'function calculateSieve(d, nestId, atterberg)',
  'function calculateSieveNoWashSplit(d, atterberg)',
  'function buildBorrowMetrics(calc, llVal, piVal, snapshot)',
  'function isAtterbergBorrowMetric(m)',
  'function borrowCriterionHasLimits(c)',
  'function borrowSpecRequiresAtterberg(def)',
  'function evalBorrowCriterion(c, metrics)',
  'function scoreBorrow(calc, llVal, piVal, snapshot, at)',
  'function withTypeCAtterberg(specs)',
  'function calculateAggregate(sieveData, aggType, snapshot)',
  'function parseBorrowTypes(materialType)',
  'function autoConforms(materialType, borrowScoreTypes)',
  'function borrowIncompleteWhy(letter, type)',
  'function reportBlankIfNotTested(v)',
  'function reportCell(v, suffix)',
];

const prelude = [
  extractConstObj(html, 'T89_METHOD_B_FACTORS'),
  extractConstObj(html, 'aggTypes').replace('const aggTypes', 'const DEFAULT_AGG_TYPES'), // step 10: table lives in config/tenant.js
  extractConstObj(html, 'SIEVE_LABELS'),
  extractConstObj(html, 'soilBorrowSpecs').replace('const soilBorrowSpecs', 'const DEFAULT_SOIL_BORROW_SPECS'), // step 10: table lives in config/tenant.js
  extractConstObj(html, 'soilSieveNests').replace('const soilSieveNests', 'const DEFAULT_SOIL_SIEVE_NESTS'), // step 10: table lives in config/tenant.js
  'let AGG_TYPES = JSON.parse(JSON.stringify(DEFAULT_AGG_TYPES));',
  'let SOIL_BORROW_SPECS = JSON.parse(JSON.stringify(DEFAULT_SOIL_BORROW_SPECS));',
  'let SOIL_SIEVE_NESTS = JSON.parse(JSON.stringify(DEFAULT_SOIL_SIEVE_NESTS));',
  'let slCurrentSample = null;',
  names.map(n => extractFn(html, n)).join('\n'),
].join('\n');

const ctx = {};
vm.createContext(ctx);
vm.runInContext(prelude + '\n' + names.map(n => {
  const fn = n.replace(/^function\s+/, '').replace(/\(.*$/, '');
  return 'this.' + fn + ' = ' + fn + ';';
}).join('\n') + `
this.DEFAULT_AGG_TYPES = DEFAULT_AGG_TYPES;
this.SIEVE_LABELS = SIEVE_LABELS;
this.AGG_TYPES = AGG_TYPES;
this.SOIL_BORROW_SPECS = SOIL_BORROW_SPECS;
`, ctx);

function host(v) {
  return JSON.parse(JSON.stringify(v));
}

// ── aashto ─────────────────────────────────────────────────────
assert.strictEqual(ctx.aashto(10, 40, 25, 20, 4), 'A-1-a');
assert.strictEqual(ctx.aashto(20, 80, 40, 20, 4), 'A-1-b');
assert.strictEqual(ctx.aashto(30, 90, 60, 30, 8), 'A-2-4');
assert.strictEqual(ctx.aashto(30, 90, 60, 30, 12).indexOf('A-2-6'), 0);
assert.strictEqual(ctx.aashto(8, 90, 80, 0, 0), 'A-3');
assert.strictEqual(ctx.aashto(36, 100, 90, 40, 4), 'A-4');
assert.ok(ctx.aashto(50, 100, 90, 40, 10).indexOf('A-4') === 0);
assert.strictEqual(ctx.aashto(50, 100, 90, 40, 10), 'A-4(3)');
assert.ok(ctx.aashto(50, 100, 90, 35, 16).indexOf('A-6') === 0);
assert.ok(ctx.aashto(50, 100, 90, 50, 18).indexOf('A-7-5') === 0);
assert.ok(ctx.aashto(50, 100, 90, 50, 25).indexOf('A-7-6') === 0);

// ── calculateSieve two-split hand case (#40 47.9, #200 21.2) ──
const hand = ctx.calculateSieve({
  total_sample_wt: 1000,
  wash_sample_wt: 500,
  sieves: {
    '2in': 0, '1in': 50, '0.375in': 120, 'no4': 180, 'no10': 270,
    'no40': 171.91780821917808,
    'no200': 354.7945205479452,
  },
  liquid_limit: { wt_wet_soil_bottle: 30.68, wt_dry_bottle: 27.42, wt_bottle: 20.11, blows: 25 },
  plastic_limit: { wt_wet_soil_bottle: 30.00, wt_dry_bottle: 29.01, wt_bottle: 20.10 },
});
assert.ok(hand);
assert.strictEqual(parseFloat(hand.results.no40.pctPass).toFixed(1), '47.9');
assert.strictEqual(parseFloat(hand.results.no200.pctPass).toFixed(1), '21.2');
assert.ok(hand.classification && hand.classification.indexOf('A-') === 0);

const noAtterberg = ctx.calculateSieve({
  total_sample_wt: 1000,
  wash_sample_wt: 500,
  sieves: {
    '2in': 0, '1in': 50, '0.375in': 120, 'no4': 180, 'no10': 270,
    'no40': 171.91780821917808,
    'no200': 354.7945205479452,
  },
});
assert.ok(noAtterberg.classification && noAtterberg.classification.indexOf('A-') === 0, 'AASHTO still classifies with no LL/PL');
assert.ok(ctx.aashto(21.2, 73, 47.9, null, null).indexOf('A-') === 0);
assert.ok(ctx.aashto(55, 100, 90, null, null).indexOf('A-4') === 0);

// ── calculateAggregate ─────────────────────────────────────────
const pass67 = ctx.calculateAggregate({
  pan_weight: 1000,
  '1in': 0, '0.75in': 50, '0.375in': 600, 'no4': 960, 'no8': 980, 'no200': 995,
}, '67');
assert.strictEqual(pass67.verdict, 'yes');
assert.strictEqual(pass67.allPass, true);

const fail67 = ctx.calculateAggregate({
  pan_weight: 1000,
  '1in': 0, '0.75in': 50, '0.375in': 900, 'no4': 960, 'no8': 980, 'no200': 995,
}, '67');
assert.strictEqual(fail67.verdict, 'no');

const blankNt = ctx.calculateAggregate({
  pan_weight: 1000,
  '1in': 0, '0.75in': 50, 'no4': 960, 'no8': 980, 'no200': 995,
}, '67');
const blankRow = blankNt.results.find(r => r.key === '0.375in');
assert.strictEqual(blankRow.status, 'NT');
assert.strictEqual(blankNt.verdict, 'pending');

const nonMono = ctx.calculateAggregate({
  pan_weight: 1000,
  '1in': 100, '0.75in': 50, '0.375in': 600, 'no4': 960, 'no8': 980, 'no200': 995,
}, '67');
assert.ok(nonMono.blockingErrors.length, 'non-monotonic flagged');

const overTotal = ctx.calculateAggregate({
  pan_weight: 100,
  '1in': 0, '0.75in': 50, '0.375in': 80, 'no4': 90, 'no8': 95, 'no200': 150,
}, '67');
assert.ok(overTotal.blockingErrors.some(m => /exceeds total/i.test(m)));

const no200row = pass67.results.find(r => r.key === 'no200');
assert.ok(no200row.pctPass.indexOf('.') >= 0, '#200 reported to 0.1%');
assert.strictEqual(no200row.pctPass, '0.5');

// ── atterbergCalc ──────────────────────────────────────────────
function llInputs(rawPct, n, plPct, np) {
  // Choose bottle weights so water/dry = rawPct. dry=10, water = rawPct/10, wet = dryB + water, dryB = tare+10, tare=20
  const tare = 20, dry = 10, dryB = tare + dry, water = rawPct / 10, wet = dryB + water;
  const plTare = 20, plDry = 10, plDryB = plTare + plDry, plWater = (plPct == null ? null : plPct / 10);
  return {
    liquid_limit: { wt_wet_soil_bottle: wet, wt_dry_bottle: dryB, wt_bottle: tare, blows: n },
    plastic_limit: plPct == null
      ? { non_plastic: !!np }
      : { wt_wet_soil_bottle: plDryB + plWater, wt_dry_bottle: plDryB, wt_bottle: plTare, non_plastic: !!np },
  };
}

const invalidN = ctx.atterbergCalc(llInputs(40, 18, 20));
assert.strictEqual(invalidN.llValid, false);
assert.ok(/RETEST/.test(invalidN.llDisplay));

const n25 = ctx.atterbergCalc(llInputs(44.60, 25, 20));
assert.strictEqual(n25.llValid, true);
assert.strictEqual(n25.ll, 45); // N=25 factor 1.000, 44.60 rounds half up to 45

const n22 = ctx.atterbergCalc(llInputs(44.60, 22, 20));
assert.strictEqual(n22.llValid, true);
assert.strictEqual(n22.ll, 44); // 44.60 × 0.985 = 43.931 → 44 (prompt "gives 45" is the N=25 rounding)

const npCase = ctx.atterbergCalc(llInputs(30, 25, 35));
assert.strictEqual(npCase.plDisplay, 'NP');
assert.strictEqual(npCase.piDisplay, 'NP');
assert.ok(npCase.pi == null || npCase.pi >= 0);

const ntPl = ctx.atterbergCalc(llInputs(40, 25, null));
assert.strictEqual(ntPl.plDisplay, 'NT');
assert.strictEqual(ntPl.piDisplay, 'NT');

assert.strictEqual(ctx.roundHalfUp(44.5, 0), 45);
assert.strictEqual(ctx.roundHalfUp(44.4, 0), 44);

const missingN = ctx.atterbergCalc({
  liquid_limit: { wt_wet_soil_bottle: 30, wt_dry_bottle: 27, wt_bottle: 20 },
  plastic_limit: { wt_wet_soil_bottle: 30, wt_dry_bottle: 29, wt_bottle: 20 },
});
assert.strictEqual(missingN.llDisplay, 'N not recorded');
assert.strictEqual(missingN.llValid, false);

// ── scoreBorrow / autoConforms: NT never passes ────────────────
const ntCalc = ctx.calculateSieve({
  total_sample_wt: 1000,
  wash_sample_wt: 200,
  sieves: { '2in': 0, '1in': 10, '0.375in': 20, 'no4': 30, 'no10': 40, 'no40': 10, 'no200': 20 },
});
const scored = ctx.scoreBorrow(ntCalc, null, null);
assert.ok(!scored.A.passes, 'Type A still fails when #200 is out of spec even if Atterberg is NA');
assert.ok(scored.A.criteria.filter(c => c.name === 'Liquid Limit' || c.name === 'Plast. Index').every(c => c.chk === 'NA'));
assert.ok(scored.F.passes, 'Type F: blank LL/PI is NA; remaining criteria are fixed PASS');
assert.ok(!scored.F.incomplete);

const cSievePass = ctx.calculateSieve({
  total_sample_wt: 1000,
  wash_sample_wt: 500,
  sieves: {
    '2in': 0, '1in': 50, '0.375in': 120, 'no4': 180, 'no10': 270,
    'no40': 171.91780821917808,
    'no200': 354.7945205479452,
    '2.5in': 0,
  },
});
const cScored = ctx.scoreBorrow(cSievePass, null, null);
// Untested LL/PI is NA on every borrow type, Type C included: the sieves decide.
assert.ok(cScored.C.passes && !cScored.C.incomplete, 'Type C: sieve meets and untested LL/PI is NA');
assert.ok(cScored.C.criteria.filter(c => c.name === 'Liquid Limit' || c.name === 'Plast. Index').every(c => c.chk === 'NA'));
const cScoredAt = ctx.scoreBorrow(cSievePass, 25, 4, null, { llValid: true, ll: 25, pi: 4, piDisplay: '4' });
assert.ok(cScoredAt.C.passes, 'Type C: sieve meets and LL 25 / PI 4 meet');
assert.ok(cScored.A.passes, 'Type A: sieve meets (#200 and 2.5") and blank LL/PL is NA, not incomplete');
assert.ok(!cScored.A.incomplete);
assert.ok(!cScored.A.fails);
assert.ok(cScored.A.criteria.every(c => c.chk === 'PASS' || c.chk === 'NA'));
assert.ok(!cScored.A.criteria.some(c => c.chk === 'NT'));
const cMat = ctx.autoConforms('Borrow C', cScored);
assert.strictEqual(cMat.conforms, 'yes');
const aMat = ctx.autoConforms('Type A', cScored);
assert.strictEqual(aMat.conforms, 'yes');

const pendingMat = ctx.autoConforms('Subgrade', scored);
assert.strictEqual(pendingMat.conforms, 'pending');
const unknown = ctx.autoConforms('Common Borrow', scored);
assert.strictEqual(unknown.conforms, 'pending');
const fineAggMat = ctx.autoConforms('Fine aggregate', scored);
assert.strictEqual(fineAggMat.conforms, 'pending');

// ── Borrow judgment uses the TESTED type only ──────────────────
// Sample tested as 209C: #10 only plus #40/#200, coarse sieves left blank.
const blankCoarse = ctx.calculateSieve({
  total_sample_wt: 1000,
  wash_sample_wt: 500,
  sieves: { 'no10': 75, 'no40': 200, 'no200': 380 },
});
const blankScored = ctx.scoreBorrow(blankCoarse, 25, 4, null, { llValid: true, ll: 25, pi: 4, piDisplay: '4' });
// Floor from #10 (92.5% passing) already satisfies 1" 85-100: C passes, no longer incomplete.
assert.ok(blankScored.C.passes, 'Type C passes: blank 1" has a floor of 92.5% from #10');
assert.ok(!blankScored.C.incomplete);
assert.ok(blankScored.A.incomplete, 'Type A still needs 2.5" (floor 92.5 < 95)');
assert.ok(blankScored.B.fails, 'Type B fails #200');
assert.ok(blankScored.D.passes && blankScored.F.passes);
const cTested = ctx.autoConforms('209C', blankScored);
assert.strictEqual(cTested.conforms, 'yes', 'tested C passes -> meets, even though A is incomplete and B fails');
assert.deepStrictEqual(host(cTested.required), ['C']);
// Floor can only prove a pass when it clears the minimum. 1" min 85 vs #10 passing 80 stays NT.
const lowFloor = ctx.calculateSieve({ total_sample_wt: 1000, wash_sample_wt: 500, sieves: { 'no10': 200, 'no40': 300, 'no200': 400 } });
const lowScored = ctx.scoreBorrow(lowFloor, 25, 4, null, { llValid: true, ll: 25, pi: 4, piDisplay: '4' });
assert.ok(lowScored.C.incomplete && !lowScored.C.passes, 'floor 80% < 85% min: cannot prove C');
assert.ok(lowScored.D.passes, 'D passes but must not decide a sample tested as C');
const cNotJudged = ctx.autoConforms('209C', lowScored);
assert.strictEqual(cNotJudged.conforms, 'pending', 'tested C incomplete -> not judged even though D/F pass');
assert.ok(/Type C needs % Pass 1"/.test(cNotJudged.reason), cNotJudged.reason);
// A floor above the max fails (cannot happen for max 100, but must hold for 0-max criteria)
assert.strictEqual(ctx.evalBorrowCriterion({ name: 'x', metric: 'pass200', min: 0, max: 4 }, { pass200: null, pass200_floor: 10 }), 'FAIL');
// Tested type fails -> does not meet, regardless of other types passing
const failC = ctx.scoreBorrow(ctx.calculateSieve({ total_sample_wt: 1000, wash_sample_wt: 500, sieves: { '2in': 0, '1in': 0, '0.375in': 10, 'no4': 40, 'no10': 75, 'no40': 200, 'no200': 210 } }), 25, 4, null, { llValid: true, ll: 25, pi: 4, piDisplay: '4' });
assert.ok(failC.C.fails, 'tested C with #200 over 25% fails');
assert.strictEqual(ctx.autoConforms('209C', failC).conforms, 'no');
assert.ok(failC.F.passes, 'F passes but cannot rescue a sample tested as C');
// Tested type with no criteria at all -> not judged with an admin message
const emptyC = JSON.parse(JSON.stringify(blankScored)); emptyC.C = { criteria: [], passes: false, incomplete: true, fails: false };
const noCrit = ctx.autoConforms('209C', emptyC);
assert.strictEqual(noCrit.conforms, 'pending');
assert.ok(/no criteria set/.test(noCrit.reason), noCrit.reason);
const missingKey = ctx.autoConforms('209C', { D: blankScored.D });
assert.strictEqual(missingKey.conforms, 'pending');
assert.ok(/no criteria set/.test(missingKey.reason));
// Passes none of the tested types -> does not meet; two tested types need both to pass
assert.strictEqual(ctx.autoConforms('Type B', blankScored).conforms, 'no');
assert.strictEqual(ctx.autoConforms('Type C, B', blankScored).conforms, 'no');
assert.strictEqual(ctx.autoConforms('Type C, D', blankScored).conforms, 'yes');
// Nothing evaluable / not a borrow type -> not judged
assert.strictEqual(ctx.autoConforms('Fine aggregate', blankScored).conforms, 'pending');
assert.strictEqual(ctx.autoConforms('209C', {}).conforms, 'pending');

// ── 0.0 retained is a real entry: 1" = 0.0 -> 100% passing ─────
const AT = { llValid: true, ll: 25, pi: 4, piDisplay: '4' };
const zero1 = ctx.calculateSieve({ total_sample_wt: 1000, wash_sample_wt: 500, sieves: { '1in': '0.0', 'no10': 75, 'no40': 200, 'no200': 441 } });
assert.strictEqual(zero1.results.in1.pctPass, '100.0', '1" = 0.0 retained -> 100% passing');
assert.strictEqual(zero1.results.in1.cum, '0.0');
assert.strictEqual(zero1.results.in1.ret, '0.0', 'blank 2" held nothing, so 1" individual retained is 0.0');
assert.strictEqual(zero1.results.in1.entered, true);
assert.strictEqual(ctx.parseSieveEntry(0), 0);
assert.strictEqual(ctx.parseSieveEntry('0.0'), 0);
assert.strictEqual(ctx.soilSieveEntry({ '1in': 0 }, '1in', 'in1'), 0);
assert.strictEqual(ctx.soilSieveEntry({ in1: 0 }, '1in', 'in1'), 0);
const zeroScored = ctx.scoreBorrow(zero1, 25, 4, null, AT);
assert.strictEqual(zeroScored.C.criteria.find(c => c.name === '% Pass 1"').chk, 'PASS');
assert.strictEqual(zeroScored.C.criteria.find(c => c.name === '% Pass 1"').result, 100);
const zeroJudged = ctx.autoConforms('209C', zeroScored);
assert.strictEqual(zeroJudged.conforms, 'yes');
assert.strictEqual(zeroJudged.reason, 'Approved for Type C');
assert.strictEqual(ctx.calculateSieve({ total_sample_wt: 1000, wash_sample_wt: 500, sieves: { '1in': 0, 'no10': 75, 'no40': 200, 'no200': 441 } }).results.in1.pctPass, '100.0');
const gap = ctx.calculateSieve({ total_sample_wt: 1000, wash_sample_wt: 500, sieves: { '1in': 0, 'no4': 100, 'no10': 150 } });
assert.strictEqual(gap.results.no4.ret, '100.0');
assert.strictEqual(gap.results.no10.ret, '50.0');

// ── Atterberg on every borrow type: checked only when tested; NP passes; untested = NA ──
const cOf = (ll, pi, at) => ctx.scoreBorrow(zero1, ll, pi, null, at);
assert.ok(cOf(40, 8, AT).C.passes, 'LL 40 / PI 8 are within limits');
assert.ok(cOf(41, 4, AT).C.fails, 'LL 41 fails C');
assert.ok(cOf(25, 9, AT).C.fails, 'PI 9 fails C');
assert.strictEqual(ctx.autoConforms('209C', cOf(41, 4, AT)).conforms, 'no');
const npAtC = ctx.atterbergCalc({ plastic_limit: { non_plastic: true } });
assert.ok(cOf(null, null, npAtC).C.passes, 'NP: PI passes and LL not run on NP soil passes');
assert.ok(cOf(35, null, npAtC).C.passes, 'NP with LL run: LL judged, PI passes');
assert.ok(cOf(45, null, npAtC).C.fails, 'NP does not excuse LL 45');
const untestedC = cOf(null, null, ctx.atterbergCalc({}));
// Aaron's sample: 209C, LL/PI not tested (NT), sieves meet -> Approved for Type C.
assert.ok(untestedC.C.passes && !untestedC.C.incomplete, 'untested LL/PI is NA for C');
assert.strictEqual(ctx.autoConforms('209C', untestedC).conforms, 'yes');
assert.strictEqual(ctx.autoConforms('209C', untestedC).reason, 'Approved for Type C');
// Type A (LL <= 40, PI <= 8): untested passes on sieves; tested failure fails.
assert.ok(untestedC.A.passes && !untestedC.A.incomplete, 'Type A: untested LL/PI, sieves meet -> passes');
assert.strictEqual(ctx.autoConforms('209A', untestedC).conforms, 'yes');
const aFailPi = cOf(25, 9, AT);
assert.ok(aFailPi.A.fails, 'Type A: tested PI 9 > 8 fails');
assert.strictEqual(ctx.autoConforms('209A', aFailPi).conforms, 'no');
const aFailLl = cOf(45, 4, AT);
assert.ok(aFailLl.A.fails, 'Type A: tested LL 45 > 40 fails');
assert.ok(cOf(null, null, npAtC).A.passes, 'Type A: NP passes');
// Type F (LL <= 40, PI <= 15) unchanged: untested NA, tested PI 16 fails
assert.ok(untestedC.F.passes);
assert.ok(cOf(25, 16, AT).F.fails, 'Type F: tested PI 16 > 15 fails');
assert.ok(untestedC.A.criteria.filter(c => c.name === 'Liquid Limit').every(c => c.chk === 'NA'));
const oldSnap = { borrow_types: { C: { label: 'Type C', criteria: [
  { name: '% Pass #200', metric: 'pass200', min: null, max: 25 },
  { name: '% Pass 1"', metric: 'pass1in', min: 85, max: 100 } ] } } };
const snapScored = ctx.scoreBorrow(zero1, null, null, oldSnap, ctx.atterbergCalc({}));
assert.deepStrictEqual(host(snapScored.C.criteria.map(c => c.name)), ['% Pass #200', '% Pass 1"', 'Liquid Limit', 'Plast. Index']);
assert.ok(snapScored.C.passes, 'old snapshot: untested LL/PI is NA, sieves decide');
assert.ok(ctx.scoreBorrow(zero1, 45, 4, oldSnap, AT).C.fails, 'old snapshot: tested LL 45 fails C');
assert.strictEqual(oldSnap.borrow_types.C.criteria.length, 2, 'snapshot object itself is not mutated');
assert.ok(ctx.SOIL_BORROW_SPECS.C.criteria.some(c => c.metric === 'pi' && c.max === 8));
assert.ok(ctx.SOIL_BORROW_SPECS.C.criteria.some(c => c.metric === 'll' && c.max === 40));

// ── Printed report: real zeros print, missing stays blank ──────
assert.strictEqual(ctx.reportCell('0.0'), '0.0');
assert.strictEqual(ctx.reportCell(0), '0');
assert.strictEqual(ctx.reportCell('0.0', '%'), '0.0%');
assert.strictEqual(ctx.reportCell(''), '');
assert.strictEqual(ctx.reportCell(null), '');
assert.strictEqual(ctx.reportCell(undefined), '');

// ── Printed report blanks limits that were not run ─────────────
const blank = ctx.reportBlankIfNotTested;
['NT', 'NV', '—', '-', '', null, undefined, '  NT '].forEach(v => assert.strictEqual(blank(v), '', String(v)));
assert.strictEqual(blank('NP'), 'NP', 'NP is a real non-plastic result');
assert.strictEqual(blank('23'), '23');
assert.strictEqual(blank('RETEST (N must be 20–30)'), 'RETEST (N must be 20–30)');
assert.strictEqual(blank('N not recorded'), 'N not recorded');
const noAt = ctx.atterbergCalc({});
assert.strictEqual(noAt.plDisplay, 'NT', 'lab screens still say NT');
assert.strictEqual(blank(noAt.plDisplay), '');
assert.strictEqual(blank(noAt.piDisplay), '');
assert.strictEqual(blank(noAt.llDisplay), '');
const npAt = ctx.atterbergCalc({ plastic_limit: { non_plastic: true } });
assert.strictEqual(blank(npAt.piDisplay), 'NP');

// ── parseBorrowTypes ───────────────────────────────────────────
assert.deepStrictEqual(host(ctx.parseBorrowTypes('Subgrade')), []);
assert.deepStrictEqual(host(ctx.parseBorrowTypes('Common Borrow')), []);
assert.deepStrictEqual(host(ctx.parseBorrowTypes('Fine aggregate')), []);
assert.deepStrictEqual(host(ctx.parseBorrowTypes('Select Borrow Type B')), ['B']);
assert.deepStrictEqual(host(ctx.parseBorrowTypes('Type A, B')).sort(), ['A', 'B']);
assert.deepStrictEqual(host(ctx.parseBorrowTypes('B')), ['B']);
assert.deepStrictEqual(host(ctx.parseBorrowTypes('Borrow C')), ['C']);
assert.deepStrictEqual(host(ctx.parseBorrowTypes('209C')), ['C']);
assert.deepStrictEqual(host(ctx.parseBorrowTypes('1001-C')), ['C']);

// ── DEFAULT_AGG_TYPES #1 #2 #67 ────────────────────────────────
const one = host(ctx.DEFAULT_AGG_TYPES['1']);
assert.deepStrictEqual(one.sieves, ['4in', '3.5in', '2.5in', '1.5in', '0.75in']);
assert.deepStrictEqual(one.specs['4in'], [100, 100]);
assert.deepStrictEqual(one.specs['3.5in'], [90, 100]);
assert.deepStrictEqual(one.specs['2.5in'], [25, 60]);
assert.deepStrictEqual(one.specs['1.5in'], [0, 15]);
assert.deepStrictEqual(one.specs['0.75in'], [0, 5]);

const two = host(ctx.DEFAULT_AGG_TYPES['2']);
assert.deepStrictEqual(two.sieves, ['3in', '2.5in', '2in', '1.5in', '0.75in']);
assert.deepStrictEqual(two.specs['3in'], [100, 100]);
assert.deepStrictEqual(two.specs['2.5in'], [90, 100]);
assert.deepStrictEqual(two.specs['2in'], [35, 70]);
assert.deepStrictEqual(two.specs['1.5in'], [0, 15]);
assert.deepStrictEqual(two.specs['0.75in'], [0, 5]);

const s67 = host(ctx.DEFAULT_AGG_TYPES['67']);
assert.deepStrictEqual(s67.sieves, ['1in', '0.75in', '0.375in', 'no4', 'no8', 'no200']);
assert.deepStrictEqual(s67.specs['1in'], [100, 100]);
assert.deepStrictEqual(s67.specs['0.75in'], [90, 100]);
assert.deepStrictEqual(s67.specs['0.375in'], [20, 55]);
assert.deepStrictEqual(s67.specs['no4'], [0, 10]);
assert.deepStrictEqual(s67.specs['no8'], [0, 5]);
assert.deepStrictEqual(s67.specs['no200'], [0, 2]);

const fine = ctx.DEFAULT_AGG_TYPES.fine;
assert.ok(fine);
assert.ok(/fine aggregate/i.test(fine.label));
assert.deepStrictEqual(host(fine.sieves), ['0.375in', 'no4', 'no8', 'no16', 'no30', 'no50', 'no100', 'no200']);
assert.ok(!fine.specs || !Object.keys(fine.specs).length);
assert.ok(ctx.SIEVE_LABELS.no30 && ctx.SIEVE_LABELS.no50 && ctx.SIEVE_LABELS['3in']);

const fineCalc = ctx.calculateAggregate({
  wash_before: 500,
  wash_after: 480,
  pan_weight: 500,
  pan: 20,
  '0.375in': 0, no4: 10, no8: 80, no16: 180, no30: 280, no50: 360, no100: 420, no200: 450,
}, 'fine');
assert.ok(fineCalc.isFine);
assert.ok(fineCalc.fm != null);
assert.strictEqual(fineCalc.verdict, 'pending');
assert.strictEqual(fineCalc.washPct, 4.0);

console.log('soil-aggregate-calc.test.js: aashto, sieve, aggregate, atterberg, borrow, parse, #1/#2/#67');
