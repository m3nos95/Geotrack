/**
 * Pure concrete e-ticket helpers. No DOM, no Supabase.
 * The database copy of flags always wins over previewFlags.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LabTrakConcreteTicket = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const BLANK_RE = /^(null|n\/a|na|blank|empty|none|—|-)$/i;
  const COLUMN_SYNONYMS = {
    ticket_no: ['ticket', 'ticket #', 'ticket no', 'ticket no.', 'ticket number', 'ticket#', 'tkt', 'tkt no'],
    ticket_date: ['date', 'ticket date', 'dated', 'delivery date'],
    batch_time: ['batch time', 'time batched', 'batched', 'batch', 'time', 'batched at', 'load time'],
    truck_no: ['truck', 'truck no', 'truck no.', 'truck number', 'unit', 'unit no', 'truck #'],
    driver_name: ['driver', 'driver name', 'operator'],
    load_no: ['load', 'load no', 'load number', 'load #'],
    quantity_cy: ['qty', 'quantity', 'cu yds', 'cu yd', 'cy', 'yds', 'yards', 'cubic yards', 'qty cy'],
    mix_name: ['mix', 'design', 'mix id', 'mix no', 'mix design', 'product', 'mix name'],
    concrete_class: ['class', 'conc class', 'concrete class'],
    water_batched_gal: ['water batched', 'batched water', 'water gal', 'water'],
    water_withheld_gal: ['water withheld', 'withheld', 'hold back', 'water held'],
    slump_ordered_in: ['slump', 'slump ordered', 'slump in'],
    revolutions: ['revs', 'revolutions', 'drum revs'],
    job_text: ['job', 'project', 'job name', 'job text'],
    contract: ['contract', 'contract number', 'contract no', 'contract no.', 'contract #'],
    contract_name: ['contract name', 'job name (contract)', 'contract title'],
    contractor_name: ['contractor', 'contractor name', 'prime contractor'],
    supplier_name: ['supplier', 'supplier name', 'producer', 'producer name'],
    delivery_location_text: ['location', 'delivery', 'delivered to', 'ship to'],
    job_location: ['job number', 'job location', 'job no', 'job no.', 'location no'],
    plant: ['plant', 'plant name', 'supplier plant'],
    weighmaster_name: ['weighmaster', 'weighmaster name', 'weigh master'],
    weighmaster_id: ['weighmaster id', 'weighmaster no', 'weighmaster number', 'wm id'],
    material_type: ['material type', 'product description', 'product', 'material'],
    material_kind: ['material kind', 'kind', 'commodity'],
    item_no: ['item no', 'item no.', 'item number', 'item #', 'product code', 'pay item'],
    hauler_name: ['hauler', 'hauler name', 'broker', 'carrier'],
    usdot_no: ['usdot', 'usdot no', 'dot number', 'dot no', 'us dot'],
    legal_gvw: ['legal gvw', 'gvw', 'legal gross', 'legal gross vehicle weight'],
    gross_wt: ['gross', 'gross wt', 'gross weight'],
    net_wt: ['net', 'net wt', 'net weight', 'net tons'],
    tare_wt: ['tare', 'tare wt', 'tare weight', 'truck tare'],
    daily_running_total: ['daily running total', 'running total', 'day total'],
    weight_unit: ['weight unit', 'units', 'wt unit'],
    waste_qty: ['waste', 'waste qty', 'waste quantity'],
    cement_lb: ['cement', 'cement lb', 'cement lbs'],
    scm_lb: ['scm', 'slag', 'fly ash', 'scm lb'],
    water_lb: ['water lb', 'water lbs'],
    fine_agg_lb: ['fine agg', 'sand', 'fine aggregate'],
    coarse_agg_lb: ['coarse agg', 'stone', 'coarse aggregate']
  };

  function blankToEmpty(value) {
    if (value == null) return '';
    const s = String(value).trim();
    if (!s) return '';
    if (BLANK_RE.test(s)) return '';
    return s;
  }

  function parseDate(raw) {
    const s = blankToEmpty(raw);
    if (!s) return '';
    const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return iso[1] + '-' + iso[2] + '-' + iso[3];
    const mdy = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
    if (!mdy) return s;
    let y = parseInt(mdy[3], 10);
    if (y < 100) y += y >= 70 ? 1900 : 2000;
    const m = String(parseInt(mdy[1], 10)).padStart(2, '0');
    const d = String(parseInt(mdy[2], 10)).padStart(2, '0');
    return y + '-' + m + '-' + d;
  }

  function parseTime(raw) {
    const s = blankToEmpty(raw);
    if (!s) return '';
    const ampm = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)$/i);
    if (ampm) {
      let h = parseInt(ampm[1], 10);
      const min = ampm[2];
      const pm = ampm[3].toLowerCase() === 'pm';
      if (h === 12) h = pm ? 12 : 0;
      else if (pm) h += 12;
      return String(h).padStart(2, '0') + ':' + min;
    }
    const mil = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    if (mil) {
      return String(parseInt(mil[1], 10)).padStart(2, '0') + ':' + mil[2];
    }
    return s;
  }

  function parseNumber(raw) {
    const s = blankToEmpty(raw);
    if (!s) return '';
    const m = s.replace(/,/g, '').match(/-?\d+(\.\d+)?/);
    return m ? m[0] : '';
  }

  function roundTon(raw) {
    const n = num(raw);
    if (n == null) return '';
    return (Math.round(n * 100) / 100).toFixed(2);
  }

  function normalizeMaterialKind(raw) {
    const s = blankToEmpty(raw).toLowerCase();
    if (s === 'asphalt' || s === 'hma' || s === 'hot mix' || s === 'hot-mix' || s === 'hotmix') return 'asphalt';
    if (s === 'aggregate' || s === 'aggregates' || s === 'agg' || s === 'stone' || s === 'gravel' || s === 'sand') return 'unsupported';
    if (s === 'unsupported') return 'unsupported';
    return 'concrete';
  }

  function isConcreteKind(ticket) {
    return normalizeMaterialKind(ticket && ticket.material_kind) === 'concrete';
  }

  function qtyUnit(ticket) {
    return isConcreteKind(ticket) ? 'cy' : 'ton';
  }

  function qtyLabel(ticket) {
    return isConcreteKind(ticket) ? 'cy' : 'ton';
  }

  function qtyValue(ticket) {
    if (!ticket) return '';
    if (isConcreteKind(ticket)) return ticket.quantity_cy == null ? '' : String(ticket.quantity_cy);
    const net = ticket.net_wt != null && ticket.net_wt !== '' ? ticket.net_wt : ticket.quantity_cy;
    return net == null ? '' : String(net);
  }

  function normalizePayItems(raw) {
    let list = raw;
    if (typeof list === 'string') {
      try { list = JSON.parse(list); } catch (e) { list = []; }
    }
    if (!Array.isArray(list)) return [];
    return list.slice(0, 3).map(function (p) {
      const item = p && typeof p === 'object' ? p : {};
      const designation = String(item.designation || item.pay_or_source || '').toLowerCase();
      return {
        item_no: blankToEmpty(item.item_no || item.itemNo || item.code),
        designation: designation === 'source' ? 'source' : 'pay',
        quantity: parseNumber(item.quantity != null ? item.quantity : item.qty)
      };
    }).filter(function (p) { return p.item_no || p.quantity; });
  }

  // SP 763520 field 10 is blank in the spec; field 22 (Void) is optional.
  // Weights are required for Hot Mix (paid by ton). Concrete is paid by cy.
  const SPEC_REQUIRED_FIELDS = [
    { key: 'ticket_no', label: 'Ticket Number' },
    { key: 'contract', label: 'Contract Number' },
    { key: 'contract_name', label: 'Contract Name' },
    { key: 'contractor_name', label: 'Contractor Name' },
    { key: 'supplier_name', label: 'Supplier Name' },
    { key: 'plant', label: 'Supplier Plant' },
    { key: 'job_location', label: 'Job Number (Location)', alt: ['fa_project', 'delivery_location_text'] },
    { key: 'weighmaster_name', label: 'Weighmaster Name' },
    { key: 'weighmaster_id', label: 'Weighmaster ID' },
    { key: 'mix_design_id', label: 'Mix Design ID', alt: ['mix_name', 'mix_name_raw'] },
    { key: 'material_type', label: 'Material Type', alt: ['concrete_class', 'concrete_class_raw'] },
    { key: 'item_no', label: 'Item No.' },
    { key: 'load_no', label: 'Load Number' },
    { key: 'truck_no', label: 'Identifying Vehicle Number' },
    { key: 'hauler_name', label: 'Hauler' },
    { key: 'legal_gvw', label: 'Legal Gross Vehicle Weight' },
    { key: 'ticket_date', label: 'Loading Date', alt: ['batch_at'] },
    { key: 'quantity_cy', label: 'Quantity (cy)', kinds: ['concrete'] },
    { key: 'gross_wt', label: 'Gross Weight', kinds: ['asphalt'] },
    { key: 'net_wt', label: 'Net Weight', kinds: ['asphalt'] },
    { key: 'tare_wt', label: 'Truck Tare Weight', kinds: ['asphalt'] },
    { key: 'daily_running_total', label: 'Daily Running Total' }
  ];

  function fieldFilled(ticket, key) {
    const v = ticket && ticket[key];
    if (v == null) return false;
    if (typeof v === 'boolean') return v;
    return String(v).trim() !== '';
  }

  function missingRequiredFields(ticket) {
    const t = ticket || {};
    const kind = normalizeMaterialKind(t.material_kind);
    const missing = [];
    SPEC_REQUIRED_FIELDS.forEach(function (f) {
      if (f.kinds && f.kinds.indexOf(kind) < 0) return;
      if (fieldFilled(t, f.key)) return;
      if (f.alt && f.alt.some(function (k) { return fieldFilled(t, k); })) return;
      missing.push(f.label);
    });
    if (!fieldFilled(t, 'batch_time') && !fieldFilled(t, 'batch_at')) {
      missing.push('Loading Time');
    }
    return missing;
  }

  function missingRequiredFlag(ticket) {
    const missing = missingRequiredFields(ticket);
    if (!missing.length) return null;
    return flag(
      'MISSING_REQUIRED',
      'warn',
      'issue',
      'Missing required data: ' + missing.join(', ') + '. The spec treats loads missing required data as rejectable.',
      missing.join(', ')
    );
  }

  function emptyTicket() {
    return {
      ticket_no: '',
      ticket_date: '',
      batch_time: '',
      truck_no: '',
      driver_name: '',
      load_no: '',
      quantity_cy: '',
      job_text: '',
      contract: '',
      contract_name: '',
      contractor_name: '',
      supplier_name: '',
      delivery_location_text: '',
      job_location: '',
      mix_name: '',
      concrete_class: '',
      material_type: '',
      material_kind: 'concrete',
      item_no: '',
      slump_ordered_in: '',
      revolutions: '',
      water_batched_gal: '',
      water_withheld_gal: '',
      weighmaster_name: '',
      weighmaster_id: '',
      hauler_name: '',
      usdot_no: '',
      legal_gvw: '',
      gross_wt: '',
      net_wt: '',
      tare_wt: '',
      daily_running_total: '',
      weight_unit: '',
      waste_qty: '',
      is_calibration: false,
      paper_fallback: false,
      paper_fallback_reason: '',
      truck_marked: true,
      truck_no_observed: '',
      air_pct: '',
      pay_items: [],
      delivered_qty: '',
      source: '',
      plant: '',
      batch_weights: {
        cement_lb: '',
        scm_lb: '',
        water_lb: '',
        fine_agg_lb: '',
        coarse_agg_lb: '',
        admixtures: []
      },
      unsure_fields: []
    };
  }

  // Fillable supplier form. Field 10 is blank in the spec; field 22 Void is optional.
  const DIGITAL_FORM_SECTIONS = [
    {
      id: 'material',
      title: 'Material',
      fields: [
        { key: 'material_kind', label: 'Material kind', type: 'kind' }
      ]
    },
    {
      id: 'spec',
      title: 'Ticket',
      fields: [
        { key: 'ticket_no', label: 'Ticket number', specNo: 1 },
        { key: 'contract', label: 'Contract number', specNo: 2 },
        { key: 'contract_name', label: 'Contract name', specNo: 3 },
        { key: 'contractor_name', label: 'Contractor name', specNo: 4 },
        { key: 'supplier_name', label: 'Supplier name', specNo: 5 },
        { key: 'plant', label: 'Supplier plant', specNo: 6 },
        { key: 'job_location', label: 'Job number (location)', specNo: 7 },
        { key: 'weighmaster_name', label: 'Weighmaster name', specNo: 8 },
        { key: 'weighmaster_id', label: 'Weighmaster ID', specNo: 9 },
        { key: 'mix_name', label: 'Mix design ID', specNo: 11 },
        { key: 'material_type', label: 'Material type / product', specNo: 12 },
        { key: 'item_no', label: 'Item no.', specNo: 13 },
        { key: 'load_no', label: 'Load number', specNo: 14 },
        { key: 'truck_no', label: 'Identifying vehicle number', specNo: 15 },
        { key: 'hauler_name', label: 'Hauler', specNo: 16 },
        { key: 'usdot_no', label: 'USDOT no.' },
        { key: 'driver_name', label: 'Driver' },
        { key: 'legal_gvw', label: 'Legal GVW', specNo: 17 },
        { key: 'ticket_date', label: 'Loading date', specNo: 18, type: 'date' },
        { key: 'batch_time', label: 'Loading time', specNo: 18, type: 'time' }
      ]
    },
    {
      id: 'qty_concrete',
      title: 'Quantity',
      kinds: ['concrete'],
      fields: [
        { key: 'quantity_cy', label: 'Quantity (cy)', specNo: 20 },
        { key: 'daily_running_total', label: 'Daily running total (cy)', specNo: 23 }
      ]
    },
    {
      id: 'qty_ton',
      title: 'Weights (ton)',
      kinds: ['asphalt'],
      fields: [
        { key: 'gross_wt', label: 'Gross weight (ton)', specNo: 19 },
        { key: 'tare_wt', label: 'Truck tare (ton)', specNo: 21 },
        { key: 'net_wt', label: 'Net weight (ton)', specNo: 20 },
        { key: 'daily_running_total', label: 'Daily running total (ton)', specNo: 23 }
      ]
    },
    {
      id: 'qc',
      title: 'Fresh concrete',
      kinds: ['concrete'],
      fields: [
        { key: 'slump_ordered_in', label: 'Slump ordered (in)' },
        { key: 'air_pct', label: 'Air (%)' },
        { key: 'revolutions', label: 'Revolutions' },
        { key: 'water_batched_gal', label: 'Water batched (gal)' },
        { key: 'water_withheld_gal', label: 'Water withheld (gal)' },
        { key: 'batch_weights', label: 'Batch weights (lb)', type: 'batch_weights' }
      ]
    },
    {
      id: 'load',
      title: 'This load',
      fields: [
        { key: 'is_calibration', label: 'Calibration test ticket', type: 'checkbox' },
        { key: 'truck_marked', label: 'Vehicle number is displayed on the truck', type: 'checkbox' }
      ]
    }
  ];

  function digitalFormSections(ticket) {
    const kind = normalizeMaterialKind(ticket && ticket.material_kind);
    return DIGITAL_FORM_SECTIONS.filter(function (sec) {
      return !sec.kinds || sec.kinds.indexOf(kind) >= 0;
    }).map(function (sec) {
      return {
        id: sec.id,
        title: sec.title,
        fields: sec.fields.filter(function (f) {
          return !f.kinds || f.kinds.indexOf(kind) >= 0;
        })
      };
    });
  }

  function digitalFormKeys(ticket) {
    const keys = [];
    digitalFormSections(ticket).forEach(function (sec) {
      (sec.fields || []).forEach(function (f) { keys.push(f.key); });
    });
    return keys;
  }

  // Repeatable header fields. Mix Design ID is approved mixes only, not ticket history.
  const FORM_MEMORY_KEYS = [
    'contract', 'contract_name', 'contractor_name', 'supplier_name', 'plant',
    'job_location', 'weighmaster_name', 'weighmaster_id', 'material_type', 'item_no',
    'truck_no', 'hauler_name', 'usdot_no', 'driver_name', 'legal_gvw'
  ];
  const FORM_MEMORY_SKIP_STATUS = { void: true, draft: true, rejected: true };
  const FORM_MEMORY_CAP = 40;

  function ticketMemoryValue(row, key) {
    if (!row) return '';
    if (key === 'job_location') {
      return blankToEmpty(row.job_location || row.delivery_location_text);
    }
    if (key === 'material_type') {
      return blankToEmpty(row.material_type || row.concrete_class_raw || row.concrete_class);
    }
    if (key === 'supplier_name') {
      return blankToEmpty(row.supplier_name || row.producer_name);
    }
    if (key === 'plant') {
      const v = blankToEmpty(row.plant);
      if (v && row.owner_id && v === String(row.owner_id)) return '';
      return v;
    }
    return blankToEmpty(row[key]);
  }

  function collectFormMemory(rows) {
    const out = {};
    FORM_MEMORY_KEYS.forEach(function (k) { out[k] = []; });
    const seen = {};
    (rows || []).forEach(function (row) {
      if (!row) return;
      const st = String(row.status || '').toLowerCase();
      if (FORM_MEMORY_SKIP_STATUS[st]) return;
      FORM_MEMORY_KEYS.forEach(function (k) {
        const v = ticketMemoryValue(row, k);
        if (!v) return;
        const mark = k + '\0' + v.toLowerCase();
        if (seen[mark]) return;
        seen[mark] = true;
        if (out[k].length >= FORM_MEMORY_CAP) return;
        out[k].push(v);
      });
    });
    return out;
  }

  function approvedMixNames(mixes) {
    const names = [];
    const seen = {};
    (mixes || []).forEach(function (mix) {
      if (!mix || String(mix.status || '').toLowerCase() !== 'approved') return;
      const name = blankToEmpty(mix.name);
      if (!name) return;
      const mark = name.toLowerCase();
      if (seen[mark]) return;
      seen[mark] = true;
      names.push(name);
    });
    names.sort(function (a, b) { return a.localeCompare(b); });
    return names;
  }

  function digitalFormSuggestions(memory, approvedMixes) {
    const out = {};
    const mem = memory || {};
    FORM_MEMORY_KEYS.forEach(function (k) {
      if (mem[k] && mem[k].length) out[k] = mem[k].slice();
    });
    if (approvedMixes && approvedMixes.length) out.mix_name = approvedMixes.slice();
    return out;
  }

  function normalizeRead(raw) {
    const out = emptyTicket();
    if (!raw || typeof raw !== 'object') return out;
    out.ticket_no = blankToEmpty(raw.ticket_no);
    out.ticket_date = parseDate(raw.ticket_date);
    out.batch_time = parseTime(raw.batch_time);
    out.truck_no = blankToEmpty(raw.truck_no);
    out.driver_name = blankToEmpty(raw.driver_name);
    out.load_no = parseNumber(raw.load_no);
    out.quantity_cy = parseNumber(raw.quantity_cy);
    out.job_text = blankToEmpty(raw.job_text);
    out.delivery_location_text = blankToEmpty(raw.delivery_location_text);
    out.mix_name = blankToEmpty(raw.mix_name || raw.mix_name_raw);
    out.concrete_class = blankToEmpty(raw.concrete_class || raw.concrete_class_raw);
    out.contract = blankToEmpty(raw.contract);
    out.contract_name = blankToEmpty(raw.contract_name);
    out.contractor_name = blankToEmpty(raw.contractor_name);
    out.supplier_name = blankToEmpty(raw.supplier_name);
    out.job_location = blankToEmpty(raw.job_location);
    out.weighmaster_name = blankToEmpty(raw.weighmaster_name);
    out.weighmaster_id = blankToEmpty(raw.weighmaster_id);
    out.material_type = blankToEmpty(raw.material_type || raw.concrete_class || raw.concrete_class_raw);
    out.material_kind = normalizeMaterialKind(raw.material_kind);
    out.item_no = blankToEmpty(raw.item_no);
    out.hauler_name = blankToEmpty(raw.hauler_name);
    out.usdot_no = blankToEmpty(raw.usdot_no);
    out.legal_gvw = parseNumber(raw.legal_gvw);
    out.gross_wt = roundTon(raw.gross_wt);
    out.net_wt = roundTon(raw.net_wt);
    out.tare_wt = roundTon(raw.tare_wt);
    out.daily_running_total = roundTon(raw.daily_running_total);
    out.weight_unit = blankToEmpty(raw.weight_unit) || (out.material_kind === 'concrete' ? 'cy' : 'ton');
    if (out.weight_unit === 'cy' && out.material_kind !== 'concrete') out.weight_unit = 'ton';
    out.waste_qty = parseNumber(raw.waste_qty);
    out.is_calibration = raw.is_calibration === true || raw.is_calibration === 'true';
    out.paper_fallback = raw.paper_fallback === true || raw.paper_fallback === 'true' || raw.source === 'field_photo';
    out.paper_fallback_reason = blankToEmpty(raw.paper_fallback_reason);
    out.truck_marked = raw.truck_marked === true || raw.truck_marked === 'true';
    out.truck_no_observed = blankToEmpty(raw.truck_no_observed);
    out.pay_items = normalizePayItems(raw.pay_items);
    out.delivered_qty = parseNumber(raw.delivered_qty);
    out.source = blankToEmpty(raw.source);
    out.plant = blankToEmpty(raw.plant);
    out.slump_ordered_in = parseNumber(raw.slump_ordered_in);
    out.air_pct = parseNumber(raw.air_pct);
    out.revolutions = parseNumber(raw.revolutions);
    out.water_batched_gal = parseNumber(raw.water_batched_gal);
    out.water_withheld_gal = parseNumber(raw.water_withheld_gal);
    const bw = raw.batch_weights && typeof raw.batch_weights === 'object' ? raw.batch_weights : {};
    out.batch_weights.cement_lb = parseNumber(bw.cement_lb);
    out.batch_weights.scm_lb = parseNumber(bw.scm_lb);
    out.batch_weights.water_lb = parseNumber(bw.water_lb);
    out.batch_weights.fine_agg_lb = parseNumber(bw.fine_agg_lb);
    out.batch_weights.coarse_agg_lb = parseNumber(bw.coarse_agg_lb);
    out.batch_weights.admixtures = Array.isArray(bw.admixtures)
      ? bw.admixtures.map(function (a) {
        return {
          name: blankToEmpty(a && a.name),
          amount: parseNumber(a && (a.amount != null ? a.amount : a.oz_per_cy)),
          unit: blankToEmpty(a && a.unit)
        };
      })
      : [];
    out.unsure_fields = Array.isArray(raw.unsure_fields)
      ? raw.unsure_fields.map(function (x) { return String(x || ''); }).filter(Boolean)
      : [];
    return out;
  }

  function parseCsv(text) {
    let src = String(text == null ? '' : text);
    if (src.charCodeAt(0) === 0xFEFF) src = src.slice(1);
    const delim = (src.split('\n')[0] || '').split(';').length > (src.split('\n')[0] || '').split(',').length
      ? ';' : ',';
    const rows = [];
    let row = [];
    let cell = '';
    let i = 0;
    let inQuotes = false;
    while (i < src.length) {
      const ch = src[i];
      if (inQuotes) {
        if (ch === '"') {
          if (src[i + 1] === '"') { cell += '"'; i += 2; continue; }
          inQuotes = false;
          i += 1;
          continue;
        }
        cell += ch;
        i += 1;
        continue;
      }
      if (ch === '"') { inQuotes = true; i += 1; continue; }
      if (ch === delim) { row.push(cell); cell = ''; i += 1; continue; }
      if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i += 1; continue; }
      if (ch === '\r') { i += 1; continue; }
      cell += ch;
      i += 1;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
  }

  function normHeader(h) {
    return String(h || '').trim().toLowerCase().replace(/[_]+/g, ' ').replace(/\s+/g, ' ');
  }

  function guessColumns(headers) {
    const mapping = {};
    (headers || []).forEach(function (h, idx) {
      const n = normHeader(h);
      Object.keys(COLUMN_SYNONYMS).forEach(function (field) {
        if (mapping[field] != null) return;
        if (COLUMN_SYNONYMS[field].indexOf(n) >= 0) mapping[field] = idx;
      });
    });
    return mapping;
  }

  function rowsToTickets(rows, mapping) {
    const map = mapping || {};
    const seen = {};
    return (rows || []).map(function (row, i) {
      const problems = [];
      function cell(field) {
        const idx = map[field];
        if (idx == null) return '';
        return row[idx] == null ? '' : String(row[idx]);
      }
      const ticketNo = blankToEmpty(cell('ticket_no'));
      const qty = parseNumber(cell('quantity_cy'));
      const net = parseNumber(cell('net_wt'));
      if (!ticketNo) problems.push('missing ticket number');
      if (!qty && !net) problems.push('missing quantity');
      if (map.ticket_no == null) problems.push('missing required column: ticket_no');
      if (map.quantity_cy == null && map.net_wt == null) problems.push('missing required column: quantity_cy');
      Object.keys(map).forEach(function (field) {
        const val = cell(field);
        if (/^=/.test(String(val).trim())) problems.push('formula-like cell in ' + field);
      });
      const key = ticketNo + '|' + parseDate(cell('ticket_date'));
      if (ticketNo && seen[key]) problems.push('duplicate ticket number');
      if (ticketNo) seen[key] = true;
      const ticket = normalizeRead({
        ticket_no: ticketNo,
        ticket_date: cell('ticket_date'),
        batch_time: cell('batch_time'),
        truck_no: cell('truck_no'),
        driver_name: cell('driver_name'),
        load_no: cell('load_no'),
        quantity_cy: qty,
        job_text: cell('job_text'),
        contract: cell('contract'),
        contract_name: cell('contract_name'),
        contractor_name: cell('contractor_name'),
        supplier_name: cell('supplier_name'),
        delivery_location_text: cell('delivery_location_text'),
        job_location: cell('job_location'),
        mix_name: cell('mix_name'),
        concrete_class: cell('concrete_class'),
        material_type: cell('material_type'),
        material_kind: cell('material_kind'),
        item_no: cell('item_no'),
        weighmaster_name: cell('weighmaster_name'),
        weighmaster_id: cell('weighmaster_id'),
        hauler_name: cell('hauler_name'),
        usdot_no: cell('usdot_no'),
        legal_gvw: cell('legal_gvw'),
        gross_wt: cell('gross_wt'),
        net_wt: cell('net_wt'),
        tare_wt: cell('tare_wt'),
        daily_running_total: cell('daily_running_total'),
        weight_unit: cell('weight_unit'),
        waste_qty: cell('waste_qty'),
        slump_ordered_in: cell('slump_ordered_in'),
        revolutions: cell('revolutions'),
        water_batched_gal: cell('water_batched_gal'),
        water_withheld_gal: cell('water_withheld_gal'),
        plant: cell('plant'),
        batch_weights: {
          cement_lb: cell('cement_lb'),
          scm_lb: cell('scm_lb'),
          water_lb: cell('water_lb'),
          fine_agg_lb: cell('fine_agg_lb'),
          coarse_agg_lb: cell('coarse_agg_lb')
        }
      });
      if (ticket.material_kind === 'unsupported') problems.push('unsupported material: E-tickets support only Concrete and Hot Mix');
      ticket._row = i + 1;
      return { ticket: ticket, problems: problems };
    });
  }

  function zonedParts(ms, tz) {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23'
    });
    const p = {};
    fmt.formatToParts(new Date(ms)).forEach(function (x) { p[x.type] = x.value; });
    return p;
  }

  function zonedTimeToIso(dateStr, timeStr, tz) {
    const dm = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const tm = String(timeStr || '').match(/^(\d{1,2}):(\d{2})$/);
    if (!dm || !tm || !tz) return '';
    const y = +dm[1], mo = +dm[2], d = +dm[3], h = +tm[1], mi = +tm[2];
    const want = Date.UTC(y, mo - 1, d, h, mi, 0);
    let utc = want;
    function stamp(p) {
      return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, 0);
    }
    for (let i = 0; i < 5; i++) {
      const got = stamp(zonedParts(utc, tz));
      const diff = got - want;
      if (diff === 0) return new Date(utc).toISOString();
      utc -= diff;
    }
    return new Date(utc).toISOString();
  }

  function shiftDate(dateStr, days) {
    const dm = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!dm) return dateStr;
    const dt = new Date(Date.UTC(+dm[1], +dm[2] - 1, +dm[3] + days));
    return dt.toISOString().slice(0, 10);
  }

  function batchAt(dateStr, timeStr, tz, referenceIso) {
    const date = parseDate(dateStr);
    const time = parseTime(timeStr);
    let iso = zonedTimeToIso(date, time, tz);
    if (!iso) return '';
    if (referenceIso) {
      const t = Date.parse(iso);
      const r = Date.parse(referenceIso);
      if (Number.isFinite(t) && Number.isFinite(r) && t > r) {
        iso = zonedTimeToIso(shiftDate(date, -1), time, tz) || iso;
      }
    }
    return iso;
  }

  function num(v) {
    if (v === '' || v == null) return null;
    const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/,/g, ''));
    return Number.isFinite(n) ? n : null;
  }

  function flag(code, severity, stage, message, value, limit) {
    return { code: code, severity: severity, stage: stage, message: message, value: value == null ? '' : String(value), limit: limit == null ? '' : String(limit) };
  }

  function previewFlags(ticket, receipt, rules, mix) {
    const flags = [];
    const t = ticket || {};
    const r = receipt || {};
    const rulesObj = rules || {};
    const mixObj = mix || {};
    const qty = num(t.quantity_cy);
    const concrete = isConcreteKind(t);
    const mixId = t.mix_design_id || '';
    const mixName = t.mix_name || t.mix_name_raw || '';
    const mixFound = mixObj && (mixObj.id || mixObj.name);
    const missing = missingRequiredFlag(t);
    if (missing) flags.push(missing);
    if (!blankToEmpty(t.truck_no)) {
      flags.push(flag('TRUCK_BLANK', 'warn', 'issue', 'Identifying vehicle number is blank.'));
    }
    if (t.truck_marked === false) {
      flags.push(flag('TRUCK_UNMARKED', 'warn', 'receive', 'Vehicle number is not displayed on the truck.'));
    }
    const observed = blankToEmpty(t.truck_no_observed || r.truck_no_observed);
    if (observed && blankToEmpty(t.truck_no) && observed !== blankToEmpty(t.truck_no)) {
      flags.push(flag('TRUCK_MISMATCH', 'warn', 'receive', 'Truck number on the ticket does not match what was recorded at delivery.', observed, t.truck_no));
    }
    if (t.paper_fallback || t.source === 'field_photo') {
      flags.push(flag('PAPER_FALLBACK', 'warn', 'issue', 'Paper / photo fallback. A photo of a paper ticket is not an electronic ticket.', t.paper_fallback_reason || t.source));
    }
    if (concrete) {
    if (!mixId && !mixName) {
      flags.push(flag('MIX_NOT_FOUND', 'fail', 'issue', 'No mix is on this ticket.'));
    } else if (!mixFound) {
      flags.push(flag('MIX_NOT_FOUND', 'fail', 'issue', 'That mix is not on file for this plant.', mixName));
    } else if (String(mixObj.status || '') !== 'approved') {
      flags.push(flag('MIX_NOT_APPROVED', 'fail', 'issue', 'This mix is not approved yet.', mixObj.status, 'approved'));
    } else {
      const classT = String(t.concrete_class || t.concrete_class_raw || '').trim().toLowerCase();
      const classM = String(mixObj.concrete_class || mixObj.concreteClass || '').trim().toLowerCase();
      if (classT && classM && classT !== classM) {
        flags.push(flag('MIX_MISMATCH', 'fail', 'issue', 'Class on the ticket does not match the approved design.', t.concrete_class || t.concrete_class_raw, mixObj.concrete_class || mixObj.concreteClass));
      }
      const fcT = num(t.required_fc);
      const fcM = num(mixObj.required_fc != null ? mixObj.required_fc : mixObj.requiredFc);
      if (fcT != null && fcM != null && fcT !== fcM) {
        flags.push(flag('MIX_MISMATCH', 'fail', 'issue', 'Required strength on the ticket does not match the approved design.', fcT, fcM));
      }
    }
    }

    if (t.source === 'field_photo' || t.supplier_verified === false) {
      flags.push(flag('UNVERIFIED_SOURCE', 'warn', 'issue', 'This ticket was photographed in the field, not confirmed by the plant.', t.source));
    }

    if (concrete) {
      const targets = mixObj.batch_targets || mixObj.batchTargets || null;
      const weights = t.batch_weights || {};
      const tol = num(rulesObj.batch_weight_tol_pct);
      const hasTargets = targets && typeof targets === 'object' && Object.keys(targets).some(function (k) {
        return k !== 'admixtures' && k !== 'max_wcm' && targets[k] != null && targets[k] !== '';
      });
      if (!hasTargets || tol == null) {
        flags.push(flag('NO_TARGETS', 'info', 'issue', 'No batch targets on file. Weights were not checked.'));
      } else {
        ['cement_lb', 'scm_lb', 'water_lb', 'fine_agg_lb', 'coarse_agg_lb'].forEach(function (key) {
          const target = num(targets[key]);
          const actual = num(weights[key]);
          if (target == null || actual == null || !qty || target === 0) return;
          const want = target * qty;
          const off = Math.abs(actual - want) / Math.abs(want) * 100;
          if (off > tol) {
            flags.push(flag('BATCH_WEIGHT_OFF', 'fail', 'issue', 'A batched weight is outside the allowed band.', key + '=' + actual, tol + '%'));
          }
        });
      }

      const maxCy = num(rulesObj.max_load_cy);
      if (maxCy != null && qty != null && qty > maxCy) {
        flags.push(flag('QTY_OVER_MAX', 'warn', 'issue', 'Load quantity is above the configured maximum.', qty, maxCy));
      }

      const batchIso = t.batch_at || batchAt(t.ticket_date, t.batch_time, rulesObj.default_timezone || 'America/New_York');
      const basis = rulesObj.time_basis === 'discharge_start' ? 'discharge_start_at' : 'discharge_end_at';
      const endIso = r[basis] || r.discharge_end_at || r.discharge_start_at;
      const maxMin = num(rulesObj.max_batch_to_discharge_min);
      if (batchIso && maxMin != null) {
        if (endIso) {
          const mins = (Date.parse(endIso) - Date.parse(batchIso)) / 60000;
          if (Number.isFinite(mins) && mins > maxMin) {
            flags.push(flag('OVER_TIME', 'fail', 'receive', 'Time from batch to discharge is over the limit.', Math.round(mins) + ' min', maxMin + ' min'));
          }
        } else {
          const refIso = r.arrival_at || r.device_at || new Date().toISOString();
          const mins = (Date.parse(refIso) - Date.parse(batchIso)) / 60000;
          if (Number.isFinite(mins) && mins > maxMin) {
            flags.push(flag('OVER_TIME', 'fail', 'receive', 'Elapsed time since batching is over the limit (discharge time blank).', Math.round(mins) + ' min', maxMin + ' min'));
          } else {
            flags.push(flag('TIME_UNCHECKED', 'warn', 'receive', 'Discharge time is blank — time limit has not been verified.', '', maxMin + ' min'));
          }
        }
      }

      const revs = num(t.revolutions != null ? t.revolutions : r.revolutions);
      const maxRevs = num(rulesObj.max_revolutions);
      if (revs != null && maxRevs != null && revs > maxRevs) {
        flags.push(flag('OVER_REVS', 'fail', 'receive', 'Revolutions are over the configured limit.', revs, maxRevs));
      }

      const added = num(r.water_added_gal);
      const withheld = num(t.water_withheld_gal);
      const per = num(rulesObj.water_allow_gal_per_cy);
      const tot = num(rulesObj.water_allow_gal_total);
      const mode = rulesObj.water_allow_mode || 'ticket_withheld';
      let cap = null;
      if (per != null && qty != null) cap = per * qty;
      if (tot != null) cap = cap == null ? tot : Math.min(cap, tot);
      let allow = null;
      if (withheld != null && cap != null) allow = Math.min(withheld, cap);
      else if (mode === 'gal_per_cy') allow = (per != null && qty != null) ? per * qty : null;
      else if (mode === 'gal_total') allow = tot;
      else allow = withheld;
      if (added != null) {
        if (allow == null && withheld == null && per == null && tot == null) {
          flags.push(flag('OVER_WATER', 'warn', 'receive', 'No water allowance is on file. Added water was not cleared.', added));
        } else if (allow != null && added > allow) {
          flags.push(flag('OVER_WATER', 'fail', 'receive', 'Water added on site is over the allowance.', added, allow));
        }
      }

      function rangeFlag(code, label, value, lo, hi) {
        if (value == null) return;
        if ((lo != null && lo > value) || (hi != null && value > hi)) {
          flags.push(flag(code, 'fail', 'receive', label + ' is outside the configured range.', value, (lo == null ? '' : lo) + '..' + (hi == null ? '' : hi)));
        }
      }
      rangeFlag('SLUMP_OUT', 'Slump', num(r.slump_in), num(rulesObj.slump_min_in), num(rulesObj.slump_max_in));
      rangeFlag('AIR_OUT', 'Air content', num(r.air_pct), num(rulesObj.air_min_pct), num(rulesObj.air_max_pct));
      rangeFlag('TEMP_OUT', 'Concrete temperature', num(r.conc_temp_f), num(rulesObj.conc_temp_min_f), num(rulesObj.conc_temp_max_f));
    }

    return flags;
  }

  function buildTicketUrl(baseHref, token) {
    const base = String(baseHref || '').split('#')[0].split('?')[0];
    if (!base || !token) return '';
    return base + '?ticket=' + encodeURIComponent(token);
  }

  function parseTicketScan(text) {
    const raw = String(text == null ? '' : text).trim();
    if (!raw) return null;
    try {
      const url = new URL(raw, 'https://example.invalid');
      if (url.searchParams.get('sample') || url.searchParams.get('ltnext') || url.searchParams.get('equip') || url.searchParams.get('ltreport')) {
        return null;
      }
      const token = url.searchParams.get('ticket');
      if (token) return { type: 'ticket', token: token };
    } catch (e) {}
    if (/^[a-f0-9]{32}$/i.test(raw)) return { type: 'ticket', token: raw };
    return null;
  }

  function newId() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      const r = Math.random() * 16 | 0;
      const v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  }

  function queueItem(op, ticketId, payload, version) {
    return {
      client_op_id: newId(),
      op: op,
      ticket_id: ticketId,
      payload: payload || {},
      expected_version: version == null ? null : version,
      device_at: new Date().toISOString(),
      queued_at: new Date().toISOString()
    };
  }

  // PLACEHOLDER: exact AASHTO MDMS-1 element names are not in this repo.
  // Interim export keys are SP 763520 field names (PascalCase, no spaces).
  // Fill mdms1 once a schema is provided. Field 10 is blank; field 22 Void is optional.
  const MDMS1_PLACEHOLDER_MAP = [
    { specNo: 1, spec: 'Ticket Number', labtrak: 'ticket_no', exportKey: 'TicketNumber', mdms1: null },
    { specNo: 2, spec: 'Contract Number', labtrak: 'contract', exportKey: 'ContractNumber', mdms1: null },
    { specNo: 3, spec: 'Contract Name (Job)', labtrak: 'contract_name', exportKey: 'ContractName', mdms1: null },
    { specNo: 4, spec: 'Contractor Name', labtrak: 'contractor_name', exportKey: 'ContractorName', mdms1: null },
    { specNo: 5, spec: 'Supplier Name', labtrak: 'supplier_name', exportKey: 'SupplierName', mdms1: null },
    { specNo: 6, spec: 'Supplier Plant', labtrak: 'plant', exportKey: 'SupplierPlant', mdms1: null },
    { specNo: 7, spec: 'Job Number (Location)', labtrak: 'job_location', exportKey: 'JobNumberLocation', mdms1: null },
    { specNo: 8, spec: 'Weighmaster Name', labtrak: 'weighmaster_name', exportKey: 'WeighmasterName', mdms1: null },
    { specNo: 9, spec: 'Weighmaster ID', labtrak: 'weighmaster_id', exportKey: 'WeighmasterID', mdms1: null },
    { specNo: 11, spec: 'Mix Design ID', labtrak: 'mix_design_id', exportKey: 'MixDesignID', mdms1: null },
    { specNo: 12, spec: 'Material Type / Product Description', labtrak: 'material_type', exportKey: 'MaterialType', mdms1: null },
    { specNo: 13, spec: 'Item No. (Product Code)', labtrak: 'item_no', exportKey: 'ItemNo', mdms1: null },
    { specNo: 14, spec: 'Load Number', labtrak: 'load_no', exportKey: 'LoadNumber', mdms1: null },
    { specNo: 15, spec: 'Identifying Vehicle Number', labtrak: 'truck_no', exportKey: 'IdentifyingVehicleNumber', mdms1: null },
    { specNo: 16, spec: 'Hauler', labtrak: 'hauler_name', exportKey: 'Hauler', mdms1: null },
    { specNo: 17, spec: 'Legal Gross Vehicle Weight', labtrak: 'legal_gvw', exportKey: 'LegalGrossVehicleWeight', mdms1: null },
    { specNo: 18, spec: 'Loading Date', labtrak: 'ticket_date', exportKey: 'LoadingDate', mdms1: null },
    { specNo: 18, spec: 'Loading Time', labtrak: 'batch_time', exportKey: 'LoadingTime', mdms1: null },
    { specNo: 19, spec: 'Gross Weight', labtrak: 'gross_wt', exportKey: 'GrossWeight', mdms1: null },
    { specNo: 20, spec: 'Net Weight', labtrak: 'net_wt', exportKey: 'NetWeight', mdms1: null },
    { specNo: 21, spec: 'Truck Tare Weight', labtrak: 'tare_wt', exportKey: 'TruckTareWeight', mdms1: null },
    { specNo: 23, spec: 'Daily Running Total', labtrak: 'daily_running_total', exportKey: 'DailyRunningTotal', mdms1: null }
  ];

  const EXPORT_EXTRA = [
    { labtrak: 'material_kind', exportKey: 'MaterialKind' },
    { labtrak: 'quantity_cy', exportKey: 'QuantityCY' },
    { labtrak: 'waste_qty', exportKey: 'WasteQty' },
    { labtrak: 'delivered_qty', exportKey: 'DeliveredQty' },
    { labtrak: 'accepted_qty_cy', exportKey: 'AcceptedQty' },
    { labtrak: 'weight_unit', exportKey: 'WeightUnit' },
    { labtrak: 'driver_name', exportKey: 'DriverName' },
    { labtrak: 'usdot_no', exportKey: 'USDOTNo' },
    { labtrak: 'mix_name_raw', exportKey: 'MixName' },
    { labtrak: 'status', exportKey: 'Status' },
    { labtrak: 'source', exportKey: 'Source' },
    { labtrak: 'paper_fallback', exportKey: 'PaperFallback' },
    { labtrak: 'paper_fallback_reason', exportKey: 'PaperFallbackReason' },
    { labtrak: 'is_calibration', exportKey: 'IsCalibration' },
    { labtrak: 'truck_marked', exportKey: 'TruckMarked' },
    { labtrak: 'item_no', exportKey: 'ItemNo' }
  ];

  function mappingTable() {
    return MDMS1_PLACEHOLDER_MAP.map(function (row) {
      return {
        specNo: row.specNo,
        spec: row.spec,
        labtrak: row.labtrak,
        exportKey: row.exportKey,
        mdms1: row.mdms1,
        mdms1Status: 'placeholder'
      };
    });
  }

  function ticketToExportRow(ticket) {
    const t = ticket || {};
    const row = {};
    MDMS1_PLACEHOLDER_MAP.concat(EXPORT_EXTRA).forEach(function (m) {
      if (row[m.exportKey] != null && row[m.exportKey] !== '') return;
      let v = t[m.labtrak];
      if (m.labtrak === 'mix_design_id' && (v == null || v === '')) v = t.mix_name || t.mix_name_raw;
      if (m.labtrak === 'mix_name_raw' && (v == null || v === '')) v = t.mix_name;
      if (v == null || v === '') return;
      if (typeof v === 'boolean') row[m.exportKey] = v;
      else row[m.exportKey] = v;
    });
    if (t.pay_items && t.pay_items.length) row.PayItems = t.pay_items;
    return row;
  }

  function exportTicketsJson(tickets, meta) {
    return {
      mappingNote: 'SP 763520 interim field names. MDMS-1 element names are placeholders until a schema is provided.',
      mapping: mappingTable(),
      source: 'file',
      generated_at: (meta && meta.generated_at) || new Date().toISOString(),
      tickets: (tickets || []).map(ticketToExportRow)
    };
  }

  function csvEscape(v) {
    const s = v == null ? '' : String(v);
    if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function exportTicketsCsv(tickets) {
    const keys = MDMS1_PLACEHOLDER_MAP.concat(EXPORT_EXTRA).map(function (m) { return m.exportKey; });
    const seen = {};
    const header = keys.filter(function (k) {
      if (seen[k]) return false;
      seen[k] = true;
      return true;
    });
    const rows = [header.join(',')];
    (tickets || []).forEach(function (t) {
      const row = ticketToExportRow(t);
      rows.push(header.map(function (k) {
        const v = row[k];
        return csvEscape(Array.isArray(v) ? JSON.stringify(v) : v);
      }).join(','));
    });
    return rows.join('\n');
  }

  function importKeyToLabtrak(key) {
    const n = normHeader(key).replace(/ /g, '');
    let found = '';
    MDMS1_PLACEHOLDER_MAP.concat(EXPORT_EXTRA).forEach(function (m) {
      if (found) return;
      if (normHeader(m.exportKey).replace(/ /g, '') === n) found = m.labtrak;
      else if (m.labtrak.replace(/_/g, '') === n) found = m.labtrak;
      else if (normHeader(m.spec).replace(/ /g, '') === n) found = m.labtrak;
    });
    if (found) return found;
    const guessed = guessColumns([key]);
    const keys = Object.keys(guessed);
    return keys.length ? keys[0] : '';
  }

  function objectToTicket(obj) {
    const raw = {};
    Object.keys(obj || {}).forEach(function (k) {
      const dest = importKeyToLabtrak(k) || k;
      if (dest === 'PayItems' || dest === 'pay_items') raw.pay_items = obj[k];
      else raw[dest] = obj[k];
    });
    if (raw.mix_name_raw && !raw.mix_name) raw.mix_name = raw.mix_name_raw;
    return normalizeRead(raw);
  }

  function importJsonTickets(text) {
    const parsed = typeof text === 'string' ? JSON.parse(text) : text;
    let list = [];
    if (Array.isArray(parsed)) list = parsed;
    else if (parsed && Array.isArray(parsed.tickets)) list = parsed.tickets;
    else if (parsed && typeof parsed === 'object') list = [parsed];
    return list.map(function (row, i) {
      const ticket = objectToTicket(row);
      const problems = [];
      if (!ticket.ticket_no) problems.push('missing ticket number');
      if (ticket.material_kind === 'unsupported') problems.push('unsupported material: E-tickets support only Concrete and Hot Mix');
      const qtyOk = ticket.quantity_cy || ticket.net_wt;
      if (!qtyOk) problems.push('missing quantity');
      return { ticket: ticket, problems: problems, _row: i + 1 };
    });
  }

  function importCsvTickets(text) {
    const rows = parseCsv(text);
    if (!rows.length) return [];
    const headers = rows[0];
    const mapping = guessColumns(headers);
    headers.forEach(function (h, idx) {
      const dest = importKeyToLabtrak(h);
      if (dest && mapping[dest] == null) mapping[dest] = idx;
    });
    return rowsToTickets(rows.slice(1), mapping);
  }

  function importTickets(text, filename) {
    const name = String(filename || '').toLowerCase();
    const src = String(text == null ? '' : text).replace(/^\uFEFF/, '').trim();
    if (!src) return [];
    if (name.endsWith('.json') || src.charAt(0) === '{' || src.charAt(0) === '[') {
      return importJsonTickets(src);
    }
    return importCsvTickets(src);
  }

  function reconcileQty(ticket) {
    const t = ticket || {};
    const unit = qtyUnit(t);
    const qty = num(qtyValue(t)) || 0;
    const waste = num(t.waste_qty) || 0;
    const delivered = num(t.delivered_qty);
    const accepted = num(t.accepted_qty_cy);
    const deliveredUse = delivered == null ? qty : delivered;
    const acceptedUse = accepted == null ? (deliveredUse - waste) : accepted;
    return {
      unit: unit,
      qty: qty,
      waste: waste,
      delivered: deliveredUse,
      accepted: acceptedUse,
      difference: Math.round((deliveredUse - waste - acceptedUse) * 100) / 100
    };
  }

  function ticketInPackage(ticket) {
    return !!(ticket && ticket.package_id);
  }

  function canAddToPackage(ticket) {
    if (!ticket || ticket.package_id) return false;
    return ticket.status === 'accepted';
  }

  function packageSummary(tickets) {
    const list = tickets || [];
    const used = [];
    const skipped = [];
    list.forEach(function (t) {
      if (canAddToPackage(t)) used.push(t);
      else skipped.push(t);
    });
    let qty = 0, waste = 0, delivered = 0, accepted = 0;
    used.forEach(function (t) {
      const r = reconcileQty(t);
      qty += r.qty;
      waste += r.waste;
      delivered += r.delivered;
      accepted += r.accepted;
    });
    const round = function (n) { return Math.round(n * 100) / 100; };
    return {
      ticket_count: used.length,
      skipped: skipped.length,
      unit: used.length ? qtyUnit(used[0]) : 'cy',
      ticket_total: round(qty),
      waste: round(waste),
      correction: 0,
      revised_total: round(qty - waste),
      inspector_package_total: round(accepted),
      difference: round(qty - waste - accepted)
    };
  }

  function paperLoads(tickets) {
    return (tickets || []).filter(function (t) {
      return t && (t.paper_fallback || t.source === 'field_photo');
    });
  }

  const PAPER_FALLBACK_SUPPLIER_UNSET = 'Supplier not set up for e-tickets';
  const PAPER_FALLBACK_REASONS = [
    'E-ticket system down',
    'No signal / offline',
    'Device dead or broken',
    PAPER_FALLBACK_SUPPLIER_UNSET,
    'Other'
  ];

  function paperFallbackReasonChoices(enrolled) {
    return PAPER_FALLBACK_REASONS.filter(function (reason) {
      return !enrolled || reason !== PAPER_FALLBACK_SUPPLIER_UNSET;
    });
  }

  function paperFallbackReasonValue(choice, otherText) {
    const picked = String(choice == null ? '' : choice).trim();
    if (!picked) return '';
    if (picked === 'Other') return String(otherText == null ? '' : otherText).trim();
    return picked;
  }

  function normMatchKey(value) {
    return String(value == null ? '' : value).trim().toLowerCase();
  }

  function profileKeys(row) {
    if (!row) return [];
    return [
      row.plant_key, row.company_name, row.company_id, row.plant,
      row.supplier_plant_key, row.supplier_company_name, row.supplier_company_id,
      row.app_user_id, row.owner_id
    ];
  }

  function supplierEticketEnrolled(ticket, profiles, plants) {
    const t = ticket || {};
    const want = [
      t.supplier_name, t.plant, t.owner_id, t.company_id, t.supplier_company_id
    ].map(normMatchKey).filter(Boolean);
    if (!want.length) return false;
    function rowMatches(row) {
      if (!row || row.active === false) return false;
      return profileKeys(row).some(function (key) {
        const n = normMatchKey(key);
        return !!n && want.indexOf(n) >= 0;
      });
    }
    if ((profiles || []).some(rowMatches)) return true;
    return (plants || []).some(function (row) {
      if (row && row.role && row.role !== 'supplier') return false;
      return rowMatches(row);
    });
  }

  function paperTicketMs(ticket) {
    const raw = (ticket && (ticket.ticket_date || ticket.batch_at || ticket.created_at)) || '';
    const ms = Date.parse(raw);
    return isNaN(ms) ? 0 : ms;
  }

  function paperUsageBySupplier(tickets, nowMs, days) {
    const windowDays = days == null ? 30 : days;
    const now = nowMs || Date.now();
    const cutoff = now - windowDays * 24 * 60 * 60 * 1000;
    const counts = {};
    paperLoads(tickets).forEach(function (ticket) {
      const ms = paperTicketMs(ticket);
      if (ms && ms < cutoff) return;
      const supplier = String((ticket && (ticket.supplier_name || ticket.plant || ticket.owner_id)) || '').trim() || '(unknown)';
      counts[supplier] = (counts[supplier] || 0) + 1;
    });
    return Object.keys(counts).map(function (supplier) {
      return { supplier: supplier, count: counts[supplier] };
    }).sort(function (a, b) {
      if (b.count !== a.count) return b.count - a.count;
      return a.supplier.localeCompare(b.supplier);
    });
  }

  function parseExpectedTicketList(text) {
    return String(text || '').split(/\r?\n/).map(function (line) {
      return String(line || '').trim();
    }).filter(Boolean).map(function (line) {
      return { ticket_no: line, truck_no: line };
    });
  }

  function expectedTicketListKey(contract, day) {
    return JSON.stringify([String(contract || '').trim(), String(day || '').trim()]);
  }

  function missingTicketRows(expected, received) {
    const have = {};
    function mark(v) {
      const key = String(v || '').trim().toLowerCase();
      if (key) have[key] = true;
    }
    (received || []).forEach(function (t) {
      mark(t && t.ticket_no);
      mark(t && t.truck_no);
    });
    return (expected || []).filter(function (row) {
      const ticketNo = String((row && row.ticket_no) || '').trim().toLowerCase();
      const truck = String((row && row.truck_no) || '').trim().toLowerCase();
      if (ticketNo && have[ticketNo]) return false;
      if (truck && have[truck]) return false;
      return !!(ticketNo || truck);
    });
  }

  function canReissue(ticket) {
    const s = ticket && ticket.status;
    return s === 'accepted' || s === 'rejected' || s === 'received' || s === 'issued';
  }

  function reissueNeedsEngineerNotice(ticket) {
    const s = ticket && ticket.status;
    return s === 'accepted' || s === 'rejected';
  }

  function reissueDraft(ticket, note) {
    const t = normalizeRead(ticket || {});
    t.original_ticket_id = ticket && ticket.id;
    t.reissue_of = ticket && ticket.ticket_no;
    t.reissue_note = blankToEmpty(note);
    t.status = 'draft';
    t.package_id = '';
    t.qr_token = '';
    t.id = '';
    return t;
  }

  return {
    normalizeRead: normalizeRead,
    parseCsv: parseCsv,
    guessColumns: guessColumns,
    rowsToTickets: rowsToTickets,
    batchAt: batchAt,
    previewFlags: previewFlags,
    buildTicketUrl: buildTicketUrl,
    parseTicketScan: parseTicketScan,
    queueItem: queueItem,
    newId: newId,
    emptyTicket: emptyTicket,
    DIGITAL_FORM_SECTIONS: DIGITAL_FORM_SECTIONS,
    digitalFormSections: digitalFormSections,
    digitalFormKeys: digitalFormKeys,
    FORM_MEMORY_KEYS: FORM_MEMORY_KEYS,
    collectFormMemory: collectFormMemory,
    approvedMixNames: approvedMixNames,
    digitalFormSuggestions: digitalFormSuggestions,
    roundTon: roundTon,
    normalizeMaterialKind: normalizeMaterialKind,
    isConcreteKind: isConcreteKind,
    qtyUnit: qtyUnit,
    qtyLabel: qtyLabel,
    qtyValue: qtyValue,
    normalizePayItems: normalizePayItems,
    missingRequiredFields: missingRequiredFields,
    missingRequiredFlag: missingRequiredFlag,
    SPEC_REQUIRED_FIELDS: SPEC_REQUIRED_FIELDS,
    MDMS1_PLACEHOLDER_MAP: MDMS1_PLACEHOLDER_MAP,
    mappingTable: mappingTable,
    ticketToExportRow: ticketToExportRow,
    exportTicketsJson: exportTicketsJson,
    exportTicketsCsv: exportTicketsCsv,
    importJsonTickets: importJsonTickets,
    importCsvTickets: importCsvTickets,
    importTickets: importTickets,
    reconcileQty: reconcileQty,
    ticketInPackage: ticketInPackage,
    canAddToPackage: canAddToPackage,
    packageSummary: packageSummary,
    paperLoads: paperLoads,
    PAPER_FALLBACK_REASONS: PAPER_FALLBACK_REASONS,
    PAPER_FALLBACK_SUPPLIER_UNSET: PAPER_FALLBACK_SUPPLIER_UNSET,
    paperFallbackReasonChoices: paperFallbackReasonChoices,
    paperFallbackReasonValue: paperFallbackReasonValue,
    supplierEticketEnrolled: supplierEticketEnrolled,
    paperUsageBySupplier: paperUsageBySupplier,
    parseExpectedTicketList: parseExpectedTicketList,
    expectedTicketListKey: expectedTicketListKey,
    missingTicketRows: missingTicketRows,
    canReissue: canReissue,
    reissueNeedsEngineerNotice: reissueNeedsEngineerNotice,
    reissueDraft: reissueDraft
  };
});
