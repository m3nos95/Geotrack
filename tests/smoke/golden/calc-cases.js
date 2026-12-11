// Runs INSIDE the LabTrak page (evaluated by labtrak-golden.mjs). Returns a JSON-able
// object of calc outputs. Inputs are synthetic but cover every built-in spec key.
(async () => {
  const out = { specs: {}, aggregate: {}, soil: {}, borrow: {}, conforms: {}, dom: {} };
  const safe = (fn) => { try { return fn(); } catch (e) { return { error: String(e && e.message || e) }; } };
  const clone = (v) => JSON.parse(JSON.stringify(v === undefined ? null : v));

  // 1. Built-in spec tables (defaults: localStorage is empty in a fresh profile).
  out.specs.AGG_TYPES = clone(AGG_TYPES);
  out.specs.SOIL_BORROW_SPECS = clone(SOIL_BORROW_SPECS);
  out.specs.SOIL_SIEVE_NESTS = clone(SOIL_SIEVE_NESTS);

  // 2. Aggregate gradation for every agg type: monotonic accumulated-retained weights.
  for (const [key, spec] of Object.entries(AGG_TYPES)) {
    const sieves = spec.sieves || [];
    const d = { wash_before: 2000, wash_after: 1950, pan: 4.2, pan_weight: 2000 };
    sieves.forEach((s, i) => { d[s] = Math.round((i + 1) * (1900 / (sieves.length + 1)) * 10) / 10; });
    out.aggregate[key] = clone(safe(() => calculateAggregate(d, key, null)));
  }

  // 3. Soil sieve + Atterberg for every nest.
  const soilLab = {
    total_sample_wt: 1500, wash_sample_wt: 480,
    sieves: { '2in': 0, '1in': 35.2, '0.375in': 120.4, no4: 210.9, no10: 300.1, no40: 160.3, no200: 380.7 },
    liquid_limit: { wt_wet_soil_bottle: 45.62, wt_dry_bottle: 40.18, wt_bottle: 22.05, blows: 24 },
    plastic_limit: { wt_wet_soil_bottle: 31.4, wt_dry_bottle: 29.88, wt_bottle: 21.7 },
  };
  for (const nestId of Object.keys(SOIL_SIEVE_NESTS)) {
    const at = safe(() => atterbergCalc(soilLab));
    const calc = safe(() => calculateSieve(clone(soilLab), nestId, at && !at.error ? at : null));
    out.soil[nestId] = { atterberg: clone(at), sieve: clone(calc) };
    if (calc && !calc.error) out.borrow[nestId] = clone(safe(() => scoreBorrow(calc, 28, 9, null)));
  }

  // 4. sampleReportConforms on one aggregate and one soil sample.
  const aggKey = Object.keys(AGG_TYPES)[0];
  out.conforms.aggregate = safe(() => sampleReportConforms({ test_category: 'aggregate', lab_data: { agg_type: aggKey, sieve_data: { wash_before: 2000, pan_weight: 2000 } } }));
  out.conforms.soil = safe(() => sampleReportConforms({ test_category: 'soil', soil_sieve_nest: Object.keys(SOIL_SIEVE_NESTS)[0], lab_data: clone(soilLab) }));
  out.conforms.aggregatePass = safe(() => { const k = '57'; const sp = AGG_TYPES[k]; if (!sp) return 'no-57'; const d = { wash_before: 2000, wash_after: 1990, pan: 1, pan_weight: 2000 }; (sp.sieves || []).forEach((s, i) => { const lo = sp.specs && sp.specs[s]; d[s] = 0; }); return sampleReportConforms({ test_category: 'aggregate', lab_data: { agg_type: k, sieve_data: d } }); });

  // 5. DOM-driven calcs: LB-68 density row (injected inputs), break strength, DMF-68C.
  const host = document.createElement('div'); host.id = 'golden-host'; host.style.display = 'none'; document.body.appendChild(host);
  const put = (id, v) => { let el = document.getElementById(id); if (!el) { el = document.createElement('input'); el.id = id; host.appendChild(el); } el.value = String(v); return el; };
  const val = (id) => { const el = document.getElementById(id); return el ? (el.value !== undefined && el.tagName === 'INPUT' ? el.value : el.textContent) : null; };
  const i = 987;
  ['pct_opt_moisture', 'corr_max', 'pct_comp'].forEach(k => put(`dr_${k}_${i}`, ''));
  const pass = document.createElement('td'); pass.id = `dr_pass_${i}`; host.appendChild(pass);
  const rows = [];
  for (const [moist, opt, maxDry, gravel, dry, req] of [[12.1, 11.5, 118.4, 0, 113.2, ''], [9.8, 11.5, 118.4, 22, 117.9, 95], [14.0, 12.0, 110.0, 35, 99.0, 98]]) {
    put(`dr_moisture_${i}`, moist); put(`dr_opt_moisture_${i}`, opt); put(`dr_max_dry_${i}`, maxDry);
    put(`dr_gravel_${i}`, gravel); put(`dr_dry_density_${i}`, dry); put(`dr_comp_req_${i}`, req);
    safe(() => calcDenRow(i));
    rows.push({ pctOpt: val(`dr_pct_opt_moisture_${i}`), corrMax: val(`dr_corr_max_${i}`), pctComp: val(`dr_pct_comp_${i}`), pass: pass.textContent });
  }
  out.dom.lb68Rows = rows;
  if (document.getElementById('cb_load')) {
    put('cb_load', 75000); put('cb_actual_diam', 4.0);
    safe(() => calcBreakStrength());
    out.dom.breakStrength = val('cb_strength');
  }
  if (document.getElementById('nuc_wd1')) {
    const nuc = { nuc_wd1: 121.3, nuc_wd2: 120.9, nuc_wd3: 121.6, nuc_dd1: 109.8, nuc_dd2: 110.1, nuc_dd3: 109.5,
      nuc_m1: 11.5, nuc_m2: 11.2, nuc_m3: 11.9, nuc_pmy1: 10.4, nuc_pmy2: 10.2, nuc_pmy3: 10.8, nuc_D: 4512.3, nuc_E: 1210.4, nuc_G: 612.5, nuc_H: 1.5 };
    Object.entries(nuc).forEach(([k, v]) => put(k, v));
    safe(() => calcNuclear());
    out.dom.nuclear = {};
    document.querySelectorAll('[id^="nuc_"]').forEach(el => {
      if (!(el.id in nuc) && el.closest('#' + host.id) == null) out.dom.nuclear[el.id] = el.tagName === 'INPUT' ? el.value : el.textContent.trim();
    });
  }
  host.remove();

  // 7. Real DelDOT sheets (LB-68 6/12/2015, DMF-68 REV 5/2025, LB-68C / DMF-68C). "paper" = value printed on the
  // sheet. `diff` = computed - paper. A non-zero diff is a real mismatch between the app and the form.
  {
    const SH = out.sheets = { lb68: [], nuclear: [], report: {} };
    const h2 = document.createElement('div'); h2.style.display = 'none'; document.body.appendChild(h2);
    const set = (id, v) => { let el = document.getElementById(id); if (!el) { el = document.createElement('input'); el.id = id; h2.appendChild(el); } if (el.tagName === 'INPUT' || el.tagName === 'SELECT') el.value = String(v); else el.textContent = String(v); return el; };
    const read = (id) => { const el = document.getElementById(id); if (!el) return null; const t = (el.tagName === 'INPUT' || el.tagName === 'SELECT') ? el.value : el.textContent.trim(); const n = parseFloat(t); return isNaN(n) ? t : n; };
    const dif = (a, b) => (typeof a === 'number' && typeof b === 'number') ? +(a - b).toFixed(2) : 'n/a';
    // LB-68 rows: [no, mc, opt, dd, mdd, corr(paper), pctOpt(paper), pctComp(paper), req]
    const j = 777;
    ['pct_opt_moisture', 'corr_max', 'pct_comp'].forEach(k => set(`dr_${k}_${j}`, ''));
    const pt = document.createElement('td'); pt.id = `dr_pass_${j}`; h2.appendChild(pt);
    [[53, 1.3, 11.6, 116.7, 120.3, 120.3, 11.2, 97.0, 95], [154, 5.9, 11, 120.1, 122.8, 122.8, 53.6, 97.8, 95],
     [155, 6, 10.1, 124.3, 121.7, 121.7, 59.4, 102.1, 95], [156, 5.4, 11.1, 123, 121.9, 121.9, 48.6, 100.9, 95],
     [44, 2, 11.9, 113.5, 119.1, 119.1, 16.8, 95.3, 95], [45, 6.9, 12.1, 112.7, 118.5, 118.5, 57, 95.1, 95],
     [46, 5.9, 11.8, 115.9, 119.6, 119.6, 50, 96.9, 95], ['dmf2', 5.0, 12.6, 116.9, 117.0, 117.0, 39.7, 99.9, 95]].forEach(([no, mc, opt, dd, mdd, corr, pOpt, pComp, req]) => {
      set(`dr_moisture_${j}`, mc); set(`dr_opt_moisture_${j}`, opt); set(`dr_max_dry_${j}`, mdd); set(`dr_gravel_${j}`, '');
      set(`dr_dry_density_${j}`, dd); set(`dr_comp_req_${j}`, req);
      safe(() => calcDenRow(j));
      const got = { corr: read(`dr_corr_max_${j}`), pctOpt: read(`dr_pct_opt_moisture_${j}`), pctComp: read(`dr_pct_comp_${j}`), pass: pt.textContent };
      SH.lb68.push({ no, got, diff: { corr: dif(got.corr, corr), pctOpt: dif(got.pctOpt, pOpt), pctComp: dif(got.pctComp, pComp) } });
    });
    // Nuclear worksheets. Fields: wd[3] dd[3] m[3] y[3] D E G H N O K2 S T U ; paper = {A,B,C,Y,P,Q,R,V,W}
    const NUC = [
      ['dmf77', { wd: [122.4, 122.2, 121.3], dd: [116.6, 117, 116.2], m: [5.9, 5.2, 5.2], y: [5, 4.4, 4.4], D: 11.96, E: 0, N: 8.91, O: 4.52, K2: 9.9, S: 121.8, T: 11.2, U: 121.8 }, { A: 122, B: 5.4, C: 116.6, Y: 4.6, P: 4.39, Q: 131.7, R: 119.8, V: 95.7, W: 41.1 }],
      ['lb39', { wd: [118.1, 118.1, 118.1], dd: [115.7, 115.7, 115.7], m: [2.4, 2.4, 2.4], y: [2.1, 2.1, 2.1], D: 11.9, E: 0, N: 8.82, O: 4.53, K2: 9.9, S: 119.4, T: 11.8, U: 119.4 }, { A: 118.1, B: 2.4, C: 115.7, Y: 2.1, P: 4.29, Q: 128.7, R: 117.1, V: 96.9, W: 17.8 }],
      ['lb2a', { wd: [120, 120, 120], dd: [119.9, 119.9, 119.9], m: [1, 1, 1], y: [1.1, 1.1, 1.1], D: 10, E: 0, N: 8.76, O: 4.53, K2: 9.4, S: 119, T: 11.9, U: 119 }, { C: 119.9, Y: 1.1, P: 4.23, Q: 126.9, R: 116.0, V: 100.8, W: 9.2 }],
      ['lb2b', { wd: [120, 120, 120], dd: [122.2, 122.2, 122.2], m: [1, 1, 1], y: [2.5, 2.5, 2.5], D: 10, E: 0, N: 8.85, O: 4.53, K2: 10.0, S: 119.9, T: 11.7, U: 119.9 }, { C: 122.2, Y: 2.5, P: 4.32, Q: 129.6, R: 117.8, V: 101.9, W: 21.4 }],
      ['lb3a', { wd: [120, 120, 120], dd: [113.8, 113.8, 113.8], m: [1, 1, 1], y: [2.9, 2.9, 2.9], D: 10, E: 0, N: 8.81, O: 4.46, K2: 12.1, S: 117, T: 12.6, U: 117 }, { Y: 2.9, P: 4.35, Q: 130.5, R: 116.41, V: 97.3, W: 23 }],
      ['lb3b', { wd: [120, 120, 120], dd: [112.8, 112.8, 112.8], m: [1, 1, 1], y: [3.3, 3.3, 3.3], D: 10, E: 0, N: 8.82, O: 4.46, K2: 12.3, S: 116.9, T: 12.6, U: 116.9 }, { Y: 3.3, P: 4.36, Q: 130.8, R: 116.47, V: 96.5, W: 26.2 }],
      ['lb3c', { wd: [120, 120, 120], dd: [113.7, 113.7, 113.7], m: [1, 1, 1], y: [1.5, 1.5, 1.5], D: 10, E: 0, N: 8.79, O: 4.46, K2: 11.7, S: 117.3, T: 12.5, U: 117.3 }, { Y: 1.5, P: 4.33, Q: 129.9, R: 116.29, V: 96.9, W: 12 }],
    ];
    const ids = { wd: 'nuc_wd', dd: 'nuc_dd', m: 'nuc_m', y: 'nuc_pmy' };
    NUC.forEach(([name, inp, paper]) => {
      Object.entries(ids).forEach(([k, pre]) => inp[k].forEach((v, n) => set(pre + (n + 1), v)));
      ['D', 'E', 'N', 'O', 'S', 'T', 'U'].forEach(k => set('nuc_' + k, inp[k]));
      set('nuc_G', ''); set('nuc_H', ''); set('nuc_K2', inp.K2); set('nuc_family', '');
      safe(() => calcNuclear());
      const got = { A: read('nuc_A'), B: read('nuc_B'), C: read('nuc_C'), K: read('nuc_K'), P: read('nuc_P'), Q: read('nuc_Q'), R: read('nuc_R'), V: read('nuc_V'), W: read('nuc_W') };
      const diff = {};
      [['A', 'A'], ['B', 'B'], ['C', 'C'], ['K', 'Y'], ['P', 'P'], ['Q', 'Q'], ['R', 'R'], ['V', 'V'], ['W', 'W']].forEach(([g, p]) => { if (paper[p] != null) diff[g] = dif(got[g], paper[p]); });
      SH.nuclear.push({ name, got, diff });
    });
    // The printed DMF-68C report recomputes R itself. Capture what it prints for the dmf77 case.
    await (async () => { try {
      const d = { wd1: 122.4, wd2: 122.2, wd3: 121.3, dd1: 116.6, dd2: 117, dd3: 116.2, m1: 5.9, m2: 5.2, m3: 5.2, pmy1: 5, pmy2: 4.4, pmy3: 4.4, D: 11.96, E: 0, N: 8.91, O: 4.52, K2: 9.9, S: 121.8, T: 11.2, U: 121.8 };
      await renderNuclearReport({ id: 'x', test_no: 'T' }, d);
    } catch (e) { SH.report.error = String(e && e.message || e); } })();
    const rowVal = (letter) => { const tr = [...document.querySelectorAll('#lb44Output tr')].find(t => { const c = t.cells[0]; return c && c.textContent.replace(/\s+/g, ' ').trim().startsWith(letter + ' '); }); return tr && tr.cells[1] ? tr.cells[1].textContent.trim() : null; };
    SH.report.dmf77 = { B_printed: rowVal('B'), B_paper: 5.4, R_printed: rowVal('R'), R_paper: 119.8, K2_row: rowVal('K2') };
    h2.remove();
  }

  // 4d. Blank nuclear / LB-68 computed cells must never print NaN / Infinity / #VALUE / undefined.
  {
    const h3 = document.createElement('div'); h3.style.display = 'none'; document.body.appendChild(h3);
    const putBlank = (id, tag) => { let el = document.getElementById(id); if (!el) { el = document.createElement(tag || 'input'); el.id = id; h3.appendChild(el); } if (el.tagName === 'INPUT' || el.tagName === 'SELECT') el.value = ''; else el.textContent = ''; };
    ['nuc_wd1','nuc_wd2','nuc_wd3','nuc_dd1','nuc_dd2','nuc_dd3','nuc_m1','nuc_m2','nuc_m3','nuc_pmy1','nuc_pmy2','nuc_pmy3','nuc_D','nuc_E','nuc_G','nuc_H','nuc_N','nuc_O','nuc_K2','nuc_S','nuc_T','nuc_U'].forEach(id => putBlank(id));
    ['nuc_A','nuc_B','nuc_C','nuc_F','nuc_I','nuc_J','nuc_K','nuc_L','nuc_M','nuc_P','nuc_Q','nuc_R','nuc_V','nuc_W','nuc_wd_tot','nuc_dd_tot','nuc_m_tot','nuc_pmy_tot'].forEach(id => putBlank(id, 'span'));
    safe(() => calcNuclear());
    const k = 888;
    ['pct_opt_moisture','corr_max','pct_comp','moisture','opt_moisture','max_dry','gravel','dry_density','comp_req'].forEach(n => putBlank(`dr_${n}_${k}`));
    const pass = document.createElement('td'); pass.id = `dr_pass_${k}`; h3.appendChild(pass);
    safe(() => calcDenRow(k));
    const texts = [];
    h3.querySelectorAll('[id]').forEach(el => {
      const t = (el.tagName === 'INPUT' || el.tagName === 'SELECT') ? el.value : el.textContent;
      if (t) texts.push(String(t));
    });
    out.blank = { bad: texts.filter(t => /NaN|Infinity|#VALUE|undefined/i.test(t)) };
    h3.remove();
  }

  // 8. State #2 v2 (27 curves, straight boundary, chart window) replay: the 15 real one-points (dry density @ moisture -> S/T the tech read).
  // Records what the app's own picker returns; `dS` = picked S - tech S. See state2-family.json for the method.
  if (typeof fcPickCurveFromOnePoint === 'function' && typeof FC_STATE2_FAMILY_ID !== 'undefined') {
    const dd = (w, m) => w * (1 + m / 100);
    out.state2 = { curves: fcOnePointFamilies().find(f => f.id === FC_STATE2_FAMILY_ID).curves.map(c => [c.maxDry, c.optMoist, c.slope, c.confidence]) };
    out.state2.replay = [[118.9, 10.5, 120.3, 11.6], [119.9, 9.1, 122.8, 11.0], [119.8, 9.9, 121.7, 10.1], [120.3, 10.0, 121.9, 11.1], [117.0, 10.2, 119.1, 11.9],
      [116.4, 10.3, 118.5, 12.1], [117.6, 10.2, 119.6, 11.8], [116.9, 12.4, 117.0, 12.6], [117.1, 9.9, 119.4, 11.8], [119.8, 9.9, 121.8, 11.2],
      [116.0, 9.4, 119.0, 11.9], [117.8, 10.0, 119.9, 11.7], [116.41, 12.1, 117.0, 12.6], [116.47, 12.3, 116.9, 12.6], [116.29, 11.7, 117.3, 12.5]].map(([d, m, S, T]) => {
      const r = safe(() => fcPickCurveFromOnePoint(dd(d, m), m, FC_STATE2_FAMILY_ID));
      return r && r.fit ? { in: [d, m], paper: [S, T], got: [r.maxDry, r.optMoist], dS: +(r.maxDry - S).toFixed(2), blended: !!r.blended } : { in: [d, m], paper: [S, T], miss: r && r.reason };
    });
    const ok = out.state2.replay.filter(r => r.got && Math.abs(r.dS) <= 0.5).length;
    out.state2.within05 = ok; // v2 chart window: all 15 replayed one-points land within 0.5 pcf of the tech's S; 116.0@9.4 is now picked (the v1 80 % window missed it)
    // v2 window: points outside the paper chart return reason 'chart' with the 'Outside chart' message; other families keep the 80 % rule.
    const wetAt = (dry, m) => +(dry * (1 + m / 100)).toFixed(2);
    const reason = (dry, m, fam) => { const r = safe(() => fcPickCurveFromOnePoint(wetAt(dry, m), m, fam)); return r && (r.fit ? 'fit' : r.reason); };
    out.state2.window = {
      curveCount: out.state2.curves.length,
      first: out.state2.curves[0], last: out.state2.curves[out.state2.curves.length - 1],
      inside: reason(118, 10.5, FC_STATE2_FAMILY_ID),
      dryOfBoundaryLow: reason(110, 4.5, FC_STATE2_FAMILY_ID),
      moistTooLow: reason(118, 3.5, FC_STATE2_FAMILY_ID),
      moistTooHigh: reason(118, 15.5, FC_STATE2_FAMILY_ID),
      wetOfBoundary: reason(125, 11, FC_STATE2_FAMILY_ID),
      tooDense: reason(138, 6, FC_STATE2_FAMILY_ID),
      tooLoose: reason(98, 10, FC_STATE2_FAMILY_ID),
      historicalKeepsSpine80: reason(110, 6, FC_HISTORICAL_FAMILY_ID),
      missText: safe(() => fcMissMessage(FC_STATE2_FAMILY_ID, { fit: false, reason: 'chart' })),
    };
    // Saved admin curves are kept (never clobbered by the built-in v2 fit) and raise a one-time notice; legacy v1 curve ids map to v2.
    const savedRaw = _fcFamilyRaw;
    try {
      const oldAdmin = [110, 115, 120, 125].map(S => ({ id: 's2-' + S.toFixed(1), builtin: true, no: null, maxDry: S, optMoist: +(44.741 - 0.275377 * S + 0.8).toFixed(2), slope: 1.27 }));
      _fcFamilyRaw = [{ id: FC_STATE2_FAMILY_ID, adminCurves: oldAdmin, updatedAt: '2026-12-11T00:00:00.000Z' }];
      const kept = fcOnePointFamilies().find(f => f.id === FC_STATE2_FAMILY_ID);
      _fcFamilyRaw = [{ id: FC_STATE2_FAMILY_ID, adminCurves: oldAdmin, adminAckVersion: FC_STATE2_VERSION }];
      const acked = fcOnePointFamilies().find(f => f.id === FC_STATE2_FAMILY_ID);
      out.state2.admin = { keptCount: kept.curves.length, keptIds: kept.curves.map(c => c.id), notice: kept.adminNotice, ackedNotice: acked.adminNotice, windowStill: kept.window && kept.window.mode };
      out.state2.admin.pick = safe(() => { const r = fcPickCurveFromOnePoint(wetAt(117, 9.5), 9.5, FC_STATE2_FAMILY_ID); return r && (r.fit ? [r.maxDry, r.optMoist] : r.reason); });
      _fcFamilyRaw = [];
      out.state2.legacy = ['s2-119.0', 's2-108.0', 's2-132.0', 's2-140.0'].map(id => [id, fcNormalizeCurveNo(id, FC_STATE2_FAMILY_ID)]);
    } finally { _fcFamilyRaw = savedRaw; }
  }

  // 6. Proctor / one-point / Family of Curves (js/modules/proctor.js). Pure functions only.
  if (typeof fcHilfCorrectedMaxDry === 'function') {
    const P = out.proctor = {};
    P.hilf = [[118.4, 0], [118.4, 22], [110, 35], [105.5, 10], [0, 20], [120, -5], [126.2, 48]]
      .map(([md, g]) => ({ in: [md, g], out: safe(() => fcHilfCorrectedMaxDry(md, g)) }));
    P.t224 = [[110, 30, 2.65], [110, 0, 2.65], [110, 30, null], [118.2, 12.5, 2.7], [104.6, 41, 2.58]]
      .map(([d, pc, gm]) => ({ in: [d, pc, gm], out: safe(() => fcProctorCorrectDryDensity(d, pc, gm)) }));
    const raw = (ms, m, vol, ww, wd, t) => ({ moldSoil: ms, mold: m, moldVolume: vol, wtWetTare: ww, wtDryTare: wd, tare: t });
    P.point = [
      safe(() => fcProctorComputePoint(raw(13.92, 9.71, 0.0333, 412.6, 381.2, 105.3), { pctOversize: 0 })),
      safe(() => fcProctorComputePoint(raw(14.21, 9.71, 0.0333, 398.4, 361.0, 104.9), { pctOversize: 18, bulkSg: 2.66 })),
      safe(() => fcProctorComputePoint(raw('', 9.71, 0.0333, 398.4, 361.0, 104.9), { pctOversize: 0 })),
    ];
    const pts = (arr) => arr.map(([m, d]) => ({ moisture: m, dryDensity: d }));
    const peakCases = {
      bracketed5: pts([[8.1, 112.4], [10.2, 116.0], [12.0, 117.3], [13.9, 115.1], [15.8, 111.6]]),
      peakAtLast: pts([[6.0, 108.2], [8.0, 111.9], [10.1, 114.6]]),
      peakAtFirst: pts([[12.2, 116.8], [14.1, 114.2], [16.0, 110.9]]),
      twoPoints: pts([[9.0, 112.0], [11.0, 114.0]]),
      onePoint: pts([[10.0, 113.0]]),
      flatTop4: pts([[9.0, 114.9], [10.5, 116.1], [12.0, 116.1], [13.5, 114.0]]),
      unsorted6: pts([[14.5, 112.2], [9.4, 113.0], [11.3, 116.4], [7.6, 109.1], [12.9, 116.0], [16.2, 108.3]]),
    };
    P.peak = {};
    Object.entries(peakCases).forEach(([k, v]) => {
      const r = safe(() => fcProctorComputePeak(v));
      P.peak[k] = r && !r.error ? { maxDry: r.maxDry, optMoist: r.optMoist, fit: r.fit ? r.fit.method : null } : r;
    });
    P.check = {};
    Object.entries(peakCases).forEach(([k, v]) => {
      const c = safe(() => fcProctorCurveCheck(v, {}));
      P.check[k] = c && !c.error ? { usable: c.usable, minPoints: c.minPoints, bracketed: c.bracketed, dryCount: c.dryCount, wetCount: c.wetCount } : c;
    });
    P.check.saturated = safe(() => {
      const c = fcProctorCurveCheck(pts([[10, 140], [12, 125], [8, 120], [14, 118]]), { zavGs: 2.70 });
      return { n: (c.saturationFlags || []).length, bracketed: c.bracketed };
    });
    P.quad = safe(() => { const f = fcProctorQuadraticFit(peakCases.bracketed5); return f && { a: +f.a.toFixed(6), b: +f.b.toFixed(6), c: +f.c.toFixed(4) }; });
    P.spine = [10, 12.5, 0, '18'].map(om => safe(() => fcCurveSpineRange(om)));
    P.dryAt = [9, 11, 13].map(m => safe(() => +Number(fcDryDensityAtMoisture(peakCases.bracketed5, 117.3, 12.0, m)).toFixed(3)));
    P.onePoint = {};
    [FC_HISTORICAL_FAMILY_ID, FC_T99_FAMILY_ID].forEach(fam => {
      P.onePoint[fam] = [[125.0, 10.0], [131.4, 12.0], [118.0, 14.5], [140.2, 8.6], [110.0, 5.0], [128.8, 11.1]]
        .map(([w, m]) => {
          const r = safe(() => fcPickCurveFromOnePoint(w, m, fam));
          if (r && r.best) r.best = { key: fcCurveKey(r.best), score: +Number(r.best.score).toFixed(3) };
          if (r && typeof r.score === 'number') r.score = +r.score.toFixed(3);
          return { in: [w, m], out: r };
        });
    });
  }

  return JSON.parse(JSON.stringify(out));
})()
