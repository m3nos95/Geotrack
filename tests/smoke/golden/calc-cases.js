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
  return JSON.parse(JSON.stringify(out));
})()
