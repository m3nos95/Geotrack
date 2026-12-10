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
  'function scoreBorrow(calc, llVal, piVal, snapshot)',
  'function calculateAggregate(sieveData, aggType, snapshot)',
  'function parseBorrowTypes(materialType)',
  'function autoConforms(materialType, borrowScoreTypes)',
];

const prelude = [
  extractConstObj(html, 'T89_METHOD_B_FACTORS'),
  extractConstObj(html, 'DEFAULT_AGG_TYPES'),
  extractConstObj(html, 'SIEVE_LABELS'),
  extractConstObj(html, 'DEFAULT_SOIL_BORROW_SPECS'),
  extractConstObj(html, 'DEFAULT_SOIL_SIEVE_NESTS'),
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
assert.ok(cScored.C.passes, 'Type C: sieve meets and blank LL/PL is NA');
assert.ok(!cScored.C.incomplete);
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
