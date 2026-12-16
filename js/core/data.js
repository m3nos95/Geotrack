let allSamples = [];
let _samplesLoadPromise = null;
let _samplesListPromise = null;

function signInOverlayOpen() {
  const overlay = document.getElementById('userOverlay');
  return !!(overlay && overlay.classList.contains('open'));
}

function labtrakUserIsSignedIn() {
  if (typeof signInOverlayOpen === 'function' && signInOverlayOpen()) return false;
  return !!currentUser;
}

function isLabtrakPreAuthSourceMessage(msg) {
  const text = String((msg && (msg.message || msg.details || msg)) || msg || '');
  return /permission denied|row-level security|lab database could not be read|lab database is unreachable|will not use this device'?s saved list/i.test(text);
}

function samplesReadAllowed() {
  if (!currentUser || signInOverlayOpen()) return false;
  if ((isAuthRequired() || window._anonBlocked) && !_supabaseAuthSession?.user) return false;
  return true;
}

function reportSamplesLoadError(error) {
  if (!error || signInOverlayOpen() || !samplesReadAllowed()) return;
  showToast(labtrakUnreachableMessage(error), 'error');
}

const LABTRAK_PAGE = 1000;
const LABTRAK_PAGE_MIN = 20;
let _samplesCloudComplete = false;
let _samplesCloudAt = 0;
let _labtrakSourceState = 'loading';
let _labtrakSourceError = '';
let _sampleLiveTimer = null;
let _sampleLiveChannel = null;
let _sampleLiveInFlight = null;
let _sampleLiveDebounce = null;
let _lastSampleLiveAt = 0;
let _samplePaintPending = false;
let _samplePaintRaf = 0;
let _samplePaintTimer = 0;
let _fieldTestsCloudAt = 0;
let _coreDrillsCloudAt = 0;
const SAMPLE_LIVE_MIN_MS = 8000;
const SAMPLE_LIVE_POLL_MS = 60000;

function labtrakActor() {
  return String((typeof currentUser === 'object' && currentUser && (currentUser.name || currentUser.id))
    || (typeof _authProfile === 'object' && _authProfile && (_authProfile.display_name || _authProfile.role))
    || '');
}

function labtrakStampRow(row, isNew) {
  if (!row || typeof row !== 'object') return row;
  const who = labtrakActor();
  const copy = Object.assign({}, row);
  if (isNew || !copy.created_by) copy.created_by = copy.created_by || who || '';
  copy.updated_by = who || copy.updated_by || '';
  if (!copy.updated_at) copy.updated_at = new Date().toISOString();
  return copy;
}

function labtrakStripActorCols(row) {
  if (!row || typeof row !== 'object') return row;
  const copy = Object.assign({}, row);
  delete copy.created_by;
  delete copy.updated_by;
  return copy;
}

function labtrakActorColumnMissing(err) {
  const msg = String((err && (err.message || err.details || err.code || err)) || '');
  return /created_by|updated_by/i.test(msg) && /42703|PGRST204|schema cache|column/i.test(msg);
}

function labtrakUnreachableMessage(err) {
  const msg = String((err && (err.message || err.details || err)) || err || '').trim();
  if (/failed to fetch|network|offline|load failed|timeout|ERR_INTERNET|Failed to fetch/i.test(msg)) {
    return 'The lab database is unreachable. LabTrak will not use this device\'s saved list. Check the network, then tap Synced.';
  }
  if (msg) return 'The lab database could not be read: ' + msg + ' LabTrak will not use this device\'s saved list.';
  return 'The lab database is unreachable. LabTrak will not use this device\'s saved list. Check the network, then tap Synced.';
}

function setLabtrakSourceState(state, message) {
  _labtrakSourceState = state || 'error';
  _labtrakSourceError = message || '';
  const banner = document.getElementById('labtrakSourceBanner');
  const text = document.getElementById('labtrakSourceBannerText');
  if (banner && text) {
    if (state === 'ok' || state === 'loading') {
      banner.classList.remove('visible');
      text.textContent = '';
    } else {
      text.textContent = _labtrakSourceError || labtrakUnreachableMessage('');
      banner.classList.add('visible');
    }
  }
  if (typeof updateSyncStatusChip === 'function') updateSyncStatusChip();
}

