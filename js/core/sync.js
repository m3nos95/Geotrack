async function sharedOfficeLoad(id) {
  if (!db) return null;
  const { data, error } = await db.from('labtrak_shared').select('payload').eq('id', id).maybeSingle();
  if (error || !data) return null;
  return data.payload;
}

function sharedOfficeWrite(id, payload) {
  if (!db || !window._dbConnected) return;
  db.from('labtrak_shared').upsert({
    id: id,
    payload: payload,
    updated_at: new Date().toISOString(),
    updated_by: (currentUser && currentUser.name) || '',
  }, { onConflict: 'id' }).then(function () {});
}

function sharedOfficeSave(id, payload) {
  if (!window._officeSyncReady) return;
  sharedOfficeWrite(id, payload);
}

async function pullSharedOfficeSettings() {
  window._officeSyncReady = false;
  try {
  const teams = await sharedOfficeLoad('custom_teams');
  if (teams && Array.isArray(teams.teams)) {
    try { localStorage.setItem('st_custom_teams', JSON.stringify(teams.teams)); } catch (e) {}
    teams.teams.forEach(function (t) {
      if (t && t.id && !ROLE_DEFS[t.id]) {
        ROLE_DEFS[t.id] = { label: t.name, color: t.color || '#94a3b8', tabs: t.tabs || [], custom: true };
        ROLE_HOME[t.id] = 'home';
      }
    });
    if (typeof renderCustomTeamList === 'function') renderCustomTeamList();
    if (typeof umRoleDropdownChanged === 'function') umRoleDropdownChanged();
  }
  const hubs = await sharedOfficeLoad('hub_restrictions');
  if (hubs && hubs.map && typeof hubs.map === 'object') {
    try { localStorage.setItem('st_hub_restrictions', JSON.stringify(hubs.map)); } catch (e) {}
    if (_stUsersCache) _stUsersCache = _mergeHubRestrictions(_stUsersCache);
  }
  const mats = await sharedOfficeLoad('src_materials');
  if (mats && Array.isArray(mats.materials) && mats.materials.length) {
    srcMaterials = mats.materials;
    try { localStorage.setItem('src_materials', JSON.stringify(srcMaterials)); } catch (e) {}
  }
  await adoptSharedList('proctors', function () { return fcLoadProctors(); }, function (list) {
    _fcProctorRaw = list;
    try { localStorage.setItem(FC_PROCTORS_KEY, JSON.stringify(list)); } catch (e) {}
  });
  await adoptSharedList('curve_families', function () {
    try { return JSON.parse(localStorage.getItem(FC_FOC_FAMILIES_KEY) || '[]'); } catch (e) { return []; }
  }, function (list) {
    _fcFamilyRaw = list;
    try { localStorage.setItem(FC_FOC_FAMILIES_KEY, JSON.stringify(list)); } catch (e) {}
  });
  const pins = await sharedOfficeLoad('map_pins');
  if (pins && pins.styles && typeof pins.styles === 'object') {
    try { localStorage.setItem(MAP_PIN_STYLE_KEY, JSON.stringify(pins.styles)); } catch (e) {}
    if (typeof labMapPlotMarkers === 'function' && labMap) labMapPlotMarkers(true);
    if (typeof maptrakOnPinStyleChange === 'function') maptrakOnPinStyleChange();
  } else {
    const localPins = mapPinStylesLoad();
    if (localPins && Object.keys(localPins).length) sharedOfficeWrite('map_pins', { styles: localPins });
  }
  const mapStyle = await sharedOfficeLoad('map_style');
  if (mapStyle && mapStyle.style) {
    labTrakMapStyle = mapStyle.style;
    try { localStorage.setItem('labtrak_map_style', mapStyle.style); } catch (e) {}
    if (typeof syncMapStyleButtons === 'function') syncMapStyleButtons();
    if (labMap) setLabTrakMapStyle(labMap, mapStyle.style);
    if (projectMap) setLabTrakMapStyle(projectMap, mapStyle.style);
  } else if (labTrakMapStyle) {
    sharedOfficeWrite('map_style', { style: labTrakMapStyle });
  }
  const mail = await sharedOfficeLoad('gmail');
  if (mail && typeof mail === 'object' && ('from' in mail || 'appPassword' in mail)) {
    if (mail.from) localStorage.setItem('sl_gmail_from', mail.from);
    else localStorage.removeItem('sl_gmail_from');
  } else {
    const from = localStorage.getItem('sl_gmail_from') || '';
    if (from) sharedOfficeWrite('gmail', { from: from });
  }
  const shortcuts = await sharedOfficeLoad('r18_shortcuts');
  if (shortcuts && Array.isArray(shortcuts.list)) {
    try { localStorage.setItem('r18_shortcuts', JSON.stringify(shortcuts.list)); } catch (e) {}
  } else {
    try {
      const localCuts = JSON.parse(localStorage.getItem('r18_shortcuts') || '[]');
      if (localCuts.length) sharedOfficeWrite('r18_shortcuts', { list: localCuts });
    } catch (e) {}
  }
  const prefs = await sharedOfficeLoad('fc_prefs');
  const uid = (currentUser && currentUser.id) || '';
  if (prefs && prefs.byUser && typeof prefs.byUser === 'object') {
    _fcPrefsByUser = prefs.byUser;
    if (uid && prefs.byUser[uid]) {
      try { localStorage.setItem('fc_prefs_' + uid, JSON.stringify(prefs.byUser[uid])); } catch (e) {}
    }
  } else if (uid) {
    try {
      const raw = JSON.parse(localStorage.getItem('fc_prefs_' + uid) || 'null');
      if (raw) {
        _fcPrefsByUser[uid] = raw;
        sharedOfficeWrite('fc_prefs', { byUser: _fcPrefsByUser });
      }
    } catch (e) {}
  }
  const homeOrder = await sharedOfficeLoad('home_tile_order');
  if (typeof homeHubAdoptShared === 'function') homeHubAdoptShared(homeOrder);
  if (typeof pullLabTrakGlossary === 'function') {
    try { await pullLabTrakGlossary(); } catch (e) {}
  }
  } finally {
    window._officeSyncReady = true;
  }
}

