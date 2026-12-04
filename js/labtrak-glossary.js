/**
 * Shared LabTrak report glossary: known contract numbers, sources,
 * contractors, technician names, project names, and similar terms.
 * Photo-to-text scores a raw read against terms for that field kind.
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
  const SKIP = { 'n/a': 1, na: 1, none: 1, tbd: 1, '-': 1, '—': 1, '--': 1, '.': 1 };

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

  function closeEnoughToUse(raw, term, score) {
    if (score >= 0.999) return true;
    const oRaw = ocrFold(raw);
    const oTerm = ocrFold(term);
    if (oRaw && oTerm && oRaw === oTerm) return true;
    const cRaw = compact(raw);
    const cTerm = compact(term);
    if (cRaw && cTerm && cRaw === cTerm) return true;
    return score >= CLOSE && leadChar(raw) === leadChar(term);
  }

  function usableTerm(term) {
    const n = normalize(term);
    return n.length >= 2 && n.length <= 160 && !SKIP[n];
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

  function matchField(raw, terms) {
    const text = String(raw == null ? '' : raw).trim();
    const empty = {
      raw: text,
      term: text,
      score: 0,
      used: false,
      status: 'none'
    };
    if (!text || !usableTerm(text) || !terms || !terms.length) return empty;
    let best = empty;
    for (let i = 0; i < terms.length; i++) {
      const term = typeof terms[i] === 'string' ? terms[i] : (terms[i] && terms[i].term);
      if (!usableTerm(term)) continue;
      const score = scorePair(text, term);
      if (score > best.score) best = { raw: text, term: term, score: score, used: false, status: 'none' };
    }
    if (best.score >= 0.999) {
      best.used = normalize(best.term) !== normalize(text) ? true : best.term !== text;
      best.status = best.term === text ? 'exact' : 'close';
      return best;
    }
    if (closeEnoughToUse(text, best.term, best.score)) {
      best.used = best.term !== text;
      best.status = 'close';
      return best;
    }
    if (best.score >= SUGGEST) {
      best.status = 'suggest';
      return best;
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

  function applyToValues(fields, values, rows) {
    const next = {};
    const matches = {};
    Object.keys(values || {}).forEach(function (key) { next[key] = values[key]; });
    (fields || []).forEach(function (field) {
      const kind = kindForField(field);
      const id = field && field.id;
      if (!kind || !id) return;
      const raw = values && values[id] != null ? values[id] : '';
      const match = matchField(raw, termsByKind(rows, kind));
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
    (src.projects || []).forEach(function (p) {
      if (!p || p.deleted_at) return;
      addSeed(rows, 'contract', p.contract);
      addSeed(rows, 'project', p.fa_project);
      addSeed(rows, 'project', p.description);
      addSeed(rows, 'contractor', p.contractor);
      addSeed(rows, 'road', p.road);
      addSeed(rows, 'material', p.material_type);
      addSeed(rows, 'technician', p.reported_by);
      addSeed(rows, 'technician', p.reviewed_by);
      addSeed(rows, 'technician', p.qa_supervisor);
      addSeed(rows, 'technician', p.geo_engineer);
    });
    (src.samples || []).forEach(function (s) {
      if (!s || s.deleted_at) return;
      addSeed(rows, 'contract', s.contract);
      addSeed(rows, 'project', s.fa_project);
      addSeed(rows, 'contractor', s.contractor);
      addSeed(rows, 'road', s.road);
      addSeed(rows, 'location', s.location);
      addSeed(rows, 'source', s.source);
      addSeed(rows, 'material', s.material_type);
      addSeed(rows, 'technician', s.sampled_by);
      addSeed(rows, 'technician', s.reported_by);
      addSeed(rows, 'supplier', s.supplied_by);
      addSeed(rows, 'sample_type', s.sample_type);
    });
    (src.fieldTests || []).forEach(function (t) {
      if (!t) return;
      addSeed(rows, 'contract', t.contract);
      addSeed(rows, 'project', t.fa_project);
      addSeed(rows, 'contractor', t.contractor);
      addSeed(rows, 'road', t.road);
      addSeed(rows, 'location', t.location);
      addSeed(rows, 'material', t.material_type);
      addSeed(rows, 'technician', t.sampled_by);
    });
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
    (src.concreteSets || []).forEach(function (c) {
      if (!c) return;
      addSeed(rows, 'contract', c.contract);
      addSeed(rows, 'project', c.fa_project);
      addSeed(rows, 'contractor', c.contractor);
      addSeed(rows, 'contractor', c.subcontractor);
      addSeed(rows, 'supplier', c.supplier);
      addSeed(rows, 'mix', c.mix_design);
      addSeed(rows, 'location', c.pour_location || c.pourLocation);
      addSeed(rows, 'technician', c.sampled_by || c.sampledBy);
      addSeed(rows, 'class', c.concrete_class || c.concreteClass);
      addSeed(rows, 'county', c.county);
      addSeed(rows, 'supplier', c.plant);
    });
    (src.mixes || []).forEach(function (m) {
      if (!m) return;
      addSeed(rows, 'mix', m.name);
      addSeed(rows, 'supplier', m.supplier);
      addSeed(rows, 'class', m.concrete_class);
      addSeed(rows, 'supplier', m.plant);
    });
    delete rows._seen;
    return rows;
  }

  function formatScore(score) {
    return Math.round((score || 0) * 100) + '%';
  }

  function noteForMatch(match) {
    if (!match || match.status === 'none') return '';
    if (match.status === 'exact') return 'Known ' + (match.kind || 'term') + '.';
    if (match.status === 'close') {
      return 'Read as ' + match.raw + ' · used ' + match.term + ' (' + formatScore(match.score) + ')';
    }
    return 'Read as ' + match.raw + ' · closest ' + match.term + ' (' + formatScore(match.score) + ')';
  }

  return {
    KINDS: KINDS,
    FIELD_KIND: FIELD_KIND,
    CLOSE: CLOSE,
    SUGGEST: SUGGEST,
    kindForField: kindForField,
    normalize: normalize,
    ocrFold: ocrFold,
    scorePair: scorePair,
    matchField: matchField,
    applyToValues: applyToValues,
    collectFromLabTrak: collectFromLabTrak,
    makeRow: makeRow,
    rowId: rowId,
    usableTerm: usableTerm,
    formatScore: formatScore,
    noteForMatch: noteForMatch
  };
});
