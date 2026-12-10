// ══════════════════════════════════════════════════════════════
// FAMILY OF CURVES — Field Control (Earthworks Ch. 13 / AASHTO T 272)
// ══════════════════════════════════════════════════════════════
const FC_FAMILY_CURVES_T99 = [
  { no: 1,  maxDry: 98.2,  optMoist: 21.3 },
  { no: 2,  maxDry: 100.4, optMoist: 20.4 },
  { no: 3,  maxDry: 102.2, optMoist: 19.6 },
  { no: 4,  maxDry: 104.1, optMoist: 18.5 },
  { no: 5,  maxDry: 106.3, optMoist: 17.8 },
  { no: 6,  maxDry: 108.3, optMoist: 16.8 },
  { no: 7,  maxDry: 110.3, optMoist: 16.0 },
  { no: 8,  maxDry: 112.3, optMoist: 14.8 },
  { no: 9,  maxDry: 114.3, optMoist: 14.0 },
  { no: 10, maxDry: 116.5, optMoist: 13.3 },
  { no: 11, maxDry: 118.6, optMoist: 12.6 },
  { no: 12, maxDry: 120.5, optMoist: 11.7 },
  { no: 13, maxDry: 122.5, optMoist: 11.4 },
  { no: 14, maxDry: 124.4, optMoist: 10.7 },
  { no: 15, maxDry: 126.6, optMoist: 10.1 },
  { no: 16, maxDry: 128.8, optMoist: 9.4 },
  { no: 17, maxDry: 130.4, optMoist: 9.0 },
  { no: 18, maxDry: 132.6, optMoist: 8.3 },
];

// Digitized from the STA 12+25 family chart. slope is pcf of dry density per 1% moisture
// on the straight spine. One-point charts draw only 80% of optimum through optimum.
const FC_HISTORICAL_FAMILY_ID = 'deldot-historical';
const FC_T99_FAMILY_ID = 't99-reference';
const FC_HISTORICAL_VERSION = 1;
// Outside the fan, the point has to sit within 1 pcf of a line.
// A wider allowance was naming curves the dot does not land on.
const FC_ONE_POINT_FIT_PCF = 1;
const FC_DELDOT_HISTORICAL_CURVES = [
  { no: 34, maxDry: 132.4, optMoist: 8.0, slope: 3.27 },
  { no: 33, maxDry: 131.0, optMoist: 8.5, slope: 3.03 },
  { no: 32, maxDry: 130.2, optMoist: 8.8, slope: 3.21 },
  { no: 31, maxDry: 129.5, optMoist: 9.0, slope: 2.83 },
  { no: 30, maxDry: 128.7, optMoist: 9.3, slope: 2.66 },
  { no: 29, maxDry: 127.9, optMoist: 9.5, slope: 2.43 },
  { no: 28, maxDry: 127.1, optMoist: 9.8, slope: 2.18 },
  { no: 27, maxDry: 126.2, optMoist: 10.1, slope: 2.01 },
  { no: 26, maxDry: 125.4, optMoist: 10.4, slope: 1.96 },
  { no: 25, maxDry: 124.5, optMoist: 10.7, slope: 1.81 },
  { no: 24, maxDry: 123.6, optMoist: 11.0, slope: 1.72 },
  { no: 23, maxDry: 122.6, optMoist: 11.3, slope: 1.58 },
  { no: 22, maxDry: 121.7, optMoist: 11.6, slope: 1.58 },
  { no: 21, maxDry: 120.9, optMoist: 11.9, slope: 1.49 },
  { no: 20, maxDry: 119.8, optMoist: 12.3, slope: 1.51 },
  { no: 19, maxDry: 117.4, optMoist: 12.7, slope: 2.20 },
  { no: 18, maxDry: 115.4, optMoist: 13.4, slope: 2.20 },
  { no: 17, maxDry: 114.2, optMoist: 13.8, slope: 2.20 },
  { no: 16, maxDry: 113.2, optMoist: 14.1, slope: 2.20 },
  { no: 15, maxDry: 111.9, optMoist: 14.6, slope: 2.20 },
  { no: 14, maxDry: 110.5, optMoist: 15.1, slope: 2.20 },
  { no: 13, maxDry: 109.5, optMoist: 15.4, slope: 2.20 },
];

let _fcCurvePickerContext = 'nuclear';
let _fcCurvePickerSelected = null;
let _fcSuggestedFamilyId = FC_HISTORICAL_FAMILY_ID;

function fcCurveKey(c) {
  if (!c) return '';
  return String(c.no != null ? c.no : c.id);
}

function fcStraightSpinePoints(maxDry, optMoist, slope) {
  const m0 = optMoist * 0.8;
  const m1 = optMoist;
  const pts = [];
  const steps = 8;
  for (let i = 0; i <= steps; i++) {
    const m = m0 + (m1 - m0) * (i / steps);
    const d = maxDry + slope * (m - optMoist);
    const mr = Math.round(m * 100) / 100;
    const dr = Math.round(d * 10) / 10;
    pts.push({ m: mr, d: dr, moisture: mr, dryDensity: dr });
  }
  return pts;
}

function fcHistoricalCurveRecords() {
  return FC_DELDOT_HISTORICAL_CURVES.map(c => ({
    id: 'hist-' + c.no,
    builtin: true,
    no: c.no,
    label: 'Curve ' + c.no,
    maxDry: c.maxDry,
    optMoist: c.optMoist,
    slope: c.slope,
    points: fcStraightSpinePoints(c.maxDry, c.optMoist, c.slope),
  }));
}

function fcMergeBuiltinFamily(list) {
  const existing = (list || []).find(f => f && f.id === FC_HISTORICAL_FAMILY_ID);
  const added = ((existing && existing.curves) || []).filter(c => c && c.proctorId && !c.builtin);
  const rec = {
    id: FC_HISTORICAL_FAMILY_ID,
    name: 'DelDOT Historical Family',
    builtin: true,
    builtinVersion: FC_HISTORICAL_VERSION,
    locked: true,
    contract: (existing && existing.contract) || 'STA 12+25',
    material: (existing && existing.material) || '',
    notes: (existing && existing.notes) || 'Historical family from the STA 12+25 chart. Each line is the straight spine from 80% of optimum moisture to optimum. Nothing is drawn dry of 80% or wet of optimum.',
    curves: fcHistoricalCurveRecords().concat(added),
    createdAt: (existing && existing.createdAt) || '2026-11-04T00:00:00.000Z',
    updatedAt: (existing && existing.updatedAt) || '2026-11-04T00:00:00.000Z',
  };
  return [rec].concat((list || []).filter(f => f && f.id !== FC_HISTORICAL_FAMILY_ID));
}

function fcOnePointFamilies() {
  const stored = fcLoadFamilies();
  const hist = stored.find(f => f.id === FC_HISTORICAL_FAMILY_ID);
  const users = stored.filter(f => f && !f.builtin);
  const t99 = {
    id: FC_T99_FAMILY_ID,
    name: 'AASHTO T 99 reference',
    builtin: true,
    curves: FC_FAMILY_CURVES_T99.map(c => ({ ...c, id: 't99-' + c.no, label: 'Curve ' + c.no })),
  };
  return [hist, t99].concat(users).filter(Boolean);
}

function fcFamilyById(id) {
  return fcOnePointFamilies().find(f => f.id === id) || null;
}

function fcFamilySelectId(context) {
  return context === 'density' ? 'den_curve_family' : 'nuc_curve_family';
}

function fcCurveSelectId(context) {
  return context === 'density' ? 'den_family' : 'nuc_family';
}

function fcActiveFamilyId(context) {
  const el = document.getElementById(fcFamilySelectId(context || 'nuclear'));
  const id = el && el.value;
  if (id && fcFamilyById(id)) return id;
  return FC_HISTORICAL_FAMILY_ID;
}

function fcCurvesForFamily(familyId) {
  const fam = fcFamilyById(familyId);
  return (fam && fam.curves) || [];
}

function fcNormalizeCurveNo(val, familyId) {
  if (val == null || val === '') return '';
  const curves = fcCurvesForFamily(familyId || FC_T99_FAMILY_ID);
  const s = String(val);
  const exact = curves.find(c => fcCurveKey(c) === s);
  if (exact) return fcCurveKey(exact);
  const m = s.match(/(\d{1,2})/);
  if (!m) return '';
  const n = parseInt(m[1], 10);
  const byNo = curves.find(c => c.no === n);
  return byNo ? String(n) : '';
}

function fcFillFamilySelect(context) {
  const el = document.getElementById(fcFamilySelectId(context));
  if (!el) return;
  const prev = el.value || FC_HISTORICAL_FAMILY_ID;
  const fams = fcOnePointFamilies();
  el.innerHTML = fams.map(f => `<option value="${f.id}">${String(f.name || 'Family').replace(/</g, '&lt;')}</option>`).join('');
  el.value = fams.some(f => f.id === prev) ? prev : FC_HISTORICAL_FAMILY_ID;
}

function fcFillCurveSelect(context) {
  const el = document.getElementById(fcCurveSelectId(context));
  if (!el || el.tagName !== 'SELECT') return;
  const famId = fcActiveFamilyId(context);
  const curves = fcCurvesForFamily(famId);
  const prev = el.value;
  el.innerHTML = '<option value="">— Select curve —</option>' + curves.map(c => {
    const v = fcCurveKey(c);
    const md = (c.maxDry != null && c.optMoist != null) ? ` — ${c.maxDry} pcf @ ${c.optMoist}%` : '';
    const label = (c.label || ('Curve ' + v)).replace(/</g, '&lt;');
    return `<option value="${v}">${label}${md}</option>`;
  }).join('');
  if (prev && fcNormalizeCurveNo(prev, famId)) el.value = fcNormalizeCurveNo(prev, famId);
}

function fcInitFamilyCurves() {
  ['nuclear', 'density'].forEach(ctx => {
    fcFillFamilySelect(ctx);
    fcFillCurveSelect(ctx);
  });
}

function fcOnFamilySetChange(context) {
  fcFillCurveSelect(context);
  const note = document.getElementById(context === 'density' ? 'den_family_note' : 'nuc_family_note');
  if (note) note.innerHTML = '';
}

function fcGetCurve(no, familyId) {
  const curves = fcCurvesForFamily(familyId || fcActiveFamilyId('nuclear'));
  return curves.find(c => fcCurveKey(c) === String(no)) || null;
}

function fcHilfCorrectedMaxDry(maxDry, pctGravel) {
  if (!maxDry) return 0;
  if (!pctGravel || pctGravel <= 0) return maxDry;
  return Math.round((maxDry + (pctGravel / 100) * (130 - maxDry)) * 10) / 10;
}

/** Valid one-point moisture window per AASHTO T 272 / Earthworks Ch. 13 */
function fcCurveSpineRange(optMoist) {
  const om = parseFloat(optMoist) || 0;
  return { min: om * 0.80, max: om };
}

function fcIsMoistureOnSpine(moisture, optMoist) {
  const { min, max } = fcCurveSpineRange(optMoist);
  return moisture >= min && moisture <= max;
}

function fcWetDensityAtMoisture(maxDry, optMoist, moisture) {
  const peak = maxDry * (1 + optMoist / 100);
  const span = Math.max(5.5, 10 + (21 - optMoist) * 0.2);
  const k = (peak * 0.14) / (span * span);
  return peak - k * Math.pow(moisture - optMoist, 2);
}

/**
 * Natural cubic spline through (x,y) points — used for smooth Proctor curves.
 * Returns { xs, ys, a, b, c, d } segment coeffs, or null.
 */
function fcCubicSplineFit(xs, ys) {
  const n = xs.length;
  if (n < 2) return null;
  if (n === 2) {
    const b0 = (ys[1] - ys[0]) / (xs[1] - xs[0]);
    return { xs, ys, a: [ys[0]], b: [b0], c: [0], d: [0] };
  }
  const h = [];
  for (let i = 0; i < n - 1; i++) h.push(xs[i + 1] - xs[i]);
  // Solve for second derivatives m[0..n-1], natural: m0 = mn = 0
  const size = n - 2;
  const A = Array.from({ length: size }, () => Array(size).fill(0));
  const rhs = Array(size).fill(0);
  for (let i = 0; i < size; i++) {
    const ii = i + 1;
    if (i > 0) A[i][i - 1] = h[ii - 1];
    A[i][i] = 2 * (h[ii - 1] + h[ii]);
    if (i < size - 1) A[i][i + 1] = h[ii];
    rhs[i] = 6 * ((ys[ii + 1] - ys[ii]) / h[ii] - (ys[ii] - ys[ii - 1]) / h[ii - 1]);
  }
  // Thomas algorithm for tridiagonal
  const cPrime = Array(size).fill(0);
  const dPrime = Array(size).fill(0);
  let denom = A[0][0];
  cPrime[0] = (size > 1 ? A[0][1] : 0) / denom;
  dPrime[0] = rhs[0] / denom;
  for (let i = 1; i < size; i++) {
    denom = A[i][i] - A[i][i - 1] * cPrime[i - 1];
    cPrime[i] = (i < size - 1 ? A[i][i + 1] : 0) / denom;
    dPrime[i] = (rhs[i] - A[i][i - 1] * dPrime[i - 1]) / denom;
  }
  const mInterior = Array(size).fill(0);
  mInterior[size - 1] = dPrime[size - 1];
  for (let i = size - 2; i >= 0; i--) mInterior[i] = dPrime[i] - cPrime[i] * mInterior[i + 1];
  const m = [0].concat(mInterior, [0]);

  const a = ys.slice(0, n - 1);
  const b = [], c = [], d = [];
  for (let i = 0; i < n - 1; i++) {
    b.push((ys[i + 1] - ys[i]) / h[i] - (h[i] * (2 * m[i] + m[i + 1])) / 6);
    c.push(m[i] / 2);
    d.push((m[i + 1] - m[i]) / (6 * h[i]));
  }
  return { xs, ys, a, b, c, d };
}

function fcCubicSplineEval(spline, x) {
  if (!spline) return null;
  const { xs, a, b, c, d } = spline;
  const nSeg = a.length;
  if (x <= xs[0]) {
    const dx = x - xs[0];
    return a[0] + b[0] * dx + c[0] * dx * dx + d[0] * dx * dx * dx;
  }
  if (x >= xs[xs.length - 1]) {
    const i = nSeg - 1;
    const dx = x - xs[i];
    return a[i] + b[i] * dx + c[i] * dx * dx + d[i] * dx * dx * dx;
  }
  let i = 0;
  for (let k = 0; k < nSeg; k++) {
    if (x >= xs[k] && x <= xs[k + 1]) { i = k; break; }
  }
  const dx = x - xs[i];
  return a[i] + b[i] * dx + c[i] * dx * dx + d[i] * dx * dx * dx;
}

/** Build smooth moisture→dry-density samples through lab points (+ optional peak pin). */
function fcProctorSmoothSamples(points, opts) {
  opts = opts || {};
  const pts = (points || [])
    .map(p => ({ m: parseFloat(p.moisture != null ? p.moisture : p.m), d: parseFloat(p.dryDensity != null ? p.dryDensity : p.d) }))
    .filter(p => !isNaN(p.m) && !isNaN(p.d) && p.d > 0)
    .sort((a, b) => a.m - b.m);
  // Deduplicate moistures
  const uniq = [];
  pts.forEach(p => {
    if (!uniq.length || Math.abs(uniq[uniq.length - 1].m - p.m) > 1e-6) uniq.push(p);
    else uniq[uniq.length - 1] = p;
  });
  if (opts.maxDry != null && opts.optMoist != null && !uniq.some(p => Math.abs(p.m - opts.optMoist) < 0.05)) {
    uniq.push({ m: opts.optMoist, d: opts.maxDry });
    uniq.sort((a, b) => a.m - b.m);
  }
  if (uniq.length < 2) return { points: uniq, samples: uniq.slice(), spline: null };
  const xs = uniq.map(p => p.m);
  const ys = uniq.map(p => p.d);
  const spline = fcCubicSplineFit(xs, ys);
  const step = opts.step != null ? opts.step : 0.05;
  const x0 = opts.xMin != null ? opts.xMin : xs[0];
  const x1 = opts.xMax != null ? opts.xMax : xs[xs.length - 1];
  const samples = [];
  for (let m = x0; m <= x1 + 1e-9; m += step) {
    const d = fcCubicSplineEval(spline, m);
    if (d != null && !isNaN(d)) samples.push({ m, d });
  }
  // ensure exact endpoint
  const dEnd = fcCubicSplineEval(spline, x1);
  if (samples.length && Math.abs(samples[samples.length - 1].m - x1) > 1e-6) samples.push({ m: x1, d: dEnd });
  return { points: uniq, samples, spline };
}

/** Interpolate dry density from real proctor points (smooth spline); fall back to wet-parabola model. */
function fcDryDensityAtMoisture(points, maxDry, optMoist, moisture) {
  const fitted = fcProctorSmoothSamples(points, { maxDry, optMoist, step: 0.25 });
  if (fitted.spline) {
    const d = fcCubicSplineEval(fitted.spline, moisture);
    if (d != null && !isNaN(d)) return d;
  }
  if (maxDry != null && optMoist != null) {
    const wet = fcWetDensityAtMoisture(maxDry, optMoist, moisture);
    return wet / (1 + moisture / 100);
  }
  return null;
}

function fcPredictedWet(curve, moist) {
  if (!curve) return null;
  if (curve.slope != null && curve.maxDry != null && curve.optMoist != null) {
    const dry = curve.maxDry + curve.slope * (moist - curve.optMoist);
    return dry * (1 + moist / 100);
  }
  if (curve.points && curve.points.length >= 2) {
    const dry = fcDryDensityAtMoisture(curve.points, curve.maxDry, curve.optMoist, moist);
    if (dry != null && !isNaN(dry)) return dry * (1 + moist / 100);
  }
  if (curve.maxDry != null && curve.optMoist != null) {
    return fcWetDensityAtMoisture(curve.maxDry, curve.optMoist, moist);
  }
  return null;
}

function fcScoreCurveForPoint(curve, wet, moist) {
  if (!fcIsMoistureOnSpine(moist, curve.optMoist)) return Infinity;
  const predicted = fcPredictedWet(curve, moist);
  if (predicted == null || isNaN(predicted)) return Infinity;
  return Math.abs(wet - predicted);
}

function fcPickCurveFromOnePoint(wetDensity, moisture, familyId) {
  if (!wetDensity || !moisture) return null;
  const famId = familyId || fcActiveFamilyId('nuclear');
  const curves = fcCurvesForFamily(famId);
  const eligible = curves.filter(c => fcIsMoistureOnSpine(moisture, c.optMoist));
  if (!eligible.length) return { fit: false, reason: 'moisture', familyId: famId };
  const scored = eligible
    .map(c => ({ ...c, score: fcScoreCurveForPoint(c, wetDensity, moisture) }))
    .sort((a, b) => a.score - b.score);
  const best = scored[0];
  const inside = fcPointInsideCurveFan(scored, wetDensity, moisture);
  if (!best || (!inside && best.score > FC_ONE_POINT_FIT_PCF)) {
    return { fit: false, reason: 'distance', familyId: famId, best: best || null };
  }
  const second = scored[1];
  if (second && (second.score - best.score) < 1.0 && (inside || second.score <= FC_ONE_POINT_FIT_PCF)) {
    return {
      fit: true,
      familyId: famId,
      curveNo: fcCurveKey(best),
      blended: true,
      maxDry: Math.round(((best.maxDry + second.maxDry) / 2) * 10) / 10,
      optMoist: Math.round(((best.optMoist + second.optMoist) / 2) * 10) / 10,
      between: [fcCurveKey(best), fcCurveKey(second)],
      score: best.score,
    };
  }
  return {
    fit: true,
    familyId: famId,
    curveNo: fcCurveKey(best),
    blended: false,
    maxDry: best.maxDry,
    optMoist: best.optMoist,
    between: [fcCurveKey(best)],
    score: best.score,
  };
}

function fcReadNuclearGravelPct() {
  const m = document.getElementById('nuc_M')?.textContent;
  const v = parseFloat(m);
  return isNaN(v) ? 0 : v;
}

function fcApplyCurveToNuclear(curveNo, overrides) {
  const curve = fcGetCurve(curveNo, fcActiveFamilyId('nuclear'));
  if (!curve && !overrides) return;
  const maxDry = overrides?.maxDry ?? curve.maxDry;
  const optMoist = overrides?.optMoist ?? curve.optMoist;
  const corr = fcHilfCorrectedMaxDry(maxDry, fcReadNuclearGravelPct());
  const fEl = document.getElementById('nuc_family');
  const sEl = document.getElementById('nuc_S');
  const tEl = document.getElementById('nuc_T');
  const uEl = document.getElementById('nuc_U');
  if (fEl) fEl.value = String(curveNo);
  if (sEl) sEl.value = maxDry.toFixed(1);
  if (tEl) tEl.value = optMoist.toFixed(1);
  if (uEl) uEl.value = corr.toFixed(1);
  const note = document.getElementById('nuc_family_note');
  if (note) note.innerHTML = '';
  if (typeof calcNuclear === 'function') calcNuclear();
}

function fcApplyCurveToDensity(curveNo, overrides) {
  const curve = fcGetCurve(curveNo, fcActiveFamilyId('density'));
  if (!curve && !overrides) return;
  const maxDry = overrides?.maxDry ?? curve.maxDry;
  const optMoist = overrides?.optMoist ?? curve.optMoist;
  const fEl = document.getElementById('den_family');
  if (fEl) fEl.value = String(curveNo);
  for (let i = 0; i < 5; i++) {
    const om = document.getElementById(`dr_opt_moisture_${i}`);
    const md = document.getElementById(`dr_max_dry_${i}`);
    if (om) om.value = optMoist.toFixed(1);
    if (md) md.value = maxDry.toFixed(1);
    if (typeof calcDenRow === 'function') calcDenRow(i);
  }
  const note = document.getElementById('den_family_note');
  if (note) note.innerHTML = '';
}

function fcOnCurveSelect(context) {
  const id = context === 'density' ? 'den_family' : 'nuc_family';
  const no = document.getElementById(id)?.value;
  if (!no) return;
  if (context === 'density') fcApplyCurveToDensity(no);
  else fcApplyCurveToNuclear(no);
}

function fcReadOnePoint(context) {
  if (context === 'density') {
    const wet = parseFloat(document.getElementById('nuc_Q')?.textContent);
    const k2 = parseFloat(document.getElementById('nuc_K2')?.value);
    if (wet > 0 && k2 > 0) return { wet, moist: k2 };
    return null;
  }
  const q = parseFloat(document.getElementById('nuc_Q')?.textContent);
  const k2 = parseFloat(document.getElementById('nuc_K2')?.value);
  const k = parseFloat(document.getElementById('nuc_K')?.textContent);
  const wet = !isNaN(q) && q > 0 ? q : null;
  const moist = !isNaN(k2) && k2 > 0 ? k2 : (!isNaN(k) && k > 0 ? k : null);
  if (!wet || !moist) return null;
  return { wet, moist };
}

function fcPointInsideCurveFan(scored, wet, moist) {
  let low = null;
  let high = null;
  (scored || []).forEach(c => {
    const pred = fcPredictedWet(c, moist);
    if (pred == null || isNaN(pred)) return;
    if (pred <= wet && (low == null || pred > low)) low = pred;
    if (pred >= wet && (high == null || pred < high)) high = pred;
  });
  return low != null && high != null && low < high;
}

function fcMissMessage(familyId, pick) {
  const fam = fcFamilyById(familyId);
  const name = fam ? fam.name : 'this family';
  let near = '';
  if (pick && pick.best && isFinite(pick.best.score)) {
    near = ` The nearest line is curve ${fcCurveKey(pick.best)}, ${pick.best.score.toFixed(1)} pcf away.`;
  }
  return `No curve in ${name} fits this one-point.${near} Run a full proctor and add that curve to the family.`;
}

function fcShowOnePointMiss(context, familyId, pick) {
  _fcSuggestedFamilyId = familyId || fcActiveFamilyId(context || 'nuclear');
  const msg = fcMissMessage(_fcSuggestedFamilyId, pick);
  showToast(msg, 'error');
  const note = document.getElementById(context === 'density' ? 'den_family_note' : 'nuc_family_note');
  if (note) {
    note.innerHTML = `${msg} <button type="button" class="fc-curve-mini-btn" onclick="fcStartProctorForFamily()">Run proctor</button>`;
  }
  const info = document.getElementById('fcCurvePointInfo');
  if (info) {
    info.style.color = 'var(--red2)';
    info.textContent = msg;
  }
  return msg;
}

