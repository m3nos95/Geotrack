// ══════════════════════════════════════════════════════════════
// FIELD CONTROL MODULE
// ══════════════════════════════════════════════════════════════
let activeFCTab      = 'lb68';
let activeFC_testNo  = null;
let activeFC_coreNo  = null;          // user-facing core # for core drill sessions
let activeFC_sessionId = null;
let activeFC_table = 'samples';       // 'field_tests' | 'samples'
let activeFC_linkedSampleId = null;   // samples row when intent is 'both'
let activeFC_fieldTestId = null;      // field_tests row for density / both
let activeFC_sessionCores = [];       // cores for active core-drill session
let _fcCorePhotoData = null;          // pending photo thumb JSONB

window.allFieldTests = window.allFieldTests || [];
window.allCoreDrills = window.allCoreDrills || [];

function fcCacheRecord(table, id, patch) {
  const skipLive = fcRowIsDraft(patch) || (typeof labtrakFindDraftRow === 'function' && !!labtrakFindDraftRow(id));
  if (table === 'field_tests') {
    const idx = (allFieldTests || []).findIndex(r => r.id === id);
    if (idx >= 0) allFieldTests[idx] = { ...allFieldTests[idx], ...patch };
    else if (patch.id && !skipLive) allFieldTests.unshift(patch);
  } else {
    const idx = (allSamples || []).findIndex(r => r.id === id);
    if (idx >= 0) allSamples[idx] = { ...allSamples[idx], ...patch };
    else if (patch.id && !skipLive) allSamples.unshift(patch);
  }
}

async function fcFetchRecord(id, table) {
  if (!id) return null;
  const tbl = table || 'samples';
  if (tbl === 'field_tests') {
    const cached = (allFieldTests || []).find(r => r.id === id)
      || (typeof labtrakFindDraftRow === 'function' ? labtrakFindDraftRow(id) : null);
    if (cached) return { ...cached, _fc_table: 'field_tests' };
  } else {
    const cached = (allSamples || []).find(r => r.id === id)
      || (typeof labtrakFindDraftRow === 'function' ? labtrakFindDraftRow(id) : null);
    if (cached) return { ...cached, _fc_table: 'samples' };
  }
  if (!db) return null;
  const { data, error } = await db.from(tbl).select('*').eq('id', id).single();
  if (error || !data) return null;
  const row = { ...data, _fc_table: tbl };
  if (tbl === 'field_tests') {
    if (!(allFieldTests || []).find(r => r.id === id)) allFieldTests.unshift(row);
  } else if (!(allSamples || []).find(r => r.id === id)) {
    allSamples.unshift(row);
  }
  return row;
}

function fcGetCachedDensityRecord() {
  if (activeFC_table === 'field_tests' && activeFC_sessionId) {
    const r = (allFieldTests || []).find(x => x.id === activeFC_sessionId) || labtrakFindDraftRow(activeFC_sessionId);
    if (r) return { ...r, _fc_table: 'field_tests' };
  }
  if (activeFC_fieldTestId) {
    const r = (allFieldTests || []).find(x => x.id === activeFC_fieldTestId) || labtrakFindDraftRow(activeFC_fieldTestId);
    if (r) return { ...r, _fc_table: 'field_tests' };
  }
  if (activeFC_table === 'samples' && activeFC_sessionId) {
    const s = (allSamples || []).find(x => x.id === activeFC_sessionId) || labtrakFindDraftRow(activeFC_sessionId);
    if (s && (s.record_kind === 'density_test' || s.record_kind === 'linked' || s.nuclear_data || s.density_data || s.sample_type === 'density_test')) {
      return { ...s, _fc_table: 'samples' };
    }
  }
  return null;
}

function fcGetCachedLinkedSample() {
  const fromDraft = (id) => {
    const row = typeof labtrakFindDraftRow === 'function' ? labtrakFindDraftRow(id) : null;
    if (!row) return null;
    if (row.sample_type || row.record_kind || row.test_category) return row;
    return row;
  };
  if (activeFC_linkedSampleId) {
    return (allSamples || []).find(s => s.id === activeFC_linkedSampleId) || fromDraft(activeFC_linkedSampleId);
  }
  if (activeFC_table === 'samples' && activeFC_sessionId) {
    return (allSamples || []).find(s => s.id === activeFC_sessionId) || fromDraft(activeFC_sessionId);
  }
  const ft = fcGetCachedDensityRecord();
  if (ft?.sample_id) return (allSamples || []).find(s => s.id === ft.sample_id) || fromDraft(ft.sample_id);
  return null;
}

function fcGetCachedHeaderRecord() {
  return fcGetCachedDensityRecord() || fcGetCachedLinkedSample();
}

async function fcGetDensityRecord() {
  if (activeFC_table === 'field_tests' && activeFC_sessionId) {
    return fcFetchRecord(activeFC_sessionId, 'field_tests');
  }
  if (activeFC_fieldTestId) return fcFetchRecord(activeFC_fieldTestId, 'field_tests');
  if (activeFC_table === 'samples' && activeFC_sessionId) {
    const s = await fcFetchRecord(activeFC_sessionId, 'samples');
    if (s && (s.record_kind === 'density_test' || s.record_kind === 'linked' || s.nuclear_data || s.density_data)) return s;
  }
  return null;
}


const FC_LAB_STUB_REMARKS = [
  'FC lab-only field event — no gauge data.',
  'FC linked field event — density + lab bag.',
];

const _fcLastTestNoCache = {};
let _fcOpenTestsCache = { tests: [], lab: [], closed: [] };
let _fcOpenTestsFilter = 'mine';

function fcInvalidateLastTestNumberCache() {
  Object.keys(_fcLastTestNoCache).forEach(k => { delete _fcLastTestNoCache[k]; });
}

function fcJobStorageKey() {
  return fcPrefsKey() + ':job';
}

