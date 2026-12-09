/**
 * R-18 accredited AASHTO methods, plus training / evaluation status.
 * Catalog lives in Supabase (r18_test_methods). This file is the seed
 * list and the current / expired / missing rules used on the roster,
 * Training & Evals, and technician certification on reports.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.R18Methods = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SECTIONS = [
    { id: 'soil', label: 'Soil' },
    { id: 'aggregate', label: 'Aggregate' },
    { id: 'concrete', label: 'Concrete' },
    { id: 'field', label: 'Field' },
    { id: 'hotmix', label: 'Hot Mix' },
    { id: 'chem', label: 'Chem Lab' },
    { id: 'precast', label: 'Pre-Cast' }
  ];

  const KINDS = [
    { id: 'training', label: 'Training' },
    { id: 'evaluation', label: 'Evaluation' }
  ];

  const RESULTS = [
    { id: 'pass', label: 'Pass' },
    { id: 'fail', label: 'Fail' }
  ];

  // Methods the DelDOT M&R labs typically hold AASHTO accreditation for.
  // Aaron can add, edit, or turn off rows in Training & Evals after Copy SQL.
  const SEED = [
    { code: 'T-11', designation: 'AASHTO T 11', title: 'Materials Finer Than 75-\u03bcm (No. 200) Sieve by Washing', section: 'aggregate', reportKeys: ['car'] },
    { code: 'T-19', designation: 'AASHTO T 19', title: 'Bulk Density (Unit Weight) and Voids in Aggregate', section: 'aggregate', reportKeys: ['car'] },
    { code: 'T-21', designation: 'AASHTO T 21', title: 'Organic Impurities in Fine Aggregates for Concrete', section: 'aggregate', reportKeys: ['car'] },
    { code: 'T-22', designation: 'AASHTO T 22', title: 'Compressive Strength of Cylindrical Concrete Specimens', section: 'concrete', reportKeys: ['concrete'] },
    { code: 'T-23', designation: 'AASHTO T 23', title: 'Making and Curing Concrete Test Specimens in the Field', section: 'concrete', reportKeys: ['concrete'] },
    { code: 'T-27', designation: 'AASHTO T 27', title: 'Sieve Analysis of Fine and Coarse Aggregates', section: 'aggregate', reportKeys: ['car'] },
    { code: 'T-84', designation: 'AASHTO T 84', title: 'Specific Gravity and Absorption of Fine Aggregate', section: 'aggregate', reportKeys: ['car'] },
    { code: 'T-85', designation: 'AASHTO T 85', title: 'Specific Gravity and Absorption of Coarse Aggregate', section: 'aggregate', reportKeys: ['car'] },
    { code: 'T-88', designation: 'AASHTO T 88', title: 'Particle Size Analysis of Soils', section: 'soil', reportKeys: ['lb44'] },
    { code: 'T-89', designation: 'AASHTO T 89', title: 'Determining the Liquid Limit of Soils', section: 'soil', reportKeys: ['lb44'] },
    { code: 'T-90', designation: 'AASHTO T 90', title: 'Determining the Plastic Limit and Plasticity Index of Soils', section: 'soil', reportKeys: ['lb44'] },
    { code: 'T-99', designation: 'AASHTO T 99', title: 'Moisture-Density Relations of Soils Using a 2.5-kg Rammer', section: 'soil', reportKeys: ['lb44', 'density'] },
    { code: 'T-100', designation: 'AASHTO T 100', title: 'Specific Gravity of Soils', section: 'soil', reportKeys: ['lb44'] },
    { code: 'T-119', designation: 'AASHTO T 119', title: 'Slump of Hydraulic Cement Concrete', section: 'concrete', reportKeys: ['concrete'] },
    { code: 'T-121', designation: 'AASHTO T 121', title: 'Density (Unit Weight), Yield, and Air Content of Concrete', section: 'concrete', reportKeys: ['concrete'] },
    { code: 'T-152', designation: 'AASHTO T 152', title: 'Air Content of Freshly Mixed Concrete by the Pressure Method', section: 'concrete', reportKeys: ['concrete'] },
    { code: 'T-180', designation: 'AASHTO T 180', title: 'Moisture-Density Relations of Soils Using a 4.54-kg Rammer', section: 'soil', reportKeys: ['lb44', 'density'] },
    { code: 'T-191', designation: 'AASHTO T 191', title: 'Density of Soil In-Place by the Sand-Cone Method', section: 'field', reportKeys: ['density'] },
    { code: 'T-196', designation: 'AASHTO T 196', title: 'Air Content of Freshly Mixed Concrete by the Volumetric Method', section: 'concrete', reportKeys: ['concrete'] },
    { code: 'T-224', designation: 'AASHTO T 224', title: 'Correction for Coarse Particles in the Soil Compaction Test', section: 'field', reportKeys: ['density'] },
    { code: 'T-255', designation: 'AASHTO T 255', title: 'Total Evaporable Moisture Content of Aggregate by Drying', section: 'aggregate', reportKeys: ['car'] },
    { code: 'T-265', designation: 'AASHTO T 265', title: 'Laboratory Determination of Moisture Content of Soils', section: 'soil', reportKeys: ['lb44'] },
    { code: 'T-267', designation: 'AASHTO T 267', title: 'Determination of Organic Content in Soils by Loss on Ignition', section: 'soil', reportKeys: ['lb44'] },
    { code: 'T-272', designation: 'AASHTO T 272', title: 'Family of Curves \u2014 One-Point Method', section: 'field', reportKeys: ['density'] },
    { code: 'T-309', designation: 'AASHTO T 309', title: 'Temperature of Freshly Mixed Hydraulic Cement Concrete', section: 'concrete', reportKeys: ['concrete'] },
    { code: 'T-310', designation: 'AASHTO T 310', title: 'In-Place Density and Moisture Content of Soil and Soil-Aggregate by Nuclear Methods', section: 'field', reportKeys: ['nuclear', 'density'] },
    { code: 'R-58', designation: 'AASHTO R 58', title: 'Dry Preparation of Disturbed Soil and Soil-Aggregate Samples', section: 'soil', reportKeys: ['lb44'] },
    { code: 'R-75', designation: 'AASHTO R 75', title: 'Developing a Family of Curves', section: 'field', reportKeys: ['density'] }
  ];

  // Durable LabTrak test → accredited method assignment. Reports, labels,
  // and lab_data.r18_tests stamps all read this list. Not a one-off comment.
  const LABTRAK_TESTS = [
    { id: 'soil_moisture', title: 'Moisture Content', methods: ['T-265'], area: 'soil' },
    { id: 'soil_liquid_limit', title: 'Atterberg Limits — Liquid Limit', methods: ['T-89'], area: 'soil' },
    { id: 'soil_plastic_limit', title: 'Atterberg Limits — Plastic Limit', methods: ['T-90'], area: 'soil' },
    { id: 'soil_organic', title: 'Organic Content', methods: ['T-267'], area: 'soil' },
    { id: 'soil_sieve', title: 'Grain Size — Sieve Analysis', methods: ['T-88'], area: 'soil' },
    { id: 'agg_sieve', title: 'Grain Size — Sieve Weights', methods: ['T-11', 'T-27'], area: 'aggregate' },
    { id: 'field_nuclear', title: 'Nuclear Density', methods: ['T-310'], area: 'field' },
    { id: 'field_one_point', title: 'One-Point Proctor', methods: ['T-272'], area: 'field' },
    { id: 'field_gravel_correction', title: 'Gravel Correction', methods: ['T-224'], area: 'field' },
    { id: 'field_proctor_t99', title: 'Proctor (standard)', methods: ['T-99'], area: 'field' },
    { id: 'field_proctor_t180', title: 'Proctor (modified)', methods: ['T-180'], area: 'field' },
    { id: 'field_foc', title: 'Family of Curves', methods: ['R-75'], area: 'field' },
    { id: 'concrete_slump', title: 'Slump', methods: ['T-119'], area: 'concrete' },
    { id: 'concrete_air', title: 'Air Content (pressure)', methods: ['T-152'], area: 'concrete' },
    { id: 'concrete_unit_weight', title: 'Unit Weight', methods: ['T-121'], area: 'concrete' },
    { id: 'concrete_temp', title: 'Concrete Temperature', methods: ['T-309'], area: 'concrete' },
    { id: 'concrete_cylinders', title: 'Making Cylinders', methods: ['T-23'], area: 'concrete' },
    { id: 'concrete_break', title: 'Cylinder Break', methods: ['T-22'], area: 'concrete' }
  ];

  // LabTrak surfaces with no accredited method in this catalog (yet).
  const UNMAPPED = [
    { id: 'core_drill', title: 'Core drill session', reason: 'Field sampling / coring. No AASHTO CMT method in the R-18 catalog.' },
    { id: 'mix_design', title: 'Concrete mix design', reason: 'Mix submittal, not a lab or field test.' },
    { id: 'hand_sheet', title: 'Handwritten sheet intake', reason: 'Paper capture, not a test method.' },
    { id: 'hotmix', title: 'Hot Mix hub (T-164 / T-30 / T-209 listed in copy)', reason: 'No LabTrak test form, and those methods are not in the R-18 catalog yet.' },
    { id: 'chem', title: 'Chem Lab hub', reason: 'No LabTrak tests.' },
    { id: 'precast', title: 'Pre-Cast hub / precast flag', reason: 'Placement flag on a concrete set, not a test.' },
    { id: 'soil_sg', title: 'Soil specific gravity (T-100)', reason: 'Only a Gs input on the proctor form, not a T-100 test.' },
    { id: 'agg_unit_weight', title: 'Aggregate unit weight (T-19)', reason: 'Catalog only; no LabTrak test form.' },
    { id: 'agg_organic', title: 'Organic impurities in fine aggregate (T-21)', reason: 'Catalog only; no LabTrak test form.' },
    { id: 'agg_sg_fine', title: 'Fine aggregate SG (T-84)', reason: 'Catalog only; no LabTrak test form.' },
    { id: 'agg_sg_coarse', title: 'Coarse aggregate SG (T-85)', reason: 'Catalog only; no LabTrak test form.' },
    { id: 'agg_moisture', title: 'Aggregate moisture (T-255)', reason: 'Catalog only; no LabTrak test form.' },
    { id: 'concrete_air_volumetric', title: 'Air content volumetric (T-196)', reason: 'LabTrak air is the pressure method (T-152).' },
    { id: 'sand_cone', title: 'Sand-cone density (T-191)', reason: 'LB-68 copy mentions sand cone; there is no sand-cone form. In-place density is nuclear (T-310).' },
    { id: 'soil_prep', title: 'Dry preparation (R-58)', reason: 'Sample prep, not a LabTrak test with its own save.' }
  ];

  // Inventory kinds linked to accredited methods. Reports only list assigned
  // gear whose name/model matches a kind on that report's methods.
  // T-88 → sieve shakers + soil sieve nest. Same idea for the other mapped methods.
  const EQUIPMENT_KINDS = [
    { id: 'sieve_shaker', label: 'Sieve shakers', match: ['sieve shaker', 'soil shaker'] },
    { id: 'soil_sieve_nest', label: 'Soil sieve nest', match: ['soil sieve nest', 'sieve nest'] },
    { id: 'hydrometer', label: 'Hydrometer', match: ['hydrometer'] },
    { id: 'grooving_tool', label: 'Grooving tool', match: ['grooving tool', 'liquid limit'] },
    { id: 'oven', label: 'Oven', match: ['oven'] },
    { id: 'thermometer', label: 'Thermometer', match: ['thermometer'] },
    { id: 'calipers', label: 'Calipers', match: ['caliper'] },
    { id: 'balance', label: 'Balance', match: ['balance', 'scale'] },
    { id: 'pycnometer', label: 'Pycnometer', match: ['pycnometer', 'soil pyc'] },
    { id: 'nuclear_gauge', label: 'Nuclear gauge', match: ['nuclear', 'troxler', 'instrotek', 'moisture density gauge'] },
    { id: 'compaction', label: 'Compaction / rammer', match: ['proctor', 'rammer', 'compaction mold'] },
    { id: 'slump_cone', label: 'Slump cone', match: ['slump'] },
    { id: 'air_meter', label: 'Air meter', match: ['air meter', 'air pot', 'pressure meter'] },
    { id: 'unit_weight', label: 'Unit weight measure', match: ['unit weight', 'density bucket'] },
    { id: 'cylinder_molds', label: 'Cylinder molds', match: ['cylinder mold', 'concrete mold'] },
    { id: 'compression_machine', label: 'Compression machine', match: ['compression', 'break machine', 'forney'] }
  ];

  const METHOD_EQUIPMENT = {
    'T-11': ['sieve_shaker', 'soil_sieve_nest'],
    'T-22': ['compression_machine'],
    'T-23': ['cylinder_molds'],
    'T-27': ['sieve_shaker', 'soil_sieve_nest'],
    'T-88': ['sieve_shaker', 'soil_sieve_nest'],
    'T-89': ['grooving_tool'],
    'T-90': [],
    'T-99': ['compaction', 'oven'],
    'T-119': ['slump_cone'],
    'T-121': ['unit_weight'],
    'T-152': ['air_meter'],
    'T-180': ['compaction', 'oven'],
    'T-224': ['sieve_shaker', 'soil_sieve_nest'],
    'T-265': ['oven', 'balance'],
    'T-267': ['oven', 'balance'],
    'T-272': ['compaction', 'nuclear_gauge'],
    'T-309': ['thermometer'],
    'T-310': ['nuclear_gauge'],
    'R-75': []
  };

  function dayKey(value) {
    const m = String(value || '').match(/^(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : '';
  }

  function todayKey(now) {
    const d = now ? new Date(now) : new Date();
    if (Number.isNaN(d.getTime())) {
      const n = new Date();
      return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0');
    }
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function datePast(value, today) {
    const key = dayKey(value);
    return !!key && key < (today || todayKey());
  }

  function normalizeCode(value) {
    const raw = String(value || '').trim().toUpperCase();
    if (!raw) return '';
    const m = raw.match(/^AASHTO\s+/) ? raw.slice(7).trim() : raw;
    const hit = m.match(/^([TRM])[\s\-]?(\d+[A-Z]{0,2})(?:\s*\/.*)?$/);
    if (!hit) return '';
    return hit[1] + '-' + hit[2];
  }

  function codesInText(value) {
    const text = String(value || '');
    const found = [];
    const seen = {};
    const re = /\b(?:AASHTO\s+)?([TRM])[\s\-]?(\d+[A-Z]{0,2})\b/gi;
    let m;
    while ((m = re.exec(text))) {
      const code = m[1].toUpperCase() + '-' + m[2].toUpperCase();
      if (!seen[code]) {
        seen[code] = true;
        found.push(code);
      }
    }
    return found;
  }

  function trainingCodes(row) {
    const fromId = normalizeCode(row && row.methodCode);
    const fromMethod = codesInText(row && row.testMethod);
    const out = [];
    const seen = {};
    [fromId].concat(fromMethod).forEach(function (code) {
      if (code && !seen[code]) {
        seen[code] = true;
        out.push(code);
      }
    });
    return out;
  }

  function methodIdOf(row) {
    return row && (row.methodId || row.method_id) ? String(row.methodId || row.method_id) : '';
  }

  function methodCodeOf(method) {
    return normalizeCode(method && (method.code || method.designation || method.testMethod)) ||
      String((method && method.code) || '');
  }

  function labelOf(method) {
    if (!method) return 'Method';
    const des = String(method.designation || '').trim();
    const code = String(method.code || '').trim();
    if (des) return des;
    if (code) return code.indexOf('AASHTO') === 0 ? code : 'AASHTO ' + code.replace('-', ' ');
    return String(method.testMethod || 'Method');
  }

  function reportKeysOf(method) {
    let raw = method && (method.reportKeys != null ? method.reportKeys : method.report_keys);
    if (typeof raw === 'string') {
      try { raw = JSON.parse(raw); } catch (e) { raw = raw ? [raw] : []; }
    }
    return Array.isArray(raw) ? raw.map(function (k) { return String(k); }).filter(Boolean) : [];
  }

  function activeMethods(methods) {
    return (methods || []).filter(function (m) { return m && m.active !== false; });
  }

  function methodsForReport(methods, report) {
    const all = activeMethods(methods);
    if (!report) return all;
    const hit = all.filter(function (m) {
      const keys = reportKeysOf(m);
      return !keys.length || keys.indexOf(report) >= 0;
    });
    return hit.length ? hit : all;
  }

  function uniqueIds(list) {
    const out = [];
    const seen = {};
    (list || []).forEach(function (id) {
      const k = String(id || '').trim();
      if (!k || seen[k]) return;
      seen[k] = true;
      out.push(k);
    });
    return out;
  }

  function testById(id) {
    const key = String(id || '').trim();
    return LABTRAK_TESTS.find(function (t) { return t.id === key; }) || null;
  }

  function testTitle(test) {
    const row = typeof test === 'string' ? testById(test) : test;
    if (!row) return '';
    const codes = (row.methods || []).join(', ');
    return codes ? row.title + ' (' + codes + ')' : row.title;
  }

  function methodCodesForTests(testIds) {
    const codes = [];
    const seen = {};
    (testIds || []).forEach(function (id) {
      const t = testById(id);
      (t && t.methods || []).forEach(function (code) {
        const n = normalizeCode(code) || String(code || '').trim();
        if (n && !seen[n]) {
          seen[n] = true;
          codes.push(n);
        }
      });
    });
    return codes;
  }

  function methodsForTests(methods, testIds) {
    const byCode = {};
    activeMethods(methods).forEach(function (m) {
      const code = methodCodeOf(m);
      if (code && !byCode[code]) byCode[code] = m;
    });
    const out = [];
    const seen = {};
    methodCodesForTests(testIds).forEach(function (code) {
      const m = byCode[code];
      const key = m ? (m.id || code) : '';
      if (m && key && !seen[key]) {
        seen[key] = true;
        out.push(m);
      }
    });
    return out;
  }

  function valuePresent(v) {
    if (v == null || v === '') return false;
    if (typeof v === 'number') return Number.isFinite(v);
    if (typeof v === 'string') return v.trim().length > 0;
    if (typeof v === 'boolean') return v;
    if (Array.isArray(v)) return v.some(valuePresent);
    if (typeof v === 'object') {
      return Object.keys(v).some(function (k) {
        if (k === 'r18_tests' || k === 'notes' || k === 'section_techs') return false;
        return valuePresent(v[k]);
      });
    }
    return false;
  }

  function parseObj(value) {
    if (!value) return null;
    if (typeof value === 'string') {
      try { return JSON.parse(value); } catch (e) { return null; }
    }
    return typeof value === 'object' ? value : null;
  }

  function stampedTests(record) {
    record = record || {};
    const lab = parseObj(record.lab_data) || {};
    const nuc = parseObj(record.nuclear_data) || {};
    const den = parseObj(record.density_data) || {};
    const bags = [record.r18_tests, lab.r18_tests, nuc.r18_tests, den.r18_tests];
    const out = [];
    bags.forEach(function (list) {
      if (Array.isArray(list)) list.forEach(function (id) { out.push(id); });
    });
    return uniqueIds(out);
  }

  function specIsT180(value) {
    return /T[\s\-]?180/i.test(String(value || ''));
  }

  function specIsT99(value) {
    return /T[\s\-]?99/i.test(String(value || ''));
  }

  function densityRowsWork(den) {
    return ((den && den.rows) || []).some(function (r) {
      return valuePresent(r && (r.dry_density || r.moisture || r.density_no || r.dry_density_pt || r.gravel || r.corr_max));
    });
  }

  function detectTestsFromData(record) {
    record = record || {};
    const lab = parseObj(record.lab_data) || record.lab || {};
    const nuc = parseObj(record.nuclear_data) || {};
    const den = parseObj(record.density_data) || {};
    const fresh = record.fresh || {};
    const ids = [];
    const category = String(record.test_category || lab.test_category || '').toLowerCase();

    if (valuePresent(lab.moisture)) ids.push('soil_moisture');
    if (valuePresent(lab.liquid_limit)) ids.push('soil_liquid_limit');
    if (valuePresent(lab.plastic_limit)) ids.push('soil_plastic_limit');
    if (valuePresent(lab.organic)) ids.push('soil_organic');
    if (valuePresent(lab.sieves) || valuePresent(lab.total_sample_wt) || valuePresent(lab.sieve_data)) {
      if (category === 'aggregate' || valuePresent(lab.agg_type) || valuePresent(lab.sieve_data)) ids.push('agg_sieve');
      else ids.push('soil_sieve');
    }

    if (valuePresent(nuc.wd1) || valuePresent(nuc.dd1) || valuePresent(nuc.m1) || valuePresent(nuc.serial) || valuePresent(nuc.density_no)) {
      ids.push('field_nuclear');
    }
    if (valuePresent(nuc.N) || valuePresent(nuc.O) || valuePresent(nuc.K2) || valuePresent(nuc.R_calc)) {
      ids.push('field_one_point');
    }
    if (valuePresent(nuc.G) || valuePresent(nuc.U) || valuePresent(nuc.M)) {
      ids.push('field_gravel_correction');
    }

    if (densityRowsWork(den) || valuePresent(den.family)) {
      if (specIsT180(den.method)) ids.push('field_proctor_t180');
      else if (specIsT99(den.method) || valuePresent(den.method)) ids.push('field_proctor_t99');
      ids.push('field_one_point');
      if ((den.rows || []).some(function (r) { return valuePresent(r && (r.dry_density || r.density_no)); })) {
        ids.push('field_nuclear');
      }
      if ((den.rows || []).some(function (r) { return valuePresent(r && (r.gravel || r.corr_max)); })) {
        ids.push('field_gravel_correction');
      }
    }

    const spec = record.spec || record.pr_spec || '';
    if (Array.isArray(record.points) || valuePresent(record.maxDry) || specIsT99(spec) || specIsT180(spec)) {
      if (specIsT180(spec)) ids.push('field_proctor_t180');
      else if (specIsT99(spec) || (Array.isArray(record.points) && record.points.length)) ids.push('field_proctor_t99');
      if (record.oversizeByRatio || (Number(record.pctOversize) > 0)) ids.push('field_gravel_correction');
    }
    if (Array.isArray(record.curves) && record.curves.length) ids.push('field_foc');

    if (valuePresent(fresh.slump)) ids.push('concrete_slump');
    if (valuePresent(fresh.air)) ids.push('concrete_air');
    if (valuePresent(fresh.unitWeight) || valuePresent(fresh.unit_weight)) ids.push('concrete_unit_weight');
    if (valuePresent(fresh.concTemp) || valuePresent(fresh.conc_temp)) ids.push('concrete_temp');
    const cyls = record.cylinders;
    if (Array.isArray(cyls) && cyls.length) {
      ids.push('concrete_cylinders');
      if (cyls.some(function (c) {
        return valuePresent(c && (c.load || c.strength || c.breakLoad || c.brokenDate || c.broken_date || c.techBreak));
      })) ids.push('concrete_break');
    }

    return uniqueIds(ids);
  }

  function detectTests(record) {
    const fromData = detectTestsFromData(record);
    if (fromData.length) return fromData;
    return stampedTests(record);
  }

  function stampTestsOnLab(lab, extras) {
    lab = lab || {};
    lab.r18_tests = detectTests(Object.assign({ lab_data: lab }, extras || {}));
    return lab;
  }

  function stampTestsOnRecord(record) {
    record = record || {};
    const ids = detectTests(record);
    record.r18_tests = ids;
    if (record.lab_data && typeof record.lab_data === 'object') record.lab_data.r18_tests = ids;
    if (record.nuclear_data && typeof record.nuclear_data === 'object') record.nuclear_data.r18_tests = ids;
    if (record.density_data && typeof record.density_data === 'object') record.density_data.r18_tests = ids;
    return record;
  }

  function recordsForMethod(method, trainings) {
    if (!method) return [];
    const id = String(method.id || '');
    const code = methodCodeOf(method);
    return (trainings || []).filter(function (t) {
      if (!t) return false;
      const mid = methodIdOf(t);
      if (id && mid && mid === id) return true;
      return code && trainingCodes(t).indexOf(code) >= 0;
    });
  }

  function unmatchedTrainings(methods, trainings) {
    const catalog = activeMethods(methods);
    return (trainings || []).filter(function (t) {
      return !catalog.some(function (m) { return recordsForMethod(m, [t]).length; });
    });
  }

  function recordKind(row) {
    const k = String((row && row.kind) || '').toLowerCase();
    return k === 'evaluation' || k === 'eval' ? 'evaluation' : 'training';
  }

  function methodStatus(method, trainings, today) {
    const day = today || todayKey();
    const rows = recordsForMethod(method, trainings);
    if (!rows.length) {
      return { status: 'missing', past: false, interval: '', training: null, evaluation: null, record: null };
    }
    const latestOf = function (kind) {
      return rows.filter(function (t) { return recordKind(t) === kind; })
        .slice()
        .sort(function (a, b) {
          return String(b.completedDate || '') .localeCompare(String(a.completedDate || ''));
        })[0] || null;
    };
    const training = latestOf('training');
    const evaluation = latestOf('evaluation');
    const current = rows.filter(function (t) { return !datePast(t.expiresDate, day); });
    const record = evaluation || training || rows[0];
    if (!current.length) {
      const expired = rows.filter(function (t) { return datePast(t.expiresDate, day); })
        .slice()
        .sort(function (a, b) { return String(a.expiresDate || '').localeCompare(String(b.expiresDate || '')); })[0];
      return {
        status: 'expired',
        past: true,
        interval: expired ? dayKey(expired.expiresDate) : '',
        training: training,
        evaluation: evaluation,
        record: expired || record
      };
    }
    const next = current.filter(function (t) { return dayKey(t.expiresDate); })
      .slice()
      .sort(function (a, b) { return String(a.expiresDate || '').localeCompare(String(b.expiresDate || '')); })[0];
    return {
      status: 'current',
      past: false,
      interval: next ? dayKey(next.expiresDate) : '',
      training: training,
      evaluation: evaluation,
      record: record
    };
  }

  function equipmentKindById(id) {
    const key = String(id || '').trim();
    return EQUIPMENT_KINDS.find(function (k) { return k.id === key; }) || null;
  }

  function equipmentKindLabel(id) {
    const k = equipmentKindById(id);
    return k ? k.label : String(id || '');
  }

  function equipmentKindsForCode(code) {
    const n = normalizeCode(code) || String(code || '').trim();
    return (METHOD_EQUIPMENT[n] || []).slice();
  }

  function equipmentKindLabelsForCode(code) {
    return equipmentKindsForCode(code).map(equipmentKindLabel);
  }

  function kindsForCodes(codes) {
    const out = [];
    const seen = {};
    (codes || []).forEach(function (code) {
      equipmentKindsForCode(code).forEach(function (id) {
        if (!seen[id]) {
          seen[id] = true;
          out.push(id);
        }
      });
    });
    return out;
  }

  function equipmentSearchText(eq) {
    if (!eq) return '';
    return [
      eq.name, eq.nickname, eq.alias, eq.modelNumber, eq.refId, eq.subLab
    ].map(function (v) { return String(v || ''); }).join(' ').toLowerCase();
  }

  function equipmentMatchesKind(eq, kind) {
    const k = typeof kind === 'string' ? equipmentKindById(kind) : kind;
    if (!eq || !k) return false;
    const text = equipmentSearchText(eq);
    return (k.match || []).some(function (m) {
      return text.indexOf(String(m || '').toLowerCase()) >= 0;
    });
  }

  function uniqueEquipment(list) {
    const out = [];
    const byId = {};
    const byKey = {};
    (list || []).forEach(function (eq) {
      if (!eq) return;
      const id = String(eq.id || '').trim();
      if (id && byId[id]) return;
      const name = String(eq.name || '').trim().toLowerCase();
      const ref = String(eq.refId || eq.ref_id || '').trim().toLowerCase();
      const key = name + '|' + ref;
      if (name && byKey[key]) return;
      if (id) byId[id] = true;
      if (name) byKey[key] = true;
      out.push(eq);
    });
    return out;
  }

  function filterEquipmentForMethods(equipment, methodCodes) {
    const kinds = kindsForCodes(methodCodes);
    if (!kinds.length) return [];
    return uniqueEquipment((equipment || []).filter(function (eq) {
      return kinds.some(function (id) { return equipmentMatchesKind(eq, id); });
    }));
  }

  function certRows(opts) {
    opts = opts || {};
    const hasRecord = opts.record != null;
    const testIds = (opts.testIds && opts.testIds.length)
      ? uniqueIds(opts.testIds)
      : detectTests(opts.record);
    const methods = testIds.length
      ? methodsForTests(opts.methods, testIds)
      : (hasRecord ? [] : methodsForReport(opts.methods, opts.report));
    const trainings = opts.trainings || [];
    const today = opts.today || todayKey();
    return methods.map(function (method) {
      const st = methodStatus(method, trainings, today);
      const statusLabel = st.status === 'current' ? 'Current'
        : st.status === 'expired' ? 'OUT OF INTERVAL' : 'Missing';
      return {
        id: method.id,
        code: methodCodeOf(method),
        name: labelOf(method),
        title: method.title || '',
        status: statusLabel,
        statusKey: st.status,
        past: st.past,
        missing: st.status === 'missing',
        interval: st.status === 'missing' ? 'No record' : (st.interval || 'No expiration'),
        training: st.training,
        evaluation: st.evaluation
      };
    });
  }

  function certSummary(rows) {
    const list = rows || [];
    return {
      current: list.filter(function (r) { return r.statusKey === 'current'; }).length,
      expired: list.filter(function (r) { return r.statusKey === 'expired'; }).length,
      missing: list.filter(function (r) { return r.statusKey === 'missing'; }).length
    };
  }

  function seedRecords(labId) {
    return SEED.map(function (m, i) {
      return {
        id: 'meth-' + String(labId) + '-' + m.code,
        labId: labId,
        code: m.code,
        designation: m.designation,
        title: m.title,
        section: m.section,
        reportKeys: m.reportKeys.slice(),
        active: true,
        sortOrder: i + 1
      };
    });
  }

  function sectionLabel(id) {
    const hit = SECTIONS.find(function (s) { return s.id === id; });
    return hit ? hit.label : (id || '');
  }

  return {
    SECTIONS: SECTIONS,
    KINDS: KINDS,
    RESULTS: RESULTS,
    SEED: SEED,
    LABTRAK_TESTS: LABTRAK_TESTS,
    UNMAPPED: UNMAPPED,
    EQUIPMENT_KINDS: EQUIPMENT_KINDS,
    METHOD_EQUIPMENT: METHOD_EQUIPMENT,
    dayKey: dayKey,
    todayKey: todayKey,
    datePast: datePast,
    normalizeCode: normalizeCode,
    codesInText: codesInText,
    trainingCodes: trainingCodes,
    methodIdOf: methodIdOf,
    methodCodeOf: methodCodeOf,
    labelOf: labelOf,
    reportKeysOf: reportKeysOf,
    activeMethods: activeMethods,
    methodsForReport: methodsForReport,
    uniqueIds: uniqueIds,
    testById: testById,
    testTitle: testTitle,
    methodCodesForTests: methodCodesForTests,
    methodsForTests: methodsForTests,
    detectTests: detectTests,
    stampTestsOnLab: stampTestsOnLab,
    stampTestsOnRecord: stampTestsOnRecord,
    recordsForMethod: recordsForMethod,
    unmatchedTrainings: unmatchedTrainings,
    recordKind: recordKind,
    methodStatus: methodStatus,
    certRows: certRows,
    certSummary: certSummary,
    equipmentKindById: equipmentKindById,
    equipmentKindLabel: equipmentKindLabel,
    equipmentKindsForCode: equipmentKindsForCode,
    equipmentKindLabelsForCode: equipmentKindLabelsForCode,
    kindsForCodes: kindsForCodes,
    equipmentMatchesKind: equipmentMatchesKind,
    uniqueEquipment: uniqueEquipment,
    filterEquipmentForMethods: filterEquipmentForMethods,
    seedRecords: seedRecords,
    sectionLabel: sectionLabel
  };
});