function fcStartProctorForFamily() {
  closeFcCurvePicker();
  document.getElementById('nuclearOverlay')?.classList.remove('open');
  document.getElementById('densityOverlay')?.classList.remove('open');
  if (typeof switchView === 'function') switchView('fieldcontrol');
  setTimeout(() => fcSetModuleMode('proctor'), 80);
}

function fcAutoPickFromOnePoint() {
  const context = _fcCurvePickerContext || 'nuclear';
  const point = fcReadOnePoint(context);
  if (!point) {
    showToast('Enter one-point wet density (Q) and specimen moisture (K₂) first', 'error');
    return null;
  }
  const famId = fcActiveFamilyId(context);
  const pick = fcPickCurveFromOnePoint(point.wet, point.moist, famId);
  if (!pick || pick.fit === false) {
    fcShowOnePointMiss(context, famId, pick);
    return null;
  }
  _fcCurvePickerSelected = String(pick.curveNo);
  const apply = context === 'density' ? fcApplyCurveToDensity : fcApplyCurveToNuclear;
  apply(pick.curveNo, pick.blended ? { maxDry: pick.maxDry, optMoist: pick.optMoist } : null);
  const msg = pick.blended
    ? `Between curves ${pick.between.join(' & ')} — averaged ${pick.maxDry} pcf @ ${pick.optMoist}%`
    : `Curve ${pick.curveNo} — ${pick.maxDry} pcf @ ${pick.optMoist}%`;
  showToast(msg, 'success');
  return pick;
}

function openFcCurvePicker(context) {
  _fcCurvePickerContext = context || 'nuclear';
  fcInitFamilyCurves();
  const cur = document.getElementById(context === 'density' ? 'den_family' : 'nuc_family');
  _fcCurvePickerSelected = fcNormalizeCurveNo(cur?.value) || null;
  fcRenderCurveChart();
  const modal = document.getElementById('fcCurvePickerModal');
  if (modal) modal.style.display = 'flex';
}

function closeFcCurvePicker() {
  const modal = document.getElementById('fcCurvePickerModal');
  if (modal) modal.style.display = 'none';
}

function fcSelectCurveInPicker(no) {
  _fcCurvePickerSelected = String(no);
  fcRenderCurveChart();
}

function fcApplyCurveFromPicker() {
  if (!_fcCurvePickerSelected) {
    showToast('Select a curve first', 'error');
    return;
  }
  if (_fcCurvePickerContext === 'density') fcApplyCurveToDensity(_fcCurvePickerSelected);
  else fcApplyCurveToNuclear(_fcCurvePickerSelected);
  closeFcCurvePicker();
  showToast(`Curve ${_fcCurvePickerSelected} applied`, 'success');
}

/** Whole-number axis window around the plotted values, with a little padding. */
function fcChartSpan(values, pad, fallbackMin, fallbackMax) {
  const nums = (values || []).filter(v => v != null && !isNaN(v));
  if (!nums.length) return { min: fallbackMin, max: fallbackMax };
  let min = Math.floor(Math.min.apply(null, nums) - pad);
  let max = Math.ceil(Math.max.apply(null, nums) + pad);
  if (max - min < 4) {
    const extra = 4 - (max - min);
    min -= Math.ceil(extra / 2);
    max += Math.floor(extra / 2);
  }
  return { min, max };
}

/**
 * Paper-chart scale: 1% moisture and 1 pcf are the same length, so a real
 * slope of 2 pcf per percent rises at that angle instead of being stretched flat.
 * The longer axis stays near 680px; the other side follows.
 */
function fcSquareChartFrame(xMin, xMax, yMin, yMax) {
  const ml = 64, mr = 16, mt = 20, mb = 46;
  const xSpan = Math.max(2, xMax - xMin);
  const ySpan = Math.max(2, yMax - yMin);
  const unit = Math.max(12, Math.min(24, 680 / Math.max(xSpan, ySpan)));
  const plotW = xSpan * unit;
  const plotH = ySpan * unit;
  const W = Math.round(ml + plotW + mr);
  const H = Math.round(mt + plotH + mb);
  return {
    W, H, ml, mr, mt, mb, plotW, plotH, unit,
    x: m => ml + ((m - xMin) / xSpan) * plotW,
    y: v => mt + plotH - ((v - yMin) / ySpan) * plotH,
  };
}

function fcChartGrid(frame, xMin, xMax, yMin, yMax, xLabel, yLabel) {
  const { ml, mt, plotW, plotH, H } = frame;
  let g = `<rect x="${ml}" y="${mt}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#475569" stroke-width="1"/>`;
  for (let m = Math.ceil(xMin - 1e-6); m <= Math.floor(xMax + 1e-6); m++) {
    const major = m % 2 === 0;
    const x = frame.x(m);
    g += `<line x1="${x}" y1="${mt}" x2="${x}" y2="${mt + plotH}" stroke="${major ? '#94a3b8' : '#e2e8f0'}" stroke-width="${major ? 1 : 0.6}"/>`;
    if (major) g += `<text x="${x}" y="${H - 20}" font-size="11" fill="#1e293b" text-anchor="middle" font-family="ui-sans-serif,system-ui,sans-serif">${m}</text>`;
  }
  for (let v = Math.ceil(yMin - 1e-6); v <= Math.floor(yMax + 1e-6); v++) {
    const major = v % 2 === 0;
    const y = frame.y(v);
    g += `<line x1="${ml}" y1="${y}" x2="${ml + plotW}" y2="${y}" stroke="${major ? '#94a3b8' : '#e2e8f0'}" stroke-width="${major ? 1 : 0.6}"/>`;
    if (major) g += `<text x="${ml - 6}" y="${y + 4}" font-size="11" fill="#1e293b" text-anchor="end" font-family="ui-sans-serif,system-ui,sans-serif">${v}</text>`;
  }
  g += `<text x="${ml + plotW / 2}" y="${H - 4}" font-size="12" fill="#0f172a" text-anchor="middle" font-family="ui-sans-serif,system-ui,sans-serif">${xLabel}</text>`;
  g += `<text x="16" y="${mt + plotH / 2}" font-size="12" fill="#0f172a" text-anchor="middle" font-family="ui-sans-serif,system-ui,sans-serif" transform="rotate(-90 16 ${mt + plotH / 2})">${yLabel}</text>`;
  return g;
}

function fcApplyChartFrame(svg, frame) {
  svg.setAttribute('viewBox', `0 0 ${frame.W} ${frame.H}`);
  svg.setAttribute('width', String(frame.W));
  svg.setAttribute('height', String(frame.H));
}

function fcRenderCurveChart() {
  const svg = document.getElementById('fcCurveChartSvg');
  const table = document.getElementById('fcCurveTable');
  const pointInfo = document.getElementById('fcCurvePointInfo');
  if (!svg) return;

  const context = _fcCurvePickerContext || 'nuclear';
  const famId = fcActiveFamilyId(context);
  const fam = fcFamilyById(famId);
  const famCurves = fcCurvesForFamily(famId);
  const title = document.getElementById('fcCurvePickerTitle');
  if (title) title.textContent = fam ? fam.name : 'Family of Curves';

  const samples = [];
  famCurves.forEach(c => {
    if (c.optMoist == null) return;
    const spine = fcCurveSpineRange(c.optMoist);
    samples.push({ m: spine.min, w: fcPredictedWet(c, spine.min) });
    samples.push({ m: spine.max, w: fcPredictedWet(c, spine.max) });
  });
  const ms = samples.map(s => s.m).filter(v => v != null && !isNaN(v));
  const ws = samples.map(s => s.w).filter(v => v != null && !isNaN(v));
  const xSpan = fcChartSpan(ms, 1, 6, 18);
  const ySpan = fcChartSpan(ws, 2, 100, 145);
  const frame = fcSquareChartFrame(xSpan.min, xSpan.max, ySpan.min, ySpan.max);
  const xScale = frame.x;
  const yScale = frame.y;

  let point = null;
  const read = fcReadOnePoint('nuclear');
  if (read) point = read;

  const grid = fcChartGrid(frame, xSpan.min, xSpan.max, ySpan.min, ySpan.max, 'Moisture, %', 'Wet Density (pcf)');

  let curves = '';
  famCurves.forEach(c => {
    if (c.optMoist == null) return;
    const key = fcCurveKey(c);
    const spine = fcCurveSpineRange(c.optMoist);
    const pts = [];
    for (let m = spine.min; m <= spine.max + 1e-9; m += 0.15) {
      const w = fcPredictedWet(c, m);
      if (w == null || isNaN(w)) continue;
      pts.push(`${xScale(m).toFixed(1)},${yScale(w).toFixed(1)}`);
    }
    if (pts.length < 2) return;
    const sel = key === String(_fcCurvePickerSelected);
    curves += `<path d="M ${pts.join(' L ')}" fill="none" stroke="${sel ? '#c47c2a' : '#64748b'}" stroke-width="${sel ? 2.8 : 1.5}" stroke-linecap="round" data-curve="${key}" style="cursor:pointer" onclick="fcSelectCurveInPicker('${key}')"/>`;
    const x0 = xScale(spine.min), x1 = xScale(spine.max);
    const y0 = yScale(fcPredictedWet(c, spine.min)), y1 = yScale(fcPredictedWet(c, spine.max));
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    const ang = Math.atan2(y1 - y0, x1 - x0) * 180 / Math.PI;
    curves += `<text x="${mx.toFixed(1)}" y="${my.toFixed(1)}" font-size="9" font-weight="${sel ? 700 : 500}" fill="${sel ? '#c47c2a' : '#1e293b'}" text-anchor="middle" dominant-baseline="middle" stroke="#fff" stroke-width="3" paint-order="stroke" transform="rotate(${ang.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)})" style="cursor:pointer" onclick="fcSelectCurveInPicker('${key}')">${key}</text>`;
  });

  let marker = '';
  if (point) {
    const pick = fcPickCurveFromOnePoint(point.wet, point.moist, famId);
    const fits = pick && pick.fit !== false;
    marker = `<circle cx="${xScale(point.moist)}" cy="${yScale(point.wet)}" r="6" fill="${fits ? '#2563eb' : '#dc2626'}" stroke="#fff" stroke-width="2"/>`;
    if (pointInfo) {
      pointInfo.style.color = fits ? 'var(--accent2)' : 'var(--red2)';
      pointInfo.textContent = fits
        ? `One-point: ${point.wet.toFixed(1)} pcf wet @ ${point.moist.toFixed(1)}% — curve ${pick.curveNo}`
        : fcMissMessage(famId, pick);
    }
  } else if (pointInfo) {
    pointInfo.style.color = 'var(--accent2)';
    pointInfo.textContent = '';
  }

  svg.innerHTML = `${grid}${curves}${marker}`;
  fcApplyChartFrame(svg, frame);

  if (table) {
    table.innerHTML = famCurves.map(c => {
      const key = fcCurveKey(c);
      const active = key === String(_fcCurvePickerSelected) ? ' active' : '';
      const label = (c.label || ('Curve ' + key)).replace(/</g, '&lt;');
      return `<button type="button" class="${active.trim()}" onclick="fcSelectCurveInPicker('${key}')">` +
        `<strong>${label}</strong><br>${c.maxDry != null ? c.maxDry : '—'} pcf · ${c.optMoist != null ? c.optMoist : '—'}%` +
        `</button>`;
    }).join('');
  }
}


// ══════════════════════════════════════════════════════════════
// PROCTOR + FAMILY OF CURVES (user-created, Field Control)
// ══════════════════════════════════════════════════════════════
const FC_PROCTORS_KEY = 'labtrak_proctors_v1';
const FC_FOC_FAMILIES_KEY = 'labtrak_curve_families_v1';
let _fcModuleMode = 'event'; // event | proctor | foc | core
let _fcProctorEditId = null;
let _fcProctorLoadedPoints = [];
let _fcFocEditId = null;
let _fcPendingFamilyProctorId = null;

function fcUid() {
  try {
    if (crypto && crypto.randomUUID) return crypto.randomUUID();
  } catch (e) {}
  return 'id_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9);
}

let _fcProctorRaw = null;
let _fcFamilyRaw = null;
function fcLoadProctors() {
  if (_fcProctorRaw) return _fcProctorRaw;
  try { _fcProctorRaw = JSON.parse(localStorage.getItem(FC_PROCTORS_KEY) || '[]'); } catch { _fcProctorRaw = []; }
  return _fcProctorRaw;
}
function fcSaveProctors(list) {
  _fcProctorRaw = list || [];
  localStorage.setItem(FC_PROCTORS_KEY, JSON.stringify(_fcProctorRaw));
  sharedOfficeSave('proctors', { list: _fcProctorRaw });
}
function fcLoadFamilies() {
  if (!_fcFamilyRaw) {
    try { _fcFamilyRaw = JSON.parse(localStorage.getItem(FC_FOC_FAMILIES_KEY) || '[]'); } catch { _fcFamilyRaw = []; }
  }
  return fcMergeBuiltinFamily(_fcFamilyRaw);
}
function fcSaveFamilies(list) {
  _fcFamilyRaw = list || [];
  localStorage.setItem(FC_FOC_FAMILIES_KEY, JSON.stringify(_fcFamilyRaw));
  sharedOfficeSave('curve_families', { list: _fcFamilyRaw });
}

function fcOpenProctorFromHub() {
  switchView('fieldcontrol');
  setTimeout(() => fcSetModuleMode('proctor'), 80);
}
function fcOpenFocFromHub() {
  switchView('fieldcontrol');
  setTimeout(() => fcSetModuleMode('foc'), 80);
}

function fcCoreSessionOpen() {
  return _fcIntent === 'core' && !!activeFC_sessionId;
}

function fcRefreshCoreScreen() {
  const start = document.getElementById('fc_core_start_card');
  const log = document.getElementById('fcsub-core');
  const endBtn = document.getElementById('fc_core_end_btn');
  const label = document.getElementById('fc_core_session_label');
  const open = fcCoreSessionOpen();
  if (start) start.style.display = open ? 'none' : '';
  if (log) log.style.display = open ? '' : 'none';
  if (endBtn) endBtn.style.display = open ? '' : 'none';
  if (label) {
    label.style.display = open ? '' : 'none';
    label.textContent = open ? ('Core #' + fcGetCoreSessionDisplayNo()) : '';
  }
  if (open) return;
  const today = new Date().toISOString().split('T')[0];
  const cdDateEl = document.getElementById('fc_cd_date');
  if (cdDateEl && !cdDateEl.value) cdDateEl.value = today;
  if (typeof _autoFillTech === 'function') _autoFillTech();
  if (typeof loadCoreTrack === 'function') loadCoreTrack();
  if (typeof fcRefreshCoreSessionNo === 'function') fcRefreshCoreSessionNo();
}

function fcSetModuleMode(mode) {
  _fcModuleMode = mode || 'event';
  ['event', 'proctor', 'foc', 'core'].forEach(m => {
    const btn = document.getElementById('fcmode-' + m);
    if (btn) btn.classList.toggle('active', m === _fcModuleMode);
  });
  const proctorEl = document.getElementById('fc_proctor_state');
  const focEl = document.getElementById('fc_foc_state');
  const coreEl = document.getElementById('fc_core_state');
  const startEl = document.getElementById('fc_start_state');
  const activeEl = document.getElementById('fc_active_state');
  const densWrap = document.getElementById('fc_density_records');
  const labonlyEl = document.getElementById('fc_labonly_state');

  const showLib = _fcModuleMode !== 'event';
  if (proctorEl) proctorEl.style.display = _fcModuleMode === 'proctor' ? '' : 'none';
  if (focEl) focEl.style.display = _fcModuleMode === 'foc' ? '' : 'none';
  if (coreEl) coreEl.style.display = _fcModuleMode === 'core' ? '' : 'none';

  const banner = document.getElementById('fc_session_banner');
  const link = document.getElementById('fc_module_test_link');
  const linkNo = document.getElementById('fc_module_test_no');
  const hasActiveTest = !!(activeFC_testNo && activeFC_sessionId);
  if (link) {
    link.style.display = (showLib && hasActiveTest) ? '' : 'none';
    if (linkNo) linkNo.textContent = activeFC_testNo || '';
  }
  if (showLib) {
    if (startEl) startEl.style.display = 'none';
    if (activeEl) activeEl.style.display = 'none';
    if (densWrap) densWrap.style.display = 'none';
    if (labonlyEl) labonlyEl.style.display = 'none';
  } else {
    if (densWrap) densWrap.style.display = '';
    if (fcCoreSessionOpen()) {
      if (startEl) startEl.style.display = '';
      if (activeEl) activeEl.style.display = 'none';
      if (labonlyEl) labonlyEl.style.display = 'none';
      if (banner) banner.style.display = 'none';
    } else if (hasActiveTest) {
      if (startEl) startEl.style.display = 'none';
      if (activeEl) activeEl.style.display = '';
      if (labonlyEl) labonlyEl.style.display = 'none';
      if (banner) banner.style.display = 'flex';
    } else if (typeof _fcLabonlyOpen !== 'undefined' && _fcLabonlyOpen) {
      if (startEl) startEl.style.display = 'none';
      if (activeEl) activeEl.style.display = 'none';
      if (labonlyEl) labonlyEl.style.display = '';
    } else {
      if (startEl) startEl.style.display = '';
      if (activeEl) activeEl.style.display = 'none';
      if (labonlyEl) labonlyEl.style.display = 'none';
    }
  }

  if (_fcModuleMode === 'proctor') {
    fcRenderProctorList();
    if (!_fcProctorEditId) fcProctorNew();
    else fcProctorLoad(_fcProctorEditId);
  }
  if (_fcModuleMode === 'foc') {
    if (!_fcFocEditId) _fcFocEditId = FC_HISTORICAL_FAMILY_ID;
    fcRenderFocFamilyList();
    fcRenderFocDetail();
  }
  if (_fcModuleMode === 'core') fcRefreshCoreScreen();
}

function fcProctorNum(v) {
  const n = parseFloat(v);
  return isNaN(n) ? null : n;
}
function fcProctorRound(n, d) {
  if (n == null || isNaN(n)) return null;
  const f = Math.pow(10, d);
  return Math.round(n * f) / f;
}

/** Default mold volume (cu.ft.) by AASHTO method letter. */
function fcProctorDefaultMoldVolume(spec) {
  const s = String(spec || '');
  // Methods A/B use 4" mold (~1/30); C/D use 6" mold (~0.075)
  if (/Method\s*[CD]/i.test(s)) return 0.075;
  return 0.0333;
}

function fcProctorOnSpecChange() {
  const spec = document.getElementById('pr_spec')?.value;
  const vol = fcProctorDefaultMoldVolume(spec);
  document.querySelectorAll('#pr_points_body .pr-vol').forEach(inp => {
    if (!inp.value) inp.value = String(vol);
  });
  const editor = document.getElementById('fcProctorEditor');
  if (editor) editor.setAttribute('data-r18-test', /T[\s\-]?180/i.test(spec || '') ? 'field_proctor_t180' : 'field_proctor_t99');
  fcProctorRecalc();
}

/**
 * Corrected dry density (pcf) per AASHTO T 224 / ASTM D4718 oversize correction.
 * Pc = percent oversize by dry mass; Gm = bulk SG of oversize; γw = 62.4 pcf.
 */
function fcProctorCorrectDryDensity(dryFine, pctOversize, bulkSg) {
  const df = fcProctorNum(dryFine);
  if (df == null) return null;
  const pc = fcProctorNum(pctOversize) || 0;
  const gm = fcProctorNum(bulkSg);
  if (pc <= 0 || gm == null || gm <= 0) return fcProctorRound(df, 1);
  const gammaW = 62.4;
  const corr = (100 * df) / (100 - pc + (df * pc) / (gm * gammaW));
  return fcProctorRound(corr, 1);
}

function fcProctorComputePoint(raw, meta) {
  const moldSoil = fcProctorNum(raw.moldSoil);
  const mold = fcProctorNum(raw.mold);
  const vol = fcProctorNum(raw.moldVolume);
  const wtWet = fcProctorNum(raw.wtWetTare);
  const wtDry = fcProctorNum(raw.wtDryTare);
  const tare = fcProctorNum(raw.tare);

  let wetDensity = null;
  if (moldSoil != null && mold != null && vol != null && vol > 0) {
    wetDensity = fcProctorRound((moldSoil - mold) / vol, 1);
  }

  let moisture = null;
  if (wtWet != null && wtDry != null && tare != null) {
    const drySoil = wtDry - tare;
    if (drySoil > 0) moisture = fcProctorRound(((wtWet - wtDry) / drySoil) * 100, 1);
  }

  let dryFine = null;
  if (wetDensity != null && moisture != null) {
    dryFine = wetDensity / (1 + moisture / 100);
  }

  const dryDensity = fcProctorCorrectDryDensity(dryFine, meta.pctOversize, meta.bulkSg);

  return {
    moldSoil, mold, moldVolume: vol,
    wtWetTare: wtWet, wtDryTare: wtDry, tare,
    wetDensity, moisture,
    dryFine: fcProctorRound(dryFine, 1),
    dryDensity,
  };
}