function fcReadStoredJob() {
  try {
    const raw = localStorage.getItem(fcJobStorageKey());
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (e) { return null; }
}

function fcWriteStoredJob(job) {
  try {
    if (!job) { localStorage.removeItem(fcJobStorageKey()); return; }
    localStorage.setItem(fcJobStorageKey(), JSON.stringify(job));
  } catch (e) {}
}

function fcCaptureJobFromStartForm() {
  const job = {
    contract:   (document.getElementById('fc_s_contract')?.value || '').trim(),
    road:       (document.getElementById('fc_s_road')?.value || '').trim(),
    fa_project: (document.getElementById('fc_s_fa_project')?.value || '').trim(),
    contractor: (document.getElementById('fc_s_contractor')?.value || '').trim(),
    material:   (document.getElementById('fc_s_material')?.value || '').trim(),
    location:   (document.getElementById('fc_s_location')?.value || '').trim(),
    tech:       (document.getElementById('fc_s_tech')?.value || '').trim(),
  };
  if (job.contract || job.road || job.material || job.location) fcWriteStoredJob(job);
  fcRenderTodaysJob();
}

function fcRestoreStoredJob() {
  const job = fcReadStoredJob();
  if (!job) { fcRenderTodaysJob(); return; }
  const set = (id, val) => { const el = document.getElementById(id); if (el && val && !el.value) el.value = val; };
  set('fc_s_contract', job.contract);
  set('fc_s_road', job.road);
  set('fc_s_fa_project', job.fa_project);
  set('fc_s_contractor', job.contractor);
  set('fc_s_material', job.material);
  set('fc_s_location', job.location);
  set('fc_s_tech', job.tech);
  fcRenderTodaysJob();
}

function fcRenderTodaysJob() {
  const bar = document.getElementById('fc_todays_job');
  const label = document.getElementById('fc_todays_job_label');
  if (!bar || !label) return;
  const job = fcReadStoredJob() || {
    contract: (document.getElementById('fc_s_contract')?.value || '').trim(),
    road: (document.getElementById('fc_s_road')?.value || '').trim(),
    tech: (document.getElementById('fc_s_tech')?.value || '').trim(),
  };
  const parts = [job.contract, job.road, job.tech].filter(Boolean);
  if (!parts.length) { bar.style.display = 'none'; return; }
  bar.style.display = '';
  label.textContent = parts.join(' · ');
}

function fcChangeJob() {
  ['fc_s_contract','fc_s_location','fc_s_material','fc_s_road','fc_s_fa_project','fc_s_contractor'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  fcWriteStoredJob(null);
  fcRenderTodaysJob();
  document.getElementById('fc_s_contract')?.focus();
}

async function fcStartNewTestSameJob() {
  fcCaptureJobFromStartForm();
  if (activeFC_sessionId) await clearFC_Session();
  fcRestoreStoredJob();
  fcRenderTodaysJob();
}

function fcGaugeDayKey() {
  return 'fc_gauge_day_' + (currentUser?.id || 'anon');
}

function fcReadGaugeDay() {
  try {
    const raw = localStorage.getItem(fcGaugeDayKey());
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (e) { return null; }
}

function fcWriteGaugeDay(obj) {
  try {
    if (!obj) { localStorage.removeItem(fcGaugeDayKey()); return; }
    localStorage.setItem(fcGaugeDayKey(), JSON.stringify(obj));
  } catch (e) {}
}

function fcGaugeDayPrefill(carry, hasSavedNuclear, today) {
  if (hasSavedNuclear) {
    return { apply: false, serial: '', standardCm: '', operator: '', curveFamily: '', testType: '', warnStaleStandard: false, staleDate: '' };
  }
  if (!carry || typeof carry !== 'object') {
    return { apply: false, serial: '', standardCm: '', operator: '', curveFamily: '', testType: '', warnStaleStandard: false, staleDate: '' };
  }
  const sameDay = carry.date === today;
  return {
    apply: true,
    serial: carry.serial || '',
    standardCm: sameDay ? (carry.standardCm || '') : '',
    operator: carry.operator || '',
    curveFamily: carry.curveFamily || '',
    testType: carry.testType || '',
    warnStaleStandard: !sameDay && !!(carry.date || carry.standardCm),
    staleDate: carry.date || '',
    time: carry.time || '',
  };
}

function fcRenderGaugeCarryLine(pre, carry) {
  const el = document.getElementById('nuc_gauge_carry');
  if (!el) return;
  if (!pre || !pre.apply) { el.style.display = 'none'; el.innerHTML = ''; return; }
  const serial = pre.serial || carry?.serial || '';
  const std = pre.standardCm || '';
  const time = pre.time || carry?.time || '';
  const parts = [];
  if (serial) parts.push('Gauge ' + serial);
  if (std) parts.push('Std count ' + std + (time ? ' at ' + time : ''));
  if (pre.warnStaleStandard) parts.push('Standard count is from ' + (pre.staleDate || 'another day') + "; take today's");
  if (!parts.length) { el.style.display = 'none'; return; }
  el.style.display = '';
  el.innerHTML = parts.join(' · ') + ' <a href="#" onclick="document.getElementById(\'nuc_serial\')?.focus(); return false;">Change</a>';
}

function fcPickNextStep(state) {
  const intent = (state && state.intent) || 'both';
  const hasNuclear = !!(state && state.hasNuclear);
  const hasDensity = !!(state && state.hasDensity);
  const hasLab = !!(state && state.hasLab);
  if (intent === 'lab') {
    if (!hasLab) return { id: 'lab', label: 'Next: label the bag', action: 'lab' };
    return { id: 'done', label: 'Done. Start next test on this job', action: 'new' };
  }
  if (!hasNuclear) return { id: 'nuclear', label: 'Next: enter gauge counts', action: 'nuclear' };
  if (!hasDensity) return { id: 'lb68', label: 'Next: review LB-68', action: 'lb68' };
  if (intent !== 'density' && !hasLab) return { id: 'lab', label: 'Next: label the bag', action: 'lab' };
  return { id: 'done', label: 'Done. Start next test on this job', action: 'new' };
}

function fcResultFromRecord(rec) {
  if (!rec) return null;
  const pct = typeof mapDensityCompactionPct === 'function' ? mapDensityCompactionPct(rec) : null;
  if (pct == null || !isFinite(pct)) return null;
  const required = LT_TENANT.specs.compactionMinPct;
  return { pct: pct, required: required, pass: pct >= required };
}

function fcApprovalStateLabel(rec) {
  if (!rec) return 'No approver set';
  const st = rec.dist_status;
  if (st === 'pending_review' || st === 'pending_final') return 'Sent for sign-off';
  if (st === 'approved') return 'Approved';
  if (st === 'rejected') return 'Rejected';
  try {
    const routes = (typeof _approvalRoutes !== 'undefined' && _approvalRoutes && _approvalRoutes.routes) || [];
    const route = routes.find(r => r && r.id === 'field-compaction');
    if (typeof approvalRouteReady === 'function' && !approvalRouteReady(route)) return 'No approver set';
  } catch (e) {}
  return 'No approver set';
}

function fcRefreshResultStrip() {
  const strip = document.getElementById('fc_result_strip');
  if (!strip) return;
  const rec = typeof fcGetCachedDensityRecord === 'function' ? fcGetCachedDensityRecord() : null;
  const result = fcResultFromRecord(rec);
  if (!result) { strip.style.display = 'none'; strip.innerHTML = ''; return; }
  const badge = result.pass ? 'PASS' : 'FAIL';
  const cls = result.pass ? 'pass' : 'fail';
  const approval = fcApprovalStateLabel(rec);
  strip.style.display = '';
  strip.innerHTML = '<span>' + result.pct.toFixed(1) + '% compaction</span>' +
    '<span>Required ' + result.required + '%</span>' +
    '<span class="fc-result-badge ' + cls + '">' + badge + '</span>' +
    '<span>' + approval + '</span>';
}

function fcRefreshNextStep() {
  const bar = document.getElementById('fc_next_bar');
  const label = document.getElementById('fc_next_bar_label');
  const btn = document.getElementById('fc_next_bar_btn');
  if (!bar) return;
  if (!activeFC_sessionId) { bar.style.display = 'none'; return; }
  const densityRec = typeof fcGetCachedDensityRecord === 'function' ? fcGetCachedDensityRecord() : null;
  const linked = typeof fcGetCachedLinkedSample === 'function' ? fcGetCachedLinkedSample() : null;
  const header = typeof fcGetCachedHeaderRecord === 'function' ? fcGetCachedHeaderRecord() : null;
  const intent = _fcIntent || (typeof fcIntentFromRecord === 'function' ? fcIntentFromRecord(linked || densityRec || header) : 'both');
  const step = fcPickNextStep({
    intent,
    hasNuclear: typeof fcHasNuclearData === 'function' && fcHasNuclearData(densityRec),
    hasDensity: typeof fcHasDensityData === 'function' && fcHasDensityData(densityRec),
    hasLab: typeof fcHasLabSampleSubmitted === 'function' && fcHasLabSampleSubmitted(linked),
  });
  bar.style.display = '';
  bar.dataset.action = step.action;
  if (label) label.textContent = step.label;
  if (btn) btn.textContent = step.action === 'new' ? 'New test, same job' : 'Continue';
}

function fcRunNextStep() {
  const bar = document.getElementById('fc_next_bar');
  const action = bar?.dataset.action || 'nuclear';
  if (action === 'nuclear' && typeof fcOpenNuke === 'function') fcOpenNuke();
  else if (action === 'lb68' && typeof fcOpenLB68 === 'function') fcOpenLB68();
  else if (action === 'lab' && typeof switchFCTab === 'function') switchFCTab('sample');
  else if (action === 'new') fcStartNewTestSameJob();
}

function fcOfflineDraftCount() {
  try {
    const Offline = typeof labtrakOfflineApi === 'function' ? labtrakOfflineApi() : null;
    const ops = typeof offlineQueueGet === 'function' ? offlineQueueGet() : [];
    const samples = Offline ? Offline.queuedDraftRows(ops, 'samples') : [];
    const tests = Offline ? Offline.queuedDraftRows(ops, 'field_tests') : [];
    return samples.concat(tests).filter((row, idx, all) => all.findIndex(r => r.id === row.id) === idx).length;
  } catch (e) { return 0; }
}

function fcUpdateStatusLine() {
  const offline = typeof labtrakSampleCreateIsOffline === 'function' && labtrakSampleCreateIsOffline();
  const n = fcOfflineDraftCount();
  // Field Control and Core Drill each carry the same status line (separate ids).
  [['fc_status_sync', 'fc_status_dot'], ['cd_status_sync', 'cd_status_dot']].forEach(([syncId, dotId]) => {
    const sync = document.getElementById(syncId);
    const dot = document.getElementById(dotId);
    if (dot) dot.classList.toggle('is-offline', !!offline);
    if (sync) {
      if (offline) sync.textContent = n ? ('Offline · ' + n + ' waiting to sync') : 'Offline';
      else sync.textContent = n ? ('Online · ' + n + ' waiting to sync') : 'Online';
    }
  });
}

function fcSampledByIsMine(sampledBy) {
  if (!currentUser) return false;
  const raw = String(sampledBy || '').trim();
  if (!raw) return false;
  const id = String(currentUser.id || '').trim();
  const name = String(currentUser.name || '').trim();
  if (id && raw === id) return true;
  if (name && raw === name) return true;
  const last = name.split(/\s+/).filter(Boolean).pop() || '';
  if (last && raw === last) return true;
  return false;
}

function fcRowDateIsToday(row) {
  const today = labtrakTodayISO();
  const raw = String(row?.date_sampled || row?.test_date || row?.created_at || '');
  return raw.slice(0, 10) === today;
}

function fcSetOpenTestsFilter(mode) {
  _fcOpenTestsFilter = mode === 'all' ? 'all' : 'mine';
  const mine = document.getElementById('fc_open_filter_mine');
  const all = document.getElementById('fc_open_filter_all');
  if (mine) mine.classList.toggle('active', _fcOpenTestsFilter === 'mine');
  if (all) all.classList.toggle('active', _fcOpenTestsFilter === 'all');
  fcRenderOpenTests();
}

function fcFilterOpenTests() {
  fcRenderOpenTests();
}

function fcRenderOpenTests() {
  const list = document.getElementById('fc_open_sessions_list');
  if (!list) return;
  const q = (document.getElementById('fc_resume_testno')?.value || '').trim().toLowerCase();
  const rows = [];
  (_fcOpenTestsCache.tests || []).forEach(ft => {
    const kind = ft.field_workflow === 'core_drill' ? 'Core drill'
      : ft.field_workflow === 'linked' || ft.sample_id ? 'Density + lab' : 'Density only';
    const kindColor = ft.field_workflow === 'core_drill' ? '#c084fc' : 'var(--accent2)';
    const displayNo = ft.field_workflow === 'core_drill'
      ? ('Core #' + (ft.core_no || ft.test_no || '—'))
      : (ft.test_no || '—');
    rows.push({ id: ft.id, no: displayNo, kind, kindColor, contract: ft.contract, location: ft.location, sampledBy: ft.sampled_by, src: ft, qrSample: fcQrSampleForFieldTest(ft) });
  });
  (_fcOpenTestsCache.lab || []).forEach(s => {
    rows.push({ id: s.id, no: s.test_no || '—', kind: 'Lab bag', kindColor: 'var(--green2)', contract: s.contract, location: s.location, sampledBy: s.sampled_by, src: s, qrSample: fcQrResolveSample(s) });
  });
  (_fcOpenTestsCache.closed || []).forEach(r => {
    rows.push({ id: r.id, no: r.test_no || '—', kind: 'Closed density', kindColor: 'var(--muted)', contract: r.contract, location: r.location, sampledBy: r.sampled_by, src: r, qrSample: fcQrSampleForFieldTest(r) });
  });
  let shown = rows;
  if (_fcOpenTestsFilter === 'mine') {
    shown = shown.filter(r => fcSampledByIsMine(r.sampledBy) && fcRowDateIsToday(r.src || {}));
  }
  if (q) {
    shown = shown.filter(r =>
      String(r.no || '').toLowerCase().includes(q) ||
      String(r.contract || '').toLowerCase().includes(q) ||
      String(r.location || '').toLowerCase().includes(q) ||
      String(r.kind || '').toLowerCase().includes(q)
    );
  }
  if (!shown.length) {
    list.innerHTML = '<div style="padding:8px 0;color:var(--muted);">No open tests' +
      (_fcOpenTestsFilter === 'mine' ? ' for you today' : '') +
      ' — start a new test above.</div>';
    return;
  }
  list.innerHTML = shown.map(r =>
    `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 0;border-bottom:1px solid var(--border);">
      <div style="min-width:0;">
        <div style="color:var(--text);font-weight:700;">${r.no} <span style="color:${r.kindColor};font-size:11px;">${r.kind}</span></div>
        <div style="font-size:12px;color:var(--muted);">${r.contract || '—'} · ${r.location || '—'}</div>
      </div>
      <div class="lt-qr-row-actions">
        ${labtrakReprintQrButton(r.qrSample)}
        <button class="btn btn-ghost" style="font-size:12px;padding:6px 12px;flex-shrink:0;" onclick="fcResumeSessionById('${r.id}')">OPEN</button>
      </div>
    </div>`
  ).join('');
}

function fcQrResolveSample(sample) {
  if (!sample || sample.id == null) return null;
  const local = labtrakQrLocalSample(sample.id);
  return local ? { ...sample, ...local } : sample;
}

function fcQrSampleForFieldTest(ft) {
  if (!ft || ft.field_workflow === 'core_drill') return null;
  if (ft.sample_id) {
    const linked = labtrakQrLocalSample(ft.sample_id);
    // The Field Control list can contain a linked sample that has not been cached.
    // Keep the action available online; the click loads that specific sample.
    if (linked) return linked;
    if (navigator.onLine && db) return { id: ft.sample_id, test_no: ft.test_no };
    const stored = labtrakQrStoredSamples().find(s => s && String(s.id) === String(ft.sample_id));
    return stored || null;
  }
  if (ft._fc_table === 'samples') return ft;
  const available = (typeof allSamples !== 'undefined' && allSamples) || [];
  const reverse = available.find(s => s && String(s.field_test_id || '') === String(ft.id) && labtrakQrIsSample(s));
  if (reverse) return reverse;
  const api = labtrakOfflineApi();
  const drafts = api ? api.queuedDraftRows(labtrakQrQueue(), 'samples') : [];
  return drafts.find(s => String(s.field_test_id || '') === String(ft.id) && labtrakQrIsSample(s)) || null;
}

function fcRenderSavedQrSamples() {
  const card = document.getElementById('fc_saved_qr_card');
  if (!card) return;
  const allowed = labtrakCanReprintQr();
  card.style.display = allowed ? '' : 'none';
  if (!allowed || !card.open) return;
  const list = document.getElementById('fc_saved_qr_list');
  const q = String(document.getElementById('fc_saved_qr_search')?.value || '').trim().toLowerCase();
  let rows = labtrakQrAvailableSamples(false);
  if (q) rows = rows.filter(s => [s.test_no, s.contract, s.location, s.material_type, s.sampled_by]
    .some(v => String(v ?? '').toLowerCase().includes(q)));
  rows = labtrakSampleListSort(rows, 'newest');
  const shown = rows.slice(0, 30);
  if (!shown.length) {
    list.innerHTML = '<div class="lt-qr-empty">No samples found on this device.</div>';
    return;
  }
  list.innerHTML = shown.map(s => '<div class="lt-qr-saved-row"><div style="min-width:0;overflow-wrap:anywhere;">'
    + '<strong>' + labtrakQrEsc(s.test_no || 'No number') + '</strong> '
    + '<span>' + (s.test_category === 'aggregate' ? 'Aggregate' : 'Soil') + '</span>'
    + '<div class="lt-qr-saved-meta">' + labtrakQrEsc([s.contract, s.location].filter(Boolean).join(' · ') || '—') + '</div>'
    + '</div>' + labtrakReprintQrButton(s) + '</div>').join('')
    + (rows.length > shown.length ? '<div class="lt-qr-empty">Showing 30 of ' + rows.length + '. Search to find another sample.</div>' : '');
}

function fcShowCachedOpenSessions() {
  const list = document.getElementById('fc_open_sessions_list');
  if (!list || !labtrakCanReprintQr()) return false;
  const tests = (window.allFieldTests || []).filter(ft => ft && (ft.status || 'open') === 'open' && ft.field_workflow !== 'core_drill');
  const ids = new Set(tests.map(ft => String(ft.id)));
  const lab = labtrakQrAvailableSamples(true).filter(s =>
    ['lab_sample', 'linked'].includes(s.record_kind) || s.sample_type === 'Field Control')
    .filter(s => s.status !== 'complete' && (!s.field_test_id || !ids.has(String(s.field_test_id))));
  const closed = (window.allFieldTests || []).filter(r => r && r.status === 'closed' && r.field_workflow !== 'core_drill');
  if (!tests.length && !lab.length && !closed.length) return false;
  _fcOpenTestsCache = { tests, lab, closed };
  fcRenderOpenTests();
  return true;
}

function fcHasLabSampleSubmitted(s) {
  if (!s) return false;
  if (s.sample_type === 'nuclear_placeholder' || s.sample_type === 'aggregate_placeholder' || s.sample_type === 'density_test') return false;
  if (s.record_kind === 'density_test') return false;
  if (s.sample_type !== 'Field Control') return false;
  if (FC_LAB_STUB_REMARKS.indexOf(s.remarks) >= 0) return false;
  return true;
}

function fcHasDensityData(rec) {
  if (!rec?.density_data) return false;
  try {
    const d = typeof rec.density_data === 'string' ? JSON.parse(rec.density_data) : rec.density_data;
    if (Array.isArray(d)) return d.length > 0;
    if (d.rows && Array.isArray(d.rows)) return d.rows.some(r => r && (r.location || r.dry_density || r.density_no));
    return typeof d === 'object' && Object.keys(d).length > 0;
  } catch (e) { return true; }
}

function fcHasNuclearData(rec) {
  if (!rec?.nuclear_data) return false;
  try {
    const d = typeof rec.nuclear_data === 'string' ? JSON.parse(rec.nuclear_data) : rec.nuclear_data;
    return d && typeof d === 'object' && Object.keys(d).length > 0;
  } catch (e) { return true; }
}

function fcUpdateTabStatusIndicators() {
  const densityRec = fcGetCachedDensityRecord();
  const lb = document.getElementById('fc_lb68_status');
  const nuke = document.getElementById('fc_nuke_status');
  if (lb) lb.style.display = fcHasDensityData(densityRec) ? '' : 'none';
  if (nuke) nuke.style.display = fcHasNuclearData(densityRec) ? '' : 'none';
}

async function fcTryInsert(table, record, requestedTestNo, category, writeOpts) {
  let inserted = null;
  let lastError = null;
  let workingRecord = { ...record };
  const offlineCreate = typeof labtrakSampleCreateIsOffline === 'function' && labtrakSampleCreateIsOffline();
  for (let attempt = 0; attempt < 5; attempt++) {
    const rec = { ...workingRecord };
    if (attempt === 0 && requestedTestNo) rec.test_no = requestedTestNo;
    else if (attempt > 0 && !offlineCreate) {
      const next = await getNextTestNumber(category);
      if (next != null) rec.test_no = String(next);
    }
    const { data, error, queued } = await dbWrite(table, 'insert', rec, null, writeOpts);
    if (!error) { inserted = data; if (queued) inserted._offline = true; break; }
    lastError = error;
    const msg = (error.message || '').toLowerCase();
    if (fcIsSchemaCacheColumnError(error.message)) {
      const col = fcParseSchemaCacheColumn(error.message);
      if (col && Object.prototype.hasOwnProperty.call(workingRecord, col)) {
        delete workingRecord[col];
        continue;
      }
      if (table === 'samples') {
        FC_SAMPLE_OPTIONAL_KEYS.forEach(k => delete workingRecord[k]);
        continue;
      }
    }
    if (!msg.includes('duplicate') && !msg.includes('unique') && !msg.includes('conflict')) break;
  }
  if (!inserted && lastError) throw lastError;
  return inserted;
}

function fcGetCoreStartNoFromInput(el) {
  if (!el) return '1';
  const val = (el.value || '').trim();
  if (val) return val;
  return (el.placeholder || '1').trim() || '1';
}

function fcGetCoreSessionDisplayNo() {
  return activeFC_coreNo || activeFC_testNo || '—';
}

function fcRowIsDraft(row) {
  const Offline = labtrakOfflineApi();
  return !!(Offline && Offline.isDraftRow(row));
}

function fcActivateSession({ intent, category, primary, table, linkedSample, fieldTest, coreNo }) {
  primary._fc_intent = intent;
  primary._fc_table = table;
  activeFC_sessionId = primary.id;
  activeFC_testNo = primary.test_no || '';
  activeFC_coreNo = intent === 'core'
    ? (coreNo || primary.core_no || primary.test_no || null)
    : null;
  activeFC_table = table;
  activeFC_linkedSampleId = linkedSample?.id || null;
  activeFC_fieldTestId = fieldTest?.id || (table === 'field_tests' ? primary.id : null);
  _fcIntent = intent;
  const keepOffLiveList = (row) => fcRowIsDraft(row);
  if (table === 'samples') {
    if (!keepOffLiveList(primary) && !(allSamples || []).find(s => s.id === primary.id)) allSamples.unshift(primary);
  } else if (!keepOffLiveList(primary) && !(allFieldTests || []).find(r => r.id === primary.id)) {
    allFieldTests.unshift(primary);
  }
  if (linkedSample && !keepOffLiveList(linkedSample) && !(allSamples || []).find(s => s.id === linkedSample.id)) {
    allSamples.unshift(linkedSample);
  }
  if (fieldTest && fieldTest.id !== primary.id && !keepOffLiveList(fieldTest) && !(allFieldTests || []).find(r => r.id === fieldTest.id)) {
    allFieldTests.unshift(fieldTest);
  }
  if (intent === 'core') fcLoadSessionCores(primary.id);
  fcPrefillSampleForm(linkedSample || primary);
  if (intent === 'core') {
    fcPrefillCoreLogContract(primary.contract);
    fcSetModuleMode('core');
    return;
  }
  fcApplyCategoryToTabs(category);
  fcApplyIntentToTabs(intent, category);
  document.getElementById('fc_start_state').style.display = 'none';
  document.getElementById('fc_active_state').style.display = '';
  const lo = document.getElementById('fc_labonly_state');
  if (lo) lo.style.display = 'none';
  _fcLabonlyOpen = false;
  if (typeof fcSyncPulledBagButtons === 'function') fcSyncPulledBagButtons();
  updateFCSessionBanner();
}

async function fcResolveDensityRecordFromSample(sample) {
  if (!sample) return null;
  if (sample.field_test_id) {
    const ft = await fcFetchRecord(sample.field_test_id, 'field_tests');
    if (ft) return { ...ft, test_no: sample.test_no || ft.test_no, _fc_table: 'field_tests', _linked_sample_id: sample.id };
  }
  if (sample.record_kind === 'density_test' || sample.sample_type === 'density_test' || sample.nuclear_data || sample.density_data) {
    return { ...sample, _fc_table: 'samples' };
  }
  return null;
}

// ── Session banner ────────────────────────────────────────────
function updateFCSessionBanner() {
  const banner = document.getElementById('fc_session_banner');
  const label  = document.getElementById('fc_session_testno');
  const meta   = document.getElementById('fc_session_meta');
  if (!banner || !label) return;
  const header = fcGetCachedHeaderRecord();
  const densityRec = fcGetCachedDensityRecord();
  const linkedSample = fcGetCachedLinkedSample();
  const draftOpen = fcRowIsDraft(header) || fcRowIsDraft(densityRec) || fcRowIsDraft(linkedSample);
  if (!activeFC_sessionId && !activeFC_testNo) {
    banner.style.display = 'none';
    return;
  }
  const intent = _fcIntent || header?._fc_intent || fcIntentFromRecord(linkedSample || densityRec || header);
  if (intent === 'core') {
    // Core sessions live in the Core Drill module; Field Control only shows a resume notice.
    banner.style.display = 'none';
    fcSyncCoreOpenNotice();
    return;
  }
  banner.style.display = 'flex';
  if (intent === 'core') label.textContent = 'Core #' + fcGetCoreSessionDisplayNo();
  else if (activeFC_testNo) label.textContent = activeFC_testNo;
  else if (draftOpen) label.textContent = 'No number';
  else label.textContent = '—';

  if (meta && header) {
    meta.innerHTML = [
      header.contract   ? `<span>${header.contract}</span>` : '',
      header.location   ? `<span>${header.location}</span>` : '',
      header.material_type ? `<span>${header.material_type}</span>` : '',
      header.sampled_by ? `<span>Tech: ${header.sampled_by}</span>` : '',
    ].filter(Boolean).join('<br>');
  }

  const chk = document.getElementById('fc_session_checklist');
  if (chk) {
    const hasDensity = fcHasDensityData(densityRec);
    const hasNuke    = fcHasNuclearData(densityRec);
    const hasSample  = fcHasLabSampleSubmitted(linkedSample);
    const items = [];
    if (intent === 'core') {
      const coreCount = (activeFC_sessionCores || []).length;
      items.push(`<span class="fc-session-chip${coreCount ? ' is-on' : ''}" title="Cores logged">${coreCount} CORE${coreCount===1?'':'S'}</span>`);
    } else {
      if (intent !== 'lab') {
        items.push(`<span class="fc-session-chip${hasDensity ? ' is-on' : ''}" title="LB-68 compaction">${hasDensity?'✓':' '} LB-68</span>`);
        items.push(`<span class="fc-session-chip${hasNuke ? ' is-on' : ''}" title="Nuclear shot">${hasNuke?'✓':' '} NUCLEAR</span>`);
      }
      items.push(`<span class="fc-session-chip${hasSample ? ' is-on' : ''}" title="Lab bag">${hasSample?'✓':' '} BAG</span>`);
    }
    chk.innerHTML = items.join('');
  }

  const badge = document.getElementById('fc_intent_badge');
  if (badge) {
    const labels = { density: '<i class="lti lti-nuclear-gauge" aria-hidden="true"></i> DENSITY TEST — bag optional', lab: '<i class="lti lti-flask-conical" aria-hidden="true"></i> LAB SAMPLE ONLY — no gauge', both: '<i class="lti lti-zap" aria-hidden="true"></i> DENSITY + LAB — fill gauge tabs and submit sample below', core: '◇ CORE DRILL — log pavement cores with GPS and thickness' };
    badge.innerHTML = labels[intent] || '';
    badge.style.display = intent ? '' : 'none';
  }
  const qrBox = document.getElementById('fc_session_reprint_qr');
  if (qrBox) {
    let qrSample = linkedSample ? fcQrResolveSample(linkedSample) : null;
    if (!labtrakQrIsSample(qrSample) && densityRec) qrSample = fcQrSampleForFieldTest(densityRec);
    qrBox.innerHTML = labtrakReprintQrButton(qrSample);
  }
  fcUpdateTabStatusIndicators();
  if (typeof fcRefreshResultStrip === 'function') fcRefreshResultStrip();
  if (typeof fcRefreshNextStep === 'function') fcRefreshNextStep();
  if (typeof fcUpdateStatusLine === 'function') fcUpdateStatusLine();
}

// ── Auto-fill technician name on all forms ────────────────────
function _autoFillTech() {
  if (!currentUser) return;
  const ln = (currentUser.name || '').split(' ').pop(); // last name
  const fill = function(id) { const el = document.getElementById(id); if (el && !el.value) el.value = ln; };
  fill('f_sampled_by');  // field soil form
  fill('a_sampled_by');  // field agg form
  fill('fc_s_tech');     // field comp start form
  fill('fc_cd_tech');    // core drill start form
  fill('ci_sampled_by'); // concrete intake
}

// ── Show correct FC state (start vs active) ───────────────────
function initFC_View() {
  fcInitFamilyCurves();
  const startEl  = document.getElementById('fc_start_state');
  const activeEl = document.getElementById('fc_active_state');
  if (!startEl || !activeEl) return;
  if (typeof _fcModuleMode === 'string' && _fcModuleMode !== 'event') {
    fcSetModuleMode(_fcModuleMode);
    return;
  }
  const today = labtrakTodayISO();
  const dateEl = document.getElementById('fc_s_date');
  if (dateEl) dateEl.value = today;
  const cdDateEl = document.getElementById('fc_cd_date');
  if (cdDateEl) cdDateEl.value = today;
  // Pre-fill tech name from logged-in user
  _autoFillTech();
  if (activeFC_testNo && activeFC_sessionId && !fcCoreSessionOpen()) {
    startEl.style.display  = 'none';
    activeEl.style.display = '';
    const header = fcGetCachedHeaderRecord() || fcGetCachedLinkedSample();
    const linked = fcGetCachedLinkedSample();
    const densityRec = fcGetCachedDensityRecord();
    const intent = _fcIntent || fcIntentFromRecord(linked || densityRec || header);
    if (intent === 'core' || densityRec?.field_workflow === 'core_drill') {
      fcLoadSessionCores(activeFC_sessionId);
    }
    const cat = (header || linked || densityRec)?.test_category || 'soil';
    fcApplyCategoryToTabs(cat);
    fcApplyIntentToTabs(intent, cat);
    updateFCSessionBanner();
  } else {
    startEl.style.display  = '';
    activeEl.style.display = 'none';
    document.getElementById('fc_session_banner').style.display = 'none';
    // Reset user-touched flag and load the tracker each time we enter the start state
    const tnInput = document.getElementById('fc_s_testno');
    if (tnInput) {
      tnInput.value = '';
      delete tnInput.dataset.userTouched;
    }
    fcRestoreStoredJob();
    fcRenderTodaysJob();
    fcUpdateStatusLine();
    loadFCStartTracker();
    loadDensityRecords();
    loadOpenFieldSessions();
    fcRefreshCoreSessionNo();
    fcRestorePrefs();
  }
  fcSyncCoreOpenNotice();
}

// A core session is open somewhere (Core Drill module): Field Control shows one resume line, nothing else.
function fcSyncCoreOpenNotice() {
  const el = document.getElementById('fc_core_open_notice');
  if (el) el.style.display = fcCoreSessionOpen() ? '' : 'none';
}

// ── FC user prefs — persist last-used intent + category ───────
// Keyed to currentUser.id so each tech keeps their own default,
// and the same default follows that person to any browser.

function fcPrefsKey() {
  const uid = currentUser?.id || 'anon';
  return 'fc_prefs_' + uid;
}

let _fcPrefsByUser = {};
function fcSavePrefs(intent, category) {
  try {
    const prefs = { intent, category, saved: new Date().toISOString() };
    localStorage.setItem(fcPrefsKey(), JSON.stringify(prefs));
    const uid = (currentUser && currentUser.id) || '';
    if (uid) {
      _fcPrefsByUser[uid] = prefs;
      sharedOfficeSave('fc_prefs', { byUser: _fcPrefsByUser });
    }
  } catch(e) { /* storage blocked — silent fail */ }
}

function fcRestorePrefs() {
  try {
    const raw = localStorage.getItem(fcPrefsKey());
    if (!raw) return;
    const prefs = JSON.parse(raw);
    // Restore category
    if (prefs.category) {
      const catEl = document.getElementById('fc_s_category');
      if (catEl) {
        catEl.value = prefs.category;
        if (typeof fcOnCategoryChange === 'function') fcOnCategoryChange();
      }
    }
    // Buttons replace the intent tiles — nothing to pre-select. Keep category only.
  } catch(e) { /* corrupt prefs — ignore */ }
}

// ── Intent picker helper ──────────────────────────────────────
let _fcIntent = ''; // 'density' | 'lab' | 'both' | 'core'
let _fcPendingCoreDrillNav = false;

function fcSetIntent(intent, fromRestore = false) {
  _fcIntent = intent;
  const intentInput = document.getElementById('fc_s_intent');
  if (intentInput) intentInput.value = intent;
  ['density','lab','both'].forEach(k => {
    const btn = document.getElementById('fc_intent_' + k);
    if (!btn) return;
    const active = !!intent && k === intent;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  if (!fromRestore) {
    const hint = document.getElementById('fc_intent_last_hint');
    if (hint) hint.style.display = 'none';
  }
}

// ── Start a new field event (Option B) ───────────────────────
async function startFC_Session(kind) {
  if (kind) {
    _fcIntent = kind;
    const intentInput = document.getElementById('fc_s_intent');
    if (intentInput) intentInput.value = kind;
  }
  const intent = (kind || document.getElementById('fc_s_intent')?.value || _fcIntent || '').trim();
  if (!intent) { showToast('Tap Density test or Lab sample', 'error'); return; }
  if (intent === 'core' || fcCoreSessionOpen()) {
    showToast(fcCoreSessionOpen() ? 'Finish the open core session in Core Drill first.' : 'Core Drill is its own module.', 'info');
    fcSetModuleMode('core');
    return;
  }

  const category = (document.getElementById('fc_s_category')?.value || 'soil');
  const _tnEl    = document.getElementById('fc_s_testno');
  const offlineCreate = typeof labtrakSampleCreateIsOffline === 'function' && labtrakSampleCreateIsOffline();
  const requestedTestNo = offlineCreate
    ? (_tnEl?.value || '').trim()
    : (_tnEl?.value || _tnEl?.placeholder || '').trim();
  const today    = labtrakTodayISO();
  const draftGroup = labtrakDraftGroup();
  const writeOpts = { group: draftGroup };

  const headerData = {
    test_category: category,
    contract:      (document.getElementById('fc_s_contract')?.value  || '').trim() || null,
    road:          (document.getElementById('fc_s_road')?.value      || '').trim() || null,
    fa_project:    (document.getElementById('fc_s_fa_project')?.value || '').trim() || null,
    contractor:    (document.getElementById('fc_s_contractor')?.value || '').trim() || null,
    location:      (document.getElementById('fc_s_location')?.value  || '').trim() || null,
    material_type: (document.getElementById('fc_s_material')?.value  || '').trim() || null,
    sampled_by:    (document.getElementById('fc_s_tech')?.value      || '').trim() || null,
    date_sampled:  document.getElementById('fc_s_date')?.value || today,
  };

  fcSavePrefs(intent, category);

  const btn = document.getElementById('fc_density_start') || document.querySelector('#fc_start_state .btn-primary');
  if (btn) { btn.textContent = 'Creating…'; btn.disabled = true; }

  let fieldTestRow = null;
  let sampleRow = null;
  let lastError = null;

  try {
    if (intent === 'density' || intent === 'both') {
      fieldTestRow = await fcTryInsert('field_tests', {
        ...headerData,
        field_workflow: intent === 'both' ? 'linked' : 'density_only',
        test_date: headerData.date_sampled,
      }, requestedTestNo, category, writeOpts);
    }

    if (intent === 'lab' || intent === 'both') {
      const samplePayload = {
        ...headerData,
        sample_type: 'Field Control',
        status: 'pending',
        record_kind: intent === 'lab' ? 'lab_sample' : 'linked',
        remarks: intent === 'lab'
          ? FC_LAB_STUB_REMARKS[0]
          : FC_LAB_STUB_REMARKS[1],
      };
      if (fieldTestRow?.id) samplePayload.field_test_id = fieldTestRow.id;
      sampleRow = await fcTryInsert('samples', samplePayload, requestedTestNo, category, writeOpts);
    }

    if (intent === 'density' && !fieldTestRow) {
      sampleRow = await fcTryInsert('samples', {
        ...headerData,
        sample_type: 'density_test',
        status: 'pending',
        record_kind: 'density_test',
        remarks: 'FC density-only field event — not queued for lab.',
      }, requestedTestNo, category, writeOpts);
    }

    if (intent === 'both' && fieldTestRow && sampleRow) {
      const { error } = await dbWrite('field_tests', 'update', { sample_id: sampleRow.id }, fieldTestRow.id, writeOpts);
      if (!error) {
        fieldTestRow.sample_id = sampleRow.id;
        sampleRow.field_test_id = fieldTestRow.id;
        fcCacheRecord('field_tests', fieldTestRow.id, { sample_id: sampleRow.id });
        fcCacheRecord('samples', sampleRow.id, { field_test_id: fieldTestRow.id });
      }
    }
  } catch (e) {
    lastError = e;
  }

  if (btn) { btn.innerHTML = (typeof fcDensityStartBtnHtml === 'function' ? fcDensityStartBtnHtml() : 'Density test'); btn.disabled = false; }

  let primary = null;
  let table = 'samples';
  if (intent === 'density') {
    if (fieldTestRow) { primary = fieldTestRow; table = 'field_tests'; }
    else if (sampleRow) { primary = sampleRow; table = 'samples'; }
  } else if (intent === 'lab') {
    primary = sampleRow;
    table = 'samples';
  } else {
    if (fieldTestRow) { primary = fieldTestRow; table = 'field_tests'; }
    else if (sampleRow) { primary = sampleRow; table = 'samples'; }
  }

  if (!primary) {
    showToast('Could not start session: ' + (lastError?.message || 'unknown error'), 'error');
    return;
  }

  fcActivateSession({
    intent,
    category,
    primary,
    table,
    linkedSample: intent === 'both' ? sampleRow : (intent === 'lab' ? primary : null),
    fieldTest: fieldTestRow,
  });

  const queuedPrimary = fcRowIsDraft(primary) || fcRowIsDraft(sampleRow) || fcRowIsDraft(fieldTestRow);
  if (queuedPrimary) {
    showToast(primary.test_no
      ? ('Saved on this device as ' + primary.test_no + '. Other devices see it after a successful push.')
      : 'Saved on this device. Other devices see it after a successful push.', 'info');
    if (typeof renderLabtrakOfflineDrafts === 'function') renderLabtrakOfflineDrafts();
  } else {
    showToast(`Test No. ${primary.test_no} started — ${intent === 'density' ? 'Density only' : intent === 'lab' ? 'Lab sample only' : 'Density + lab'} (${category})`, 'success');
  }
  fcCaptureJobFromStartForm();
  if (typeof fcInvalidateLastTestNumberCache === 'function') fcInvalidateLastTestNumberCache();
  if (typeof fieldGuideAdvanceTo === 'function') {
    if (intent === 'lab') fieldGuideAdvanceTo('lab-form');
    else fieldGuideAdvanceTo('nuclear');
  }
}

let _fcLabonlyOpen = false;
let _fcLabonlyPurpose = 'source_approval';
let _fcLabonlyProject = null;
let _fcLabonlyRef = { project: null, ambiguous: false, message: null };
let _fcLabonlySource = '';
let _fcLabonlyMaterial = '';
let _fcLabonlyWhereKind = 'Stockpile';
let _fcLabonlyProjects = [];
let _fcLabonlySourceRows = [];
let _fcLabonlySourceOfflineFrom = null;
let _fcLabonlyAddingBag = false;

function fcLabonlyPurposeKey() {
  return (typeof fcPrefsKey === 'function' ? fcPrefsKey() : 'fc_prefs_anon') + ':labonly_purpose';
}

function fcReadLabonlyPurpose() {
  try {
    const v = localStorage.getItem(fcLabonlyPurposeKey());
    if (v === 'source_approval' || v === 'borrow' || v === 'aggregate' || v === 'other') return v;
  } catch (e) {}
  return 'source_approval';
}

function fcWriteLabonlyPurpose(purpose) {
  try { localStorage.setItem(fcLabonlyPurposeKey(), purpose); } catch (e) {}
}

function fcStartDensityTest() {
  if (typeof fcSetIntent === 'function') fcSetIntent('density');
  return startFC_Session('density');
}

function fcSyncPulledBagButtons() {
  const show = _fcIntent === 'density' && !activeFC_linkedSampleId;
  document.querySelectorAll('.fc-pulled-bag-btn').forEach(btn => {
    btn.style.display = show ? '' : 'none';
  });
}

function fcShowLabonlyState(show) {
  _fcLabonlyOpen = !!show;
  const lo = document.getElementById('fc_labonly_state');
  const startEl = document.getElementById('fc_start_state');
  const activeEl = document.getElementById('fc_active_state');
  if (lo) lo.style.display = show ? '' : 'none';
  if (show) {
    if (startEl) startEl.style.display = 'none';
    if (activeEl) activeEl.style.display = 'none';
  } else {
    if (startEl && !(activeFC_testNo && activeFC_sessionId)) startEl.style.display = '';
  }
}

async function fcOpenLabonlyPanel(opts) {
  opts = opts || {};
  fcShowLabonlyState(true);
  const form = document.getElementById('fc_labonly_form');
  const saved = document.getElementById('fc_labonly_saved');
  if (form) form.style.display = '';
  if (saved) saved.style.display = 'none';
  _fcLabonlyPurpose = opts.purpose || fcReadLabonlyPurpose();
  _fcLabonlySource = opts.source || '';
  _fcLabonlyMaterial = '';
  _fcLabonlyWhereKind = 'Stockpile';
  const catEl = document.getElementById('fc_s_category');
  const carried = (catEl && catEl.value) || 'soil';
  const switchEl = document.getElementById('fc_labonly_cat');
  if (switchEl && !_fcLabonlyPurpose) switchEl.value = carried;
  if (switchEl && (_fcLabonlyPurpose === 'source_approval' || _fcLabonlyPurpose === 'other')) {
    if (!switchEl.value) switchEl.value = carried;
  }
  const srcInp = document.getElementById('fc_labonly_source');
  if (srcInp && _fcLabonlySource) srcInp.value = _fcLabonlySource;
  const whereText = document.getElementById('fc_labonly_where_text');
  if (whereText) whereText.value = '';
  const techEl = document.getElementById('fc_labonly_tech');
  const startTech = document.getElementById('fc_s_tech');
  if (techEl && !techEl.value) techEl.value = (startTech && startTech.value) || (typeof currentUser !== 'undefined' && currentUser && currentUser.name) || '';
  const dateEl = document.getElementById('fc_labonly_date');
  if (dateEl && !dateEl.value) dateEl.value = labtrakTodayISO();
  fcLabonlyPaintPurpose();
  await fcLabonlyLoadPickers();
  fcLabonlyApplyPurposeDefaults();
  fcLabonlyPaintProjects();
  fcLabonlyPaintSources();
  fcLabonlyPaintMaterials();
  fcLabonlyPaintWhere();
}

function fcCloseLabonlyPanel() {
  fcShowLabonlyState(false);
}

function fcLabonlyPaintPurpose() {
  ['source_approval', 'borrow', 'aggregate', 'other'].forEach(p => {
    const btn = document.getElementById('fc_labonly_purpose_' + p);
    if (btn) btn.classList.toggle('is-on', p === _fcLabonlyPurpose);
  });
  const catWrap = document.getElementById('fc_labonly_cat_wrap');
  if (catWrap) catWrap.style.display = (_fcLabonlyPurpose === 'source_approval' || _fcLabonlyPurpose === 'other') ? '' : 'none';
  if (_fcLabonlyPurpose === 'borrow') {
    const switchEl = document.getElementById('fc_labonly_cat');
    if (switchEl) switchEl.value = 'soil';
  }
  if (_fcLabonlyPurpose === 'aggregate') {
    const switchEl = document.getElementById('fc_labonly_cat');
    if (switchEl) switchEl.value = 'aggregate';
  }
}

function fcLabonlySetPurpose(purpose) {
  _fcLabonlyPurpose = purpose;
  fcWriteLabonlyPurpose(purpose);
  fcLabonlyPaintPurpose();
  fcLabonlyApplyPurposeDefaults();
  fcLabonlyPaintProjects();
}

function fcLabonlyApplyPurposeDefaults() {
  const job = typeof fcReadStoredJob === 'function' ? fcReadStoredJob() : null;
  const jobContract = job && job.contract;
  const def = fcLabonlyDefaultProject(_fcLabonlyPurpose, _fcLabonlyProjects, _fcLabonlyRef.project, jobContract);
  _fcLabonlyProject = def;
  fcLabonlyPaintChartLine();
}

async function fcLabonlyLoadPickers() {
  _fcLabonlyProjects = [];
  if (typeof allProjects !== 'undefined' && allProjects && allProjects.length) {
    _fcLabonlyProjects = allProjects.slice();
  } else {
    try {
      if (typeof db !== 'undefined' && db) {
        const { data, error } = await db.from('projects').select('id,contract,road,description,contractor,deleted_at');
        if (!error && data) _fcLabonlyProjects = data;
      }
    } catch (e) {
      _fcLabonlyProjects = [];
    }
  }
  if (!_fcLabonlyProjects.length) {
    const cached = srcReadProjectsPickerCache();
    if (cached && cached.rows) _fcLabonlyProjects = cached.rows;
  } else {
    srcWriteProjectsPickerCache(_fcLabonlyProjects);
  }
  _fcLabonlyRef = srcFindReferenceProject(_fcLabonlyProjects);
  const warn = document.getElementById('fc_labonly_ref_warn');
  if (warn) {
    warn.style.display = _fcLabonlyRef.ambiguous ? '' : 'none';
    warn.textContent = _fcLabonlyRef.message || '';
  }
  _fcLabonlySourceRows = [];
  _fcLabonlySourceOfflineFrom = null;
  try {
    const got = await srcGetSourceRows();
    _fcLabonlySourceRows = (got && got.rows) || [];
    _fcLabonlySourceOfflineFrom = (got && got.offlineFrom) || null;
  } catch (e) {
    const cached = typeof srcCacheRead === 'function' ? srcCacheRead() : null;
    if (cached) {
      _fcLabonlySourceRows = cached.rows || [];
      _fcLabonlySourceOfflineFrom = cached.at || null;
    }
  }
}

function fcLabonlyPaintProjects() {
  const list = document.getElementById('fc_labonly_project_list');
  if (list) list.innerHTML = fcLabonlyRenderProjectHtml(_fcLabonlyProjects, _fcLabonlyProject && _fcLabonlyProject.id, _fcLabonlyRef.project);
  fcLabonlyPaintChartLine();
}

function fcLabonlyPaintChartLine() {
  const line = document.getElementById('fc_labonly_project_line');
  if (!line) return;
  const isRef = !!(
    _fcLabonlyProject && _fcLabonlyRef.project
    && srcContractsEqual(_fcLabonlyProject.contract, _fcLabonlyRef.project.contract)
  );
  line.textContent = fcLabonlyChartLine(isRef);
}

function fcLabonlySelectProject(id) {
  _fcLabonlyProject = (_fcLabonlyProjects || []).find(p => String(p.id) === String(id)) || null;
  fcLabonlyPaintProjects();
}

function fcLabonlyPaintSources() {
  const qEl = document.getElementById('fc_labonly_source');
  const list = document.getElementById('fc_labonly_source_list');
  const note = document.getElementById('fc_labonly_offline');
  if (list) {
    list.innerHTML = fcLabonlyRenderSourceHtml(
      _fcLabonlySourceRows,
      qEl ? qEl.value : _fcLabonlySource,
      _fcLabonlySourceOfflineFrom
    );
  }
  if (note) {
    if (_fcLabonlySourceOfflineFrom) {
      note.style.display = '';
      const day = typeof srcCacheDay === 'function' ? srcCacheDay(_fcLabonlySourceOfflineFrom) : '';
      note.textContent = '(offline copy from ' + day + ')';
    } else {
      note.style.display = 'none';
    }
  }
  if (_fcLabonlySource) fcLabonlyShowSourceLine(_fcLabonlySource);
}

function fcLabonlySelectSource(name) {
  _fcLabonlySource = name || '';
  const inp = document.getElementById('fc_labonly_source');
  if (inp) inp.value = _fcLabonlySource;
  fcLabonlyShowSourceLine(_fcLabonlySource);
  const list = document.getElementById('fc_labonly_source_list');
  if (list) list.style.display = 'none';
}

function fcLabonlyShowSourceLine(name) {
  const el = document.getElementById('fc_labonly_source_line');
  const inp = document.getElementById('fc_labonly_source');
  if (inp && typeof srcShowApprovalLine === 'function') {
    srcShowApprovalLine(inp, name);
  }
  if (el && !document.getElementById('fc_labonly_source_src_status')) {
    const rows = (_fcLabonlySourceRows || []).filter(r =>
      (typeof srcStockpileKey === 'function' ? srcStockpileKey(r.stockpile_location) : String(r.stockpile_location || '').toLowerCase())
      === (typeof srcStockpileKey === 'function' ? srcStockpileKey(name) : String(name || '').toLowerCase())
    );
    if (!rows.length) { el.textContent = ''; return; }
    const worst = srcWorstForSource(rows);
    const st = worst && worst.status;
    const mat = (worst && worst.row && worst.row.material_type) || '';
    if (st === 'expired') el.textContent = 'Approval: expired ' + (typeof srcMdy === 'function' ? srcMdy(worst.row.expire_date) : '') + ' for ' + mat;
    else if (st === 'failed') el.textContent = 'Approval: failed for ' + mat;
    else if (st === 'expiring') el.textContent = 'Approval: expiring ' + srcMdy(worst.row.expire_date) + ' for ' + mat;
    else if (st === 'approved') el.textContent = 'Approval: approved until ' + srcMdy(worst.row.expire_date) + ' for ' + mat;
    else el.textContent = 'Approval: no test' + (mat ? ' for ' + mat : '');
  }
}

function fcLabonlyPaintMaterials() {
  const wrap = document.getElementById('fc_labonly_material_chips');
  if (!wrap) return;
  const mats = (typeof srcDefaultMaterials === 'function' ? srcDefaultMaterials() : []).map(m => m.name);
  const esc = typeof srcEsc === 'function' ? srcEsc : (s => String(s || ''));
  const all = mats.concat(['Other…']);
  wrap.innerHTML = all.map(name => {
    const on = (_fcLabonlyMaterial === name) || (name === 'Other…' && _fcLabonlyMaterial === '__other__');
    return '<button type="button" class="fc-labonly-chip' + (on ? ' is-on' : '') + '" data-mat="' + esc(name) + '" onclick="fcLabonlySetMaterial(this.getAttribute(\'data-mat\'))">' + esc(name) + '</button>';
  }).join('');
  const other = document.getElementById('fc_labonly_material_other');
  if (other) other.style.display = _fcLabonlyMaterial === '__other__' ? '' : 'none';
}

function fcLabonlySetMaterial(name) {
  _fcLabonlyMaterial = name === 'Other…' ? '__other__' : name;
  fcLabonlyPaintMaterials();
}

function fcLabonlyPaintWhere() {
  ['Stockpile', 'Face', 'Station'].forEach(k => {
    const btn = document.getElementById('fc_labonly_where_' + k.toLowerCase());
    if (btn) btn.classList.toggle('is-on', k === _fcLabonlyWhereKind);
  });
}

function fcLabonlySetWhere(kind) {
  _fcLabonlyWhereKind = kind;
  fcLabonlyPaintWhere();
}

function fcLabonlyCurrentCategory() {
  const switchEl = document.getElementById('fc_labonly_cat');
  const startCat = document.getElementById('fc_s_category');
  return fcLabonlyCategoryForPurpose(
    _fcLabonlyPurpose,
    switchEl && switchEl.value,
    startCat && startCat.value
  );
}

function fcLabonlyCurrentMaterial() {
  if (_fcLabonlyMaterial === '__other__') {
    const other = document.getElementById('fc_labonly_material_other');
    return (other && other.value || '').trim();
  }
  return _fcLabonlyMaterial || '';
}

async function fcSaveLabonlySample() {
  const srcInp = document.getElementById('fc_labonly_source');
  const source = ((srcInp && srcInp.value) || _fcLabonlySource || '').trim();
  const whereText = (document.getElementById('fc_labonly_where_text') || {}).value || '';
  const tech = (document.getElementById('fc_labonly_tech') || {}).value || '';
  const date = (document.getElementById('fc_labonly_date') || {}).value || labtrakTodayISO();
  const job = typeof fcReadStoredJob === 'function' ? fcReadStoredJob() : null;
  let isRef = false;
  if (_fcLabonlyProject && _fcLabonlyRef.project && !_fcLabonlyRef.ambiguous) {
    isRef = srcContractsEqual(_fcLabonlyProject.contract, _fcLabonlyRef.project.contract);
  }
  if (_fcLabonlyRef.ambiguous) isRef = false;
  if (!_fcLabonlyRef.project && !srcReadReferenceProjectCache()) isRef = false;
  const payload = fcBuildLabonlyPayload({
    purpose: _fcLabonlyPurpose,
    category: fcLabonlyCurrentCategory(),
    project: _fcLabonlyProject,
    isReference: isRef,
    jobContract: (!_fcLabonlyProject && job && job.contract) ? job.contract : null,
    source: source,
    material: fcLabonlyCurrentMaterial(),
    whereKind: _fcLabonlyWhereKind,
    whereText: whereText,
    tech: tech,
    date: date
  });
  const btn = document.getElementById('fc_labonly_save');
  if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
  let row = null;
  let lastError = null;
  try {
    const category = payload.test_category;
    const offlineCreate = typeof labtrakSampleCreateIsOffline === 'function' && labtrakSampleCreateIsOffline();
    let requested = '';
    if (!offlineCreate && typeof getNextTestNumber === 'function') {
      const next = await getNextTestNumber(category);
      if (next != null) requested = String(next);
    }
    const insertFn = async function (p) {
      const rec = Object.assign({}, p);
      if (requested) rec.test_no = requested;
      return dbWrite('samples', 'insert', rec, null, { group: typeof labtrakDraftGroup === 'function' ? labtrakDraftGroup() : undefined });
    };
    const result = await fcInsertLabonlySample(payload, insertFn);
    if (result && result.error) lastError = result.error;
    else row = result && (result.data || result);
    if (row && result && result.queued) row._offline = true;
  } catch (e) {
    lastError = e;
  }
  if (btn) { btn.disabled = false; btn.textContent = 'Save lab sample'; }
  if (!row) {
    if (typeof showToast === 'function') showToast('Could not save lab sample: ' + ((lastError && lastError.message) || 'unknown error'), 'error');
    return null;
  }
  if (typeof fcInvalidateLastTestNumberCache === 'function') fcInvalidateLastTestNumberCache();
  fcLabonlyShowSaved(row, _fcLabonlyProject, isRef);
  try { if (typeof showQR === 'function') showQR(row); } catch (e) {}
  return row;
}

function fcLabonlyShowSaved(sample, project, isRef) {
  const form = document.getElementById('fc_labonly_form');
  const saved = document.getElementById('fc_labonly_saved');
  if (form) form.style.display = 'none';
  if (saved) saved.style.display = '';
  const line = document.getElementById('fc_labonly_saved_line');
  const projLabel = (project && (project.contract || srcProjectCardName(project))) || 'no project';
  let text = 'Lab sample saved · Test No. ' + (sample && sample.test_no || '') + ' · ' + projLabel;
  if (isRef) text += ' · will update the chart when approved';
  if (line) line.textContent = text;
  const qrBox = document.getElementById('fc_labonly_reprint_qr');
  if (qrBox) qrBox.innerHTML = labtrakReprintQrButton(sample);
}

function fcLabonlyNewSameProject() {
  const keep = _fcLabonlyProject;
  const keepPurpose = _fcLabonlyPurpose;
  fcOpenLabonlyPanel({ purpose: keepPurpose });
  _fcLabonlyProject = keep;
  fcLabonlyPaintProjects();
}

async function fcAddLinkedBag() {
  if (_fcLabonlyAddingBag) return activeFC_linkedSampleId;
  if (activeFC_linkedSampleId) {
    fcFinishPulledBag();
    return activeFC_linkedSampleId;
  }
  _fcLabonlyAddingBag = true;
  const header = (typeof fcGetCachedHeaderRecord === 'function' ? fcGetCachedHeaderRecord() : null) || {};
  const fieldTestId = activeFC_fieldTestId || (activeFC_table === 'field_tests' ? activeFC_sessionId : null);
  const payload = {
    test_no: activeFC_testNo || header.test_no || null,
    test_category: header.test_category || (document.getElementById('fc_s_category') || {}).value || 'soil',
    contract: header.contract || null,
    road: header.road || null,
    fa_project: header.fa_project || null,
    contractor: header.contractor || null,
    location: header.location || null,
    material_type: header.material_type || null,
    sampled_by: header.sampled_by || null,
    date_sampled: header.date_sampled || labtrakTodayISO(),
    sample_type: 'Field Control',
    status: 'pending',
    record_kind: 'linked',
    field_test_id: fieldTestId,
    remarks: (typeof FC_LAB_STUB_REMARKS !== 'undefined' ? FC_LAB_STUB_REMARKS[1] : 'FC linked field event — density + lab bag.')
  };
  const writeOpts = { group: typeof labtrakDraftGroup === 'function' ? labtrakDraftGroup() : undefined };
  let sampleRow = null;
  try {
    const { data, error, queued } = await dbWrite('samples', 'insert', payload, null, writeOpts);
    if (error) throw error;
    sampleRow = data;
    if (queued && sampleRow) sampleRow._offline = true;
    if (fieldTestId && sampleRow && sampleRow.id) {
      await dbWrite('field_tests', 'update', { sample_id: sampleRow.id, field_workflow: 'linked' }, fieldTestId, writeOpts);
      if (typeof fcCacheRecord === 'function') {
        fcCacheRecord('field_tests', fieldTestId, { sample_id: sampleRow.id, field_workflow: 'linked' });
        fcCacheRecord('samples', sampleRow.id, sampleRow);
      }
    }
    activeFC_linkedSampleId = sampleRow && sampleRow.id;
    fcFinishPulledBag();
  } catch (e) {
    if (typeof showToast === 'function') showToast('Could not add lab bag: ' + (e && e.message || e), 'error');
  }
  _fcLabonlyAddingBag = false;
  return activeFC_linkedSampleId;
}

function fcFinishPulledBag() {
  const tabSample = document.getElementById('fctab-sample');
  if (tabSample) tabSample.style.display = '';
  const tog = document.getElementById('fc_lab_sample_toggle');
  if (tog) { tog.checked = true; if (typeof fcToggleLabSample === 'function') fcToggleLabSample(true); }
  if (typeof switchFCTab === 'function') switchFCTab('sample');
  fcSyncPulledBagButtons();
  if (typeof updateFCSessionBanner === 'function') updateFCSessionBanner();
}


// Contract text is the join key (same idea as Field Control / lab samples).
// New compares trim + lower. Empty contract never falls through to "Reference".
function fcContractKey(value) {
  return String(value == null ? '' : value).trim().toLowerCase();
}

function fcContractsEqual(a, b) {
  const left = fcContractKey(a);
  return left !== '' && left === fcContractKey(b);
}

function fcFindProjectByContract(contract, projects) {
  const want = fcContractKey(contract);
  if (!want) return null;
  const list = projects || (typeof allProjects !== 'undefined' ? allProjects : []) || [];
  return list.find(p => fcContractKey(p.contract) === want) || null;
}

function fcApplyCoreProject(proj) {
  if (!proj) return;
  const set = (id, val) => { const el = document.getElementById(id); if (el && val) el.value = val; };
  set('fc_cd_contract', proj.contract);
  set('fc_cd_road', proj.road);
  set('fc_core_contract', proj.contract);
  if (typeof fcRefreshCoreSessionNo === 'function') fcRefreshCoreSessionNo();
}

function fcCoreAttachContract(raw) {
  const typed = String(raw == null ? '' : raw).trim();
  if (!typed) return;
  const proj = fcFindProjectByContract(typed);
  if (!proj) return;
  fcApplyCoreProject(proj);
}

function fcPrefillCoreLogContract(contract) {
  const el = document.getElementById('fc_core_contract');
  if (!el) return;
  const next = String(contract || '').trim();
  if (next) el.value = next;
}

function fcReadCoreLogContract() {
  const fromLog = (document.getElementById('fc_core_contract')?.value || '').trim();
  if (fromLog) return fromLog;
  const header = typeof fcGetSessionHeader === 'function' ? fcGetSessionHeader() : {};
  return String(header?.contract || '').trim();
}

// ── Start a core drill session (separate from density/lab field events) ──
async function startFC_CoreSession() {
  const typedContract = (document.getElementById('fc_cd_contract')?.value || '').trim();
  if (!typedContract) { showToast('Contract number is required', 'error'); return; }
  if (!db) { showToast('Not connected to database', 'error'); return; }
  if (activeFC_sessionId && _fcIntent && _fcIntent !== 'core') {
    showToast('End the open field session before starting a core drill.', 'info');
    return;
  }

  const category = (document.getElementById('fc_cd_category')?.value || 'soil');
  const _cnEl = document.getElementById('fc_cd_coreno');
  const requestedCoreNo = fcGetCoreStartNoFromInput(_cnEl);
  const today = labtrakTodayISO();
  const matchedProject = fcFindProjectByContract(typedContract);
  if (matchedProject) fcApplyCoreProject(matchedProject);
  const contract = (matchedProject && matchedProject.contract) || typedContract;

  const headerData = {
    test_category: category,
    contract,
    road:          (document.getElementById('fc_cd_road')?.value      || '').trim() || null,
    location:      (document.getElementById('fc_cd_location')?.value  || '').trim() || null,
    material_type: (document.getElementById('fc_cd_material')?.value  || '').trim() || null,
    sampled_by:    (document.getElementById('fc_cd_tech')?.value      || '').trim() || null,
    date_sampled:  document.getElementById('fc_cd_date')?.value || today,
  };

  const btn = document.querySelector('#fc_core_start_card .btn-core-start');
  if (btn) { btn.textContent = 'Creating…'; btn.disabled = true; }

  let fieldTestRow = null;
  let lastError = null;
  try {
    fieldTestRow = await fcTryInsertCoreDrill({
      ...headerData,
      field_workflow: 'core_drill',
      test_date: headerData.date_sampled,
    }, requestedCoreNo);
  } catch (e) {
    lastError = e;
  }

  if (btn) { btn.innerHTML = fcCoreStartBtnHtml(); btn.disabled = false; }

  if (!fieldTestRow) {
    showToast('Could not start core drill: ' + (lastError?.message || 'unknown error'), 'error');
    return;
  }

  fcActivateSession({
    intent: 'core',
    category,
    primary: fieldTestRow,
    table: 'field_tests',
    linkedSample: null,
    fieldTest: fieldTestRow,
    coreNo: requestedCoreNo,
  });
  fcPrefillCoreLogContract(contract);

  showToast(`Core drill started — Core # ${requestedCoreNo}`, 'success');
  if (typeof fieldGuideAdvanceTo === 'function') fieldGuideAdvanceTo('core-log');
}

function fcNormalizeCoreNo(v) {
  return String(v || '').trim();
}

function fcIsNumericCoreNo(v) {
  return /^\d+$/.test(fcNormalizeCoreNo(v));
}

function fcParseCoreNum(v) {
  const s = fcNormalizeCoreNo(v);
  if (!fcIsNumericCoreNo(s)) return null;
  const n = parseInt(s, 10);
  return n > 0 ? n : null;
}

function fcCoreIconHtml(size) {
  const cls = size === 'lg' ? 'fc-core-icon--lg' : (size === 'sm' ? 'fc-core-icon--sm' : 'fc-core-icon--md');
  return `<span class="fc-core-icon ${cls}" aria-hidden="true"><i class="lti lti-core-drill" aria-hidden="true"></i></span>`;
}

function fcCoreStartBtnHtml() {
  return fcCoreIconHtml('sm') + ' START CORE DRILL SESSION';
}

function fcCollectCoreSessionNums(contract) {
  const nums = [];
  const match = (c) => !contract || fcContractsEqual(c, contract);
  (allCoreDrills || []).forEach(c => {
    if (!match(c.contract)) return;
    const n = fcParseCoreNum(c.core_no) ?? fcParseCoreNum(c.test_no);
    if (n) nums.push(n);
  });
  (allFieldTests || []).forEach(ft => {
    if (ft.field_workflow !== 'core_drill') return;
    if (!match(ft.contract)) return;
    const n = fcParseCoreNum(ft.core_no) ?? fcParseCoreNum(ft.test_no);
    if (n) nums.push(n);
  });
  return nums;
}

function fcSchemaMissingColumn(error, column) {
  const msg = (error?.message || '').toLowerCase();
  return msg.includes("'" + column + "'") || msg.includes(column);
}

async function fcInsertCoreDrillSession(rec) {
  let result = await dbWrite('field_tests', 'insert', rec);
  if (result.error && fcSchemaMissingColumn(result.error, 'core_no')) {
    const fallback = { ...rec };
    delete fallback.core_no;
    result = await dbWrite('field_tests', 'insert', fallback);
  }
  return result;
}

function fcIsDuplicateKeyError(error) {
  const msg = (error?.message || '').toLowerCase();
  return msg.includes('duplicate') || msg.includes('unique') || msg.includes('conflict');
}

async function fcTryInsertCoreDrill(record, requestedCoreNo) {
  const trimmed = fcNormalizeCoreNo(requestedCoreNo);
  const category = record.test_category || 'soil';
  const withCoreNo = { ...record, core_no: trimmed || null };
  let inserted = null;
  let lastError = null;

  if (trimmed && !fcIsNumericCoreNo(trimmed)) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const testNo = attempt === 0
        ? trimmed
        : String((await getNextTestNumber(category) || Date.now()) + attempt);
      const rec = { ...withCoreNo, test_no: testNo };
      const { data, error, queued } = await fcInsertCoreDrillSession(rec);
      if (!error) {
        if (queued) showToast('Offline — session queued locally', 'info');
        return data ? { ...data, core_no: data.core_no || trimmed } : data;
      }
      lastError = error;
      if (!fcIsDuplicateKeyError(error)) break;
    }
    if (lastError) throw lastError;
    return null;
  }

  // Numeric core # — store in core_no; use the shared FY/CY test_no sequence for field_tests.test_no
  const coreNo = trimmed || '1';
  const recBase = { ...withCoreNo, core_no: coreNo };
  let nextTestNo = await getNextTestNumber(category);
  for (let attempt = 0; attempt < 8; attempt++) {
    const testNo = nextTestNo != null ? String(nextTestNo + attempt) : String(Date.now() + attempt);
    const rec = { ...recBase, test_no: testNo };
    const { data, error, queued } = await fcInsertCoreDrillSession(rec);
    if (!error) {
      inserted = data ? { ...data, core_no: data.core_no || coreNo } : data;
      if (queued) showToast('Offline — session queued locally', 'info');
      break;
    }
    lastError = error;
    if (!fcIsDuplicateKeyError(error)) break;
  }
  if (!inserted && lastError) throw lastError;
  return inserted;
}

async function fcRefreshCoreSessionNo() {
  const input = document.getElementById('fc_cd_coreno');
  const hint  = document.getElementById('fc_cd_coreno_hint');
  if (!input) return;
  const contract = (document.getElementById('fc_cd_contract')?.value || '').trim();
  let suggested = 1;
  if (contract) {
    let nums = fcCollectCoreSessionNums(contract);
    if (!nums.length && db) {
      try {
        const [cores, fts] = await Promise.all([
          fetchAllLabtrakRows(() => db.from('core_drills').select('id,core_no,test_no,contract').eq('contract', contract)),
          fetchAllLabtrakRows(() => db.from('field_tests').select('id,core_no,test_no,contract').eq('contract', contract).eq('field_workflow', 'core_drill')),
        ]);
        (cores || []).forEach(c => {
          const n = fcParseCoreNum(c.core_no) ?? fcParseCoreNum(c.test_no);
          if (n) nums.push(n);
        });
        (fts || []).forEach(ft => {
          const n = fcParseCoreNum(ft.core_no) ?? fcParseCoreNum(ft.test_no);
          if (n) nums.push(n);
        });
      } catch (e) { /* default 1 */ }
    }
    if (nums.length) suggested = Math.max(...nums) + 1;
  }
  const s = String(suggested);
  input.placeholder = s;
  if (hint) hint.textContent = `(suggested: ${s} — numbers or letters OK)`;
  if (!input.dataset.userTouched) input.value = '';
}

function fcClearFieldEventIntentUi() {
  _fcIntent = '';
  const intentInput = document.getElementById('fc_s_intent');
  if (intentInput) intentInput.value = '';
  ['density', 'lab', 'both'].forEach(k => {
    const btn = document.getElementById('fc_intent_' + k);
    if (!btn) return;
    btn.classList.remove('is-active');
    btn.setAttribute('aria-pressed', 'false');
  });
  const hint = document.getElementById('fc_intent_last_hint');
  if (hint) hint.style.display = 'none';
}

function fcShowCoreDrillStart() {
  switchView('coredrill');
  const coreNo = document.getElementById('fc_cd_coreno');
  if (coreNo && !fcCoreSessionOpen()) coreNo.focus({ preventScroll: true });
}

function fcOpenCoreDrillFromHub() {
  switchView('coredrill');
}

// Core Drill module entry (switchView('coredrill')).
function initCoreDrillView() {
  fcRefreshCoreScreen();
  fcUpdateStatusLine();
  loadOpenCoreSessions();
  const first = document.getElementById('fc_core_start_card');
  if (first && !fcCoreSessionOpen() && typeof _autoFillTech === 'function') _autoFillTech();
}

// Open core sessions (field_tests rows with field_workflow = 'core_drill') the tech can resume.
async function loadOpenCoreSessions() {
  const card = document.getElementById('fc_core_open_card');
  const list = document.getElementById('fc_core_open_list');
  if (!list || !card) return;
  if (!db || fcCoreSessionOpen()) { card.style.display = 'none'; return; }
  try {
    let rows;
    try {
      rows = await fetchAllLabtrakRows(() => db.from('field_tests')
        .select('id,test_no,core_no,contract,location,sampled_by,field_workflow,test_category,created_at,status')
        .eq('field_workflow', 'core_drill')
        .eq('status', 'open'));
    } catch (ftErr) {
      if (!(fcSchemaMissingColumn(ftErr, 'status') || fcSchemaMissingColumn(ftErr, 'core_no'))) throw ftErr;
      const data = await fetchAllLabtrakRows(() => db.from('field_tests')
        .select('id,test_no,contract,location,sampled_by,field_workflow,test_category,created_at')
        .eq('field_workflow', 'core_drill'));
      rows = (data || []).filter(r => (r.status || 'open') !== 'closed');
    }
    rows = (rows || []).sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    fcRenderCoreOpenSessions(rows);
  } catch (e) {
    card.style.display = 'none';
    console.warn('loadOpenCoreSessions:', e);
  }
}

function fcRenderCoreOpenSessions(rows) {
  const card = document.getElementById('fc_core_open_card');
  const list = document.getElementById('fc_core_open_list');
  if (!card || !list) return;
  if (!rows || !rows.length || fcCoreSessionOpen()) { card.style.display = 'none'; list.innerHTML = ''; return; }
  card.style.display = '';
  list.innerHTML = rows.slice(0, 20).map(r => `
    <div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--border);">
      <div style="flex:1;min-width:0;">
        <div style="color:var(--text);font-weight:700;">Core # ${r.core_no || r.test_no || '—'}</div>
        <div style="color:var(--muted);font-size:10px;">${[r.contract, r.location, r.sampled_by].filter(Boolean).join(' · ')}</div>
      </div>
      <button type="button" class="btn btn-ghost" style="font-size:10px;padding:6px 12px;" onclick="fcResumeSessionById('${r.id}')">RESUME</button>
    </div>`).join('');
}

// ── Apply intent routing to tabs (show/hide + auto-navigate) ─
function fcApplyIntentToTabs(intent, category) {
  const tabLB68   = document.getElementById('fctab-lb68');
  const tabNuke   = document.getElementById('fctab-dmf68c');
  const tabSample = document.getElementById('fctab-sample');
  const toggleCard = document.getElementById('fc_lab_toggle_card');

  if (intent === 'core') {
    fcSetModuleMode('core');
  } else if (intent === 'density') {
    const tabCore = document.getElementById('fctab-core');
    if (tabCore) tabCore.style.display = 'none';
    if (tabSample) tabSample.style.display = '';
    if (tabLB68)   tabLB68.style.display   = '';
    if (tabNuke)   tabNuke.style.display    = '';
    if (toggleCard) toggleCard.style.display = 'none';
    switchFCTab('dmf68c');
    const tog = document.getElementById('fc_lab_sample_toggle');
    if (tog) { tog.checked = false; fcToggleLabSample(false); }
    if (typeof fcSyncPulledBagButtons === 'function') fcSyncPulledBagButtons();
  } else if (intent === 'lab') {
    const tabCore = document.getElementById('fctab-core');
    if (tabCore) tabCore.style.display = 'none';
    if (tabLB68)   tabLB68.style.display   = 'none';
    if (tabNuke)   tabNuke.style.display    = 'none';
    if (tabSample) tabSample.style.display  = '';
    if (toggleCard) toggleCard.style.display = 'none';
    switchFCTab('sample');
    const tog = document.getElementById('fc_lab_sample_toggle');
    if (tog) { tog.checked = true; fcToggleLabSample(true); }
  } else {
    const tabCore = document.getElementById('fctab-core');
    if (tabCore) tabCore.style.display = 'none';
    if (category === 'aggregate') {
      if (tabLB68) tabLB68.style.display = 'none';
      if (tabNuke) tabNuke.style.display  = 'none';
    } else {
      if (tabLB68) tabLB68.style.display = '';
      if (tabNuke) tabNuke.style.display  = '';
    }
    if (tabSample) tabSample.style.display = '';
    if (toggleCard) toggleCard.style.display = 'none';
    switchFCTab(category === 'aggregate' ? 'sample' : 'dmf68c');
    const tog = document.getElementById('fc_lab_sample_toggle');
    if (tog) { tog.checked = true; fcToggleLabSample(true); }
  }
}

// ── Test number tracker helpers ───────────────────────────────
// Soil: fiscal-year (July 1 → June 30). Aggregate: calendar-year (Jan 1 → Dec 31).
function getPeriodStart(category) {
  const now = new Date();
  if (category === 'aggregate') {
    return new Date(now.getFullYear(), 0, 1); // Jan 1 this year
  }
  // Soil — fiscal year starts July 1
  const y = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
  return new Date(y, 6, 1); // July 1
}

function periodLabel(category) {
  const start = getPeriodStart(category);
  if (category === 'aggregate') {
    return `CY${start.getFullYear()} · since Jan 1, ${start.getFullYear()}`;
  }
  const fy = (start.getFullYear() + 1).toString().slice(-2);
  return `FY${fy} · since Jul 1, ${start.getFullYear()}`;
}

async function getLastTestNumber(category) {
  const cat = category || 'soil';
  const hit = _fcLastTestNoCache[cat];
  if (hit && (Date.now() - hit.at) < 60000) return hit.value;
  if (!db) return null;
  const startIso = getPeriodStart(cat).toISOString();
  if (typeof coreOnlyUser === 'function' && coreOnlyUser()) {
    // A core-only login cannot read samples. The shared test-number sequence comes from a
    // SECURITY DEFINER helper that returns one number, so core sessions never collide with
    // density or lab numbers.
    try {
      const { data, error } = await db.rpc('st_last_test_no', { p_category: cat, p_since: startIso });
      if (!error) {
        const value = Number(data) > 0 ? Number(data) : null;
        _fcLastTestNoCache[cat] = { at: Date.now(), value };
        return value;
      }
    } catch (e) { /* fall through to the table scan */ }
  }
  let max = 0;
  const tables = ['samples', 'field_tests'];
  for (const table of tables) {
    try {
      const data = await fetchAllLabtrakRows(() => {
        let query = db.from(table)
          .select('id,test_no,created_at')
          .eq('test_category', cat)
          .gte('created_at', startIso);
        if (table === 'samples') query = query.is('deleted_at', null);
        return query;
      });
      (data || []).forEach(r => {
        const n = parseInt(String(r.test_no).replace(/[^\d]/g,''), 10);
        if (!isNaN(n) && n > max) max = n;
      });
    } catch (e) { /* next table */ }
  }
  const value = max || null;
  _fcLastTestNoCache[cat] = { at: Date.now(), value };
  return value;
}

async function getNextTestNumber(category) {
  const last = await getLastTestNumber(category);
  return (last == null ? 1 : last + 1);
}

// Populate the FC start-state tracker card and prefill the test-no input
async function loadFCStartTracker() {
  const elSoil = document.getElementById('fc_last_soil');
  const elAgg  = document.getElementById('fc_last_agg');
  const elSoilP = document.getElementById('fc_soil_period');
  const elAggP  = document.getElementById('fc_agg_period');
  if (elSoilP) elSoilP.textContent = periodLabel('soil');
  if (elAggP)  elAggP.textContent  = periodLabel('aggregate');

  const [lastSoil, lastAgg] = await Promise.all([
    getLastTestNumber('soil'),
    getLastTestNumber('aggregate'),
  ]);
  if (elSoil) elSoil.textContent = lastSoil != null ? String(lastSoil + 1) : '—';
  if (elAgg)  elAgg.textContent  = lastAgg  != null ? String(lastAgg + 1)  : '—';

  const cat = document.getElementById('fc_s_category')?.value || 'soil';
  const last = cat === 'aggregate' ? lastAgg : lastSoil;
  const input = document.getElementById('fc_s_testno');
  const hint  = document.getElementById('fc_s_testno_hint');
  if (input && !(typeof labtrakSampleCreateIsOffline === 'function' && labtrakSampleCreateIsOffline())) {
    const suggested = last != null ? String(last + 1) : '1';
    input.placeholder = suggested;
    if (hint) hint.textContent = `(suggested: ${suggested})`;
  }
  fcRefreshCoreSessionNo();
}

// Called when the category dropdown changes — updates the suggested test number
async function fcOnCategoryChange() {
  const cat = document.getElementById('fc_s_category')?.value || 'soil';
  const input = document.getElementById('fc_s_testno');
  const hint  = document.getElementById('fc_s_testno_hint');
  if (!input) return;
  if (typeof labtrakSampleCreateIsOffline === 'function' && labtrakSampleCreateIsOffline()) {
    if (typeof syncLabtrakOfflineSampleNumberFields === 'function') syncLabtrakOfflineSampleNumberFields();
    return;
  }
  const next = await getNextTestNumber(cat);
  const suggested = next != null ? String(next) : '1';
  // Always update placeholder and hint with the suggested number
  input.placeholder = suggested;
  if (hint) hint.textContent = `(suggested: ${suggested})`;
  // Only auto-fill the value if the user hasn't typed their own number
  if (!input.dataset.userTouched) {
    input.value = '';  // Leave blank — placeholder shows the suggestion
  }
}

// Resume an FC session directly by sample row id (used by Field Control clicks)
async function fcResumeSessionById(id) {
  if (!db) { showToast('Not connected to database', 'error'); return; }

  let fieldTest = (allFieldTests || []).find(r => r.id === id);
  if (!fieldTest) {
    const { data } = await db.from('field_tests').select('*').eq('id', id).maybeSingle();
    if (data) fieldTest = data;
  }
  if (fieldTest) {
    if (!(allFieldTests || []).find(r => r.id === fieldTest.id)) allFieldTests.unshift(fieldTest);
    let linked = null;
    if (fieldTest.sample_id) linked = await fcFetchRecord(fieldTest.sample_id, 'samples');
    const intent = fieldTest.field_workflow === 'core_drill' ? 'core' : (linked ? 'both' : 'density');
    switchView(intent === 'core' ? 'coredrill' : 'fieldcontrol');
    fcActivateSession({
      intent,
      category: fieldTest.test_category || 'soil',
      primary: fieldTest,
      table: 'field_tests',
      linkedSample: linked,
      fieldTest,
    });
    const intentLabel = intent === 'core' ? 'Core drill' : intent === 'density' ? 'Density only' : 'Density + lab';
    const resumeLabel = intent === 'core'
      ? ('Core #' + (fieldTest.core_no || fieldTest.test_no || '—'))
      : (fieldTest.test_no || '—');
    showToast(`Resumed: ${resumeLabel} — ${intentLabel}`, 'success');
    return;
  }

  const sample = await fcFetchRecord(id, 'samples');
  if (!sample || sample.deleted_at) { showToast('Could not load record', 'error'); return; }

  const resumeIntent = fcIntentFromRecord(sample);
  let linkedFieldTest = null;
  if (sample.field_test_id) linkedFieldTest = await fcFetchRecord(sample.field_test_id, 'field_tests');

  switchView('fieldcontrol');
  if (resumeIntent === 'both' && linkedFieldTest) {
    fcActivateSession({
      intent: 'both',
      category: sample.test_category || 'soil',
      primary: linkedFieldTest,
      table: 'field_tests',
      linkedSample: sample,
      fieldTest: linkedFieldTest,
    });
  } else {
    fcActivateSession({
      intent: resumeIntent,
      category: sample.test_category || 'soil',
      primary: sample,
      table: 'samples',
      linkedSample: resumeIntent === 'lab' ? sample : null,
      fieldTest: linkedFieldTest,
    });
  }
  const intentLabel = resumeIntent === 'density' ? 'Density only' : resumeIntent === 'lab' ? 'Lab sample' : 'Density + lab';
  showToast(`Resumed: ${sample.test_no} — ${intentLabel}`, 'success');
}

// Derive FC intent from a stored record's record_kind / sample_type.
// Used on resume so techs see the same tabs they started with.
function fcIntentFromRecord(s) {
  if (!s) return 'both';
  const kind = s.record_kind || '';
  const type = s.sample_type || '';
  if (kind === 'linked' || (type === 'Field Control' && s.field_test_id)) return 'both';
  if (kind === 'density_test' || type === 'density_test') return 'density';
  if (kind === 'lab_sample') return 'lab';
  if (type === 'nuclear_placeholder' || type === 'aggregate_placeholder') {
    return (s.lab_data || s.density_data) ? 'both' : 'density';
  }
  if (type === 'Field Control') return 'lab';
  return 'both';
}

// ══════════════════════════════════════════════════════════════
// CORE DRILL — pavement core logging
// ══════════════════════════════════════════════════════════════

function fcGetSessionHeader() {
  const rec = fcGetCachedHeaderRecord();
  return {
    test_no:      activeFC_testNo || rec?.test_no || null,
    contract:     rec?.contract || null,
    road:         rec?.road || null,
    location:     rec?.location || null,
    sampled_by:   rec?.sampled_by || (currentUser?.name || '').split(' ').pop() || null,
    date_drilled: rec?.date_sampled || rec?.test_date || labtrakTodayISO(),
    field_test_id: activeFC_fieldTestId || (activeFC_table === 'field_tests' ? activeFC_sessionId : null),
  };
}

function fcSuggestNextCoreNo() {
  const el = document.getElementById('fc_core_no');
  if (!el || el.dataset.userTouched) return;
  const nums = (activeFC_sessionCores || []).map(c => fcParseCoreNum(c.core_no)).filter(n => n != null);
  const next = nums.length ? Math.max(...nums) + 1 : 1;
  el.value = String(next);
}

function fcClearCorePhoto() {
  _fcCorePhotoData = null;
  const prev = document.getElementById('fc_core_photo_preview');
  const clr = document.getElementById('fc_core_photo_clear');
  const btn = document.getElementById('fc_core_photo_btn');
  const inp = document.getElementById('fc_core_photo_input');
  if (prev) { prev.src = ''; prev.style.display = 'none'; }
  if (clr) clr.style.display = 'none';
  if (btn) btn.style.display = '';
  if (inp) inp.value = '';
}

function fcApplyCorePhotoThumb(thumbData) {
  _fcCorePhotoData = thumbData;
  const prev = document.getElementById('fc_core_photo_preview');
  const clr = document.getElementById('fc_core_photo_clear');
  const btn = document.getElementById('fc_core_photo_btn');
  if (prev) { prev.src = thumbData.thumb; prev.style.display = ''; }
  if (clr) clr.style.display = '';
  if (btn) btn.style.display = 'none';
  showToast('Photo attached ✓', 'success');
}

function fcTriggerCorePhotoInput() {
  const inp = document.getElementById('fc_core_photo_input');
  if (inp) inp.click();
}

let _fcCoreCameraStream = null;

async function fcOpenCoreCamera() {
  const overlay = document.getElementById('fc_core_camera_overlay');
  const video = document.getElementById('fc_core_camera_video');
  if (!navigator.mediaDevices?.getUserMedia || !overlay || !video) {
    fcTriggerCorePhotoInput();
    return;
  }
  try {
    fcCloseCoreCamera();
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    });
    _fcCoreCameraStream = stream;
    video.srcObject = stream;
    overlay.classList.add('open');
    overlay.setAttribute('aria-hidden', 'false');
  } catch (e) {
    console.warn('fcOpenCoreCamera:', e);
    showToast('Opening camera picker…', 'info');
    fcTriggerCorePhotoInput();
  }
}

function fcCloseCoreCamera() {
  const overlay = document.getElementById('fc_core_camera_overlay');
  const video = document.getElementById('fc_core_camera_video');
  if (_fcCoreCameraStream) {
    _fcCoreCameraStream.getTracks().forEach(t => t.stop());
    _fcCoreCameraStream = null;
  }
  if (video) video.srcObject = null;
  if (overlay) {
    overlay.classList.remove('open');
    overlay.setAttribute('aria-hidden', 'true');
  }
}

async function fcSnapCorePhoto() {
  const video = document.getElementById('fc_core_camera_video');
  if (!video || !video.videoWidth) {
    showToast('Camera not ready yet', 'error');
    return;
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    fcApplyCorePhotoThumb(fcCompressCoreSource(canvas, 'core.jpg'));
    fcCloseCoreCamera();
  } catch (e) {
    showToast('Photo error: ' + e.message, 'error');
  }
}

function fcCompressCoreSource(source, name) {
  const sw = source.videoWidth || source.naturalWidth || source.width;
  const sh = source.videoHeight || source.naturalHeight || source.height;
  const maxW = 480;
  const scale = sw > maxW ? maxW / sw : 1;
  const w = Math.round(sw * scale);
  const h = Math.round(sh * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(source, 0, 0, w, h);
  return {
    thumb: canvas.toDataURL('image/jpeg', 0.65),
    captured_at: new Date().toISOString(),
    name: name || 'core.jpg',
  };
}

async function fcCompressCorePhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read image'));
      el.src = url;
    });
    return fcCompressCoreSource(img, file.name || 'core.jpg');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function fcClearCoreForm() {
  document.getElementById('fc_core_edit_id').value = '';
  ['fc_core_station','fc_core_lane','fc_core_thickness','fc_core_depth','fc_core_gps','fc_core_remarks'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  const layer = document.getElementById('fc_core_layer');
  if (layer) layer.value = '';
  const coreNo = document.getElementById('fc_core_no');
  if (coreNo) { delete coreNo.dataset.userTouched; coreNo.value = ''; }
  const header = typeof fcGetSessionHeader === 'function' ? fcGetSessionHeader() : {};
  fcPrefillCoreLogContract(header && header.contract);
  fcClearCorePhoto();
  fcSuggestNextCoreNo();
}

// samples — optional Field Control columns (may be absent on older Supabase schemas)
const FC_SAMPLE_OPTIONAL_KEYS = ['field_test_id', 'record_kind', 'nuclear_data', 'density_data'];

function fcParseSchemaCacheColumn(msg) {
  const m = (msg || '').match(/could not find the '([^']+)' column/i);
  return m ? m[1] : null;
}