function setLabtrakSourceUnreachable(err) {
  const msg = labtrakUnreachableMessage(err);
  setLabtrakSourceState('error', msg);
  if (labtrakUserIsSignedIn() && typeof showToast === 'function') showToast(msg, 'error');
}

function labtrakSourceIsReady() {
  return _labtrakSourceState === 'ok';
}

function labtrakRangeNotAllowed(err) {
  const msg = String((err && (err.message || err.details || err.code || err)) || '');
  return /PGRST103|416|not satisfiable|max.rows|requested range|range header/i.test(msg);
}

/* Page until a request comes back empty. A short page is not "the last page":
   PostgREST silently truncates to db-max-rows (often 30). Asking for 1000 and
   getting 30 used to stop the loop, so a phone showed ~30 soil, aggregate,
   field, core, concrete, project, mix, or supplier rows while the shared table
   still held the rest. onPage (optional) sees the rows so far after each
   non-empty page so All Samples can paint before the rest of the table arrives. */
async function fetchAllLabtrakRows(makeQuery, pageSize, orderCol, onPage) {
  let size = pageSize || LABTRAK_PAGE;
  const col = orderCol || 'id';
  const rows = [];
  const seen = new Set();
  let from = 0;
  // Ordered by id: page with "id > last" (an index seek per page) instead of an
  // OFFSET range that rescans every earlier row. Same order, same rows. Falls back to
  // offset paging if the selected columns carry no id.
  let keyset = col === 'id';
  let last = null;
  while (from < 500000) {
    let res;
    try {
      let q = makeQuery().order(col, { ascending: true });
      if (keyset) {
        if (last != null) q = q.gt('id', last);
        res = await q.limit(size);
      } else {
        res = await q.range(from, from + size - 1);
      }
    } catch (err) {
      if (labtrakRangeNotAllowed(err) && size > LABTRAK_PAGE_MIN) {
        size = Math.max(LABTRAK_PAGE_MIN, Math.floor(size / 2));
        continue;
      }
      throw err;
    }
    if (res.error) {
      if (labtrakRangeNotAllowed(res.error) && size > LABTRAK_PAGE_MIN) {
        size = Math.max(LABTRAK_PAGE_MIN, Math.floor(size / 2));
        continue;
      }
      throw res.error;
    }
    const batch = res.data || [];
    if (!batch.length) break;
    const key = (batch[0] && batch[0].id != null) ? 'id' : col;
    if (batch[0] && batch[0][key] != null) {
      let added = 0;
      batch.forEach(row => {
        if (!row || row[key] == null || seen.has(row[key])) return;
        seen.add(row[key]);
        rows.push(row);
        added++;
      });
      if (!added) break;
    } else {
      rows.push(...batch);
    }
    from += batch.length;
    if (keyset) {
      const tail = batch[batch.length - 1];
      if (tail && tail.id != null) last = tail.id;
      else keyset = false;
    }
    if (typeof onPage === 'function') await onPage(rows.slice());
  }
  return rows;
}

/* Delta pulls (js/labtrak-delta.js). The first read of a table in a session is full;
   later refreshes read id + updated_at and then only the new or changed rows, reusing the
   rows already held. A full read still runs every LABTRAK_FULL_PULL_MS as a safety net,
   and whenever the filter (live vs archived) changes. */
const LABTRAK_FULL_PULL_MS = 10 * 60 * 1000;
const _labtrakDeltaState = {};