function fcProctorQuadraticFit(pts) {
  // Least-squares y = a x^2 + b x + c
  const n = pts.length;
  if (n < 3) return null;
  let Sx=0, Sx2=0, Sx3=0, Sx4=0, Sy=0, Sxy=0, Sx2y=0;
  pts.forEach(p => {
    const x = p.moisture, y = p.dryDensity;
    const x2 = x * x;
    Sx += x; Sx2 += x2; Sx3 += x2 * x; Sx4 += x2 * x2;
    Sy += y; Sxy += x * y; Sx2y += x2 * y;
  });
  // Solve 3x3 normal equations
  const A = [
    [Sx4, Sx3, Sx2],
    [Sx3, Sx2, Sx],
    [Sx2, Sx, n],
  ];
  const B = [Sx2y, Sxy, Sy];
  // Gauss-Jordan
  const M = A.map((row, i) => row.concat([B[i]]));
  for (let col = 0; col < 3; col++) {
    let piv = col;
    for (let r = col + 1; r < 3; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    if (Math.abs(M[piv][col]) < 1e-12) return null;
    if (piv !== col) { const tmp = M[col]; M[col] = M[piv]; M[piv] = tmp; }
    const div = M[col][col];
    for (let c = col; c < 4; c++) M[col][c] /= div;
    for (let r = 0; r < 3; r++) {
      if (r === col) continue;
      const f = M[r][col];
      for (let c = col; c < 4; c++) M[r][c] -= f * M[col][c];
    }
  }
  return { a: M[0][3], b: M[1][3], c: M[2][3] };
}

function fcProctorComputePeak(points) {
  const pts = (points || [])
    .map(p => ({
      moisture: parseFloat(p.moisture),
      dryDensity: parseFloat(p.dryDensity),
      wetDensity: parseFloat(p.wetDensity),
    }))
    .filter(p => !isNaN(p.moisture) && !isNaN(p.dryDensity) && p.dryDensity > 0)
    .sort((a, b) => a.moisture - b.moisture);
  if (!pts.length) return { maxDry: null, optMoist: null, points: pts, fit: null };
  let peakIdx = 0;
  pts.forEach((p, i) => { if (p.dryDensity > pts[peakIdx].dryDensity) peakIdx = i; });
  let maxDry = pts[peakIdx].dryDensity;
  let optMoist = pts[peakIdx].moisture;
  let fit = null;

  // 1) Exact parabola through peak ± neighbors (standard Proctor peak fit)
  if (peakIdx > 0 && peakIdx < pts.length - 1) {
    const p0 = pts[peakIdx - 1], p1 = pts[peakIdx], p2 = pts[peakIdx + 1];
    const x1 = p0.moisture, y1 = p0.dryDensity;
    const x2 = p1.moisture, y2 = p1.dryDensity;
    const x3 = p2.moisture, y3 = p2.dryDensity;
    const denom = (x1 - x2) * (x1 - x3) * (x2 - x3);
    if (denom) {
      const a = (x3 * (y2 - y1) + x2 * (y1 - y3) + x1 * (y3 - y2)) / denom;
      const b = (x3 * x3 * (y1 - y2) + x2 * x2 * (y3 - y1) + x1 * x1 * (y2 - y3)) / denom;
      if (a < 0) {
        const vertex = -b / (2 * a);
        const c2 = y1 - a * x1 * x1 - b * x1;
        if (vertex >= x1 && vertex <= x3) {
          optMoist = vertex;
          maxDry = a * vertex * vertex + b * vertex + c2;
          fit = { a, b, c: c2, method: '3-point' };
        }
      }
    }
  }

  // 2) If 3-point unavailable, take max of smooth cubic spline through points
  if (!fit && pts.length >= 3) {
    const smooth = fcProctorSmoothSamples(pts, { step: 0.02 });
    if (smooth.samples && smooth.samples.length) {
      let best = smooth.samples[0];
      smooth.samples.forEach(s => { if (s.d > best.d) best = s; });
      if (best && best.d >= pts[peakIdx].dryDensity - 0.05) {
        optMoist = best.m;
        maxDry = best.d;
        fit = { method: 'spline-max' };
      }
    }
  }

  return {
    maxDry: Math.round(maxDry * 10) / 10,
    optMoist: Math.round(optMoist * 10) / 10,
    points: pts,
    fit,
  };
}

function fcProctorMetaFromForm() {
  return {
    curveNo: (document.getElementById('pr_curve_no')?.value || '').trim(),
    spec: document.getElementById('pr_spec')?.value || '',
    soilGs: fcProctorNum(document.getElementById('pr_gs')?.value),
    zavGs: fcProctorNum(document.getElementById('pr_zav_gs')?.value),
    oversizeByRatio: !!document.getElementById('pr_oversize_ratio')?.checked,
    pctOversize: fcProctorNum(document.getElementById('pr_pct_oversize')?.value) || 0,
    pct200: fcProctorNum(document.getElementById('pr_pct_200')?.value),
    bulkSg: fcProctorNum(document.getElementById('pr_bulk_sg')?.value),
  };
}

function fcProctorReadPointsFromForm() {
  const meta = fcProctorMetaFromForm();
  const points = [];
  for (let i = 0; i < 6; i++) {
    const raw = {
      moldSoil: document.getElementById('pr_ms_' + i)?.value,
      mold: document.getElementById('pr_m_' + i)?.value,
      moldVolume: document.getElementById('pr_vol_' + i)?.value,
      wtWetTare: document.getElementById('pr_ww_' + i)?.value,
      wtDryTare: document.getElementById('pr_wd_' + i)?.value,
      tare: document.getElementById('pr_t_' + i)?.value,
    };
    const hasWeights = ['moldSoil','mold','wtWetTare','wtDryTare','tare'].some(k => String(raw[k] || '').trim() !== '');
    if (!hasWeights) {
      const prev = (_fcProctorLoadedPoints || [])[i] || {};
      if (prev.moisture != null && prev.dryDensity != null) {
        points.push({
          pointNo: i + 1,
          moldSoil: null, mold: null, moldVolume: fcProctorNum(raw.moldVolume),
          wtWetTare: null, wtDryTare: null, tare: null,
          wetDensity: prev.wetDensity ?? null,
          moisture: prev.moisture,
          dryFine: prev.dryFine ?? null,
          dryDensity: prev.dryDensity,
          legacy: true,
        });
      } else {
        points.push({ pointNo: i + 1, moldVolume: fcProctorNum(raw.moldVolume) });
      }
      continue;
    }
    const calc = fcProctorComputePoint(raw, meta);
    points.push({ pointNo: i + 1, ...calc });
  }
  return points;
}

function fcProctorRenderGrid(points, defaults) {
  const body = document.getElementById('pr_points_body');
  if (!body) return;
  const defVol = defaults?.moldVolume != null ? defaults.moldVolume : fcProctorDefaultMoldVolume(document.getElementById('pr_spec')?.value);
  const pts = [];
  for (let i = 0; i < 6; i++) pts.push((points && points[i]) || {});

  const inputRow = (label, cls, key, step) => {
    let cells = `<td class="pr-row-lbl">${label}</td>`;
    for (let i = 0; i < 6; i++) {
      let val = pts[i][key];
      if ((val == null || val === '') && key === 'moldVolume') val = defVol;
      const v = (val == null || val === '') ? '' : val;
      cells += `<td><input id="pr_${cls}_${i}" class="pr-${cls}" type="number" step="${step}" value="${v}" oninput="fcProctorRecalc()"></td>`;
    }
    return `<tr>${cells}</tr>`;
  };
  const calcRow = (label, cls) => {
    let cells = `<td class="pr-row-lbl">${label}</td>`;
    for (let i = 0; i < 6; i++) {
      cells += `<td><div class="pr-calc" id="pr_calc_${cls}_${i}">—</div></td>`;
    }
    return `<tr>${cells}</tr>`;
  };

  body.innerHTML =
    inputRow('Wt. mold + soil (lbs.)', 'ms', 'moldSoil', '0.01') +
    inputRow('Wt. mold (lbs.)', 'm', 'mold', '0.01') +
    inputRow('Mold volume (cu. ft.)', 'vol', 'moldVolume', '0.0001') +
    calcRow('Wet density (pcf)', 'wet') +
    `<tr class="pr-sep"><td colspan="7"></td></tr>` +
    inputRow('Wt. w+t (gms.)', 'ww', 'wtWetTare', '0.01') +
    inputRow('Wt. d+t (gms.)', 'wd', 'wtDryTare', '0.01') +
    inputRow('Tare (gms.)', 't', 'tare', '0.01') +
    calcRow('Moisture (%)', 'moist') +
    calcRow('Corr. dry density (pcf)', 'dry');
}

function fcProctorUpdateCalcCells(points) {
  for (let i = 0; i < 6; i++) {
    const pt = points[i] || {};
    const set = (id, v, suffix) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = (v == null || isNaN(v)) ? '—' : (Number(v).toFixed(1) + (suffix || ''));
    };
    set('pr_wet_' + i, pt.wetDensity);
    set('pr_moist_' + i, pt.moisture);
    set('pr_dry_' + i, pt.dryDensity);
  }
}

function fcProctorRecalc() {
  const points = fcProctorReadPointsFromForm();
  fcProctorUpdateCalcCells(points);
  const peak = fcProctorComputePeak(points);
  const maxEl = document.getElementById('pr_max_dry');
  const optEl = document.getElementById('pr_opt_moist');
  if (maxEl) maxEl.textContent = peak.maxDry != null ? peak.maxDry.toFixed(1) + ' pcf' : '—';
  if (optEl) optEl.textContent = peak.optMoist != null ? peak.optMoist.toFixed(1) + ' %' : '—';
  const meta = fcProctorMetaFromForm();
  fcProctorDrawChart(peak, meta);
  return { points, peak, meta };
}

function fcProctorDrawChart(peak, meta) {
  const svg = document.getElementById('prCurveSvg');
  if (!svg) return;
  const pts = peak?.points || [];
  let xMin = 4, xMax = 18, yMin = 105, yMax = 130;
  if (pts.length) {
    const ms = pts.map(p => p.moisture);
    const ds = pts.map(p => p.dryDensity);
    if (peak?.maxDry != null) ds.push(peak.maxDry);
    if (peak?.optMoist != null) ms.push(peak.optMoist);
    const m0 = Math.min(...ms), m1 = Math.max(...ms);
    const d0 = Math.min(...ds), d1 = Math.max(...ds);
    xMin = Math.max(0, Math.floor(m0 - 2));
    xMax = Math.ceil(m1 + 2);
    yMin = Math.floor(d0 - 4);
    yMax = Math.ceil(d1 + 4);
    if (yMax - yMin < 12) { yMin -= 4; yMax += 4; }
  }
  xMin = Math.floor(xMin);
  xMax = Math.ceil(xMax);
  yMin = Math.floor(yMin);
  yMax = Math.ceil(yMax);
  const zavGs = meta?.zavGs || meta?.soilGs;
  const frame = fcSquareChartFrame(xMin, xMax, yMin, yMax);
  const { W, H, ml, mt, plotW, plotH } = frame;
  const xScale = frame.x;
  const yScale = frame.y;
  let g = fcChartGrid(frame, xMin, xMax, yMin, yMax, 'Water content, %', 'Dry density, pcf');

  // Zero air voids curve
  if (zavGs && zavGs > 1) {
    const zavPts = [];
    for (let m = xMin; m <= xMax + 0.001; m += 0.1) {
      const d = (zavGs * 62.4) / (1 + (m / 100) * zavGs);
      if (d >= yMin - 2 && d <= yMax + 2) zavPts.push(`${xScale(m).toFixed(2)},${yScale(d).toFixed(2)}`);
    }
    if (zavPts.length > 1) {
      g += `<path d="M ${zavPts.join(' L ')}" fill="none" stroke="#94a3b8" stroke-width="1.2" stroke-dasharray="4 3"/>`;
      g += `<text x="${ml+plotW-6}" y="${mt+14}" font-size="9" fill="#64748b" text-anchor="end">ZAV</text>`;
    }
  }

  // Smooth cubic-spline Proctor curve through lab points
  if (pts.length >= 2) {
    const smooth = fcProctorSmoothSamples(pts, {
      maxDry: peak?.maxDry,
      optMoist: peak?.optMoist,
      step: 0.05,
    });
    if (smooth.samples.length > 1) {
      const path = smooth.samples.map(s => `${xScale(s.m).toFixed(2)},${yScale(s.d).toFixed(2)}`).join(' L ');
      g += `<path d="M ${path}" fill="none" stroke="#0f172a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`;
    }
  }

  // Lab points — open circles like a report
  pts.forEach(p => {
    g += `<circle cx="${xScale(p.moisture)}" cy="${yScale(p.dryDensity)}" r="4" fill="#ffffff" stroke="#0f172a" stroke-width="1.6"/>`;
  });

  // Peak callout
  if (peak?.maxDry != null && peak?.optMoist != null && pts.length >= 2) {
    const px = xScale(peak.optMoist);
    const py = yScale(peak.maxDry);
    g += `<circle cx="${px}" cy="${py}" r="3" fill="#c47c2a" stroke="#fff" stroke-width="1"/>`;
    const label = `${peak.optMoist.toFixed(1)}%, ${peak.maxDry.toFixed(1)} pcf`;
    const boxW = Math.max(118, label.length * 6.2);
    const boxH = 20;
    let bx = px - boxW / 2;
    let by = py - 28;
    if (bx < ml + 2) bx = ml + 2;
    if (bx + boxW > ml + plotW - 2) bx = ml + plotW - boxW - 2;
    if (by < mt + 2) by = py + 12;
    g += `<rect x="${bx}" y="${by}" width="${boxW}" height="${boxH}" rx="3" fill="#ffffff" stroke="#0f172a" stroke-width="1"/>`;
    g += `<text x="${bx + boxW / 2}" y="${by + 14}" font-size="11" fill="#0f172a" text-anchor="middle" font-family="ui-sans-serif,system-ui,sans-serif">${label}</text>`;
  }

  svg.innerHTML = g;
  fcApplyChartFrame(svg, frame);
}

function fcProctorNew() {
  _fcProctorEditId = null;
  _fcProctorLoadedPoints = [];
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ''; };
  const setCheck = (id, on) => { const el = document.getElementById(id); if (el) el.checked = !!on; };
  set('pr_name', '');
  set('pr_contract', '');
  set('pr_material', '');
  set('pr_source', '');
  set('pr_date', new Date().toISOString().slice(0, 10));
  set('pr_tech', '');
  set('pr_curve_no', '');
  set('pr_spec', 'AASHTO T 99 Method C');
  set('pr_gs', '');
  set('pr_zav_gs', '');
  setCheck('pr_oversize_ratio', false);
  set('pr_pct_oversize', '0');
  set('pr_pct_200', '');
  set('pr_bulk_sg', '');
  if (typeof currentUser !== 'undefined' && currentUser?.name) {
    const parts = String(currentUser.name).trim().split(/\s+/);
    set('pr_tech', parts[parts.length - 1] || currentUser.name);
  }
  fcProctorRenderGrid([], { moldVolume: fcProctorDefaultMoldVolume('AASHTO T 99 Method C') });
  const st = document.getElementById('pr_status_lbl');
  if (st) { st.textContent = 'Draft'; st.style.color = 'var(--muted)'; }
  fcProctorRecalc();
  fcRenderProctorList();
}

function fcRenderProctorList() {
  const el = document.getElementById('fcProctorList');
  if (!el) return;
  const list = fcLoadProctors().slice().sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  if (!list.length) {
    el.innerHTML = '<div class="hub-empty">No proctors yet. Tap New Proctor.</div>';
    return;
  }
  el.innerHTML = list.map(p => {
    const active = p.id === _fcProctorEditId ? ' active' : '';
    const badge = p.status === 'complete'
      ? '<span class="fc-badge complete">COMPLETE</span>'
      : '<span class="fc-badge draft">DRAFT</span>';
    const peak = (p.maxDry != null) ? `${p.maxDry} pcf @ ${p.optMoist}%` : 'Incomplete curve';
    const curve = p.curveNo ? `Curve ${p.curveNo} · ` : '';
    return `<button type="button" class="fc-proctor-item${active}" onclick="fcProctorLoad('${p.id}')">` +
      `<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;"><strong>${(p.name || 'Untitled').replace(/</g,'&lt;')}</strong>${badge}</div>` +
      `<div class="meta">${curve}${peak}<br>${(p.spec || 'Proctor')} · ${(p.contract || '—')}</div></button>`;
  }).join('');
}

function fcProctorLoad(id) {
  const p = fcLoadProctors().find(x => x.id === id);
  if (!p) return;
  _fcProctorEditId = id;
  _fcProctorLoadedPoints = (p.points || []).slice(0, 6);
  const set = (i, v) => { const el = document.getElementById(i); if (el) el.value = v ?? ''; };
  const setCheck = (i, on) => { const el = document.getElementById(i); if (el) el.checked = !!on; };
  set('pr_name', p.name);
  set('pr_contract', p.contract);
  set('pr_material', p.material);
  set('pr_source', p.source);
  set('pr_date', p.date);
  set('pr_tech', p.tech);
  set('pr_curve_no', p.curveNo || '');
  set('pr_spec', p.spec || 'AASHTO T 99 Method C');
  set('pr_gs', p.soilGs != null ? p.soilGs : '');
  set('pr_zav_gs', p.zavGs != null ? p.zavGs : '');
  setCheck('pr_oversize_ratio', !!p.oversizeByRatio);
  set('pr_pct_oversize', p.pctOversize != null ? p.pctOversize : 0);
  set('pr_pct_200', p.pct200 != null ? p.pct200 : '');
  set('pr_bulk_sg', p.bulkSg != null ? p.bulkSg : '');
  // Migrate legacy moisture/wet/dry-only points into new grid shape
  const pts = (p.points || []).map(pt => {
    if (pt && (pt.moldSoil != null || pt.wtWetTare != null || pt.mold != null)) return pt;
    return {
      moldSoil: null, mold: null, moldVolume: null,
      wtWetTare: null, wtDryTare: null, tare: null,
      wetDensity: pt?.wetDensity ?? null,
      moisture: pt?.moisture ?? null,
      dryDensity: pt?.dryDensity ?? null,
      // keep direct values visible via calc cells after one recalc path:
      _legacy: true,
    };
  });
  fcProctorRenderGrid(pts, { moldVolume: fcProctorDefaultMoldVolume(p.spec) });
  // If legacy-only points, seed moisture/wet/dry into calc display by writing synthetic raw? 
  // Better: for legacy, put moisture/dry into a compatibility fill after render.
  pts.forEach((pt, i) => {
    if (!pt || !pt._legacy) return;
    // no raw weights — leave inputs blank; show legacy results in calc cells after recalc won't have them.
    // Store on dataset for display pass:
  });
  const st = document.getElementById('pr_status_lbl');
  if (st) {
    st.textContent = p.status === 'complete' ? 'Complete' : 'Draft';
    st.style.color = p.status === 'complete' ? 'var(--green2)' : 'var(--muted)';
  }
  const result = fcProctorRecalc();
  // Overlay legacy computed values when no raw weights exist
  pts.forEach((pt, i) => {
    if (!pt || (pt.moldSoil != null || pt.wtWetTare != null)) return;
    if (pt.wetDensity != null) {
      const el = document.getElementById('pr_calc_wet_' + i);
      if (el) el.textContent = Number(pt.wetDensity).toFixed(1);
    }
    if (pt.moisture != null) {
      const el = document.getElementById('pr_calc_moist_' + i);
      if (el) el.textContent = Number(pt.moisture).toFixed(1);
    }
    if (pt.dryDensity != null) {
      const el = document.getElementById('pr_calc_dry_' + i);
      if (el) el.textContent = Number(pt.dryDensity).toFixed(1);
    }
  });
  // If all legacy, draw chart from stored peak points
  if (pts.some(pt => pt && pt._legacy && pt.dryDensity != null)) {
    const legacyPts = pts.filter(pt => pt && pt.moisture != null && pt.dryDensity != null)
      .map(pt => ({ moisture: pt.moisture, dryDensity: pt.dryDensity, wetDensity: pt.wetDensity }));
    if (legacyPts.length) {
      const peak = fcProctorComputePeak(legacyPts);
      const maxEl = document.getElementById('pr_max_dry');
      const optEl = document.getElementById('pr_opt_moist');
      if (maxEl && peak.maxDry != null) maxEl.textContent = peak.maxDry.toFixed(1) + ' pcf';
      if (optEl && peak.optMoist != null) optEl.textContent = peak.optMoist.toFixed(1) + ' %';
      fcProctorDrawChart(peak, fcProctorMetaFromForm());
    }
  }
  fcRenderProctorList();
}

function fcProctorSave(markComplete) {
  const name = (document.getElementById('pr_name')?.value || '').trim();
  if (!name) { showToast('Enter a proctor name / ID', 'error'); return; }
  const { points, peak, meta } = fcProctorRecalc();
  const usable = points.filter(p => p.moisture != null && p.dryDensity != null);
  if (markComplete) {
    if (peak.maxDry == null || peak.optMoist == null || usable.length < 3) {
      showToast('Need at least 3 completed points (mold + moisture cans) to complete', 'error');
      return;
    }
  }
  const list = fcLoadProctors();
  const now = new Date().toISOString();
  let row = list.find(x => x.id === _fcProctorEditId);
  const payload = {
    id: row?.id || fcUid(),
    name,
    contract: (document.getElementById('pr_contract')?.value || '').trim(),
    material: (document.getElementById('pr_material')?.value || '').trim(),
    source: (document.getElementById('pr_source')?.value || '').trim(),
    date: document.getElementById('pr_date')?.value || now.slice(0, 10),
    tech: (document.getElementById('pr_tech')?.value || '').trim(),
    curveNo: meta.curveNo,
    spec: meta.spec,
    soilGs: meta.soilGs,
    zavGs: meta.zavGs,
    oversizeByRatio: meta.oversizeByRatio,
    pctOversize: meta.pctOversize,
    pct200: meta.pct200,
    bulkSg: meta.bulkSg,
    points,
    maxDry: peak.maxDry,
    optMoist: peak.optMoist,
    status: markComplete ? 'complete' : (row?.status === 'complete' ? 'complete' : 'draft'),
    familyId: row?.familyId || null,
    createdAt: row?.createdAt || now,
    updatedAt: now,
  };
  if (typeof R18Methods !== 'undefined' && R18Methods.detectTests) {
    payload.r18_tests = R18Methods.detectTests(payload);
  }
  if (row) Object.assign(row, payload);
  else list.unshift(payload);
  fcSaveProctors(list);
  _fcProctorEditId = payload.id;
  _fcProctorLoadedPoints = payload.points || [];
  fcRenderProctorList();
  fcProctorLoad(payload.id);
  showToast(markComplete ? 'Proctor marked complete ✓' : 'Proctor draft saved ✓', 'success');
  if (markComplete) fcPromptAddToFamily(payload.id);
}

function fcProctorDelete() {
  if (!_fcProctorEditId) { fcProctorNew(); return; }
  if (!confirm('Delete this proctor?')) return;
  const id = _fcProctorEditId;
  fcSaveProctors(fcLoadProctors().filter(p => p.id !== id));
  const families = fcLoadFamilies();
  families.forEach(f => {
    f.curves = (f.curves || []).filter(c => c.proctorId !== id);
  });
  fcSaveFamilies(families);
  _fcProctorEditId = null;
  fcProctorNew();
  showToast('Proctor deleted', 'info');
}

function fcFocCurveFromProctor(p) {
  return {
    id: fcUid(),
    proctorId: p.id,
    label: p.name,
    maxDry: p.maxDry,
    optMoist: p.optMoist,
    points: p.points || [],
  };
}

/** Prefer live proctor data so family charts stay in sync after edits. */
function fcFocResolveCurve(c) {
  if (!c) return c;
  const p = (fcLoadProctors() || []).find(x => x.id === c.proctorId);
  if (!p) return c;
  return {
    ...c,
    label: p.name || c.label,
    maxDry: p.maxDry != null ? p.maxDry : c.maxDry,
    optMoist: p.optMoist != null ? p.optMoist : c.optMoist,
    points: (p.points && p.points.length) ? p.points : (c.points || []),
  };
}

function fcFocAddProctorToFamily(families, family, p) {
  if (!family || !p) return { added: false, reason: 'missing' };
  family.curves = family.curves || [];
  if (family.curves.some(c => c.proctorId === p.id)) {
    return { added: false, reason: 'duplicate' };
  }
  family.curves.push(fcFocCurveFromProctor(p));
  family.updatedAt = new Date().toISOString();
  return { added: true, reason: 'ok' };
}

function fcFocLinkProctor(proctorId, familyId) {
  const proctors = fcLoadProctors();
  const pr = proctors.find(x => x.id === proctorId);
  if (pr) {
    pr.familyId = familyId;
    pr.updatedAt = new Date().toISOString();
    fcSaveProctors(proctors);
  }
}

function fcAddFamilySelectChanged() {
  const sel = document.getElementById('fcAddFamilySelect');
  const nn = document.getElementById('fcAddFamilyNewName');
  if (sel && sel.value && nn) nn.value = '';
}

function fcAddFamilyNameChanged() {
  const sel = document.getElementById('fcAddFamilySelect');
  const nn = document.getElementById('fcAddFamilyNewName');
  if (sel && nn && String(nn.value || '').trim()) sel.value = '';
}

function fcPromptAddToFamily(proctorId) {
  _fcPendingFamilyProctorId = proctorId;
  const p = fcLoadProctors().find(x => x.id === proctorId);
  const msg = document.getElementById('fcAddFamilyMsg');
  if (msg && p) {
    msg.textContent = `“${p.name}” is complete (${p.maxDry} pcf @ ${p.optMoist}%). Add it to a Family of Curves?`;
  }
  const families = fcLoadFamilies();
  const suggested = families.find(f => f.id === _fcSuggestedFamilyId);
  const ordered = suggested
    ? [suggested].concat(families.filter(f => f.id !== suggested.id))
    : families;
  const sel = document.getElementById('fcAddFamilySelect');
  if (sel) {
    sel.innerHTML = '<option value="">— Select family —</option>' +
      ordered.map(f => {
        const n = (f.curves || []).length;
        return `<option value="${f.id}">${(f.name || 'Untitled').replace(/</g,'&lt;')} (${n} curve${n === 1 ? '' : 's'})</option>`;
      }).join('');
  }
  const nn = document.getElementById('fcAddFamilyNewName');
  // If families already exist, pre-select the newest so a second proctor APPENDS
  // instead of silently creating another one-curve family.
  if (ordered.length) {
    if (sel) sel.value = ordered[0].id;
    if (nn) nn.value = '';
  } else if (nn) {
    nn.value = p ? `${p.contract || 'Family'} — ${p.material || p.name}` : '';
  }
  const modal = document.getElementById('fcAddFamilyModal');
  if (modal) modal.classList.add('open');
}

function fcCloseAddFamilyModal() {
  _fcPendingFamilyProctorId = null;
  document.getElementById('fcAddFamilyModal')?.classList.remove('open');
}