function fcIsSchemaCacheColumnError(msg) {
  const lower = (msg || '').toLowerCase();
  return lower.includes('schema cache') || lower.includes('could not find the');
}

function fcSanitizeSampleInsertPayload(payload) {
  if (!payload || typeof payload !== 'object') return payload;
  const out = { ...payload };
  FC_SAMPLE_OPTIONAL_KEYS.forEach(k => {
    if (out[k] == null) delete out[k];
  });
  return out;
}

// core_drills — explicit column list (never reference status; column may be absent)
const FC_CORE_DRILL_SELECT = 'id,test_no,contract,road,location,station,lane,core_no,gps_coordinates,thickness_in,depth_in,layer_type,remarks,photo_data,field_test_id,sampled_by,date_drilled,created_at,updated_at';
// List and registry pulls skip the photo (the heaviest column). Opening a session's cores
// (fcLoadSessionCores) and the map popups still read photo_data.
const FC_CORE_DRILL_LIST_SELECT = FC_CORE_DRILL_SELECT.split(',').filter(c => c !== 'photo_data').join(',');
const FC_CORE_DRILL_WRITE_KEYS = ['test_no','contract','road','location','station','lane','core_no','gps_coordinates','thickness_in','depth_in','layer_type','remarks','photo_data','field_test_id','sampled_by','date_drilled','created_by','updated_by','updated_at'];

