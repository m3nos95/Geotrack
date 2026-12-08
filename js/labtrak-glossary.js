/**
 * Shared LabTrak report glossary: known contract numbers, sources,
 * contractors, technician names, project names, and similar terms.
 * Photo-to-text scores a raw read against terms for that field kind.
 * A glossary term replaces a field only when it is more likely than not
 * (strictly above 50%). A clear handwritten read is kept. Recent-sample
 * boost ranks glossary terms; it does not override a clear read. OCR 0/O
 * and 1/I still fold.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LabTrakGlossary = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const KINDS = [
    { id: 'contract', label: 'Contract' },
    { id: 'project', label: 'Project' },
    { id: 'contractor', label: 'Contractor' },
    { id: 'technician', label: 'Technician' },
    { id: 'source', label: 'Source' },
    { id: 'material', label: 'Material' },
    { id: 'supplier', label: 'Supplier' },
    { id: 'mix', label: 'Mix design' },
    { id: 'road', label: 'Road' },
    { id: 'location', label: 'Location' },
    { id: 'county', label: 'County' },
    { id: 'sample_type', label: 'Sample type' },
    { id: 'class', label: 'Class' }
  ];

  const FIELD_KIND = {
    contract: 'contract',
    fa_project: 'project',
    contractor: 'contractor',
    agg_contractor: 'contractor',
    subcontractor: 'contractor',
    technician: 'technician',
    agg_sampled_by: 'technician',
    sampled_by: 'technician',
    source: 'source',
    sampled_from: 'source',
    supply_location: 'source',
    water: 'source',
    material: 'material',
    agg_material: 'material',
    agg_size: 'material',
    size_no: 'material',
    cement1: 'material',
    cement2: 'material',
    cement3: 'material',
    admix1: 'material',
    admix2: 'material',
    admix3: 'material',
    admix4: 'material',
    aea: 'material',
    fine_agg: 'material',
    coarse_agg: 'material',
    supplied_by: 'supplier',
    supplier: 'supplier',
    plant: 'supplier',
    mix_design: 'mix',
    road: 'road',
    location: 'location',
    sampled_at: 'location',
    pour_location: 'location',
    county: 'county',
    sample_type: 'sample_type',
    concrete_class: 'class'
  };

  const CLOSE = 0.78;
  const SUGGEST = 0.62;
  const MAJORITY = 0.5;
  const RECENT_BOOST = 0.12;
  const RECENT_LIMIT = 40;
  const SKIP = { 'n/a': 1, na: 1, none: 1, tbd: 1, '-': 1, '—': 1, '--': 1, '.': 1 };
  const TECH_NAME_FIELDS = ['technician', 'sampled_by', 'agg_sampled_by'];
  const TECH_RECORD_KEYS = [
    'sampled_by', 'sampledBy', 'reported_by', 'reviewed_by', 'qa_supervisor',
    'ia_supervisor', 'geo_engineer', 'tested_by', 'operator', 'techBreak',
    'tech_break', 'technician'
  ];

  function kindForField(field) {
    if (field && field.glossary) return field.glossary;
    const id = typeof field === 'string' ? field : (field && field.id);
    return FIELD_KIND[id] || '';
  }

  function normalize(value) {
    return String(value == null ? '' : value)
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function ocrFold(value) {
    return normalize(value)
      .replace(/[oо]/g, '0')
      .replace(/[il|]/g, '1')
      .replace(/s/g, '5')
      .replace(/b/g, '8')
      .replace(/z/g, '2')
      .replace(/[^a-z0-9#]/g, '');
  }

  function compact(value) {
    return normalize(value).replace(/[^a-z0-9#]/g, '');
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    if (!a) return b.length;
    if (!b) return a.length;
    if (a.length > b.length) {
      const t = a; a = b; b = t;
    }
    const row = new Array(a.length + 1);
    for (let i = 0; i <= a.length; i++) row[i] = i;
    for (let j = 1; j <= b.length; j++) {
      let prev = j - 1;
      row[0] = j;
      for (let i = 1; i <= a.length; i++) {
        const cur = row[i];
        const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
        row[i] = Math.min(row[i] + 1, row[i - 1] + 1, prev + cost);
        prev = cur;
      }
    }
    return row[a.length];
  }

  function ratio(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    const max = Math.max(a.length, b.length);
    if (!max) return 0;
    return 1 - (levenshtein(a, b) / max);
  }

  function tokenSort(value) {
    return normalize(value).split(' ').filter(Boolean).sort().join(' ');
  }

  function scorePair(raw, term) {
    const nRaw = normalize(raw);
    const nTerm = normalize(term);
    if (!nRaw || !nTerm) return 0;
    if (nRaw === nTerm) return 1;
    let best = ratio(nRaw, nTerm);
    const tRaw = tokenSort(nRaw);
    const tTerm = tokenSort(nTerm);
    if (tRaw && tTerm) best = Math.max(best, ratio(tRaw, tTerm));
    const oRaw = ocrFold(nRaw);
    const oTerm = ocrFold(nTerm);
    if (oRaw && oTerm) {
      if (oRaw === oTerm) best = Math.max(best, 0.97);
      else best = Math.max(best, ratio(oRaw, oTerm));
    }
    const cRaw = compact(nRaw);
    const cTerm = compact(nTerm);
    if (cRaw && cTerm) {
      if (cRaw === cTerm) best = Math.max(best, 0.99);
      else best = Math.max(best, ratio(cRaw, cTerm));
    }
    return best;
  }

  function leadChar(value) {
    const n = normalize(value).replace(/[^a-z0-9]/g, '');
    return n.charAt(0) || '';
  }

  function ocrEquivalent(raw, term) {
    const oRaw = ocrFold(raw);
    const oTerm = ocrFold(term);
    if (oRaw && oTerm && oRaw === oTerm) return true;
    const cRaw = compact(raw);
    const cTerm = compact(term);
    return !!(cRaw && cTerm && cRaw === cTerm);
  }

  function digitCount(value) {
    return (compact(value).match(/[0-9]/g) || []).length;
  }

  function isClearRead(raw, term) {
    if (ocrEquivalent(raw, term)) return false;
    if (digitCount(raw) < 3 || digitCount(term) < 3) return false;
    const cRaw = compact(raw);
    const cTerm = compact(term);
    const oRaw = ocrFold(raw);
    const oTerm = ocrFold(term);
    if (!cRaw || !cTerm) return true;
    if (cRaw.length !== cTerm.length && (!oRaw || !oTerm || oRaw.length !== oTerm.length)) {
      return false;
    }
    return true;
  }

  function glossaryMoreLikelyThanNot(raw, term, score) {
    const glossaryMass = score;
    const keepMass = isClearRead(raw, term) ? 1 : 0;
    return glossaryMass > keepMass && glossaryMass > MAJORITY;
  }

  function closeEnoughToUse(raw, term, score) {
    if (score >= 0.999) return true;
    if (ocrEquivalent(raw, term)) return true;
    if (!glossaryMoreLikelyThanNot(raw, term, score)) return false;
    return score >= CLOSE && leadChar(raw) === leadChar(term);
  }

  function looksLikeStation(term) {
    const t = String(term == null ? '' : term).replace(/\s+/g, ' ').trim();
    if (!t) return false;
    // Highway station: 129+88, 12+50.25, STA 129+88
    if (/\d+\s*\+\s*\d{2}(?:\.\d+)?/.test(t)) return true;
    // Offset plus left/right of centerline: 2' RCL, 4 ft LT of CL, 2' R of C.L.
    if (/\d+(?:\.\d+)?\s*(?:['′]|ft|feet|in|inch(?:es)?)\s*(?:[lr]\s*c\.?\s*l\.?|[lr]cl|[lr]t\b|[lr]\b|left|right)/i.test(t)) return true;
    if (/\b(?:[lr]\s*c\.?\s*l\.?|[lr]cl)\b/i.test(t)) return true;
    if (/\b(?:left|right|lt|rt|[lr])\s+(?:of\s+)?(?:c\.?\s*l\.?|center\s*line|centre\s*line)\b/i.test(t)) return true;
    return false;
  }

  function usableTerm(term) {
    const n = normalize(term);
    return n.length >= 2 && n.length <= 160 && !SKIP[n] && !looksLikeStation(term);
  }

  function rowId(kind, term) {
    return kind + ':' + normalize(term);
  }

  function makeRow(kind, term, origin) {
    const trimmed = String(term == null ? '' : term).replace(/\s+/g, ' ').trim();
    if (!kind || !usableTerm(trimmed)) return null;
    const term_norm = normalize(trimmed);
    return {
      id: rowId(kind, trimmed),
      kind: kind,
      term: trimmed,
      term_norm: term_norm,
      origin: origin || 'seeded',
      active: true
    };
  }

  function preferredList(preferred) {
    if (!preferred) return [];
    if (Array.isArray(preferred)) return preferred;
    if (Array.isArray(preferred.preferred)) return preferred.preferred;
    return [];
  }

  function preferredSet(preferred) {
    const set = {};
    preferredList(preferred).forEach(function (item) {
      const term = typeof item === 'string' ? item : (item && item.term);
      if (usableTerm(term)) set[normalize(term)] = true;
    });
    return set;
  }

  function matchCandidate(raw, term, score, recent) {
    return {
      raw: raw,
      term: term,
      score: score,
      used: false,
      status: 'none',
      recent: !!recent
    };
  }

  function matchField(raw, terms, preferred) {
    const text = String(raw == null ? '' : raw).trim();
    const empty = matchCandidate(text, text, 0, false);
    if (!text || !usableTerm(text)) return empty;
    const pref = preferredSet(preferred);
    const pool = [];
    const seen = {};
    function addTerm(item) {
      const term = typeof item === 'string' ? item : (item && item.term);
      if (!usableTerm(term)) return;
      const key = normalize(term);
      if (seen[key]) return;
      seen[key] = true;
      pool.push(term);
    }
    (terms || []).forEach(addTerm);
    preferredList(preferred).forEach(addTerm);
    if (!pool.length) return empty;
    let bestAny = empty;
    let bestAnyEff = -1;
    let bestUsable = null;
    let bestUsableEff = -1;
    for (let i = 0; i < pool.length; i++) {
      const term = pool[i];
      const score = scorePair(text, term);
      const recent = !!pref[normalize(term)];
      // Boost ranks glossary terms only. Replacement uses unboosted `score`.
      const effective = score + (recent ? RECENT_BOOST : 0);
      const candidate = matchCandidate(text, term, score, recent);
      if (effective > bestAnyEff) {
        bestAny = candidate;
        bestAnyEff = effective;
      }
      if (closeEnoughToUse(text, term, score)) {
        if (effective > bestUsableEff) {
          bestUsable = candidate;
          bestUsableEff = effective;
        }
      }
    }
    const pick = bestUsable || bestAny;
    if (pick.score >= 0.999) {
      pick.used = normalize(pick.term) !== normalize(text) ? true : pick.term !== text;
      pick.status = pick.term === text ? 'exact' : 'close';
      return pick;
    }
    if (bestUsable && closeEnoughToUse(text, bestUsable.term, bestUsable.score)) {
      bestUsable.used = bestUsable.term !== text;
      bestUsable.status = 'close';
      return bestUsable;
    }
    if (pick.score >= SUGGEST) {
      pick.status = 'suggest';
      return pick;
    }
    return empty;
  }

  function termsByKind(rows, kind) {
    const out = [];
    (rows || []).forEach(function (row) {
      if (!row || row.active === false) return;
      if (row.kind === kind && usableTerm(row.term)) out.push(row.term);
    });
    return out;
  }

  function mergeTermRows(rows, extra) {
    const out = [];
    const seen = {};
    function add(row) {
      if (!row || row.active === false || !usableTerm(row.term)) return;
      const key = (row.kind || '') + '\0' + normalize(row.term);
      if (seen[key]) return;
      seen[key] = true;
      out.push(row);
    }
    (rows || []).forEach(add);
    (extra || []).forEach(add);
    return out;
  }

  function applyToValues(fields, values, rows, opts) {
    const recentRows = (opts && opts.recentRows) || [];
    const merged = mergeTermRows(rows, recentRows);
    const next = {};
    const matches = {};
    Object.keys(values || {}).forEach(function (key) { next[key] = values[key]; });
    (fields || []).forEach(function (field) {
      const kind = kindForField(field);
      const id = field && field.id;
      if (!kind || !id) return;
      const raw = values && values[id] != null ? values[id] : '';
      const match = matchField(raw, termsByKind(merged, kind), termsByKind(recentRows, kind));
      match.kind = kind;
      match.field = id;
      if (match.status === 'none') return;
      matches[id] = match;
      if (match.used && match.term) next[id] = match.term;
    });
    return { values: next, matches: matches };
  }

  function addSeed(rows, kind, term, origin) {
    const row = makeRow(kind, term, origin || 'seeded');
    if (!row) return;
    const key = row.kind + '\0' + row.term_norm;
    if (rows._seen[key]) return;
    rows._seen[key] = 1;
    rows.push(row);
  }

  function firstValue(rec, names) {
    if (!rec) return '';
    for (let i = 0; i < names.length; i++) {
      const value = rec[names[i]];
      if (value != null && String(value).trim()) return value;
    }
    return '';
  }

  function harvestTechs(rows, rec) {
    [
      'sampled_by', 'sampledBy', 'reported_by', 'reviewed_by', 'qa_supervisor',
      'ia_supervisor', 'geo_engineer', 'tested_by', 'operator', 'techBreak',
      'tech_break'
    ].forEach(function (key) { addSeed(rows, 'technician', rec && rec[key]); });
  }

  function harvestLabData(rows, lab) {
    if (!lab || typeof lab !== 'object') return;
    addSeed(rows, 'material', lab.agg_type);
    addSeed(rows, 'technician', lab.reported_by);
    addSeed(rows, 'technician', lab.reviewed_by);
    const techs = lab.section_techs;
    if (!techs || typeof techs !== 'object') return;
    Object.keys(techs).forEach(function (sec) {
      const list = techs[sec];
      if (Array.isArray(list)) list.forEach(function (name) { addSeed(rows, 'technician', name); });
      else addSeed(rows, 'technician', list);
    });
  }

  function harvestNested(rows, blob) {
    if (!blob || typeof blob !== 'object') return;
    harvestTechs(rows, blob);
    addSeed(rows, 'contract', blob.contract);
    addSeed(rows, 'project', blob.fa_project || blob.fa);
    addSeed(rows, 'contractor', blob.contractor);
    addSeed(rows, 'road', blob.road);
    addSeed(rows, 'location', blob.location);
    addSeed(rows, 'source', blob.material_source || blob.source);
    addSeed(rows, 'material', blob.material_type || blob.agg_type || blob.material);
  }

  function harvestProject(rows, p) {
    if (!p || p.deleted_at) return;
    addSeed(rows, 'contract', p.contract);
    addSeed(rows, 'road', p.road);
    addSeed(rows, 'project', p.road);
    addSeed(rows, 'contractor', p.contractor);
    addSeed(rows, 'project', p.fa_project);
    addSeed(rows, 'project', p.description);
    addSeed(rows, 'material', p.material_type);
    harvestTechs(rows, p);
  }

  function collectFromProject(p) {
    const rows = [];
    rows._seen = {};
    harvestProject(rows, p);
    delete rows._seen;
    return rows;
  }

  function harvestSample(rows, s) {
    if (!s || s.deleted_at) return;
    addSeed(rows, 'contract', s.contract);
    addSeed(rows, 'project', s.fa_project);
    addSeed(rows, 'contractor', s.contractor);
    addSeed(rows, 'road', s.road);
    addSeed(rows, 'location', s.location);
    addSeed(rows, 'source', s.source);
    addSeed(rows, 'material', s.material_type);
    addSeed(rows, 'supplier', s.supplied_by);
    addSeed(rows, 'sample_type', s.sample_type);
    harvestTechs(rows, s);
    harvestLabData(rows, s.lab_data);
    harvestNested(rows, s.nuclear_data);
    harvestNested(rows, s.density_data);
  }

  function harvestFieldTest(rows, t) {
    if (!t) return;
    addSeed(rows, 'contract', t.contract);
    addSeed(rows, 'project', t.fa_project);
    addSeed(rows, 'contractor', t.contractor);
    addSeed(rows, 'road', t.road);
    addSeed(rows, 'location', t.location);
    addSeed(rows, 'material', t.material_type || t.field_workflow || t.layer_type);
    harvestTechs(rows, t);
    harvestNested(rows, t.nuclear_data);
    harvestNested(rows, t.density_data);
  }

  function harvestCore(rows, c) {
    if (!c) return;
    addSeed(rows, 'contract', c.contract);
    addSeed(rows, 'road', c.road);
    addSeed(rows, 'location', c.location);
    addSeed(rows, 'material', c.layer_type);
    harvestTechs(rows, c);
  }

  function harvestConcrete(rows, c) {
    if (!c) return;
    addSeed(rows, 'contract', c.contract);
    addSeed(rows, 'project', firstValue(c, ['fa_project', 'faProject']));
    addSeed(rows, 'contractor', c.contractor);
    addSeed(rows, 'contractor', c.subcontractor);
    addSeed(rows, 'supplier', c.supplier);
    addSeed(rows, 'mix', firstValue(c, ['mix_design', 'mixDesign']));
    addSeed(rows, 'location', firstValue(c, ['pour_location', 'pourLocation', 'location']));
    addSeed(rows, 'class', firstValue(c, ['concrete_class', 'concreteClass']));
    addSeed(rows, 'county', c.county);
    addSeed(rows, 'supplier', c.plant);
    harvestTechs(rows, c);
    addSeed(rows, 'technician', firstValue(c, ['sampled_by', 'sampledBy']));
    const mats = c.materials;
    if (mats && typeof mats === 'object') {
      ['cement1', 'cement2', 'cement3', 'admix1', 'admix2', 'admix3', 'admix4', 'aea'].forEach(function (key) {
        addSeed(rows, 'material', mats[key]);
      });
      addSeed(rows, 'material', mats.fineAgg || mats.fine_agg);
      addSeed(rows, 'material', mats.coarseAgg || mats.coarse_agg);
      addSeed(rows, 'source', mats.water);
    }
    (c.cylinders || []).forEach(function (cyl) {
      if (cyl) addSeed(rows, 'technician', cyl.techBreak || cyl.tech_break);
    });
  }

  function collectFromLabTrak(stores) {
    const rows = [];
    rows._seen = {};
    const src = stores || {};
    ['Field Control', 'Acceptance', 'Verification', 'Informational'].forEach(function (t) {
      addSeed(rows, 'sample_type', t);
    });
    ['New Castle', 'Kent', 'Sussex'].forEach(function (t) {
      addSeed(rows, 'county', t);
    });
    ['209B', '209C', 'GABC', 'Crushed Concrete', 'Millings', '#3', '#8', '#57', 'CBF', 'CBF Light'].forEach(function (t) {
      addSeed(rows, 'material', t);
    });
    (src.projects || []).forEach(function (p) { harvestProject(rows, p); });
    (src.samples || []).forEach(function (s) { harvestSample(rows, s); });
    (src.fieldTests || []).forEach(function (t) { harvestFieldTest(rows, t); });
    (src.cores || src.coreDrills || []).forEach(function (c) { harvestCore(rows, c); });
    (src.sources || []).forEach(function (srcRow) {
      if (!srcRow) return;
      addSeed(rows, 'source', srcRow.stockpile_location || srcRow.source);
      addSeed(rows, 'material', srcRow.material_type);
    });
    (src.materials || []).forEach(function (m) {
      addSeed(rows, 'material', (m && (m.name || m.id)) || m);
    });
    (src.users || []).forEach(function (u) {
      addSeed(rows, 'technician', (u && (u.name || u.display_name)) || u);
    });
    (src.concreteSets || []).forEach(function (c) { harvestConcrete(rows, c); });
    (src.mixes || []).forEach(function (m) {
      if (!m) return;
      addSeed(rows, 'mix', m.name);
      addSeed(rows, 'supplier', m.supplier);
      addSeed(rows, 'class', m.concrete_class || m.concreteClass);
      addSeed(rows, 'supplier', m.plant);
      harvestConcrete(rows, m);
    });
    delete rows._seen;
    return rows;
  }

  function collectFromReports(stores) {
    const rows = [];
    rows._seen = {};
    const src = stores || {};
    (src.samples || []).forEach(function (s) { harvestSample(rows, s); });
    (src.fieldTests || []).forEach(function (t) { harvestFieldTest(rows, t); });
    (src.cores || src.coreDrills || []).forEach(function (c) { harvestCore(rows, c); });
    (src.concreteSets || []).forEach(function (c) { harvestConcrete(rows, c); });
    delete rows._seen;
    return rows;
  }

  function uniqueNames(list) {
    const out = [];
    const seen = {};
    (list || []).forEach(function (name) {
      const trimmed = String(name == null ? '' : name).replace(/\s+/g, ' ').trim();
      if (!usableTerm(trimmed)) return;
      const key = normalize(trimmed);
      if (seen[key]) return;
      seen[key] = true;
      out.push(trimmed);
    });
    return out;
  }

  function techNamesFrom(values, loginName) {
    const fromSheet = [];
    TECH_NAME_FIELDS.forEach(function (id) {
      const value = values && values[id];
      if (value != null && String(value).trim()) fromSheet.push(value);
    });
    const sheet = uniqueNames(fromSheet);
    if (sheet.length) return sheet;
    return uniqueNames(loginName ? [loginName] : []);
  }

  function nameMatches(a, b) {
    const na = normalize(a);
    const nb = normalize(b);
    if (!na || !nb) return false;
    if (na === nb) return true;
    if (scorePair(a, b) >= 0.86) return true;
    const ta = na.split(' ').filter(Boolean);
    const tb = nb.split(' ').filter(Boolean);
    const lastA = ta[ta.length - 1] || '';
    const lastB = tb[tb.length - 1] || '';
    if (lastA && lastB && lastA === lastB && lastA.length >= 4) return true;
    if (ta.length === 1 && tb.indexOf(ta[0]) >= 0 && ta[0].length >= 4) return true;
    if (tb.length === 1 && ta.indexOf(tb[0]) >= 0 && tb[0].length >= 4) return true;
    return false;
  }

  function pushTechName(out, value) {
    if (value != null && String(value).trim()) out.push(String(value).trim());
  }

  function namesFromRecord(rec, out) {
    if (!rec || typeof rec !== 'object') return;
    TECH_RECORD_KEYS.forEach(function (key) { pushTechName(out, rec[key]); });
    if (rec.lab_data && typeof rec.lab_data === 'object') {
      namesFromRecord(rec.lab_data, out);
      const techs = rec.lab_data.section_techs;
      if (techs && typeof techs === 'object') {
        Object.keys(techs).forEach(function (sec) {
          const list = techs[sec];
          if (Array.isArray(list)) list.forEach(function (name) { pushTechName(out, name); });
          else pushTechName(out, list);
        });
      }
    }
    namesFromRecord(rec.nuclear_data, out);
    namesFromRecord(rec.density_data, out);
    (rec.cylinders || []).forEach(function (cyl) { namesFromRecord(cyl, out); });
  }

  function recTouchesTech(rec, names) {
    if (!rec || !names || !names.length) return false;
    const found = [];
    namesFromRecord(rec, found);
    for (let i = 0; i < found.length; i++) {
      for (let j = 0; j < names.length; j++) {
        if (nameMatches(found[i], names[j])) return true;
      }
    }
    return false;
  }

  function recencyMs(rec) {
    if (!rec) return 0;
    const keys = ['created_at', 'updated_at', 'sampled_at', 'sample_date', 'test_date', 'cast_date', 'date'];
    for (let i = 0; i < keys.length; i++) {
      const t = Date.parse(rec[keys[i]] || '');
      if (!isNaN(t)) return t;
    }
    return 0;
  }

  function pickRecentForTech(list, names, limit) {
    const cap = limit || RECENT_LIMIT;
    return (list || [])
      .filter(function (rec) { return recTouchesTech(rec, names); })
      .sort(function (a, b) { return recencyMs(b) - recencyMs(a); })
      .slice(0, cap);
  }

  function recentReportsForTech(stores, names, limit) {
    const src = stores || {};
    return {
      samples: pickRecentForTech(src.samples, names, limit),
      fieldTests: pickRecentForTech(src.fieldTests, names, limit),
      cores: pickRecentForTech(src.cores || src.coreDrills, names, limit),
      concreteSets: pickRecentForTech(src.concreteSets, names, limit)
    };
  }

  function collectRecentForTech(stores, names, limit) {
    if (!names || !names.length) return [];
    return collectFromReports(recentReportsForTech(stores, names, limit));
  }

  function formatScore(score) {
    return Math.round((score || 0) * 100) + '%';
  }

  function noteForMatch(match) {
    if (!match || match.status === 'none') return '';
    const via = match.recent ? ', from this technician\'s recent samples' : '';
    if (match.status === 'exact') {
      return match.recent
        ? 'Known ' + (match.kind || 'term') + ' from this technician\'s recent samples.'
        : 'Known ' + (match.kind || 'term') + '.';
    }
    if (match.status === 'close') {
      return 'Read as ' + match.raw + ' · used ' + match.term + ' (' + formatScore(match.score) + via + ')';
    }
    return 'Read as ' + match.raw + ' · closest ' + match.term + ' (' + formatScore(match.score) + via + ')';
  }

  return {
    KINDS: KINDS,
    FIELD_KIND: FIELD_KIND,
    CLOSE: CLOSE,
    SUGGEST: SUGGEST,
    MAJORITY: MAJORITY,
    RECENT_BOOST: RECENT_BOOST,
    RECENT_LIMIT: RECENT_LIMIT,
    kindForField: kindForField,
    normalize: normalize,
    ocrFold: ocrFold,
    ocrEquivalent: ocrEquivalent,
    isClearRead: isClearRead,
    glossaryMoreLikelyThanNot: glossaryMoreLikelyThanNot,
    scorePair: scorePair,
    matchField: matchField,
    applyToValues: applyToValues,
    collectFromLabTrak: collectFromLabTrak,
    collectFromProject: collectFromProject,
    collectFromReports: collectFromReports,
    mergeTermRows: mergeTermRows,
    collectRecentForTech: collectRecentForTech,
    recentReportsForTech: recentReportsForTech,
    techNamesFrom: techNamesFrom,
    recTouchesTech: recTouchesTech,
    nameMatches: nameMatches,
    makeRow: makeRow,
    rowId: rowId,
    looksLikeStation: looksLikeStation,
    usableTerm: usableTerm,
    formatScore: formatScore,
    noteForMatch: noteForMatch
  };
});
