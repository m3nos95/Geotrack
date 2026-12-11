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

// ── State #2 (provisional) ───────────────────────────────────────────────
// Fitted from real DelDOT LB-68 / DMF-68C sheets, NOT digitized from the paper chart.
// Verify against the State #2 chart; an admin can override curves via family.adminCurves.
// Model (v2): peaks (S, T) sit on the straight boundary T = A + B*S; each curve is a straight dry-side
// line of slope FC_STATE2_SLOPE pcf per 1 % moisture through its peak. 27 curves, evenly spaced 108 -> 132 pcf
// (Aaron counted 27 on the paper chart; chart covers 108-132 pcf and 4-15 % moisture).
const FC_STATE2_FAMILY_ID = 'state-2';
const FC_STATE2_VERSION = 2;
const FC_STATE2_SLOPE = 1.27;
const FC_STATE2_BOUNDARY_A = 44.741, FC_STATE2_BOUNDARY_B = -0.275377; // T = A + B*S, pinned at (S 108, T 15.0)
// Per-family one-point window. 'spine80' (default for every other family) = 80-100 % of optimum (T 272).
// 'chart' = the point must lie inside the paper chart.
const FC_STATE2_WINDOW = { mode: 'chart', moistureMin: 4, moistureMax: 15, densityMin: 108, densityMax: 132 };
const FC_STATE2_S_MIN = 108, FC_STATE2_S_MAX = 132, FC_STATE2_CURVE_COUNT = 27;
const FC_STATE2_DATA_S = [116.3, 122.9]; // peaks inside this range are backed by real sheets
const FC_DEFAULT_FAMILY_ID = FC_STATE2_FAMILY_ID;
function fcState2PeakMoisture(S) { return FC_STATE2_BOUNDARY_A + FC_STATE2_BOUNDARY_B * S; }
function fcState2Curves() {
  const out = [];
  const step = (FC_STATE2_S_MAX - FC_STATE2_S_MIN) / (FC_STATE2_CURVE_COUNT - 1);
  for (let k = 0; k < FC_STATE2_CURVE_COUNT; k++) {
    const s = Math.round((FC_STATE2_S_MIN + k * step) * 100) / 100;
    const T = Math.round(fcState2PeakMoisture(s) * 100) / 100;
    const sure = s >= FC_STATE2_DATA_S[0] - 0.5 && s <= FC_STATE2_DATA_S[1] + 0.5;
    out.push({
      id: 's2-' + s.toFixed(2), builtin: true, no: null,
      label: 'S ' + s.toFixed(2) + ' / T ' + T.toFixed(1),
      maxDry: s, optMoist: T, slope: FC_STATE2_SLOPE,
      confidence: sure ? 'fitted' : 'extrapolated',
      points: fcStraightSpinePoints(s, T, FC_STATE2_SLOPE),
    });
  }
  return out;
}

let _fcCurvePickerContext = 'nuclear';
let _fcCurvePickerSelected = null;
let _fcSuggestedFamilyId = FC_DEFAULT_FAMILY_ID;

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
  const ex2 = (list || []).find(f => f && f.id === FC_STATE2_FAMILY_ID);
  const admin = ex2 && Array.isArray(ex2.adminCurves) && ex2.adminCurves.length ? ex2.adminCurves : null;
  const verified = !!(ex2 && ex2.verifiedAgainstChart);
  const s2 = {
    id: FC_STATE2_FAMILY_ID,
    name: verified ? 'State #2' : 'State #2 (provisional)',
    builtin: true,
    provisional: !verified,
    builtinVersion: FC_STATE2_VERSION,
    window: FC_STATE2_WINDOW,
    locked: false,
    contract: (ex2 && ex2.contract) || '',
    material: (ex2 && ex2.material) || '',
    notes: (ex2 && ex2.notes) || 'PROVISIONAL — fitted from real DelDOT LB-68/DMF-68C sheets, not digitized from the paper chart. Verify against the State #2 chart before relying on it. Curves are labelled by peak (S pcf / T %), not by the chart numbers.',
    adminCurves: admin,
    // A saved admin override is never replaced by a new built-in fit. Until an admin acknowledges v2 it shows a notice.
    adminNotice: !!(admin && (ex2.adminAckVersion || 0) < FC_STATE2_VERSION),
    adminAckVersion: (ex2 && ex2.adminAckVersion) || 0,
    verifiedAgainstChart: verified,
    curves: admin || fcState2Curves(),
    createdAt: (ex2 && ex2.createdAt) || '2026-12-10T00:00:00.000Z',
    updatedAt: (ex2 && ex2.updatedAt) || '2026-12-10T00:00:00.000Z',
  };
  return [rec, s2].concat((list || []).filter(f => f && f.id !== FC_HISTORICAL_FAMILY_ID && f.id !== FC_STATE2_FAMILY_ID));
}

