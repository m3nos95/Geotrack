// ════════════════════════════════════════════════════════════════
// OFFLINE SYNC ENGINE
// ════════════════════════════════════════════════════════════════

const OFFLINE_QUEUE_KEY = 'labtrak_offline_queue';
const OFFLINE_SESSION_KEY = 'labtrak_offline_session';

// ── Queue helpers ──────────────────────────────────────────────
function offlineQueueGet() {
  try { return JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]'); } catch { return []; }
}
function offlineQueueSave(q) {
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(q));
  offlineUpdateBanner();
}
function offlineQueueAdd(op) {
  const q = offlineQueueGet();
  q.push({ ...op, _queued_at: new Date().toISOString() });
  offlineQueueSave(q);
}
function offlineQueueClear() {
  localStorage.removeItem(OFFLINE_QUEUE_KEY);
  offlineUpdateBanner();
}

/** Drop offline updates that can never succeed (temp IDs with no matching insert). */
function offlineQueuePruneDeadOps() {
  const q = offlineQueueGet();
  if (!q.length) return 0;
  const insertTempIds = new Set(
    q.filter(op => op.op === 'insert' && op.tempId).map(op => op.tempId)
  );
  const pruned = q.filter(op => {
    if (op.op !== 'update') return true;
    const id = op.matchId || op.payload?.id;
    if (typeof id === 'string' && id.startsWith('OFFLINE_') && !insertTempIds.has(id)) return false;
    return true;
  });
  if (pruned.length !== q.length) offlineQueueSave(pruned);
  return q.length - pruned.length;
}

// ── Banner ──────────────────────────────────────────────────────
function offlineUpdateBanner() {
  const banner  = document.getElementById('offlineBanner');
  const countEl = document.getElementById('offlineQueueCount');
  const syncBtn = document.getElementById('offlineSyncBtn');
  if (!banner) return;
  const q = offlineQueueGet();
  const isOnline = navigator.onLine;
  if (!isOnline || q.length > 0) {
    banner.classList.add('visible');
    if (countEl) countEl.textContent = q.length;
    const text = document.getElementById('offlineBannerText');
    if (text) {
      if (!isOnline && q.length === 0) text.innerHTML = '<i class="lti lti-zap" aria-hidden="true"></i> Offline mode — data will sync when connected';
      else if (!isOnline) text.innerHTML = `Offline — <span class="offline-queue-count">${q.length}</span> records queued`;
      else text.innerHTML = `<span class="offline-queue-count">${q.length}</span> records pending sync…`;
    }
    if (syncBtn) syncBtn.style.display = (isOnline && q.length > 0) ? '' : 'none';
  } else {
    banner.classList.remove('visible');
  }
  if (typeof renderLabtrakOfflineDrafts === 'function') renderLabtrakOfflineDrafts();
  updateSyncStatusChip();
}

function labtrakWriteIsOnline() {
  return !!(navigator.onLine && db);
}

