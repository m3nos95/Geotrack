function refreshSampleDependentViews() {
  const name = typeof getActiveViewName === 'function' ? getActiveViewName() : '';
  if (document.getElementById('soillab-view')?.classList.contains('active') || name === 'soillab') {
    if (typeof slRenderQueue === 'function') slRenderQueue();
    if (typeof slSyncMobileLayout === 'function') slSyncMobileLayout();
  }
  if (document.getElementById('labhub-view')?.classList.contains('active') || name === 'labhub') {
    if (typeof renderLabHub === 'function') renderLabHub();
  }
  if (document.getElementById('fieldhub-view')?.classList.contains('active') || name === 'fieldhub') {
    if (typeof renderFieldHub === 'function') renderFieldHub();
  }
  if (name === 'dashboard' && typeof paintAllSamples === 'function') paintAllSamples();
  if ((name === 'home' || name === '') && typeof renderDashboard === 'function') renderDashboard();
  if (name === 'conchub' && typeof renderConcreteHub === 'function') renderConcreteHub();
  if (name === 'concrete') {
    if (typeof renderConcreteLog === 'function' && typeof activeConcSubTab !== 'undefined' && activeConcSubTab === 'log') renderConcreteLog();
    if (typeof renderBreakSchedule === 'function' && typeof activeConcSubTab !== 'undefined' && activeConcSubTab === 'schedule') renderBreakSchedule();
    if (typeof renderConcreteHub === 'function') renderConcreteHub();
  }
  if (name === 'fieldcontrol') {
    if (typeof renderDensityRecords === 'function') renderDensityRecords();
    if (typeof renderCoreTrack === 'function') renderCoreTrack();
  }
  if (name === 'calendar') {
    if (typeof _renderDashCal === 'function') _renderDashCal();
    if (typeof renderPhoneDash === 'function') renderPhoneDash();
  }
}

function scheduleLabtrakSampleLive(reason) {
  if (_sampleLiveDebounce) return;
  _sampleLiveDebounce = setTimeout(() => {
    _sampleLiveDebounce = null;
    void refreshLabtrakSampleLive({ reason: reason || 'debounce' });
  }, 400);
}

async function refreshLabtrakSampleLive(opts) {
  opts = opts || {};
  if (!db || !samplesReadAllowed()) return;
  if (window._homeHubDragging && !opts.force) { window._sampleLiveDeferred = true; return; }
  const now = Date.now();
  if (!opts.force && now - _lastSampleLiveAt < SAMPLE_LIVE_MIN_MS) return;
  if (_sampleLiveInFlight) return _sampleLiveInFlight;
  _lastSampleLiveAt = now;
  _sampleLiveInFlight = (async () => {
    _labtrakBackgroundRefresh++;
    try {
      const concreteOnly = opts.reason === 'realtime-concrete' && !window._sampleLiveNeedsFull;
      window._sampleLiveNeedsFull = false;
      if (typeof flushConcreteSyncQueue === 'function') await flushConcreteSyncQueue();
      if (typeof pullAndMergeConcreteSets === 'function') await pullAndMergeConcreteSets();
      if (!concreteOnly) {
        await loadSamples(true);
        if (typeof loadDensityRecords === 'function') await loadDensityRecords();
        if (typeof loadCoreTrack === 'function' && getActiveViewName() === 'fieldcontrol') await loadCoreTrack();
      }
    } catch (e) {
      console.warn('refreshLabtrakSampleLive:', e);
    } finally {
      _labtrakBackgroundRefresh = Math.max(0, _labtrakBackgroundRefresh - 1);
      _sampleLiveInFlight = null;
    }
  })();
  return _sampleLiveInFlight;
}