async function labtrakDeltaOrFull(stateKey, opts) {
  const st = _labtrakDeltaState[stateKey] || (_labtrakDeltaState[stateKey] = { byId: null, mode: '', fullAt: 0 });
  const D = (typeof window !== 'undefined' && window.LabtrakDelta) || null;
  const mode = opts.mode || '';
  const heavy = opts.heavyKeys || [];
  let rows = null;
  const canDelta = !!(D && st.byId && st.byId.size && st.mode === mode && (Date.now() - st.fullAt) < LABTRAK_FULL_PULL_MS);
  if (canDelta) {
    try {
      rows = await D.deltaPull({
        prevById: st.byId,
        heavyKeys: heavy,
        fetchManifest: () => fetchAllLabtrakRows(() => opts.query('id,updated_at')),
        fetchByIds: async (ids) => {
          const res = await opts.query(opts.select).in('id', ids);
          if (res.error) throw res.error;
          return res.data || [];
        },
      });
    } catch (e) {
      console.warn('labtrak delta ' + stateKey + ':', e);
      rows = null;
    }
  }
  if (!rows) {
    rows = await fetchAllLabtrakRows(() => opts.query(opts.select), null, null, opts.onPage);
    st.fullAt = Date.now();
  }
  if (D && opts.keepFrom && heavy.length) {
    rows = rows.map(r => (r && r.id != null) ? D.keepHeavy(r, opts.keepFrom.get(String(r.id)), heavy) : r);
  }
  st.byId = D ? D.toMap(rows) : null;
  st.mode = mode;
  return rows;
}

let _labtrakBackgroundRefresh = 0;
function labtrakIsBackgroundRefresh() {
  return _labtrakBackgroundRefresh > 0;
}

/* Cloud rows are the working list. Pending upserts are in-flight saves only.
   Local-only leftovers are not kept here — they upload first, then appear from cloud. */
function buildLabtrakWorkingList(cloudRows, pendingById, pendingDeletes, idKey) {
  const key = idKey || 'id';
  const gone = pendingDeletes || new Set();
  const byId = new Map();
  (cloudRows || []).forEach(row => {
    if (!row || row[key] == null || gone.has(row[key]) || row.deleted_at) return;
    byId.set(row[key], row);
  });
  Object.keys(pendingById || {}).forEach(id => {
    if (gone.has(id)) return;
    const row = pendingById[id];
    if (!row) return;
    const cur = byId.get(id);
    const rowTs = Date.parse(row.updated_at || row.updatedAt || row.created_at || row.createdAt || '') || 0;
    const curTs = cur ? (Date.parse(cur.updated_at || cur.updatedAt || cur.created_at || cur.createdAt || '') || 0) : 0;
    if (!cur || rowTs >= curTs) byId.set(id, row);
  });
  return Array.from(byId.values());
}

async function labtrakUpsertRow(table, row, conflict, orderHint) {
  const stamped = labtrakStampRow(row, !row.created_at && !row.created_by);
  let res = await db.from(table).upsert(stamped, { onConflict: conflict || 'id' });
  if (res.error && labtrakActorColumnMissing(res.error)) {
    res = await db.from(table).upsert(labtrakStripActorCols(stamped), { onConflict: conflict || 'id' });
  }
  return res;
}

function sortLabtrakCreatedDesc(rows) {
  return (rows || []).slice().sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
}

function cacheLabtrakSamples(rows) {
  try {
    localStorage.setItem('labtrak_cached_samples', JSON.stringify(rows || []));
  } catch (e) {
    try { localStorage.setItem('labtrak_cached_samples', JSON.stringify((rows || []).slice(0, 300))); } catch (e2) {}
  }
}

function sampleLabIsDirty() {
  return !!(typeof slDirtySections !== 'undefined' && slDirtySections && slDirtySections.size && slCurrentSample && slCurrentSample.id);
}

function labtrakOfflineApi() {
  return (typeof LabTrakOfflineSamples === 'object' && LabTrakOfflineSamples) || null;
}

function pendingSampleUpserts() {
  const map = {};
  try {
    const ops = (typeof offlineQueueGet === 'function' ? offlineQueueGet() : []);
    const Offline = labtrakOfflineApi();
    const live = Offline && typeof Offline.pendingLiveUpserts === 'function'
      ? Offline.pendingLiveUpserts(ops, 'samples')
      : {};
    Object.keys(live).forEach(id => { map[id] = live[id]; });
  } catch (e) {}
  if (sampleLabIsDirty() && slCurrentSample && slCurrentSample.id) {
    const Offline = labtrakOfflineApi();
    if (!(Offline && Offline.isDraftRow(slCurrentSample))) {
      map[slCurrentSample.id] = slCurrentSample;
    }
  }
  return map;
}

