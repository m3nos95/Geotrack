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

  function certRows(opts) {
    opts = opts || {};
    const methods = methodsForReport(opts.methods, opts.report);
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
    recordsForMethod: recordsForMethod,
    unmatchedTrainings: unmatchedTrainings,
    recordKind: recordKind,
    methodStatus: methodStatus,
    certRows: certRows,
    certSummary: certSummary,
    seedRecords: seedRecords,
    sectionLabel: sectionLabel
  };
});