function fcConfirmAddToFamily() {
  const proctorId = _fcPendingFamilyProctorId;
  if (!proctorId) { fcCloseAddFamilyModal(); return; }
  const p = fcLoadProctors().find(x => x.id === proctorId);
  if (!p) { fcCloseAddFamilyModal(); return; }
  const familyId = document.getElementById('fcAddFamilySelect')?.value || '';
  const newName = (document.getElementById('fcAddFamilyNewName')?.value || '').trim();
  const families = fcLoadFamilies();

  let family = null;
  if (familyId) family = families.find(f => f.id === familyId) || null;
  // Match by name so typing an existing family name appends instead of duplicating
  if (!family && newName) {
    const key = newName.toLowerCase();
    family = families.find(f => (f.name || '').trim().toLowerCase() === key) || null;
  }
  if (!family) {
    if (!newName && !familyId) {
      showToast('Select an existing family or enter a new family name', 'error');
      return;
    }
    family = {
      id: fcUid(),
      name: newName || (p.contract ? (p.contract + ' Family') : 'New Family'),
      contract: p.contract || '',
      material: p.material || '',
      notes: '',
      curves: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    families.unshift(family);
  }

  const result = fcFocAddProctorToFamily(families, family, p);
  if (result.reason === 'duplicate') {
    showToast('That proctor is already in this family', 'info');
  }
  fcFocLinkProctor(p.id, family.id);
  fcSaveFamilies(families);
  fcCloseAddFamilyModal();
  const n = (family.curves || []).length;
  showToast(result.added
    ? `Added to “${family.name}” (${n} curve${n === 1 ? '' : 's'}) ✓`
    : `Opened “${family.name}” (${n} curve${n === 1 ? '' : 's'})`, 'success');
  _fcFocEditId = family.id;
  fcSetModuleMode('foc');
}

function fcFocNewFamily() {
  const name = prompt('Family name:', 'New Family of Curves');
  if (name == null) return;
  const trimmed = name.trim();
  if (!trimmed) return;
  const families = fcLoadFamilies();
  const family = {
    id: fcUid(),
    name: trimmed,
    contract: '',
    material: '',
    notes: '',
    curves: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  families.unshift(family);
  fcSaveFamilies(families);
  _fcFocEditId = family.id;
  fcRenderFocFamilyList();
  fcRenderFocDetail();
}

function fcRenderFocFamilyList() {
  const el = document.getElementById('fcFocFamilyList');
  if (!el) return;
  const all = fcLoadFamilies();
  const list = all.filter(f => f.builtin).concat(
    all.filter(f => !f.builtin).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
  );
  if (!list.length) {
    el.innerHTML = '<div class="hub-empty">No families yet. Create one, or complete a proctor and add it.</div>';
    return;
  }
  el.innerHTML = list.map(f => {
    const active = f.id === _fcFocEditId ? ' active' : '';
    const n = (f.curves || []).length;
    return `<button type="button" class="fc-proctor-item${active}" onclick="_fcFocEditId='${f.id}';fcRenderFocFamilyList();fcRenderFocDetail();">` +
      `<strong>${(f.name || 'Untitled').replace(/</g,'&lt;')}</strong>` +
      `<div class="meta">${n} curve${n === 1 ? '' : 's'} · ${(f.contract || '—')} · ${(f.material || '—')}</div></button>`;
  }).join('');
}

function fcRenderFocDetail() {
  const family = fcLoadFamilies().find(f => f.id === _fcFocEditId);
  const title = document.getElementById('fcFocDetailTitle');
  const meta = document.getElementById('fcFocDetailMeta');
  const chart = document.getElementById('fcFocChartWrap');
  const table = document.getElementById('fcFocCurvesTable');
  const addRow = document.getElementById('fcFocAddRow');
  const empty = document.getElementById('fcFocEmptyHint');
  if (!family) {
    if (title) title.textContent = 'Select or create a family';
    if (meta) meta.style.display = 'none';
    if (chart) chart.style.display = 'none';
    if (table) { table.style.display = 'none'; table.innerHTML = ''; }
    if (addRow) addRow.style.display = 'none';
    if (empty) empty.style.display = '';
    return;
  }
  if (title) title.textContent = family.name || 'Family';
  if (meta) meta.style.display = '';
  if (chart) chart.style.display = '';
  if (table) table.style.display = '';
  if (addRow) addRow.style.display = '';
  if (empty) empty.style.display = 'none';
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ''; };
  set('foc_name', family.name);
  set('foc_contract', family.contract);
  set('foc_material', family.material);
  set('foc_notes', family.notes);
  const nameEl = document.getElementById('foc_name');
  if (nameEl) nameEl.readOnly = !!family.locked;
  const delBtn = document.getElementById('fcFocDeleteBtn');
  if (delBtn) delBtn.style.display = family.locked ? 'none' : '';
  // available proctors
  const sel = document.getElementById('foc_add_proctor');
  if (sel) {
    const used = new Set((family.curves || []).map(c => c.proctorId));
    const avail = fcLoadProctors().filter(p => p.status === 'complete' && !used.has(p.id));
    sel.innerHTML = avail.length
      ? avail.map(p => `<option value="${p.id}">${(p.name || 'Proctor').replace(/</g,'&lt;')} — ${p.maxDry} pcf @ ${p.optMoist}%</option>`).join('')
      : '<option value="">No completed proctors available</option>';
  }
  if (table) {
    const curves = (family.curves || []).map(fcFocResolveCurve);
    if (!curves.length) {
      table.innerHTML = '<div class="hub-empty" style="padding:16px;">No curves yet — add a completed proctor below.</div>';
    } else {
      table.innerHTML = `<div style="font-family:var(--mono);font-size:9px;letter-spacing:1px;color:var(--muted);margin-bottom:8px;">CURVES IN THIS FAMILY (${curves.length})</div>` +
        curves.map((c, idx) => {
          const om = parseFloat(c.optMoist);
          const spineTxt = (!isNaN(om))
            ? ` · spine ${(om * 0.8).toFixed(1)}–${om}%`
            : '';
          return `<div style="display:flex;justify-content:space-between;gap:10px;align-items:center;padding:8px 0;border-bottom:1px solid var(--border);font-family:var(--mono);font-size:11px;">` +
            `<div><strong>${idx + 1}. ${(c.label || 'Curve').replace(/</g,'&lt;')}</strong><div style="color:var(--muted);margin-top:2px;">${c.maxDry != null ? c.maxDry : '—'} pcf @ ${c.optMoist != null ? c.optMoist : '—'}%${spineTxt}</div></div>` +
            `<button type="button" class="btn btn-ghost" style="color:var(--red2);font-size:10px;${c.builtin ? 'display:none;' : ''}" onclick="fcFocRemoveCurve('${c.id}')">Remove</button></div>`;
        }).join('');
    }
  }
  fcFocDrawFamilyChart({ ...family, curves: (family.curves || []).map(fcFocResolveCurve) });
}

function fcFocSaveMeta() {
  const families = fcLoadFamilies();
  const family = families.find(f => f.id === _fcFocEditId);
  if (!family) return;
  if (family.locked) {
    const nameEl = document.getElementById('foc_name');
    if (nameEl) nameEl.value = family.name;
  } else {
    family.name = (document.getElementById('foc_name')?.value || '').trim() || family.name;
  }
  family.contract = (document.getElementById('foc_contract')?.value || '').trim();
  family.material = (document.getElementById('foc_material')?.value || '').trim();
  family.notes = (document.getElementById('foc_notes')?.value || '').trim();
  family.updatedAt = new Date().toISOString();
  if (typeof R18Methods !== 'undefined' && R18Methods.detectTests) {
    family.r18_tests = R18Methods.detectTests(family);
  }
  fcSaveFamilies(families);
  fcRenderFocFamilyList();
}

function fcFocAddSelectedProctor() {
  const pid = document.getElementById('foc_add_proctor')?.value;
  if (!pid) { showToast('No completed proctor selected', 'error'); return; }
  const p = fcLoadProctors().find(x => x.id === pid);
  const families = fcLoadFamilies();
  const family = families.find(f => f.id === _fcFocEditId);
  if (!p || !family) {
    showToast('Select a family first', 'error');
    return;
  }
  const result = fcFocAddProctorToFamily(families, family, p);
  if (result.reason === 'duplicate') {
    showToast('Already in this family', 'info');
    return;
  }
  if (!result.added) {
    showToast('Could not add proctor', 'error');
    return;
  }
  fcFocLinkProctor(p.id, family.id);
  if (typeof R18Methods !== 'undefined' && R18Methods.detectTests) {
    family.r18_tests = R18Methods.detectTests(family);
  }
  fcSaveFamilies(families);
  _fcFocEditId = family.id;
  fcRenderFocFamilyList();
  fcRenderFocDetail();
  const n = (family.curves || []).length;
  showToast(`Curve added — family now has ${n} curve${n === 1 ? '' : 's'} ✓`, 'success');
}

function fcFocRemoveCurve(curveId) {
  const families = fcLoadFamilies();
  const family = families.find(f => f.id === _fcFocEditId);
  if (!family) return;
  const removed = (family.curves || []).find(c => c.id === curveId);
  if (removed && removed.builtin) {
    showToast('Historical curves stay on DelDOT Historical Family', 'info');
    return;
  }
  family.curves = (family.curves || []).filter(c => c.id !== curveId);
  family.updatedAt = new Date().toISOString();
  if (removed?.proctorId) {
    const proctors = fcLoadProctors();
    const pr = proctors.find(p => p.id === removed.proctorId);
    if (pr && pr.familyId === family.id) pr.familyId = null;
    fcSaveProctors(proctors);
  }
  fcSaveFamilies(families);
  fcRenderFocDetail();
  fcRenderFocFamilyList();
}

function fcFocDeleteFamily() {
  if (!_fcFocEditId) return;
  const current = fcLoadFamilies().find(f => f.id === _fcFocEditId);
  if (current && current.locked) {
    showToast('DelDOT Historical Family stays in the library', 'info');
    return;
  }
  if (!confirm('Delete this family of curves? Proctors are kept.')) return;
  const id = _fcFocEditId;
  fcSaveFamilies(fcLoadFamilies().filter(f => f.id !== id));
  const proctors = fcLoadProctors();
  proctors.forEach(p => { if (p.familyId === id) p.familyId = null; });
  fcSaveProctors(proctors);
  _fcFocEditId = null;
  fcRenderFocFamilyList();
  fcRenderFocDetail();
  showToast('Family deleted', 'info');
}

function fcFocDrawFamilyChart(family) {
  const svg = document.getElementById('fcFocFamilySvg');
  if (!svg) return;
  const curves = family?.curves || [];
  let xMin = 6, xMax = 20, yMin = 98, yMax = 140;
  // Build spine polylines first so axis ranges match 80–100% only
  const colors = ['#c47c2a', '#2563eb', '#16a34a', '#dc2626', '#7c3aed', '#0891b2', '#ca8a04', '#db2777'];
  const spineSeries = curves.map((c, idx) => {
    const spine = fcCurveSpineRange(c.optMoist);
    const fitted = fcProctorSmoothSamples(c.points || [], {
      maxDry: c.maxDry,
      optMoist: c.optMoist,
      xMin: spine.min,
      xMax: spine.max,
      step: 0.05,
    });
    const samples = (fitted.samples || []).map(s => ({ m: s.m, d: s.d }));
    return { c, idx, spine, samples, color: colors[idx % colors.length] };
  });
  if (spineSeries.length) {
    const ms = [];
    const ds = [];
    spineSeries.forEach(s => {
      ms.push(s.spine.min, s.spine.max);
      s.samples.forEach(pt => ds.push(pt.d));
      if (s.c.maxDry != null) ds.push(s.c.maxDry);
    });
    if (ms.length) {
      xMin = Math.max(0, Math.floor(Math.min(...ms) - 1));
      xMax = Math.ceil(Math.max(...ms) + 1);
    }
    if (ds.length) {
      yMin = Math.max(70, Math.floor(Math.min(...ds) - 2));
      yMax = Math.ceil(Math.max(...ds) + 2);
    }
  }
  xMin = Math.floor(xMin);
  xMax = Math.ceil(xMax);
  yMin = Math.floor(yMin);
  yMax = Math.ceil(yMax);
  const frame = fcSquareChartFrame(xMin, xMax, yMin, yMax);
  const { W, H } = frame;
  const xScale = frame.x;
  const yScale = frame.y;
  let g = fcChartGrid(frame, xMin, xMax, yMin, yMax, 'Moisture, %', 'Dry Density (pcf)');
  spineSeries.forEach(s => {
    const pts = s.samples.map(pt => `${xScale(pt.m).toFixed(1)},${yScale(pt.d).toFixed(1)}`);
    if (pts.length > 1) {
      g += `<path d="M ${pts.join(' L ')}" fill="none" stroke="${s.color}" stroke-width="2.2" stroke-linecap="round"/>`;
      const mid = s.samples[Math.floor(s.samples.length / 2)];
      const mx = xScale(mid.m), my = yScale(mid.d);
      const a0 = s.samples[0], a1 = s.samples[s.samples.length - 1];
      const ang = Math.atan2(yScale(a1.d) - yScale(a0.d), xScale(a1.m) - xScale(a0.m)) * 180 / Math.PI;
      const num = s.c.no != null ? s.c.no : (s.idx + 1);
      g += `<text x="${mx.toFixed(1)}" y="${my.toFixed(1)}" font-size="9" font-weight="600" fill="${s.color}" text-anchor="middle" dominant-baseline="middle" stroke="#fff" stroke-width="3" paint-order="stroke" transform="rotate(${ang.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)})">${num}</text>`;
    }
  });
  if (!curves.length) {
    g += `<text x="${W/2}" y="${H/2}" font-size="12" fill="#94a3b8" text-anchor="middle">Add completed proctors to plot the 80–100% spine</text>`;
  }
  svg.innerHTML = g;
  fcApplyChartFrame(svg, frame);
}


// ══════════════════════════════════════════════════════════════
// FIELD CONTROL MODULE
// ══════════════════════════════════════════════════════════════
let activeFCTab      = 'lb68';
let activeFC_testNo  = null;
let activeFC_coreNo  = null;          // user-facing core # for core drill sessions
let activeFC_sessionId = null;
let activeFC_table = 'samples';       // 'field_tests' | 'samples'
let activeFC_linkedSampleId = null;   // samples row when intent is 'both'
let activeFC_fieldTestId = null;      // field_tests row for density / both
let activeFC_sessionCores = [];       // cores for active core-drill session
let _fcCorePhotoData = null;          // pending photo thumb JSONB

window.allFieldTests = window.allFieldTests || [];
window.allCoreDrills = window.allCoreDrills || [];

function fcCacheRecord(table, id, patch) {
  const skipLive = fcRowIsDraft(patch) || (typeof labtrakFindDraftRow === 'function' && !!labtrakFindDraftRow(id));
  if (table === 'field_tests') {
    const idx = (allFieldTests || []).findIndex(r => r.id === id);
    if (idx >= 0) allFieldTests[idx] = { ...allFieldTests[idx], ...patch };
    else if (patch.id && !skipLive) allFieldTests.unshift(patch);
  } else {
    const idx = (allSamples || []).findIndex(r => r.id === id);
    if (idx >= 0) allSamples[idx] = { ...allSamples[idx], ...patch };
    else if (patch.id && !skipLive) allSamples.unshift(patch);
  }
}

async function fcFetchRecord(id, table) {
  if (!id) return null;
  const tbl = table || 'samples';
  if (tbl === 'field_tests') {
    const cached = (allFieldTests || []).find(r => r.id === id)
      || (typeof labtrakFindDraftRow === 'function' ? labtrakFindDraftRow(id) : null);
    if (cached) return { ...cached, _fc_table: 'field_tests' };
  } else {
    const cached = (allSamples || []).find(r => r.id === id)
      || (typeof labtrakFindDraftRow === 'function' ? labtrakFindDraftRow(id) : null);
    if (cached) return { ...cached, _fc_table: 'samples' };
  }
  if (!db) return null;
  const { data, error } = await db.from(tbl).select('*').eq('id', id).single();
  if (error || !data) return null;
  const row = { ...data, _fc_table: tbl };
  if (tbl === 'field_tests') {
    if (!(allFieldTests || []).find(r => r.id === id)) allFieldTests.unshift(row);
  } else if (!(allSamples || []).find(r => r.id === id)) {
    allSamples.unshift(row);
  }
  return row;
}

function fcGetCachedDensityRecord() {
  if (activeFC_table === 'field_tests' && activeFC_sessionId) {
    const r = (allFieldTests || []).find(x => x.id === activeFC_sessionId) || labtrakFindDraftRow(activeFC_sessionId);
    if (r) return { ...r, _fc_table: 'field_tests' };
  }
  if (activeFC_fieldTestId) {
    const r = (allFieldTests || []).find(x => x.id === activeFC_fieldTestId) || labtrakFindDraftRow(activeFC_fieldTestId);
    if (r) return { ...r, _fc_table: 'field_tests' };
  }
  if (activeFC_table === 'samples' && activeFC_sessionId) {
    const s = (allSamples || []).find(x => x.id === activeFC_sessionId) || labtrakFindDraftRow(activeFC_sessionId);
    if (s && (s.record_kind === 'density_test' || s.record_kind === 'linked' || s.nuclear_data || s.density_data || s.sample_type === 'density_test')) {
      return { ...s, _fc_table: 'samples' };
    }
  }
  return null;
}

function fcGetCachedLinkedSample() {
  const fromDraft = (id) => {
    const row = typeof labtrakFindDraftRow === 'function' ? labtrakFindDraftRow(id) : null;
    if (!row) return null;
    if (row.sample_type || row.record_kind || row.test_category) return row;
    return row;
  };
  if (activeFC_linkedSampleId) {
    return (allSamples || []).find(s => s.id === activeFC_linkedSampleId) || fromDraft(activeFC_linkedSampleId);
  }
  if (activeFC_table === 'samples' && activeFC_sessionId) {
    return (allSamples || []).find(s => s.id === activeFC_sessionId) || fromDraft(activeFC_sessionId);
  }
  const ft = fcGetCachedDensityRecord();
  if (ft?.sample_id) return (allSamples || []).find(s => s.id === ft.sample_id) || fromDraft(ft.sample_id);
  return null;
}

function fcGetCachedHeaderRecord() {
  return fcGetCachedDensityRecord() || fcGetCachedLinkedSample();
}

async function fcGetDensityRecord() {
  if (activeFC_table === 'field_tests' && activeFC_sessionId) {
    return fcFetchRecord(activeFC_sessionId, 'field_tests');
  }
  if (activeFC_fieldTestId) return fcFetchRecord(activeFC_fieldTestId, 'field_tests');
  if (activeFC_table === 'samples' && activeFC_sessionId) {
    const s = await fcFetchRecord(activeFC_sessionId, 'samples');
    if (s && (s.record_kind === 'density_test' || s.record_kind === 'linked' || s.nuclear_data || s.density_data)) return s;
  }
  return null;
}


const FC_LAB_STUB_REMARKS = [
  'FC lab-only field event — no gauge data.',
  'FC linked field event — density + lab bag.',
];

const _fcLastTestNoCache = {};
let _fcOpenTestsCache = { tests: [], lab: [], closed: [] };
let _fcOpenTestsFilter = 'mine';

function fcInvalidateLastTestNumberCache() {
  Object.keys(_fcLastTestNoCache).forEach(k => { delete _fcLastTestNoCache[k]; });
}

function fcJobStorageKey() {
  return fcPrefsKey() + ':job';
}

function fcReadStoredJob() {
  try {
    const raw = localStorage.getItem(fcJobStorageKey());
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (e) { return null; }
}

function fcWriteStoredJob(job) {
  try {
    if (!job) { localStorage.removeItem(fcJobStorageKey()); return; }
    localStorage.setItem(fcJobStorageKey(), JSON.stringify(job));
  } catch (e) {}
}

function fcCaptureJobFromStartForm() {
  const job = {
    contract:   (document.getElementById('fc_s_contract')?.value || '').trim(),
    road:       (document.getElementById('fc_s_road')?.value || '').trim(),
    fa_project: (document.getElementById('fc_s_fa_project')?.value || '').trim(),
    contractor: (document.getElementById('fc_s_contractor')?.value || '').trim(),
    material:   (document.getElementById('fc_s_material')?.value || '').trim(),
    location:   (document.getElementById('fc_s_location')?.value || '').trim(),
    tech:       (document.getElementById('fc_s_tech')?.value || '').trim(),
  };
  if (job.contract || job.road || job.material || job.location) fcWriteStoredJob(job);
  fcRenderTodaysJob();
}

function fcRestoreStoredJob() {
  const job = fcReadStoredJob();
  if (!job) { fcRenderTodaysJob(); return; }
  const set = (id, val) => { const el = document.getElementById(id); if (el && val && !el.value) el.value = val; };
  set('fc_s_contract', job.contract);
  set('fc_s_road', job.road);
  set('fc_s_fa_project', job.fa_project);
  set('fc_s_contractor', job.contractor);
  set('fc_s_material', job.material);
  set('fc_s_location', job.location);
  set('fc_s_tech', job.tech);
  fcRenderTodaysJob();
}

function fcRenderTodaysJob() {
  const bar = document.getElementById('fc_todays_job');
  const label = document.getElementById('fc_todays_job_label');
  if (!bar || !label) return;
  const job = fcReadStoredJob() || {
    contract: (document.getElementById('fc_s_contract')?.value || '').trim(),
    road: (document.getElementById('fc_s_road')?.value || '').trim(),
    tech: (document.getElementById('fc_s_tech')?.value || '').trim(),
  };
  const parts = [job.contract, job.road, job.tech].filter(Boolean);
  if (!parts.length) { bar.style.display = 'none'; return; }
  bar.style.display = '';
  label.textContent = parts.join(' · ');
}

function fcChangeJob() {
  ['fc_s_contract','fc_s_location','fc_s_material','fc_s_road','fc_s_fa_project','fc_s_contractor'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  fcWriteStoredJob(null);
  fcRenderTodaysJob();
  document.getElementById('fc_s_contract')?.focus();
}

async function fcStartNewTestSameJob() {
  fcCaptureJobFromStartForm();
  if (activeFC_sessionId) await clearFC_Session();
  fcRestoreStoredJob();
  fcRenderTodaysJob();
}

function fcGaugeDayKey() {
  return 'fc_gauge_day_' + (currentUser?.id || 'anon');
}

function fcReadGaugeDay() {
  try {
    const raw = localStorage.getItem(fcGaugeDayKey());
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (e) { return null; }
}

function fcWriteGaugeDay(obj) {
  try {
    if (!obj) { localStorage.removeItem(fcGaugeDayKey()); return; }
    localStorage.setItem(fcGaugeDayKey(), JSON.stringify(obj));
  } catch (e) {}
}

function fcGaugeDayPrefill(carry, hasSavedNuclear, today) {
  if (hasSavedNuclear) {
    return { apply: false, serial: '', standardCm: '', operator: '', curveFamily: '', testType: '', warnStaleStandard: false, staleDate: '' };
  }
  if (!carry || typeof carry !== 'object') {
    return { apply: false, serial: '', standardCm: '', operator: '', curveFamily: '', testType: '', warnStaleStandard: false, staleDate: '' };
  }
  const sameDay = carry.date === today;
  return {
    apply: true,
    serial: carry.serial || '',
    standardCm: sameDay ? (carry.standardCm || '') : '',
    operator: carry.operator || '',
    curveFamily: carry.curveFamily || '',
    testType: carry.testType || '',
    warnStaleStandard: !sameDay && !!(carry.date || carry.standardCm),
    staleDate: carry.date || '',
    time: carry.time || '',
  };
}

function fcRenderGaugeCarryLine(pre, carry) {
  const el = document.getElementById('nuc_gauge_carry');
  if (!el) return;
  if (!pre || !pre.apply) { el.style.display = 'none'; el.innerHTML = ''; return; }
  const serial = pre.serial || carry?.serial || '';
  const std = pre.standardCm || '';
  const time = pre.time || carry?.time || '';
  const parts = [];
  if (serial) parts.push('Gauge ' + serial);
  if (std) parts.push('Std count ' + std + (time ? ' at ' + time : ''));
  if (pre.warnStaleStandard) parts.push('Standard count is from ' + (pre.staleDate || 'another day') + "; take today's");
  if (!parts.length) { el.style.display = 'none'; return; }
  el.style.display = '';
  el.innerHTML = parts.join(' · ') + ' <a href="#" onclick="document.getElementById(\'nuc_serial\')?.focus(); return false;">Change</a>';
}

function fcPickNextStep(state) {
  const intent = (state && state.intent) || 'both';
  const hasNuclear = !!(state && state.hasNuclear);
  const hasDensity = !!(state && state.hasDensity);
  const hasLab = !!(state && state.hasLab);
  if (intent === 'lab') {
    if (!hasLab) return { id: 'lab', label: 'Next: label the bag', action: 'lab' };
    return { id: 'done', label: 'Done. Start next test on this job', action: 'new' };
  }
  if (!hasNuclear) return { id: 'nuclear', label: 'Next: enter gauge counts', action: 'nuclear' };
  if (!hasDensity) return { id: 'lb68', label: 'Next: review LB-68', action: 'lb68' };
  if (intent !== 'density' && !hasLab) return { id: 'lab', label: 'Next: label the bag', action: 'lab' };
  return { id: 'done', label: 'Done. Start next test on this job', action: 'new' };
}

function fcResultFromRecord(rec) {
  if (!rec) return null;
  const pct = typeof mapDensityCompactionPct === 'function' ? mapDensityCompactionPct(rec) : null;
  if (pct == null || !isFinite(pct)) return null;
  const required = 95;
  return { pct: pct, required: required, pass: pct >= required };
}

function fcApprovalStateLabel(rec) {
  if (!rec) return 'No approver set';
  const st = rec.dist_status;
  if (st === 'pending_review' || st === 'pending_final') return 'Sent for sign-off';
  if (st === 'approved') return 'Approved';
  if (st === 'rejected') return 'Rejected';
  try {
    const routes = (typeof _approvalRoutes !== 'undefined' && _approvalRoutes && _approvalRoutes.routes) || [];
    const route = routes.find(r => r && r.id === 'field-compaction');
    if (typeof approvalRouteReady === 'function' && !approvalRouteReady(route)) return 'No approver set';
  } catch (e) {}
  return 'No approver set';
}

function fcRefreshResultStrip() {
  const strip = document.getElementById('fc_result_strip');
  if (!strip) return;
  const rec = typeof fcGetCachedDensityRecord === 'function' ? fcGetCachedDensityRecord() : null;
  const result = fcResultFromRecord(rec);
  if (!result) { strip.style.display = 'none'; strip.innerHTML = ''; return; }
  const badge = result.pass ? 'PASS' : 'FAIL';
  const cls = result.pass ? 'pass' : 'fail';
  const approval = fcApprovalStateLabel(rec);
  strip.style.display = '';
  strip.innerHTML = '<span>' + result.pct.toFixed(1) + '% compaction</span>' +
    '<span>Required ' + result.required + '%</span>' +
    '<span class="fc-result-badge ' + cls + '">' + badge + '</span>' +
    '<span>' + approval + '</span>';
}

function fcRefreshNextStep() {
  const bar = document.getElementById('fc_next_bar');
  const label = document.getElementById('fc_next_bar_label');
  const btn = document.getElementById('fc_next_bar_btn');
  if (!bar) return;
  if (!activeFC_sessionId) { bar.style.display = 'none'; return; }
  const densityRec = typeof fcGetCachedDensityRecord === 'function' ? fcGetCachedDensityRecord() : null;
  const linked = typeof fcGetCachedLinkedSample === 'function' ? fcGetCachedLinkedSample() : null;
  const header = typeof fcGetCachedHeaderRecord === 'function' ? fcGetCachedHeaderRecord() : null;
  const intent = _fcIntent || (typeof fcIntentFromRecord === 'function' ? fcIntentFromRecord(linked || densityRec || header) : 'both');
  const step = fcPickNextStep({
    intent,
    hasNuclear: typeof fcHasNuclearData === 'function' && fcHasNuclearData(densityRec),
    hasDensity: typeof fcHasDensityData === 'function' && fcHasDensityData(densityRec),
    hasLab: typeof fcHasLabSampleSubmitted === 'function' && fcHasLabSampleSubmitted(linked),
  });
  bar.style.display = '';
  bar.dataset.action = step.action;
  if (label) label.textContent = step.label;
  if (btn) btn.textContent = step.action === 'new' ? 'New test, same job' : 'Continue';
}

function fcRunNextStep() {
  const bar = document.getElementById('fc_next_bar');
  const action = bar?.dataset.action || 'nuclear';
  if (action === 'nuclear' && typeof fcOpenNuke === 'function') fcOpenNuke();
  else if (action === 'lb68' && typeof fcOpenLB68 === 'function') fcOpenLB68();
  else if (action === 'lab' && typeof switchFCTab === 'function') switchFCTab('sample');
  else if (action === 'new') fcStartNewTestSameJob();
}

function fcOfflineDraftCount() {
  try {
    const Offline = typeof labtrakOfflineApi === 'function' ? labtrakOfflineApi() : null;
    const ops = typeof offlineQueueGet === 'function' ? offlineQueueGet() : [];
    const samples = Offline ? Offline.queuedDraftRows(ops, 'samples') : [];
    const tests = Offline ? Offline.queuedDraftRows(ops, 'field_tests') : [];
    return samples.concat(tests).filter((row, idx, all) => all.findIndex(r => r.id === row.id) === idx).length;
  } catch (e) { return 0; }
}

function fcUpdateStatusLine() {
  const sync = document.getElementById('fc_status_sync');
  const dot = document.getElementById('fc_status_dot');
  const offline = typeof labtrakSampleCreateIsOffline === 'function' && labtrakSampleCreateIsOffline();
  const n = fcOfflineDraftCount();
  if (dot) dot.classList.toggle('is-offline', !!offline);
  if (sync) {
    if (offline) sync.textContent = n ? ('Offline · ' + n + ' waiting to sync') : 'Offline';
    else sync.textContent = n ? ('Online · ' + n + ' waiting to sync') : 'Online';
  }
}

function fcSampledByIsMine(sampledBy) {
  if (!currentUser) return false;
  const raw = String(sampledBy || '').trim();
  if (!raw) return false;
  const id = String(currentUser.id || '').trim();
  const name = String(currentUser.name || '').trim();
  if (id && raw === id) return true;
  if (name && raw === name) return true;
  const last = name.split(/\s+/).filter(Boolean).pop() || '';
  if (last && raw === last) return true;
  return false;
}

function fcRowDateIsToday(row) {
  const today = new Date().toISOString().slice(0, 10);
  const raw = String(row?.date_sampled || row?.test_date || row?.created_at || '');
  return raw.slice(0, 10) === today;
}

function fcSetOpenTestsFilter(mode) {
  _fcOpenTestsFilter = mode === 'all' ? 'all' : 'mine';
  const mine = document.getElementById('fc_open_filter_mine');
  const all = document.getElementById('fc_open_filter_all');
  if (mine) mine.classList.toggle('active', _fcOpenTestsFilter === 'mine');
  if (all) all.classList.toggle('active', _fcOpenTestsFilter === 'all');
  fcRenderOpenTests();
}

function fcFilterOpenTests() {
  fcRenderOpenTests();
}

function fcRenderOpenTests() {
  const list = document.getElementById('fc_open_sessions_list');
  if (!list) return;
  const q = (document.getElementById('fc_resume_testno')?.value || '').trim().toLowerCase();
  const rows = [];
  (_fcOpenTestsCache.tests || []).forEach(ft => {
    const kind = ft.field_workflow === 'core_drill' ? 'Core drill'
      : ft.field_workflow === 'linked' || ft.sample_id ? 'Density + lab' : 'Density only';
    const kindColor = ft.field_workflow === 'core_drill' ? '#c084fc' : 'var(--accent2)';
    const displayNo = ft.field_workflow === 'core_drill'
      ? ('Core #' + (ft.core_no || ft.test_no || '—'))
      : (ft.test_no || '—');
    rows.push({ id: ft.id, no: displayNo, kind, kindColor, contract: ft.contract, location: ft.location, sampledBy: ft.sampled_by, src: ft });
  });
  (_fcOpenTestsCache.lab || []).forEach(s => {
    rows.push({ id: s.id, no: s.test_no || '—', kind: 'Lab bag', kindColor: 'var(--green2)', contract: s.contract, location: s.location, sampledBy: s.sampled_by, src: s });
  });
  (_fcOpenTestsCache.closed || []).forEach(r => {
    rows.push({ id: r.id, no: r.test_no || '—', kind: 'Closed density', kindColor: 'var(--muted)', contract: r.contract, location: r.location, sampledBy: r.sampled_by, src: r });
  });
  let shown = rows;
  if (_fcOpenTestsFilter === 'mine') {
    shown = shown.filter(r => fcSampledByIsMine(r.sampledBy) && fcRowDateIsToday(r.src || {}));
  }
  if (q) {
    shown = shown.filter(r =>
      String(r.no || '').toLowerCase().includes(q) ||
      String(r.contract || '').toLowerCase().includes(q) ||
      String(r.location || '').toLowerCase().includes(q) ||
      String(r.kind || '').toLowerCase().includes(q)
    );
  }
  if (!shown.length) {
    list.innerHTML = '<div style="padding:8px 0;color:var(--muted);">No open tests' +
      (_fcOpenTestsFilter === 'mine' ? ' for you today' : '') +
      ' — start a new test above.</div>';
    return;
  }
  list.innerHTML = shown.map(r =>
    `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 0;border-bottom:1px solid var(--border);">
      <div style="min-width:0;">
        <div style="color:var(--text);font-weight:700;">${r.no} <span style="color:${r.kindColor};font-size:11px;">${r.kind}</span></div>
        <div style="font-size:12px;color:var(--muted);">${r.contract || '—'} · ${r.location || '—'}</div>
      </div>
      <button class="btn btn-ghost" style="font-size:12px;padding:6px 12px;flex-shrink:0;" onclick="fcResumeSessionById('${r.id}')">OPEN</button>
    </div>`
  ).join('');
}

function fcHasLabSampleSubmitted(s) {
  if (!s) return false;
  if (s.sample_type === 'nuclear_placeholder' || s.sample_type === 'aggregate_placeholder' || s.sample_type === 'density_test') return false;
  if (s.record_kind === 'density_test') return false;
  if (s.sample_type !== 'Field Control') return false;
  if (FC_LAB_STUB_REMARKS.indexOf(s.remarks) >= 0) return false;
  return true;
}

function fcHasDensityData(rec) {
  if (!rec?.density_data) return false;
  try {
    const d = typeof rec.density_data === 'string' ? JSON.parse(rec.density_data) : rec.density_data;
    if (Array.isArray(d)) return d.length > 0;
    if (d.rows && Array.isArray(d.rows)) return d.rows.some(r => r && (r.location || r.dry_density || r.density_no));
    return typeof d === 'object' && Object.keys(d).length > 0;
  } catch (e) { return true; }
}

function fcHasNuclearData(rec) {
  if (!rec?.nuclear_data) return false;
  try {
    const d = typeof rec.nuclear_data === 'string' ? JSON.parse(rec.nuclear_data) : rec.nuclear_data;
    return d && typeof d === 'object' && Object.keys(d).length > 0;
  } catch (e) { return true; }
}

function fcUpdateTabStatusIndicators() {
  const densityRec = fcGetCachedDensityRecord();
  const lb = document.getElementById('fc_lb68_status');
  const nuke = document.getElementById('fc_nuke_status');
  if (lb) lb.style.display = fcHasDensityData(densityRec) ? '' : 'none';
  if (nuke) nuke.style.display = fcHasNuclearData(densityRec) ? '' : 'none';
}

async function fcTryInsert(table, record, requestedTestNo, category, writeOpts) {
  let inserted = null;
  let lastError = null;
  let workingRecord = { ...record };
  const offlineCreate = typeof labtrakSampleCreateIsOffline === 'function' && labtrakSampleCreateIsOffline();
  for (let attempt = 0; attempt < 5; attempt++) {
    const rec = { ...workingRecord };
    if (attempt === 0 && requestedTestNo) rec.test_no = requestedTestNo;
    else if (attempt > 0 && !offlineCreate) {
      const next = await getNextTestNumber(category);
      if (next != null) rec.test_no = String(next);
    }
    const { data, error, queued } = await dbWrite(table, 'insert', rec, null, writeOpts);
    if (!error) { inserted = data; if (queued) inserted._offline = true; break; }
    lastError = error;
    const msg = (error.message || '').toLowerCase();
    if (fcIsSchemaCacheColumnError(error.message)) {
      const col = fcParseSchemaCacheColumn(error.message);
      if (col && Object.prototype.hasOwnProperty.call(workingRecord, col)) {
        delete workingRecord[col];
        continue;
      }
      if (table === 'samples') {
        FC_SAMPLE_OPTIONAL_KEYS.forEach(k => delete workingRecord[k]);
        continue;
      }
    }
    if (!msg.includes('duplicate') && !msg.includes('unique') && !msg.includes('conflict')) break;
  }
  if (!inserted && lastError) throw lastError;
  return inserted;
}

function fcGetCoreStartNoFromInput(el) {
  if (!el) return '1';
  const val = (el.value || '').trim();
  if (val) return val;
  return (el.placeholder || '1').trim() || '1';
}

function fcGetCoreSessionDisplayNo() {
  return activeFC_coreNo || activeFC_testNo || '—';
}

function fcRowIsDraft(row) {
  const Offline = labtrakOfflineApi();
  return !!(Offline && Offline.isDraftRow(row));
}

function fcActivateSession({ intent, category, primary, table, linkedSample, fieldTest, coreNo }) {
  primary._fc_intent = intent;
  primary._fc_table = table;
  activeFC_sessionId = primary.id;
  activeFC_testNo = primary.test_no || '';
  activeFC_coreNo = intent === 'core'
    ? (coreNo || primary.core_no || primary.test_no || null)
    : null;
  activeFC_table = table;
  activeFC_linkedSampleId = linkedSample?.id || null;
  activeFC_fieldTestId = fieldTest?.id || (table === 'field_tests' ? primary.id : null);
  _fcIntent = intent;
  const keepOffLiveList = (row) => fcRowIsDraft(row);
  if (table === 'samples') {
    if (!keepOffLiveList(primary) && !(allSamples || []).find(s => s.id === primary.id)) allSamples.unshift(primary);
  } else if (!keepOffLiveList(primary) && !(allFieldTests || []).find(r => r.id === primary.id)) {
    allFieldTests.unshift(primary);
  }
  if (linkedSample && !keepOffLiveList(linkedSample) && !(allSamples || []).find(s => s.id === linkedSample.id)) {
    allSamples.unshift(linkedSample);
  }
  if (fieldTest && fieldTest.id !== primary.id && !keepOffLiveList(fieldTest) && !(allFieldTests || []).find(r => r.id === fieldTest.id)) {
    allFieldTests.unshift(fieldTest);
  }
  if (intent === 'core') fcLoadSessionCores(primary.id);
  fcPrefillSampleForm(linkedSample || primary);
  if (intent === 'core') {
    fcSetModuleMode('core');
    return;
  }
  fcApplyCategoryToTabs(category);
  fcApplyIntentToTabs(intent, category);
  document.getElementById('fc_start_state').style.display = 'none';
  document.getElementById('fc_active_state').style.display = '';
  const lo = document.getElementById('fc_labonly_state');
  if (lo) lo.style.display = 'none';
  _fcLabonlyOpen = false;
  if (typeof fcSyncPulledBagButtons === 'function') fcSyncPulledBagButtons();
  updateFCSessionBanner();
}

async function fcResolveDensityRecordFromSample(sample) {
  if (!sample) return null;
  if (sample.field_test_id) {
    const ft = await fcFetchRecord(sample.field_test_id, 'field_tests');
    if (ft) return { ...ft, test_no: sample.test_no || ft.test_no, _fc_table: 'field_tests', _linked_sample_id: sample.id };
  }
  if (sample.record_kind === 'density_test' || sample.sample_type === 'density_test' || sample.nuclear_data || sample.density_data) {
    return { ...sample, _fc_table: 'samples' };
  }
  return null;
}

// ── Session banner ────────────────────────────────────────────
function updateFCSessionBanner() {
  const banner = document.getElementById('fc_session_banner');
  const label  = document.getElementById('fc_session_testno');
  const meta   = document.getElementById('fc_session_meta');
  if (!banner || !label) return;
  const header = fcGetCachedHeaderRecord();
  const densityRec = fcGetCachedDensityRecord();
  const linkedSample = fcGetCachedLinkedSample();
  const draftOpen = fcRowIsDraft(header) || fcRowIsDraft(densityRec) || fcRowIsDraft(linkedSample);
  if (!activeFC_sessionId && !activeFC_testNo) {
    banner.style.display = 'none';
    return;
  }
  banner.style.display = 'flex';
  const intent = _fcIntent || header?._fc_intent || fcIntentFromRecord(linkedSample || densityRec || header);
  if (intent === 'core') label.textContent = 'Core #' + fcGetCoreSessionDisplayNo();
  else if (activeFC_testNo) label.textContent = activeFC_testNo;
  else if (draftOpen) label.textContent = 'No number';
  else label.textContent = '—';

  if (meta && header) {
    meta.innerHTML = [
      header.contract   ? `<span>${header.contract}</span>` : '',
      header.location   ? `<span>${header.location}</span>` : '',
      header.material_type ? `<span>${header.material_type}</span>` : '',
      header.sampled_by ? `<span>Tech: ${header.sampled_by}</span>` : '',
    ].filter(Boolean).join('<br>');
  }

  const chk = document.getElementById('fc_session_checklist');
  if (chk) {
    const hasDensity = fcHasDensityData(densityRec);
    const hasNuke    = fcHasNuclearData(densityRec);
    const hasSample  = fcHasLabSampleSubmitted(linkedSample);
    const items = [];
    if (intent === 'core') {
      const coreCount = (activeFC_sessionCores || []).length;
      items.push(`<span title="Cores logged" style="font-family:var(--mono);font-size:9px;padding:2px 7px;border-radius:10px;background:${coreCount?'rgba(168,85,247,0.15)':'rgba(255,255,255,0.05)'};color:${coreCount?'#c084fc':'var(--muted)'};border:1px solid ${coreCount?'rgba(168,85,247,0.35)':'var(--border)'};">${coreCount} CORE${coreCount===1?'':'S'}</span>`);
    } else {
      if (intent !== 'lab') {
        items.push(`<span title="LB-68 compaction" style="font-family:var(--sans);font-size:13px;padding:4px 10px;border-radius:10px;background:${hasDensity?'rgba(46,204,120,0.15)':'rgba(255,255,255,0.05)'};color:${hasDensity?'var(--green2)':'var(--muted)'};border:1px solid ${hasDensity?'rgba(46,204,120,0.3)':'var(--border)'};">${hasDensity?'✓':' '} LB-68</span>`);
        items.push(`<span title="Nuclear shot" style="font-family:var(--sans);font-size:13px;padding:4px 10px;border-radius:10px;background:${hasNuke?'rgba(46,204,120,0.15)':'rgba(255,255,255,0.05)'};color:${hasNuke?'var(--green2)':'var(--muted)'};border:1px solid ${hasNuke?'rgba(46,204,120,0.3)':'var(--border)'};">${hasNuke?'✓':' '} NUCLEAR</span>`);
      }
      items.push(`<span title="Lab bag" style="font-family:var(--sans);font-size:13px;padding:4px 10px;border-radius:10px;background:${hasSample?'rgba(46,204,120,0.15)':'rgba(255,255,255,0.05)'};color:${hasSample?'var(--green2)':'var(--muted)'};border:1px solid ${hasSample?'rgba(46,204,120,0.3)':'var(--border)'};">${hasSample?'✓':' '} BAG</span>`);
    }
    chk.innerHTML = items.join('');
  }

  const badge = document.getElementById('fc_intent_badge');
  if (badge) {
    const labels = { density: '⚖️ DENSITY TEST — bag optional', lab: '🧪 LAB SAMPLE ONLY — no gauge', both: '⚡ DENSITY + LAB — fill gauge tabs and submit sample below', core: '◇ CORE DRILL — log pavement cores with GPS and thickness' };
    badge.textContent = labels[intent] || '';
    badge.style.display = intent ? '' : 'none';
  }
  fcUpdateTabStatusIndicators();
  if (typeof fcRefreshResultStrip === 'function') fcRefreshResultStrip();
  if (typeof fcRefreshNextStep === 'function') fcRefreshNextStep();
  if (typeof fcUpdateStatusLine === 'function') fcUpdateStatusLine();
}

// ── Auto-fill technician name on all forms ────────────────────
function _autoFillTech() {
  if (!currentUser) return;
  const ln = (currentUser.name || '').split(' ').pop(); // last name
  const fill = function(id) { const el = document.getElementById(id); if (el && !el.value) el.value = ln; };
  fill('f_sampled_by');  // field soil form
  fill('a_sampled_by');  // field agg form
  fill('fc_s_tech');     // field comp start form
  fill('fc_cd_tech');    // core drill start form
  fill('ci_sampled_by'); // concrete intake
}

// ── Show correct FC state (start vs active) ───────────────────
function initFC_View() {
  fcInitFamilyCurves();
  const startEl  = document.getElementById('fc_start_state');
  const activeEl = document.getElementById('fc_active_state');
  if (!startEl || !activeEl) return;
  if (typeof _fcModuleMode === 'string' && _fcModuleMode !== 'event') {
    fcSetModuleMode(_fcModuleMode);
    return;
  }
  const today = new Date().toISOString().split('T')[0];
  const dateEl = document.getElementById('fc_s_date');
  if (dateEl) dateEl.value = today;
  const cdDateEl = document.getElementById('fc_cd_date');
  if (cdDateEl) cdDateEl.value = today;
  // Pre-fill tech name from logged-in user
  _autoFillTech();
  if (activeFC_testNo && activeFC_sessionId) {
    startEl.style.display  = 'none';
    activeEl.style.display = '';
    const header = fcGetCachedHeaderRecord() || fcGetCachedLinkedSample();
    const linked = fcGetCachedLinkedSample();
    const densityRec = fcGetCachedDensityRecord();
    const intent = _fcIntent || fcIntentFromRecord(linked || densityRec || header);
    if (intent === 'core' || densityRec?.field_workflow === 'core_drill') {
      fcLoadSessionCores(activeFC_sessionId);
    }
    const cat = (header || linked || densityRec)?.test_category || 'soil';
    fcApplyCategoryToTabs(cat);
    fcApplyIntentToTabs(intent, cat);
    updateFCSessionBanner();
  } else {
    startEl.style.display  = '';
    activeEl.style.display = 'none';
    document.getElementById('fc_session_banner').style.display = 'none';
    // Reset user-touched flag and load the tracker each time we enter the start state
    const tnInput = document.getElementById('fc_s_testno');
    if (tnInput) {
      tnInput.value = '';
      delete tnInput.dataset.userTouched;
    }
    fcRestoreStoredJob();
    fcRenderTodaysJob();
    fcUpdateStatusLine();
    loadFCStartTracker();
    loadDensityRecords();
    loadOpenFieldSessions();
    fcRefreshCoreSessionNo();
    fcRestorePrefs();
  }
}

// ── FC user prefs — persist last-used intent + category ───────
// Keyed to currentUser.id so each tech keeps their own default,
// and the same default follows that person to any browser.

function fcPrefsKey() {
  const uid = currentUser?.id || 'anon';
  return 'fc_prefs_' + uid;
}

let _fcPrefsByUser = {};
function fcSavePrefs(intent, category) {
  try {
    const prefs = { intent, category, saved: new Date().toISOString() };
    localStorage.setItem(fcPrefsKey(), JSON.stringify(prefs));
    const uid = (currentUser && currentUser.id) || '';
    if (uid) {
      _fcPrefsByUser[uid] = prefs;
      sharedOfficeSave('fc_prefs', { byUser: _fcPrefsByUser });
    }
  } catch(e) { /* storage blocked — silent fail */ }
}

function fcRestorePrefs() {
  try {
    const raw = localStorage.getItem(fcPrefsKey());
    if (!raw) return;
    const prefs = JSON.parse(raw);
    // Restore category
    if (prefs.category) {
      const catEl = document.getElementById('fc_s_category');
      if (catEl) {
        catEl.value = prefs.category;
        if (typeof fcOnCategoryChange === 'function') fcOnCategoryChange();
      }
    }
    // Buttons replace the intent tiles — nothing to pre-select. Keep category only.
  } catch(e) { /* corrupt prefs — ignore */ }
}

// ── Intent picker helper ──────────────────────────────────────
let _fcIntent = ''; // 'density' | 'lab' | 'both' | 'core'
let _fcPendingCoreDrillNav = false;

function fcSetIntent(intent, fromRestore = false) {
  _fcIntent = intent;
  const intentInput = document.getElementById('fc_s_intent');
  if (intentInput) intentInput.value = intent;
  ['density','lab','both'].forEach(k => {
    const btn = document.getElementById('fc_intent_' + k);
    if (!btn) return;
    const active = !!intent && k === intent;
    btn.style.borderColor  = active ? 'var(--accent2)' : 'var(--border)';
    btn.style.background   = active ? 'rgba(196,124,42,0.15)' : 'var(--panel)';
    btn.style.boxShadow    = active ? '0 0 0 1px rgba(196,124,42,0.4)' : 'none';
    const icon = btn.querySelector('div:first-child');
    if (icon) icon.style.opacity = active ? '1' : '0.6';
  });
  if (!fromRestore) {
    const hint = document.getElementById('fc_intent_last_hint');
    if (hint) hint.style.display = 'none';
  }
}

// ── Start a new field event (Option B) ───────────────────────
async function startFC_Session(kind) {
  if (kind) {
    _fcIntent = kind;
    const intentInput = document.getElementById('fc_s_intent');
    if (intentInput) intentInput.value = kind;
  }
  const intent = (kind || document.getElementById('fc_s_intent')?.value || _fcIntent || '').trim();
  if (!intent) { showToast('Tap Density test or Lab sample', 'error'); return; }
  if (intent === 'core' || fcCoreSessionOpen()) {
    showToast('Core drill has its own screen.', 'info');
    fcSetModuleMode('core');
    return;
  }

  const category = (document.getElementById('fc_s_category')?.value || 'soil');
  const _tnEl    = document.getElementById('fc_s_testno');
  const offlineCreate = typeof labtrakSampleCreateIsOffline === 'function' && labtrakSampleCreateIsOffline();
  const requestedTestNo = offlineCreate
    ? (_tnEl?.value || '').trim()
    : (_tnEl?.value || _tnEl?.placeholder || '').trim();
  const today    = new Date().toISOString().slice(0,10);
  const draftGroup = labtrakDraftGroup();
  const writeOpts = { group: draftGroup };

  const headerData = {
    test_category: category,
    contract:      (document.getElementById('fc_s_contract')?.value  || '').trim() || null,
    road:          (document.getElementById('fc_s_road')?.value      || '').trim() || null,
    fa_project:    (document.getElementById('fc_s_fa_project')?.value || '').trim() || null,
    contractor:    (document.getElementById('fc_s_contractor')?.value || '').trim() || null,
    location:      (document.getElementById('fc_s_location')?.value  || '').trim() || null,
    material_type: (document.getElementById('fc_s_material')?.value  || '').trim() || null,
    sampled_by:    (document.getElementById('fc_s_tech')?.value      || '').trim() || null,
    date_sampled:  document.getElementById('fc_s_date')?.value || today,
  };

  fcSavePrefs(intent, category);

  const btn = document.getElementById('fc_density_start') || document.querySelector('#fc_start_state .btn-success');
  if (btn) { btn.textContent = 'Creating…'; btn.disabled = true; }

  let fieldTestRow = null;
  let sampleRow = null;
  let lastError = null;

  try {
    if (intent === 'density' || intent === 'both') {
      fieldTestRow = await fcTryInsert('field_tests', {
        ...headerData,
        field_workflow: intent === 'both' ? 'linked' : 'density_only',
        test_date: headerData.date_sampled,
      }, requestedTestNo, category, writeOpts);
    }

    if (intent === 'lab' || intent === 'both') {
      const samplePayload = {
        ...headerData,
        sample_type: 'Field Control',
        status: 'pending',
        record_kind: intent === 'lab' ? 'lab_sample' : 'linked',
        remarks: intent === 'lab'
          ? FC_LAB_STUB_REMARKS[0]
          : FC_LAB_STUB_REMARKS[1],
      };
      if (fieldTestRow?.id) samplePayload.field_test_id = fieldTestRow.id;
      sampleRow = await fcTryInsert('samples', samplePayload, requestedTestNo, category, writeOpts);
    }

    if (intent === 'density' && !fieldTestRow) {
      sampleRow = await fcTryInsert('samples', {
        ...headerData,
        sample_type: 'density_test',
        status: 'pending',
        record_kind: 'density_test',
        remarks: 'FC density-only field event — not queued for lab.',
      }, requestedTestNo, category, writeOpts);
    }

    if (intent === 'both' && fieldTestRow && sampleRow) {
      const { error } = await dbWrite('field_tests', 'update', { sample_id: sampleRow.id }, fieldTestRow.id, writeOpts);
      if (!error) {
        fieldTestRow.sample_id = sampleRow.id;
        sampleRow.field_test_id = fieldTestRow.id;
        fcCacheRecord('field_tests', fieldTestRow.id, { sample_id: sampleRow.id });
        fcCacheRecord('samples', sampleRow.id, { field_test_id: fieldTestRow.id });
      }
    }
  } catch (e) {
    lastError = e;
  }

  if (btn) { btn.innerHTML = (typeof fcDensityStartBtnHtml === 'function' ? fcDensityStartBtnHtml() : 'Density test'); btn.disabled = false; }

  let primary = null;
  let table = 'samples';
  if (intent === 'density') {
    if (fieldTestRow) { primary = fieldTestRow; table = 'field_tests'; }
    else if (sampleRow) { primary = sampleRow; table = 'samples'; }
  } else if (intent === 'lab') {
    primary = sampleRow;
    table = 'samples';
  } else {
    if (fieldTestRow) { primary = fieldTestRow; table = 'field_tests'; }
    else if (sampleRow) { primary = sampleRow; table = 'samples'; }
  }

  if (!primary) {
    showToast('Could not start session: ' + (lastError?.message || 'unknown error'), 'error');
    return;
  }

  fcActivateSession({
    intent,
    category,
    primary,
    table,
    linkedSample: intent === 'both' ? sampleRow : (intent === 'lab' ? primary : null),
    fieldTest: fieldTestRow,
  });

  const queuedPrimary = fcRowIsDraft(primary) || fcRowIsDraft(sampleRow) || fcRowIsDraft(fieldTestRow);
  if (queuedPrimary) {
    showToast(primary.test_no
      ? ('Saved on this device as ' + primary.test_no + '. Other devices see it after a successful push.')
      : 'Saved on this device. Other devices see it after a successful push.', 'info');
    if (typeof renderLabtrakOfflineDrafts === 'function') renderLabtrakOfflineDrafts();
  } else {
    showToast(`Test No. ${primary.test_no} started — ${intent === 'density' ? 'Density only' : intent === 'lab' ? 'Lab sample only' : 'Density + lab'} (${category})`, 'success');
  }
  fcCaptureJobFromStartForm();
  if (typeof fcInvalidateLastTestNumberCache === 'function') fcInvalidateLastTestNumberCache();
  if (typeof fieldGuideAdvanceTo === 'function') {
    if (intent === 'lab') fieldGuideAdvanceTo('lab-form');
    else fieldGuideAdvanceTo('nuclear');
  }
}

let _fcLabonlyOpen = false;
let _fcLabonlyPurpose = 'source_approval';
let _fcLabonlyProject = null;
let _fcLabonlyRef = { project: null, ambiguous: false, message: null };
let _fcLabonlySource = '';
let _fcLabonlyMaterial = '';
let _fcLabonlyWhereKind = 'Stockpile';
let _fcLabonlyProjects = [];
let _fcLabonlySourceRows = [];
let _fcLabonlySourceOfflineFrom = null;
let _fcLabonlyAddingBag = false;

function fcLabonlyPurposeKey() {
  return (typeof fcPrefsKey === 'function' ? fcPrefsKey() : 'fc_prefs_anon') + ':labonly_purpose';
}

function fcReadLabonlyPurpose() {
  try {
    const v = localStorage.getItem(fcLabonlyPurposeKey());
    if (v === 'source_approval' || v === 'borrow' || v === 'aggregate' || v === 'other') return v;
  } catch (e) {}
  return 'source_approval';
}

function fcWriteLabonlyPurpose(purpose) {
  try { localStorage.setItem(fcLabonlyPurposeKey(), purpose); } catch (e) {}
}

function fcStartDensityTest() {
  if (typeof fcSetIntent === 'function') fcSetIntent('density');
  return startFC_Session('density');
}

function fcSyncPulledBagButtons() {
  const show = _fcIntent === 'density' && !activeFC_linkedSampleId;
  document.querySelectorAll('.fc-pulled-bag-btn').forEach(btn => {
    btn.style.display = show ? '' : 'none';
  });
}

function fcShowLabonlyState(show) {
  _fcLabonlyOpen = !!show;
  const lo = document.getElementById('fc_labonly_state');
  const startEl = document.getElementById('fc_start_state');
  const activeEl = document.getElementById('fc_active_state');
  if (lo) lo.style.display = show ? '' : 'none';
  if (show) {
    if (startEl) startEl.style.display = 'none';
    if (activeEl) activeEl.style.display = 'none';
  } else {
    if (startEl && !(activeFC_testNo && activeFC_sessionId)) startEl.style.display = '';
  }
}

async function fcOpenLabonlyPanel(opts) {
  opts = opts || {};
  fcShowLabonlyState(true);
  const form = document.getElementById('fc_labonly_form');
  const saved = document.getElementById('fc_labonly_saved');
  if (form) form.style.display = '';
  if (saved) saved.style.display = 'none';
  _fcLabonlyPurpose = opts.purpose || fcReadLabonlyPurpose();
  _fcLabonlySource = opts.source || '';
  _fcLabonlyMaterial = '';
  _fcLabonlyWhereKind = 'Stockpile';
  const catEl = document.getElementById('fc_s_category');
  const carried = (catEl && catEl.value) || 'soil';
  const switchEl = document.getElementById('fc_labonly_cat');
  if (switchEl && !_fcLabonlyPurpose) switchEl.value = carried;
  if (switchEl && (_fcLabonlyPurpose === 'source_approval' || _fcLabonlyPurpose === 'other')) {
    if (!switchEl.value) switchEl.value = carried;
  }
  const srcInp = document.getElementById('fc_labonly_source');
  if (srcInp && _fcLabonlySource) srcInp.value = _fcLabonlySource;
  const whereText = document.getElementById('fc_labonly_where_text');
  if (whereText) whereText.value = '';
  const techEl = document.getElementById('fc_labonly_tech');
  const startTech = document.getElementById('fc_s_tech');
  if (techEl && !techEl.value) techEl.value = (startTech && startTech.value) || (typeof currentUser !== 'undefined' && currentUser && currentUser.name) || '';
  const dateEl = document.getElementById('fc_labonly_date');
  if (dateEl && !dateEl.value) dateEl.value = new Date().toISOString().slice(0, 10);
  fcLabonlyPaintPurpose();
  await fcLabonlyLoadPickers();
  fcLabonlyApplyPurposeDefaults();
  fcLabonlyPaintProjects();
  fcLabonlyPaintSources();
  fcLabonlyPaintMaterials();
  fcLabonlyPaintWhere();
}

function fcCloseLabonlyPanel() {
  fcShowLabonlyState(false);
}

function fcLabonlyPaintPurpose() {
  ['source_approval', 'borrow', 'aggregate', 'other'].forEach(p => {
    const btn = document.getElementById('fc_labonly_purpose_' + p);
    if (btn) btn.classList.toggle('is-on', p === _fcLabonlyPurpose);
  });
  const catWrap = document.getElementById('fc_labonly_cat_wrap');
  if (catWrap) catWrap.style.display = (_fcLabonlyPurpose === 'source_approval' || _fcLabonlyPurpose === 'other') ? '' : 'none';
  if (_fcLabonlyPurpose === 'borrow') {
    const switchEl = document.getElementById('fc_labonly_cat');
    if (switchEl) switchEl.value = 'soil';
  }
  if (_fcLabonlyPurpose === 'aggregate') {
    const switchEl = document.getElementById('fc_labonly_cat');
    if (switchEl) switchEl.value = 'aggregate';
  }
}

function fcLabonlySetPurpose(purpose) {
  _fcLabonlyPurpose = purpose;
  fcWriteLabonlyPurpose(purpose);
  fcLabonlyPaintPurpose();
  fcLabonlyApplyPurposeDefaults();
  fcLabonlyPaintProjects();
}

function fcLabonlyApplyPurposeDefaults() {
  const job = typeof fcReadStoredJob === 'function' ? fcReadStoredJob() : null;
  const jobContract = job && job.contract;
  const def = fcLabonlyDefaultProject(_fcLabonlyPurpose, _fcLabonlyProjects, _fcLabonlyRef.project, jobContract);
  _fcLabonlyProject = def;
  fcLabonlyPaintChartLine();
}

async function fcLabonlyLoadPickers() {
  _fcLabonlyProjects = [];
  if (typeof allProjects !== 'undefined' && allProjects && allProjects.length) {
    _fcLabonlyProjects = allProjects.slice();
  } else {
    try {
      if (typeof db !== 'undefined' && db) {
        const { data, error } = await db.from('projects').select('id,contract,road,description,contractor,deleted_at');
        if (!error && data) _fcLabonlyProjects = data;
      }
    } catch (e) {
      _fcLabonlyProjects = [];
    }
  }
  if (!_fcLabonlyProjects.length) {
    const cached = srcReadProjectsPickerCache();
    if (cached && cached.rows) _fcLabonlyProjects = cached.rows;
  } else {
    srcWriteProjectsPickerCache(_fcLabonlyProjects);
  }
  _fcLabonlyRef = srcFindReferenceProject(_fcLabonlyProjects);
  const warn = document.getElementById('fc_labonly_ref_warn');
  if (warn) {
    warn.style.display = _fcLabonlyRef.ambiguous ? '' : 'none';
    warn.textContent = _fcLabonlyRef.message || '';
  }
  _fcLabonlySourceRows = [];
  _fcLabonlySourceOfflineFrom = null;
  try {
    const got = await srcGetSourceRows();
    _fcLabonlySourceRows = (got && got.rows) || [];
    _fcLabonlySourceOfflineFrom = (got && got.offlineFrom) || null;
  } catch (e) {
    const cached = typeof srcCacheRead === 'function' ? srcCacheRead() : null;
    if (cached) {
      _fcLabonlySourceRows = cached.rows || [];
      _fcLabonlySourceOfflineFrom = cached.at || null;
    }
  }
}

function fcLabonlyPaintProjects() {
  const list = document.getElementById('fc_labonly_project_list');
  if (list) list.innerHTML = fcLabonlyRenderProjectHtml(_fcLabonlyProjects, _fcLabonlyProject && _fcLabonlyProject.id, _fcLabonlyRef.project);
  fcLabonlyPaintChartLine();
}

function fcLabonlyPaintChartLine() {
  const line = document.getElementById('fc_labonly_project_line');
  if (!line) return;
  const isRef = !!(
    _fcLabonlyProject && _fcLabonlyRef.project
    && srcContractsEqual(_fcLabonlyProject.contract, _fcLabonlyRef.project.contract)
  );
  line.textContent = fcLabonlyChartLine(isRef);
}

function fcLabonlySelectProject(id) {
  _fcLabonlyProject = (_fcLabonlyProjects || []).find(p => String(p.id) === String(id)) || null;
  fcLabonlyPaintProjects();
}

function fcLabonlyPaintSources() {
  const qEl = document.getElementById('fc_labonly_source');
  const list = document.getElementById('fc_labonly_source_list');
  const note = document.getElementById('fc_labonly_offline');
  if (list) {
    list.innerHTML = fcLabonlyRenderSourceHtml(
      _fcLabonlySourceRows,
      qEl ? qEl.value : _fcLabonlySource,
      _fcLabonlySourceOfflineFrom
    );
  }
  if (note) {
    if (_fcLabonlySourceOfflineFrom) {
      note.style.display = '';
      const day = typeof srcCacheDay === 'function' ? srcCacheDay(_fcLabonlySourceOfflineFrom) : '';
      note.textContent = '(offline copy from ' + day + ')';
    } else {
      note.style.display = 'none';
    }
  }
  if (_fcLabonlySource) fcLabonlyShowSourceLine(_fcLabonlySource);
}

function fcLabonlySelectSource(name) {
  _fcLabonlySource = name || '';
  const inp = document.getElementById('fc_labonly_source');
  if (inp) inp.value = _fcLabonlySource;
  fcLabonlyShowSourceLine(_fcLabonlySource);
  const list = document.getElementById('fc_labonly_source_list');
  if (list) list.style.display = 'none';
}

function fcLabonlyShowSourceLine(name) {
  const el = document.getElementById('fc_labonly_source_line');
  const inp = document.getElementById('fc_labonly_source');
  if (inp && typeof srcShowApprovalLine === 'function') {
    srcShowApprovalLine(inp, name);
  }
  if (el && !document.getElementById('fc_labonly_source_src_status')) {
    const rows = (_fcLabonlySourceRows || []).filter(r =>
      (typeof srcStockpileKey === 'function' ? srcStockpileKey(r.stockpile_location) : String(r.stockpile_location || '').toLowerCase())
      === (typeof srcStockpileKey === 'function' ? srcStockpileKey(name) : String(name || '').toLowerCase())
    );
    if (!rows.length) { el.textContent = ''; return; }
    const worst = srcWorstForSource(rows);
    const st = worst && worst.status;
    const mat = (worst && worst.row && worst.row.material_type) || '';
    if (st === 'expired') el.textContent = 'Approval: expired ' + (typeof srcMdy === 'function' ? srcMdy(worst.row.expire_date) : '') + ' for ' + mat;
    else if (st === 'failed') el.textContent = 'Approval: failed for ' + mat;
    else if (st === 'expiring') el.textContent = 'Approval: expiring ' + srcMdy(worst.row.expire_date) + ' for ' + mat;
    else if (st === 'approved') el.textContent = 'Approval: approved until ' + srcMdy(worst.row.expire_date) + ' for ' + mat;
    else el.textContent = 'Approval: no test' + (mat ? ' for ' + mat : '');
  }
}

function fcLabonlyPaintMaterials() {
  const wrap = document.getElementById('fc_labonly_material_chips');
  if (!wrap) return;
  const mats = (typeof srcDefaultMaterials === 'function' ? srcDefaultMaterials() : []).map(m => m.name);
  const esc = typeof srcEsc === 'function' ? srcEsc : (s => String(s || ''));
  const all = mats.concat(['Other…']);
  wrap.innerHTML = all.map(name => {
    const on = (_fcLabonlyMaterial === name) || (name === 'Other…' && _fcLabonlyMaterial === '__other__');
    return '<button type="button" class="fc-labonly-chip' + (on ? ' is-on' : '') + '" data-mat="' + esc(name) + '" onclick="fcLabonlySetMaterial(this.getAttribute(\'data-mat\'))">' + esc(name) + '</button>';
  }).join('');
  const other = document.getElementById('fc_labonly_material_other');
  if (other) other.style.display = _fcLabonlyMaterial === '__other__' ? '' : 'none';
}

function fcLabonlySetMaterial(name) {
  _fcLabonlyMaterial = name === 'Other…' ? '__other__' : name;
  fcLabonlyPaintMaterials();
}

function fcLabonlyPaintWhere() {
  ['Stockpile', 'Face', 'Station'].forEach(k => {
    const btn = document.getElementById('fc_labonly_where_' + k.toLowerCase());
    if (btn) btn.classList.toggle('is-on', k === _fcLabonlyWhereKind);
  });
}

function fcLabonlySetWhere(kind) {
  _fcLabonlyWhereKind = kind;
  fcLabonlyPaintWhere();
}

function fcLabonlyCurrentCategory() {
  const switchEl = document.getElementById('fc_labonly_cat');
  const startCat = document.getElementById('fc_s_category');
  return fcLabonlyCategoryForPurpose(
    _fcLabonlyPurpose,
    switchEl && switchEl.value,
    startCat && startCat.value
  );
}

function fcLabonlyCurrentMaterial() {
  if (_fcLabonlyMaterial === '__other__') {
    const other = document.getElementById('fc_labonly_material_other');
    return (other && other.value || '').trim();
  }
  return _fcLabonlyMaterial || '';
}

async function fcSaveLabonlySample() {
  const srcInp = document.getElementById('fc_labonly_source');
  const source = ((srcInp && srcInp.value) || _fcLabonlySource || '').trim();
  const whereText = (document.getElementById('fc_labonly_where_text') || {}).value || '';
  const tech = (document.getElementById('fc_labonly_tech') || {}).value || '';
  const date = (document.getElementById('fc_labonly_date') || {}).value || new Date().toISOString().slice(0, 10);
  const job = typeof fcReadStoredJob === 'function' ? fcReadStoredJob() : null;
  let isRef = false;
  if (_fcLabonlyProject && _fcLabonlyRef.project && !_fcLabonlyRef.ambiguous) {
    isRef = srcContractsEqual(_fcLabonlyProject.contract, _fcLabonlyRef.project.contract);
  }
  if (_fcLabonlyRef.ambiguous) isRef = false;
  if (!_fcLabonlyRef.project && !srcReadReferenceProjectCache()) isRef = false;
  const payload = fcBuildLabonlyPayload({
    purpose: _fcLabonlyPurpose,
    category: fcLabonlyCurrentCategory(),
    project: _fcLabonlyProject,
    isReference: isRef,
    jobContract: (!_fcLabonlyProject && job && job.contract) ? job.contract : null,
    source: source,
    material: fcLabonlyCurrentMaterial(),
    whereKind: _fcLabonlyWhereKind,
    whereText: whereText,
    tech: tech,
    date: date
  });
  const btn = document.getElementById('fc_labonly_save');
  if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
  let row = null;
  let lastError = null;
  try {
    const category = payload.test_category;
    const offlineCreate = typeof labtrakSampleCreateIsOffline === 'function' && labtrakSampleCreateIsOffline();
    let requested = '';
    if (!offlineCreate && typeof getNextTestNumber === 'function') {
      const next = await getNextTestNumber(category);
      if (next != null) requested = String(next);
    }
    const insertFn = async function (p) {
      const rec = Object.assign({}, p);
      if (requested) rec.test_no = requested;
      return dbWrite('samples', 'insert', rec, null, { group: typeof labtrakDraftGroup === 'function' ? labtrakDraftGroup() : undefined });
    };
    const result = await fcInsertLabonlySample(payload, insertFn);
    if (result && result.error) lastError = result.error;
    else row = result && (result.data || result);
    if (row && result && result.queued) row._offline = true;
  } catch (e) {
    lastError = e;
  }
  if (btn) { btn.disabled = false; btn.textContent = 'Save lab sample'; }
  if (!row) {
    if (typeof showToast === 'function') showToast('Could not save lab sample: ' + ((lastError && lastError.message) || 'unknown error'), 'error');
    return null;
  }
  if (typeof fcInvalidateLastTestNumberCache === 'function') fcInvalidateLastTestNumberCache();
  fcLabonlyShowSaved(row, _fcLabonlyProject, isRef);
  try { if (typeof showQR === 'function') showQR(row); } catch (e) {}
  return row;
}

function fcLabonlyShowSaved(sample, project, isRef) {
  const form = document.getElementById('fc_labonly_form');
  const saved = document.getElementById('fc_labonly_saved');
  if (form) form.style.display = 'none';
  if (saved) saved.style.display = '';
  const line = document.getElementById('fc_labonly_saved_line');
  const projLabel = (project && (project.contract || srcProjectCardName(project))) || 'no project';
  let text = 'Lab sample saved · Test No. ' + (sample && sample.test_no || '') + ' · ' + projLabel;
  if (isRef) text += ' · will update the chart when approved';
  if (line) line.textContent = text;
}

function fcLabonlyNewSameProject() {
  const keep = _fcLabonlyProject;
  const keepPurpose = _fcLabonlyPurpose;
  fcOpenLabonlyPanel({ purpose: keepPurpose });
  _fcLabonlyProject = keep;
  fcLabonlyPaintProjects();
}

async function fcAddLinkedBag() {
  if (_fcLabonlyAddingBag) return activeFC_linkedSampleId;
  if (activeFC_linkedSampleId) {
    fcFinishPulledBag();
    return activeFC_linkedSampleId;
  }
  _fcLabonlyAddingBag = true;
  const header = (typeof fcGetCachedHeaderRecord === 'function' ? fcGetCachedHeaderRecord() : null) || {};
  const fieldTestId = activeFC_fieldTestId || (activeFC_table === 'field_tests' ? activeFC_sessionId : null);
  const payload = {
    test_no: activeFC_testNo || header.test_no || null,
    test_category: header.test_category || (document.getElementById('fc_s_category') || {}).value || 'soil',
    contract: header.contract || null,
    road: header.road || null,
    fa_project: header.fa_project || null,
    contractor: header.contractor || null,
    location: header.location || null,
    material_type: header.material_type || null,
    sampled_by: header.sampled_by || null,
    date_sampled: header.date_sampled || new Date().toISOString().slice(0, 10),
    sample_type: 'Field Control',
    status: 'pending',
    record_kind: 'linked',
    field_test_id: fieldTestId,
    remarks: (typeof FC_LAB_STUB_REMARKS !== 'undefined' ? FC_LAB_STUB_REMARKS[1] : 'FC linked field event — density + lab bag.')
  };
  const writeOpts = { group: typeof labtrakDraftGroup === 'function' ? labtrakDraftGroup() : undefined };
  let sampleRow = null;
  try {
    const { data, error, queued } = await dbWrite('samples', 'insert', payload, null, writeOpts);
    if (error) throw error;
    sampleRow = data;
    if (queued && sampleRow) sampleRow._offline = true;
    if (fieldTestId && sampleRow && sampleRow.id) {
      await dbWrite('field_tests', 'update', { sample_id: sampleRow.id, field_workflow: 'linked' }, fieldTestId, writeOpts);
      if (typeof fcCacheRecord === 'function') {
        fcCacheRecord('field_tests', fieldTestId, { sample_id: sampleRow.id, field_workflow: 'linked' });
        fcCacheRecord('samples', sampleRow.id, sampleRow);
      }
    }
    activeFC_linkedSampleId = sampleRow && sampleRow.id;
    fcFinishPulledBag();
  } catch (e) {
    if (typeof showToast === 'function') showToast('Could not add lab bag: ' + (e && e.message || e), 'error');
  }
  _fcLabonlyAddingBag = false;
  return activeFC_linkedSampleId;
}

function fcFinishPulledBag() {
  const tabSample = document.getElementById('fctab-sample');
  if (tabSample) tabSample.style.display = '';
  const tog = document.getElementById('fc_lab_sample_toggle');
  if (tog) { tog.checked = true; if (typeof fcToggleLabSample === 'function') fcToggleLabSample(true); }
  if (typeof switchFCTab === 'function') switchFCTab('sample');
  fcSyncPulledBagButtons();
  if (typeof updateFCSessionBanner === 'function') updateFCSessionBanner();
}


// ── Start a core drill session (separate from density/lab field events) ──
async function startFC_CoreSession() {
  if (!db) { showToast('Not connected to database', 'error'); return; }
  if (activeFC_sessionId && _fcIntent && _fcIntent !== 'core') {
    showToast('End the open field session before starting a core drill.', 'info');
    return;
  }

  const category = (document.getElementById('fc_cd_category')?.value || 'soil');
  const _cnEl = document.getElementById('fc_cd_coreno');
  const requestedCoreNo = fcGetCoreStartNoFromInput(_cnEl);
  const today = new Date().toISOString().slice(0, 10);

  const headerData = {
    test_category: category,
    contract:      (document.getElementById('fc_cd_contract')?.value  || '').trim() || null,
    road:          (document.getElementById('fc_cd_road')?.value      || '').trim() || null,
    location:      (document.getElementById('fc_cd_location')?.value  || '').trim() || null,
    material_type: (document.getElementById('fc_cd_material')?.value  || '').trim() || null,
    sampled_by:    (document.getElementById('fc_cd_tech')?.value      || '').trim() || null,
    date_sampled:  document.getElementById('fc_cd_date')?.value || today,
  };

  const btn = document.querySelector('#fc_core_start_card .btn-core-start');
  if (btn) { btn.textContent = 'Creating…'; btn.disabled = true; }

  let fieldTestRow = null;
  let lastError = null;
  try {
    fieldTestRow = await fcTryInsertCoreDrill({
      ...headerData,
      field_workflow: 'core_drill',
      test_date: headerData.date_sampled,
    }, requestedCoreNo);
  } catch (e) {
    lastError = e;
  }

  if (btn) { btn.innerHTML = fcCoreStartBtnHtml(); btn.disabled = false; }

  if (!fieldTestRow) {
    showToast('Could not start core drill: ' + (lastError?.message || 'unknown error'), 'error');
    return;
  }

  fcActivateSession({
    intent: 'core',
    category,
    primary: fieldTestRow,
    table: 'field_tests',
    linkedSample: null,
    fieldTest: fieldTestRow,
    coreNo: requestedCoreNo,
  });

  showToast(`Core drill started — Core # ${requestedCoreNo}`, 'success');
  if (typeof fieldGuideAdvanceTo === 'function') fieldGuideAdvanceTo('core-log');
}

function fcNormalizeCoreNo(v) {
  return String(v || '').trim();
}

function fcIsNumericCoreNo(v) {
  return /^\d+$/.test(fcNormalizeCoreNo(v));
}

function fcParseCoreNum(v) {
  const s = fcNormalizeCoreNo(v);
  if (!fcIsNumericCoreNo(s)) return null;
  const n = parseInt(s, 10);
  return n > 0 ? n : null;
}

function fcCoreIconHtml(size) {
  const cls = size === 'lg' ? 'fc-core-icon--lg' : (size === 'sm' ? 'fc-core-icon--sm' : 'fc-core-icon--md');
  return `<span class="fc-core-icon ${cls}" aria-hidden="true"><img src="${FC_CORE_ICON_SRC}" alt=""></span>`;
}

function fcCoreStartBtnHtml() {
  return fcCoreIconHtml('sm') + ' START CORE DRILL SESSION';
}

function fcCollectCoreSessionNums(contract) {
  const nums = [];
  const match = (c) => !contract || (c || '').trim().toLowerCase() === contract.trim().toLowerCase();
  (allCoreDrills || []).forEach(c => {
    if (!match(c.contract)) return;
    const n = fcParseCoreNum(c.core_no) ?? fcParseCoreNum(c.test_no);
    if (n) nums.push(n);
  });
  (allFieldTests || []).forEach(ft => {
    if (ft.field_workflow !== 'core_drill') return;
    if (!match(ft.contract)) return;
    const n = fcParseCoreNum(ft.core_no) ?? fcParseCoreNum(ft.test_no);
    if (n) nums.push(n);
  });
  return nums;
}

function fcSchemaMissingColumn(error, column) {
  const msg = (error?.message || '').toLowerCase();
  return msg.includes("'" + column + "'") || msg.includes(column);
}

async function fcInsertCoreDrillSession(rec) {
  let result = await dbWrite('field_tests', 'insert', rec);
  if (result.error && fcSchemaMissingColumn(result.error, 'core_no')) {
    const fallback = { ...rec };
    delete fallback.core_no;
    result = await dbWrite('field_tests', 'insert', fallback);
  }
  return result;
}

function fcIsDuplicateKeyError(error) {
  const msg = (error?.message || '').toLowerCase();
  return msg.includes('duplicate') || msg.includes('unique') || msg.includes('conflict');
}

async function fcTryInsertCoreDrill(record, requestedCoreNo) {
  const trimmed = fcNormalizeCoreNo(requestedCoreNo);
  const category = record.test_category || 'soil';
  const withCoreNo = { ...record, core_no: trimmed || null };
  let inserted = null;
  let lastError = null;

  if (trimmed && !fcIsNumericCoreNo(trimmed)) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const testNo = attempt === 0
        ? trimmed
        : String((await getNextTestNumber(category) || Date.now()) + attempt);
      const rec = { ...withCoreNo, test_no: testNo };
      const { data, error, queued } = await fcInsertCoreDrillSession(rec);
      if (!error) {
        if (queued) showToast('Offline — session queued locally', 'info');
        return data ? { ...data, core_no: data.core_no || trimmed } : data;
      }
      lastError = error;
      if (!fcIsDuplicateKeyError(error)) break;
    }
    if (lastError) throw lastError;
    return null;
  }

  // Numeric core # — store in core_no; use the shared FY/CY test_no sequence for field_tests.test_no
  const coreNo = trimmed || '1';
  const recBase = { ...withCoreNo, core_no: coreNo };
  let nextTestNo = await getNextTestNumber(category);
  for (let attempt = 0; attempt < 8; attempt++) {
    const testNo = nextTestNo != null ? String(nextTestNo + attempt) : String(Date.now() + attempt);
    const rec = { ...recBase, test_no: testNo };
    const { data, error, queued } = await fcInsertCoreDrillSession(rec);
    if (!error) {
      inserted = data ? { ...data, core_no: data.core_no || coreNo } : data;
      if (queued) showToast('Offline — session queued locally', 'info');
      break;
    }
    lastError = error;
    if (!fcIsDuplicateKeyError(error)) break;
  }
  if (!inserted && lastError) throw lastError;
  return inserted;
}

async function fcRefreshCoreSessionNo() {
  const input = document.getElementById('fc_cd_coreno');
  const hint  = document.getElementById('fc_cd_coreno_hint');
  if (!input) return;
  const contract = (document.getElementById('fc_cd_contract')?.value || '').trim();
  let suggested = 1;
  if (contract) {
    let nums = fcCollectCoreSessionNums(contract);
    if (!nums.length && db) {
      try {
        const [cores, fts] = await Promise.all([
          fetchAllLabtrakRows(() => db.from('core_drills').select('id,core_no,test_no,contract').eq('contract', contract)),
          fetchAllLabtrakRows(() => db.from('field_tests').select('id,core_no,test_no,contract').eq('contract', contract).eq('field_workflow', 'core_drill')),
        ]);
        (cores || []).forEach(c => {
          const n = fcParseCoreNum(c.core_no) ?? fcParseCoreNum(c.test_no);
          if (n) nums.push(n);
        });
        (fts || []).forEach(ft => {
          const n = fcParseCoreNum(ft.core_no) ?? fcParseCoreNum(ft.test_no);
          if (n) nums.push(n);
        });
      } catch (e) { /* default 1 */ }
    }
    if (nums.length) suggested = Math.max(...nums) + 1;
  }
  const s = String(suggested);
  input.placeholder = s;
  if (hint) hint.textContent = `(suggested: ${s} — numbers or letters OK)`;
  if (!input.dataset.userTouched) input.value = '';
}

function fcClearFieldEventIntentUi() {
  _fcIntent = '';
  const intentInput = document.getElementById('fc_s_intent');
  if (intentInput) intentInput.value = '';
  ['density', 'lab', 'both'].forEach(k => {
    const btn = document.getElementById('fc_intent_' + k);
    if (!btn) return;
    btn.style.borderColor = 'var(--border)';
    btn.style.background = 'var(--panel)';
    btn.style.boxShadow = 'none';
    const icon = btn.querySelector('div:first-child');
    if (icon) icon.style.opacity = '0.6';
  });
  const hint = document.getElementById('fc_intent_last_hint');
  if (hint) hint.style.display = 'none';
}

function fcShowCoreDrillStart() {
  fcSetModuleMode('core');
  const coreNo = document.getElementById('fc_cd_coreno');
  if (coreNo && !fcCoreSessionOpen()) coreNo.focus({ preventScroll: true });
}

function fcOpenCoreDrillFromHub() {
  switchView('fieldcontrol');
  setTimeout(() => fcSetModuleMode('core'), 80);
}

// ── Apply intent routing to tabs (show/hide + auto-navigate) ─
function fcApplyIntentToTabs(intent, category) {
  const tabLB68   = document.getElementById('fctab-lb68');
  const tabNuke   = document.getElementById('fctab-dmf68c');
  const tabSample = document.getElementById('fctab-sample');
  const toggleCard = document.getElementById('fc_lab_toggle_card');

  if (intent === 'core') {
    fcSetModuleMode('core');
  } else if (intent === 'density') {
    const tabCore = document.getElementById('fctab-core');
    if (tabCore) tabCore.style.display = 'none';
    if (tabSample) tabSample.style.display = '';
    if (tabLB68)   tabLB68.style.display   = '';
    if (tabNuke)   tabNuke.style.display    = '';
    if (toggleCard) toggleCard.style.display = 'none';
    switchFCTab('dmf68c');
    const tog = document.getElementById('fc_lab_sample_toggle');
    if (tog) { tog.checked = false; fcToggleLabSample(false); }
    if (typeof fcSyncPulledBagButtons === 'function') fcSyncPulledBagButtons();
  } else if (intent === 'lab') {
    const tabCore = document.getElementById('fctab-core');
    if (tabCore) tabCore.style.display = 'none';
    if (tabLB68)   tabLB68.style.display   = 'none';
    if (tabNuke)   tabNuke.style.display    = 'none';
    if (tabSample) tabSample.style.display  = '';
    if (toggleCard) toggleCard.style.display = 'none';
    switchFCTab('sample');
    const tog = document.getElementById('fc_lab_sample_toggle');
    if (tog) { tog.checked = true; fcToggleLabSample(true); }
  } else {
    const tabCore = document.getElementById('fctab-core');
    if (tabCore) tabCore.style.display = 'none';
    if (category === 'aggregate') {
      if (tabLB68) tabLB68.style.display = 'none';
      if (tabNuke) tabNuke.style.display  = 'none';
    } else {
      if (tabLB68) tabLB68.style.display = '';
      if (tabNuke) tabNuke.style.display  = '';
    }
    if (tabSample) tabSample.style.display = '';
    if (toggleCard) toggleCard.style.display = 'none';
    switchFCTab(category === 'aggregate' ? 'sample' : 'dmf68c');
    const tog = document.getElementById('fc_lab_sample_toggle');
    if (tog) { tog.checked = true; fcToggleLabSample(true); }
  }
}

// ── Test number tracker helpers ───────────────────────────────
// Soil: fiscal-year (July 1 → June 30). Aggregate: calendar-year (Jan 1 → Dec 31).
function getPeriodStart(category) {
  const now = new Date();
  if (category === 'aggregate') {
    return new Date(now.getFullYear(), 0, 1); // Jan 1 this year
  }
  // Soil — fiscal year starts July 1
  const y = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
  return new Date(y, 6, 1); // July 1
}

function periodLabel(category) {
  const start = getPeriodStart(category);
  if (category === 'aggregate') {
    return `CY${start.getFullYear()} · since Jan 1, ${start.getFullYear()}`;
  }
  const fy = (start.getFullYear() + 1).toString().slice(-2);
  return `FY${fy} · since Jul 1, ${start.getFullYear()}`;
}

async function getLastTestNumber(category) {
  const cat = category || 'soil';
  const hit = _fcLastTestNoCache[cat];
  if (hit && (Date.now() - hit.at) < 60000) return hit.value;
  if (!db) return null;
  const startIso = getPeriodStart(cat).toISOString();
  let max = 0;
  const tables = ['samples', 'field_tests'];
  for (const table of tables) {
    try {
      const data = await fetchAllLabtrakRows(() => {
        let query = db.from(table)
          .select('id,test_no,created_at')
          .eq('test_category', cat)
          .gte('created_at', startIso);
        if (table === 'samples') query = query.is('deleted_at', null);
        return query;
      });
      (data || []).forEach(r => {
        const n = parseInt(String(r.test_no).replace(/[^\d]/g,''), 10);
        if (!isNaN(n) && n > max) max = n;
      });
    } catch (e) { /* next table */ }
  }
  const value = max || null;
  _fcLastTestNoCache[cat] = { at: Date.now(), value };
  return value;
}

async function getNextTestNumber(category) {
  const last = await getLastTestNumber(category);
  return (last == null ? 1 : last + 1);
}

// Populate the FC start-state tracker card and prefill the test-no input
async function loadFCStartTracker() {
  const elSoil = document.getElementById('fc_last_soil');
  const elAgg  = document.getElementById('fc_last_agg');
  const elSoilP = document.getElementById('fc_soil_period');
  const elAggP  = document.getElementById('fc_agg_period');
  if (elSoilP) elSoilP.textContent = periodLabel('soil');
  if (elAggP)  elAggP.textContent  = periodLabel('aggregate');

  const [lastSoil, lastAgg] = await Promise.all([
    getLastTestNumber('soil'),
    getLastTestNumber('aggregate'),
  ]);
  if (elSoil) elSoil.textContent = lastSoil != null ? String(lastSoil + 1) : '—';
  if (elAgg)  elAgg.textContent  = lastAgg  != null ? String(lastAgg + 1)  : '—';

  const cat = document.getElementById('fc_s_category')?.value || 'soil';
  const last = cat === 'aggregate' ? lastAgg : lastSoil;
  const input = document.getElementById('fc_s_testno');
  const hint  = document.getElementById('fc_s_testno_hint');
  if (input && !(typeof labtrakSampleCreateIsOffline === 'function' && labtrakSampleCreateIsOffline())) {
    const suggested = last != null ? String(last + 1) : '1';
    input.placeholder = suggested;
    if (hint) hint.textContent = `(suggested: ${suggested})`;
  }
  fcRefreshCoreSessionNo();
}

// Called when the category dropdown changes — updates the suggested test number
async function fcOnCategoryChange() {
  const cat = document.getElementById('fc_s_category')?.value || 'soil';
  const input = document.getElementById('fc_s_testno');
  const hint  = document.getElementById('fc_s_testno_hint');
  if (!input) return;
  if (typeof labtrakSampleCreateIsOffline === 'function' && labtrakSampleCreateIsOffline()) {
    if (typeof syncLabtrakOfflineSampleNumberFields === 'function') syncLabtrakOfflineSampleNumberFields();
    return;
  }
  const next = await getNextTestNumber(cat);
  const suggested = next != null ? String(next) : '1';
  // Always update placeholder and hint with the suggested number
  input.placeholder = suggested;
  if (hint) hint.textContent = `(suggested: ${suggested})`;
  // Only auto-fill the value if the user hasn't typed their own number
  if (!input.dataset.userTouched) {
    input.value = '';  // Leave blank — placeholder shows the suggestion
  }
}

// Resume an FC session directly by sample row id (used by Field Control clicks)
async function fcResumeSessionById(id) {
  if (!db) { showToast('Not connected to database', 'error'); return; }

  let fieldTest = (allFieldTests || []).find(r => r.id === id);
  if (!fieldTest) {
    const { data } = await db.from('field_tests').select('*').eq('id', id).maybeSingle();
    if (data) fieldTest = data;
  }
  if (fieldTest) {
    if (!(allFieldTests || []).find(r => r.id === fieldTest.id)) allFieldTests.unshift(fieldTest);
    let linked = null;
    if (fieldTest.sample_id) linked = await fcFetchRecord(fieldTest.sample_id, 'samples');
    const intent = fieldTest.field_workflow === 'core_drill' ? 'core' : (linked ? 'both' : 'density');
    switchView('fieldcontrol');
    fcActivateSession({
      intent,
      category: fieldTest.test_category || 'soil',
      primary: fieldTest,
      table: 'field_tests',
      linkedSample: linked,
      fieldTest,
    });
    const intentLabel = intent === 'core' ? 'Core drill' : intent === 'density' ? 'Density only' : 'Density + lab';
    const resumeLabel = intent === 'core'
      ? ('Core #' + (fieldTest.core_no || fieldTest.test_no || '—'))
      : (fieldTest.test_no || '—');
    showToast(`Resumed: ${resumeLabel} — ${intentLabel}`, 'success');
    return;
  }

  const sample = await fcFetchRecord(id, 'samples');
  if (!sample || sample.deleted_at) { showToast('Could not load record', 'error'); return; }

  const resumeIntent = fcIntentFromRecord(sample);
  let linkedFieldTest = null;
  if (sample.field_test_id) linkedFieldTest = await fcFetchRecord(sample.field_test_id, 'field_tests');

  switchView('fieldcontrol');
  if (resumeIntent === 'both' && linkedFieldTest) {
    fcActivateSession({
      intent: 'both',
      category: sample.test_category || 'soil',
      primary: linkedFieldTest,
      table: 'field_tests',
      linkedSample: sample,
      fieldTest: linkedFieldTest,
    });
  } else {
    fcActivateSession({
      intent: resumeIntent,
      category: sample.test_category || 'soil',
      primary: sample,
      table: 'samples',
      linkedSample: resumeIntent === 'lab' ? sample : null,
      fieldTest: linkedFieldTest,
    });
  }
  const intentLabel = resumeIntent === 'density' ? 'Density only' : resumeIntent === 'lab' ? 'Lab sample' : 'Density + lab';
  showToast(`Resumed: ${sample.test_no} — ${intentLabel}`, 'success');
}

// Derive FC intent from a stored record's record_kind / sample_type.
// Used on resume so techs see the same tabs they started with.
function fcIntentFromRecord(s) {
  if (!s) return 'both';
  const kind = s.record_kind || '';
  const type = s.sample_type || '';
  if (kind === 'linked' || (type === 'Field Control' && s.field_test_id)) return 'both';
  if (kind === 'density_test' || type === 'density_test') return 'density';
  if (kind === 'lab_sample') return 'lab';
  if (type === 'nuclear_placeholder' || type === 'aggregate_placeholder') {
    return (s.lab_data || s.density_data) ? 'both' : 'density';
  }
  if (type === 'Field Control') return 'lab';
  return 'both';
}

// ══════════════════════════════════════════════════════════════
// CORE DRILL — pavement core logging
// ══════════════════════════════════════════════════════════════

function fcGetSessionHeader() {
  const rec = fcGetCachedHeaderRecord();
  return {
    test_no:      activeFC_testNo || rec?.test_no || null,
    contract:     rec?.contract || null,
    road:         rec?.road || null,
    location:     rec?.location || null,
    sampled_by:   rec?.sampled_by || (currentUser?.name || '').split(' ').pop() || null,
    date_drilled: rec?.date_sampled || rec?.test_date || new Date().toISOString().slice(0, 10),
    field_test_id: activeFC_fieldTestId || (activeFC_table === 'field_tests' ? activeFC_sessionId : null),
  };
}

function fcSuggestNextCoreNo() {
  const el = document.getElementById('fc_core_no');
  if (!el || el.dataset.userTouched) return;
  const nums = (activeFC_sessionCores || []).map(c => fcParseCoreNum(c.core_no)).filter(n => n != null);
  const next = nums.length ? Math.max(...nums) + 1 : 1;
  el.value = String(next);
}

function fcClearCorePhoto() {
  _fcCorePhotoData = null;
  const prev = document.getElementById('fc_core_photo_preview');
  const clr = document.getElementById('fc_core_photo_clear');
  const btn = document.getElementById('fc_core_photo_btn');
  const inp = document.getElementById('fc_core_photo_input');
  if (prev) { prev.src = ''; prev.style.display = 'none'; }
  if (clr) clr.style.display = 'none';
  if (btn) btn.style.display = '';
  if (inp) inp.value = '';
}

function fcApplyCorePhotoThumb(thumbData) {
  _fcCorePhotoData = thumbData;
  const prev = document.getElementById('fc_core_photo_preview');
  const clr = document.getElementById('fc_core_photo_clear');
  const btn = document.getElementById('fc_core_photo_btn');
  if (prev) { prev.src = thumbData.thumb; prev.style.display = ''; }
  if (clr) clr.style.display = '';
  if (btn) btn.style.display = 'none';
  showToast('Photo attached ✓', 'success');
}

function fcTriggerCorePhotoInput() {
  const inp = document.getElementById('fc_core_photo_input');
  if (inp) inp.click();
}

let _fcCoreCameraStream = null;

async function fcOpenCoreCamera() {
  const overlay = document.getElementById('fc_core_camera_overlay');
  const video = document.getElementById('fc_core_camera_video');
  if (!navigator.mediaDevices?.getUserMedia || !overlay || !video) {
    fcTriggerCorePhotoInput();
    return;
  }
  try {
    fcCloseCoreCamera();
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    });
    _fcCoreCameraStream = stream;
    video.srcObject = stream;
    overlay.classList.add('open');
    overlay.setAttribute('aria-hidden', 'false');
  } catch (e) {
    console.warn('fcOpenCoreCamera:', e);
    showToast('Opening camera picker…', 'info');
    fcTriggerCorePhotoInput();
  }
}