function fcSanitizeCoreDrillPayload(payload) {
  if (!payload || typeof payload !== 'object') return payload;
  const out = {};
  FC_CORE_DRILL_WRITE_KEYS.forEach(k => {
    if (Object.prototype.hasOwnProperty.call(payload, k)) out[k] = payload[k];
  });
  return out;
}

function offlineQueueSanitizeCoreDrills() {
  const q = offlineQueueGet();
  let changed = false;
  const cleaned = q.map(op => {
    if (op.table === 'core_drills') {
      const payload = fcSanitizeCoreDrillPayload(op.payload);
      if (JSON.stringify(payload) !== JSON.stringify(op.payload)) changed = true;
      return { ...op, payload };
    }
    if (op.table === 'field_tests' && op.op === 'insert') {
      const payload = fcSanitizeFieldTestInsertPayload(op.payload);
      if (JSON.stringify(payload) !== JSON.stringify(op.payload)) changed = true;
      return { ...op, payload };
    }
    if (op.table === 'samples') {
      const payload = fcSanitizeSampleInsertPayload(op.payload);
      if (JSON.stringify(payload) !== JSON.stringify(op.payload)) changed = true;
      return { ...op, payload };
    }
    return op;
  });
  if (changed) offlineQueueSave(cleaned);
}

