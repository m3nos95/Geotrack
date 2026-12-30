/**
 * Concrete e-ticket screens: supplier Tickets tab and inspector Loads tab.
 */
(function () {
  'use strict';

  const CT = window.LabTrakConcreteTicket;
  const PREFETCH_KEY = 'labtrak_ticket_prefetch';
  const QUEUE_KEY = 'labtrak_ticket_queue';
  const EXPECTED_TICKETS_KEY = 'labtrak_expected_tickets';
  const AI_FUNCTION = 'labtrak-ai';
  const AI_MODEL = 'claude-sonnet-5-5';
  const QUEUE_CAP = 200;

  let pendingId = '';
  let pendingTicketNoVal = '';
  let packageCache = [];
  let currentTicket = null;
  let reviewState = null;
  let csvState = null;
  let prefetchTimer = null;
  let prefetchLastAt = 0;
  let prefetchWakeBound = false;
  const PREFETCH_EVERY_MS = 5 * 60 * 1000;
  let ticketScanner = null;
  let fieldPhotoMode = false;
  let queueFlushBusy = false;
  let digitalSuggestions = {};

  function esc(value) {
    if (typeof mixEsc === 'function') return mixEsc(value);
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function database() {
    return (typeof db !== 'undefined' && db) ? db : null;
  }

  function toast(msg, kind) {
    if (typeof showToast === 'function') showToast(msg, kind || 'info');
  }

  function role() {
    return (typeof currentUser === 'object' && currentUser && currentUser.role) || '';
  }

  function isSupplier() { return role() === 'supplier'; }
  function isStaff() { return ['admin', 'section_admin', 'field', 'lab', 'concrete'].indexOf(role()) >= 0; }
  function isAdmin() { return role() === 'admin' || role() === 'section_admin'; }
  function isOfficeLoads() {
    return typeof mixDesignCanReview === 'function' && mixDesignCanReview();
  }

  function ownerId() {
    if (typeof supplierPlantKey === 'function' && isSupplier()) return supplierPlantKey();
    return (typeof currentUser === 'object' && currentUser && currentUser.id) || '';
  }

  function supplierProfileForCurrentUser() {
    const key = typeof supplierPlantKey === 'function' ? supplierPlantKey() : '';
    if (!key || typeof readSupplierProfileMap !== 'function') return null;
    const map = readSupplierProfileMap();
    return (map && map[key]) || null;
  }

  function supplierCompanyDisplayName() {
    const prof = supplierProfileForCurrentUser();
    if (prof && prof.companyName) return prof.companyName;
    return (typeof currentUser === 'object' && currentUser && currentUser.name) || '';
  }

  function supplierPlantDisplayName() {
    const prof = supplierProfileForCurrentUser();
    if (prof && (prof.plantName || prof.plant)) return prof.plantName || prof.plant;
    const key = typeof supplierPlantKey === 'function' ? supplierPlantKey() : '';
    const name = (typeof currentUser === 'object' && currentUser && currentUser.name) || '';
    if (name && name !== key) return name;
    return '';
  }

  function rpcMessage(err) {
    const raw = String((err && (err.message || err.details || err.hint || err)) || '');
    if (/^CONFLICT:/i.test(raw)) {
      return 'This ticket was updated on another device. Refresh and try again.';
    }
    return raw || 'The ticket could not be saved.';
  }

  function parseAiJson(raw) {
    const text = String(raw || '').replace(/```json|```/g, '').trim();
    try { return JSON.parse(text); } catch (e) {
      const match = text.match(/\{[\s\S]*\}/);
      return match ? JSON.parse(match[0]) : null;
    }
  }

  function online() {
    return typeof labtrakWriteIsOnline === 'function' ? labtrakWriteIsOnline() : !!(navigator.onLine && database());
  }

  function isNetworkErr(err) {
    if (typeof labtrakIsNetworkWriteError === 'function') return labtrakIsNetworkWriteError(err);
    if (!err) return !navigator.onLine;
    const msg = String((err && (err.message || err.details || err.code)) || '').toLowerCase();
    return msg.indexOf('fetch') >= 0 || msg.indexOf('network') >= 0 || msg.indexOf('offline') >= 0;
  }

  function isFkErr(err) {
    const code = String((err && err.code) || '');
    const msg = String((err && (err.message || err.details)) || '');
    return code === '23503' || /foreign key/i.test(msg);
  }

  function isConflictErr(err) {
    return /^CONFLICT:/i.test(String((err && err.message) || ''));
  }

  function isIllegalMoveErr(err) {
    return /Illegal status move/i.test(String((err && err.message) || ''));
  }

  function signedInAppUserId() {
    if (typeof currentUser === 'object' && currentUser) {
      return String(currentUser.id || currentUser.app_user_id || '').trim();
    }
    return '';
  }

  function scopedStoreKey(base) {
    const uid = signedInAppUserId();
    return uid ? base + ':' + uid : base;
  }

  function loadJson(key, fallback) {
    try {
      const v = JSON.parse(localStorage.getItem(key) || 'null');
      return v == null ? fallback : v;
    } catch (e) { return fallback; }
  }

  function saveJson(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }

  function migrateLegacyQueueOnce() {
    const scoped = scopedStoreKey(QUEUE_KEY);
    if (scoped === QUEUE_KEY) return;
    let raw = null;
    try { raw = localStorage.getItem(QUEUE_KEY); } catch (e) { return; }
    if (raw == null || raw === '') return;
    let legacy = [];
    try { legacy = JSON.parse(raw); } catch (e) { legacy = []; }
    if (!Array.isArray(legacy)) legacy = [];
    const current = loadJson(scoped, []);
    const dest = Array.isArray(current) ? current.slice() : [];
    const seen = {};
    dest.forEach(function (x) { if (x && x.client_op_id) seen[x.client_op_id] = true; });
    legacy.forEach(function (x) {
      if (!x) return;
      if (x.client_op_id && seen[x.client_op_id]) return;
      if (x.client_op_id) seen[x.client_op_id] = true;
      dest.push(x);
    });
    saveJson(scoped, dest.slice(-QUEUE_CAP));
    try { localStorage.removeItem(QUEUE_KEY); } catch (e) {}
  }

  function loadQueue() {
    migrateLegacyQueueOnce();
    const q = loadJson(scopedStoreKey(QUEUE_KEY), []);
    return Array.isArray(q) ? q : [];
  }

  function saveQueue(q) {
    saveJson(scopedStoreKey(QUEUE_KEY), (q || []).slice(-QUEUE_CAP));
    paintQueueBanner();
  }

  function enqueue(item) {
    const q = loadQueue();
    if (q.some(function (x) { return x.client_op_id === item.client_op_id; })) return;
    q.push(item);
    saveQueue(q);
    toast('Saved on this device, not yet recorded', 'info');
  }

  function paintQueueBanner() {
    const q = loadQueue();
    const n = q.length;
    const el = document.getElementById('ltQueueBanner');
    if (!el) return;
    el.hidden = n === 0;
    if (!n) {
      el.textContent = '';
      return;
    }
    const stuck = q.filter(function (x) { return x && x.stuck; });
    let html = n + ' ticket action' + (n === 1 ? '' : 's') + ' saved on this device, not yet recorded';
    if (stuck.length) {
      html += ' · <button type="button" class="btn btn-ghost" id="ltQueueRefreshDiscard">Refresh or discard</button>';
    }
    el.innerHTML = html;
    const btn = document.getElementById('ltQueueRefreshDiscard');
    if (btn) btn.onclick = function () { refreshOrDiscardStuck(); };
  }

  function discardQueueItem(clientOpId) {
    saveQueue(loadQueue().filter(function (x) { return x.client_op_id !== clientOpId; }));
  }

  async function refreshOrDiscardStuck() {
    const stuck = loadQueue().filter(function (x) { return x && x.stuck; });
    if (!stuck.length) return;
    const client = database();
    for (let i = 0; i < stuck.length; i++) {
      const item = stuck[i];
      if (item.stuck === 'illegal' || !client) {
        discardQueueItem(item.client_op_id);
        toast('That action is no longer valid. Removed from this device.', 'info');
        continue;
      }
      try {
        const { data, error } = await client.from('concrete_tickets').select('id, version, status').eq('id', item.ticket_id).maybeSingle();
        if (error) throw error;
        if (!data) {
          discardQueueItem(item.client_op_id);
          continue;
        }
        saveQueue(loadQueue().map(function (x) {
          if (x.client_op_id !== item.client_op_id) return x;
          const next = Object.assign({}, x, { expected_version: data.version });
          delete next.stuck;
          return next;
        }));
      } catch (e) {
        toast(rpcMessage(e), 'error');
      }
    }
    await flushQueue();
  }

  function clearLocalTicketState() {
    try {
      const drop = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k) continue;
        if (k === PREFETCH_KEY || k.indexOf(PREFETCH_KEY + ':') === 0) {
          drop.push(k);
        }
      }
      drop.forEach(function (k) { localStorage.removeItem(k); });
    } catch (e) {}
  }

  function loadPrefetch() {
    const doc = loadJson(scopedStoreKey(PREFETCH_KEY), { tickets: [], at: '' });
    const cutoff = Date.now() - 36 * 3600 * 1000;
    const tickets = (doc.tickets || []).filter(function (t) {
      const stamp = Date.parse(t.updated_at || t.batch_at || t.created_at || 0);
      return !stamp || stamp >= cutoff;
    });
    if (tickets.length !== (doc.tickets || []).length) saveJson(scopedStoreKey(PREFETCH_KEY), { tickets: tickets, at: doc.at });
    return tickets;
  }

  function savePrefetch(tickets) {
    saveJson(scopedStoreKey(PREFETCH_KEY), { tickets: tickets || [], at: new Date().toISOString() });
  }

  function todayIso() {
    const tz = (currentRulesCache && currentRulesCache.default_timezone) || 'America/New_York';
    try {
      const p = {};
      new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
        .formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
      return p.year + '-' + p.month + '-' + p.day;
    } catch (e) {
      return labtrakTodayISO();
    }
  }

  let currentRulesCache = null;
  let rulesFetchedAt = 0;

  async function fetchRules() {
    const client = database();
    if (!client || !isStaff()) return currentRulesCache;
    if (currentRulesCache && (Date.now() - rulesFetchedAt) < 60000) return currentRulesCache;
    try {
      const { data, error } = await client.from('concrete_ticket_rules').select('*').eq('scope_type', 'global').eq('scope_key', '').maybeSingle();
      if (error) throw error;
      currentRulesCache = data || currentRulesCache;
      if (currentRulesCache) rulesFetchedAt = Date.now();
    } catch (e) {}
    return currentRulesCache;
  }

  async function pageRows(makeQuery) {
    if (typeof fetchAllLabtrakRows === 'function') return fetchAllLabtrakRows(makeQuery);
    const { data, error } = await makeQuery();
    if (error) throw error;
    return data || [];
  }

  function sourceUnreachable() {
    return typeof _labtrakSourceState !== 'undefined' && _labtrakSourceState === 'error';
  }

  function statusLabel(status) {
    const map = {
      draft: 'Draft', blocked: 'Blocked', issued: 'Issued', received: 'Received',
      accepted: 'Accepted', rejected: 'Rejected', void: 'Void'
    };
    return map[status] || status || '';
  }

  function flagsHtml(flags) {
    return (flags || []).map(function (f) {
      const sev = f.severity === 'fail' ? 'fail' : (f.severity === 'warn' ? 'warn' : 'info');
      return '<div class="lt-flag lt-flag-' + sev + '">' + esc(f.message || f.code) + '</div>';
    }).join('');
  }

  function setPendingTicketId(id, ticketNo) {
    pendingId = id || '';
    pendingTicketNoVal = id ? String(ticketNo || '').trim() : '';
  }
  function pendingTicketId(typedTicketNo) {
    if (!pendingId) return '';
    if (typedTicketNo != null && pendingTicketNoVal) {
      const typed = String(typedTicketNo).trim();
      if (typed && typed !== pendingTicketNoVal) return '';
    }
    return pendingId;
  }
  function pendingTicketNo() { return pendingTicketNoVal; }

  let modalsBound = false;

  function ensureModals() {
    if (!document.getElementById('ltReview')) {
      const wrap = document.createElement('div');
      wrap.innerHTML =
        '<div id="ltReview" class="lt-modal lt-theme" hidden>' +
          '<div class="lt-modal-card" role="dialog" aria-labelledby="ltReviewTitle">' +
            '<h2 id="ltReviewTitle">Review the ticket</h2>' +
            '<p id="ltReviewLead">Check every field. Nothing is issued until you confirm.</p>' +
            '<div id="ltReviewFields"></div>' +
            '<div class="btn-row">' +
              '<button type="button" class="btn btn-primary" id="ltConfirmBtn">Confirm</button>' +
              '<button type="button" class="btn btn-ghost" id="ltDiscardBtn">Discard</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div id="ltQrModal" class="lt-modal lt-theme" hidden>' +
          '<div class="lt-modal-card" id="ltQrCard"></div>' +
        '</div>' +
        '<div id="ltScanModal" class="lt-modal lt-theme" hidden>' +
          '<div class="lt-modal-card">' +
            '<h2>Scan ticket</h2>' +
            '<div id="lt-reader" style="width:100%;max-width:320px;margin:0 auto;"></div>' +
            '<div class="btn-row"><button type="button" class="btn btn-ghost" id="ltScanClose">Close</button></div>' +
          '</div>' +
        '</div>' +
        paperFallbackModalHtml();
      document.body.appendChild(wrap);
    }
    if (!document.getElementById('ltPaperModal')) {
      const paperWrap = document.createElement('div');
      paperWrap.innerHTML = paperFallbackModalHtml();
      document.body.appendChild(paperWrap);
    }
    if (modalsBound) return;
    modalsBound = true;
    document.getElementById('ltConfirmBtn').addEventListener('click', confirmRead);
    document.getElementById('ltDiscardBtn').addEventListener('click', closeReview);
    document.getElementById('ltScanClose').addEventListener('click', stopScan);
    document.getElementById('ltQrModal').addEventListener('click', function (e) {
      if (e.target.id === 'ltQrModal') document.getElementById('ltQrModal').hidden = true;
    });
    bindPaperFallbackModal();
  }

  function paperFallbackModalHtml() {
    return '<div id="ltPaperModal" class="lt-modal lt-theme" hidden>' +
      '<div class="lt-modal-card" role="dialog" aria-labelledby="ltPaperTitle">' +
        '<h2 id="ltPaperTitle">Paper ticket</h2>' +
        '<p class="mix-phone-count">Paper is only allowed when the cause is beyond the contractor.</p>' +
        '<p id="ltPaperEnrolledNote" class="lt-flag lt-flag-warn" hidden>This supplier sends e-tickets. Paper should be rare and will be flagged.</p>' +
        '<div class="form-group"><label for="ltPaperReason">Why is there no electronic ticket?</label>' +
          '<select id="ltPaperReason" required><option value="">Select a reason</option></select></div>' +
        '<div class="form-group" id="ltPaperOtherWrap" hidden>' +
          '<label for="ltPaperReasonOther">Describe the reason</label>' +
          '<textarea id="ltPaperReasonOther" rows="3"></textarea></div>' +
        '<div class="btn-row">' +
          '<button type="button" class="btn btn-primary" id="ltPaperContinue">Continue</button>' +
          '<button type="button" class="btn btn-ghost" id="ltPaperCancel">Cancel</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  let paperReasonResolver = null;

  function bindPaperFallbackModal() {
    const modal = document.getElementById('ltPaperModal');
    const select = document.getElementById('ltPaperReason');
    const cancel = document.getElementById('ltPaperCancel');
    const cont = document.getElementById('ltPaperContinue');
    if (!modal || !select || !cancel || !cont) return;
    select.addEventListener('change', syncPaperOtherField);
    cancel.addEventListener('click', function () { finishPaperFallbackReason(null); });
    cont.addEventListener('click', confirmPaperFallbackReason);
    modal.addEventListener('click', function (e) {
      if (e.target.id === 'ltPaperModal') finishPaperFallbackReason(null);
    });
  }

  function syncPaperOtherField() {
    const select = document.getElementById('ltPaperReason');
    const wrap = document.getElementById('ltPaperOtherWrap');
    if (!select || !wrap) return;
    wrap.hidden = select.value !== 'Other';
  }

  function paintPaperFallbackModal(enrolled) {
    const select = document.getElementById('ltPaperReason');
    const other = document.getElementById('ltPaperReasonOther');
    const note = document.getElementById('ltPaperEnrolledNote');
    const choices = CT.paperFallbackReasonChoices ? CT.paperFallbackReasonChoices(!!enrolled) : [];
    if (select) {
      select.innerHTML = '<option value="">Select a reason</option>' +
        choices.map(function (reason) {
          return '<option value="' + esc(reason) + '">' + esc(reason) + '</option>';
        }).join('');
      select.value = '';
    }
    if (other) other.value = '';
    if (note) note.hidden = !enrolled;
    syncPaperOtherField();
  }

  function finishPaperFallbackReason(value) {
    const modal = document.getElementById('ltPaperModal');
    if (modal) modal.hidden = true;
    if (paperReasonResolver) {
      const resolve = paperReasonResolver;
      paperReasonResolver = null;
      resolve(value);
    }
  }

  function confirmPaperFallbackReason() {
    const select = document.getElementById('ltPaperReason');
    const other = document.getElementById('ltPaperReasonOther');
    const reason = CT.paperFallbackReasonValue
      ? CT.paperFallbackReasonValue(select && select.value, other && other.value)
      : String((select && select.value) || '').trim();
    if (!reason) {
      toast('A paper-fallback reason is required.', 'error');
      return;
    }
    finishPaperFallbackReason(reason);
  }

  function promptPaperFallbackReason(enrolled) {
    ensureModals();
    paintPaperFallbackModal(!!enrolled);
    const modal = document.getElementById('ltPaperModal');
    if (modal) modal.hidden = false;
    return new Promise(function (resolve) {
      paperReasonResolver = resolve;
    });
  }

  function guessLoadSupplier() {
    if (currentTicket) return currentTicket;
    const rows = loadCache || [];
    const byKey = {};
    rows.forEach(function (row) {
      const key = String((row && (row.supplier_name || row.plant || row.owner_id)) || '').trim().toLowerCase();
      if (key) byKey[key] = row;
    });
    const keys = Object.keys(byKey);
    return keys.length === 1 ? byKey[keys[0]] : null;
  }

  async function detectEticketEnrollment() {
    const ticket = guessLoadSupplier();
    if (!ticket) return false;
    let profiles = [];
    let plants = [];
    const client = database();
    if (client && online() && !sourceUnreachable()) {
      try {
        profiles = await pageRows(function () {
          return client.from('supplier_profiles').select('plant_key,company_name,company_id');
        });
      } catch (e) {}
      try {
        plants = await pageRows(function () {
          return client.from('st_user_profiles').select('app_user_id,role,active,supplier_plant_key,supplier_company_id,supplier_company_name').eq('role', 'supplier').eq('active', true);
        });
      } catch (e) {}
    }
    return !!(CT.supplierEticketEnrolled && CT.supplierEticketEnrolled(ticket, profiles, plants));
  }

  function qrPrintSrc(box) {
    if (!box) return '';
    const canvas = box.querySelector('canvas');
    if (canvas && canvas.toDataURL) {
      try { return canvas.toDataURL('image/png'); } catch (e) {}
    }
    const img = box.querySelector('img');
    return (img && img.src) ? img.src : '';
  }

  function printTicketQr(row, href) {
    const src = qrPrintSrc(document.getElementById('ltQrBox'));
    const win = window.open('', '_blank', 'width=480,height=640');
    if (!win) return;
    const img = src
      ? '<img alt="Ticket QR" src="' + src.replace(/"/g, '') + '" width="200" height="200" style="width:200px;height:200px;">'
      : '<p>QR could not be drawn. Use this URL.</p>';
    win.document.write(
      '<!DOCTYPE html><html><head><title>Ticket ' + esc(row.ticket_no) + '</title></head>' +
      '<body style="font-family:sans-serif;text-align:center;background:#fff;color:#111;">' +
      '<h1>Ticket ' + esc(row.ticket_no || '') + '</h1>' +
      img +
      '<p>' + esc(href) + '</p>' +
      '</body></html>'
    );
    win.document.close();
    setTimeout(function () { try { win.print(); } catch (e) {} }, 300);
  }

  function reviewFieldsFor(ticket) {
    const concrete = !CT || CT.isConcreteKind(ticket);
    const fields = [
      ['material_kind', 'Material'],
      ['ticket_no', 'Ticket no.'],
      ['ticket_date', 'Ticket date'],
      ['batch_time', 'Batch time'],
      ['contract', 'Contract number'],
      ['contract_name', 'Contract name'],
      ['contractor_name', 'Contractor'],
      ['supplier_name', 'Supplier'],
      ['plant', 'Plant'],
      ['job_location', 'Job location'],
      ['item_no', 'Item no.'],
      ['truck_no', 'Truck no.'],
      ['hauler_name', 'Hauler'],
      ['usdot_no', 'USDOT no.'],
      ['driver_name', 'Driver'],
      ['load_no', 'Load no.'],
      ['weighmaster_name', 'Weighmaster'],
      ['weighmaster_id', 'Weighmaster ID'],
      ['legal_gvw', 'Legal GVW'],
      ['mix_name', 'Mix'],
      ['material_type', 'Material type / product'],
      ['concrete_class', 'Class']
    ];
    if (concrete) {
      fields.push(['quantity_cy', 'Quantity (cy)']);
      fields.push(['slump_ordered_in', 'Slump ordered (in)']);
      fields.push(['revolutions', 'Revolutions']);
      fields.push(['water_batched_gal', 'Water batched (gal)']);
      fields.push(['water_withheld_gal', 'Water withheld (gal)']);
    } else {
      fields.push(['gross_wt', 'Gross weight (ton)']);
      fields.push(['tare_wt', 'Tare weight (ton)']);
      fields.push(['net_wt', 'Net weight (ton)']);
      fields.push(['daily_running_total', 'Daily running total (ton)']);
      fields.push(['waste_qty', 'Waste (ton)']);
    }
    return fields;
  }

  const REVIEW_FIELDS = reviewFieldsFor({ material_kind: 'concrete' });

  function openReview(ticket, meta) {
    ensureModals();
    reviewState = { ticket: ticket, meta: meta || {} };
    const unsure = {};
    (ticket.unsure_fields || []).forEach(function (k) { unsure[k] = true; });
    const fields = document.getElementById('ltReviewFields');
    const kind = (ticket.material_kind || 'concrete');
    const missing = (CT.missingRequiredFields && CT.missingRequiredFields(ticket)) || [];
    const missHtml = missing.length
      ? '<div class="lt-flag lt-flag-warn">Missing required data: ' + esc(missing.join(', ')) + '</div>'
      : '';
    const kindSelect = '<div class="form-group"><label>Material</label><select data-lt-field="material_kind">' +
      (kind !== 'concrete' && kind !== 'asphalt' ? '<option value="unsupported" selected disabled hidden>Choose a material…</option>' : '') +
      ['concrete', 'asphalt'].map(function (k) {
        return '<option value="' + k + '"' + (kind === k ? ' selected' : '') + '>' + (k === 'concrete' ? 'Concrete' : 'Hot Mix') + '</option>';
      }).join('') + '</select></div>';
    fields.innerHTML = missHtml + kindSelect + reviewFieldsFor(ticket).filter(function (pair) {
      return pair[0] !== 'material_kind';
    }).map(function (pair) {
      const id = pair[0], label = pair[1];
      const cls = unsure[id] ? ' lt-unsure' : '';
      return '<div class="form-group' + cls + '"><label>' + esc(label) + '</label>' +
        '<input type="text" data-lt-field="' + id + '" value="' + esc(ticket[id] || '') + '"></div>';
    }).join('') +
      (CT.isConcreteKind(ticket)
        ? '<div class="form-group"><label>Cement lb</label><input type="text" data-lt-bw="cement_lb" value="' + esc(ticket.batch_weights && ticket.batch_weights.cement_lb) + '"></div>' +
          '<div class="form-group"><label>SCM lb</label><input type="text" data-lt-bw="scm_lb" value="' + esc(ticket.batch_weights && ticket.batch_weights.scm_lb) + '"></div>' +
          '<div class="form-group"><label>Water lb</label><input type="text" data-lt-bw="water_lb" value="' + esc(ticket.batch_weights && ticket.batch_weights.water_lb) + '"></div>' +
          '<div class="form-group"><label>Fine agg lb</label><input type="text" data-lt-bw="fine_agg_lb" value="' + esc(ticket.batch_weights && ticket.batch_weights.fine_agg_lb) + '"></div>' +
          '<div class="form-group"><label>Coarse agg lb</label><input type="text" data-lt-bw="coarse_agg_lb" value="' + esc(ticket.batch_weights && ticket.batch_weights.coarse_agg_lb) + '"></div>'
        : '') +
      '<div class="form-group"><label><input type="checkbox" id="lt_is_cal"> Calibration test ticket</label></div>' +
      ((reviewState.meta && reviewState.meta.source === 'field_photo')
        ? '<div class="form-group"><label>Paper fallback reason</label><input type="text" data-lt-field="paper_fallback_reason" value="' + esc(ticket.paper_fallback_reason || '') + '" placeholder="Cause beyond the contractor\'s control"></div>'
        : '');
    const cal = document.getElementById('lt_is_cal');
    if (cal) cal.checked = !!ticket.is_calibration;
    document.getElementById('ltReview').hidden = false;
    const kindEl = fields.querySelector('[data-lt-field="material_kind"]');
    if (kindEl) kindEl.onchange = function () {
      const next = readReview();
      next.material_kind = kindEl.value;
      openReview(next, reviewState.meta);
    };
  }

  function closeReview() {
    const el = document.getElementById('ltReview');
    if (el) el.hidden = true;
    reviewState = null;
  }

  function readReview() {
    const ticket = Object.assign({}, (reviewState && reviewState.ticket) || CT.emptyTicket());
    document.querySelectorAll('#ltReviewFields [data-lt-field]').forEach(function (el) {
      ticket[el.getAttribute('data-lt-field')] = el.value.trim();
    });
    ticket.batch_weights = ticket.batch_weights || {};
    document.querySelectorAll('#ltReviewFields [data-lt-bw]').forEach(function (el) {
      ticket.batch_weights[el.getAttribute('data-lt-bw')] = el.value.trim();
    });
    return CT.normalizeRead(ticket);
  }

  function compressImage(file, maxSide) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onerror = function () { reject(new Error('Could not read the photo')); };
      reader.onload = function () {
        const img = new Image();
        img.onload = function () {
          const max = maxSide || 2400;
          const scale = Math.min(1, max / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          const url = canvas.toDataURL('image/jpeg', 0.85);
          const comma = url.indexOf(',');
          resolve({ data: url.slice(comma + 1), mediaType: 'image/jpeg' });
        };
        img.onerror = function () { reject(new Error('Could not open that photo')); };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function fileToBase64(file) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onerror = function () { reject(new Error('Could not read the file')); };
      reader.onload = function () {
        const url = String(reader.result || '');
        const comma = url.indexOf(',');
        resolve(url.slice(comma + 1));
      };
      reader.readAsDataURL(file);
    });
  }

  async function sha256Hex(buffer) {
    if (!crypto || !crypto.subtle) return '';
    const hash = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(hash)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }

  async function callTicketAi(body) {
    const client = database();
    if (!client || !client.functions || typeof client.functions.invoke !== 'function') {
      throw new Error('Connect to the lab database before reading a ticket.');
    }
    const { data, error } = await client.functions.invoke(AI_FUNCTION, {
      body: Object.assign({ purpose: 'concrete_ticket', model: AI_MODEL, max_tokens: 2000 }, body)
    });
    if (error) throw error;
    if (!data) throw new Error('Ticket reader returned nothing');
    if (data.error) throw new Error(data.error.message || data.error);
    const parsed = parseAiJson(data.text || '');
    if (!parsed) throw new Error('Could not read the ticket. Try a clearer photo.');
    return parsed;
  }

  function pickFile(accept, multiple) {
    return new Promise(function (resolve) {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = accept;
      if (multiple) input.multiple = true;
      input.onchange = function () { resolve(Array.from(input.files || [])); };
      input.click();
    });
  }

  async function openUpload() {
    fieldPhotoMode = false;
    const files = await pickFile('image/*,application/pdf,.csv,text/csv,.json,application/json', false);
    if (!files.length) return;
    await handleUploadFiles(files, { source: 'ai_upload' });
  }

  async function photographPaper() {
    fieldPhotoMode = true;
    const enrolled = await detectEticketEnrollment();
    const reason = await promptPaperFallbackReason(enrolled);
    if (reason == null) return;
    if (!String(reason).trim()) { toast('A paper-fallback reason is required.', 'error'); return; }
    const files = await pickFile('image/*,application/pdf', false);
    if (!files.length) return;
    await handleUploadFiles(files, {
      source: 'field_photo',
      supplier_verified: false,
      paper_fallback: true,
      paper_fallback_reason: String(reason).trim()
    });
  }

  async function handleUploadFiles(files, opts) {
    const file = files[0];
    if (!file) return;
    const name = (file.name || '').toLowerCase();
    if (name.endsWith('.csv') || file.type === 'text/csv' || name.endsWith('.json') || file.type === 'application/json') {
      const text = await file.text();
      showCsvPreview(text, file.name);
      return;
    }
    if (file.size > 8 * 1024 * 1024 && (file.type === 'application/pdf' || name.endsWith('.pdf'))) {
      toast('File is over 8 MB.', 'error');
      return;
    }
    toast('Reading ticket…', 'info');
    try {
      let parsed;
      if (file.type === 'application/pdf' || name.endsWith('.pdf')) {
        const data = await fileToBase64(file);
        parsed = await callTicketAi({ document: { data: data, media_type: 'application/pdf' } });
      } else {
        const image = await compressImage(file, 2400);
        parsed = await callTicketAi({ image: { data: image.data, media_type: image.mediaType } });
      }
      const ticket = CT.normalizeRead(parsed);
      if (opts && opts.paper_fallback) ticket.paper_fallback = true;
      if (opts && opts.paper_fallback_reason) ticket.paper_fallback_reason = opts.paper_fallback_reason;
      openReview(ticket, {
        file: file,
        source: (opts && opts.source) || 'ai_upload',
        supplier_verified: opts && opts.supplier_verified,
        paper_fallback: opts && opts.paper_fallback,
        paper_fallback_reason: opts && opts.paper_fallback_reason
      });
    } catch (e) {
      toast(rpcMessage(e), 'error');
    }
  }

  function showCsvPreview(text, filename) {
    const parsed = CT.importTickets ? CT.importTickets(text, filename) : (function () {
      const rows = CT.parseCsv(text);
      if (!rows.length) return [];
      return CT.rowsToTickets(rows.slice(1), CT.guessColumns(rows[0]));
    })();
    if (!parsed.length) { toast('That file has no tickets.', 'error'); return; }
    csvState = { mapping: {}, rows: parsed };
    const root = document.getElementById('ltTicketsRoot') || document.getElementById('csub-tickets');
    if (!root) return;
    const extra = document.getElementById('ltCsvPreview') || document.createElement('div');
    extra.id = 'ltCsvPreview';
    extra.innerHTML = '<div class="card" style="margin-top:12px;"><div class="mix-phone-title">CSV preview</div>' +
      '<p class="mix-phone-count">Confirm issues each good row. Rows with problems are skipped.</p>' +
      parsed.map(function (row, i) {
        return '<div class="lt-ticket-card"><div><strong>Row ' + (i + 1) + '</strong> · ' +
          esc(row.ticket.ticket_no || '(no ticket no.)') + ' · ' + esc((CT.qtyValue && CT.qtyValue(row.ticket)) || row.ticket.quantity_cy || '') + ' ' + esc((CT.qtyLabel && CT.qtyLabel(row.ticket)) || 'cy') + '</div>' +
          (row.problems.length ? '<div class="lt-flag lt-flag-warn">' + esc(row.problems.join('; ')) + '</div>' : '<div class="lt-flag lt-flag-info">Ready</div>') +
          '</div>';
      }).join('') +
      '<div class="btn-row"><button type="button" class="btn btn-primary" id="ltCsvConfirm">Confirm good rows</button>' +
      '<button type="button" class="btn btn-ghost" id="ltCsvCancel">Cancel</button></div></div>';
    root.appendChild(extra);
    document.getElementById('ltCsvConfirm').onclick = confirmCsv;
    document.getElementById('ltCsvCancel').onclick = function () {
      extra.remove();
      csvState = null;
    };
  }

  async function confirmCsv() {
    if (!csvState) return;
    const good = csvState.rows.filter(function (r) { return !r.problems.length; });
    if (!good.length) { toast('No rows are ready to issue.', 'error'); return; }
    let ok = 0, blocked = 0, fail = 0;
    for (let i = 0; i < good.length; i++) {
      try {
        const row = await issueTicket(good[i].ticket, { source: 'csv' });
        if (row && row.status === 'blocked') blocked += 1;
        else ok += 1;
      } catch (e) {
        fail += 1;
        toast(rpcMessage(e), 'error');
      }
    }
    csvState = null;
    const preview = document.getElementById('ltCsvPreview');
    if (preview) preview.remove();
    toast('Issued ' + ok + (blocked ? (', blocked ' + blocked) : '') + (fail ? (', failed ' + fail) : ''), fail ? 'error' : 'success');
    renderSupplierTickets();
  }

  async function uploadOriginal(file, ticketId) {
    const client = database();
    if (!client || !file || !client.storage) return { path: '', sha: '' };
    const buf = await file.arrayBuffer();
    const sha = await sha256Hex(buf);
    const owner = fieldPhotoMode ? 'field-photo' : (ownerId() || 'field-photo');
    const safeName = String(file.name || 'ticket.bin').replace(/[^a-zA-Z0-9._-]+/g, '_');
    const path = owner + '/' + ticketId + '/' + safeName;
    const { error } = await client.storage.from('concrete-tickets').upload(path, file, { upsert: false, contentType: file.type || undefined });
    if (error) throw error;
    return { path: path, sha: sha };
  }

  async function issueTicket(ticket, meta) {
    const ticketKind = String((ticket && ticket.material_kind) || 'concrete').trim().toLowerCase();
    if (['aggregate', 'agg', 'stone', 'gravel', 'unsupported', 'aggregates', 'sand'].indexOf(ticketKind) >= 0) {
      throw new Error('E-tickets support only Concrete and Hot Mix.');
    }
    const client = database();
    if (!client) throw new Error('Connect to the lab database first.');
    const id = (CT.newId && CT.newId()) || (crypto.randomUUID && crypto.randomUUID());
    let path = '', sha = '';
    if (meta && meta.file) {
      try {
        const up = await uploadOriginal(meta.file, id);
        path = up.path;
        sha = up.sha;
      } catch (e) {
        if (!isNetworkErr(e)) throw e;
      }
    }
    const tz = (currentRulesCache && currentRulesCache.default_timezone) || 'America/New_York';
    const payload = {
      id: id,
      ticket_no: ticket.ticket_no,
      ticket_date: ticket.ticket_date,
      batch_time: ticket.batch_time,
      batch_at: CT.batchAt(ticket.ticket_date, ticket.batch_time, tz),
      truck_no: ticket.truck_no,
      driver_name: ticket.driver_name,
      load_no: ticket.load_no,
      quantity_cy: ticket.quantity_cy,
      job_text: ticket.job_text,
      delivery_location_text: ticket.delivery_location_text,
      mix_name_raw: ticket.mix_name,
      mix_name: ticket.mix_name,
      concrete_class_raw: ticket.concrete_class,
      material_type: ticket.material_type || ticket.concrete_class,
      material_kind: ticket.material_kind || 'concrete',
      contract: ticket.contract,
      contract_name: ticket.contract_name,
      contractor_name: ticket.contractor_name,
      job_location: ticket.job_location,
      item_no: ticket.item_no,
      weighmaster_name: ticket.weighmaster_name,
      weighmaster_id: ticket.weighmaster_id,
      hauler_name: ticket.hauler_name,
      usdot_no: ticket.usdot_no,
      legal_gvw: ticket.legal_gvw,
      gross_wt: ticket.gross_wt,
      net_wt: ticket.net_wt,
      tare_wt: ticket.tare_wt,
      daily_running_total: ticket.daily_running_total,
      waste_qty: ticket.waste_qty,
      is_calibration: !!ticket.is_calibration || !!(document.getElementById('lt_is_cal') && document.getElementById('lt_is_cal').checked),
      paper_fallback: (meta && meta.source === 'field_photo') || !!ticket.paper_fallback,
      paper_fallback_reason: ticket.paper_fallback_reason,
      pay_items: ticket.pay_items,
      slump_ordered_in: ticket.slump_ordered_in,
      revolutions: ticket.revolutions,
      water_batched_gal: ticket.water_batched_gal,
      water_withheld_gal: ticket.water_withheld_gal,
      air_pct: ticket.air_pct,
      truck_marked: ticket.truck_marked !== false,
      batch_weights: ticket.batch_weights,
      source: (meta && meta.source) || 'manual',
      source_file_path: path,
      source_file_sha256: sha,
      read_raw: ticket,
      supplier_verified: meta && meta.supplier_verified === false ? false : true,
      owner_id: isSupplier() ? ownerId() : (meta && meta.owner_id) || '',
      supplier_name: ticket.supplier_name || (isSupplier() ? supplierCompanyDisplayName() : ''),
      plant: ticket.plant || '',
      device_at: new Date().toISOString()
    };
    const { data, error } = await client.rpc('ticket_issue', {
      p_payload: payload,
      p_client_op_id: CT.newId()
    });
    if (error) throw error;
    return data;
  }

  async function confirmRead() {
    if (!reviewState) return;
    const ticket = readReview();
    const qtyOk = ticket.quantity_cy || ticket.net_wt;
    if (!ticket.ticket_no || !qtyOk) {
      toast('Ticket number and quantity (cy or net tons) are required.', 'error');
      return;
    }
    const btn = document.getElementById('ltConfirmBtn');
    if (btn) btn.disabled = true;
    try {
      const row = await issueTicket(ticket, reviewState.meta);
      closeReview();
      if (row && row.status === 'blocked') {
        const why = ((row.flags || []).map(function (f) { return f.message; }).filter(Boolean).join(' ')) || 'This ticket is blocked.';
        toast(why, 'error');
      } else {
        toast('Ticket issued.', 'success');
      }
      if (isSupplier()) renderSupplierTickets();
      else renderLoads();
      if (row && row.qr_token) showQr(row);
    } catch (e) {
      toast(rpcMessage(e), 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function ticketCard(row, opts) {
    const flags = flagsHtml(row.flags);
    const queued = opts && opts.queued;
    return '<div class="lt-ticket-card" data-ticket-id="' + esc(row.id) + '">' +
      '<div class="lt-ticket-head"><span class="lt-ticket-no">' + esc(row.ticket_no || '') + '</span>' +
      '<span class="lt-ticket-status">' + esc(statusLabel(row.status)) + '</span></div>' +
      '<div class="lt-ticket-meta">' + esc([
        row.material_kind && row.material_kind !== 'concrete' ? (row.material_kind === 'asphalt' ? 'Hot Mix' : 'Unsupported material') : '',
        row.truck_no && ('Truck ' + row.truck_no),
        (function () {
          const q = CT && CT.qtyValue ? CT.qtyValue(row) : row.quantity_cy;
          const u = CT && CT.qtyLabel ? CT.qtyLabel(row) : 'cy';
          return q ? (q + ' ' + u) : '';
        })(),
        row.mix_name_raw || row.material_type,
        row.item_no && ('Item ' + row.item_no),
        row.ticket_date
      ].filter(Boolean).join(' · ')) + '</div>' +
      (row.paper_fallback || row.source === 'field_photo' ? '<div class="lt-flag lt-flag-warn">Paper / photo fallback' + (row.paper_fallback_reason ? ' — ' + esc(row.paper_fallback_reason) : '') + '</div>' : '') +
      (row.package_id ? '<div class="lt-flag lt-flag-info">In a ticket package</div>' : '') +
      (function () {
        const items = Array.isArray(row.pay_items) ? row.pay_items : [];
        if (!items.length) return '';
        return '<div class="lt-ticket-meta">Pay vs Source: ' + esc(items.map(function (p) {
          return (p.item_no || '') + ' ' + (p.designation === 'source' ? 'Source' : 'Pay') + (p.quantity ? ' ' + p.quantity : '');
        }).join(' · ')) + '</div>';
      })() +
      (queued ? '<div class="lt-flag lt-flag-warn">Saved on this device, not yet recorded</div>' : '') +
      flags +
      (row.decision_reason_code || row.decision_note
        ? '<div class="lt-ticket-meta">' + esc([row.decision_reason_code, row.decision_note].filter(Boolean).join(' — ')) + '</div>'
        : '') +
      '<div class="lt-actions">' +
        (opts && opts.staff
          ? '<button type="button" class="btn btn-primary" data-lt-open="' + esc(row.id) + '">Open</button>'
          : '') +
        (row.status === 'issued' || row.status === 'blocked' || row.status === 'received' || row.status === 'accepted'
          ? '<button type="button" class="btn btn-ghost" data-lt-qr="' + esc(row.id) + '">QR / print</button>'
          : '') +
        ((row.status === 'issued' || row.status === 'draft' || row.status === 'blocked') && isSupplier()
          ? '<button type="button" class="btn btn-ghost" data-lt-void="' + esc(row.id) + '">Void</button>'
          : '') +
        (row.status === 'blocked' && isSupplier()
          ? '<button type="button" class="btn btn-ghost" data-lt-recheck="' + esc(row.id) + '">Re-check mix</button>'
          : '') +
      '</div></div>';
  }

  function defaultDigitalTicket() {
    const t = CT.emptyTicket();
    t.ticket_date = todayIso();
    t.material_kind = 'concrete';
    t.truck_marked = true;
    if (isSupplier()) {
      t.supplier_name = supplierCompanyDisplayName() || t.supplier_name;
      t.plant = supplierPlantDisplayName() || t.plant;
    }
    t.source = 'manual';
    return t;
  }

  function fieldControl(field, ticket) {
    const key = field.key;
    const val = ticket[key];
    const id = 'lt_df_' + key;
    if (field.type === 'kind') {
      const kind = ticket.material_kind || 'concrete';
      return '<div class="form-group span2"><label for="' + id + '">' + esc(field.label) + '</label>' +
        '<select id="' + id + '" data-lt-df="' + key + '">' +
        (kind !== 'concrete' && kind !== 'asphalt' ? '<option value="unsupported" selected disabled hidden>Choose a material…</option>' : '') +
        ['concrete', 'asphalt'].map(function (k) {
          const label = k === 'concrete' ? 'Concrete' : 'Hot Mix';
          return '<option value="' + k + '"' + (kind === k ? ' selected' : '') + '>' + label + '</option>';
        }).join('') + '</select></div>';
    }
    if (field.type === 'checkbox') {
      const on = val !== false && val !== 'false' && val !== '';
      return '<div class="form-group span2"><label><input type="checkbox" id="' + id + '" data-lt-df="' + key + '"' +
        (key === 'is_calibration' ? (val ? ' checked' : '') : (on ? ' checked' : '')) + '> ' +
        esc(field.label) + '</label></div>';
    }
    if (field.type === 'batch_weights') {
      const bw = ticket.batch_weights || {};
      const rows = [
        ['cement_lb', 'Cement lb'],
        ['scm_lb', 'SCM lb'],
        ['water_lb', 'Water lb'],
        ['fine_agg_lb', 'Fine agg lb'],
        ['coarse_agg_lb', 'Coarse agg lb']
      ];
      return '<div class="form-group span2"><span class="lt-digital-sec-title" style="margin-bottom:8px;display:block;">' +
        esc(field.label) + '</span><div class="form-grid">' +
        rows.map(function (pair) {
          return '<div class="form-group"><label>' + esc(pair[1]) + '</label>' +
            '<input type="text" inputmode="decimal" data-lt-df-bw="' + pair[0] + '" value="' + esc(bw[pair[0]] || '') + '"></div>';
        }).join('') + '</div></div>';
    }
    const type = field.type === 'date' ? 'date' : (field.type === 'time' ? 'time' : 'text');
    const inputMode = /_wt$|_gvw$|quantity_cy|load_no|daily_running|slump|air_pct|revolutions|water_/.test(key)
      ? ' inputmode="decimal"' : '';
    const opts = (digitalSuggestions && digitalSuggestions[key]) || [];
    const listId = opts.length && type === 'text' ? 'lt_df_list_' + key : '';
    const listAttr = listId ? ' list="' + listId + '" autocomplete="off"' : '';
    const listHtml = listId
      ? '<datalist id="' + listId + '">' + opts.map(function (v) {
        return '<option value="' + esc(v) + '"></option>';
      }).join('') + '</datalist>'
      : '';
    return '<div class="form-group"><label for="' + id + '">' + esc(field.label) + '</label>' +
      '<input type="' + type + '" id="' + id + '" data-lt-df="' + key + '"' + inputMode + listAttr +
      ' value="' + esc(val == null ? '' : val) + '">' + listHtml + '</div>';
  }

  function paintDigitalForm(ticket) {
    const host = document.getElementById('ltDigitalForm');
    if (!host || !CT.digitalFormSections) return;
    const t = ticket || readDigitalForm() || defaultDigitalTicket();
    const missing = CT.missingRequiredFields(t) || [];
    const missHtml = missing.length
      ? '<div class="lt-flag lt-flag-warn" id="ltDigitalMissing">Missing required data: ' + esc(missing.join(', ')) +
        '. You can still issue. The spec treats loads missing required data as rejectable.</div>'
      : '<div id="ltDigitalMissing" hidden></div>';
    host.innerHTML = missHtml + CT.digitalFormSections(t).map(function (sec) {
      return '<div class="lt-digital-sec" data-lt-sec="' + esc(sec.id) + '">' +
        '<div class="lt-digital-sec-title">' + esc(sec.title) + '</div>' +
        '<div class="form-grid">' +
        sec.fields.map(function (f) { return fieldControl(f, t); }).join('') +
        '</div></div>';
    }).join('');
    const kindEl = host.querySelector('[data-lt-df="material_kind"]');
    if (kindEl) {
      kindEl.onchange = function () {
        const next = readDigitalForm();
        next.material_kind = kindEl.value;
        paintDigitalForm(CT.normalizeRead(next));
      };
    }
    host.querySelectorAll('[data-lt-df]').forEach(function (el) {
      if (el === kindEl) return;
      el.addEventListener('change', refreshDigitalMissing);
      el.addEventListener('input', refreshDigitalMissing);
    });
    const contractEl = host.querySelector('[data-lt-df="contract"]');
    if (contractEl) contractEl.addEventListener('change', function () { fillDigitalContractFromProject(contractEl.value); });
  }

  // Contract autofill on the supplier e-ticket: same project lookup as the other forms.
  // Contract name comes from the project's road / contract name, plus contractor.
  // Only blank fields are filled, so a supplier's own entry is kept.
  let digitalProjects = null;
  let digitalPriorTickets = [];
  async function digitalProjectRows() {
    if (typeof allProjects !== 'undefined' && Array.isArray(allProjects) && allProjects.length) return allProjects;
    if (digitalProjects) return digitalProjects;
    const client = database();
    if (!client) return [];
    try {
      const res = await client.from('projects').select('contract,road,contractor,fa_project,deleted_at');
      if (!res || res.error) return [];
      digitalProjects = (res.data || []).filter(function (p) { return !p.deleted_at; });
      return digitalProjects;
    } catch (e) { return []; }
  }
  async function fillDigitalContractFromProject(contract) {
    const host = document.getElementById('ltDigitalForm');
    if (!host || !String(contract || '').trim()) return;
    const rows = await digitalProjectRows();
    const proj = typeof labtrakFindProjectByContract === 'function'
      ? labtrakFindProjectByContract(contract, rows || [])
      : (rows || []).find(function (p) { return p && String(p.contract || '').trim().toLowerCase() === String(contract).trim().toLowerCase(); });
    let name = proj && proj.road;
    let contractor = proj && proj.contractor;
    if (!proj) {
      // Suppliers cannot read Projects, so use this supplier's earlier ticket for the same contract.
      const want = String(contract).trim().toLowerCase();
      const prior = (digitalPriorTickets || []).find(function (r) {
        return r && String(r.contract || '').trim().toLowerCase() === want && (r.contract_name || r.contractor_name);
      });
      if (!prior) return;
      name = prior.contract_name;
      contractor = prior.contractor_name;
    }
    const fill = function (key, val) {
      const el = host.querySelector('[data-lt-df="' + key + '"]');
      if (el && !String(el.value || '').trim() && val) el.value = val;
    };
    fill('contract_name', name);
    fill('contractor_name', contractor);
    refreshDigitalMissing();
  }

  function refreshDigitalMissing() {
    const box = document.getElementById('ltDigitalMissing');
    if (!box || !CT.missingRequiredFields) return;
    const t = readDigitalForm();
    const missing = CT.missingRequiredFields(t) || [];
    if (!missing.length) {
      box.hidden = true;
      box.textContent = '';
      return;
    }
    box.hidden = false;
    box.className = 'lt-flag lt-flag-warn';
    box.textContent = 'Missing required data: ' + missing.join(', ') +
      '. You can still issue. The spec treats loads missing required data as rejectable.';
  }

  function readDigitalForm() {
    const host = document.getElementById('ltDigitalForm');
    const ticket = CT.emptyTicket();
    if (!host) return ticket;
    host.querySelectorAll('[data-lt-df]').forEach(function (el) {
      const key = el.getAttribute('data-lt-df');
      if (el.type === 'checkbox') ticket[key] = el.checked;
      else ticket[key] = el.value.trim();
    });
    ticket.batch_weights = ticket.batch_weights || {};
    host.querySelectorAll('[data-lt-df-bw]').forEach(function (el) {
      ticket.batch_weights[el.getAttribute('data-lt-df-bw')] = el.value.trim();
    });
    if (!ticket.job_location && ticket.delivery_location_text) ticket.job_location = ticket.delivery_location_text;
    if (!ticket.delivery_location_text && ticket.job_location) ticket.delivery_location_text = ticket.job_location;
    if (!ticket.job_text && ticket.contract_name) ticket.job_text = ticket.contract_name;
    return CT.normalizeRead(ticket);
  }

  async function issueFromDigitalForm() {
    const ticket = readDigitalForm();
    const concrete = CT.isConcreteKind(ticket);
    const qtyOk = concrete ? ticket.quantity_cy : (ticket.net_wt || ticket.quantity_cy);
    if (!ticket.ticket_no || !qtyOk) {
      toast('Ticket number and quantity (cy or net tons) are required.', 'error');
      return;
    }
    const btn = document.getElementById('ltIssueDigitalBtn');
    if (btn) btn.disabled = true;
    try {
      const row = await issueTicket(ticket, { source: 'manual' });
      if (row && row.status === 'blocked') {
        const why = ((row.flags || []).map(function (f) { return f.message; }).filter(Boolean).join(' ')) || 'This ticket is blocked.';
        toast(why, 'error');
        await renderSupplierTickets(true);
      } else {
        toast('Ticket issued.', 'success');
        await renderSupplierTickets(false);
        if (row && row.qr_token) showQr(row);
      }
    } catch (e) {
      toast(rpcMessage(e), 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function loadDigitalSuggestions() {
    digitalSuggestions = {};
    const client = database();
    if (!client || sourceUnreachable() || !CT.collectFormMemory) return [];
    try {
      const fetched = await Promise.all([
        pageRows(function () {
          return client.from('concrete_tickets_supplier').select('*').order('created_at', { ascending: false });
        }),
        pageRows(function () {
          return client.from('mix_designs').select('id,name,status,concrete_class,plant,owner_id').order('name', { ascending: true });
        })
      ]);
      const rows = fetched[0] || [];
      const myOwner = ownerId();
      const rawMixes = (fetched[1] || []).slice();
      if (typeof mixDesigns === 'function') {
        mixDesigns().forEach(function (d) {
          if (d && d.status === 'approved' && (typeof mixDesignVisible !== 'function' || mixDesignVisible(d))) {
            rawMixes.push({ id: d.id, name: d.name, status: 'approved', owner_id: d.ownerId || '' });
          }
        });
      }
      const otherPlantKeys = {};
      if (typeof readSupplierProfileMap === 'function') {
        const pm = readSupplierProfileMap() || {};
        Object.keys(pm).forEach(function (k) { if (k && k !== myOwner) otherPlantKeys[k] = true; });
      }
      const mixes = isSupplier() && myOwner
        ? rawMixes.filter(function (m) {
            const oid = String((m && m.owner_id) || '').trim();
            if (!oid || oid === myOwner) return true;
            if (otherPlantKeys[oid] || /^sup_/i.test(oid)) return false;
            return true;
          })
        : rawMixes;
      digitalPriorTickets = rows || [];
      digitalSuggestions = CT.digitalFormSuggestions(CT.collectFormMemory(rows), CT.approvedMixNames(mixes));
      return rows;
    } catch (e) {
      digitalSuggestions = {};
      return [];
    }
  }

  async function renderSupplierTickets(keepForm) {
    const root = document.getElementById('ltTicketsRoot');
    if (!root) return;
    ensureModals();
    const keep = keepForm ? readDigitalForm() : defaultDigitalTicket();
    const client = database();
    let rows = [];
    let listNote = '';
    if (!client) {
      listNote = 'Connect to the lab database to see tickets.';
    } else if (sourceUnreachable()) {
      listNote = 'The lab database is unreachable. This list is not loaded from a device copy.';
    } else {
      try {
        rows = await loadDigitalSuggestions();
      } catch (e) {
        listNote = rpcMessage(e);
      }
    }
    root.innerHTML =
      '<div class="mix-phone-head"><div><div class="mix-phone-title">Tickets</div>' +
      '<div class="mix-phone-count">Fill this digital ticket and issue it. Photo, PDF, CSV, or JSON upload is a fallback. Hot Mix uses tons. Dropdowns remember this supplier\'s prior tickets. Mix Design ID lists approved mixes; you can still type a new value.</div></div></div>' +
      '<div id="ltQueueBanner" class="lt-flag lt-flag-warn" hidden></div>' +
      '<div class="lt-digital-form" id="ltDigitalForm"></div>' +
      '<div class="btn-row lt-stack">' +
        '<button type="button" class="btn btn-primary" id="ltIssueDigitalBtn">Issue e-ticket</button>' +
      '</div>' +
      '<div class="lt-fallback">' +
        '<p class="mix-phone-count">Fallback only. A photo of a paper ticket is not an electronic ticket.</p>' +
        '<div class="btn-row lt-stack">' +
          '<button type="button" class="btn btn-ghost" id="ltUploadBtn">Upload photo / PDF / CSV / JSON</button>' +
          '<button type="button" class="btn btn-ghost" id="ltExportBtn">Export JSON / CSV</button>' +
        '</div>' +
      '</div>' +
      '<div id="ltTicketList"></div>';
    paintDigitalForm(keep);
    document.getElementById('ltIssueDigitalBtn').onclick = function () { issueFromDigitalForm(); };
    document.getElementById('ltUploadBtn').onclick = openUpload;
    document.getElementById('ltExportBtn').onclick = function () { exportVisibleTickets('supplier'); };
    paintQueueBanner();
    const list = document.getElementById('ltTicketList');
    if (listNote) {
      list.innerHTML = '<p class="mix-phone-count">' + esc(listNote) + '</p>';
      return;
    }
    if (!rows.length) {
      list.innerHTML = '<p class="mix-phone-count">No tickets yet.</p>';
      return;
    }
    list.innerHTML = rows.map(function (row) { return ticketCard(row, { staff: false }); }).join('');
    bindTicketButtons(list, rows);
  }

  function bindTicketButtons(list, rows) {
    const byId = {};
    (rows || []).forEach(function (r) { byId[r.id] = r; });
    list.querySelectorAll('[data-lt-open]').forEach(function (btn) {
      btn.onclick = function () { openTicket(byId[btn.getAttribute('data-lt-open')] || btn.getAttribute('data-lt-open')); };
    });
    list.querySelectorAll('[data-lt-qr]').forEach(function (btn) {
      btn.onclick = function () { showQr(byId[btn.getAttribute('data-lt-qr')]); };
    });
    list.querySelectorAll('[data-lt-void]').forEach(function (btn) {
      btn.onclick = function () { voidTicket(btn.getAttribute('data-lt-void')); };
    });
    list.querySelectorAll('[data-lt-recheck]').forEach(function (btn) {
      btn.onclick = function () { recheckTicket(btn.getAttribute('data-lt-recheck')); };
    });
  }

  function showQr(row) {
    if (!row) return;
    ensureModals();
    const modal = document.getElementById('ltQrModal');
    const card = document.getElementById('ltQrCard');
    const href = CT.buildTicketUrl(window.location.href, row.qr_token);
    card.innerHTML = '<h2>Ticket ' + esc(row.ticket_no || '') + '</h2>' +
      '<div id="ltQrBox" class="lt-qr-box"></div>' +
      '<p class="mix-phone-count">' + esc(href) + '</p>' +
      '<div class="btn-row"><button type="button" class="btn btn-primary" id="ltQrPrint">Print</button>' +
      '<button type="button" class="btn btn-ghost" id="ltQrClose">Close</button></div>';
    modal.hidden = false;
    try {
      if (typeof QRCode === 'function') {
        new QRCode(document.getElementById('ltQrBox'), {
          text: href, width: 200, height: 200,
          colorDark: '#1a2535', colorLight: '#ffffff',
          correctLevel: QRCode.CorrectLevel.M
        });
      }
    } catch (e) {}
    document.getElementById('ltQrClose').onclick = function () { modal.hidden = true; };
    document.getElementById('ltQrPrint').onclick = function () { printTicketQr(row, href); };
  }

  async function recheckTicket(id) {
    const client = database();
    if (!client) return;
    try {
      const { data: row, error: readErr } = await client.from('concrete_tickets_supplier').select('*').eq('id', id).maybeSingle();
      if (readErr) throw readErr;
      if (!row) { toast('Ticket not found.', 'error'); return; }
      const { data, error } = await client.rpc('ticket_issue', {
        p_payload: {
          id: row.id,
          ticket_no: row.ticket_no,
          ticket_date: row.ticket_date,
          batch_at: row.batch_at,
          truck_no: row.truck_no,
          quantity_cy: row.quantity_cy,
          material_kind: row.material_kind || 'concrete',
          weight_unit: row.weight_unit || '',
          net_wt: row.net_wt,
          gross_wt: row.gross_wt,
          tare_wt: row.tare_wt,
          material_type: row.material_type,
          item_no: row.item_no,
          contract: row.contract,
          contract_name: row.contract_name,
          contractor_name: row.contractor_name,
          job_location: row.job_location,
          weighmaster_name: row.weighmaster_name,
          weighmaster_id: row.weighmaster_id,
          load_no: row.load_no,
          supplier_name: row.supplier_name,
          plant: row.plant,
          mix_design_id: row.mix_design_id,
          mix_name_raw: row.mix_name_raw,
          concrete_class_raw: row.concrete_class_raw,
          batch_weights: row.batch_weights,
          water_batched_gal: row.water_batched_gal,
          water_withheld_gal: row.water_withheld_gal,
          source: row.source,
          recheck: true
        },
        p_client_op_id: CT.newId()
      });
      if (error) throw error;
      if (data && data.status === 'issued') toast('Ticket issued after mix re-check.', 'success');
      else toast(((data && data.flags) || []).map(function (f) { return f.message; }).filter(Boolean).join(' ') || 'Still blocked.', 'error');
      renderSupplierTickets();
    } catch (e) {
      toast(rpcMessage(e), 'error');
    }
  }

  async function voidTicket(id) {
    const reason = window.prompt('Why void this ticket?');
    if (reason == null) return;
    if (!String(reason).trim()) { toast('A void reason is required.', 'error'); return; }
    const client = database();
    if (!client) return;
    try {
      const { error } = await client.rpc('ticket_void', {
        p_ticket_id: id,
        p_reason: String(reason).trim(),
        p_client_op_id: CT.newId()
      });
      if (error) throw error;
      toast('Ticket voided.', 'success');
      renderSupplierTickets();
    } catch (e) {
      toast(rpcMessage(e), 'error');
    }
  }

  let _activeTicketsAt = 0;
  let _activeTicketsRows = null;
  let _activeTicketsInFlight = null;

  async function fetchActiveTickets() {
    if (_activeTicketsInFlight) return _activeTicketsInFlight;
    if (_activeTicketsRows && (Date.now() - _activeTicketsAt) < 3000) return _activeTicketsRows;
    const client = database();
    if (!client) return _activeTicketsRows || [];
    _activeTicketsInFlight = (async function () {
      try {
        const rows = await pageRows(function () {
          return client.from('concrete_tickets').select('*').in('status', ['issued', 'received']).order('batch_at', { ascending: false });
        });
        _activeTicketsRows = rows || [];
        _activeTicketsAt = Date.now();
        return _activeTicketsRows;
      } finally {
        _activeTicketsInFlight = null;
      }
    })();
    return _activeTicketsInFlight;
  }

  async function prefetchToday() {
    const client = database();
    if (!client || !online() || sourceUnreachable()) return;
    prefetchLastAt = Date.now();
    try {
      const today = todayIso();
      const rows = await fetchActiveTickets();
      const keep = (rows || []).filter(function (r) {
        const d = String(r.ticket_date || (r.batch_at || '')).slice(0, 10);
        return d === today || r.status === 'issued' || r.status === 'received';
      });
      savePrefetch(keep);
    } catch (e) {}
  }

  // One in-flight render at a time: opening a ticket waits for it so a late re-render
  // (switchView('etickets') also renders) cannot wipe the ticket detail.
  let loadsRenderPromise = null;
  function renderLoads() {
    const p = renderLoadsNow();
    loadsRenderPromise = p;
    const clear = function () { if (loadsRenderPromise === p) loadsRenderPromise = null; };
    p.then(clear, clear);
    return p;
  }

  async function renderLoadsNow() {
    const root = document.getElementById('ltLoadsRoot');
    if (!root) return;
    ensureModals();
    await fetchRules();
    const office = isOfficeLoads();
    root.innerHTML =
      '<div class="mix-phone-head"><div><div class="mix-phone-title">E-Ticketing</div>' +
      '<div class="mix-phone-count">Scan the e-ticket QR. Paper only if you can\'t.</div><div class="mix-phone-count etk-scope">Concrete and Hot Mix loads (SP 763520).</div></div></div>' +
      '<div id="ltQueueBanner" class="lt-flag lt-flag-warn" hidden></div>' +
      '<div class="lt-stack">' +
        '<input type="search" id="ltLoadSearch" class="mix-phone-search" placeholder="Ticket no. or truck no.">' +
        '<div class="btn-row lt-stack">' +
          '<button type="button" class="btn btn-primary" id="ltScanBtn">Scan ticket QR</button>' +
        '</div>' +
        '<button type="button" class="lt-paper-link" id="ltPaperLink">Can\'t scan? Use paper ticket</button>' +
        (office
          ? '<div class="lt-more" id="ltLoadsMore">' +
              '<button type="button" class="btn btn-ghost" id="ltMoreBtn" aria-expanded="false" aria-controls="ltMoreMenu">More</button>' +
              '<div id="ltMoreMenu" class="lt-more-menu" hidden>' +
                '<button type="button" class="btn btn-ghost" id="ltImportBtn">Import JSON / CSV</button>' +
                '<button type="button" class="btn btn-ghost" id="ltPackageBtn">Ticket package</button>' +
                '<button type="button" class="btn btn-ghost" id="ltPaperListBtn">Paper fallbacks</button>' +
                '<button type="button" class="btn btn-ghost" id="ltMissingBtn">Missing tickets</button>' +
                '<button type="button" class="btn btn-ghost" id="ltExportLoadsBtn">Export</button>' +
              '</div>' +
            '</div>'
          : '') +
      '</div>' +
      '<div id="ltPackagePanel" hidden></div>' +
      '<div id="ltMissingPanel" hidden></div>' +
      '<div id="ltLoadList"></div>' +
      '<div id="ltLoadDetail"></div>';
    document.getElementById('ltScanBtn').onclick = scanTicket;
    document.getElementById('ltPaperLink').onclick = photographPaper;
    if (office) {
      document.getElementById('ltMoreBtn').onclick = toggleLoadsMore;
      document.getElementById('ltImportBtn').onclick = openUpload;
      document.getElementById('ltPackageBtn').onclick = showPackagePanel;
      document.getElementById('ltPaperListBtn').onclick = showPaperFallbacks;
      document.getElementById('ltMissingBtn').onclick = showMissingTickets;
      document.getElementById('ltExportLoadsBtn').onclick = function () { exportVisibleTickets('staff'); };
    }
    document.getElementById('ltLoadSearch').oninput = function () { paintLoadList(); };
    paintQueueBanner();
    if (online()) {
      prefetchToday();
      if (prefetchTimer) clearInterval(prefetchTimer);
      // A hidden tab skips the 5-minute prefetch; showing the tab again catches up once.
      prefetchTimer = setInterval(function () {
        if (typeof document !== 'undefined' && document.hidden) return;
        prefetchToday();
      }, PREFETCH_EVERY_MS);
      if (!prefetchWakeBound && typeof document !== 'undefined') {
        prefetchWakeBound = true;
        document.addEventListener('visibilitychange', function () {
          if (document.hidden || !prefetchTimer) return;
          if (Date.now() - prefetchLastAt >= PREFETCH_EVERY_MS) prefetchToday();
        });
      }
      flushQueue();
    }
    await paintLoadList();
  }

  let loadCache = [];

  async function paintLoadList() {
    const list = document.getElementById('ltLoadList');
    if (!list) return;
    const q = String((document.getElementById('ltLoadSearch') || {}).value || '').trim().toLowerCase();
    const client = database();
    const queuedIds = {};
    loadQueue().forEach(function (it) { if (it && it.ticket_id) queuedIds[it.ticket_id] = true; });
    if (!online()) {
      const prefetched = loadPrefetch();
      loadCache = prefetched;
      const filtered = prefetched.filter(function (r) {
        if (!q) return true;
        return String(r.ticket_no || '').toLowerCase().indexOf(q) >= 0 || String(r.truck_no || '').toLowerCase().indexOf(q) >= 0;
      });
      if (!filtered.length) {
        list.innerHTML = '<p class="mix-phone-count">Offline. No saved loads on this device.</p>';
        return;
      }
      list.innerHTML = '<div class="lt-flag lt-flag-info">Offline — showing loads saved on this device.</div>' +
        filtered.map(function (row) { return ticketCard(row, { staff: true, queued: !!queuedIds[row.id] }); }).join('');
      bindTicketButtons(list, filtered);
      return;
    }
    if (sourceUnreachable()) {
      list.innerHTML = '<p class="mix-phone-count">The lab database is unreachable. Today\'s list is not shown from the device copy.</p>';
      return;
    }
    if (!client) {
      list.innerHTML = '<p class="mix-phone-count">Connect to the lab database to see loads.</p>';
      return;
    }
    try {
      const today = todayIso();
      const rows = q
        ? await pageRows(function () {
            return client.from('concrete_tickets').select('*').in('status', ['issued', 'received', 'accepted', 'rejected']).order('batch_at', { ascending: false });
          })
        : await fetchActiveTickets();
      loadCache = rows || [];
      const filtered = loadCache.filter(function (r) {
        const d = String(r.ticket_date || '').slice(0, 10);
        const todayish = !d || d === today || r.status === 'issued' || r.status === 'received';
        if (!todayish && !q) return r.status === 'issued' || r.status === 'received';
        if (!q) return r.status === 'issued' || r.status === 'received';
        return String(r.ticket_no || '').toLowerCase().indexOf(q) >= 0 || String(r.truck_no || '').toLowerCase().indexOf(q) >= 0;
      });
      if (!filtered.length) {
        list.innerHTML = '<p class="mix-phone-count">No matching loads.</p>';
        return;
      }
      list.innerHTML = filtered.map(function (row) { return ticketCard(row, { staff: true, queued: !!queuedIds[row.id] }); }).join('');
      bindTicketButtons(list, filtered);
    } catch (e) {
      if (typeof setLabtrakSourceUnreachable === 'function') setLabtrakSourceUnreachable(rpcMessage(e));
      list.innerHTML = '<p class="mix-phone-count">' + esc(rpcMessage(e)) + '</p>';
    }
  }

  async function scanTicket() {
    ensureModals();
    const modal = document.getElementById('ltScanModal');
    modal.hidden = false;
    try {
      if (ticketScanner) {
        try { await ticketScanner.stop(); } catch (e) {}
        ticketScanner = null;
      }
      ticketScanner = new Html5Qrcode('lt-reader');
      const cfg = typeof labtrakQrScanConfig === 'function' ? labtrakQrScanConfig(true) : { fps: 8 };
      await ticketScanner.start({ facingMode: 'environment' }, cfg, function (text) {
        stopScan();
        const parsed = CT.parseTicketScan(text);
        if (parsed) openFromScan(parsed.token);
        else toast('That code is not a load ticket.', 'error');
      });
    } catch (e) {
      toast('Camera could not start. Search by ticket number instead.', 'error');
    }
  }

  async function stopScan() {
    const modal = document.getElementById('ltScanModal');
    if (modal) modal.hidden = true;
    if (ticketScanner) {
      try { await ticketScanner.stop(); } catch (e) {}
      ticketScanner = null;
    }
  }

  // Staff loads live in the E-Ticketing module (etickets-view), not a Concrete tab.
  function showLoadsView() {
    if (typeof switchView !== 'function') return;
    const active = typeof getActiveViewName === 'function' ? getActiveViewName()
      : (typeof currentView === 'string' ? currentView : '');
    if (active !== 'etickets') switchView('etickets');
  }

  async function openFromScan(token) {
    if (!isStaff()) {
      toast('Sign in as field or lab staff to open a load ticket.', 'error');
      return;
    }
    const client = database();
    if (online() && client && !sourceUnreachable()) {
      try {
        const { data, error } = await client.from('concrete_tickets').select('*').eq('qr_token', token).maybeSingle();
        if (error) throw error;
        if (!data) { toast('That ticket is not on file.', 'error'); return; }
        showLoadsView();
        await openTicket(data);
        return;
      } catch (e) {
        if (!isNetworkErr(e)) { toast(rpcMessage(e), 'error'); return; }
      }
    }
    const cached = loadPrefetch().find(function (t) { return t.qr_token === token; });
    if (cached) {
      showLoadsView();
      await openTicket(cached);
      toast('Opened from the device copy. Not yet the live record.', 'info');
      return;
    }
    toast('No signal, and this ticket is not in the device copy. Write down the ticket number and enter it later.', 'error');
  }

  async function openTicket(rowOrId) {
    let row = rowOrId;
    if (typeof rowOrId === 'string') {
      const client = database();
      if (client && online()) {
        const { data, error } = await client.from('concrete_tickets').select('*').eq('id', rowOrId).maybeSingle();
        if (error) throw error;
        row = data;
      } else {
        row = loadPrefetch().concat(loadCache).find(function (t) { return t.id === rowOrId; });
      }
    }
    if (!row) { toast('Ticket not found.', 'error'); return; }
    currentTicket = row;
    showLoadsView();
    if (loadsRenderPromise) { try { await loadsRenderPromise; } catch (e) {} }
    const detail = document.getElementById('ltLoadDetail');
    if (!detail) {
      await renderLoads();
      return openTicket(row);
    }
    const rules = (await fetchRules()) || row.rules_snapshot || {};
    const preview = CT.previewFlags(row, {
      arrival_at: row.arrival_at,
      discharge_start_at: row.discharge_start_at,
      discharge_end_at: row.discharge_end_at,
      water_added_gal: row.water_added_gal,
      slump_in: row.slump_in,
      air_pct: row.air_pct,
      conc_temp_f: row.conc_temp_f,
      truck_no_observed: row.truck_no_observed
    }, rules, row.mix_snapshot || {});
    const concrete = !CT || CT.isConcreteKind(row);
    const unit = CT && CT.qtyLabel ? CT.qtyLabel(row) : 'cy';
    const pay = Array.isArray(row.pay_items) ? row.pay_items : [];
    while (pay.length < 3) pay.push({ item_no: '', designation: 'pay', quantity: '' });
    const payHtml = pay.slice(0, 3).map(function (p, i) {
      return '<div class="form-grid three"><div class="form-group"><label>Pay item ' + (i + 1) + '</label>' +
        '<input type="text" id="lt_pi_no_' + i + '" value="' + esc(p.item_no || '') + '"></div>' +
        '<div class="form-group"><label>Pay or source</label><select id="lt_pi_des_' + i + '">' +
        '<option value="pay"' + (p.designation !== 'source' ? ' selected' : '') + '>Pay</option>' +
        '<option value="source"' + (p.designation === 'source' ? ' selected' : '') + '>Source</option></select></div>' +
        '<div class="form-group"><label>Quantity</label><input type="number" step="0.01" id="lt_pi_qty_' + i + '" value="' + esc(p.quantity || '') + '"></div></div>';
    }).join('');
    const finalized = row.status === 'accepted' || row.status === 'rejected' || row.status === 'void';
    const hasQueued = loadQueue().some(function (it) { return it && it.ticket_id === row.id; });
    const truckMarkedChecked = !!(row.received_at || row.status !== 'issued') && row.truck_marked !== false;
    detail.innerHTML = '<div class="card lt-receive">' +
      '<div class="mix-phone-title">Ticket ' + esc(row.ticket_no || '') + '</div>' +
      '<div class="lt-ticket-meta">' + esc(statusLabel(row.status)) + ' · ' +
        esc(row.material_kind === 'asphalt' ? 'Hot Mix' : (row.material_kind && row.material_kind !== 'concrete' ? 'Unsupported material' : 'Concrete')) +
        ' · truck ' + esc(row.truck_no || '') + ' · ' + esc((CT.qtyValue && CT.qtyValue(row)) || row.quantity_cy || '') + ' ' + esc(unit) + '</div>' +
      (finalized ? '<div class="lt-flag lt-flag-info">This ticket is ' + esc(statusLabel(row.status).toLowerCase()) + ' and locked.</div>' : '') +
      (hasQueued ? '<div class="lt-flag lt-flag-warn">Offline changes queued on this device — waiting to sync.</div>' : '') +
      '<div id="ltFlagPreview">' + flagsHtml(row.flags && row.flags.length ? row.flags : preview) + '</div>' +
      fieldInput('lt_contract', 'Contract', row.contract) +
      fieldInput('lt_contract_name', 'Contract name', row.contract_name) +
      fieldInput('lt_fa_project', 'F.A. project', row.fa_project) +
      fieldInput('lt_pour_pick', 'Pour', '') +
      '<div class="form-group"><label>New pour location</label><input type="text" id="lt_pour_location" placeholder="If creating a new pour"></div>' +
      fieldInput('lt_arrival', 'Arrival', toLocalInput(row.arrival_at), 'datetime-local') +
      fieldInput('lt_disch_start', 'Discharge start', toLocalInput(row.discharge_start_at), 'datetime-local') +
      fieldInput('lt_disch_end', 'Discharge end', toLocalInput(row.discharge_end_at), 'datetime-local') +
      '<div class="form-group"><label>Truck no. at delivery</label><input type="text" id="lt_truck_obs" value="' + esc(row.truck_no_observed || '') + '" placeholder="' + esc(row.truck_no ? ('Ticket: ' + row.truck_no) : 'Enter observed truck no.') + '"></div>' +
      '<div class="form-group"><label class="lt-check-label"><input type="checkbox" id="lt_truck_marked"' + (truckMarkedChecked ? ' checked' : '') + '><span>Vehicle number is displayed on the truck</span></label></div>' +
      fieldInput('lt_waste', 'Waste (' + unit + ')', row.waste_qty, 'number') +
      fieldInput('lt_delivered', 'Delivered qty (' + unit + ')', row.delivered_qty, 'number') +
      '<div class="manual-section-title">Pay items (up to 3)</div>' + payHtml +
      (concrete
        ? fieldInput('lt_water', 'Water added (gal)', row.water_added_gal, 'number') +
          fieldInput('lt_slump', 'Slump (in)', row.slump_in, 'number') +
          fieldInput('lt_air', 'Air (%)', row.air_pct, 'number') +
          fieldInput('lt_conc_temp', 'Concrete temp (°F)', row.conc_temp_f, 'number') +
          fieldInput('lt_amb_temp', 'Air temp (°F)', row.amb_temp_f, 'number')
        : fieldInput('lt_amb_temp', 'Air temp (°F)', row.amb_temp_f, 'number')) +
      fieldInput('lt_gps', 'GPS', row.gps_coordinates) +
      (!finalized
        ? '<div class="btn-row lt-stack">' +
            '<button type="button" class="btn btn-ghost" id="ltGpsBtn">Capture GPS</button>' +
            '<button type="button" class="btn btn-primary" id="ltSaveReceipt">Save field data</button>' +
          '</div>'
        : '') +
      fieldInput('lt_note', 'Note', row.decision_note) +
      '<div class="form-group"><label>Reject reason</label><select id="lt_reason"></select></div>' +
      '<div class="btn-row lt-stack">' +
        (!finalized
          ? '<button type="button" class="btn btn-primary" id="ltAccept">Accept</button>' +
            '<button type="button" class="btn btn-ghost" id="ltReject">Reject</button>'
          : '') +
        (concrete && (row.status === 'issued' || row.status === 'received' || row.status === 'accepted')
          ? '<button type="button" class="btn btn-ghost" id="ltCast">Cast cylinders from this load</button>'
          : '') +
        ((CT.canReissue && CT.canReissue(row) && !row.package_id)
          ? '<button type="button" class="btn btn-ghost" id="ltReissue">Reissue</button>'
          : '') +
      '</div></div>';
    fillRejectReasons(rules);
    fillPours(row);
    if (finalized) {
      detail.querySelectorAll('input, select, textarea').forEach(function (el) { el.disabled = true; });
    }
    const gpsBtn = document.getElementById('ltGpsBtn');
    if (gpsBtn) gpsBtn.onclick = captureGps;
    const saveBtn = document.getElementById('ltSaveReceipt');
    if (saveBtn) saveBtn.onclick = function () { saveReceipt(); };
    const accBtn = document.getElementById('ltAccept');
    if (accBtn) accBtn.onclick = function () { decide('accepted'); };
    const rejBtn = document.getElementById('ltReject');
    if (rejBtn) rejBtn.onclick = function () { decide('rejected'); };
    const castBtn = document.getElementById('ltCast');
    if (castBtn) castBtn.onclick = function () { castCylinders(); };
    const reissueBtn = document.getElementById('ltReissue');
    if (reissueBtn) reissueBtn.onclick = function () { reissueTicket(); };
    ['lt_disch_end', 'lt_disch_start', 'lt_water', 'lt_slump', 'lt_air', 'lt_conc_temp', 'lt_truck_obs', 'lt_waste'].forEach(function (id) {
      const el = document.getElementById(id);
      if (el) el.addEventListener('input', paintPreview);
    });
  }

  function fieldInput(id, label, value, type) {
    return '<div class="form-group"><label>' + esc(label) + '</label>' +
      '<input type="' + (type || 'text') + '" id="' + id + '" value="' + esc(value == null ? '' : value) + '"></div>';
  }

  function toLocalInput(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const pad = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function fromLocalInput(v) {
    if (!v) return '';
    const d = new Date(v);
    return isNaN(d.getTime()) ? '' : d.toISOString();
  }

  function fillRejectReasons(rules) {
    const sel = document.getElementById('lt_reason');
    if (!sel) return;
    let reasons = rules && rules.reject_reasons;
    if (typeof reasons === 'string') {
      try { reasons = JSON.parse(reasons); } catch (e) { reasons = []; }
    }
    if (!Array.isArray(reasons) || !reasons.length) {
      reasons = ['over_time', 'over_water', 'off_mix', 'slump', 'air', 'temperature', 'wrong_project', 'other'];
    }
    const labels = {
      over_time: 'Over time limit',
      over_water: 'Over water limit',
      off_mix: 'Off mix / unapproved mix',
      slump: 'Slump out of spec',
      air: 'Air content out of spec',
      temperature: 'Temperature out of spec',
      wrong_project: 'Wrong project / contract',
      other: 'Other'
    };
    sel.innerHTML = '<option value="">Reason…</option>' + reasons.map(function (r) {
      const code = String(r || '');
      const text = labels[code] || code.replace(/_/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); });
      return '<option value="' + esc(code) + '">' + esc(text) + '</option>';
    }).join('');
  }

  async function fillPours(row) {
    const selWrap = document.getElementById('lt_pour_pick');
    if (!selWrap) return;
    const client = database();
    const wasDisabled = !!selWrap.disabled;
    selWrap.outerHTML = '<select id="lt_pour_pick"' + (wasDisabled ? ' disabled' : '') + '><option value="">Pick a pour…</option></select>';
    const sel = document.getElementById('lt_pour_pick');
    if (!client) return;
    try {
      const rows = await pageRows(function () {
        return client.from('concrete_pours').select('*').eq('status', 'open').order('pour_date', { ascending: false });
      });
      const wantContract = String((row && row.contract) || '').trim().toLowerCase();
      const matching = (rows || []).filter(function (p) {
        if (!wantContract) return true;
        if (row && row.pour_id && p.id === row.pour_id) return true;
        const pc = String((p && p.contract) || '').trim().toLowerCase();
        return !pc || pc === wantContract;
      });
      sel.innerHTML = '<option value="">Pick a pour…</option>' + matching.map(function (p) {
        return '<option value="' + esc(p.id) + '"' + (row.pour_id === p.id ? ' selected' : '') + '>' +
          esc([p.contract, p.pour_location, p.pour_date].filter(Boolean).join(' · ')) + '</option>';
      }).join('');
    } catch (e) {}
  }

  function captureGps() {
    const el = document.getElementById('lt_gps');
    if (!el) return;
    if (!navigator.geolocation) { toast('GPS is not available on this device.', 'error'); return; }
    navigator.geolocation.getCurrentPosition(function (pos) {
      el.value = pos.coords.latitude.toFixed(6) + ', ' + pos.coords.longitude.toFixed(6);
    }, function () {
      toast('Could not capture GPS.', 'error');
    }, { enableHighAccuracy: true, timeout: 10000 });
  }

  function readPayItems() {
    const items = [];
    for (let i = 0; i < 3; i++) {
      const itemNo = val('lt_pi_no_' + i);
      const qty = val('lt_pi_qty_' + i);
      if (!itemNo && !qty) continue;
      items.push({
        item_no: itemNo,
        designation: val('lt_pi_des_' + i) === 'source' ? 'source' : 'pay',
        quantity: qty
      });
    }
    return items;
  }

  function receiptFields() {
    const marked = document.getElementById('lt_truck_marked');
    return {
      material_kind: (currentTicket && currentTicket.material_kind) || 'concrete',
      weight_unit: (currentTicket && currentTicket.weight_unit) || '',
      contract: val('lt_contract'),
      contract_name: val('lt_contract_name'),
      fa_project: val('lt_fa_project'),
      pour_id: val('lt_pour_pick'),
      pour_location: val('lt_pour_location'),
      pour_date: (currentTicket && currentTicket.ticket_date) || todayIso(),
      arrival_at: fromLocalInput(val('lt_arrival')),
      discharge_start_at: fromLocalInput(val('lt_disch_start')),
      discharge_end_at: fromLocalInput(val('lt_disch_end')),
      water_added_gal: val('lt_water'),
      slump_in: val('lt_slump'),
      air_pct: val('lt_air'),
      conc_temp_f: val('lt_conc_temp'),
      amb_temp_f: val('lt_amb_temp'),
      gps_coordinates: val('lt_gps'),
      truck_no_observed: val('lt_truck_obs'),
      truck_marked: marked ? !!marked.checked : true,
      waste_qty: val('lt_waste'),
      delivered_qty: val('lt_delivered'),
      pay_items: readPayItems(),
      device_at: new Date().toISOString()
    };
  }

  function val(id) {
    const el = document.getElementById(id);
    return el ? el.value.trim() : '';
  }

  function paintPreview() {
    if (!currentTicket) return;
    const rules = currentRulesCache || currentTicket.rules_snapshot || {};
    const flags = CT.previewFlags(currentTicket, receiptFields(), rules, currentTicket.mix_snapshot || {});
    const box = document.getElementById('ltFlagPreview');
    if (box) box.innerHTML = flagsHtml(flags);
  }

  async function saveReceipt() {
    if (!currentTicket) return;
    const fields = receiptFields();
    const client = database();
    const item = CT.queueItem('receive', currentTicket.id, fields, currentTicket.version);
    if (!online() || !client) {
      enqueue(item);
      openTicket(Object.assign({}, currentTicket, fields));
      return;
    }
    try {
      const { data, error } = await client.rpc('ticket_receive', {
        p_ticket_id: currentTicket.id,
        p_fields: fields,
        p_expected_version: currentTicket.version,
        p_client_op_id: item.client_op_id
      });
      if (error) throw error;
      currentTicket = data;
      toast('Field data recorded.', 'success');
      openTicket(data);
    } catch (e) {
      if (isConflictErr(e)) { toast(rpcMessage(e), 'error'); return; }
      if (isNetworkErr(e)) { enqueue(item); return; }
      toast(rpcMessage(e), 'error');
    }
  }

  async function decide(decision) {
    if (!currentTicket) return;
    const note = val('lt_note');
    const reason = val('lt_reason');
    const fields = receiptFields();
    const pour = Object.assign({}, fields, {
      id: val('lt_pour_pick') || fields.pour_id,
      pour_location: val('lt_pour_location'),
      contract: val('lt_contract') || fields.contract,
      fa_project: val('lt_fa_project') || fields.fa_project
    });
    const payload = { decision: decision, reason_code: reason, note: note, pour: pour, fields: fields };
    const item = CT.queueItem('decide', currentTicket.id, payload, currentTicket.version);
    const client = database();
    if (!online() || !client) {
      enqueue(item);
      openTicket(Object.assign({}, currentTicket, fields, { decision_note: note, decision_reason_code: reason }));
      return;
    }
    try {
      const { data, error } = await client.rpc('ticket_decide', {
        p_ticket_id: currentTicket.id,
        p_decision: decision,
        p_reason_code: reason,
        p_note: note,
        p_pour: pour,
        p_expected_version: currentTicket.version,
        p_client_op_id: item.client_op_id
      });
      if (error) throw error;
      currentTicket = data;
      toast(decision === 'accepted' ? 'Load accepted.' : 'Load rejected.', 'success');
      openTicket(data);
    } catch (e) {
      if (isConflictErr(e)) { toast(rpcMessage(e), 'error'); return; }
      if (isNetworkErr(e)) { enqueue(item); return; }
      toast(rpcMessage(e), 'error');
    }
  }

  function castCylinders() {
    if (!currentTicket) return;
    setPendingTicketId(currentTicket.id, currentTicket.ticket_no);
    const t = currentTicket;
    const setVal = function (id, value) {
      const el = document.getElementById(id);
      if (el) el.value = value == null ? '' : String(value);
    };
    // E-Ticketing is its own module now: hop to Concrete, then Intake.
    if (typeof switchView === 'function') switchView('concrete');
    if (typeof switchConcreteTab === 'function') switchConcreteTab('intake');
    setVal('ci_supplier', t.supplier_name);
    setVal('ci_mix_design', t.mix_name_raw || (t.mix_snapshot && t.mix_snapshot.name) || '');
    setVal('ci_mix_pick', t.mix_design_id || '');
    if (t.mix_design_id && typeof applyApprovedMixDesign === 'function') applyApprovedMixDesign(t.mix_design_id);
    setVal('ci_truck_no', t.truck_no);
    setVal('ci_ticket_no', t.ticket_no);
    setVal('ci_contract', t.contract);
    setVal('ci_fa_project', t.fa_project);
    setVal('ci_pour_location', t.delivery_location_text);
    setVal('ci_slump', t.slump_in);
    setVal('ci_air', t.air_pct);
    setVal('ci_conc_temp', t.conc_temp_f);
    setVal('ci_amb_temp', t.amb_temp_f);
    setVal('ci_gps', t.gps_coordinates);
    const when = t.discharge_end_at || t.arrival_at || t.batch_at;
    if (when) {
      const local = toLocalInput(when);
      if (local) {
        setVal('ci_cast_date', local.slice(0, 10));
        setVal('ci_cast_time', local.slice(11, 16));
      }
    }
    toast('Intake filled from this load. Create the set to link it.', 'info');
  }

  async function linkSet(ticketId, setId) {
    if (!ticketId || !setId) return;
    const item = CT.queueItem('link_set', ticketId, { set_id: setId }, null);
    const client = database();
    if (!online() || !client) {
      enqueue(item);
      return;
    }
    try {
      const { error } = await client.rpc('ticket_link_set', {
        p_ticket_id: ticketId,
        p_set_id: setId,
        p_client_op_id: item.client_op_id
      });
      if (error) throw error;
      setPendingTicketId('');
    } catch (e) {
      enqueue(item);
      if (!isNetworkErr(e) && !isFkErr(e)) toast(rpcMessage(e), 'error');
    }
  }

  async function flushQueue() {
    if (queueFlushBusy) return;
    const client = database();
    if (!client || !online()) return;
    const q = loadQueue();
    if (!q.length) return;
    queueFlushBusy = true;
    const processedIds = {};
    q.forEach(function (it) { if (it && it.client_op_id) processedIds[it.client_op_id] = true; });
    const remaining = [];
    try {
      for (let i = 0; i < q.length; i++) {
        const item = q[i];
        if (item.stuck) {
          remaining.push(item);
          continue;
        }
        try {
          let nextVersion = null;
          if (item.op === 'receive') {
            const { data, error } = await client.rpc('ticket_receive', {
              p_ticket_id: item.ticket_id,
              p_fields: Object.assign({}, item.payload, { device_at: item.device_at }),
              p_expected_version: item.expected_version,
              p_client_op_id: item.client_op_id
            });
            if (error) throw error;
            nextVersion = data && data.version;
          } else if (item.op === 'decide') {
            const p = item.payload || {};
            const { data, error } = await client.rpc('ticket_decide', {
              p_ticket_id: item.ticket_id,
              p_decision: p.decision,
              p_reason_code: p.reason_code,
              p_note: p.note,
              p_pour: Object.assign({}, p.fields || {}, p.pour || {}, { device_at: item.device_at }),
              p_expected_version: item.expected_version,
              p_client_op_id: item.client_op_id
            });
            if (error) throw error;
            nextVersion = data && data.version;
          } else if (item.op === 'link_set') {
            const { error } = await client.rpc('ticket_link_set', {
              p_ticket_id: item.ticket_id,
              p_set_id: (item.payload && item.payload.set_id) || '',
              p_client_op_id: item.client_op_id
            });
            if (error) throw error;
          }
          if (nextVersion != null) {
            for (let j = i + 1; j < q.length; j++) {
              if (q[j] && q[j].ticket_id === item.ticket_id) {
                q[j].expected_version = nextVersion;
              }
            }
          }
        } catch (e) {
          if (isConflictErr(e) || isIllegalMoveErr(e)) {
            remaining.push(Object.assign({}, item, { stuck: isConflictErr(e) ? 'conflict' : 'illegal' }));
            toast(rpcMessage(e), 'error');
            continue;
          }
          if (item.op === 'link_set' && isFkErr(e)) {
            remaining.push(item);
            continue;
          }
          if (isNetworkErr(e)) {
            remaining.push(item);
            remaining.push.apply(remaining, q.slice(i + 1));
            break;
          }
          remaining.push(item);
          toast(rpcMessage(e), 'error');
        }
      }
      const latest = loadQueue();
      const addedDuringSync = latest.filter(function (it) {
        return it && it.client_op_id && !processedIds[it.client_op_id];
      });
      saveQueue(remaining.concat(addedDuringSync));
    } finally {
      queueFlushBusy = false;
    }
  }

  async function rulesForm() {
    const host = document.getElementById('ltRulesForm');
    const section = document.getElementById('ticketRulesSection');
    if (!host) return;
    if (section) section.style.display = isAdmin() ? '' : 'none';
    if (!isAdmin()) return;
    await fetchRules();
    const r = currentRulesCache || {};
    host.innerHTML =
      fieldInput('tr_max_min', 'Max minutes batch to discharge', r.max_batch_to_discharge_min, 'number') +
      '<div class="form-group"><label>Time basis</label><select id="tr_time_basis">' +
        '<option value="discharge_end">Discharge end</option>' +
        '<option value="discharge_start">Discharge start</option></select></div>' +
      '<div class="form-group"><label>Water allowance</label><select id="tr_water_mode">' +
        '<option value="ticket_withheld">Ticket withheld</option>' +
        '<option value="gal_per_cy">Gallons per cubic yard</option>' +
        '<option value="gal_total">Total gallons</option></select></div>' +
      fieldInput('tr_gal_cy', 'Gal per cubic yard cap', r.water_allow_gal_per_cy, 'number') +
      fieldInput('tr_gal_total', 'Total gallons cap', r.water_allow_gal_total, 'number') +
      '<div class="form-group"><label>Unapproved mix</label><select id="tr_unapproved">' +
        '<option value="block">Block</option><option value="flag">Flag only</option></select></div>' +
      fieldInput('tr_tz', 'Default time zone', r.default_timezone || 'America/New_York') +
      '<div class="btn-row"><button type="button" class="btn btn-primary" id="trSave">Save ticket rules</button></div>';
    const basis = document.getElementById('tr_time_basis');
    const mode = document.getElementById('tr_water_mode');
    const unapp = document.getElementById('tr_unapproved');
    if (basis) basis.value = r.time_basis || 'discharge_end';
    if (mode) mode.value = r.water_allow_mode || 'ticket_withheld';
    if (unapp) unapp.value = r.unapproved_mix_action || 'block';
    const save = document.getElementById('trSave');
    if (save) save.onclick = saveRules;
  }

  async function saveRules() {
    const client = database();
    if (!client) return;
    const row = {
      scope_type: 'global',
      scope_key: '',
      max_batch_to_discharge_min: val('tr_max_min') === '' ? null : Number(val('tr_max_min')),
      time_basis: val('tr_time_basis') || 'discharge_end',
      water_allow_mode: val('tr_water_mode') || 'ticket_withheld',
      water_allow_gal_per_cy: val('tr_gal_cy') === '' ? null : Number(val('tr_gal_cy')),
      water_allow_gal_total: val('tr_gal_total') === '' ? null : Number(val('tr_gal_total')),
      unapproved_mix_action: val('tr_unapproved') || 'block',
      default_timezone: val('tr_tz') || 'America/New_York'
    };
    const stamped = typeof labtrakStampRow === 'function' ? labtrakStampRow(row, !currentRulesCache) : row;
    if (currentRulesCache && currentRulesCache.id) stamped.id = currentRulesCache.id;
    try {
      const { data, error } = await client.from('concrete_ticket_rules').upsert(stamped).select('*').maybeSingle();
      if (error) throw error;
      currentRulesCache = data || stamped;
      toast('Ticket rules saved.', 'success');
    } catch (e) {
      toast(rpcMessage(e), 'error');
    }
  }

  function downloadText(filename, text, mime) {
    const blob = new Blob([text], { type: mime || 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  async function ticketsForExport(which) {
    const client = database();
    if (!client) return loadCache.slice();
    try {
      if (which === 'supplier') {
        return await pageRows(function () {
          return client.from('concrete_tickets_supplier').select('*').order('created_at', { ascending: false });
        });
      }
      return loadCache.length ? loadCache : await pageRows(function () {
        return client.from('concrete_tickets').select('*').in('status', ['issued', 'received', 'accepted', 'rejected']).order('batch_at', { ascending: false });
      });
    } catch (e) {
      toast(rpcMessage(e), 'error');
      return [];
    }
  }

  async function exportVisibleTickets(which) {
    const rows = await ticketsForExport(which);
    if (!rows.length) { toast('No tickets to export.', 'error'); return; }
    const json = CT.exportTicketsJson(rows);
    downloadText('tickets.json', JSON.stringify(json, null, 2), 'application/json');
    downloadText('tickets.csv', CT.exportTicketsCsv(rows), 'text/csv');
    toast('Exported JSON and CSV. MDMS-1 names are placeholders (SP 763520 keys).', 'info');
  }

  function expectedTicketsMap() {
    const raw = loadJson(scopedStoreKey(EXPECTED_TICKETS_KEY), {});
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  }

  function loadExpectedTicketText(contract, day) {
    const key = CT.expectedTicketListKey ? CT.expectedTicketListKey(contract, day) : (contract + '|' + day);
    return String(expectedTicketsMap()[key] || '');
  }

  function saveExpectedTicketText(contract, day, text) {
    const key = CT.expectedTicketListKey ? CT.expectedTicketListKey(contract, day) : (contract + '|' + day);
    const map = expectedTicketsMap();
    const trimmed = String(text || '');
    if (!trimmed.trim()) delete map[key];
    else map[key] = trimmed;
    saveJson(scopedStoreKey(EXPECTED_TICKETS_KEY), map);
  }

  function showMissingTickets() {
    const panel = document.getElementById('ltMissingPanel');
    if (!panel || !CT.missingTicketRows) return;
    const pkg = document.getElementById('ltPackagePanel');
    if (pkg) { pkg.hidden = true; pkg.innerHTML = ''; }
    const today = todayIso();
    const defaultContract = (loadCache[0] && loadCache[0].contract) || '';
    const saved = loadExpectedTicketText(defaultContract, today);
    panel.hidden = false;
    panel.innerHTML = '<div class="card" style="margin-top:12px;" id="ltMissingCard">' +
      '<div class="mix-phone-title">Missing tickets</div>' +
      '<p class="mix-phone-count">Paste the ticket numbers or truck numbers expected for a pour or a day, one per line. The list is kept on this device per contract and day.</p>' +
      fieldInput('lt_miss_contract', 'Contract', defaultContract) +
      fieldInput('lt_miss_day', 'Day', today, 'date') +
      '<div class="form-group"><label for="lt_miss_expected">Expected ticket or truck numbers</label>' +
        '<textarea id="lt_miss_expected" rows="8" style="width:100%;min-height:8em;font-family:var(--mono);">' +
        esc(saved) + '</textarea></div>' +
      '<div class="btn-row lt-stack">' +
        '<button type="button" class="btn btn-primary" id="ltMissFind">Find missing</button>' +
        '<button type="button" class="btn btn-ghost" id="ltMissClose">Close</button>' +
      '</div>' +
      '<div id="ltMissResults"></div></div>';
    function refreshSaved() {
      saveExpectedTicketText(val('lt_miss_contract'), val('lt_miss_day') || todayIso(),
        (document.getElementById('lt_miss_expected') || {}).value || '');
    }
    document.getElementById('lt_miss_contract').onchange = function () {
      const next = loadExpectedTicketText(val('lt_miss_contract'), val('lt_miss_day') || todayIso());
      const box = document.getElementById('lt_miss_expected');
      if (box) box.value = next;
    };
    document.getElementById('lt_miss_day').onchange = function () {
      const next = loadExpectedTicketText(val('lt_miss_contract'), val('lt_miss_day') || todayIso());
      const box = document.getElementById('lt_miss_expected');
      if (box) box.value = next;
    };
    document.getElementById('ltMissClose').onclick = function () { panel.hidden = true; panel.innerHTML = ''; };
    document.getElementById('ltMissFind').onclick = function () {
      refreshSaved();
      const expected = CT.parseExpectedTicketList
        ? CT.parseExpectedTicketList((document.getElementById('lt_miss_expected') || {}).value || '')
        : [];
      const contract = val('lt_miss_contract');
      const day = val('lt_miss_day') || todayIso();
      const received = (loadCache || []).filter(function (t) {
        if (!t) return false;
        const st = String(t.status || '').toLowerCase();
        if (st !== 'received' && st !== 'accepted' && st !== 'rejected') return false;
        if (contract && String(t.contract || '').trim() !== String(contract).trim()) return false;
        const td = String(t.ticket_date || '').slice(0, 10);
        if (day && td && td !== day) return false;
        return true;
      });
      const missing = CT.missingTicketRows(expected, received);
      const out = document.getElementById('ltMissResults');
      if (!out) return;
      if (!expected.length) {
        out.innerHTML = '<p class="mix-phone-count">Paste at least one expected ticket or truck number.</p>';
        return;
      }
      if (!missing.length) {
        out.innerHTML = '<p class="mix-phone-count">Every expected ticket or truck number is on a received ticket.</p>';
        return;
      }
      out.innerHTML = '<p class="mix-phone-count">' + missing.length + ' missing</p><ul id="ltMissList">' +
        missing.map(function (row) {
          const label = row.ticket_no || row.truck_no || '';
          return '<li class="lt-ticket-meta">' + esc(label) + '</li>';
        }).join('') + '</ul>';
    };
  }

  function toggleLoadsMore() {
    const menu = document.getElementById('ltMoreMenu');
    const btn = document.getElementById('ltMoreBtn');
    if (!menu || !btn) return;
    const open = !!menu.hidden;
    menu.hidden = !open;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function isoDaysAgo(days) {
    const parts = String(todayIso() || '').split('-').map(Number);
    const d = new Date(Date.UTC(parts[0] || 2026, (parts[1] || 1) - 1, parts[2] || 1));
    d.setUTCDate(d.getUTCDate() - days);
    return d.toISOString().slice(0, 10);
  }

  async function showPaperFallbacks() {
    const list = document.getElementById('ltLoadList');
    if (!list) return;
    let rows = loadCache || [];
    const client = database();
    if (client && online() && !sourceUnreachable()) {
      try {
        const since = isoDaysAgo(30);
        const fetched = await pageRows(function () {
          return client.from('concrete_tickets').select('*').gte('ticket_date', since).order('batch_at', { ascending: false });
        });
        if (fetched && fetched.length) rows = fetched;
      } catch (e) {}
    }
    const paper = (CT.paperLoads ? CT.paperLoads(rows) : rows.filter(function (t) {
      return t.paper_fallback || t.source === 'field_photo';
    }));
    const usage = CT.paperUsageBySupplier ? CT.paperUsageBySupplier(paper, Date.now(), 30) : [];
    const usageHtml = usage.length
      ? '<div class="lt-paper-usage"><div class="mix-phone-title">Paper tickets, last 30 days</div><ul id="ltPaperUsageList">' +
        usage.map(function (row) {
          return '<li>' + esc(row.supplier) + ' — ' + row.count + '</li>';
        }).join('') +
        '</ul></div>'
      : '';
    if (!paper.length) {
      list.innerHTML = usageHtml + '<p class="mix-phone-count">No paper / photo fallback loads in today\'s list.</p>';
      return;
    }
    list.innerHTML = usageHtml + '<p class="mix-phone-count">Loads that arrived without an electronic ticket.</p>' +
      paper.map(function (row) { return ticketCard(row, { staff: true }); }).join('');
    bindTicketButtons(list, paper);
  }

  async function showPackagePanel() {
    const panel = document.getElementById('ltPackagePanel');
    if (!panel) return;
    panel.hidden = false;
    const today = todayIso();
    const client = database();
    let acceptedRows = [];
    if (client && !sourceUnreachable()) {
      try {
        acceptedRows = await pageRows(function () {
          return client.from('concrete_tickets').select('*').eq('status', 'accepted').is('package_id', null).order('ticket_date', { ascending: false });
        });
      } catch (e) {
        acceptedRows = [];
      }
    }
    const sourceRows = acceptedRows.length ? acceptedRows : (loadCache || []);
    const candidates = sourceRows.filter(function (t) {
      return CT.canAddToPackage ? CT.canAddToPackage(t) : (!t.package_id && t.status === 'accepted');
    });
    for (let i = candidates.length - 1; i >= 0; i--) {
      if (candidates[i].material_kind && candidates[i].material_kind !== 'concrete' && candidates[i].material_kind !== 'asphalt') candidates.splice(i, 1);
    }
    packageCache = candidates.slice();
    panel.innerHTML = '<div class="card" style="margin-top:12px;"><div class="mix-phone-title">Ticket package</div>' +
      '<p class="mix-phone-count">Only accepted, unpackaged tickets can be packaged. One ticket cannot land in two packages. Does not replace Unifier.</p>' +
      fieldInput('lt_pkg_contract', 'Contract', (candidates[0] && candidates[0].contract) || '') +
      fieldInput('lt_pkg_date', 'Day', today, 'date') +
      '<div class="form-group"><label>Material</label><select id="lt_pkg_kind">' +
        '<option value="">All</option><option value="concrete">Concrete</option>' +
        '<option value="asphalt">Hot Mix</option></select></div>' +
      '<div id="ltPkgList">' +
        (candidates.length
          ? candidates.map(function (t) {
              return '<label class="lt-ticket-card" style="display:block;"><input type="checkbox" data-pkg-id="' + esc(t.id) + '" checked> ' +
                esc(t.ticket_no) + ' · ' + esc((CT.qtyValue && CT.qtyValue(t)) || t.quantity_cy || '') + ' ' +
                esc((CT.qtyLabel && CT.qtyLabel(t)) || 'cy') +
                (t.contract ? (' · ' + esc(t.contract)) : '') + '</label>';
            }).join('')
          : '<p class="mix-phone-count">No accepted, unpackaged tickets are ready for a package.</p>') +
      '</div>' +
      '<div class="btn-row lt-stack">' +
        '<button type="button" class="btn btn-primary" id="ltPkgBuild">Build package</button>' +
        '<button type="button" class="btn btn-ghost" id="ltPkgExport">Export selected CSV</button>' +
        '<button type="button" class="btn btn-ghost" id="ltPkgClose">Close</button>' +
      '</div></div>';
    document.getElementById('ltPkgClose').onclick = function () { panel.hidden = true; panel.innerHTML = ''; };
    document.getElementById('ltPkgExport').onclick = function () {
      const picked = selectedPackageTickets();
      if (!picked.length) { toast('Pick tickets first.', 'error'); return; }
      downloadText('ticket-package.csv', CT.exportTicketsCsv(picked), 'text/csv');
      downloadText('ticket-package.json', JSON.stringify(CT.exportTicketsJson(picked), null, 2), 'application/json');
    };
    document.getElementById('ltPkgBuild').onclick = buildPackage;
    const applyPkgFilter = function () {
      const kind = val('lt_pkg_kind');
      const contract = val('lt_pkg_contract').toLowerCase();
      panel.querySelectorAll('[data-pkg-id]').forEach(function (box) {
        const row = packageCache.find(function (t) { return t.id === box.getAttribute('data-pkg-id'); });
        const kindOk = !kind || (row && row.material_kind === kind);
        const contractOk = !contract || !row || !row.contract || String(row.contract).toLowerCase() === contract;
        const show = kindOk && contractOk;
        box.closest('label').style.display = show ? '' : 'none';
        if (!show) box.checked = false;
      });
    };
    document.getElementById('lt_pkg_kind').onchange = applyPkgFilter;
    document.getElementById('lt_pkg_contract').oninput = applyPkgFilter;
  }

  function selectedPackageTickets() {
    return Array.from(document.querySelectorAll('[data-pkg-id]:checked')).map(function (box) {
      return packageCache.find(function (t) { return t.id === box.getAttribute('data-pkg-id'); }) ||
        loadCache.find(function (t) { return t.id === box.getAttribute('data-pkg-id'); });
    }).filter(function (t) {
      return t && !t.package_id && t.status === 'accepted';
    });
  }

  async function buildPackage() {
    const picked = selectedPackageTickets();
    if (!picked.length) { toast('Pick at least one accepted ticket first.', 'error'); return; }
    const already = picked.filter(function (t) { return t.package_id; });
    if (already.length) { toast('A selected ticket is already in a package.', 'error'); return; }
    const unaccepted = picked.filter(function (t) { return t.status !== 'accepted'; });
    if (unaccepted.length) { toast('Only accepted tickets can be added to a payment package.', 'error'); return; }
    const client = database();
    if (!client) { toast('Connect to the lab database first.', 'error'); return; }
    try {
      const { data, error } = await client.rpc('ticket_package_create', {
        p_contract: val('lt_pkg_contract'),
        p_date: val('lt_pkg_date') || todayIso(),
        p_material_kind: val('lt_pkg_kind') || (picked[0].material_kind || ''),
        p_ticket_ids: picked.map(function (t) { return t.id; }),
        p_client_op_id: CT.newId()
      });
      if (error) throw error;
      const sum = (data && data.summary) || (CT.packageSummary && CT.packageSummary(picked)) || {};
      toast('Package of ' + (sum.ticket_count || picked.length) + ' · total ' + (sum.ticket_total || '') + ' less waste ' + (sum.waste || 0) + '.', 'success');
      await paintLoadList();
      showPackagePanel();
    } catch (e) {
      toast(rpcMessage(e), 'error');
    }
  }

  async function reissueTicket() {
    if (!currentTicket) return;
    const needs = CT.reissueNeedsEngineerNotice && CT.reissueNeedsEngineerNotice(currentTicket);
    const note = window.prompt(needs
      ? 'Accepted or rejected tickets must not be reissued without telling the engineer. Note for the engineer:'
      : 'Why reissue this ticket?');
    if (note == null) return;
    if (needs && !String(note).trim()) { toast('An engineer notice is required.', 'error'); return; }
    const client = database();
    if (!client) return;
    try {
      const { data, error } = await client.rpc('ticket_reissue', {
        p_ticket_id: currentTicket.id,
        p_note: String(note).trim(),
        p_client_op_id: CT.newId()
      });
      if (error) throw error;
      if (data && data.status === 'blocked') {
        const why = ((data.flags || []).map(function (f) { return f.message; }).filter(Boolean).join(' ')) || 'Mix is not approved.';
        toast('Reissued as blocked (' + why + '). The previous active ticket was voided.', 'error');
      } else {
        toast('Reissue recorded. The previous active ticket was voided.', 'success');
      }
      if (data) openTicket(data);
    } catch (e) {
      toast(rpcMessage(e), 'error');
    }
  }

  window.LabTrakTickets = {
    layoutTicketInfo: function () { return currentTicket ? Object.assign({}, currentTicket) : null; },
    openUpload: openUpload,
    confirmRead: confirmRead,
    renderSupplierTickets: renderSupplierTickets,
    renderLoads: renderLoads,
    showMissingTickets: showMissingTickets,
    scanTicket: scanTicket,
    openTicket: openTicket,
    saveReceipt: saveReceipt,
    decide: decide,
    castCylinders: castCylinders,
    linkSet: linkSet,
    flushQueue: flushQueue,
    rulesForm: rulesForm,
    pendingTicketId: pendingTicketId,
    pendingTicketNo: pendingTicketNo,
    setPendingTicketId: setPendingTicketId,
    photographPaper: photographPaper,
    issueFromDigitalForm: issueFromDigitalForm,
    readDigitalForm: readDigitalForm,
    clearLocal: clearLocalTicketState,
    refreshOrDiscardStuck: refreshOrDiscardStuck
  };

  const prevScan = window.ltHandleScanText;
  window.ltHandleScanText = async function (t) {
    const p = CT && CT.parseTicketScan(t);
    if (p) {
      await openFromScan(p.token);
      return true;
    }
    return prevScan ? prevScan(t) : false;
  };

  const origFlush = window.flushConcreteSyncQueue;
  if (typeof origFlush === 'function') {
    window.flushConcreteSyncQueue = async function () {
      const result = await origFlush.apply(this, arguments);
      try { await flushQueue(); } catch (e) {}
      return result;
    };
  }

  window.addEventListener('online', function () { flushQueue(); });

  function bootTicketParam() {
    const run = async function () {
      if (typeof waitForLabtrakBoot === 'function') await waitForLabtrakBoot();
      let token = '';
      try { token = new URLSearchParams(window.location.search).get('ticket') || ''; } catch (e) {}
      if (!token) return;
      if (!isStaff()) return;
      if (typeof clearQueryParam === 'function') clearQueryParam('ticket');
      await openFromScan(token);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
    else run();
  }
  bootTicketParam();

  const origShowSetup = window.showSetup;
  if (typeof origShowSetup === 'function') {
    window.showSetup = function () {
      origShowSetup.apply(this, arguments);
      rulesForm();
    };
  }
})();