function labtrakDraftGroup(ops) {
  return (ops && ops.group) || ('draft_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7));
}

function labtrakQueueSampleCreate(table, payload, opts) {
  const Offline = labtrakOfflineApi();
  const group = (opts && opts.group) || labtrakDraftGroup(opts);
  const prepared = Offline
    ? Offline.prepareQueuedInsert(table, payload, { group: group, id: opts && opts.id })
    : { ...payload, id: (opts && opts.id) || ('OFFLINE_' + Date.now()), _offline: true, _awaiting_test_no: true };
  prepared._draft_group = group;
  return { table, payload: prepared, group };
}

function labtrakFindDraftRow(id) {
  if (!id) return null;
  const Offline = labtrakOfflineApi();
  const ops = typeof offlineQueueGet === 'function' ? offlineQueueGet() : [];
  const samples = Offline ? Offline.queuedDraftRows(ops, 'samples') : [];
  const tests = Offline ? Offline.queuedDraftRows(ops, 'field_tests') : [];
  const sets = Offline ? Offline.queuedDraftRows(ops, 'concrete_sets') : [];
  return samples.concat(tests, sets).find(r => String(r.id) === String(id)) || null;
}


function labtrakDraftNumberLabel(row) {
  const Offline = labtrakOfflineApi();
  if (Offline && Offline.hasSampleNumber(row)) return Offline.sampleNumberLabel(row);
  if (Offline && Offline.hasSetNumber && Offline.hasSetNumber(row)) return Offline.setNumberLabel(row);
  return 'No number';
}

function renderLabtrakOfflineDrafts() {
  const Offline = labtrakOfflineApi();
  const ops = typeof offlineQueueGet === 'function' ? offlineQueueGet() : [];
  const samples = Offline ? Offline.queuedDraftRows(ops, 'samples') : [];
  const tests = Offline ? Offline.queuedDraftRows(ops, 'field_tests') : [];
  const concrete = Offline ? Offline.queuedDraftRows(ops, 'concrete_sets') : [];
  const rows = samples.concat(tests).filter((row, idx, all) => all.findIndex(r => r.id === row.id) === idx);
  const sampleIds = new Set(samples.map(row => String(row.id)));
  const html = rows.length
    ? rows.map(row => {
        const where = [row.contract, row.location, row.material_type, row.sampled_by].filter(Boolean).join(' · ') || 'Field sample';
        const reprint = sampleIds.has(String(row.id)) && typeof labtrakReprintQrButton === 'function'
          ? labtrakReprintQrButton(row) : '';
        const cat = row.test_category === 'aggregate' ? 'Agg' : 'Soil';
        return `<div class="lt-draft-row">
          <div class="lt-draft-no">${labtrakDraftNumberLabel(row)}</div>
          <div class="lt-draft-meta">${where} <span>${cat}</span></div>
          ${reprint}
        </div>`;
      }).join('')
    : '';
  [['fc_offline_drafts', 'fc_offline_drafts_list'], ['sl_offline_drafts', 'sl_offline_drafts_list']].forEach(([wrapId, listId]) => {
    const wrap = document.getElementById(wrapId);
    const list = document.getElementById(listId);
    if (!wrap || !list) return;
    if (!rows.length) {
      wrap.hidden = true;
      list.innerHTML = '';
      if (wrapId === 'fc_offline_drafts') {
        const emptyBar = document.getElementById('fc_offline_empty');
        if (emptyBar) emptyBar.style.display = '';
      }
      return;
    }
    wrap.hidden = false;
    if (wrapId === 'fc_offline_drafts') {
      const emptyBar = document.getElementById('fc_offline_empty');
      if (emptyBar) emptyBar.style.display = 'none';
    }
    list.innerHTML = html;
  });
  const concWrap = document.getElementById('ci_offline_drafts');
  const concList = document.getElementById('ci_offline_drafts_list');
  if (concWrap && concList) {
    if (!concrete.length) {
      concWrap.hidden = true;
      concList.innerHTML = '';
    } else {
      concWrap.hidden = false;
      concList.innerHTML = concrete.map(row => {
        const where = [row.contract, row.pourLocation, row.supplier, row.sampledBy].filter(Boolean).join(' · ') || 'Concrete set';
        return `<div class="lt-draft-row">
          <div class="lt-draft-no">${labtrakDraftNumberLabel(row)}</div>
          <div class="lt-draft-meta">${where} <span>Concrete</span></div>
        </div>`;
      }).join('');
    }
  }
  if (typeof fcUpdateStatusLine === 'function') fcUpdateStatusLine();
  syncLabtrakOfflineSampleNumberFields();
}

function labtrakSampleCreateIsOffline() {
  return !labtrakWriteIsOnline() || _labtrakSourceState === 'error';
}

function syncLabtrakOfflineSampleNumberFields() {
  const offline = labtrakSampleCreateIsOffline();
  const fcInput = document.getElementById('fc_s_testno');
  const fcHint = document.getElementById('fc_s_testno_hint');
  const fcNote = document.getElementById('fc_s_testno_offline');
  if (fcInput) {
    fcInput.disabled = false;
    if (offline) {
      if (!fcInput.placeholder || fcInput.placeholder === 'Assigned after push' || fcInput.placeholder === 'loading…') {
        fcInput.placeholder = 'Type the number';
      }
    }
  }
  if (fcHint && offline) fcHint.textContent = '(type it)';
  if (fcNote) fcNote.style.display = offline ? '' : 'none';
  const slInput = document.getElementById('sl_ns_testno');
  const slHint = document.getElementById('sl_ns_testno_hint');
  const slNote = document.getElementById('sl_ns_testno_offline');
  if (slInput) {
    slInput.disabled = false;
    if (offline) slInput.placeholder = 'Type the number';
  }
  if (slHint && offline) slHint.textContent = '(type it)';
  if (slNote) slNote.style.display = offline ? '' : 'none';
  const slBtn = document.getElementById('sl_ns_submit_btn');
  if (slBtn && !slBtn.disabled) slBtn.textContent = offline ? 'SAVE DRAFT' : '＋ CREATE SAMPLE';
  const ciInput = document.getElementById('ci_set_id');
  const ciHint = document.getElementById('ci_set_id_hint');
  const ciNote = document.getElementById('ci_set_id_offline');
  if (ciInput) {
    ciInput.disabled = false;
    ciInput.placeholder = 'e.g. CON-26-001';
    if (offline) ciInput.style.opacity = '1';
  }
  if (ciHint) ciHint.textContent = offline ? '(type the Set ID)' : '(auto-assigned if blank)';
  if (ciNote) ciNote.style.display = offline ? '' : 'none';
  const ciBtn = document.getElementById('ci_submit_btn');
  if (ciBtn && !ciBtn.disabled) ciBtn.textContent = offline ? 'SAVE DRAFT' : 'Create set & log cylinders';
}

// ── Offline-aware DB wrapper ────────────────────────────────────
// Returns { data, error, queued } — queued=true means saved locally
async function dbWrite(table, op, payload, matchId, writeOpts) {
  let body = payload;
  if (table === 'core_drills') body = fcSanitizeCoreDrillPayload(payload);
  else if (table === 'field_tests' && op === 'insert') body = fcSanitizeFieldTestInsertPayload(payload);
  else if (table === 'samples') body = fcSanitizeSampleInsertPayload(payload);
  body = labtrakStampRow(body, op === 'insert');
  const Offline = labtrakOfflineApi();
  const sel = table === 'core_drills' ? FC_CORE_DRILL_SELECT : '*';
  if (labtrakWriteIsOnline()) {
    try {
      let result;
      if (op === 'insert') {
        result = await db.from(table).insert(body).select(sel).single();
      } else {
        result = await db.from(table).update(body).eq('id', matchId).select(sel).single();
      }
      if (result.error && labtrakActorColumnMissing(result.error)) {
        body = labtrakStripActorCols(body);
        if (op === 'insert') result = await db.from(table).insert(body).select(sel).single();
        else result = await db.from(table).update(body).eq('id', matchId).select(sel).single();
      }
      if (!result.error) return { data: result.data, error: null, queued: false };
      // If it's a network error, fall through to queue
      if (!result.error.message?.includes('fetch')) return { data: null, error: result.error, queued: false };
    } catch (e) {
      // Network failure — fall through to queue
    }
  }
  // Offline or network error — queue it. Sample numbers wait for a successful push.
  if (op === 'insert' && Offline && Offline.usesLabSampleNumber(table)) {
    const prepared = labtrakQueueSampleCreate(table, body, writeOpts);
    body = prepared.payload;
    writeOpts = Object.assign({}, writeOpts || {}, { group: prepared.group });
  } else if (op === 'insert' && Offline && !body.id) {
    body.id = Offline.newId();
  }
  const stableId = (body && body.id) || matchId || (Offline ? Offline.newId() : ('OFFLINE_' + Date.now()));
  offlineQueueAdd({
    table, op, payload: body, matchId: matchId || stableId, tempId: stableId,
    group: writeOpts && writeOpts.group
  });
  const fakeData = { ...body, id: stableId, _offline: true };
  offlineUpdateBanner();
  return { data: fakeData, error: null, queued: true };
}

// ── Auto-sync when connection restores ─────────────────────────
window.addEventListener('online', async () => {
  offlineUpdateBanner();
  setDbConnected(!!db);
  // Reload live data now we're back
  if (db) { loadSamples(); loadProjects(); }
  const q = offlineQueueGet();
  if (q.length === 0) {
    showToast('Back online ✓', 'success');
    return;
  }
  showToast(`Connection restored — syncing ${q.length} queued record${q.length>1?'s':''}…`, 'info');
  await offlineSync();
});

window.addEventListener('offline', () => {
  offlineUpdateBanner();
  showToast('Gone offline — changes will queue locally', 'info');
});

async function labtrakAssignNumberForPush(op, assignedByGroup) {
  const Offline = labtrakOfflineApi();
  const payload = op.payload || {};
  const group = op.group || payload._draft_group;
  if (group && assignedByGroup[group]) return assignedByGroup[group];
  const typed = Offline && Offline.hasSampleNumber(payload) ? Offline.sampleNumberLabel(payload) : '';
  if (group && typed) assignedByGroup[group] = typed;
  return typed;
}

function labtrakTagDuplicateError(error, kind, number) {
  const Offline = labtrakOfflineApi();
  const tagged = Offline && Offline.duplicateNumberError
    ? Offline.duplicateNumberError(kind, number)
    : new Error((kind === 'set' ? 'Set ID' : 'Sample number') + ' ' + String(number || '').trim() + ' is already in the lab. This draft stayed on this device — change the number and try again.');
  tagged._labtrakDuplicateNumber = String(number || '').trim();
  tagged._labtrakDuplicateKind = kind === 'set' ? 'set' : 'sample';
  if (error) tagged.cause = error;
  return tagged;
}

async function labtrakLabHasSampleNumber(table, testNo, exceptId) {
  const n = String(testNo || '').trim();
  if (!n || !db) return false;
  try {
    const { data, error } = await db.from(table).select('id').eq('test_no', n).limit(20);
    if (error) return false;
    return (data || []).some(row => row && row.id && String(row.id) !== String(exceptId || ''));
  } catch (e) {
    return false;
  }
}


function labtrakIsDuplicateNumberError(error) {
  const msg = String((error && (error.message || error.details || error.code)) || '').toLowerCase();
  return msg.includes('duplicate') || msg.includes('unique') || msg.includes('conflict');
}

function labtrakIsNetworkWriteError(error) {
  if (!error) return !navigator.onLine;
  const msg = String((error && (error.message || error.details || error.code)) || '').toLowerCase();
  return msg.includes('fetch') || msg.includes('network') || msg.includes('offline') || msg.includes('failed to fetch');
}


async function labtrakPushQueuedInsert(op, assignedByGroup) {
  const Offline = labtrakOfflineApi();
  if (op.table === 'concrete_sets') return labtrakPushQueuedConcreteSet(op, assignedByGroup);
  let payload = op.table === 'core_drills'
    ? fcSanitizeCoreDrillPayload(op.payload)
    : (op.table === 'field_tests')
      ? fcSanitizeFieldTestInsertPayload(op.payload)
      : (op.table === 'samples')
        ? fcSanitizeSampleInsertPayload(op.payload)
        : { ...op.payload };
  payload = labtrakStampRow(payload, true);
  const sel = op.table === 'core_drills' ? FC_CORE_DRILL_SELECT : '*';
  const needsNumber = Offline && Offline.usesLabSampleNumber(op.table);
  let assigned = '';
  if (needsNumber) {
    assigned = await labtrakAssignNumberForPush(op, assignedByGroup);
    payload = Offline.preparePushInsert(payload, assigned);
  } else {
    payload = Offline ? Offline.preparePushInsert(payload, payload.test_no) : payload;
    delete payload._offline;
  }
  if (needsNumber && assigned && await labtrakLabHasSampleNumber(op.table, assigned, payload.id)) {
    return { data: null, error: labtrakTagDuplicateError(null, 'sample', assigned) };
  }
  let result = await db.from(op.table).insert(payload).select(sel).single();
  if (result.error && labtrakActorColumnMissing(result.error)) {
    payload = labtrakStripActorCols(payload);
    result = await db.from(op.table).insert(payload).select(sel).single();
  }
  if (!result.error) return { data: result.data, error: null };
  if (needsNumber && assigned && labtrakIsDuplicateNumberError(result.error)) {
    return { data: null, error: labtrakTagDuplicateError(result.error, 'sample', assigned) };
  }
  return { data: null, error: result.error };
}

async function offlineSync() {
  if (!navigator.onLine || !db) {
    showToast('Still offline — will retry when connected', 'error');
    return;
  }
  offlineQueuePruneDeadOps();
  const q = offlineQueueGet();
  if (q.length === 0) { offlineUpdateBanner(); return; }

  setSyncInProgress(true);
  let synced = 0, failed = 0;
  const remaining = [];
  const idMap = {}; // tempId → real Supabase id
  const assignedByGroup = {};
  const Offline = labtrakOfflineApi();

  // Sort: inserts before updates so temp IDs can be resolved
  const inserts = q.filter(op => op.op === 'insert');
  const updates = q.filter(op => op.op === 'update');

  for (const op of [...inserts, ...updates]) {
    try {
      let payload = op.table === 'core_drills'
        ? fcSanitizeCoreDrillPayload(op.payload)
        : (op.table === 'field_tests' && op.op === 'insert')
          ? fcSanitizeFieldTestInsertPayload(op.payload)
          : { ...op.payload };
      const sel = op.table === 'core_drills' ? FC_CORE_DRILL_SELECT : '*';
      // Resolve any temp IDs in payload
      if (payload.id && idMap[payload.id]) payload.id = idMap[payload.id];

      // Determine real matchId
      let realMatchId = op.matchId;
      if (realMatchId && idMap[realMatchId]) realMatchId = idMap[realMatchId];

      let result;
      if (op.op === 'insert') {
        result = await labtrakPushQueuedInsert(op, assignedByGroup);
      } else {
        if (!realMatchId || (typeof realMatchId === 'string' && (realMatchId.startsWith('OFFLINE_') || (Offline && Offline.isTempId(realMatchId))))) {
          remaining.push(op);
          continue;
        }
        delete payload._offline;
        delete payload._awaiting_test_no;
        result = await db.from(op.table).update(payload).eq('id', realMatchId).select(sel).single();
        if (result.error && labtrakActorColumnMissing(result.error)) {
          payload = labtrakStripActorCols(payload);
          result = await db.from(op.table).update(payload).eq('id', realMatchId).select(sel).single();
        }
      }

      if (result.error) {
        console.warn('Sync failed for op:', op, result.error);
        failed++;
        if (result.error._labtrakDuplicateNumber) {
          op._labtrakDuplicateNumber = result.error._labtrakDuplicateNumber;
          op._labtrakDuplicateKind = result.error._labtrakDuplicateKind;
        }
        remaining.push(op);
      } else {
        synced++;
        const live = result.data || {};
        const localId = op.tempId || (op.payload && op.payload.id) || op.matchId;
        if (op.op === 'insert' && localId && live.id) {
          idMap[localId] = live.id;
          if (activeFC_sessionId === localId) activeFC_sessionId = live.id;
          if (activeFC_linkedSampleId === localId) activeFC_linkedSampleId = live.id;
          if (activeFC_fieldTestId === localId) activeFC_fieldTestId = live.id;
          if (typeof activeFC_testNo !== 'undefined' && (live.test_no || live.test_no === '')) {
            activeFC_testNo = live.test_no || activeFC_testNo;
          }
        }
        if (op.table === 'field_tests' && live.id) {
          const idx = (allFieldTests || []).findIndex(r => r.id === localId || r.id === live.id);
          if (idx >= 0) allFieldTests[idx] = live;
        } else if (op.table === 'samples' && live.id) {
          const idx = (allSamples || []).findIndex(s => s.id === localId || s.id === live.id);
          if (idx >= 0) allSamples[idx] = live;
        }
      }
    } catch (e) {
      console.error('Sync exception:', e);
      failed++;
      remaining.push(op);
    }
  }

  offlineQueueSave(remaining);

  if (synced > 0 && failed === 0) {
    const numbers = Object.values(assignedByGroup).filter(n => n && String(n).indexOf('CON-') !== 0);
    const setNos = Object.values(assignedByGroup).filter(n => n && String(n).indexOf('CON-') === 0);
    const numberNote = numbers.length === 1 ? ` Sample number ${numbers[0]} is on that record.`
      : (setNos.length === 1 ? ` Set ID ${setNos[0]} is on that record.` : '');
    showToast(`✅ Synced ${synced} record${synced>1?'s':''} to server.${numberNote}`, 'success');
    if (typeof loadSamples === 'function') loadSamples();
    if (typeof pullAndMergeConcreteSets === 'function') pullAndMergeConcreteSets();
    if (typeof updateFCSessionBanner === 'function') updateFCSessionBanner();
  } else if (failed > 0) {
    const dup = remaining.filter(op => op && op._labtrakDuplicateNumber).map(op => op._labtrakDuplicateNumber);
    const uniqueDup = dup.filter((n, i) => dup.indexOf(n) === i);
    if (uniqueDup.length) {
      const kind = remaining.some(op => op && op._labtrakDuplicateKind === 'set') ? 'Set ID' : 'Sample number';
      showToast(kind + ' ' + uniqueDup.join(', ') + ' is already in the lab. This draft stayed on this device — change the number and try again.', 'error');
    } else if (synced > 0) {
      showToast(`Synced ${synced}, failed ${failed} — will retry`, 'info');
    } else {
      showToast(`Sync failed for ${failed} record${failed>1?'s':''} — will retry`, 'error');
    }
    if (synced > 0) {
      if (typeof loadSamples === 'function') loadSamples();
      if (typeof pullAndMergeConcreteSets === 'function') pullAndMergeConcreteSets();
    }
  }

  offlineUpdateBanner();
  setSyncInProgress(false);
}

// Initialise banner on load
document.addEventListener('DOMContentLoaded', () => {
  offlineQueueSanitizeCoreDrills();
  offlineQueuePruneDeadOps();
  // Drop audit logs that reference invalid temp sample IDs (common stuck "1 pending" cause)
  try {
    const hq = JSON.parse(localStorage.getItem('labtrak_history_queue') || '[]');
    const cleaned = hq.map(sanitizeHistoryEntry).filter(e => e.action);
    if (cleaned.length !== hq.length) localStorage.setItem('labtrak_history_queue', JSON.stringify(cleaned));
  } catch (e) { /* ignore */ }
  offlineUpdateBanner();
  renderAppBuildStamp();
  updateSyncStatusChip();
  renderFcRequestTags();
  // If we're back online and have a queue, auto-sync after a short delay
  if (navigator.onLine) {
    const q = offlineQueueGet();
    if (q.length > 0) setTimeout(offlineSync, 2000);
  }
});
// ════════════════════════════════════════════════════════════════
// END OFFLINE SYNC ENGINE
// ════════════════════════════════════════════════════════════════