function fcCloseCoreCamera() {
  const overlay = document.getElementById('fc_core_camera_overlay');
  const video = document.getElementById('fc_core_camera_video');
  if (_fcCoreCameraStream) {
    _fcCoreCameraStream.getTracks().forEach(t => t.stop());
    _fcCoreCameraStream = null;
  }
  if (video) video.srcObject = null;
  if (overlay) {
    overlay.classList.remove('open');
    overlay.setAttribute('aria-hidden', 'true');
  }
}

async function fcSnapCorePhoto() {
  const video = document.getElementById('fc_core_camera_video');
  if (!video || !video.videoWidth) {
    showToast('Camera not ready yet', 'error');
    return;
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    fcApplyCorePhotoThumb(fcCompressCoreSource(canvas, 'core.jpg'));
    fcCloseCoreCamera();
  } catch (e) {
    showToast('Photo error: ' + e.message, 'error');
  }
}

function fcCompressCoreSource(source, name) {
  const sw = source.videoWidth || source.naturalWidth || source.width;
  const sh = source.videoHeight || source.naturalHeight || source.height;
  const maxW = 480;
  const scale = sw > maxW ? maxW / sw : 1;
  const w = Math.round(sw * scale);
  const h = Math.round(sh * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(source, 0, 0, w, h);
  return {
    thumb: canvas.toDataURL('image/jpeg', 0.65),
    captured_at: new Date().toISOString(),
    name: name || 'core.jpg',
  };
}

async function fcCompressCorePhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read image'));
      el.src = url;
    });
    return fcCompressCoreSource(img, file.name || 'core.jpg');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function fcClearCoreForm() {
  document.getElementById('fc_core_edit_id').value = '';
  ['fc_core_station','fc_core_lane','fc_core_thickness','fc_core_depth','fc_core_gps','fc_core_remarks'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  const layer = document.getElementById('fc_core_layer');
  if (layer) layer.value = '';
  const coreNo = document.getElementById('fc_core_no');
  if (coreNo) { delete coreNo.dataset.userTouched; coreNo.value = ''; }
  fcClearCorePhoto();
  fcSuggestNextCoreNo();
}

// samples — optional Field Control columns (may be absent on older Supabase schemas)
const FC_SAMPLE_OPTIONAL_KEYS = ['field_test_id', 'record_kind', 'nuclear_data', 'density_data'];

function fcParseSchemaCacheColumn(msg) {
  const m = (msg || '').match(/could not find the '([^']+)' column/i);
  return m ? m[1] : null;
}