function applyCloudSamples(incoming, opts) {
  const gone = typeof queuedDeletedSampleIds === 'function' ? queuedDeletedSampleIds() : new Set();
  const Offline = labtrakOfflineApi();
  const next = sortLabtrakCreatedDesc(buildLabtrakWorkingList(incoming, pendingSampleUpserts(), gone));
  allSamples = (Offline && Offline.liveListExcludesDrafts) ? Offline.liveListExcludesDrafts(next) : next;
  const partial = !!(opts && opts.partial);
  _samplesCloudComplete = !partial;
  if (!partial) {
    _samplesCloudAt = Date.now();
    cacheLabtrakSamples(allSamples);
  }
  setLabtrakSourceState('ok');
}

async function loadAllFieldTestsFromCloud(force) {
  if (typeof db === 'undefined' || !db) throw new Error('The lab database is not configured.');
  if (!force && _fieldTestsCloudAt && Date.now() - _fieldTestsCloudAt < 4000 && (window.allFieldTests || []).length && labtrakSourceIsReady()) {
    return window.allFieldTests;
  }
  const rows = await labtrakDeltaOrFull('field_tests', {
    select: '*',
    heavyKeys: ['nuclear_data', 'density_data'],
    query: (cols) => db.from('field_tests').select(cols),
  });
  window.allFieldTests = sortLabtrakCreatedDesc(rows);
  _fieldTestsCloudAt = Date.now();
  return window.allFieldTests;
}

async function loadAllCoreDrillsFromCloud(force) {
  if (typeof db === 'undefined' || !db) throw new Error('The lab database is not configured.');
  if (!force && _coreDrillsCloudAt && Date.now() - _coreDrillsCloudAt < 4000 && (window.allCoreDrills || []).length && labtrakSourceIsReady()) {
    return window.allCoreDrills;
  }
  // The list does not carry photo_data (FC_CORE_DRILL_LIST_SELECT). A photo already held
  // for the same version of a core is kept; opening a session core loads the full row.
  const sel = (typeof FC_CORE_DRILL_LIST_SELECT === 'string') ? FC_CORE_DRILL_LIST_SELECT
    : ((typeof FC_CORE_DRILL_SELECT === 'string') ? FC_CORE_DRILL_SELECT : '*');
  const held = new Map();
  (window.allCoreDrills || []).forEach(c => { if (c && c.id != null) held.set(String(c.id), c); });
  const rows = await labtrakDeltaOrFull('core_drills', {
    select: sel,
    heavyKeys: ['photo_data'],
    keepFrom: held,
    query: (cols) => db.from('core_drills').select(cols),
  });
  window.allCoreDrills = sortLabtrakCreatedDesc(rows);
  _coreDrillsCloudAt = Date.now();
  return window.allCoreDrills;
}

async function pushLeftoverCachedSamples() {
  if (!db) return;
  let cached = [];
  try { cached = JSON.parse(localStorage.getItem('labtrak_cached_samples') || '[]'); } catch (e) { return; }
  for (const row of cached || []) {
    if (!row || !row.id || !row._offline) continue;
    if (row._awaiting_test_no) continue;
    if (String(row.id).indexOf('OFFLINE_') === 0) continue;
    try {
      const body = Object.assign({}, row);
      delete body._offline;
      delete body._fc_table;
      const { error } = await labtrakUpsertRow('samples', body, 'id');
      if (error) console.warn('leftover cached sample', row.id, error);
    } catch (e) { console.warn('leftover cached sample', row.id, e); }
  }
}