function fcOnePointFamilies() {
  const stored = fcLoadFamilies();
  const hist = stored.find(f => f.id === FC_HISTORICAL_FAMILY_ID);
  const state2 = stored.find(f => f.id === FC_STATE2_FAMILY_ID);
  const users = stored.filter(f => f && !f.builtin && !f.deletedAt);
  const t99 = {
    id: FC_T99_FAMILY_ID,
    name: 'AASHTO T 99 reference',
    builtin: true,
    curves: FC_FAMILY_CURVES_T99.map(c => ({ ...c, id: 't99-' + c.no, label: 'Curve ' + c.no })),
  };
  return [state2, hist, t99].concat(users).filter(Boolean);
}

function fcFamilyById(id) {
  return fcOnePointFamilies().find(f => f.id === id) || null;
}

function fcFamilySelectId(context) {
  if (context === 'density') return 'den_curve_family';
  if (context === 'onepoint') return 'op_family';
  return 'nuc_curve_family';
}

function fcCurveSelectId(context) {
  return context === 'density' ? 'den_family' : 'nuc_family';
}

function fcActiveFamilyId(context) {
  const el = document.getElementById(fcFamilySelectId(context || 'nuclear'));
  const id = el && el.value;
  if (id && fcFamilyById(id)) return id;
  return FC_DEFAULT_FAMILY_ID;
}

function fcCurvesForFamily(familyId) {
  const fam = fcFamilyById(familyId);
  return ((fam && fam.curves) || []).filter(c => c && !c.deletedAt);
}

function fcNormalizeCurveNo(val, familyId) {
  if (val == null || val === '') return '';
  const curves = fcCurvesForFamily(familyId || FC_T99_FAMILY_ID);
  const s = String(val);
  const exact = curves.find(c => fcCurveKey(c) === s);
  if (exact) return fcCurveKey(exact);
  // Saved tests from State #2 v1 hold ids like 's2-119.0' (25 curves, 1 pcf apart). Map to the nearest v2 curve.
  const leg = s.match(/^s2-(\d+(?:\.\d+)?)$/);
  if (leg && familyId === FC_STATE2_FAMILY_ID) {
    const S = parseFloat(leg[1]);
    const near = curves.filter(c => c.maxDry != null).sort((a, b) => Math.abs(a.maxDry - S) - Math.abs(b.maxDry - S))[0];
    return near && Math.abs(near.maxDry - S) <= 0.6 ? fcCurveKey(near) : '';
  }
  const m = s.match(/(\d{1,2})/);
  if (!m) return '';
  const n = parseInt(m[1], 10);
  const byNo = curves.find(c => c.no === n);
  return byNo ? String(n) : '';
}

