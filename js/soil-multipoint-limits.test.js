'use strict';
// Multipoint Atterberg limits: T 89 Method A flow curve, T 90 trial average, legacy one-point unchanged.
const assert = require('assert');
const vm = require('vm');
const { readLabtrakSource } = require('./test-support/labtrak-source');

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
  'function reportBlankIfNotTested(v)',
  'function r18Esc(value)',
  'function atterbergTrialsReportHtml(labData, at)',
];
const ctx = {};
vm.createContext(ctx);
vm.runInContext(extractConstObj(html, 'T89_METHOD_B_FACTORS') + '\n' + names.map(n => extractFn(html, n)).join('\n') + '\n' +
  names.map(n => { const f = n.replace(/^function\s+/, '').replace(/\(.*$/, ''); return 'this.' + f + ' = ' + f + ';'; }).join('\n'), ctx);

// Bottle weights for a target moisture %: tare 20, dry soil 10 → dry+bottle 30, wet+bottle = 30 + moisture/10.
function trial(n, moisture, bottle) {
  const t = { bottle_no: bottle || null, wt_wet_soil_bottle: 30 + moisture / 10, wt_dry_bottle: 30, wt_bottle: 20 };
  if (n != null) t.blows = n;
  return t;
}
const plain = (v) => JSON.parse(JSON.stringify(v));

// ── Worked example: moisture = 50 − 10·log10(N) → LL at 25 blows = 36.0206 → 36 ──
const w = (n) => 50 - 10 * Math.log10(n);
const example = {
  liquid_limit: { method: 'A', trials: [trial(32, w(32), 'A1'), trial(25, w(25), 'A2'), trial(18, w(18), 'A3')] },
  plastic_limit: { trials: [trial(null, 18.2, 'P1'), trial(null, 18.6, 'P2')], wt_wet_soil_bottle: 31.82, wt_dry_bottle: 30, wt_bottle: 20 },
};
const ex = ctx.atterbergCalc(example);
assert.strictEqual(ex.llMethod, 'A');
assert.ok(Math.abs(ex.llRaw - 36.020599913279625) < 1e-9, 'flow curve moisture at 25 blows, got ' + ex.llRaw);
assert.strictEqual(ex.ll, 36, 'LL rounded to nearest whole number');
assert.strictEqual(ex.llDisplay, '36');
assert.strictEqual(ex.llValid, true);
assert.ok(Math.abs(ex.flowIndex - 10) < 1e-9, 'flow index = 10, got ' + ex.flowIndex);
assert.deepStrictEqual(plain(ex.llWarnings), [], '32 / 25 / 18 blows meet the Method A ranges');
assert.strictEqual(ex.llTrials.length, 3);
assert.ok(Math.abs(ex.llTrials[0].moisture - w(32)) < 1e-9);

// ── Second example, not on a perfect line: least squares ──
// N 30 → 31.0%, N 24 → 33.4%, N 17 → 36.1%
const ex2 = ctx.atterbergCalc({
  liquid_limit: { method: 'A', trials: [trial(30, 31.0), trial(24, 33.4), trial(17, 36.1)] },
  plastic_limit: {},
});
{
  const xs = [30, 24, 17].map(Math.log10), ys = [31.0, 33.4, 36.1];
  const mx = xs.reduce((a, b) => a + b) / 3, my = ys.reduce((a, b) => a + b) / 3;
  let sxx = 0, sxy = 0;
  xs.forEach((x, i) => { sxx += (x - mx) ** 2; sxy += (x - mx) * (ys[i] - my); });
  const slope = sxy / sxx;
  const expected = (my - slope * mx) + slope * Math.log10(25);
  assert.ok(Math.abs(ex2.llRaw - expected) < 1e-9);
  assert.strictEqual(ex2.ll, Math.floor(expected + 0.5));
  console.log('example 2: LL raw', ex2.llRaw.toFixed(3), '→', ex2.ll, 'flow index', ex2.flowIndex.toFixed(2));
}

// ── Four trials also fit ──
const ex4 = ctx.atterbergCalc({ liquid_limit: { method: 'multipoint', trials: [trial(34, w(34)), trial(28, w(28)), trial(22, w(22)), trial(16, w(16))] } });
assert.strictEqual(ex4.ll, 36);

// ── Fewer than 3 usable trials: no LL yet ──
const two = ctx.atterbergCalc({ liquid_limit: { method: 'A', trials: [trial(30, 31), trial(20, 35)] } });
assert.strictEqual(two.llValid, false);
assert.strictEqual(two.llDisplay, 'Need 3 trials (Method A)');

// ── Method A blow-range warnings ──
const bad = ctx.atterbergCalc({ liquid_limit: { method: 'A', trials: [trial(38, 30), trial(36, 31), trial(33, 32)] } });
assert.ok(bad.llWarnings.some(x => /outside 15–35/.test(x)), 'warns on blows outside 15-35');
assert.ok(bad.llWarnings.some(x => /20-30, and 15-25|15-25/.test(x)), 'warns on missing shock ranges');
assert.ok(bad.llWarnings.some(x => /at least 10 shocks/.test(x)), 'warns when span is under 10 shocks');
assert.strictEqual(bad.llValid, true, 'warnings do not block the calculation');

// ── T 90: average of trials, nearest whole number ──
assert.strictEqual(ex.pl, 18, 'average of 18.2 and 18.6 = 18.4 → 18');
assert.strictEqual(ex.pi, 36 - 18);
const plHalf = ctx.atterbergCalc({ plastic_limit: { trials: [trial(null, 20.4), trial(null, 20.6)] } });
assert.strictEqual(plHalf.pl, 21, '20.5 rounds half up to 21');
const plThree = ctx.atterbergCalc({ plastic_limit: { trials: [trial(null, 15.1), trial(null, 15.6), trial(null, 15.4)] } });
assert.strictEqual(plThree.pl, 15, 'three-trial average 15.37 → 15');
const plSpread = ctx.atterbergCalc({ plastic_limit: { trials: [trial(null, 15), trial(null, 18)] } });
assert.ok(plSpread.plWarnings.length === 1, 'warns when PL trials differ by more than 2%');

// ── NP ──
const np = ctx.atterbergCalc({ liquid_limit: example.liquid_limit, plastic_limit: { non_plastic: true, trials: [trial(null, 18.2), trial(null, 18.6)] } });
assert.strictEqual(np.plDisplay, 'NP');
assert.strictEqual(np.piDisplay, 'NP');
assert.strictEqual(np.ll, 36);
const plOverLl = ctx.atterbergCalc({ liquid_limit: example.liquid_limit, plastic_limit: { trials: [trial(null, 37), trial(null, 38)] } });
assert.strictEqual(plOverLl.piDisplay, 'NP', 'PL ≥ LL reports NP');

// ── Legacy one-point record loads and calculates exactly as before ──
const legacy = {
  liquid_limit: { bottle_no: 'B', wt_wet_soil_bottle: 30.68, wt_dry_bottle: 27.42, wt_bottle: 20.11, blows: 24 },
  plastic_limit: { bottle_no: 'C', wt_wet_soil_bottle: 30.00, wt_dry_bottle: 29.01, wt_bottle: 20.10 },
};
const lg = ctx.atterbergCalc(legacy);
assert.ok(lg.llMethod == null || lg.llMethod === 'B');
assert.strictEqual(lg.ll, 44, 'legacy one-point LL unchanged (44.6% × 0.995 → 44)');
assert.strictEqual(lg.pl, 11);
assert.strictEqual(lg.pi, 33);
assert.ok(lg.llTrials == null);
assert.ok(lg.flowIndex == null);
assert.strictEqual(ctx.atterbergTrialsReportHtml(legacy, lg), '', 'legacy report gets no trials block');
const legacyNoBlows = ctx.atterbergCalc({ liquid_limit: { wt_wet_soil_bottle: 30, wt_dry_bottle: 27, wt_bottle: 20 } });
assert.strictEqual(legacyNoBlows.llDisplay, 'N not recorded');
const legacyRetest = ctx.atterbergCalc({ liquid_limit: { wt_wet_soil_bottle: 34, wt_dry_bottle: 30, wt_bottle: 20, blows: 18 } });
assert.strictEqual(legacyRetest.llDisplay, 'RETEST (N must be 20–30)');
// A saved one-point record that also carries method B stays one-point.
assert.strictEqual(ctx.atterbergCalc(Object.assign({}, legacy, { liquid_limit: Object.assign({ method: 'B' }, legacy.liquid_limit) })).ll, 44);
// Percents used by classification / spec checks follow the multipoint LL.
const pcts = ctx.atterbergPercents(example);
assert.strictEqual(pcts.llPct, 36);
assert.strictEqual(pcts.plPct, 18);
assert.strictEqual(pcts.piPct, 18);

// ── Report lists each trial and the method ──
const rep = ctx.atterbergTrialsReportHtml(example, ex);
assert.ok(/T-89 METHOD A \(MULTIPOINT\)/.test(rep));
assert.ok(/FLOW INDEX: 10\.0/.test(rep));
assert.strictEqual((rep.match(/<tr><td/g) || []).length, 5, '3 LL trials + 2 PL trials');
assert.ok(/PLASTIC LIMIT TRIALS — T-90 \(AVERAGE OF 2 TRIALS\)/.test(rep));
assert.ok(rep.includes('<strong>36</strong>'));

console.log('soil-multipoint-limits.test.js: worked example LL', ex.ll, 'flow index', ex.flowIndex.toFixed(1), 'PL', ex.pl, 'PI', ex.pi, '; legacy one-point unchanged');