async function adoptSharedList(id, readLocal, applyList) {
  const remote = await sharedOfficeLoad(id);
  const local = readLocal() || [];
  const mergeable = id === 'proctors' || id === 'curve_families';
  if (remote && Array.isArray(remote.list)) {
    if (!mergeable || typeof fcMergeLists !== 'function') {
      applyList(remote.list);
      return;
    }
    const merged = fcMergeLists(local, remote.list);
    applyList(merged);
    if (JSON.stringify(merged) !== JSON.stringify(remote.list)) {
      if (id === 'proctors' && typeof fcSaveProctors === 'function') fcSaveProctors(merged);
      else if (id === 'curve_families' && typeof fcSaveFamilies === 'function') fcSaveFamilies(merged);
    }
    return;
  }
  if (local.length) sharedOfficeWrite(id, { list: local });
}

function setSyncInProgress(active) {
  window._syncInProgress = !!active;
  updateSyncStatusChip();
}

function updateSyncStatusChip() {
  const chip = document.getElementById('syncStatusChip');
  const labelEl = document.getElementById('syncStatusLabel');
  if (!chip || !labelEl) return;

  const online = navigator.onLine;
  const synced = window._dbConnected && online;

  chip.classList.remove('connected', 'offline', 'pending', 'syncing');

  if (window._syncInProgress) {
    chip.classList.add('syncing');
    labelEl.textContent = 'Syncing…';
    chip.title = 'Synchronizing with the database';
  } else if (_labtrakSourceState === 'error') {
    chip.classList.add('offline');
    labelEl.textContent = 'UNREACHABLE';
    chip.title = _labtrakSourceError || 'The lab database is unreachable. LabTrak will not use this device\'s saved list.';
  } else if (synced) {
    chip.classList.add('connected');
    labelEl.textContent = 'Synced';
    const url = document.getElementById('sbUrl')?.value.trim() || '';
    const host = url.replace(/^https?:\/\//, '').replace(/\/$/, '');
    chip.title = host ? ('Synced to ' + host + ' — click to refresh') : 'Synced to database — click to refresh';
  } else {
    chip.classList.add('offline');
    labelEl.textContent = 'UNREACHABLE';
    chip.title = !online
      ? 'The lab database is unreachable. LabTrak will not use this device\'s saved list.'
      : 'The lab database is not connected. LabTrak will not use this device\'s saved list.';
  }

  updateSupabaseStatus();
}

function kickoffLabtrakLiveLists() {
  if (typeof labtrakUserIsSignedIn === 'function' && !labtrakUserIsSignedIn()) return;
  if (coreOnlyUser()) {
    // Core Drill only: RLS gives this role core_drills + core field_tests, nothing else.
    if (typeof loadDensityRecords === 'function') loadDensityRecords();
    if (typeof loadAllCoreDrillsFromCloud === 'function') loadAllCoreDrillsFromCloud(true).catch(() => {});
    return;
  }
  if (currentUser?.role === 'consultant') {
    if (typeof loadProjects === 'function') loadProjects();
    if (samplesReadAllowed()) loadSamples();
    return;
  }
  if (samplesReadAllowed()) loadSamples();
  if (typeof loadProjects === 'function') loadProjects();
  if (typeof loadDensityRecords === 'function') loadDensityRecords();
  if (typeof startLabtrakSampleLive === 'function') startLabtrakSampleLive();
}

let _postAuthSyncPromise = null;
function runPostAuthBackgroundSync() {
  if (!navigator.onLine || !db) return Promise.resolve();
  if (typeof labtrakUserIsSignedIn === 'function' && !labtrakUserIsSignedIn()) return Promise.resolve();
  if (currentUser?.role === 'consultant') return Promise.resolve();
  if (_postAuthSyncPromise) return _postAuthSyncPromise;
  _postAuthSyncPromise = Promise.resolve()
    .then(() => offlineQueuePruneDeadOps())
    .then(() => (typeof offlineSync === 'function' ? offlineSync() : null))
    .then(() => flushSampleHistoryQueue())
    .then(() => (typeof pushLeftoverLabtrakLocalRows === 'function' ? pushLeftoverLabtrakLocalRows() : flushConcreteSyncQueue()))
    .then(() => pullAndMergeConcreteSets())
    .then(() => flushConcreteSyncQueue())
    .then(() => flushBorelogSyncQueueFromLabtrak().catch(e => console.warn('borelog flush:', e)))
    .then(() => pullAndMergeBorelogCloud().catch(e => console.warn('borelog pull:', e)))
    .then(() => flushBorelogSyncQueueFromLabtrak().catch(e => console.warn('borelog flush:', e)))
    .catch(e => console.warn('post-auth background sync:', e))
    .finally(() => { _postAuthSyncPromise = null; });
  return _postAuthSyncPromise;
}

function runBackgroundSync() {
  if (!navigator.onLine || !window._dbConnected || !db) return Promise.resolve();
  setSyncInProgress(true);
  kickoffLabtrakLiveLists();
  return runPostAuthBackgroundSync()
    .finally(() => {
      setSyncInProgress(false);
      offlineUpdateBanner();
      updateSyncStatusChip();
    });
}

function onSyncChipClick() {
  if (!navigator.onLine) {
    showToast('Local mode — connect to the internet to sync', 'info');
    return;
  }
  if (!window._dbConnected) {
    showSetup();
    return;
  }
  runBackgroundSync().then(() => showToast('Synced ✓', 'success'));
}
// ── Load cached data into allSamples/allProjects when offline ──
function offlineLoadCached() {
  try {
    const cachedSamples = localStorage.getItem('labtrak_cached_samples');
    if (cachedSamples) {
      const pendingGone = (typeof queuedDeletedSampleIds === 'function') ? queuedDeletedSampleIds() : new Set();
      allSamples = JSON.parse(cachedSamples).filter(s => s && !s.deleted_at && !pendingGone.has(s.id));
    }
  } catch(e) { allSamples = []; }
  try {
    const cachedProjects = localStorage.getItem('labtrak_cached_projects');
    if (cachedProjects) allProjects = JSON.parse(cachedProjects).filter(p => !p.deleted_at);
  } catch(e) { allProjects = []; }
}