async function pushLeftoverProjects() {
  if (!db) return;
  let cached = [];
  try { cached = JSON.parse(localStorage.getItem('labtrak_cached_projects') || '[]'); } catch (e) { return; }
  if (!cached.length) return;
  const live = await fetchAllLabtrakRows(() => db.from('projects').select('id').is('deleted_at', null));
  const dead = await fetchAllLabtrakRows(() => db.from('projects').select('id').not('deleted_at', 'is', null));
  const known = new Set([...(live || []), ...(dead || [])].map(r => r && r.id).filter(Boolean));
  for (const p of cached) {
    if (!p || !p.id || p.deleted_at || known.has(p.id)) continue;
    try {
      const { error } = await labtrakUpsertRow('projects', Object.assign({}, p), 'id');
      if (error) console.warn('leftover project', p.id, error);
    } catch (e) { console.warn('leftover project', p.id, e); }
  }
}

async function pushLeftoverMixDesigns() {
  if (!db || window._mixTableReady === false) return;
  const local = typeof readMixDesignDoc === 'function' ? readMixDesignDoc().designs : [];
  if (!local.length) return;
  let remote = [];
  try {
    remote = await fetchAllLabtrakRows(() => db.from('mix_designs').select('id'));
  } catch (e) {
    if (typeof mixTableMissing === 'function' && mixTableMissing(e)) {
      window._mixTableReady = false;
      return;
    }
    throw e;
  }
  const known = new Set((remote || []).map(r => r && r.id).filter(Boolean));
  for (const d of local) {
    if (!d || !d.id || known.has(d.id)) continue;
    try {
      const row = typeof mixDesignToRow === 'function' ? mixDesignToRow(d) : d;
      const { error } = await labtrakUpsertRow('mix_designs', row, 'id');
      if (error && typeof mixTableMissing === 'function' && mixTableMissing(error)) {
        window._mixTableReady = false;
        return;
      }
      if (error) console.warn('leftover mix', d.id, error);
    } catch (e) { console.warn('leftover mix', d.id, e); }
  }
}

async function pushLeftoverSupplierProfiles() {
  if (!db || window._supplierProfileTableReady === false) return;
  const local = typeof readSupplierProfileMap === 'function' ? readSupplierProfileMap() : {};
  const keys = Object.keys(local || {});
  if (!keys.length) return;
  let remote = [];
  try {
    remote = await fetchAllLabtrakRows(() => db.from('supplier_profiles').select('plant_key'), null, 'plant_key');
  } catch (e) {
    if (typeof mixTableMissing === 'function' && mixTableMissing(e)) {
      window._supplierProfileTableReady = false;
      return;
    }
    throw e;
  }
  const known = new Set((remote || []).map(r => r && r.plant_key).filter(Boolean));
  for (const key of keys) {
    const profile = typeof supplierProfileFromRow === 'function' ? supplierProfileFromRow(local[key]) : local[key];
    if (!profile || !profile.plantKey || known.has(profile.plantKey)) continue;
    try {
      const row = typeof supplierProfileToRow === 'function' ? supplierProfileToRow(profile) : profile;
      const { error } = await labtrakUpsertRow('supplier_profiles', row, 'plant_key');
      if (error && typeof mixTableMissing === 'function' && mixTableMissing(error)) {
        window._supplierProfileTableReady = false;
        return;
      }
      if (error) console.warn('leftover supplier profile', profile.plantKey, error);
    } catch (e) { console.warn('leftover supplier profile', key, e); }
  }
}

async function pushLeftoverLabtrakLocalRows() {
  if (typeof offlineSync === 'function') {
    try { await offlineSync(); } catch (e) { console.warn('leftover sample queue:', e); }
  }
  try { await pushLeftoverCachedSamples(); } catch (e) { console.warn('leftover cached samples:', e); }
  try { await pushLeftoverProjects(); } catch (e) { console.warn('leftover projects:', e); }
  if (typeof pushLeftoverConcreteSets === 'function') {
    try { await pushLeftoverConcreteSets(); } catch (e) { console.warn('leftover concrete:', e); }
  }
  try { await pushLeftoverMixDesigns(); } catch (e) { console.warn('leftover mix:', e); }
  try { await pushLeftoverSupplierProfiles(); } catch (e) { console.warn('leftover supplier:', e); }
}
