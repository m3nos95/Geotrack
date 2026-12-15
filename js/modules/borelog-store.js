const BORELOG_ICON_SRC = 'docs/r18-reference/borelog-icon.webp';
const BORELOG_PATH = 'deldot-borelog-v6-uscs.html';
const BORELOG_BUILD = '2026.12.09-drive';
const BORELOG_URL = BORELOG_PATH + '?v=' + encodeURIComponent(BORELOG_BUILD);
const BORELOG_WIN_NAME = 'deldot-borelog';
const BORELOG_CTX_KEY = 'labtrak_borelog_context';
const BORELOG_STORE_KEY = 'deldot_borelog_v2';
const BORELOG_STORE_TS_KEY = 'deldot_borelog_v2_ts';
const BORELOG_SYNC_QUEUE_KEY = 'deldot_borelog_sync_queue';
const BORELOG_TOMBSTONES_KEY = 'deldot_borelog_tombstones';
const BORELOG_IDB_NAME = 'deldot_borelog';
const BORELOG_IDB_KV = 'kv';
let _borelogStoreCache = null;
let _borelogIdbPromise = null;

function _openBorelogStoreIdb() {
  if (!_borelogIdbPromise) {
    _borelogIdbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB unavailable')); return; }
      const req = indexedDB.open(BORELOG_IDB_NAME, 1);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(BORELOG_IDB_KV)) db.createObjectStore(BORELOG_IDB_KV);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return _borelogIdbPromise;
}

function _readBorelogStoreFromIdb() {
  return _openBorelogStoreIdb().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(BORELOG_IDB_KV, 'readonly');
    const req = tx.objectStore(BORELOG_IDB_KV).get(BORELOG_STORE_KEY);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  })).catch(e => {
    console.warn('borelog idb read:', e);
    return null;
  });
}

function readBorelogStoreSync() {
  if (_borelogStoreCache) return _borelogStoreCache;
  try {
    const raw = localStorage.getItem(BORELOG_STORE_KEY);
    if (raw) {
      _borelogStoreCache = JSON.parse(raw);
      return _borelogStoreCache;
    }
  } catch (e) { console.warn('borelog local read:', e); }
  return { projects: {}, borings: {}, samples: {} };
}

function _writeBorelogKvToIdb(key, val) {
  return _openBorelogStoreIdb().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(BORELOG_IDB_KV, 'readwrite');
    tx.objectStore(BORELOG_IDB_KV).put(val, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  })).catch(() => {});
}

async function loadBorelogStore() {
  const idb = await _readBorelogStoreFromIdb();
  if (idb != null) {
    // IndexedDB is authoritative — drop stale localStorage mirror that still holds deleted borings.
    try { if (localStorage.getItem(BORELOG_STORE_KEY)) localStorage.removeItem(BORELOG_STORE_KEY); } catch {}
    _borelogStoreCache = idb;
    return idb;
  }
  const sync = readBorelogStoreSync();
  _borelogStoreCache = sync;
  return sync;
}

async function getAuthoritativeBorelogStore() {
  invalidateBorelogStoreCache();
  const idb = await _readBorelogStoreFromIdb();
  if (idb != null) {
    try { if (localStorage.getItem(BORELOG_STORE_KEY)) localStorage.removeItem(BORELOG_STORE_KEY); } catch {}
    return idb;
  }
  return readBorelogStoreSync();
}

async function saveBorelogTombstones(ts) {
  const clean = {
    borings: [...new Set(ts.borings || [])],
    projects: [...new Set(ts.projects || [])],
  };
  try { localStorage.setItem(BORELOG_TOMBSTONES_KEY, JSON.stringify(clean)); } catch {}
  await _writeBorelogKvToIdb(BORELOG_TOMBSTONES_KEY, clean);
  try { localStorage.setItem(BORELOG_STORE_TS_KEY, String(Date.now())); } catch {}
  return clean;
}

async function pruneBorelogStoreOrphans(store) {
  if (!store) return store;
  const projects = store.projects || {};
  const ts = await loadBorelogTombstones();
  let tsChanged = false;
  let storeChanged = false;
  const markTombstone = (id) => {
    if (!id || ts.borings.includes(id)) return;
    ts.borings.push(id);
    tsChanged = true;
  };

  Object.keys(store.borings || {}).forEach(id => {
    const b = store.borings[id];
    if (!b?.project_id || !projects[b.project_id]) {
      markTombstone(id);
      delete store.borings[id];
      storeChanged = true;
      Object.keys(store.samples || {}).forEach(sid => {
        if (store.samples[sid]?.boring_id === id) delete store.samples[sid];
      });
    }
  });

  if (storeChanged) {
    await _writeBorelogKvToIdb(BORELOG_STORE_KEY, store);
    try { localStorage.removeItem(BORELOG_STORE_KEY); } catch {}
    invalidateBorelogStoreCache();
  }
  if (tsChanged) await saveBorelogTombstones(ts);
  return store;
}