function fcSanitizeFieldTestInsertPayload(payload) {
  if (!payload || typeof payload !== 'object') return payload;
  const out = { ...payload };
  delete out.status;
  return out;
}

async function fcHandleCorePhoto(input) {
  const file = input?.files?.[0];
  if (!file) return;
  try {
    fcApplyCorePhotoThumb(await fcCompressCorePhoto(file));
  } catch (e) {
    showToast('Photo error: ' + e.message, 'error');
  }
}

async function fcLoadSessionCores(fieldTestId) {
  const ftId = fieldTestId || activeFC_fieldTestId || (activeFC_table === 'field_tests' ? activeFC_sessionId : null);
  activeFC_sessionCores = [];
  if (!ftId || !db) {
    fcRenderCoreList();
    return;
  }
  try {
    const { data, error } = await db.from('core_drills')
      .select(FC_CORE_DRILL_SELECT)
      .eq('field_test_id', ftId)
      .order('created_at', { ascending: true });
    if (error) throw error;
    activeFC_sessionCores = data || [];
    (data || []).forEach(c => {
      const idx = (allCoreDrills || []).findIndex(x => x.id === c.id);
      if (idx >= 0) allCoreDrills[idx] = c;
      else allCoreDrills.unshift(c);
    });
  } catch (e) {
    console.warn('fcLoadSessionCores:', e);
  }
  fcRenderCoreList();
  updateFCSessionBanner();
}

