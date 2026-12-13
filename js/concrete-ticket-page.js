/**
 * Concrete e-ticket screens: supplier Tickets tab and inspector Loads tab.
 */
(function () {
  'use strict';

  const CT = window.LabTrakConcreteTicket;
  const PREFETCH_KEY = 'labtrak_ticket_prefetch';
  const QUEUE_KEY = 'labtrak_ticket_queue';
  const AI_FUNCTION = 'labtrak-ai';
  const AI_MODEL = 'claude-sonnet-5-5';
  const QUEUE_CAP = 200;

  let pendingId = '';
  let currentTicket = null;
  let reviewState = null;
  let csvState = null;
  let prefetchTimer = null;
  let ticketScanner = null;
  let fieldPhotoMode = false;
  let queueFlushBusy = false;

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

  function ownerId() {
    if (typeof supplierPlantKey === 'function' && isSupplier()) return supplierPlantKey();
    return (typeof currentUser === 'object' && currentUser && currentUser.id) || '';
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
      return new Date().toISOString().slice(0, 10);
    }
  }

  let currentRulesCache = null;

  async function fetchRules() {
    const client = database();
    if (!client || !isStaff()) return currentRulesCache;
    try {
      const { data, error } = await client.from('concrete_ticket_rules').select('*').eq('scope_type', 'global').eq('scope_key', '').maybeSingle();
      if (error) throw error;
      currentRulesCache = data || currentRulesCache;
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

  function setPendingTicketId(id) { pendingId = id || ''; }
  function pendingTicketId() { return pendingId; }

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
        '</div>';
      document.body.appendChild(wrap);
    }
    if (modalsBound) return;
    modalsBound = true;
    document.getElementById('ltConfirmBtn').addEventListener('click', confirmRead);
    document.getElementById('ltDiscardBtn').addEventListener('click', closeReview);
    document.getElementById('ltScanClose').addEventListener('click', stopScan);
    document.getElementById('ltQrModal').addEventListener('click', function (e) {
      if (e.target.id === 'ltQrModal') document.getElementById('ltQrModal').hidden = true;
    });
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

  const REVIEW_FIELDS = [
    ['ticket_no', 'Ticket no.'],
    ['ticket_date', 'Ticket date'],
    ['batch_time', 'Batch time'],
    ['truck_no', 'Truck no.'],
    ['driver_name', 'Driver'],
    ['load_no', 'Load no.'],
    ['quantity_cy', 'Quantity (cy)'],
    ['mix_name', 'Mix'],
    ['concrete_class', 'Class'],
    ['job_text', 'Job text'],
    ['delivery_location_text', 'Delivery location'],
    ['slump_ordered_in', 'Slump ordered (in)'],
    ['revolutions', 'Revolutions'],
    ['water_batched_gal', 'Water batched (gal)'],
    ['water_withheld_gal', 'Water withheld (gal)']
  ];

  function openReview(ticket, meta) {
    ensureModals();
    reviewState = { ticket: ticket, meta: meta || {} };
    const unsure = {};
    (ticket.unsure_fields || []).forEach(function (k) { unsure[k] = true; });
    const fields = document.getElementById('ltReviewFields');
    fields.innerHTML = REVIEW_FIELDS.map(function (pair) {
      const id = pair[0], label = pair[1];
      const cls = unsure[id] ? ' lt-unsure' : '';
      return '<div class="form-group' + cls + '"><label>' + esc(label) + '</label>' +
        '<input type="text" data-lt-field="' + id + '" value="' + esc(ticket[id] || '') + '"></div>';
    }).join('') +
      '<div class="form-group"><label>Cement lb</label><input type="text" data-lt-bw="cement_lb" value="' + esc(ticket.batch_weights && ticket.batch_weights.cement_lb) + '"></div>' +
      '<div class="form-group"><label>SCM lb</label><input type="text" data-lt-bw="scm_lb" value="' + esc(ticket.batch_weights && ticket.batch_weights.scm_lb) + '"></div>' +
      '<div class="form-group"><label>Water lb</label><input type="text" data-lt-bw="water_lb" value="' + esc(ticket.batch_weights && ticket.batch_weights.water_lb) + '"></div>' +
      '<div class="form-group"><label>Fine agg lb</label><input type="text" data-lt-bw="fine_agg_lb" value="' + esc(ticket.batch_weights && ticket.batch_weights.fine_agg_lb) + '"></div>' +
      '<div class="form-group"><label>Coarse agg lb</label><input type="text" data-lt-bw="coarse_agg_lb" value="' + esc(ticket.batch_weights && ticket.batch_weights.coarse_agg_lb) + '"></div>';
    document.getElementById('ltReview').hidden = false;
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
    const files = await pickFile('image/*,application/pdf,.csv,text/csv', false);
    if (!files.length) return;
    await handleUploadFiles(files, { source: 'ai_upload' });
  }

  async function photographPaper() {
    fieldPhotoMode = true;
    const files = await pickFile('image/*,application/pdf', false);
    if (!files.length) return;
    await handleUploadFiles(files, { source: 'field_photo', supplier_verified: false });
  }

  async function handleUploadFiles(files, opts) {
    const file = files[0];
    if (!file) return;
    const name = (file.name || '').toLowerCase();
    if (name.endsWith('.csv') || file.type === 'text/csv') {
      const text = await file.text();
      showCsvPreview(text);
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
      openReview(ticket, { file: file, source: (opts && opts.source) || 'ai_upload', supplier_verified: opts && opts.supplier_verified });
    } catch (e) {
      toast(rpcMessage(e), 'error');
    }
  }

  function showCsvPreview(text) {
    const rows = CT.parseCsv(text);
    if (!rows.length) { toast('That CSV is empty.', 'error'); return; }
    const headers = rows[0];
    const mapping = CT.guessColumns(headers);
    const parsed = CT.rowsToTickets(rows.slice(1), mapping);
    csvState = { mapping: mapping, rows: parsed };
    const root = document.getElementById('ltTicketsRoot') || document.getElementById('csub-tickets');
    if (!root) return;
    const extra = document.getElementById('ltCsvPreview') || document.createElement('div');
    extra.id = 'ltCsvPreview';
    extra.innerHTML = '<div class="card" style="margin-top:12px;"><div class="mix-phone-title">CSV preview</div>' +
      '<p class="mix-phone-count">Confirm issues each good row. Rows with problems are skipped.</p>' +
      parsed.map(function (row, i) {
        return '<div class="lt-ticket-card"><div><strong>Row ' + (i + 1) + '</strong> · ' +
          esc(row.ticket.ticket_no || '(no ticket no.)') + ' · ' + esc(row.ticket.quantity_cy || '') + ' cy</div>' +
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
      slump_ordered_in: ticket.slump_ordered_in,
      revolutions: ticket.revolutions,
      water_batched_gal: ticket.water_batched_gal,
      water_withheld_gal: ticket.water_withheld_gal,
      batch_weights: ticket.batch_weights,
      source: (meta && meta.source) || 'manual',
      source_file_path: path,
      source_file_sha256: sha,
      read_raw: ticket,
      supplier_verified: meta && meta.supplier_verified === false ? false : true,
      owner_id: isSupplier() ? ownerId() : (meta && meta.owner_id) || '',
      supplier_name: isSupplier() ? (currentUser && currentUser.name) || '' : '',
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
    if (!ticket.ticket_no || !ticket.quantity_cy) {
      toast('Ticket number and quantity are required.', 'error');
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
      '<div class="lt-ticket-meta">' + esc([row.truck_no && ('Truck ' + row.truck_no), row.quantity_cy && (row.quantity_cy + ' cy'), row.mix_name_raw, row.ticket_date].filter(Boolean).join(' · ')) + '</div>' +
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

  async function renderSupplierTickets() {
    const root = document.getElementById('ltTicketsRoot');
    if (!root) return;
    ensureModals();
    root.innerHTML =
      '<div class="mix-phone-head"><div><div class="mix-phone-title">Tickets</div>' +
      '<div class="mix-phone-count">Upload a plant ticket photo, PDF, or CSV. Nothing is issued until you confirm.</div></div></div>' +
      '<div id="ltQueueBanner" class="lt-flag lt-flag-warn" hidden></div>' +
      '<div class="btn-row lt-stack">' +
        '<button type="button" class="btn btn-primary" id="ltUploadBtn">Upload photo / PDF / CSV</button>' +
      '</div>' +
      '<div id="ltTicketList"></div>';
    document.getElementById('ltUploadBtn').onclick = openUpload;
    paintQueueBanner();
    const list = document.getElementById('ltTicketList');
    const client = database();
    if (!client) {
      list.innerHTML = '<p class="mix-phone-count">Connect to the lab database to see tickets.</p>';
      return;
    }
    if (sourceUnreachable()) {
      list.innerHTML = '<p class="mix-phone-count">The lab database is unreachable. This list is not loaded from a device copy.</p>';
      return;
    }
    try {
      const rows = await pageRows(function () {
        return client.from('concrete_tickets_supplier').select('*').order('created_at', { ascending: false });
      });
      if (!rows.length) {
        list.innerHTML = '<p class="mix-phone-count">No tickets yet.</p>';
        return;
      }
      list.innerHTML = rows.map(function (row) { return ticketCard(row, { staff: false }); }).join('');
      bindTicketButtons(list, rows);
    } catch (e) {
      list.innerHTML = '<p class="mix-phone-count">' + esc(rpcMessage(e)) + '</p>';
    }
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

  async function prefetchToday() {
    const client = database();
    if (!client || !online() || sourceUnreachable()) return;
    try {
      const today = todayIso();
      const rows = await pageRows(function () {
        return client.from('concrete_tickets').select('*').in('status', ['issued', 'received']).order('batch_at', { ascending: false });
      });
      const keep = (rows || []).filter(function (r) {
        const d = String(r.ticket_date || (r.batch_at || '')).slice(0, 10);
        return d === today || r.status === 'issued' || r.status === 'received';
      });
      savePrefetch(keep);
    } catch (e) {}
  }

  async function renderLoads() {
    const root = document.getElementById('ltLoadsRoot');
    if (!root) return;
    ensureModals();
    await fetchRules();
    root.innerHTML =
      '<div class="mix-phone-head"><div><div class="mix-phone-title">Loads</div>' +
      '<div class="mix-phone-count">Scan a ticket QR or search today\'s loads. Device copy is only used if a scan happens without signal.</div></div></div>' +
      '<div id="ltQueueBanner" class="lt-flag lt-flag-warn" hidden></div>' +
      '<div class="lt-stack">' +
        '<input type="search" id="ltLoadSearch" class="mix-phone-search" placeholder="Ticket no. or truck no.">' +
        '<div class="btn-row lt-stack">' +
          '<button type="button" class="btn btn-primary" id="ltScanBtn">Scan ticket QR</button>' +
          '<button type="button" class="btn btn-ghost" id="ltPhotoBtn">Photograph paper ticket</button>' +
        '</div>' +
      '</div>' +
      '<div id="ltLoadList"></div>' +
      '<div id="ltLoadDetail"></div>';
    document.getElementById('ltScanBtn').onclick = scanTicket;
    document.getElementById('ltPhotoBtn').onclick = photographPaper;
    document.getElementById('ltLoadSearch').oninput = function () { paintLoadList(); };
    paintQueueBanner();
    if (online()) {
      prefetchToday();
      if (prefetchTimer) clearInterval(prefetchTimer);
      prefetchTimer = setInterval(prefetchToday, 5 * 60 * 1000);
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
      const rows = await pageRows(function () {
        let query = client.from('concrete_tickets').select('*').in('status', ['issued', 'received', 'accepted', 'rejected']).order('batch_at', { ascending: false });
        return query;
      });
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
      list.innerHTML = filtered.map(function (row) { return ticketCard(row, { staff: true }); }).join('');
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
        if (typeof switchView === 'function') switchView('concrete');
        if (typeof switchConcreteTab === 'function') switchConcreteTab('loads');
        await openTicket(data);
        return;
      } catch (e) {
        if (!isNetworkErr(e)) { toast(rpcMessage(e), 'error'); return; }
      }
    }
    const cached = loadPrefetch().find(function (t) { return t.qr_token === token; });
    if (cached) {
      if (typeof switchView === 'function') switchView('concrete');
      if (typeof switchConcreteTab === 'function') switchConcreteTab('loads');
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
    if (typeof switchConcreteTab === 'function' && (document.getElementById('csub-loads') || {}).style && document.getElementById('ctab-loads')) {
      if (typeof activeConcSubTab !== 'undefined' && activeConcSubTab !== 'loads') switchConcreteTab('loads');
    }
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
      conc_temp_f: row.conc_temp_f
    }, rules, row.mix_snapshot || {});
    detail.innerHTML = '<div class="card lt-receive">' +
      '<div class="mix-phone-title">Ticket ' + esc(row.ticket_no || '') + '</div>' +
      '<div class="lt-ticket-meta">' + esc(statusLabel(row.status)) + ' · truck ' + esc(row.truck_no || '') + ' · ' + esc(row.quantity_cy || '') + ' cy</div>' +
      '<div id="ltFlagPreview">' + flagsHtml(row.flags && row.flags.length ? row.flags : preview) + '</div>' +
      fieldInput('lt_contract', 'Contract', row.contract) +
      fieldInput('lt_fa_project', 'F.A. project', row.fa_project) +
      fieldInput('lt_pour_pick', 'Pour', '') +
      '<div class="form-group"><label>New pour location</label><input type="text" id="lt_pour_location" placeholder="If creating a new pour"></div>' +
      fieldInput('lt_arrival', 'Arrival', toLocalInput(row.arrival_at), 'datetime-local') +
      fieldInput('lt_disch_start', 'Discharge start', toLocalInput(row.discharge_start_at), 'datetime-local') +
      fieldInput('lt_disch_end', 'Discharge end', toLocalInput(row.discharge_end_at), 'datetime-local') +
      fieldInput('lt_water', 'Water added (gal)', row.water_added_gal, 'number') +
      fieldInput('lt_slump', 'Slump (in)', row.slump_in, 'number') +
      fieldInput('lt_air', 'Air (%)', row.air_pct, 'number') +
      fieldInput('lt_conc_temp', 'Concrete temp (°F)', row.conc_temp_f, 'number') +
      fieldInput('lt_amb_temp', 'Air temp (°F)', row.amb_temp_f, 'number') +
      fieldInput('lt_gps', 'GPS', row.gps_coordinates) +
      '<div class="btn-row lt-stack">' +
        '<button type="button" class="btn btn-ghost" id="ltGpsBtn">Capture GPS</button>' +
        '<button type="button" class="btn btn-primary" id="ltSaveReceipt">Save field data</button>' +
      '</div>' +
      fieldInput('lt_note', 'Note', row.decision_note) +
      '<div class="form-group"><label>Reject reason</label><select id="lt_reason"></select></div>' +
      '<div class="btn-row lt-stack">' +
        '<button type="button" class="btn btn-primary" id="ltAccept">Accept</button>' +
        '<button type="button" class="btn btn-ghost" id="ltReject">Reject</button>' +
        '<button type="button" class="btn btn-ghost" id="ltCast">Cast cylinders from this load</button>' +
      '</div></div>';
    fillRejectReasons(rules);
    fillPours(row);
    document.getElementById('ltGpsBtn').onclick = captureGps;
    document.getElementById('ltSaveReceipt').onclick = function () { saveReceipt(); };
    document.getElementById('ltAccept').onclick = function () { decide('accepted'); };
    document.getElementById('ltReject').onclick = function () { decide('rejected'); };
    document.getElementById('ltCast').onclick = function () { castCylinders(); };
    ['lt_disch_end', 'lt_disch_start', 'lt_water', 'lt_slump', 'lt_air', 'lt_conc_temp'].forEach(function (id) {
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
    sel.innerHTML = '<option value="">Reason…</option>' + reasons.map(function (r) {
      return '<option value="' + esc(r) + '">' + esc(r) + '</option>';
    }).join('');
  }

  async function fillPours(row) {
    const selWrap = document.getElementById('lt_pour_pick');
    if (!selWrap) return;
    const client = database();
    selWrap.outerHTML = '<div class="form-group"><label>Pour</label><select id="lt_pour_pick"><option value="">Pick a pour…</option></select></div>';
    const sel = document.getElementById('lt_pour_pick');
    if (!client) return;
    try {
      const rows = await pageRows(function () {
        return client.from('concrete_pours').select('*').eq('status', 'open').order('pour_date', { ascending: false });
      });
      sel.innerHTML = '<option value="">Pick a pour…</option>' + (rows || []).map(function (p) {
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

  function receiptFields() {
    return {
      contract: val('lt_contract'),
      fa_project: val('lt_fa_project'),
      pour_id: val('lt_pour_pick'),
      arrival_at: fromLocalInput(val('lt_arrival')),
      discharge_start_at: fromLocalInput(val('lt_disch_start')),
      discharge_end_at: fromLocalInput(val('lt_disch_end')),
      water_added_gal: val('lt_water'),
      slump_in: val('lt_slump'),
      air_pct: val('lt_air'),
      conc_temp_f: val('lt_conc_temp'),
      amb_temp_f: val('lt_amb_temp'),
      gps_coordinates: val('lt_gps'),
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
    setPendingTicketId(currentTicket.id);
    const t = currentTicket;
    const setVal = function (id, value) {
      const el = document.getElementById(id);
      if (el) el.value = value == null ? '' : String(value);
    };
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
      saveQueue(remaining);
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

  window.LabTrakTickets = {
    openUpload: openUpload,
    confirmRead: confirmRead,
    renderSupplierTickets: renderSupplierTickets,
    renderLoads: renderLoads,
    scanTicket: scanTicket,
    openTicket: openTicket,
    saveReceipt: saveReceipt,
    decide: decide,
    castCylinders: castCylinders,
    linkSet: linkSet,
    flushQueue: flushQueue,
    rulesForm: rulesForm,
    pendingTicketId: pendingTicketId,
    photographPaper: photographPaper,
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