async function purgeStaleBorelogMapGhosts() {
  const store = await getAuthoritativeBorelogStore();
  await pruneBorelogStoreOrphans(store);
  const liveIds = new Set(Object.keys(store.borings || {}));
  const ts = await loadBorelogTombstones();
  let tsChanged = false;
  const markTombstone = (id) => {
    if (!id || ts.borings.includes(id)) return;
    ts.borings.push(id);
    tsChanged = true;
  };

  try {
    const raw = localStorage.getItem(BORELOG_STORE_KEY);
    if (raw) {
      const ls = JSON.parse(raw);
      Object.keys(ls.borings || {}).forEach(id => { if (!liveIds.has(id)) markTombstone(id); });
      localStorage.removeItem(BORELOG_STORE_KEY);
    }
  } catch {}

  if (tsChanged) await saveBorelogTombstones(ts);
  invalidateBorelogStoreCache();
}

async function clearAllBorelogMapPins() {
  if (!confirm('Remove ALL BoreLog borings from local storage and clear their map pins? This cannot be undone.')) return;
  const store = await getAuthoritativeBorelogStore();
  const ts = await loadBorelogTombstones();
  Object.keys(store.borings || {}).forEach(id => {
    if (!ts.borings.includes(id)) ts.borings.push(id);
    delete store.borings[id];
  });
  Object.keys(store.samples || {}).forEach(sid => {
    const bid = store.samples[sid]?.boring_id;
    if (!bid || !store.borings[bid]) delete store.samples[sid];
  });
  await _writeBorelogKvToIdb(BORELOG_STORE_KEY, store);
  await saveBorelogTombstones(ts);
  try { localStorage.removeItem(BORELOG_STORE_KEY); } catch {}
  invalidateBorelogStoreCache();
  window._borelogMapById = {};
  if (typeof showToast === 'function') showToast('BoreLog map pins cleared', 'success');
  const ctx = window._projectMapCtx;
  if (document.getElementById('mapOverlay')?.classList.contains('open') && ctx) {
    openProjectMap(ctx.contract, ctx.projectName, { fieldTestId: ctx.fieldTestId });
  } else if (labMap && currentView === 'labmap') {
    labMapReload();
  }
}

function _readBorelogKvFromIdb(key) {
  return _openBorelogStoreIdb().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(BORELOG_IDB_KV, 'readonly');
    const req = tx.objectStore(BORELOG_IDB_KV).get(key);
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => reject(req.error);
  })).catch(() => null);
}