function fcRenderCoreList() {
  const list = document.getElementById('fc_core_session_list');
  const countEl = document.getElementById('fc_core_session_count');
  const cores = activeFC_sessionCores || [];
  if (countEl) countEl.textContent = String(cores.length);
  if (!list) return;
  if (!cores.length) {
    list.innerHTML = '<div style="padding:8px 0;color:var(--muted);">No cores logged yet — fill the form above and tap Save Core.</div>';
    return;
  }
  list.innerHTML = cores.map(c => {
    const thumb = c.photo_data?.thumb || '';
    const thumbHtml = thumb ? `<img src="${thumb}" alt="" style="width:40px;height:40px;object-fit:cover;border-radius:4px;border:1px solid var(--border);flex-shrink:0;">` : '';
    return `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 0;border-bottom:1px solid var(--border);">
      <div style="display:flex;align-items:center;gap:10px;min-width:0;">
        ${thumbHtml}
        <div style="min-width:0;">
          <div style="color:var(--text);font-weight:700;">Core ${c.core_no || '—'} <span style="color:#c084fc;font-size:9px;">${c.layer_type || ''}</span></div>
          <div style="font-size:9px;color:var(--muted);">${c.contract || '—'} · ${c.station || '—'} · ${c.lane || '—'} · ${c.thickness_in != null ? c.thickness_in + ' in' : '—'}${c.depth_in ? ' / ' + c.depth_in + ' deep' : ''}</div>
        </div>
      </div>
      <div style="display:flex;gap:6px;flex-shrink:0;">
        <button class="btn btn-ghost" style="font-size:9px;padding:4px 8px;" onclick="fcEditCore('${c.id}')">EDIT</button>
        <button class="btn btn-ghost" style="font-size:9px;padding:4px 8px;color:var(--red2);" onclick="fcDeleteCore('${c.id}')"><i class="lti lti-x" aria-hidden="true"></i></button>
      </div>
    </div>`;
  }).join('');
}