function fcIsSchemaCacheColumnError(msg) {
  const lower = (msg || '').toLowerCase();
  return lower.includes('schema cache') || lower.includes('could not find the');
}

function fcSanitizeSampleInsertPayload(payload) {
  if (!payload || typeof payload !== 'object') return payload;
  const out = { ...payload };
  FC_SAMPLE_OPTIONAL_KEYS.forEach(k => {
    if (out[k] == null) delete out[k];
  });
  return out;
}

// core_drills — explicit column list (never reference status; column may be absent)
const FC_CORE_DRILL_SELECT = 'id,test_no,contract,road,location,station,lane,core_no,gps_coordinates,thickness_in,depth_in,layer_type,remarks,photo_data,field_test_id,sampled_by,date_drilled,created_at,updated_at';
const FC_CORE_DRILL_WRITE_KEYS = ['test_no','contract','road','location','station','lane','core_no','gps_coordinates','thickness_in','depth_in','layer_type','remarks','photo_data','field_test_id','sampled_by','date_drilled','created_by','updated_by','updated_at'];

function fcSanitizeCoreDrillPayload(payload) {
  if (!payload || typeof payload !== 'object') return payload;
  const out = {};
  FC_CORE_DRILL_WRITE_KEYS.forEach(k => {
    if (Object.prototype.hasOwnProperty.call(payload, k)) out[k] = payload[k];
  });
  return out;
}