function subscribeLabtrakSampleRealtime() {
  if (!db || typeof db.channel !== 'function' || _sampleLiveChannel) return;
  try {
    const bump = () => {
      window._sampleLiveNeedsFull = true;
      if (labtrakLiveDeferWhileHidden('realtime')) return;
      scheduleLabtrakSampleLive('realtime');
    };
    const bumpConcrete = () => {
      if (Date.now() - (window._lastConcreteWriteAt || 0) < 6000) return;
      if (labtrakLiveDeferWhileHidden('realtime-concrete')) return;
      scheduleLabtrakSampleLive('realtime-concrete');
    };
    _sampleLiveChannel = db.channel('labtrak-sample-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'samples' }, bump)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'field_tests' }, bump)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'core_drills' }, bump)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'concrete_sets' }, bumpConcrete)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'concrete_cylinders' }, bumpConcrete)
      .subscribe();
  } catch (e) {
    console.warn('labtrak sample realtime:', e);
  }
}

function startLabtrakSampleLive() {
  if (_sampleLiveTimer) {
    subscribeLabtrakSampleRealtime();
    return;
  }
  document.addEventListener('visibilitychange', onLabtrakSampleLiveWake);
  window.addEventListener('focus', onLabtrakSampleLiveWake);
  _sampleLiveTimer = setInterval(onLabtrakSampleLiveTick, SAMPLE_LIVE_POLL_MS);
  subscribeLabtrakSampleRealtime();
}

/* A hidden tab does not refetch on realtime events; it notes that something changed and
   the visibility handler below runs one refresh when the tab is shown again. */
let _sampleLiveMissedWhileHidden = false;
function labtrakLiveDeferWhileHidden(reason) {
  const hidden = typeof document !== 'undefined' && !!document.hidden;
  const D = (typeof window !== 'undefined' && window.LabtrakDelta) || null;
  const allowed = D ? D.liveRefreshAllowed(reason, hidden) : !hidden;
  if (!allowed) _sampleLiveMissedWhileHidden = true;
  return !allowed;
}

function onLabtrakSampleLiveWake() {
  if (document.hidden) return;
  if (_sampleLiveMissedWhileHidden) {
    _sampleLiveMissedWhileHidden = false;
    void refreshLabtrakSampleLive({ reason: 'wake', force: true });
    return;
  }
  scheduleLabtrakSampleLive('wake');
}

function onLabtrakSampleLiveTick() {
  if (labtrakLiveDeferWhileHidden('poll')) return;
  void refreshLabtrakSampleLive({ reason: 'poll' });
}

async function ensureSamplesLoaded() {
  if (_samplesCloudComplete && labtrakSourceIsReady()) return allSamples;
  if (_labtrakSourceState === 'error' && !_samplesLoadPromise) return allSamples || [];
  if (!db) {
    setLabtrakSourceUnreachable('The lab database is not configured.');
    allSamples = [];
    return allSamples;
  }
  if (!samplesReadAllowed()) return allSamples || [];
  if (!_samplesLoadPromise) loadSamples();
  if (_samplesListPromise) return _samplesListPromise;
  return _samplesLoadPromise || Promise.resolve(allSamples);
}
let _dmOrphanCache = [];

function showDataMaintenancePanel(isAdmin) {
  const dmSect = document.getElementById('dataMaintenanceSection');
  if (!dmSect) return;
  if (!isAdmin) { dmSect.style.display = 'none'; return; }
  dmSect.style.display = 'block';
  const summary = document.getElementById('dmOrphanSummary');
  if (!db) {
    if (summary) summary.textContent = 'Connect to Supabase above, then tap SCAN.';
    return;
  }
  if (typeof dmScanOrphanStubs === 'function') dmScanOrphanStubs();
}

async function dmFetchOrphanStubs() {
  if (db) {
    try {
      const data = await fetchAllLabtrakRows(() => db.from('samples')
        .select('id,test_no,contract,status,record_kind,sample_type,deleted_at')
        .is('deleted_at', null));
      if (data) return data.filter(isLabOrphanStub);
    } catch (e) { console.warn('dmFetchOrphanStubs:', e); }
  }
  return (allSamples || []).filter(isLabOrphanStub);
}

async function dmScanOrphanStubs() {
  const summary = document.getElementById('dmOrphanSummary');
  const list = document.getElementById('dmOrphanList');
  if (summary) summary.textContent = 'Scanning…';
  _dmOrphanCache = await dmFetchOrphanStubs();
  if (summary) {
    summary.textContent = _dmOrphanCache.length
      ? _dmOrphanCache.length + ' orphan stub' + (_dmOrphanCache.length !== 1 ? 's' : '') + ' found'
      : 'No orphan stubs found — counts should match Soil Lab.';
  }
  if (list) {
    if (!_dmOrphanCache.length) {
      list.innerHTML = '';
    } else {
      list.innerHTML = _dmOrphanCache.slice(0, 25).map(s =>
        '<div style="padding:3px 0;border-bottom:1px solid var(--border);">' +
        (s.test_no || '—') + ' · ' + (s.contract || '—') +
        ' <span style="color:var(--muted);">(' + (s.record_kind || s.sample_type || s.status || 'stub') + ')</span></div>'
      ).join('') + (_dmOrphanCache.length > 25 ? '<div style="padding:6px 0;">…and ' + (_dmOrphanCache.length - 25) + ' more</div>' : '');
    }
  }
}

async function dmPurgeOrphanStubs() {
  if (!db) { showToast('Not connected to database', 'error'); return; }
  if (!_dmOrphanCache.length) await dmScanOrphanStubs();
  if (!_dmOrphanCache.length) { showToast('Nothing to clean up', 'info'); return; }
  const n = _dmOrphanCache.length;
  if (!confirm('Soft-delete ' + n + ' orphan stub row' + (n !== 1 ? 's' : '') + '?\n\nThese are not real lab samples (density-only / placeholder records).')) return;

  const now = new Date().toISOString();
  let ok = 0;
  for (const row of _dmOrphanCache) {
    const { error } = await db.from('samples').update({ deleted_at: now }).eq('id', row.id);
    if (!error) {
      ok++;
      logSampleHistory({ sampleId: row.id, testNo: row.test_no, action: 'soft_deleted', details: { reason: 'orphan_stub_cleanup' } });
    }
  }
  allSamples = (allSamples || []).filter(s => !_dmOrphanCache.some(o => o.id === s.id));
  _dmOrphanCache = [];
  showToast('Removed ' + ok + ' orphan stub' + (ok !== 1 ? 's' : ''), 'success');
  dmScanOrphanStubs();
  if (typeof loadSamples === 'function') loadSamples();
  if (typeof updateTopbarStatus === 'function') updateTopbarStatus();
  if (typeof renderDashboard === 'function') renderDashboard();
}

let showingArchived = false;

// All Samples reads every non-deleted row in public.samples, plus the stores in
// SAMPLE_REGISTRY_SOURCES. Deleting a row removes it from the store that list reads.
// A bore log deleted in the bore log module is dropped here, including any local copy.
const SAMPLE_REGISTRY_SOURCES = [
  { id: 'concrete', load: loadConcreteRegistryRows },
  { id: 'core', load: loadCoreRegistryRows },
  { id: 'borelog', load: loadBorelogRegistryRows },
  { id: 'field_test', load: loadUnlinkedFieldTestRows },
];
let sampleRegistryExtras = [];

function sampleRegistryCategory(row) {
  if (!row) return 'soil';
  if (row.test_category) return String(row.test_category).toLowerCase();
  if (row._registrySource) return String(row._registrySource);
  if (row.record_kind && row.record_kind !== 'lab_sample' && row.record_kind !== 'linked') {
    return String(row.record_kind).toLowerCase();
  }
  return 'soil';
}

function registryRows(samples) {
  const Offline = labtrakOfflineApi();
  let rows = (samples || []).concat(sampleRegistryExtras || []);
  if (Offline && typeof Offline.liveListExcludesDrafts === 'function') {
    rows = Offline.liveListExcludesDrafts(rows);
  }
  if (currentProjectFilter) {
    const key = String(currentProjectFilter).toLowerCase();
    rows = rows.filter(s => (s.contract || '').toLowerCase() === key);
  }
  return rows;
}

function filterRegistryExtraRows(rows) {
  return (rows || []).filter(row => {
    if (!row) return false;
    if (row._registrySource === 'core' && registryIdHidden('core', row._sourceId)) return false;
    if (row._registrySource === 'field_test' && registryIdHidden('field_test', row._sourceId)) return false;
    return true;
  });
}

function commitRegistryExtras(bySource) {
  const rows = [];
  SAMPLE_REGISTRY_SOURCES.forEach(source => {
    const part = bySource[source.id];
    if (Array.isArray(part)) rows.push.apply(rows, part);
  });
  sampleRegistryExtras = filterRegistryExtraRows(rows);
  return sampleRegistryExtras;
}

async function loadSampleRegistryExtras(onPart) {
  const bySource = {};
  await Promise.all(SAMPLE_REGISTRY_SOURCES.map(async (source) => {
    try {
      const part = await source.load();
      bySource[source.id] = Array.isArray(part) ? part : [];
    } catch (e) {
      console.warn('sample registry ' + source.id, e);
      bySource[source.id] = [];
    }
    commitRegistryExtras(bySource);
    if (typeof onPart === 'function') {
      try { onPart(source.id); } catch (e2) {}
    }
  }));
  return sampleRegistryExtras;
}

const REGISTRY_HIDE_KEY = 'labtrak_registry_hidden';
let _registryHideRaw = null;
let _registryHideMemo = null;

function readRegistryHidden() {
  try {
    const raw = JSON.parse(localStorage.getItem(REGISTRY_HIDE_KEY) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch (e) {
    return {};
  }
}

function registryIdHidden(source, id) {
  if (!source || id == null || id === '') return false;
  let raw = null;
  try { raw = localStorage.getItem(REGISTRY_HIDE_KEY); } catch (e) { raw = null; }
  if (raw !== _registryHideRaw) {
    _registryHideRaw = raw;
    try {
      const parsed = JSON.parse(raw || '{}');
      _registryHideMemo = parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
      _registryHideMemo = {};
    }
  }
  const list = (_registryHideMemo && _registryHideMemo[source]) || [];
  return list.includes(id) || list.includes(String(id));
}

function hideRegistryId(source, id) {
  if (!source || id == null || id === '') return;
  const all = readRegistryHidden();
  const list = Array.isArray(all[source]) ? all[source].slice() : [];
  if (!list.includes(id) && !list.includes(String(id))) list.push(id);
  all[source] = list.slice(-500);
  try { localStorage.setItem(REGISTRY_HIDE_KEY, JSON.stringify(all)); } catch (e) {}
  _registryHideRaw = null;
  _registryHideMemo = null;
}

function _idInSet(set, id) {
  if (!set || id == null || id === '') return false;
  return set.has(id) || set.has(String(id));
}

function borelogSampleIsDeleted(sample, pending, cloudDeleted) {
  if (!sample || !sample.id || sample.deleted_at) return true;
  const pendingDel = pending || { borelog_samples: new Set(), borelog_borings: new Set(), borelog_projects: new Set() };
  const cloud = cloudDeleted || { samples: new Set(), borings: new Set(), projects: new Set() };
  if (_idInSet(pendingDel.borelog_samples, sample.id) || _idInSet(cloud.samples, sample.id)) return true;
  if (sample.boring_id && (_idInSet(pendingDel.borelog_borings, sample.boring_id) || _idInSet(cloud.borings, sample.boring_id))) return true;
  if (sample.project_id && (_idInSet(pendingDel.borelog_projects, sample.project_id) || _idInSet(cloud.projects, sample.project_id))) return true;
  return false;
}

function queueBorelogTableDelete(table, id) {
  if (!table || !id) return;
  const q = readBorelogSyncQueue().filter(e => !(e.table === table && e.id === id));
  q.push({ table, op: 'delete', id });
  try { localStorage.setItem(BORELOG_SYNC_QUEUE_KEY, JSON.stringify(q)); } catch (e) {}
}

async function persistBorelogStoreCopy(store) {
  if (!store) return;
  const idb = await _readBorelogStoreFromIdb();
  if (idb != null) {
    await _writeBorelogKvToIdb(BORELOG_STORE_KEY, store);
    try { localStorage.removeItem(BORELOG_STORE_KEY); } catch (e) {}
  } else {
    try { localStorage.setItem(BORELOG_STORE_KEY, JSON.stringify(store)); } catch (e) {}
  }
  invalidateBorelogStoreCache();
}

async function loadCloudDeletedBorelogIds() {
  const out = { samples: new Set(), borings: new Set(), projects: new Set() };
  if (typeof db === 'undefined' || !db) return out;
  try {
    const [sDel, bDel, pDel] = await Promise.all([
      fetchAllLabtrakRows(() => db.from('borelog_samples').select('id').not('deleted_at', 'is', null)),
      fetchAllLabtrakRows(() => db.from('borelog_borings').select('id').not('deleted_at', 'is', null)),
      fetchAllLabtrakRows(() => db.from('borelog_projects').select('id').not('deleted_at', 'is', null)),
    ]);
    (sDel || []).forEach(r => { if (r && r.id) out.samples.add(r.id); });
    (bDel || []).forEach(r => { if (r && r.id) out.borings.add(r.id); });
    (pDel || []).forEach(r => { if (r && r.id) out.projects.add(r.id); });
  } catch (e) {}
  return out;
}

async function purgeDeletedBorelogSamples(store, pending, cloudDeleted) {
  if (!store) return false;
  store.samples = store.samples || {};
  let changed = false;
  Object.keys(store.samples).forEach(sid => {
    if (borelogSampleIsDeleted(store.samples[sid], pending, cloudDeleted)) {
      delete store.samples[sid];
      changed = true;
    }
  });
  if (changed) await persistBorelogStoreCopy(store);
  return changed;
}

function paintAllSamples() {
  const rows = registryRows(allSamples);
  updateStats(rows);
  refreshSampleTypeFilters(rows);
  const dash = document.getElementById('dashboard-view');
  if (dash && dash.classList.contains('active')) {
    filterTable();
    window._sampleTableStale = false;
  } else {
    window._sampleTableStale = true;
  }
}

async function loadConcreteRegistryRows() {
  if (typeof refreshConcreteSetsIfConnected === 'function') {
    const pull = refreshConcreteSetsIfConnected();
    if (pull && typeof pull.then === 'function') {
      try { await pull; } catch (e) {}
    }
  }
  if (typeof concreteSetsForQueue !== 'function') return [];
  return concreteSetsForQueue().map(row => ({
    ...row,
    _registrySource: 'concrete',
    _sourceId: row._concreteSetId,
  }));
}

async function loadCoreRegistryRows() {
  if (showingArchived) return [];
  let rows = [];
  let loaded = false;
  if (typeof db !== 'undefined' && db) {
    try {
      rows = await loadAllCoreDrillsFromCloud();
      loaded = true;
    } catch (e) {
      setLabtrakSourceUnreachable(e);
      return [];
    }
  }
  if (!loaded) return [];
  rows = rows.filter(c => c && c.id && !registryIdHidden('core', c.id));
  window.allCoreDrills = rows;
  return rows.map(c => ({
    _registrySource: 'core',
    _sourceId: c.id,
    id: 'core:' + c.id,
    test_no: c.test_no || (c.core_no ? ('Core ' + c.core_no) : 'Core'),
    contract: c.contract || '',
    location: [c.station, c.location, c.road].filter(Boolean).join(' · '),
    material_type: c.layer_type || 'Core',
    sampled_by: c.sampled_by || '',
    date_sampled: c.date_drilled || '',
    created_at: c.created_at || '',
    status: 'complete',
    test_category: 'core',
  }));
}

/* The bore log part of the registry (6 table reads) is reused by background refreshes
   (the poll, realtime, wake) for up to BORELOG_REGISTRY_MAX_AGE_MS. First load, opening
   a view, the Refresh button and any other direct load read it fresh. Rows deleted on
   this device since then are still dropped through the pending-delete sets. */
const BORELOG_REGISTRY_MAX_AGE_MS = 10 * 60 * 1000;
let _borelogRegistryCache = null;

async function loadBorelogRegistryRows() {
  if (showingArchived) return [];
  const pending = (typeof getBorelogPendingDeleteSets === 'function')
    ? getBorelogPendingDeleteSets()
    : { borelog_samples: new Set(), borelog_borings: new Set(), borelog_projects: new Set() };
  const D = (typeof window !== 'undefined' && window.LabtrakDelta) || null;
  if (D && D.registryCacheUsable(labtrakIsBackgroundRefresh(), _borelogRegistryCache, Date.now(), BORELOG_REGISTRY_MAX_AGE_MS)) {
    return _borelogRegistryCache.rows.filter(r => !borelogSampleIsDeleted(
      { id: r._sourceId, boring_id: r._boringId, project_id: r._borelogProjectId }, pending, null));
  }
  let cloudOk = false;
  const cloudDeleted = await loadCloudDeletedBorelogIds();
  let store = null;
  try {
    if (typeof getAuthoritativeBorelogStore === 'function') store = await getAuthoritativeBorelogStore();
  } catch (e) {}
  if (store) await purgeDeletedBorelogSamples(store, pending, cloudDeleted);

  const byId = new Map();
  const add = (sample, project, boring) => {
    if (borelogSampleIsDeleted(sample, pending, cloudDeleted)) return;
    const contract = (project && (project.contract || project.contract_no || project.name)) || '';
    const boringNo = boring && (boring.boring_no || boring.boringNo || '');
    byId.set(String(sample.id), {
      _registrySource: 'borelog',
      _sourceId: sample.id,
      _boringId: sample.boring_id || '',
      _borelogProjectId: sample.project_id || '',
      id: 'borelog:' + sample.id,
      test_no: sample.sample_no != null && sample.sample_no !== '' ? ('S-' + sample.sample_no) : 'Boring sample',
      contract: contract,
      location: boringNo ? ('Boring ' + boringNo) : ((project && project.location) || ''),
      material_type: 'Boring sample',
      sampled_by: (project && (project.logged_by || project.driller)) || '',
      date_sampled: String(sample.created_at || '').slice(0, 10),
      created_at: sample.created_at || '',
      status: 'complete',
      test_category: 'borelog',
    });
  };
  const projects = (store && store.projects) || {};
  const borings = (store && store.borings) || {};
  Object.values((store && store.samples) || {}).forEach(s => add(s, projects[s.project_id], borings[s.boring_id]));
  if (typeof db !== 'undefined' && db) {
    try {
      const [sRes, pRes, bRes] = await Promise.all([
        fetchAllLabtrakRows(() => db.from('borelog_samples').select('id,boring_id,project_id,sample_no,created_at,deleted_at').is('deleted_at', null)),
        fetchAllLabtrakRows(() => db.from('borelog_projects').select('id,contract,name,location,logged_by,driller').is('deleted_at', null)),
        fetchAllLabtrakRows(() => db.from('borelog_borings').select('id,project_id,boring_no').is('deleted_at', null)),
      ]);
      const cloudProjects = {};
      (pRes || []).forEach(p => { if (p && p.id) cloudProjects[p.id] = p; });
      const cloudBorings = {};
      (bRes || []).forEach(b => { if (b && b.id) cloudBorings[b.id] = b; });
      (sRes || []).forEach(s => {
        if (borelogSampleIsDeleted(s, pending, cloudDeleted)) return;
        add(s, cloudProjects[s.project_id], cloudBorings[s.boring_id]);
      });
      cloudOk = true;
    } catch (e) {}
  }
  const out = [...byId.values()];
  if (cloudOk) _borelogRegistryCache = { rows: out, at: Date.now() };
  return out;
}

async function loadUnlinkedFieldTestRows() {
  if (showingArchived) return [];
  const linkedFieldIds = new Set((allSamples || []).map(s => s.field_test_id).filter(Boolean));
  let rows = [];
  let loaded = false;
  if (typeof db !== 'undefined' && db) {
    try {
      const all = await loadAllFieldTestsFromCloud();
      rows = (all || []).filter(t => t && !t.sample_id);
      loaded = true;
    } catch (e) {
      setLabtrakSourceUnreachable(e);
      return [];
    }
  }
  if (!loaded) return [];
  if (window.allFieldTests) {
    window.allFieldTests = window.allFieldTests.filter(t => !(t && registryIdHidden('field_test', t.id)));
  }
  return rows.filter(t => t && t.id && !t.sample_id && !linkedFieldIds.has(t.id) && !registryIdHidden('field_test', t.id)).map(t => ({
    _registrySource: 'field_test',
    _sourceId: t.id,
    id: 'field_test:' + t.id,
    test_no: t.test_no || 'Field test',
    contract: t.contract || '',
    location: t.location || '',
    material_type: t.material_type || t.field_workflow || 'Field test',
    sampled_by: t.sampled_by || '',
    date_sampled: t.date_sampled || t.test_date || '',
    created_at: t.created_at || '',
    status: t.status || 'open',
    test_category: 'field_test',
  }));
}

async function loadSamples(force) {
  if (force && typeof force === 'object') force = !!force.force;
  if (_samplesLoadPromise) return _samplesLoadPromise;
  if (!force && _samplesCloudComplete && _samplesCloudAt && Date.now() - _samplesCloudAt < 4000 && labtrakSourceIsReady()) {
    paintAllSamplesViews();
    return allSamples;
  }
  _samplesLoadPromise = _loadSamplesImpl().finally(() => { _samplesLoadPromise = null; });
  return _samplesLoadPromise;
}

function paintAllSamplesViews() {
  if (currentProjectFilter) {
    const _bc2 = document.getElementById('projectBreadcrumb');
    const _bc2n = document.getElementById('breadcrumbProjectName');
    if (_bc2) _bc2.style.display = 'flex';
    if (_bc2n && currentProjectName) _bc2n.textContent = currentProjectName;
  }
  paintAllSamples();
  updateTopbarStatus();
  if (typeof refreshApprovalBadge === 'function') refreshApprovalBadge();
  refreshSampleDependentViews();
}

function cancelScheduledSamplePaint() {
  _samplePaintPending = false;
  if (_samplePaintRaf && typeof cancelAnimationFrame === 'function') {
    try { cancelAnimationFrame(_samplePaintRaf); } catch (e) {}
  }
  _samplePaintRaf = 0;
  if (_samplePaintTimer) {
    clearTimeout(_samplePaintTimer);
    _samplePaintTimer = 0;
  }
}

function schedulePaintAllSamplesViews() {
  if (_samplePaintPending) return;
  _samplePaintPending = true;
  const fire = () => {
    _samplePaintRaf = 0;
    if (_samplePaintTimer) {
      clearTimeout(_samplePaintTimer);
      _samplePaintTimer = 0;
    }
    if (!_samplePaintPending) return;
    if (window._homeHubDragging) {
      queuePaint();
      return;
    }
    _samplePaintPending = false;
    paintAllSamplesViews();
  };
  const queuePaint = () => {
    if (typeof requestAnimationFrame === 'function') {
      _samplePaintRaf = requestAnimationFrame(fire);
      _samplePaintTimer = setTimeout(fire, 50);
    } else {
      _samplePaintTimer = setTimeout(fire, 50);
    }
  };
  queuePaint();
}

async function _loadSamplesImpl() {
  let resolveList;
  _samplesListPromise = new Promise(r => { resolveList = r; });
  const finishSamplesList = () => {
    if (!resolveList) return;
    const done = resolveList;
    resolveList = null;
    done(allSamples);
  };
  if (!samplesReadAllowed()) {
    finishSamplesList();
    return;
  }
  showTableSkeleton('sampleTableBody', 9, 6);
  _samplesCloudComplete = false;
  let painted = false;
  let extrasStarted = false;
  let extrasPromise = Promise.resolve();
  const startExtras = () => {
    if (extrasStarted) return extrasPromise;
    extrasStarted = true;
    extrasPromise = loadSampleRegistryExtras(() => {
      if (painted) paintNow();
    });
    return extrasPromise;
  };
  const paintNow = () => {
    schedulePaintAllSamplesViews();
    painted = true;
    startExtras();
    finishSamplesList();
  };
  if (!db) {
    setLabtrakSourceUnreachable('The lab database is not configured.');
    allSamples = [];
    paintNow();
    await extrasPromise;
    cancelScheduledSamplePaint();
    paintAllSamplesViews();
    return;
  }
  try {
    const data = await labtrakDeltaOrFull('samples', {
      mode: showingArchived ? 'archived' : 'live',
      select: '*',
      heavyKeys: ['lab_data', 'nuclear_data', 'density_data'],
      query: (cols) => {
        let q = db.from('samples').select(cols).is('deleted_at', null);
        if (!showingArchived) q = q.or('archived.is.null,archived.eq.false');
        else q = q.eq('archived', true);
        return q;
      },
      onPage: function onSamplePage(soFar) {
        applyCloudSamples(soFar, { partial: true });
        paintNow();
      },
    });
    applyCloudSamples(data);
    paintNow();
  } catch (error) {
    setLabtrakSourceUnreachable(error);
    allSamples = [];
    paintNow();
  }
  finishSamplesList();
  await extrasPromise;
  cancelScheduledSamplePaint();
  paintAllSamplesViews();
}
async function unarchiveSample(id, testNo) {
  const { error } = await db.from('samples').update({ archived: false }).eq('id', id);
  if (error) { showToast('Restore failed: ' + error.message, 'error'); return; }
  logSampleHistory({ sampleId: id, testNo, action: 'unarchived' });
  showToast(`Sample ${testNo} restored`, 'success');
  loadSamples(true);
}

function toggleArchivedView() {
  showingArchived = !showingArchived;
  const btn = document.getElementById('archiveToggleBtn');
  if (showingArchived) {
    btn.innerHTML = '<i class="lti lti-folder" aria-hidden="true"></i> SHOW ACTIVE';
    btn.style.borderColor = 'var(--gold)';
    btn.style.color = 'var(--gold)';
  } else {
    btn.innerHTML = '<i class="lti lti-archive" aria-hidden="true"></i> SHOW ARCHIVED';
    btn.style.borderColor = '';
    btn.style.color = '';
  }
  loadSamples(true);
}
function sampleTypeBadgeHtml(s) {
  const cat = sampleRegistryCategory(s);
  const agg = cat === 'aggregate';
  const bg = agg ? 'rgba(200,167,67,0.15)' : 'rgba(74,144,200,0.15)';
  const color = agg ? 'var(--gold)' : 'var(--accent2)';
  const label = (typeof queueTypeLabel === 'function' ? queueTypeLabel(s) : cat).toUpperCase();
  return `<span style="font-family:var(--mono);font-size:9px;padding:2px 6px;border-radius:2px;background:${bg};color:${color};">${mapEscHtml(label)}</span>`;
}

function registryOpenAttrs(s) {
  return ` data-source="${mapEscHtml(s._registrySource || '')}" data-source-id="${mapEscHtml(s._sourceId || '')}" data-boring-id="${mapEscHtml(s._boringId || '')}" data-project-id="${mapEscHtml(s._borelogProjectId || '')}" data-contract="${mapEscHtml(s.contract || '')}" data-test-no="${mapEscHtml(s.test_no || '')}"`;
}

function openRegistryRow(el) {
  if (!el || !el.getAttribute) return;
  openSearchRegistryRow({
    _registrySource: el.getAttribute('data-source'),
    _sourceId: el.getAttribute('data-source-id') || '',
    _boringId: el.getAttribute('data-boring-id') || '',
    _borelogProjectId: el.getAttribute('data-project-id') || '',
    contract: el.getAttribute('data-contract') || '',
  });
}

function openSearchRegistryRow(row) {
  if (!row) return;
  const source = row._registrySource || '';
  const id = row._sourceId || row._concreteSetId || '';
  if (source === 'concrete') { openConcreteFromQueue(id); return; }
  if (source === 'core') {
    switchView('coredrill');
    return;
  }
  if (source === 'field_test') {
    switchView('fieldcontrol');
    setTimeout(() => { if (typeof fcSetModuleMode === 'function') fcSetModuleMode('event'); }, 80);
    return;
  }
  if (source === 'borelog' && typeof openBoreLog === 'function') {
    openBoreLog({
      boringId: row._boringId || '',
      borelogProjectId: row._borelogProjectId || '',
      contract: row.contract || '',
    });
    return;
  }
  if (typeof openFoundSample === 'function') openFoundSample(row);
}

function deleteListedSample(el) {
  if (!el || !el.getAttribute) return;
  deleteSample(el.getAttribute('data-sample-id') || '', el.getAttribute('data-test-no') || '');
}

function forgetRegistryExtra(source, id) {
  sampleRegistryExtras = (sampleRegistryExtras || []).filter(s => !(s && s._registrySource === source && String(s._sourceId) === String(id)));
}

async function deleteBorelogRegistrySample(sampleId) {
  if (!sampleId) return;
  let store = null;
  try {
    if (typeof getAuthoritativeBorelogStore === 'function') store = await getAuthoritativeBorelogStore();
  } catch (e) {}
  if (store) {
    store.samples = store.samples || {};
    if (store.samples[sampleId]) {
      delete store.samples[sampleId];
      await persistBorelogStoreCopy(store);
    }
  }
  try {
    const raw = localStorage.getItem(BORELOG_STORE_KEY);
    if (raw) {
      const mirror = JSON.parse(raw);
      if (mirror && mirror.samples && mirror.samples[sampleId]) {
        delete mirror.samples[sampleId];
        localStorage.setItem(BORELOG_STORE_KEY, JSON.stringify(mirror));
      }
    }
  } catch (e) {}
  queueBorelogTableDelete('borelog_samples', sampleId);
  if (typeof db !== 'undefined' && db) {
    const now = new Date().toISOString();
    try {
      const { error } = await db.from('borelog_samples').update({ deleted_at: now, updated_at: now }).eq('id', sampleId);
      if (error) console.warn('borelog registry delete', error);
    } catch (e) {
      console.warn('borelog registry delete', e);
    }
    if (typeof flushBorelogSyncQueueFromLabtrak === 'function') {
      try { await flushBorelogSyncQueueFromLabtrak(); } catch (e) {}
    }
  }
}

async function deleteConcreteRegistrySample(id) {
  if (!id || typeof loadConcreteSets !== 'function' || typeof saveConcreteSets !== 'function') return;
  if (typeof unqueueConcreteUpsert === 'function') unqueueConcreteUpsert(id);
  saveConcreteSets(loadConcreteSets().filter(s => s && s.id !== id));
  if (typeof deleteConcreteSetFromCloud === 'function') await deleteConcreteSetFromCloud(id);
  try { if (typeof renderConcreteLog === 'function') renderConcreteLog(); } catch (e) {}
}

async function deleteCoreRegistrySample(id) {
  if (!id) return;
  hideRegistryId('core', id);
  if (window.allCoreDrills) window.allCoreDrills = window.allCoreDrills.filter(c => c && c.id !== id);
  if (typeof activeFC_sessionCores !== 'undefined') {
    activeFC_sessionCores = (activeFC_sessionCores || []).filter(c => c && c.id !== id);
  }
  if (typeof db !== 'undefined' && db) {
    try {
      const { error } = await db.from('core_drills').delete().eq('id', id);
      if (error) console.warn('core registry delete', error);
    } catch (e) {
      console.warn('core registry delete', e);
    }
  }
  try { if (typeof fcRenderCoreList === 'function') fcRenderCoreList(); } catch (e) {}
}

async function deleteFieldRegistrySample(id) {
  if (!id) return;
  hideRegistryId('field_test', id);
  if (window.allFieldTests) window.allFieldTests = (window.allFieldTests || []).filter(t => t && t.id !== id);
  if (typeof db !== 'undefined' && db) {
    try {
      const { error } = await db.from('field_tests').delete().eq('id', id);
      if (error) console.warn('field registry delete', error);
    } catch (e) {
      console.warn('field registry delete', e);
    }
  }
}

async function deleteRegistryRow(el) {
  if (!el || !el.getAttribute) return;
  const source = el.getAttribute('data-source') || '';
  const id = el.getAttribute('data-source-id') || '';
  const testNo = el.getAttribute('data-test-no') || 'this sample';
  if (!source || !id) return;
  const labels = { borelog: 'bore log sample', concrete: 'concrete set', core: 'core', field_test: 'field test' };
  const kind = labels[source] || 'sample';
  if (!confirm('Delete ' + kind + ' ' + testNo + ' from All Samples?\n\nIt will be removed from this list.')) return;
  if (source === 'borelog') await deleteBorelogRegistrySample(id);
  else if (source === 'concrete') await deleteConcreteRegistrySample(id);
  else if (source === 'core') await deleteCoreRegistrySample(id);
  else if (source === 'field_test') await deleteFieldRegistrySample(id);
  else return;
  forgetRegistryExtra(source, id);
  if (typeof paintAllSamples === 'function') paintAllSamples();
  if (typeof updateTopbarStatus === 'function') updateTopbarStatus();
  showToast(testNo + ' deleted', 'success');
}

function _externalSampleRowHtml(s) {
  return `<tr>
      <td class="test-no">${mapEscHtml(s.test_no || '')}</td>
      <td>${mapEscHtml(s.contract || '—')}</td>
      <td>${sampleTypeBadgeHtml(s)}</td>
      <td class="location-cell">${mapEscHtml(s.location || '—')}</td>
      <td>${mapEscHtml(s.material_type || '—')}</td>
      <td>${mapEscHtml(s.sampled_by || '—')}</td>
      <td style="font-family:var(--mono);font-size:11px;">${mapEscHtml(s.date_sampled || '—')}</td>
      <td><span class="badge badge-${mapEscHtml(s.status || 'pending')}">${mapEscHtml((s.status || 'pending').toUpperCase())}</span></td>
      <td class="sample-row-actions"><button type="button" class="action-btn-main"${registryOpenAttrs(s)} onclick="openRegistryRow(this)">Open</button><button type="button" class="action-btn-main danger"${registryOpenAttrs(s)} onclick="deleteRegistryRow(this)">Delete</button></td>
    </tr>`;
}

function _sampleRowHtml(s) {
  if (s && s._registrySource) return _externalSampleRowHtml(s);
  const soilActions = sampleRegistryCategory(s) === 'soil';
  return `<tr>
      <td class="test-no">${s.test_no}</td>
      <td>${s.contract || '—'}</td>
      <td>${sampleTypeBadgeHtml(s)}</td>
      <td class="location-cell">${s.location || '—'}</td>
      <td>${s.material_type || '—'}</td>
      <td>${s.sampled_by || '—'}</td>
      <td style="font-family:var(--mono);font-size:11px;">${s.date_sampled || '—'}</td>
      <td><span class="badge badge-${s.status || 'pending'}">${(s.status||'pending').toUpperCase()}</span></td>
      <td>
        <div class="action-dropdown">
          <button class="action-btn-main" onclick="toggleDropdown(event,'${s.id}')">Actions <i class="lti lti-chevron-down" aria-hidden="true"></i></button>
          <div class="action-menu" id="menu_${s.id}">
            <div class="action-menu-item accent" onclick="closeDropdowns();viewQR('${s.id}')"><span class="ami-icon"><i class="lti lti-qr-code" aria-hidden="true"></i></span> Print QR Label</div>
            <div class="action-menu-item accent" onclick="closeDropdowns();loadIntoLab('${s.id}')"><span class="ami-icon"><i class="lti lti-microscope" aria-hidden="true"></i></span> Lab Entry</div>
            ${s.status === 'complete' ? `<div class="action-menu-item accent" onclick="closeDropdowns();viewReport('${s.id}')"><span class="ami-icon"><i class="lti lti-file-text" aria-hidden="true"></i></span> View Report</div>` : ''}
            ${soilActions ? `
              <div class="action-menu-item purple" onclick="closeDropdowns();openNuclearDensity('${s.id}')"><span class="ami-icon"><i class="lti lti-nuclear-gauge" aria-hidden="true"></i></span> Nuclear Density (DMF-68C)</div>
              <div class="action-menu-item purple" onclick="closeDropdowns();openDensity('${s.id}')"><span class="ami-icon"><i class="lti lti-clipboard-list" aria-hidden="true"></i></span> LB-68 Field Density Summary</div>
            ` : ''}
            <div class="action-menu-item" onclick="closeDropdowns();openEditSample('${s.id}')"><span class="ami-icon"><i class="lti lti-pencil" aria-hidden="true"></i></span> Edit Info</div>
            <div class="action-menu-item" onclick="closeDropdowns();showSampleHistory('${s.id}','${s.test_no}')"><span class="ami-icon"><i class="lti lti-history" aria-hidden="true"></i></span> History</div>
            ${s.archived ?
              `<div class="action-menu-item gold" onclick="closeDropdowns();unarchiveSample('${s.id}','${s.test_no}')"><span class="ami-icon"><i class="lti lti-archive-restore" aria-hidden="true"></i></span> Restore</div>` :
              `<div class="action-menu-item gold" onclick="closeDropdowns();archiveSample('${s.id}','${s.test_no}')"><span class="ami-icon"><i class="lti lti-archive" aria-hidden="true"></i></span> Archive</div>`
            }
            <div class="action-menu-item danger" onclick="closeDropdowns();deleteSample('${s.id}','${s.test_no}')"><span class="ami-icon"><i class="lti lti-trash" aria-hidden="true"></i></span> Delete</div>
          </div>
        </div>
      </td>
    </tr>`;
}

function queueStatusMeta(status) {
  const s = status || 'pending';
  if (s === 'complete') return { label: 'Complete', cls: 'complete' };
  if (s === 'density') return { label: 'Field', cls: 'density' };
  if (s === 'approved') return { label: 'Approval', cls: 'approved' };
  return { label: 'Queue', cls: '' };
}

function queueTypeLabel(sample) {
  const cat = sampleRegistryCategory(sample);
  if (cat === 'aggregate') return 'Agg';
  if (cat === 'concrete') return 'Concrete';
  if (cat === 'borelog') return 'Bore log';
  if (cat === 'field_test') return 'Field';
  if (cat === 'core') return 'Core';
  if (cat === 'soil') return 'Soil';
  return cat.charAt(0).toUpperCase() + cat.slice(1);
}

function queueDateLabel(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  return m ? (m[2] + '/' + m[3] + '/' + m[1]) : (iso || '');
}

let _queueSort = 'newest';

function concreteSetQueueStatus(set) {
  const cyls = set.cylinders || [];
  if (cyls.length && cyls.every(c => c.status === 'broken')) return 'complete';
  return 'pending';
}

function concreteSetsForQueue() {
  if (typeof loadConcreteSets !== 'function') return [];
  let sets = [];
  try { sets = loadConcreteSets() || []; } catch (e) { return []; }
  const archivedView = typeof showingArchived !== 'undefined' && showingArchived;
  const pendingConcreteDeletes = (typeof getConcretePendingDeleteIds === 'function') ? getConcretePendingDeleteIds() : new Set();
  return sets.filter(set => {
    if (!set || !set.id || pendingConcreteDeletes.has(set.id)) return false;
    const Offline = typeof labtrakOfflineApi === 'function' ? labtrakOfflineApi() : null;
    if (Offline && Offline.isDraftRow && Offline.isDraftRow(set)) return false;
    if (!!set.archived !== archivedView) return false;
    return true;
  }).map(set => ({
    id: 'concrete:' + set.id,
    _queueKind: 'concrete',
    _concreteSetId: set.id,
    test_no: set.testNo || concreteSetLabel(set) || set.id,
    contract: set.contract || '',
    location: set.pourLocation || set.location || '',
    material_type: set.mixDesign || set.concreteClass || '',
    date_sampled: set.castDate || String(set.createdAt || '').slice(0, 10),
    created_at: set.createdAt || set.castDate || '',
    test_category: 'concrete',
    status: concreteSetQueueStatus(set),
    sampled_by: set.sampledBy || ''
  }));
}

function renderSampleQueue(samples) {
  const source = Array.isArray(samples) ? samples : (window._queueSamples || []);
  window._queueSamples = source;
  const list = document.getElementById('sampleQueueList');
  if (!list) return;
  const statusFilter = (document.getElementById('queueStatusFilter') || {}).value || '';
  const typeFilter = (document.getElementById('queueTypeFilter') || {}).value || '';
  const rows = source.filter(s => {
    const status = s.status || 'pending';
    if (statusFilter === 'pending') {
      if (status === 'complete' || status === 'density' || status === 'approved') return false;
    } else if (statusFilter && status !== statusFilter) {
      return false;
    }
    const cat = sampleRegistryCategory(s);
    if (typeFilter && cat !== typeFilter) return false;
    return true;
  });
  rows.sort((a, b) => {
    const da = a.date_sampled || a.created_at || '';
    const db = b.date_sampled || b.created_at || '';
    return _queueSort === 'oldest' ? String(da).localeCompare(String(db)) : String(db).localeCompare(String(da));
  });
  const countEl = document.getElementById('queuePhoneCount');
  if (countEl) {
    if (typeof showingArchived !== 'undefined' && showingArchived) {
      countEl.textContent = source.length + ' archived';
    } else {
      const queued = source.filter(s => {
        const status = s.status || 'pending';
        return status !== 'complete' && status !== 'density' && status !== 'approved';
      }).length;
      countEl.textContent = queued + ' in queue · ' + source.length + (source.length === 1 ? ' sample' : ' samples');
    }
  }
  if (!rows.length) {
    list.innerHTML = '<div class="queue-empty"><div class="queue-empty-mark" aria-hidden="true"><svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M24 8h16M22 8c-2 10-8 16-8 28a18 18 0 0036 0c0-12-6-18-8-28"/><path d="M20 40h24"/></svg></div><div class="queue-empty-title">No samples match your filter.</div><div>Try another status or type, or create a new sample.</div><button type="button" class="queue-new" onclick="phoneNewSample()">+ New Sample</button></div>';
    syncQueueChips(0);
  } else {
    list.innerHTML = rows.map(s => {
      const meta = queueStatusMeta(s.status);
      const sub = [s.contract, s.location].filter(Boolean).join(' · ') || '—';
      const metaLine = [queueTypeLabel(s), s.material_type, queueDateLabel(s.date_sampled)].filter(Boolean).join(' · ');
      const open = s._registrySource ? 'openRegistryRow(this)' : `openSampleHub('${mapEscHtml(s.id)}')`;
      const attrs = s._registrySource ? registryOpenAttrs(s) : '';
      const remove = s._registrySource
        ? `<span role="button" tabindex="0" class="queue-card-delete"${registryOpenAttrs(s)} onclick="event.stopPropagation();event.preventDefault();deleteRegistryRow(this)">Delete</span>`
        : `<span role="button" tabindex="0" class="queue-card-delete" data-sample-id="${mapEscHtml(s.id || '')}" data-test-no="${mapEscHtml(s.test_no || '')}" onclick="event.stopPropagation();event.preventDefault();deleteListedSample(this)">Delete</span>`;
      return `<button type="button" class="queue-card"${attrs} onclick="${open}">
        <div class="queue-card-top">
          <div class="queue-card-no">${mapEscHtml(s.test_no || 'Sample')}</div>
          <div class="queue-card-status ${meta.cls}">${meta.label}</div>
        </div>
        <div class="queue-card-sub">${mapEscHtml(sub)}</div>
        <div class="queue-card-meta">${mapEscHtml(metaLine)}</div>
        <div class="queue-card-actions">${remove}</div>
      </button>`;
    }).join('');
    syncQueueChips(rows.length);
  }
  queueRefreshConcreteSets();
}

function queueRefreshConcreteSets() {
  const pull = (typeof refreshConcreteSetsIfConnected === 'function') ? refreshConcreteSetsIfConnected() : null;
  if (!pull || typeof pull.then !== 'function' || renderSampleQueue._waiting) return;
  renderSampleQueue._waiting = true;
  pull.finally(() => {
    renderSampleQueue._waiting = false;
    if (!document.getElementById('dashboard-view')?.classList.contains('active')) return;
    loadSampleRegistryExtras().then(() => {
      if (document.getElementById('dashboard-view')?.classList.contains('active')) paintAllSamples();
    }).catch(() => {});
  });
}

function refreshSampleTypeFilters(rows) {
  const present = new Set((rows || []).map(sampleRegistryCategory));
  const base = [
    ['', 'All', 'All'],
    ['soil', 'Soil', 'Soil'],
    ['aggregate', 'Aggregate', 'Agg'],
    ['concrete', 'Concrete', 'Concrete'],
  ];
  const known = new Set(base.map(b => b[0]));
  const extra = [...present].filter(c => c && !known.has(c)).sort();
  const options = base.concat(extra.map(c => {
    const label = queueTypeLabel({ test_category: c });
    return [c, label, label];
  }));
  const sel = document.getElementById('queueTypeFilter');
  const current = sel ? sel.value : '';
  if (sel) {
    sel.innerHTML = options.map(([v, longLabel]) => `<option value="${mapEscHtml(v)}">${mapEscHtml(v ? longLabel : 'All')}</option>`).join('');
    if ([...sel.options].some(o => o.value === current)) sel.value = current;
  }
  const chips = document.getElementById('queueTypeChips');
  if (chips) {
    const type = sel ? sel.value : current;
    chips.innerHTML = options.map(([v, , shortLabel]) => {
      const on = (v || '') === (type || '') ? ' class="on"' : '';
      return `<button type="button"${on} data-value="${mapEscHtml(v)}" onclick="queueSetFilter('type', this.dataset.value, this)">${mapEscHtml(shortLabel)}</button>`;
    }).join('');
  }
}

function syncQueueChips(visible) {
  const status = (typeof showingArchived !== 'undefined' && showingArchived)
    ? 'archive'
    : ((document.getElementById('queueStatusFilter') || {}).value || '');
  const type = (document.getElementById('queueTypeFilter') || {}).value || '';
  document.querySelectorAll('#queueStatusChips button').forEach(b => b.classList.toggle('on', b.dataset.value === status));
  document.querySelectorAll('#queueTypeChips button').forEach(b => b.classList.toggle('on', (b.dataset.value || '') === type));
  const count = document.getElementById('queueVisibleCount');
  if (count) count.textContent = visible + (visible === 1 ? ' sample' : ' samples');
  const sortBtn = document.getElementById('queueSortBtn');
  if (sortBtn) sortBtn.textContent = _queueSort === 'oldest' ? 'Oldest' : 'Newest';
}

function queueSetFilter(kind, value) {
  if (kind === 'status' && value === 'archive') {
    toggleArchivedView();
    return;
  }
  if (kind === 'status' && showingArchived) {
    const sel = document.getElementById('queueStatusFilter');
    if (sel) sel.value = value;
    toggleArchivedView();
    return;
  }
  const sel = document.getElementById(kind === 'type' ? 'queueTypeFilter' : 'queueStatusFilter');
  if (sel) {
    const next = value || '';
    if (next && ![...sel.options].some(o => o.value === next)) {
      const opt = document.createElement('option');
      opt.value = next;
      opt.textContent = next;
      sel.appendChild(opt);
    }
    sel.value = next;
  }
  renderSampleQueue(window._queueSamples);
}

function queueToggleSort() {
  _queueSort = _queueSort === 'newest' ? 'oldest' : 'newest';
  renderSampleQueue(window._queueSamples);
}

function openConcreteFromQueue(setId) {
  switchView('concrete');
  if (typeof switchConcreteTab === 'function') switchConcreteTab('log');
  if (!setId) return;
  requestAnimationFrame(() => {
    const card = [...document.querySelectorAll('#csub-log .card')].find(el => (el.textContent || '').includes(setId));
    if (card) card.scrollIntoView({ block: 'nearest' });
  });
}
let _sampleHubId = '';

function _sampleHubRecord(id) {
  return (allSamples || []).find(s => s.id === id)
    || (window._queueSamples || []).find(s => s.id === id)
    || null;
}

function openSampleHub(id) {
  const sample = _sampleHubRecord(id);
  if (!sample) return;
  _sampleHubId = id;
  const meta = queueStatusMeta(sample.status);
  const statusEl = document.getElementById('sampleHubStatus');
  const titleEl = document.getElementById('sampleHubTitle');
  const metaEl = document.getElementById('sampleHubMeta');
  if (statusEl) statusEl.textContent = meta.label;
  if (titleEl) titleEl.textContent = sample.test_no || 'Sample';
  if (metaEl) {
    metaEl.textContent = [sample.contract, queueTypeLabel(sample), queueDateLabel(sample.date_sampled)].filter(Boolean).join(' · ');
  }
  document.getElementById('sampleHub')?.classList.add('open');
}

function closeSampleHub() {
  document.getElementById('sampleHub')?.classList.remove('open');
  _sampleHubId = '';
}

function sampleHubAction(action) {
  const id = _sampleHubId;
  const sample = _sampleHubRecord(id);
  if (!sample) { closeSampleHub(); return; }
  const testNo = sample.test_no || '';
  closeSampleHub();
  if (action === 'archive') { archiveSample(id, testNo); return; }
  if (action === 'history') { showSampleHistory(id, testNo); return; }
  if (action === 'info' || action === 'notes') { openEditSample(id); return; }
  if (action === 'reports' && (sample.status === 'complete' || sample.status === 'approved')) { viewReport(id); return; }
  openSample(id);
}

function renderTable(samples) {
  renderSampleQueue(samples);
  const tbody = document.getElementById('sampleTableBody');
  if (!tbody) return;
  if (!samples || !samples.length) {
    tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:var(--muted);padding:24px;font-family:var(--mono);font-size:11px;">No samples found. Create one in the Field tab.</td></tr>';
    return;
  }

  // Only group when viewing a specific project
  if (!currentProjectFilter) {
    tbody.innerHTML = samples.map(_sampleRowHtml).join('');
    return;
  }

  // Store for toggle re-render
  window._lastRenderSamples = samples;

  // ── Grouped view: bucket by source (soil) or supplied_by (aggregate) ──
  const groups = {};
  samples.forEach(s => {
    const key = (s.test_category === 'aggregate'
      ? (s.supplied_by || s.source || '—')
      : (s.source || '—')
    ).trim() || '—';
    if (!groups[key]) groups[key] = [];
    groups[key].push(s);
  });

  // Sort group keys alphabetically, '—' last
  const keys = Object.keys(groups).sort((a, b) => {
    if (a === '—') return 1; if (b === '—') return -1;
    return a.localeCompare(b);
  });

  // Track which groups are collapsed (default all expanded)
  if (!window._projGroupCollapsed) window._projGroupCollapsed = {};

  let html = '';
  keys.forEach(key => {
    const grpSamples = groups[key];
    const grpId = 'grp_' + key.replace(/[^a-z0-9]/gi, '_');
    const collapsed = !!window._projGroupCollapsed[grpId];
    const complete  = grpSamples.filter(s => s.status === 'complete').length;
    const pending   = grpSamples.filter(s => !s.status || s.status === 'pending').length;
    const cats = [...new Set(grpSamples.map(sampleRegistryCategory))];
    const typeLabel = cats.length === 1 ? cats[0].toUpperCase() : 'MIXED';
    const typeColor = cats.length === 1 && cats[0] === 'aggregate' ? 'var(--gold)' : cats.length === 1 ? 'var(--accent2)' : 'var(--muted)';

    // Group header row
    html += `<tr onclick="window._projGroupCollapsed['${grpId}'] = !window._projGroupCollapsed['${grpId}']; window._lastRenderSamples && renderTable(window._lastRenderSamples);"
      style="cursor:pointer;background:rgba(255,255,255,0.03);user-select:none;">
      <td colspan="9" style="padding:10px 14px;">
        <div style="display:flex;align-items:center;gap:10px;">
          <span style="color:var(--muted);font-size:12px;transition:transform 0.2s;display:inline-block;transform:${collapsed?'rotate(-90deg)':'rotate(0deg)'};">▼</span>
          <span style="font-size:13px;font-weight:700;color:var(--text);">${key}</span>
          <span style="font-family:var(--mono);font-size:9px;color:${typeColor};background:rgba(255,255,255,0.06);padding:2px 7px;border-radius:3px;">${typeLabel}</span>
          <span style="font-family:var(--mono);font-size:10px;color:var(--muted);">${grpSamples.length} sample${grpSamples.length!==1?'s':''}</span>
          ${complete ? `<span style="font-family:var(--mono);font-size:10px;color:var(--green2);"><i class="lti lti-check" aria-hidden="true"></i> ${complete} complete</span>` : ''}
          ${pending  ? `<span style="font-family:var(--mono);font-size:10px;color:var(--gold);"><i class="lti lti-hourglass" aria-hidden="true"></i> ${pending} pending</span>` : ''}
        </div>
      </td>
    </tr>`;

    // Sample rows (hidden when collapsed)
    if (!collapsed) {
      html += grpSamples.map(_sampleRowHtml).join('');
    }
  });

  tbody.innerHTML = html;
}

// Reset group collapse state when switching projects
window._projGroupCollapsed = {};

function filterTable() {
  const q = (document.getElementById('searchInput')?.value || '').toLowerCase();
  const filtered = registryRows(allSamples).filter(s =>
    !q ||
    (s.test_no||'').toLowerCase().includes(q) ||
    (s.contract||'').toLowerCase().includes(q) ||
    (s.location||'').toLowerCase().includes(q) ||
    (s.material_type||'').toLowerCase().includes(q) ||
    (s.sampled_by||'').toLowerCase().includes(q) ||
    sampleRegistryCategory(s).includes(q)
  );
  renderTable(filtered);
}
// ══════════════════════════════════════════════
// EDIT SAMPLE INFO
// ══════════════════════════════════════════════
let _editSampleTestNo = '';

async function openEditSample(id) {
  const sample = await fetchSample(id);
  if (!sample) return;

  _editSampleTestNo = sample.test_no || '';
  document.getElementById('es_id').value          = sample.id;
  document.getElementById('es_contract').value    = sample.contract || '';
  document.getElementById('es_fa_project').value  = sample.fa_project || '';
  document.getElementById('es_contractor').value  = sample.contractor || '';
  document.getElementById('es_road').value        = sample.road || '';
  document.getElementById('es_location').value    = sample.location || '';
  document.getElementById('es_depth').value       = sample.depth || '';
  document.getElementById('es_elevation').value   = sample.elevation || '';
  document.getElementById('es_source').value      = sample.source || '';
  document.getElementById('es_material_type').value  = sample.material_type || '';
  document.getElementById('es_method_placed').value  = sample.method_placed || '';
  document.getElementById('es_sample_type').value    = sample.sample_type || 'Field Control';
  document.getElementById('es_date_sampled').value   = sample.date_sampled || '';
  document.getElementById('es_sampled_by').value     = sample.sampled_by || '';
  document.getElementById('es_remarks').value        = sample.remarks || '';

  document.getElementById('editSampleOverlay').classList.add('open');
}

async function saveEditSample() {
  const id = document.getElementById('es_id').value;
  if (!id) return;

  const updates = {
    contract:      document.getElementById('es_contract').value.trim(),
    fa_project:    document.getElementById('es_fa_project').value.trim(),
    contractor:    document.getElementById('es_contractor').value.trim(),
    road:          document.getElementById('es_road').value.trim(),
    location:      document.getElementById('es_location').value.trim(),
    depth:         document.getElementById('es_depth').value.trim(),
    elevation:     document.getElementById('es_elevation').value.trim(),
    source:        document.getElementById('es_source').value.trim(),
    material_type: document.getElementById('es_material_type').value.trim(),
    method_placed: document.getElementById('es_method_placed').value.trim(),
    sample_type:   document.getElementById('es_sample_type').value,
    date_sampled:  document.getElementById('es_date_sampled').value,
    sampled_by:    document.getElementById('es_sampled_by').value.trim(),
    remarks:       document.getElementById('es_remarks').value.trim(),
  };

  const { error } = await db.from('samples').update(updates).eq('id', id);
  if (error) { showToast('Save failed: ' + error.message, 'error'); return; }
  const testNo = _editSampleTestNo || id;
  logSampleHistory({ sampleId: id, testNo, action: 'updated', details: { fields: Object.keys(updates) } });

  document.getElementById('editSampleOverlay').classList.remove('open');
  showToast('Sample updated ✓', 'success');
  loadSamples();
}

async function archiveSample(id, testNo) {
  if (!confirm(`Archive sample ${testNo}? It will be hidden from the dashboard but not deleted. You can restore it anytime.`)) return;
  const { error } = await db.from('samples').update({ archived: true }).eq('id', id);
  if (error) { showToast('Archive failed: ' + error.message, 'error'); return; }
  logSampleHistory({ sampleId: id, testNo, action: 'archived' });
  showToast(`Sample ${testNo} archived`, 'success');
  loadSamples();
}

function queuedDeletedSampleIds() {
  const ids = new Set();
  try {
    const q = (typeof offlineQueueGet === 'function') ? offlineQueueGet() : [];
    (q || []).forEach(op => {
      if (op && op.table === 'samples' && op.op === 'update' && op.payload && op.payload.deleted_at && op.matchId) {
        ids.add(op.matchId);
      }
    });
  } catch (e) {}
  return ids;
}

function dropSampleFromAllSamplesStore(id) {
  if (!id) return;
  allSamples = (allSamples || []).filter(s => s && s.id !== id);
  try {
    const raw = localStorage.getItem('labtrak_cached_samples');
    if (!raw) return;
    const rows = JSON.parse(raw).filter(s => s && s.id !== id);
    localStorage.setItem('labtrak_cached_samples', JSON.stringify(rows));
  } catch (e) {}
}

async function deleteSample(id, testNo) {
  if (!id) return;
  if (!confirm(`Permanently delete sample ${testNo}?\n\nThis CANNOT be undone. Use Archive instead if you might need this data later.`)) return;
  if (!confirm(`Are you sure? Sample ${testNo} will be gone forever.`)) return;
  const now = new Date().toISOString();
  if (typeof db !== 'undefined' && db && navigator.onLine) {
    const { error } = await db.from('samples').update({ deleted_at: now }).eq('id', id);
    if (error) { showToast('Delete failed: ' + error.message, 'error'); return; }
  } else if (typeof dbWrite === 'function') {
    const result = await dbWrite('samples', 'update', { deleted_at: now }, id);
    if (result && result.error) { showToast('Delete failed: ' + result.error.message, 'error'); return; }
  }
  dropSampleFromAllSamplesStore(id);
  logSampleHistory({ sampleId: id, testNo, action: 'soft_deleted' });
  showToast(`Sample ${testNo} deleted`, 'success');
  if (typeof paintAllSamples === 'function') paintAllSamples();
  if (typeof updateTopbarStatus === 'function') updateTopbarStatus();
  if (typeof renderDashboard === 'function') renderDashboard();
}
// ══════════════════════════════════════════════════════════════
// SAMPLE HISTORY AUDIT LOG
// ══════════════════════════════════════════════════════════════
const HISTORY_QUEUE_KEY = 'labtrak_history_queue';

function _historyActor() {
  return {
    actor_id: currentUser?.id || null,
    actor_name: currentUser?.name || 'System',
  };
}

function queueSampleHistory(entry) {
  try {
    const q = JSON.parse(localStorage.getItem(HISTORY_QUEUE_KEY) || '[]');
    q.push(sanitizeHistoryEntry(entry));
    localStorage.setItem(HISTORY_QUEUE_KEY, JSON.stringify(q.slice(-200)));
  } catch (e) {}
  updateSyncStatusChip();
}

async function logSampleHistory({ sampleId, testNo, action, details }) {
  const actor = _historyActor();
  const entry = {
    sample_id: sampleId || null,
    test_no: testNo || null,
    action,
    actor_id: actor.actor_id,
    actor_name: actor.actor_name,
    details: details || {},
  };
  if (!db) {
    queueSampleHistory({ ...entry, created_at: new Date().toISOString() });
    return;
  }
  try {
    const { error } = await db.from('sample_history').insert(sanitizeHistoryEntry(entry));
    if (error) throw error;
  } catch (e) {
    console.warn('logSampleHistory:', e);
    // Only queue when offline or transient network errors — not permission/RLS failures
    if (!navigator.onLine || isRetryableHistoryError(e)) {
      queueSampleHistory({ ...entry, created_at: new Date().toISOString() });
    }
  }
}

async function flushSampleHistoryQueue() {
  if (!db) return { synced: 0, dropped: 0, remaining: 0 };
  let q;
  try { q = JSON.parse(localStorage.getItem(HISTORY_QUEUE_KEY) || '[]'); } catch { return { synced: 0, dropped: 0, remaining: 0 }; }
  if (!q.length) return { synced: 0, dropped: 0, remaining: 0 };
  const remaining = [];
  let synced = 0, dropped = 0;
  for (const entry of q) {
    try {
      const row = sanitizeHistoryEntry(entry);
      const { error } = await db.from('sample_history').insert(row);
      if (error) {
        if (isPermanentDbError(error)) { dropped++; continue; }
        remaining.push(entry);
        continue;
      }
      synced++;
    } catch (e) {
      if (isPermanentDbError(e)) { dropped++; continue; }
      remaining.push(entry);
    }
  }
  try { localStorage.setItem(HISTORY_QUEUE_KEY, JSON.stringify(remaining)); } catch (e) {}
  if (dropped > 0) console.warn('Dropped', dropped, 'unsyncable audit log entries');
  updateSyncStatusChip();
  return { synced, dropped, remaining: remaining.length };
}

const HISTORY_ACTION_LABELS = {
  created: 'Created',
  updated: 'Info updated',
  field_submitted: 'Field sample submitted',
  lab_complete: 'Lab work completed',
  dist_queued: 'Queued for approval',
  dist_section_approved: 'Section review approved',
  dist_approved: 'Final approval and distribution',
  dist_rejected: 'Report rejected',
  archived: 'Archived',
  unarchived: 'Unarchived',
  soft_deleted: 'Deleted (soft)',
  restored: 'Restored from delete',
  hard_deleted: 'Permanently deleted',
  fc_status: 'Field control status changed',
  lab_arrived: 'Received at lab',
  lab_testing_started: 'Testing started',
  lab_section_saved: 'Lab section saved',
};

function showActiveSampleHistory() {
  const sample = slCurrentSample || currentSample;
  if (!sample) { showToast('No sample loaded', 'error'); return; }
  showSampleHistory(sample.id, sample.test_no);
}

async function showSampleHistory(sampleId, testNo) {
  const modal = document.getElementById('sampleHistoryModal');
  const list = document.getElementById('sampleHistoryList');
  const title = document.getElementById('sampleHistoryTitle');
  if (!modal || !list) return;
  if (title) title.textContent = 'History · ' + (testNo || sampleId || 'Sample');
  list.innerHTML = '<div style="color:var(--muted);font-family:var(--mono);font-size:11px;padding:12px;">Loading…</div>';
  modal.classList.add('open');

  if (!db) {
    list.innerHTML = '<div style="color:var(--muted);font-family:var(--mono);font-size:11px;padding:12px;">Connect to the database to view history.</div>';
    return;
  }

  const { data, error } = await db.from('sample_history')
    .select('*')
    .eq('sample_id', sampleId)
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) {
    list.innerHTML = '<div style="color:var(--red2);font-family:var(--mono);font-size:11px;padding:12px;">' + error.message + '</div>';
    return;
  }
  if (!data || !data.length) {
    list.innerHTML = '<div style="color:var(--muted);font-family:var(--mono);font-size:11px;padding:12px;">No history recorded yet for this sample.</div>';
    return;
  }

  list.innerHTML = data.map(row => {
    const when = row.created_at ? new Date(row.created_at).toLocaleString() : '—';
    const label = HISTORY_ACTION_LABELS[row.action] || row.action;
    const who = row.actor_name || '—';
    let extra = '';
    if (row.details && typeof row.details === 'object') {
      if (row.details.reason) extra = '<div style="color:var(--muted);margin-top:4px;">' + row.details.reason + '</div>';
      else if (row.details.fields?.length) extra = '<div style="color:var(--muted);margin-top:4px;">Fields: ' + row.details.fields.join(', ') + '</div>';
      else if (row.details.status) extra = '<div style="color:var(--muted);margin-top:4px;">Status: ' + row.details.status + '</div>';
      else if (row.details.arrived_at) {
        const at = new Date(row.details.arrived_at).toLocaleString();
        extra = '<div style="color:var(--muted);margin-top:4px;">Arrived: ' + at;
        if (row.details.date_received) extra += ' · Date received: ' + row.details.date_received;
        if (row.details.prior_date_received) extra += ' · (was ' + row.details.prior_date_received + ')';
        extra += '</div>';
      }
      else if (row.details.tested_at) {
        const at = new Date(row.details.tested_at).toLocaleString();
        extra = '<div style="color:var(--muted);margin-top:4px;">Testing started: ' + at;
        if (row.details.date_tested) extra += ' · Date tested: ' + row.details.date_tested;
        if (row.details.prior_date_tested) extra += ' · (was ' + row.details.prior_date_tested + ')';
        extra += '</div>';
      }
    }
    return `<div style="border-bottom:1px solid var(--border);padding:10px 4px;">
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline;">
        <span style="font-weight:600;color:var(--text);font-size:12px;">${label}</span>
        <span style="font-family:var(--mono);font-size:9px;color:var(--muted);white-space:nowrap;">${when}</span>
      </div>
      <div style="font-family:var(--mono);font-size:10px;color:var(--accent2);margin-top:3px;">${who}</div>
      ${extra}
    </div>`;
  }).join('');
}

function closeSampleHistory() {
  const modal = document.getElementById('sampleHistoryModal');
  if (modal) modal.classList.remove('open');
}