function fcFillFamilySelect(context) {
  const el = document.getElementById(fcFamilySelectId(context));
  if (!el) return;
  const prev = el.value || FC_DEFAULT_FAMILY_ID;
  const fams = fcOnePointFamilies();
  el.innerHTML = fams.map(f => `<option value="${f.id}">${String(f.name || 'Family').replace(/</g, '&lt;')}</option>`).join('');
  el.value = fams.some(f => f.id === prev) ? prev : FC_DEFAULT_FAMILY_ID;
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
  ['nuclear', 'density', 'onepoint'].forEach(ctx => {
    fcFillFamilySelect(ctx);
    if (ctx !== 'onepoint') fcFillCurveSelect(ctx);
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

/** Stub — not wired into nuclear U until Aaron picks T 224 vs DelDOT 130. */
function proctorCorrectMaxDry(maxDry, pctOver, opts) {
  opts = opts || {};
  const method = opts.method || 'deldot130';
  if (method === 't224') return fcProctorCorrectDryDensity(maxDry, pctOver, opts.gm);
  return fcHilfCorrectedMaxDry(maxDry, pctOver);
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

/** One-point window of a family: family.window, else 'spine80'. */
function fcFamilyWindow(familyId) {
  const fam = fcFamilyById(familyId);
  return (fam && fam.window) || { mode: 'spine80' };
}

/** Moisture of the peak (boundary) line at a dry density, for a 'chart' family.
 *  Built-in State #2 uses the fitted straight line; edited or other families interpolate their own peaks. */
function fcFamilyBoundaryMoisture(familyId, dry) {
  const fam = fcFamilyById(familyId);
  if (fam && familyId === FC_STATE2_FAMILY_ID && !(fam.adminCurves && fam.adminCurves.length)) {
    return FC_STATE2_BOUNDARY_A + FC_STATE2_BOUNDARY_B * dry;
  }
  const pk = fcCurvesForFamily(familyId).filter(c => c.maxDry != null && c.optMoist != null).sort((a, b) => a.maxDry - b.maxDry);
  if (pk.length < 2) return Infinity;
  let lo = pk[0], hi = pk[1];
  for (let i = 1; i < pk.length; i++) { lo = pk[i - 1]; hi = pk[i]; if (dry <= pk[i].maxDry) break; }
  if (hi.maxDry === lo.maxDry) return Math.max(lo.optMoist, hi.optMoist);
  return lo.optMoist + (hi.optMoist - lo.optMoist) * (dry - lo.maxDry) / (hi.maxDry - lo.maxDry);
}

/** Is the one-point inside the family's window? { ok, reason } with reason 'moisture' | 'chart'. */
function fcOnePointInWindow(wetDensity, moisture, familyId, curve) {
  const w = fcFamilyWindow(familyId);
  if (w.mode === 'chart') {
    const dry = wetDensity / (1 + moisture / 100);
    if (moisture < w.moistureMin || moisture > w.moistureMax) return { ok: false, reason: 'chart' };
    if (moisture > fcFamilyBoundaryMoisture(familyId, dry) + 1e-9) return { ok: false, reason: 'chart' }; // wet of the peak line
    // density envelope: between the lowest and highest line of the family at this moisture (1 pcf tolerance)
    const curves = fcCurvesForFamily(familyId).filter(c => c.slope != null);
    if (curves.length) {
      const ds = curves.map(c => c.maxDry + c.slope * (moisture - c.optMoist));
      if (dry < Math.min(...ds) - FC_ONE_POINT_FIT_PCF || dry > Math.max(...ds) + FC_ONE_POINT_FIT_PCF) return { ok: false, reason: 'chart' };
    }
    if (dry < w.densityMin - 25 || dry > w.densityMax + 15) return { ok: false, reason: 'chart' };
    return { ok: true };
  }
  return { ok: curve ? fcIsMoistureOnSpine(moisture, curve.optMoist) : true, reason: 'moisture' };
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
  const chartMode = fcFamilyWindow(famId).mode === 'chart';
  let eligible;
  if (chartMode) {
    const chk = fcOnePointInWindow(wetDensity, moisture, famId, null);
    if (!chk.ok) return { fit: false, reason: chk.reason, familyId: famId };
    // a curve is usable if the point is on its dry side (moisture at or below its peak); lines are extended to the chart's left edge
    eligible = curves.filter(c => moisture <= c.optMoist + 1e-9);
  } else {
    eligible = curves.filter(c => fcIsMoistureOnSpine(moisture, c.optMoist));
  }
  if (!eligible.length) return { fit: false, reason: 'moisture', familyId: famId };
  const scored = eligible
    .map(c => ({ ...c, score: chartMode ? Math.abs(wetDensity - fcPredictedWet(c, moisture)) : fcScoreCurveForPoint(c, wetDensity, moisture) }))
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
  if (pick && pick.reason === 'chart') {
    const w = fcFamilyWindow(familyId);
    return `Outside chart: this one-point is outside the ${name} chart (moisture ${w.moistureMin}-${w.moistureMax} %, dry of the peak line, density inside the family). Check the readings or run a full proctor.`;
  }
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
    info.classList.add('is-fail');
    info.style.color = '';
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

function fcRenderCurveChart(opts) {
  opts = opts || {};
  const svg = document.getElementById(opts.svgId || 'fcCurveChartSvg');
  const table = document.getElementById(opts.tableId || 'fcCurveTable');
  const pointInfo = document.getElementById(opts.infoId || 'fcCurvePointInfo');
  if (!svg) return;

  const context = opts.context || _fcCurvePickerContext || 'nuclear';
  const famId = opts.familyId || fcActiveFamilyId(context);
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

  let point = opts.point || null;
  if (!point && !opts.svgId) {
    const read = fcReadOnePoint('nuclear');
    if (read) point = read;
  }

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
      pointInfo.classList.toggle('is-fail', !fits);
      pointInfo.style.color = '';
      pointInfo.textContent = fits
        ? `One-point: ${point.wet.toFixed(1)} pcf wet @ ${point.moist.toFixed(1)}% — curve ${pick.curveNo}`
        : fcMissMessage(famId, pick);
    }
  } else if (pointInfo) {
    pointInfo.classList.remove('is-fail');
    pointInfo.style.color = '';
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
let _fcModuleMode = 'event'; // event | proctors | core  (proctor/foc/onepoint are aliases)
let _fcProctorsTab = 'library'; // library | onepoint | foc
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
function fcAlive(list) {
  return (list || []).filter(x => x && !x.deletedAt);
}
function fcIsoMs(iso) {
  if (!iso) return 0;
  const t = Date.parse(iso);
  return isNaN(t) ? 0 : t;
}
/** Union by id; newer updatedAt wins; missing updatedAt = epoch. Tombstones {id, deletedAt, updatedAt} participate. */
function fcMergeLists(local, remote) {
  const map = new Map();
  const add = (row) => {
    if (!row || row.id == null || row.id === '') return;
    const id = String(row.id);
    const prev = map.get(id);
    if (!prev) { map.set(id, row); return; }
    const a = fcIsoMs(row.updatedAt || row.deletedAt);
    const b = fcIsoMs(prev.updatedAt || prev.deletedAt);
    if (a > b) map.set(id, row);
    else if (a === b && row.deletedAt && !prev.deletedAt) map.set(id, row);
  };
  (remote || []).forEach(add);
  (local || []).forEach(add);
  return Array.from(map.values());
}
function fcTombstone(id, prev) {
  const now = new Date().toISOString();
  return { id, deletedAt: now, updatedAt: now, createdAt: (prev && prev.createdAt) || now };
}

function fcLoadProctors() {
  if (_fcProctorRaw) return _fcProctorRaw;
  try { _fcProctorRaw = JSON.parse(localStorage.getItem(FC_PROCTORS_KEY) || '[]'); } catch { _fcProctorRaw = []; }
  if (!Array.isArray(_fcProctorRaw)) _fcProctorRaw = [];
  return _fcProctorRaw;
}
function fcSaveProctors(list) {
  _fcProctorRaw = list || [];
  try { localStorage.setItem(FC_PROCTORS_KEY, JSON.stringify(_fcProctorRaw)); } catch (e) {}
  fcSharedListCasWrite('proctors', _fcProctorRaw);
}
function fcLoadFamilies() {
  if (!_fcFamilyRaw) {
    try { _fcFamilyRaw = JSON.parse(localStorage.getItem(FC_FOC_FAMILIES_KEY) || '[]'); } catch { _fcFamilyRaw = []; }
    if (!Array.isArray(_fcFamilyRaw)) _fcFamilyRaw = [];
  }
  return fcMergeBuiltinFamily(_fcFamilyRaw);
}
function fcSaveFamilies(list) {
  _fcFamilyRaw = list || [];
  try { localStorage.setItem(FC_FOC_FAMILIES_KEY, JSON.stringify(_fcFamilyRaw)); } catch (e) {}
  fcSharedListCasWrite('curve_families', _fcFamilyRaw);
}

async function fcSharedListCasWrite(id, list) {
  if (typeof sharedOfficeSave === 'function' && !window._officeSyncReady) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  if (typeof db === 'undefined' || !db || !window._dbConnected) {
    if (typeof sharedOfficeSave === 'function') sharedOfficeSave(id, { list: list });
    return;
  }
  const payload = { list: list };
  const who = (typeof currentUser !== 'undefined' && currentUser && currentUser.name) || '';
  let attempt = 0;
  while (attempt < 3) {
    attempt++;
    try {
      const { data: row, error: readErr } = await db.from('labtrak_shared').select('payload, updated_at').eq('id', id).maybeSingle();
      if (readErr) throw readErr;
      if (!row) {
        const { error } = await db.from('labtrak_shared').upsert({
          id, payload, updated_at: new Date().toISOString(), updated_by: who,
        }, { onConflict: 'id' });
        if (error) throw error;
        return;
      }
      const remoteList = row.payload && Array.isArray(row.payload.list) ? row.payload.list : [];
      const merged = fcMergeLists(list, remoteList);
      const { data: updated, error } = await db.from('labtrak_shared')
        .update({ payload: { list: merged }, updated_by: who })
        .eq('id', id)
        .eq('updated_at', row.updated_at)
        .select('id');
      if (error) throw error;
      if (updated && updated.length) {
        if (JSON.stringify(merged) !== JSON.stringify(list)) {
          if (id === 'proctors') {
            _fcProctorRaw = merged;
            try { localStorage.setItem(FC_PROCTORS_KEY, JSON.stringify(merged)); } catch (e) {}
          } else {
            _fcFamilyRaw = merged;
            try { localStorage.setItem(FC_FOC_FAMILIES_KEY, JSON.stringify(merged)); } catch (e) {}
          }
        }
        return;
      }
    } catch (e) {
      if (attempt >= 3) {
        if (typeof showToast === 'function') showToast('Could not sync ' + (id === 'proctors' ? 'proctors' : 'families') + ' — saved on this device.', 'error');
        return;
      }
    }
  }
  if (typeof showToast === 'function') showToast('Could not sync ' + (id === 'proctors' ? 'proctors' : 'families') + ' — saved on this device.', 'error');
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

function fcProctorsTab(tab) {
  if (tab) _fcProctorsTab = tab;
  ['library', 'onepoint', 'foc'].forEach(t => {
    const btn = document.getElementById('fcptab-' + t);
    if (btn) btn.classList.toggle('active', t === _fcProctorsTab);
  });
  const lib = document.getElementById('fc_proctor_state');
  const op = document.getElementById('fc_onepoint_state');
  const foc = document.getElementById('fc_foc_state');
  if (lib) lib.style.display = _fcProctorsTab === 'library' ? '' : 'none';
  if (op) op.style.display = _fcProctorsTab === 'onepoint' ? '' : 'none';
  if (foc) foc.style.display = _fcProctorsTab === 'foc' ? '' : 'none';
  if (_fcProctorsTab === 'library') {
    fcRenderProctorList();
    if (!_fcProctorEditId) fcProctorNew();
    else fcProctorLoad(_fcProctorEditId);
  }
  if (_fcProctorsTab === 'onepoint') fcRenderOnePointTab();
  if (_fcProctorsTab === 'foc') {
    if (!_fcFocEditId) _fcFocEditId = FC_DEFAULT_FAMILY_ID;
    fcRenderFocFamilyList();
    fcRenderFocDetail();
  }
}

function fcSetModuleMode(mode) {
  const alias = mode || 'event';
  if (alias === 'proctor') {
    _fcModuleMode = 'proctors';
    _fcProctorsTab = 'library';
  } else if (alias === 'foc') {
    _fcModuleMode = 'proctors';
    _fcProctorsTab = 'foc';
  } else if (alias === 'onepoint') {
    _fcModuleMode = 'proctors';
    _fcProctorsTab = 'onepoint';
  } else {
    _fcModuleMode = alias;
  }
  ['event', 'proctors', 'core'].forEach(m => {
    const btn = document.getElementById('fcmode-' + m);
    if (btn) btn.classList.toggle('active', m === _fcModuleMode);
  });
  const homeEl = document.getElementById('fc_proctors_home');
  const coreEl = document.getElementById('fc_core_state');
  const startEl = document.getElementById('fc_start_state');
  const activeEl = document.getElementById('fc_active_state');
  const densWrap = document.getElementById('fc_density_records');
  const labonlyEl = document.getElementById('fc_labonly_state');

  const showLib = _fcModuleMode !== 'event';
  if (homeEl) homeEl.style.display = _fcModuleMode === 'proctors' ? '' : 'none';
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

  if (_fcModuleMode === 'proctors') fcProctorsTab(_fcProctorsTab);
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

function fcProctorCurveCheck(points, meta) {
  meta = meta || {};
  const pts = (points || [])
    .map(p => ({
      moisture: parseFloat(p.moisture != null ? p.moisture : p.m),
      dryDensity: parseFloat(p.dryDensity != null ? p.dryDensity : p.d),
    }))
    .filter(p => !isNaN(p.moisture) && !isNaN(p.dryDensity) && p.dryDensity > 0)
    .sort((a, b) => a.moisture - b.moisture);
  const usable = pts.length;
  const minPoints = 4;
  let peakIdx = 0;
  pts.forEach((p, i) => { if (p.dryDensity > pts[peakIdx].dryDensity) peakIdx = i; });
  const peakM = pts.length ? pts[peakIdx].moisture : null;
  const dryCount = peakM == null ? 0 : pts.filter(p => p.moisture < peakM - 1e-9).length;
  const wetCount = peakM == null ? 0 : pts.filter(p => p.moisture > peakM + 1e-9).length;
  const bracketed = usable >= 3 && dryCount >= 1 && wetCount >= 1;
  const warnings = [];
  if (usable < minPoints) warnings.push('Need at least ' + minPoints + ' points (mold + moisture cans) to complete');
  if (!bracketed) {
    if (dryCount < 1) warnings.push('Not bracketed — add a point on the dry side');
    else if (wetCount < 1) warnings.push('Not bracketed — add a point on the wet side');
    else warnings.push('Not bracketed — add a point on the dry/wet side');
  }
  const gs = fcProctorNum(meta.zavGs != null ? meta.zavGs : meta.soilGs);
  const saturationFlags = [];
  if (gs && gs > 1) {
    pts.forEach((p, i) => {
      const zav = (gs * 62.4) / (1 + (p.moisture / 100) * gs);
      if (p.dryDensity > zav + 0.05) {
        saturationFlags.push({ i, moisture: p.moisture, dryDensity: p.dryDensity, zav: Math.round(zav * 10) / 10 });
      }
    });
    if (saturationFlags.length) warnings.push(saturationFlags.length + ' point(s) exceed 100% saturation (ZAV)');
  }
  return { usable, minPoints, bracketed, dryCount, wetCount, warnings, saturationFlags };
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
  const check = fcProctorCurveCheck(pts, {});
  if (!check.bracketed || pts.length < 3) {
    return {
      maxDry: Math.round(maxDry * 10) / 10,
      optMoist: Math.round(optMoist * 10) / 10,
      points: pts,
      fit: { method: 'unbracketed' },
      check,
    };
  }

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
    check,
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
  const meta = fcProctorMetaFromForm();
  const peak = fcProctorComputePeak(points);
  const check = fcProctorCurveCheck(points, meta);
  const maxEl = document.getElementById('pr_max_dry');
  const optEl = document.getElementById('pr_opt_moist');
  if (maxEl) maxEl.textContent = peak.maxDry != null ? peak.maxDry.toFixed(1) + ' pcf' : '—';
  if (optEl) optEl.textContent = peak.optMoist != null ? peak.optMoist.toFixed(1) + ' %' : '—';
  const warn = document.getElementById('pr_bracket_warn');
  if (warn) {
    const msgs = (check.warnings || []).slice();
    warn.textContent = msgs.join(' · ');
    warn.style.display = msgs.length ? '' : 'none';
  }
  fcProctorDrawChart(peak, meta);
  return { points, peak, meta, check };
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
  if (st) {
    st.textContent = 'Draft';
    st.classList.add('fc-badge', 'draft');
    st.classList.remove('fc-chip-pass', 'complete');
    st.style.color = '';
  }
  fcProctorRecalc();
  fcRenderProctorList();
}

function fcRenderProctorList() {
  const el = document.getElementById('fcProctorList');
  if (!el) return;
  const list = fcAlive(fcLoadProctors()).slice().sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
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
  const p = fcAlive(fcLoadProctors()).find(x => x.id === id);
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
    const complete = p.status === 'complete';
    st.textContent = complete ? 'Complete' : 'Draft';
    st.classList.add('fc-badge');
    st.classList.toggle('fc-chip-pass', complete);
    st.classList.toggle('complete', complete);
    st.classList.toggle('draft', !complete);
    st.style.color = '';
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
  const { points, peak, meta, check } = fcProctorRecalc();
  const usable = points.filter(p => p.moisture != null && p.dryDensity != null);
  if (markComplete) {
    if (!check || !check.bracketed || check.usable < check.minPoints) {
      const msg = (check && check.warnings && check.warnings[0])
        || 'Not bracketed — add a point on the dry/wet side';
      showToast(msg, 'error');
      return;
    }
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
  const list = fcLoadProctors().map(p => p.id === id ? fcTombstone(id, p) : p);
  if (!list.some(p => p.id === id)) list.push(fcTombstone(id, null));
  fcSaveProctors(list);
  const families = fcLoadFamilies();
  families.forEach(f => {
    (f.curves || []).forEach(c => {
      if (c.proctorId === id) {
        const now = new Date().toISOString();
        c.deletedAt = now;
        c.updatedAt = now;
      }
    });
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
  if (!c || c.deletedAt) return c;
  const p = fcAlive(fcLoadProctors() || []).find(x => x.id === c.proctorId);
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
  const all = fcAlive(fcLoadFamilies());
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
    const used = new Set((family.curves || []).filter(c => c && !c.deletedAt).map(c => c.proctorId));
    const avail = fcAlive(fcLoadProctors()).filter(p => p.status === 'complete' && !used.has(p.id));
    sel.innerHTML = avail.length
      ? avail.map(p => `<option value="${p.id}">${(p.name || 'Proctor').replace(/</g,'&lt;')} — ${p.maxDry} pcf @ ${p.optMoist}%</option>`).join('')
      : '<option value="">No completed proctors available</option>';
  }
  if (table) {
    const curves = (family.curves || []).filter(c => c && !c.deletedAt).map(fcFocResolveCurve);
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
  fcFocDrawFamilyChart({ ...family, curves: (family.curves || []).filter(c => c && !c.deletedAt).map(fcFocResolveCurve) });
  fcFocRenderAdminCurves(family);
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
  const now = new Date().toISOString();
  (family.curves || []).forEach(c => {
    if (c.id === curveId) { c.deletedAt = now; c.updatedAt = now; }
  });
  family.updatedAt = now;
  if (removed?.proctorId) {
    const proctors = fcLoadProctors();
    const pr = proctors.find(p => p.id === removed.proctorId && !p.deletedAt);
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
  if (current && current.builtin) {
    showToast('Built-in families stay in the library', 'info');
    return;
  }
  if (!confirm('Delete this family of curves? Proctors are kept.')) return;
  const id = _fcFocEditId;
  const families = fcLoadFamilies().map(f => f.id === id ? Object.assign({}, f, fcTombstone(id, f)) : f);
  fcSaveFamilies(families);
  const proctors = fcLoadProctors();
  proctors.forEach(p => { if (p.familyId === id && !p.deletedAt) { p.familyId = null; p.updatedAt = new Date().toISOString(); } });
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

function fcCanEditAdminCurves() {
  const role = (typeof currentUser !== 'undefined' && currentUser && currentUser.role) || '';
  return role === 'admin' || role === 'section_admin' || role === 'lab';
}

const FC_STATE2_ADMIN_NOTICE = 'State #2 curves saved by an admin are in use. The built-in State #2 fit was updated to v2 (27 curves, 4-15 % chart window) and does not replace your saved curves. Admins: keep them, or reset to the built-in v2 fit on the family page.';

function fcFocAdminAckNotice() {
  const families = fcLoadFamilies();
  const f = families.find(x => x.id === FC_STATE2_FAMILY_ID);
  if (!f) return;
  f.adminAckVersion = FC_STATE2_VERSION;
  f.updatedAt = new Date().toISOString();
  fcSaveFamilies(families);
  fcRenderFocFamilyList(); fcRenderFocDetail();
}

function fcFocAdminResetToBuiltin() {
  if (!confirm('Replace the saved State #2 curves with the built-in v2 fit (27 curves)? Your edited curves will be removed.')) return;
  const families = fcLoadFamilies();
  const f = families.find(x => x.id === FC_STATE2_FAMILY_ID);
  if (!f) return;
  f.adminCurves = null;
  f.adminAckVersion = FC_STATE2_VERSION;
  f.updatedAt = new Date().toISOString();
  fcSaveFamilies(families);
  fcRenderFocFamilyList(); fcRenderFocDetail();
  showToast('State #2 reset to the built-in v2 fit', 'success');
}

function fcFocRenderAdminCurves(family) {
  const wrap = document.getElementById('fcFocAdminCurves');
  if (!wrap) return;
  const show = family && family.id === FC_STATE2_FAMILY_ID && fcCanEditAdminCurves();
  wrap.style.display = show ? '' : 'none';
  if (!show) return;
  const verified = document.getElementById('foc_verified_chart');
  if (verified) verified.checked = !!family.verifiedAgainstChart;
  const nb = document.getElementById('fcFocAdminNotice');
  if (nb) nb.style.display = family.adminNotice ? '' : 'none';
  const table = document.getElementById('fcFocAdminTable');
  if (!table) return;
  const rows = (family.adminCurves && family.adminCurves.length) ? family.adminCurves : (family.curves || []).filter(c => c && !c.deletedAt);
  table.innerHTML = `<table class="pr-data-tbl" style="width:100%;"><thead><tr><th>S (pcf)</th><th>T (%)</th><th>Slope</th><th></th></tr></thead><tbody>` +
    rows.map((c, i) => {
      const s = c.maxDry != null ? c.maxDry : '';
      const t = c.optMoist != null ? c.optMoist : '';
      const sl = c.slope != null ? c.slope : FC_STATE2_SLOPE;
      return `<tr>
        <td><input class="form-input foc-admin-s" data-i="${i}" type="number" step="0.1" value="${s}"></td>
        <td><input class="form-input foc-admin-t" data-i="${i}" type="number" step="0.1" value="${t}"></td>
        <td><input class="form-input foc-admin-sl" data-i="${i}" type="number" step="0.01" value="${sl}"></td>
        <td><button type="button" class="btn btn-ghost" style="color:var(--red2);font-size:10px;" onclick="fcFocAdminRemoveRow(${i})">Remove</button></td>
      </tr>`;
    }).join('') + `</tbody></table>`;
}

function fcFocAdminReadRows() {
  const ss = [...document.querySelectorAll('.foc-admin-s')];
  return ss.map((el, i) => {
    const s = fcProctorNum(el.value);
    const t = fcProctorNum(document.querySelectorAll('.foc-admin-t')[i]?.value);
    const sl = fcProctorNum(document.querySelectorAll('.foc-admin-sl')[i]?.value) || FC_STATE2_SLOPE;
    if (s == null || t == null) return null;
    return {
      id: 's2-' + Number(s).toFixed(1),
      builtin: true, no: null,
      label: 'S ' + Number(s).toFixed(1) + ' / T ' + Number(t).toFixed(1),
      maxDry: s, optMoist: t, slope: sl,
      confidence: 'admin',
      points: fcStraightSpinePoints(s, t, sl),
    };
  }).filter(Boolean);
}

function fcFocAdminAddRow() {
  const table = document.getElementById('fcFocAdminTable');
  if (!table) return;
  const tbody = table.querySelector('tbody');
  if (!tbody) return;
  const i = tbody.children.length;
  const tr = document.createElement('tr');
  tr.innerHTML = `<td><input class="form-input foc-admin-s" data-i="${i}" type="number" step="0.1"></td>
    <td><input class="form-input foc-admin-t" data-i="${i}" type="number" step="0.1"></td>
    <td><input class="form-input foc-admin-sl" data-i="${i}" type="number" step="0.01" value="${FC_STATE2_SLOPE}"></td>
    <td><button type="button" class="btn btn-ghost" style="color:var(--red2);font-size:10px;" onclick="this.closest('tr').remove()">Remove</button></td>`;
  tbody.appendChild(tr);
}

function fcFocAdminRemoveRow(i) {
  const tbody = document.querySelector('#fcFocAdminTable tbody');
  if (!tbody || !tbody.children[i]) return;
  tbody.children[i].remove();
}

function fcFocSaveAdminCurves() {
  const families = fcLoadFamilies();
  let family = families.find(f => f.id === FC_STATE2_FAMILY_ID);
  if (!family) {
    family = { id: FC_STATE2_FAMILY_ID };
    families.push(family);
  }
  family.adminCurves = fcFocAdminReadRows();
  family.adminAckVersion = FC_STATE2_VERSION;
  family.verifiedAgainstChart = !!document.getElementById('foc_verified_chart')?.checked;
  family.updatedAt = new Date().toISOString();
  fcSaveFamilies(families);
  fcRenderFocFamilyList();
  fcRenderFocDetail();
  showToast(family.verifiedAgainstChart ? 'State #2 curves saved (verified)' : 'State #2 curves saved', 'success');
}

function fcOnePointWetDensity() {
  const direct = fcProctorNum(document.getElementById('op_wet')?.value);
  if (direct != null) return direct;
  const ms = fcProctorNum(document.getElementById('op_mold_soil')?.value);
  const m = fcProctorNum(document.getElementById('op_mold')?.value);
  const spec = document.getElementById('op_spec')?.value;
  const vol = fcProctorDefaultMoldVolume(spec);
  if (ms == null || m == null || !vol) return null;
  return fcProctorRound((ms - m) / vol, 1);
}

function fcOverlayOpen() {
  return !!(document.getElementById('nuclearOverlay')?.classList.contains('open')
    || document.getElementById('densityOverlay')?.classList.contains('open'));
}

function fcRenderOnePointTab() {
  fcFillFamilySelect('onepoint');
  const famId = document.getElementById('op_family')?.value || FC_DEFAULT_FAMILY_ID;
  const fam = fcFamilyById(famId);
  const note = document.getElementById('op_provisional_note');
  if (note) {
    const prov = fam && (fam.provisional || /provisional/i.test(fam.name || ''));
    note.style.display = (prov || (fam && fam.adminNotice)) ? '' : 'none';
    note.textContent = (fam && fam.adminNotice) ? FC_STATE2_ADMIN_NOTICE : prov
      ? (fam.notes || 'State #2 (provisional) — fitted from real DelDOT sheets, not digitized from the paper chart. Verify against the State #2 chart before relying on it.')
      : '';
  }
  fcOnePointRecalc();
}

function fcOnePointRecalc() {
  const wet = fcOnePointWetDensity();
  const moist = fcProctorNum(document.getElementById('op_moist')?.value);
  const famId = document.getElementById('op_family')?.value || fcActiveFamilyId('onepoint');
  const out = document.getElementById('op_result');
  const actions = document.getElementById('op_overlay_actions');
  if (actions) actions.style.display = fcOverlayOpen() ? '' : 'none';
  const point = (wet != null && moist != null) ? { wet, moist } : null;
  if (out) {
    if (!point) {
      out.innerHTML = '<span style="color:var(--muted);">Enter wet density (or mold weights) and moisture.</span>';
    } else {
      const pick = fcPickCurveFromOnePoint(point.wet, point.moist, famId);
      const fam = fcFamilyById(famId);
      const curves = fcCurvesForFamily(famId);
      const onSpine = curves.filter(c => fcIsMoistureOnSpine(point.moist, c.optMoist));
      const chartFam = fcFamilyWindow(famId).mode === 'chart';
      const spineTxt = chartFam
        ? (pick && pick.reason === 'chart' ? '' : `Inside the ${(fam && fam.name) || 'family'} chart.`)
        : onSpine.length
        ? `Moisture ${point.moist.toFixed(1)}% is within 80–100% OMC for ${onSpine.length} curve${onSpine.length === 1 ? '' : 's'}.`
        : `Moisture ${point.moist.toFixed(1)}% is outside the 80–100% OMC window for ${(fam && fam.name) || 'this family'}.`;
      if (!pick || pick.fit === false) {
        const miss = fcMissMessage(famId, pick);
        const dist = pick && pick.best && isFinite(pick.best.score)
          ? ` Nearest: ${pick.best.label || ('curve ' + fcCurveKey(pick.best))} (${Number(pick.best.score).toFixed(2)} pcf).`
          : '';
        out.innerHTML = `<div style="color:var(--red2);">${spineTxt} ${miss}${dist}</div>`;
      } else {
        const dist = (typeof pick.score === 'number') ? pick.score.toFixed(2) + ' pcf from the line' : '';
        const label = pick.blended ? `between ${(pick.between || []).join(' & ')}` : (`curve ${pick.curveNo}`);
        out.innerHTML = `<div>${spineTxt}</div><div style="margin-top:6px;"><strong>Nearest: ${label}</strong> · S ${pick.maxDry} pcf / T ${pick.optMoist}% · ${dist}</div>`;
      }
    }
  }
  fcRenderCurveChart({
    svgId: 'opCurveSvg',
    tableId: 'opCurveTable',
    infoId: 'opCurveInfo',
    familyId: famId,
    point: point,
    context: 'onepoint',
  });
}

function fcOnePointCopyToOverlay() {
  const wet = fcOnePointWetDensity();
  const moist = fcProctorNum(document.getElementById('op_moist')?.value);
  const famId = document.getElementById('op_family')?.value || fcActiveFamilyId('onepoint');
  if (wet == null || moist == null) { showToast('Enter wet density and moisture first', 'error'); return; }
  const pick = fcPickCurveFromOnePoint(wet, moist, famId);
  if (!pick || pick.fit === false) {
    showToast(fcMissMessage(famId, pick), 'error');
    return;
  }
  const nucOpen = document.getElementById('nuclearOverlay')?.classList.contains('open');
  const denOpen = document.getElementById('densityOverlay')?.classList.contains('open');
  const famSet = document.getElementById(nucOpen ? 'nuc_curve_family' : 'den_curve_family');
  if (famSet) famSet.value = famId;
  if (nucOpen) {
    fcFillCurveSelect('nuclear');
    fcApplyCurveToNuclear(pick.curveNo, { maxDry: pick.maxDry, optMoist: pick.optMoist });
    showToast('Copied S/T to nuclear worksheet', 'success');
  } else if (denOpen) {
    fcFillCurveSelect('density');
    fcApplyCurveToDensity(pick.curveNo, { maxDry: pick.maxDry, optMoist: pick.optMoist });
    showToast('Copied S/T to LB-68', 'success');
  } else {
    showToast('Open a nuclear or LB-68 overlay to copy', 'error');
  }
}