function offlineQueueSanitizeCoreDrills() {
  const q = offlineQueueGet();
  let changed = false;
  const cleaned = q.map(op => {
    if (op.table === 'core_drills') {
      const payload = fcSanitizeCoreDrillPayload(op.payload);
      if (JSON.stringify(payload) !== JSON.stringify(op.payload)) changed = true;
      return { ...op, payload };
    }
    if (op.table === 'field_tests' && op.op === 'insert') {
      const payload = fcSanitizeFieldTestInsertPayload(op.payload);
      if (JSON.stringify(payload) !== JSON.stringify(op.payload)) changed = true;
      return { ...op, payload };
    }
    if (op.table === 'samples') {
      const payload = fcSanitizeSampleInsertPayload(op.payload);
      if (JSON.stringify(payload) !== JSON.stringify(op.payload)) changed = true;
      return { ...op, payload };
    }
    return op;
  });
  if (changed) offlineQueueSave(cleaned);
}

function fcSanitizeFieldTestInsertPayload(payload) {
  if (!payload || typeof payload !== 'object') return payload;
  const out = { ...payload };
  delete out.status;
  return out;
}

async function fcHandleCorePhoto(input) {
  const file = input?.files?.[0];
  if (!file) return;
  try {
    fcApplyCorePhotoThumb(await fcCompressCorePhoto(file));
  } catch (e) {
    showToast('Photo error: ' + e.message, 'error');
  }
}