async function loadBorelogTombstones() {
  try {
    const raw = localStorage.getItem(BORELOG_TOMBSTONES_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  const idb = await _readBorelogKvFromIdb(BORELOG_TOMBSTONES_KEY);
  return idb || { borings: [], projects: [] };
}

function readBorelogSyncQueue() {
  try { return JSON.parse(localStorage.getItem(BORELOG_SYNC_QUEUE_KEY) || '[]'); } catch { return []; }
}

function getBorelogPendingDeleteSets() {
  const out = {
    borelog_projects: new Set(),
    borelog_borings: new Set(),
    borelog_samples: new Set(),
  };
  readBorelogSyncQueue().forEach(e => {
    if (e.op === 'delete' && e.table && e.id && out[e.table]) out[e.table].add(e.id);
  });
  try {
    const raw = JSON.parse(localStorage.getItem(BORELOG_TOMBSTONES_KEY) || '{}');
    (raw.borings || []).forEach(id => out.borelog_borings.add(id));
    (raw.projects || []).forEach(id => out.borelog_projects.add(id));
  } catch {}
  return out;
}

function getBorelogQueueDeleteSets() {
  const out = {
    borelog_projects: new Set(),
    borelog_borings: new Set(),
    borelog_samples: new Set(),
  };
  readBorelogSyncQueue().forEach(e => {
    if (e.op === 'delete' && e.table && e.id && out[e.table]) out[e.table].add(e.id);
  });
  return out;
}

async function getBorelogDeletedSets() {
  const out = getBorelogPendingDeleteSets();
  const ts = await loadBorelogTombstones();
  (ts.borings || []).forEach(id => out.borelog_borings.add(id));
  (ts.projects || []).forEach(id => out.borelog_projects.add(id));
  return out;
}

function isBorelogMapBoringDeleted(boringId, pendingDel) {
  if (!boringId) return true;
  return pendingDel.borelog_borings.has(boringId);
}

function getBorelogPendingUpsertSets() {
  const out = {
    borelog_projects: new Set(),
    borelog_borings: new Set(),
    borelog_samples: new Set(),
  };
  readBorelogSyncQueue().forEach(e => {
    if (e.op === 'upsert' && e.table && e.id && out[e.table]) out[e.table].add(e.id);
  });
  return out;
}

function _blCloudTs(v) { return v ? new Date(v).getTime() : 0; }

function _blRowToProject(r) {
  return {
    id: r.id,
    labtrak_project_id: r.labtrak_project_id || null,
    name: r.name,
    contract_no: r.contract || '',
    federal_no: r.federal_no || '',
    county: r.county || '',
    route: r.route || '',
    structure: r.structure || '',
    location: r.location || '',
    contractor: r.contractor || '',
    rig: r.rig || '',
    driller: r.driller || '',
    logged_by: r.logged_by || '',
    supervisor: r.supervisor || '',
    reviewed_by: r.reviewed_by || '',
    date_start: r.date_start || '',
    date_end: r.date_end || '',
    remarks: r.remarks || '',
    created_at: r.created_at,
    updated_at: r.updated_at,
    _cloudSynced: true,
  };
}

function _blRowToBoring(r) {
  return {
    id: r.id,
    project_id: r.project_id,
    boring_no: r.boring_no || '',
    ...(r.header_data || {}),
    created_at: r.created_at,
    updated_at: r.updated_at,
    _cloudSynced: true,
  };
}

function _blRowToSample(r) {
  return {
    id: r.id,
    boring_id: r.boring_id,
    project_id: r.project_id,
    sample_no: r.sample_no || 0,
    ...(r.lab_data || {}),
    created_at: r.created_at,
    updated_at: r.updated_at,
    _cloudSynced: true,
  };
}

function _blWasCloudSynced(entity) {
  return !!(entity && entity._cloudSynced);
}

function _blProjectToRow(p) {
  const { _cloudSynced, ...rest } = p;
  return {
    id: rest.id,
    labtrak_project_id: rest.labtrak_project_id || null,
    contract: rest.contract_no || '',
    name: rest.name,
    federal_no: rest.federal_no || '',
    county: rest.county || '',
    route: rest.route || '',
    structure: rest.structure || '',
    location: rest.location || '',
    contractor: rest.contractor || '',
    rig: rest.rig || '',
    driller: rest.driller || '',
    logged_by: rest.logged_by || '',
    supervisor: rest.supervisor || '',
    reviewed_by: rest.reviewed_by || '',
    date_start: rest.date_start || '',
    date_end: rest.date_end || '',
    remarks: rest.remarks || '',
    updated_at: rest.updated_at || new Date().toISOString(),
    deleted_at: null,
  };
}

function _blBoringToRow(b) {
  const { id, project_id, boring_no, updated_at, created_at, _cloudSynced, ...header } = b;
  return {
    id, project_id, boring_no: boring_no || '',
    header_data: header,
    updated_at: updated_at || new Date().toISOString(),
    deleted_at: null,
  };
}

function _blSampleToRow(s) {
  const { id, boring_id, project_id, sample_no, updated_at, created_at, _cloudSynced, ...lab } = s;
  return {
    id, boring_id, project_id, sample_no: sample_no || 0,
    lab_data: lab,
    updated_at: updated_at || new Date().toISOString(),
    deleted_at: null,
  };
}

function _purgeBorelogStoreDeletes(storeObj, pendingDel) {
  pendingDel.borelog_projects.forEach(id => {
    delete storeObj.projects[id];
    Object.keys(storeObj.borings || {}).forEach(bid => {
      if (storeObj.borings[bid]?.project_id === id) delete storeObj.borings[bid];
    });
    Object.keys(storeObj.samples || {}).forEach(sid => {
      if (storeObj.samples[sid]?.project_id === id) delete storeObj.samples[sid];
    });
  });
  pendingDel.borelog_borings.forEach(id => {
    delete storeObj.borings[id];
    Object.keys(storeObj.samples || {}).forEach(sid => {
      if (storeObj.samples[sid]?.boring_id === id) delete storeObj.samples[sid];
    });
  });
  pendingDel.borelog_samples.forEach(id => {
    if (storeObj.samples) delete storeObj.samples[id];
  });
}

async function _tombstoneBorelogProjectId(id) {
  if (!id) return;
  const ts = await loadBorelogTombstones();
  if (!ts.projects.includes(id)) ts.projects.push(id);
  await saveBorelogTombstones(ts);
}

async function _tombstoneBorelogBoringId(id) {
  if (!id) return;
  const ts = await loadBorelogTombstones();
  if (!ts.borings.includes(id)) ts.borings.push(id);
  await saveBorelogTombstones(ts);
}

async function _clearBorelogTombstonesForActiveCloud(activeProjIds, activeBorIds) {
  const ts = await loadBorelogTombstones();
  const nextProjects = (ts.projects || []).filter(id => !activeProjIds.has(id));
  const nextBorings = (ts.borings || []).filter(id => !activeBorIds.has(id));
  if (nextProjects.length !== (ts.projects || []).length || nextBorings.length !== (ts.borings || []).length) {
    await saveBorelogTombstones({ projects: nextProjects, borings: nextBorings });
  }
}

/**
 * Apply cloud soft-deletes only. Never prune local rows just because an active
 * pull is empty — RLS/anon sessions return [] with no error and that wiped borings.
 */
async function _applyCloudSoftDeletedBorelog(merged, deletedProjIds, deletedBorIds, deletedSampIds) {
  for (const id of deletedProjIds) {
    await _tombstoneBorelogProjectId(id);
    delete merged.projects[id];
    for (const bid of Object.keys(merged.borings || {})) {
      if (merged.borings[bid]?.project_id === id) {
        await _tombstoneBorelogBoringId(bid);
        delete merged.borings[bid];
      }
    }
    Object.keys(merged.samples || {}).forEach(sid => {
      if (merged.samples[sid]?.project_id === id) delete merged.samples[sid];
    });
  }
  for (const id of deletedBorIds) {
    await _tombstoneBorelogBoringId(id);
    delete merged.borings[id];
    Object.keys(merged.samples || {}).forEach(sid => {
      if (merged.samples[sid]?.boring_id === id) delete merged.samples[sid];
    });
  }
  deletedSampIds.forEach(id => {
    if (merged.samples) delete merged.samples[id];
  });
}

let _labtrakBorelogFlushPromise = null;

async function _flushBorelogSyncQueueFromLabtrakCore() {
  if (!db) return;
  let q = readBorelogSyncQueue();
  if (!q.length) return;
  const remaining = [];
  const synced = {
    borelog_projects: new Set(),
    borelog_borings: new Set(),
    borelog_samples: new Set(),
  };
  for (const entry of q) {
    try {
      if (entry.op === 'delete') {
        const now = new Date().toISOString();
        const { error } = await db.from(entry.table).update({ deleted_at: now, updated_at: now }).eq('id', entry.id);
        if (error) throw error;
      } else if (entry.op === 'upsert' && entry.entity) {
        let row;
        if (entry.table === 'borelog_projects') row = _blProjectToRow(entry.entity);
        else if (entry.table === 'borelog_borings') row = _blBoringToRow(entry.entity);
        else if (entry.table === 'borelog_samples') row = _blSampleToRow(entry.entity);
        else continue;
        const { error } = await db.from(entry.table).upsert(row, { onConflict: 'id' });
        if (error) throw error;
        if (entry.table && entry.id && synced[entry.table]) synced[entry.table].add(entry.id);
      }
    } catch (e) {
      console.warn('borelog sync queue:', entry, e);
      remaining.push(entry);
    }
  }
  try { localStorage.setItem(BORELOG_SYNC_QUEUE_KEY, JSON.stringify(remaining)); } catch (e) {}
  if (synced.borelog_projects.size || synced.borelog_borings.size || synced.borelog_samples.size) {
    const local = await getAuthoritativeBorelogStore();
    synced.borelog_projects.forEach(id => { if (local.projects[id]) local.projects[id]._cloudSynced = true; });
    synced.borelog_borings.forEach(id => { if (local.borings[id]) local.borings[id]._cloudSynced = true; });
    synced.borelog_samples.forEach(id => { if (local.samples[id]) local.samples[id]._cloudSynced = true; });
    await _writeBorelogKvToIdb(BORELOG_STORE_KEY, local);
    invalidateBorelogStoreCache();
    try { localStorage.setItem(BORELOG_STORE_TS_KEY, String(Date.now())); } catch {}
  }
}

async function flushBorelogSyncQueueFromLabtrak() {
  if (_labtrakBorelogFlushPromise) return _labtrakBorelogFlushPromise;
  _labtrakBorelogFlushPromise = _flushBorelogSyncQueueFromLabtrakCore().finally(() => { _labtrakBorelogFlushPromise = null; });
  return _labtrakBorelogFlushPromise;
}

async function pullAndMergeBorelogCloud() {
  if (!db) return false;
  try {
    const probe = await db.from('borelog_projects').select('id').limit(1);
    if (probe.error) {
      if (/relation|does not exist|42P01/i.test(probe.error.message || '')) return false;
      throw probe.error;
    }
  } catch (e) {
    console.warn('pullAndMergeBorelogCloud probe:', e);
    return false;
  }

  const [pRes, bRes, sRes, pDel, bDel, sDel] = await Promise.all([
    db.from('borelog_projects').select('*').is('deleted_at', null),
    db.from('borelog_borings').select('*').is('deleted_at', null),
    db.from('borelog_samples').select('*').is('deleted_at', null),
    db.from('borelog_projects').select('id').not('deleted_at', 'is', null),
    db.from('borelog_borings').select('id').not('deleted_at', 'is', null),
    db.from('borelog_samples').select('id').not('deleted_at', 'is', null),
  ]);
  if (pRes.error) throw pRes.error;
  if (bRes.error) throw bRes.error;
  if (sRes.error) throw sRes.error;
  if (pDel.error) throw pDel.error;
  if (bDel.error) throw bDel.error;
  if (sDel.error) throw sDel.error;

  const pendingQueueDel = getBorelogQueueDeleteSets();
  const local = await getAuthoritativeBorelogStore();
  const merged = {
    projects: { ...(local.projects || {}) },
    borings: { ...(local.borings || {}) },
    samples: { ...(local.samples || {}) },
  };
  _purgeBorelogStoreDeletes(merged, pendingQueueDel);

  const cloudDeletedProj = new Set((pDel.data || []).map(r => r.id));
  const cloudDeletedBor = new Set((bDel.data || []).map(r => r.id));
  const cloudDeletedSamp = new Set((sDel.data || []).map(r => r.id));
  await _applyCloudSoftDeletedBorelog(merged, cloudDeletedProj, cloudDeletedBor, cloudDeletedSamp);

  const activeProjIds = new Set();
  const activeBorIds = new Set();

  (pRes.data || []).forEach(r => {
    const p = _blRowToProject(r);
    if (pendingQueueDel.borelog_projects.has(p.id)) return;
    if (cloudDeletedProj.has(p.id)) return;
    activeProjIds.add(p.id);
    const cur = merged.projects[p.id];
    if (!cur || _blCloudTs(p.updated_at) >= _blCloudTs(cur.updated_at)) merged.projects[p.id] = p;
  });
  (bRes.data || []).forEach(r => {
    const b = _blRowToBoring(r);
    if (pendingQueueDel.borelog_borings.has(b.id)) return;
    if (cloudDeletedBor.has(b.id)) return;
    activeBorIds.add(b.id);
    const cur = merged.borings[b.id];
    if (!cur || _blCloudTs(b.updated_at) >= _blCloudTs(cur.updated_at)) merged.borings[b.id] = b;
  });
  (sRes.data || []).forEach(r => {
    const s = _blRowToSample(r);
    if (pendingQueueDel.borelog_samples.has(s.id)) return;
    if (cloudDeletedSamp.has(s.id)) return;
    if (s.boring_id && pendingQueueDel.borelog_borings.has(s.boring_id)) return;
    if (s.boring_id && cloudDeletedBor.has(s.boring_id)) return;
    const cur = merged.samples[s.id];
    if (!cur || _blCloudTs(s.updated_at) >= _blCloudTs(cur.updated_at)) merged.samples[s.id] = s;
  });

  await _clearBorelogTombstonesForActiveCloud(activeProjIds, activeBorIds);
  _purgeBorelogStoreDeletes(merged, pendingQueueDel);

  await _writeBorelogKvToIdb(BORELOG_STORE_KEY, merged);
  try { localStorage.removeItem(BORELOG_STORE_KEY); } catch {}
  invalidateBorelogStoreCache();
  try { localStorage.setItem(BORELOG_STORE_TS_KEY, String(Date.now())); } catch {}
  await pruneBorelogStoreOrphans(merged);
  return true;
}

function invalidateBorelogStoreCache() {
  _borelogStoreCache = null;
}
