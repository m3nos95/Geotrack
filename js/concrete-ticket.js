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
    job_text: ['job', 'project', 'contract', 'job name', 'job text'],
    delivery_location_text: ['location', 'delivery', 'delivered to', 'ship to'],
    plant: ['plant', 'plant name'],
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
      delivery_location_text: '',
      mix_name: '',
      concrete_class: '',
      slump_ordered_in: '',
      revolutions: '',
      water_batched_gal: '',
      water_withheld_gal: '',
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
    out.slump_ordered_in = parseNumber(raw.slump_ordered_in);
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
      if (!ticketNo) problems.push('missing ticket number');
      if (!qty) problems.push('missing quantity');
      if (map.ticket_no == null) problems.push('missing required column: ticket_no');
      if (map.quantity_cy == null) problems.push('missing required column: quantity_cy');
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
        delivery_location_text: cell('delivery_location_text'),
        mix_name: cell('mix_name'),
        concrete_class: cell('concrete_class'),
        slump_ordered_in: cell('slump_ordered_in'),
        revolutions: cell('revolutions'),
        water_batched_gal: cell('water_batched_gal'),
        water_withheld_gal: cell('water_withheld_gal'),
        batch_weights: {
          cement_lb: cell('cement_lb'),
          scm_lb: cell('scm_lb'),
          water_lb: cell('water_lb'),
          fine_agg_lb: cell('fine_agg_lb'),
          coarse_agg_lb: cell('coarse_agg_lb')
        }
      });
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
    const mixId = t.mix_design_id || '';
    const mixName = t.mix_name || t.mix_name_raw || '';
    const mixFound = mixObj && (mixObj.id || mixObj.name);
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
    if (t.source === 'field_photo' || t.supplier_verified === false) {
      flags.push(flag('UNVERIFIED_SOURCE', 'warn', 'issue', 'This ticket was photographed in the field, not confirmed by the plant.', t.source));
    }

    const batchIso = t.batch_at || batchAt(t.ticket_date, t.batch_time, rulesObj.default_timezone || 'America/New_York');
    const basis = rulesObj.time_basis === 'discharge_start' ? 'discharge_start_at' : 'discharge_end_at';
    const endIso = r[basis] || r.discharge_end_at || r.discharge_start_at;
    const maxMin = num(rulesObj.max_batch_to_discharge_min);
    if (batchIso && endIso && maxMin != null) {
      const mins = (Date.parse(endIso) - Date.parse(batchIso)) / 60000;
      if (Number.isFinite(mins) && mins > maxMin) {
        flags.push(flag('OVER_TIME', 'fail', 'receive', 'Time from batch to discharge is over the limit.', Math.round(mins) + ' min', maxMin + ' min'));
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
    emptyTicket: emptyTicket
  };
});