async function fcLoadSessionCores(fieldTestId) {
  const ftId = fieldTestId || activeFC_fieldTestId || (activeFC_table === 'field_tests' ? activeFC_sessionId : null);
  activeFC_sessionCores = [];
  if (!ftId || !db) {
    fcRenderCoreList();
    return;
  }
  try {
    const { data, error } = await db.from('core_drills')
      .select(FC_CORE_DRILL_SELECT)
      .eq('field_test_id', ftId)
      .order('created_at', { ascending: true });
    if (error) throw error;
    activeFC_sessionCores = data || [];
    (data || []).forEach(c => {
      const idx = (allCoreDrills || []).findIndex(x => x.id === c.id);
      if (idx >= 0) allCoreDrills[idx] = c;
      else allCoreDrills.unshift(c);
    });
  } catch (e) {
    console.warn('fcLoadSessionCores:', e);
  }
  fcRenderCoreList();
  updateFCSessionBanner();
}

function fcRenderCoreList() {
  const list = document.getElementById('fc_core_session_list');
  const countEl = document.getElementById('fc_core_session_count');
  const cores = activeFC_sessionCores || [];
  if (countEl) countEl.textContent = String(cores.length);
  if (!list) return;
  if (!cores.length) {
    list.innerHTML = '<div style="padding:8px 0;color:var(--muted);">No cores logged yet — fill the form above and tap Save Core.</div>';
    return;
  }
  list.innerHTML = cores.map(c => {
    const thumb = c.photo_data?.thumb || '';
    const thumbHtml = thumb ? `<img src="${thumb}" alt="" style="width:40px;height:40px;object-fit:cover;border-radius:4px;border:1px solid var(--border);flex-shrink:0;">` : '';
    return `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 0;border-bottom:1px solid var(--border);">
      <div style="display:flex;align-items:center;gap:10px;min-width:0;">
        ${thumbHtml}
        <div style="min-width:0;">
          <div style="color:var(--text);font-weight:700;">Core ${c.core_no || '—'} <span style="color:#c084fc;font-size:9px;">${c.layer_type || ''}</span></div>
          <div style="font-size:9px;color:var(--muted);">${c.station || '—'} · ${c.lane || '—'} · ${c.thickness_in != null ? c.thickness_in + ' in' : '—'}${c.depth_in ? ' / ' + c.depth_in + ' deep' : ''}</div>
        </div>
      </div>
      <div style="display:flex;gap:6px;flex-shrink:0;">
        <button class="btn btn-ghost" style="font-size:9px;padding:4px 8px;" onclick="fcEditCore('${c.id}')">EDIT</button>
        <button class="btn btn-ghost" style="font-size:9px;padding:4px 8px;color:var(--red2);" onclick="fcDeleteCore('${c.id}')">✕</button>
      </div>
    </div>`;
  }).join('');
}

function maptrakEditLoadedCore(id) {
  if ((activeFC_sessionCores || []).some(c => c.id === id)) fcEditCore(id);
}

function fcEditCore(id) {
  const c = (activeFC_sessionCores || []).find(x => x.id === id);
  if (!c) return;
  document.getElementById('fc_core_edit_id').value = c.id;
  const set = (id, val) => { const el = document.getElementById(id); if (el) el.value = val ?? ''; };
  set('fc_core_no', c.core_no);
  set('fc_core_station', c.station);
  set('fc_core_lane', c.lane);
  set('fc_core_layer', c.layer_type);
  set('fc_core_thickness', c.thickness_in);
  set('fc_core_depth', c.depth_in);
  set('fc_core_gps', c.gps_coordinates);
  set('fc_core_remarks', c.remarks);
  const coreNo = document.getElementById('fc_core_no');
  if (coreNo) coreNo.dataset.userTouched = '1';
  _fcCorePhotoData = c.photo_data || null;
  const prev = document.getElementById('fc_core_photo_preview');
  const clr = document.getElementById('fc_core_photo_clear');
  const thumb = c.photo_data?.thumb;
  if (thumb && prev) { prev.src = thumb; prev.style.display = ''; if (clr) clr.style.display = ''; }
  else fcClearCorePhoto();
  scrollActiveViewTop();
  showToast('Editing core ' + (c.core_no || ''), 'info');
}

async function fcDeleteCore(id) {
  if (!confirm('Delete this core record?')) return;
  if (!db) { showToast('Not connected', 'error'); return; }
  const { error } = await db.from('core_drills').delete().eq('id', id);
  if (error) { showToast('Delete failed: ' + error.message, 'error'); return; }
  activeFC_sessionCores = (activeFC_sessionCores || []).filter(c => c.id !== id);
  allCoreDrills = (allCoreDrills || []).filter(c => c.id !== id);
  fcRenderCoreList();
  updateFCSessionBanner();
  showToast('Core deleted', 'info');
}

async function fcSaveCore() {
  if (!db) { showToast('Not connected to database', 'error'); return; }
  const header = fcGetSessionHeader();
  if (!header.field_test_id) { showToast('No active core drill session', 'error'); return; }

  const coreNo = (document.getElementById('fc_core_no')?.value || '').trim();
  const layer = (document.getElementById('fc_core_layer')?.value || '').trim();
  const thickness = parseFloat(document.getElementById('fc_core_thickness')?.value);
  if (!coreNo) { showToast('Core # is required', 'error'); return; }
  if (!layer) { showToast('Layer is required', 'error'); return; }
  if (isNaN(thickness) || thickness <= 0) { showToast('Thickness (in) is required', 'error'); return; }

  const depthVal = document.getElementById('fc_core_depth')?.value;
  const depth = depthVal ? parseFloat(depthVal) : null;

  const gpsRaw = (document.getElementById('fc_core_gps')?.value || '').trim();
  const gpsCoords = gpsRaw ? (() => {
    const parsed = parseGPS(gpsRaw, true);
    return parsed ? formatCoreGPS(parsed.lat, parsed.lng) : gpsRaw;
  })() : null;

  const payload = fcSanitizeCoreDrillPayload({
    test_no:         header.test_no,
    contract:        header.contract,
    road:            header.road,
    location:        header.location,
    station:         (document.getElementById('fc_core_station')?.value || '').trim() || null,
    lane:            (document.getElementById('fc_core_lane')?.value || '').trim() || null,
    core_no:         coreNo,
    gps_coordinates: gpsCoords,
    thickness_in:    thickness,
    depth_in:        depth != null && !isNaN(depth) ? depth : null,
    layer_type:      layer,
    remarks:         (document.getElementById('fc_core_remarks')?.value || '').trim() || null,
    photo_data:      _fcCorePhotoData || null,
    field_test_id:   header.field_test_id,
    sampled_by:      header.sampled_by,
    date_drilled:    header.date_drilled,
  });

  const editId = (document.getElementById('fc_core_edit_id')?.value || '').trim();
  let saved = null;
  if (editId) {
    const { data, error, queued } = await dbWrite('core_drills', 'update', payload, editId);
    if (error) { showToast('Save failed: ' + error.message, 'error'); return; }
    saved = data;
    if (queued) showToast('Offline — core queued locally', 'info');
    const idx = activeFC_sessionCores.findIndex(c => c.id === editId);
    if (idx >= 0) activeFC_sessionCores[idx] = { ...activeFC_sessionCores[idx], ...saved };
  } else {
    const { data, error, queued } = await dbWrite('core_drills', 'insert', payload);
    if (error) { showToast('Save failed: ' + error.message, 'error'); return; }
    saved = data;
    if (queued) showToast('Offline — core queued locally', 'info');
    activeFC_sessionCores.push(saved);
    allCoreDrills.unshift(saved);
  }

  fcClearCoreForm();
  fcRenderCoreList();
  updateFCSessionBanner();
  showToast(`Core ${coreNo} saved ✓`, 'success');
  if (document.getElementById('mapOverlay')?.classList.contains('open')) {
    openProjectMap(
      header.contract,
      header.location || header.road || header.contract || 'Core drill',
      { fieldTestId: header.field_test_id }
    );
  }
}

function fcOpenSessionMap() {
  const header = fcGetCachedHeaderRecord();
  const contract = header?.contract;
  const fieldTestId = activeFC_fieldTestId || (activeFC_table === 'field_tests' ? activeFC_sessionId : null);
  const hasSessionGps = (activeFC_sessionCores || []).some(c => c.gps_coordinates);
  if (!contract && !fieldTestId && !hasSessionGps) {
    showToast('No contract or GPS on this session', 'error');
    return;
  }
  openProjectMap(contract, header?.location || header?.road || contract || 'Core drill', { fieldTestId });
}

async function loadCoreTrack() {
  const list = document.getElementById('fc_core_track_list');
  if (!list) return;
  if (!db) {
    list.textContent = 'Connect to Supabase to see core track.';
    return;
  }
  list.textContent = 'Loading…';
  try {
    window.allCoreDrills = await loadAllCoreDrillsFromCloud(true);
    renderCoreTrack();
  } catch (e) {
    window.allCoreDrills = [];
    setLabtrakSourceUnreachable(e);
    list.textContent = labtrakUnreachableMessage(e);
  }
}

function renderCoreTrack() {
  const list = document.getElementById('fc_core_track_list');
  if (!list) return;

  const contractQ = (document.getElementById('fc_core_filter_contract')?.value || '').trim().toLowerCase();
  const dateQ = (document.getElementById('fc_core_filter_date')?.value || '').trim();

  let rows = [...(window.allCoreDrills || [])];
  if (contractQ) rows = rows.filter(c =>
    (c.contract || '').toLowerCase().includes(contractQ) ||
    (c.location || '').toLowerCase().includes(contractQ)
  );
  if (dateQ) rows = rows.filter(c => (c.date_drilled || '').startsWith(dateQ));

  if (!rows.length) {
    list.innerHTML = '<div style="padding:8px 0;color:var(--muted);">' +
      (contractQ || dateQ ? 'No cores match your filter.' : 'No cores logged yet — start a Core Drill session above.') +
      '</div>';
    return;
  }

  list.innerHTML = rows.slice(0, 25).map(c => {
    const dateStr = c.date_drilled
      ? new Date(c.date_drilled + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
      : '—';
    const mapBtn = c.gps_coordinates
      ? `<button class="btn btn-ghost" style="font-size:9px;padding:4px 8px;" onclick="openProjectMap('${(c.contract||'').replace(/'/g,"\\'")}','${(c.location||c.contract||'Core drill').replace(/'/g,"\\'")}', { fieldTestId: ${c.field_test_id ? `'${c.field_test_id}'` : 'null'} })">MAP</button>`
      : '';
    return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 0;border-bottom:1px solid var(--border);">
      <div style="min-width:0;">
        <div style="color:var(--text);font-weight:700;">${c.test_no || '—'} · Core ${c.core_no || '—'} <span style="color:#c084fc;font-size:9px;">${c.layer_type || ''}</span></div>
        <div style="font-size:9px;color:var(--muted);">${c.contract || '—'} · ${c.station || '—'} · ${c.thickness_in != null ? c.thickness_in + ' in' : '—'} · ${dateStr}</div>
      </div>
      <div style="display:flex;gap:6px;flex-shrink:0;">${mapBtn}</div>
    </div>`;
  }).join('');
}

// ══════════════════════════════════════════════════════════════
// DENSITY RECORDS — field_tests table view
// Shows closed density-only tests beneath the FC session UI.
// ══════════════════════════════════════════════════════════════

async function loadDensityRecords() {
  if (!db) {
    window.allFieldTests = [];
    return;
  }
  try {
    window.allFieldTests = await loadAllFieldTestsFromCloud(true);
    renderDensityRecords();
    _fcOpenTestsCache.closed = (window.allFieldTests || []).filter(r => r.status === 'closed' && r.field_workflow !== 'core_drill');
    if (typeof fcRenderOpenTests === 'function') fcRenderOpenTests();
    if (typeof refreshSampleDependentViews === 'function') refreshSampleDependentViews();
  } catch(e) {
    window.allFieldTests = [];
    setLabtrakSourceUnreachable(e);
    console.warn('loadDensityRecords:', e);
  }
}

async function loadOpenFieldSessions() {
  const list = document.getElementById('fc_open_sessions_list');
  const card = document.getElementById('fc_open_sessions_card');
  if (!list) return;
  if (!db) {
    list.textContent = 'Connect to Supabase to see open sessions.';
    return;
  }
  list.textContent = 'Loading…';
  try {
    let openTests = null;
    try {
      openTests = await fetchAllLabtrakRows(() => db.from('field_tests')
        .select('id,test_no,core_no,contract,location,sampled_by,field_workflow,sample_id,test_category,created_at,status')
        .eq('status', 'open'));
    } catch (ftErr) {
      if (fcSchemaMissingColumn(ftErr, 'status') || fcSchemaMissingColumn(ftErr, 'core_no')) {
        const data = await fetchAllLabtrakRows(() => db.from('field_tests')
          .select('id,test_no,contract,location,sampled_by,field_workflow,sample_id,test_category,created_at'));
        openTests = (data || []).filter(r => (r.status || 'open') !== 'closed');
      } else {
        throw ftErr;
      }
    }

    const openLab = await fetchAllLabtrakRows(() => db.from('samples')
      .select('id,test_no,contract,location,sampled_by,record_kind,field_test_id,test_category,created_at')
      .is('deleted_at', null)
      .in('record_kind', ['lab_sample', 'linked'])
      .neq('status', 'complete'));

    const ftIds = new Set((openTests || []).map(r => r.id));
    const labOnly = (openLab || []).filter(s => !s.field_test_id || !ftIds.has(s.field_test_id));
    const closed = (window.allFieldTests || []).filter(r => r.status === 'closed' && r.field_workflow !== 'core_drill');
    _fcOpenTestsCache = { tests: openTests || [], lab: labOnly, closed };
    fcRenderOpenTests();
  } catch (e) {
    list.textContent = 'Could not load open sessions.';
    console.warn('loadOpenFieldSessions:', e);
  }
}

function fdr_clearFilters() {
  const c = document.getElementById('fdr_filter_contract');
  const d = document.getElementById('fdr_filter_date');
  if (c) c.value = '';
  if (d) d.value = '';
  renderDensityRecords();
}

function renderDensityRecords() {
  const list = document.getElementById('fdr_list');
  if (!list) return;

  const contractQ = (document.getElementById('fdr_filter_contract')?.value || '').trim().toLowerCase();
  const dateQ     = (document.getElementById('fdr_filter_date')?.value || '').trim();

  let rows = [...(window.allFieldTests || [])].filter(r => r.status === 'closed' && r.field_workflow !== 'core_drill');

  if (contractQ) rows = rows.filter(r =>
    (r.contract||'').toLowerCase().includes(contractQ) ||
    (r.location||'').toLowerCase().includes(contractQ)
  );
  if (dateQ) rows = rows.filter(r => (r.test_date||r.date_sampled||'').startsWith(dateQ));

  if (!rows.length) {
    list.innerHTML = '<div style="font-family:var(--mono);font-size:11px;color:var(--muted);text-align:center;padding:24px 16px;">' +
      (contractQ || dateQ
        ? 'No records match your filter.'
        : 'No closed density tests yet. Density-only sessions will appear here after END SESSION.') +
      '</div>';
    return;
  }

  list.innerHTML = rows.map(r => {
    const testNo   = r.test_no       || '—';
    const contract = r.contract      || '—';
    const location = r.location      || '—';
    const material = r.material_type || '—';
    const tech     = r.sampled_by    || '—';
    const dateRaw  = r.test_date || r.date_sampled || '';
    const dateStr  = dateRaw
      ? new Date(dateRaw + 'T12:00:00').toLocaleDateString('en-US', { month:'short', day:'numeric', year:'numeric' })
      : '—';
    const category = r.test_category || 'soil';

    // Nuclear % chip from nuclear_data JSON
    let nukeChip = '';
    if (r.nuclear_data) {
      try {
        const nd = typeof r.nuclear_data === 'string' ? JSON.parse(r.nuclear_data) : r.nuclear_data;
        const pct = nd.percent_compaction ?? nd.percentCompaction ?? nd.percent ?? null;
        if (pct != null) {
          const pass = parseFloat(pct) >= 95;
          nukeChip = '<span style="font-family:var(--mono);font-size:9px;padding:2px 8px;border-radius:10px;' +
            'background:' + (pass ? 'rgba(46,204,120,0.12)' : 'rgba(229,77,77,0.12)') + ';' +
            'color:'       + (pass ? 'var(--green2)'         : 'var(--red2)')          + ';' +
            'border:1px solid ' + (pass ? 'rgba(46,204,120,0.3)' : 'rgba(229,77,77,0.3)') + ';margin-left:6px;">' +
            (pass ? '✓' : '✗') + ' ' + parseFloat(pct).toFixed(1) + '%</span>';
        }
      } catch(e) {}
    }

    // LB-68 chip
    const lbChip = (r.density_data || r.lab_data)
      ? '<span style="font-family:var(--mono);font-size:9px;padding:2px 8px;border-radius:10px;background:rgba(46,204,120,0.12);color:var(--green2);border:1px solid rgba(46,204,120,0.3);margin-left:6px;">✓ LB-68</span>'
      : '';

    const catColor = category === 'aggregate' ? 'var(--gold)' : 'var(--accent2)';
    const catDot   = category === 'aggregate' ? '◆' : '●';

    return '<div class="card" style="margin-bottom:10px;border:1px solid var(--border);">' +
      '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;">' +
        '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">' +
          '<span style="font-family:var(--mono);font-size:9px;color:' + catColor + ';">' + catDot + '</span>' +
          '<span style="font-family:var(--mono);font-size:15px;font-weight:700;color:var(--text);">' + testNo + '</span>' +
          lbChip + nukeChip +
        '</div>' +
        '<span style="font-family:var(--mono);font-size:9px;color:var(--muted);">' + dateStr + '</span>' +
      '</div>' +
      '<div style="margin-top:8px;display:grid;grid-template-columns:1fr 1fr;gap:4px 14px;">' +
        '<div style="font-family:var(--mono);font-size:10px;color:var(--muted);">Contract: <span style="color:var(--text);">' + contract + '</span></div>' +
        '<div style="font-family:var(--mono);font-size:10px;color:var(--muted);">Tech: <span style="color:var(--text);">' + tech + '</span></div>' +
        '<div style="font-family:var(--mono);font-size:10px;color:var(--muted);">Location: <span style="color:var(--text);">' + location + '</span></div>' +
        '<div style="font-family:var(--mono);font-size:10px;color:var(--muted);">Material: <span style="color:var(--text);">' + material + '</span></div>' +
      '</div>' +
    '</div>';
  }).join('');
}

// Show/hide DMF-68C and LB-68 tabs based on category
function fcApplyCategoryToTabs(category) {
  const isAgg = category === 'aggregate';
  const tabLB68   = document.getElementById('fctab-lb68');
  const tabNuke   = document.getElementById('fctab-dmf68c');
  const subLB68   = document.getElementById('fcsub-lb68');
  const subNuke   = document.getElementById('fcsub-dmf68c');
  if (tabLB68) tabLB68.style.display = isAgg ? 'none' : '';
  if (tabNuke) tabNuke.style.display = isAgg ? 'none' : '';
  if (isAgg) {
    if (subLB68) subLB68.style.display = 'none';
    if (subNuke) subNuke.style.display = 'none';
  }
  // Toggle visibility is managed by fcApplyIntentToTabs (not here).
}