function maptrakEditLoadedCore(id) {
  if ((activeFC_sessionCores || []).some(c => c.id === id)) fcEditCore(id);
}

function fcEditCore(id) {
  const c = (activeFC_sessionCores || []).find(x => x.id === id);
  if (!c) return;
  document.getElementById('fc_core_edit_id').value = c.id;
  const set = (id, val) => { const el = document.getElementById(id); if (el) el.value = val ?? ''; };
  set('fc_core_no', c.core_no);
  set('fc_core_contract', c.contract);
  set('fc_core_station', c.station);
  set('fc_core_lane', c.lane);
  set('fc_core_layer', c.layer_type);
  set('fc_core_thickness', c.thickness_in);
  set('fc_core_depth', c.depth_in);
  set('fc_core_gps', c.gps_coordinates);
  set('fc_core_remarks', c.remarks);
  const coreNo = document.getElementById('fc_core_no');
  if (coreNo) coreNo.dataset.userTouched = '1';
  _fcCorePhotoData = c.photo_data || null;
  const prev = document.getElementById('fc_core_photo_preview');
  const clr = document.getElementById('fc_core_photo_clear');
  const thumb = c.photo_data?.thumb;
  if (thumb && prev) { prev.src = thumb; prev.style.display = ''; if (clr) clr.style.display = ''; }
  else fcClearCorePhoto();
  scrollActiveViewTop();
  showToast('Editing core ' + (c.core_no || ''), 'info');
}

async function fcDeleteCore(id) {
  if (!confirm('Delete this core record?')) return;
  if (!db) { showToast('Not connected', 'error'); return; }
  const { error } = await db.from('core_drills').delete().eq('id', id);
  if (error) { showToast('Delete failed: ' + error.message, 'error'); return; }
  activeFC_sessionCores = (activeFC_sessionCores || []).filter(c => c.id !== id);
  allCoreDrills = (allCoreDrills || []).filter(c => c.id !== id);
  fcRenderCoreList();
  updateFCSessionBanner();
  showToast('Core deleted', 'info');
}

async function fcSaveCore() {
  if (!db) { showToast('Not connected to database', 'error'); return; }
  const header = fcGetSessionHeader();
  if (!header.field_test_id) { showToast('No active core drill session', 'error'); return; }

  const coreNo = (document.getElementById('fc_core_no')?.value || '').trim();
  const contract = fcReadCoreLogContract();
  const layer = (document.getElementById('fc_core_layer')?.value || '').trim();
  const thickness = parseFloat(document.getElementById('fc_core_thickness')?.value);
  if (!coreNo) { showToast('Core # is required', 'error'); return; }
  if (!contract) { showToast('Contract number is required', 'error'); return; }
  if (!layer) { showToast('Layer is required', 'error'); return; }
  if (isNaN(thickness) || thickness <= 0) { showToast('Thickness (in) is required', 'error'); return; }

  const depthVal = document.getElementById('fc_core_depth')?.value;
  const depth = depthVal ? parseFloat(depthVal) : null;

  const gpsRaw = (document.getElementById('fc_core_gps')?.value || '').trim();
  const gpsCoords = gpsRaw ? (() => {
    const parsed = parseGPS(gpsRaw, true);
    return parsed ? formatCoreGPS(parsed.lat, parsed.lng) : gpsRaw;
  })() : null;

  const payload = fcSanitizeCoreDrillPayload({
    test_no:         header.test_no,
    contract,
    road:            header.road,
    location:        header.location,
    station:         (document.getElementById('fc_core_station')?.value || '').trim() || null,
    lane:            (document.getElementById('fc_core_lane')?.value || '').trim() || null,
    core_no:         coreNo,
    gps_coordinates: gpsCoords,
    thickness_in:    thickness,
    depth_in:        depth != null && !isNaN(depth) ? depth : null,
    layer_type:      layer,
    remarks:         (document.getElementById('fc_core_remarks')?.value || '').trim() || null,
    photo_data:      _fcCorePhotoData || null,
    field_test_id:   header.field_test_id,
    sampled_by:      header.sampled_by,
    date_drilled:    header.date_drilled,
  });

  const editId = (document.getElementById('fc_core_edit_id')?.value || '').trim();
  let saved = null;
  if (editId) {
    const { data, error, queued } = await dbWrite('core_drills', 'update', payload, editId);
    if (error) { showToast('Save failed: ' + error.message, 'error'); return; }
    saved = data;
    if (queued) showToast('Offline — core queued locally', 'info');
    const idx = activeFC_sessionCores.findIndex(c => c.id === editId);
    if (idx >= 0) activeFC_sessionCores[idx] = { ...activeFC_sessionCores[idx], ...saved };
  } else {
    const { data, error, queued } = await dbWrite('core_drills', 'insert', payload);
    if (error) { showToast('Save failed: ' + error.message, 'error'); return; }
    saved = data;
    if (queued) showToast('Offline — core queued locally', 'info');
    activeFC_sessionCores.push(saved);
    allCoreDrills.unshift(saved);
  }

  fcClearCoreForm();
  fcRenderCoreList();
  updateFCSessionBanner();
  showToast(`Core ${coreNo} saved ✓`, 'success');
  if (document.getElementById('mapOverlay')?.classList.contains('open')) {
    openProjectMap(
      header.contract,
      header.location || header.road || header.contract || 'Core drill',
      { fieldTestId: header.field_test_id }
    );
  }
}

function fcOpenSessionMap() {
  const header = fcGetCachedHeaderRecord();
  const contract = header?.contract;
  const fieldTestId = activeFC_fieldTestId || (activeFC_table === 'field_tests' ? activeFC_sessionId : null);
  const hasSessionGps = (activeFC_sessionCores || []).some(c => c.gps_coordinates);
  if (!contract && !fieldTestId && !hasSessionGps) {
    showToast('No contract or GPS on this session', 'error');
    return;
  }
  openProjectMap(contract, header?.location || header?.road || contract || 'Core drill', { fieldTestId });
}

async function loadCoreTrack() {
  const list = document.getElementById('fc_core_track_list');
  if (!list) return;
  if (!db) {
    list.textContent = 'Connect to Supabase to see core track.';
    return;
  }
  list.textContent = 'Loading…';
  try {
    window.allCoreDrills = await loadAllCoreDrillsFromCloud(true);
    renderCoreTrack();
  } catch (e) {
    window.allCoreDrills = [];
    setLabtrakSourceUnreachable(e);
    list.textContent = labtrakUnreachableMessage(e);
  }
}

function renderCoreTrack() {
  const list = document.getElementById('fc_core_track_list');
  if (!list) return;

  const contractQ = (document.getElementById('fc_core_filter_contract')?.value || '').trim().toLowerCase();
  const dateQ = (document.getElementById('fc_core_filter_date')?.value || '').trim();

  let rows = [...(window.allCoreDrills || [])];
  if (contractQ) rows = rows.filter(c =>
    (c.contract || '').toLowerCase().includes(contractQ) ||
    (c.location || '').toLowerCase().includes(contractQ)
  );
  if (dateQ) rows = rows.filter(c => (c.date_drilled || '').startsWith(dateQ));

  if (!rows.length) {
    list.innerHTML = '<div style="padding:8px 0;color:var(--muted);">' +
      (contractQ || dateQ ? 'No cores match your filter.' : 'No cores logged yet — start a Core Drill session above.') +
      '</div>';
    return;
  }

  list.innerHTML = rows.slice(0, 25).map(c => {
    const dateStr = c.date_drilled
      ? new Date(c.date_drilled + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
      : '—';
    const mapBtn = c.gps_coordinates
      ? `<button class="btn btn-ghost" style="font-size:9px;padding:4px 8px;" onclick="openProjectMap('${(c.contract||'').replace(/'/g,"\\'")}','${(c.location||c.contract||'Core drill').replace(/'/g,"\\'")}', { fieldTestId: ${c.field_test_id ? `'${c.field_test_id}'` : 'null'} })">MAP</button>`
      : '';
    return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 0;border-bottom:1px solid var(--border);">
      <div style="min-width:0;">
        <div style="color:var(--text);font-weight:700;">${c.test_no || '—'} · Core ${c.core_no || '—'} <span style="color:#c084fc;font-size:9px;">${c.layer_type || ''}</span></div>
        <div style="font-size:9px;color:var(--muted);">${c.contract || '—'} · ${c.station || '—'} · ${c.thickness_in != null ? c.thickness_in + ' in' : '—'} · ${dateStr}</div>
      </div>
      <div style="display:flex;gap:6px;flex-shrink:0;">${mapBtn}</div>
    </div>`;
  }).join('');
}

// ══════════════════════════════════════════════════════════════
// DENSITY RECORDS — field_tests table view
// Shows closed density-only tests beneath the FC session UI.
// ══════════════════════════════════════════════════════════════

async function loadDensityRecords() {
  if (!db) {
    window.allFieldTests = [];
    return;
  }
  try {
    window.allFieldTests = await loadAllFieldTestsFromCloud();
    renderDensityRecords();
    _fcOpenTestsCache.closed = (window.allFieldTests || []).filter(r => r.status === 'closed' && r.field_workflow !== 'core_drill');
    if (typeof fcRenderOpenTests === 'function') fcRenderOpenTests();
    if (typeof refreshSampleDependentViews === 'function') refreshSampleDependentViews();
  } catch(e) {
    window.allFieldTests = [];
    setLabtrakSourceUnreachable(e);
    console.warn('loadDensityRecords:', e);
  }
}

let _fcOpenSessionsAt = 0;
async function loadOpenFieldSessions() {
  const list = document.getElementById('fc_open_sessions_list');
  const card = document.getElementById('fc_open_sessions_card');
  if (!list) return;
  fcRenderSavedQrSamples();
  if (!db || !navigator.onLine) {
    if (fcShowCachedOpenSessions()) return;
    list.textContent = 'Connect to Supabase to see open sessions.';
    return;
  }
  if (_fcOpenSessionsAt && Date.now() - _fcOpenSessionsAt < 4000 && _fcOpenTestsCache) {
    fcRenderOpenTests();
    return;
  }
  list.textContent = 'Loading…';
  try {
    let openTests = null;
    try {
      openTests = await fetchAllLabtrakRows(() => db.from('field_tests')
        .select('id,test_no,core_no,contract,location,sampled_by,field_workflow,sample_id,test_category,created_at,status')
        .eq('status', 'open'));
    } catch (ftErr) {
      if (fcSchemaMissingColumn(ftErr, 'status') || fcSchemaMissingColumn(ftErr, 'core_no')) {
        const data = await fetchAllLabtrakRows(() => db.from('field_tests')
          .select('id,test_no,contract,location,sampled_by,field_workflow,sample_id,test_category,created_at'));
        openTests = (data || []).filter(r => (r.status || 'open') !== 'closed');
      } else {
        throw ftErr;
      }
    }

    const openLab = await fetchAllLabtrakRows(() => db.from('samples')
      .select('id,test_no,contract,location,sampled_by,record_kind,field_test_id,test_category,created_at')
      .is('deleted_at', null)
      .in('record_kind', ['lab_sample', 'linked'])
      .neq('status', 'complete'));

    const ftIds = new Set((openTests || []).map(r => r.id));
    const labOnly = (openLab || []).filter(s => !s.field_test_id || !ftIds.has(s.field_test_id));
    const closed = (window.allFieldTests || []).filter(r => r.status === 'closed' && r.field_workflow !== 'core_drill');
    // Core sessions are listed in the Core Drill module, not in Field Control's open tests.
    const fieldOpen = (openTests || []).filter(r => r.field_workflow !== 'core_drill');
    _fcOpenTestsCache = { tests: fieldOpen, lab: labOnly, closed };
    _fcOpenSessionsAt = Date.now();
    fcRenderOpenTests();
  } catch (e) {
    if (!fcShowCachedOpenSessions()) list.textContent = 'Could not load open sessions.';
    console.warn('loadOpenFieldSessions:', e);
  }
}

function fdr_clearFilters() {
  const c = document.getElementById('fdr_filter_contract');
  const d = document.getElementById('fdr_filter_date');
  if (c) c.value = '';
  if (d) d.value = '';
  renderDensityRecords();
}

function renderDensityRecords() {
  const list = document.getElementById('fdr_list');
  if (!list) return;

  const contractQ = (document.getElementById('fdr_filter_contract')?.value || '').trim().toLowerCase();
  const dateQ     = (document.getElementById('fdr_filter_date')?.value || '').trim();

  let rows = [...(window.allFieldTests || [])].filter(r => r.status === 'closed' && r.field_workflow !== 'core_drill');

  if (contractQ) rows = rows.filter(r =>
    (r.contract||'').toLowerCase().includes(contractQ) ||
    (r.location||'').toLowerCase().includes(contractQ)
  );
  if (dateQ) rows = rows.filter(r => (r.test_date||r.date_sampled||'').startsWith(dateQ));

  if (!rows.length) {
    list.innerHTML = '<div style="font-family:var(--mono);font-size:11px;color:var(--muted);text-align:center;padding:24px 16px;">' +
      (contractQ || dateQ
        ? 'No records match your filter.'
        : 'No closed density tests yet. Density-only sessions will appear here after END SESSION.') +
      '</div>';
    return;
  }

  list.innerHTML = rows.map(r => {
    const testNo   = r.test_no       || '—';
    const contract = r.contract      || '—';
    const location = r.location      || '—';
    const material = r.material_type || '—';
    const tech     = r.sampled_by    || '—';
    const dateRaw  = r.test_date || r.date_sampled || '';
    const dateStr  = dateRaw
      ? new Date(dateRaw + 'T12:00:00').toLocaleDateString('en-US', { month:'short', day:'numeric', year:'numeric' })
      : '—';
    const category = r.test_category || 'soil';

    // Nuclear % chip from nuclear_data JSON
    let nukeChip = '';
    if (r.nuclear_data) {
      try {
        const nd = typeof r.nuclear_data === 'string' ? JSON.parse(r.nuclear_data) : r.nuclear_data;
        const pct = nd.percent_compaction ?? nd.percentCompaction ?? nd.percent ?? null;
        if (pct != null) {
          const pass = parseFloat(pct) >= LT_TENANT.specs.compactionMinPct;
          nukeChip = '<span style="font-family:var(--mono);font-size:9px;padding:2px 8px;border-radius:10px;' +
            'background:' + (pass ? 'rgba(46,204,120,0.12)' : 'rgba(229,77,77,0.12)') + ';' +
            'color:'       + (pass ? 'var(--green2)'         : 'var(--red2)')          + ';' +
            'border:1px solid ' + (pass ? 'rgba(46,204,120,0.3)' : 'rgba(229,77,77,0.3)') + ';margin-left:6px;">' +
            (pass ? '✓' : '✗') + ' ' + parseFloat(pct).toFixed(1) + '%</span>';
        }
      } catch(e) {}
    }

    // LB-68 chip
    const lbChip = (r.density_data || r.lab_data)
      ? '<span style="font-family:var(--mono);font-size:9px;padding:2px 8px;border-radius:10px;background:rgba(46,204,120,0.12);color:var(--green2);border:1px solid rgba(46,204,120,0.3);margin-left:6px;"><i class="lti lti-check" aria-hidden="true"></i> LB-68</span>'
      : '';

    const catColor = category === 'aggregate' ? 'var(--gold)' : 'var(--accent2)';
    const catDot   = category === 'aggregate' ? '◆' : '●';

    return '<div class="card" style="margin-bottom:10px;border:1px solid var(--border);">' +
      '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;">' +
        '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">' +
          '<span style="font-family:var(--mono);font-size:9px;color:' + catColor + ';">' + catDot + '</span>' +
          '<span style="font-family:var(--mono);font-size:15px;font-weight:700;color:var(--text);">' + testNo + '</span>' +
          lbChip + nukeChip +
        '</div>' +
        '<span style="font-family:var(--mono);font-size:9px;color:var(--muted);">' + dateStr + '</span>' +
        labtrakReprintQrButton(fcQrSampleForFieldTest(r)) +
      '</div>' +
      '<div style="margin-top:8px;display:grid;grid-template-columns:1fr 1fr;gap:4px 14px;">' +
        '<div style="font-family:var(--mono);font-size:10px;color:var(--muted);">Contract: <span style="color:var(--text);">' + contract + '</span></div>' +
        '<div style="font-family:var(--mono);font-size:10px;color:var(--muted);">Tech: <span style="color:var(--text);">' + tech + '</span></div>' +
        '<div style="font-family:var(--mono);font-size:10px;color:var(--muted);">Location: <span style="color:var(--text);">' + location + '</span></div>' +
        '<div style="font-family:var(--mono);font-size:10px;color:var(--muted);">Material: <span style="color:var(--text);">' + material + '</span></div>' +
      '</div>' +
    '</div>';
  }).join('');
}

// Show/hide DMF-68C and LB-68 tabs based on category
function fcApplyCategoryToTabs(category) {
  const isAgg = category === 'aggregate';
  const tabLB68   = document.getElementById('fctab-lb68');
  const tabNuke   = document.getElementById('fctab-dmf68c');
  const subLB68   = document.getElementById('fcsub-lb68');
  const subNuke   = document.getElementById('fcsub-dmf68c');
  if (tabLB68) tabLB68.style.display = isAgg ? 'none' : '';
  if (tabNuke) tabNuke.style.display = isAgg ? 'none' : '';
  if (isAgg) {
    if (subLB68) subLB68.style.display = 'none';
    if (subNuke) subNuke.style.display = 'none';
  }
  // Toggle visibility is managed by fcApplyIntentToTabs (not here).
}
