// ══════════════════════════════════════════════════════════════
// CONCRETE MODULE — STORAGE & UTILITIES
// ══════════════════════════════════════════════════════════════
const CONCRETE_KEY = 'deldot_concrete_sets';
const CONCRETE_SYNC_QUEUE_KEY = 'st_concrete_sync_queue';
let activeConcSubTab = 'intake';
let concreteSelectedFracture = null;

const FRACTURE_LABELS = {
  '1a':'Type 1a — Reasonably well-formed cones on both ends, less than 1 in. [25 mm] of cracking through caps (well-separated)',
  '1b':'Type 1b — Reasonably well-formed cones on both ends, less than 1 in. [25 mm] of cracking through caps (nearly meeting)',
  '2a':'Type 2a — Well-formed cone at top, vertical cracks running through caps, no well-defined cone at bottom',
  '2b':'Type 2b — Well-formed cone at bottom, vertical cracks running through caps, no well-defined cone at top',
  '3' :'Type 3 — Columnar vertical cracking through both ends, no well-formed cones',
  '4' :'Type 4 — Diagonal fracture with no cracking through ends; tap with hammer to distinguish from Type 1',
  '5a':'Type 5a — Side fracture at top (occur commonly with unbonded caps)',
  '5b':'Type 5b — Side fracture at bottom (occur commonly with unbonded caps)',
  '6' :'Type 6 — Similar to Type 5 but end of cylinder is pointed'
};
const FRACTURE_SHORT = {
  '1a':'1A','1b':'1B','2a':'2A','2b':'2B',
  '3':'3','4':'4','5a':'5A','5b':'5B','6':'6'
};

function readConcreteSetCache() {
  try { const r = localStorage.getItem(CONCRETE_KEY); return r ? JSON.parse(r) : []; }
  catch { return []; }
}
function loadConcreteSets() {
  if (typeof _labtrakSourceState !== 'undefined' && _labtrakSourceState === 'error') return [];
  const Offline = typeof labtrakOfflineApi === 'function' ? labtrakOfflineApi() : null;
  let sets = readConcreteSetCache();
  if (Offline && Offline.liveListExcludesDrafts) sets = Offline.liveListExcludesDrafts(sets);
  return sets;
}

function concreteSetLabel(set) {
  if (!set) return '';
  const Offline = typeof labtrakOfflineApi === 'function' ? labtrakOfflineApi() : null;
  if (Offline && Offline.setNumberLabel) {
    const n = Offline.setNumberLabel(set);
    if (n) return n;
  }
  if (set.setNo) return String(set.setNo).trim();
  return String(set.id || '');
}

function concreteCylLabel(set, cyl) {
  const cylId = String((cyl && (cyl.cylId || cyl.id)) || '');
  const setId = String((set && set.id) || '');
  const label = concreteSetLabel(set);
  if (setId && label && cylId.indexOf(setId) === 0) return label + cylId.slice(setId.length);
  return cylId;
}
function saveConcreteSets(sets) {
  try { localStorage.setItem(CONCRETE_KEY, JSON.stringify(sets)); } catch(e) {
    if (e.name === 'QuotaExceededError') showToast('Storage full — export data first', 'error');
  }
}

function concreteText(v) {
  if (v == null) return null;
  const s = String(v).trim();
  return s ? s : null;
}

function concreteNum(v) {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) ? n : null;
}

function concreteDate(v) {
  const s = concreteText(v);
  if (!s) return null;
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(s);
  return m ? m[1] : null;
}

function concreteTime(v) {
  const s = concreteText(v);
  if (!s) return null;
  const m = /^(\d{1,2}:\d{2})/.exec(s);
  return m ? m[1] : null;
}

function concretePourKey(set) {
  if (!set) return '';
  return [set.contract, set.castDate || set.cast_date, set.pourLocation || set.pour_location, set.ticketNo || set.ticket_no, set.testNo || set.test_no]
    .map(v => String(v || '').trim().toLowerCase())
    .join('|');
}

function retargetConcreteSetId(set, newId) {
  const oldId = set.id;
  const cylinders = (set.cylinders || []).map(c => {
    const copy = { ...c };
    if (copy.cylId && oldId && String(copy.cylId).indexOf(oldId) === 0) {
      copy.cylId = newId + String(copy.cylId).slice(oldId.length);
    }
    return copy;
  });
  return { ...set, id: newId, cylinders, updatedAt: new Date().toISOString() };
}

function replaceLocalConcreteSet(oldId, nextSet) {
  const sets = loadConcreteSets();
  const idx = sets.findIndex(s => s.id === oldId);
  if (idx >= 0) sets[idx] = nextSet;
  else sets.unshift(nextSet);
  saveConcreteSets(sets);
}

// The live concrete_sets table is one column per pour field, and cylinders
// live in concrete_cylinders. There is no data/archived/updated_at column.
// owner_id is the plant key (mix_designs.owner_id / supplierPlantKey).
function concreteSetOwnerId(set) {
  const explicit = String((set && (set.ownerId || set.owner_id)) || '').trim();
  if (explicit) return explicit;
  const mixId = String((set && set.mixDesignId) || '').trim();
  if (!mixId || typeof mixDesigns !== 'function') return '';
  const designs = mixDesigns() || [];
  for (let i = 0; i < designs.length; i++) {
    const d = designs[i];
    if (d && d.id === mixId && d.ownerId) return String(d.ownerId);
  }
  return '';
}

function labtrakOwnerColumnMissing(err) {
  const msg = String((err && (err.message || err.details || err.code || err)) || '');
  return /owner_id/i.test(msg) && /42703|PGRST204|schema cache|column/i.test(msg);
}

function concreteSetToRow(set) {
  if (!set || !set.id) return null;
  const fresh = set.fresh || {};
  const materials = { ...(set.materials && typeof set.materials === 'object' ? set.materials : {}) };
  delete materials._labtrak;
  materials._labtrak = {
    archived: !!set.archived,
    updatedAt: set.updatedAt || set.createdAt || null,
    approval: set.approval && typeof set.approval === 'object' ? set.approval : null,
    mixDesignId: set.mixDesignId || null,
    setNo: set.setNo || null
  };
  const row = labtrakStampRow({
    id: set.id,
    test_no: concreteText(set.testNo),
    contract: concreteText(set.contract),
    fa_project: concreteText(set.faProject),
    contractor: concreteText(set.contractor),
    subcontractor: concreteText(set.subcontractor),
    supplier: concreteText(set.supplier),
    mix_design: concreteText(set.mixDesign),
    pour_location: concreteText(set.pourLocation || set.location),
    cast_date: concreteDate(set.castDate),
    cast_time: concreteTime(set.castTime),
    date_received: concreteDate(set.dateReceived),
    truck_no: concreteText(set.truckNo),
    ticket_no: concreteText(set.ticketNo),
    sampled_by: concreteText(set.sampledBy),
    tech_no: concreteText(set.techNo),
    section_no: concreteText(set.sectionNo),
    concrete_class: concreteText(set.concreteClass),
    county: concreteText(set.county),
    cement_sks: concreteText(set.cementSks),
    station: concreteText(set.station),
    precast: concreteText(set.precast),
    plant: concreteText(set.plant),
    corr_factor: concreteText(set.corrFactor),
    gps_coordinates: concreteText(set.gps_coordinates || set.gps),
    slump: concreteNum(fresh.slump),
    air: concreteNum(fresh.air),
    unit_weight: concreteNum(fresh.unitWeight),
    conc_temp: concreteNum(fresh.concTemp),
    amb_temp: concreteNum(fresh.ambTemp),
    cyl_diam: concreteNum(set.cylDiam),
    required_fc: concreteNum(set.requiredFc),
    remarks: concreteText(set.remarks),
    materials,
    created_by: set.createdBy || set.created_by || '',
    updated_by: set.updatedBy || set.updated_by || '',
    updated_at: set.updatedAt || set.createdAt || new Date().toISOString()
  }, !set.createdAt && !set.created_by);
  const ownerId = concreteSetOwnerId(set);
  if (ownerId) row.owner_id = ownerId;
  return row;
}

function concreteCylindersToRows(set) {
  return (set.cylinders || []).filter(c => c && (c.cylId || c.id)).map(c => {
    const strength = concreteNum(c.strength);
    const diam = concreteNum(c.actualDiam);
    const area = c.area != null ? concreteNum(c.area) : (diam ? Number(cylArea(diam).toFixed(2)) : null);
    const mpa = c.mpa != null ? concreteNum(c.mpa) : (strength != null ? Number((strength * 0.00689476).toFixed(2)) : null);
    return labtrakStampRow({
      id: c.cylId || c.id,
      set_id: set.id,
      break_age: concreteNum(c.breakAge),
      due_date: concreteDate(c.dueDate),
      status: concreteText(c.status) || 'pending',
      load_lbs: concreteNum(c.load),
      strength_psi: strength,
      mpa,
      actual_diam: diam,
      area_sqin: area,
      fracture: concreteText(c.fracture),
      tech_break: concreteText(c.techBreak),
      broken_date: concreteDate(c.brokenDate)
    }, !c.created_at && !c.createdAt);
  });
}

function concreteRowToSet(row, cylinders) {
  if (!row) return null;
  const materials = row.materials && typeof row.materials === 'object' ? { ...row.materials } : {};
  const meta = materials._labtrak && typeof materials._labtrak === 'object' ? materials._labtrak : {};
  delete materials._labtrak;
  const day = v => v ? String(v).slice(0, 10) : '';
  const cyls = (cylinders || []).map(c => ({
    cylId: c.id,
    breakAge: c.break_age,
    dueDate: day(c.due_date),
    status: c.status || 'pending',
    load: c.load_lbs,
    strength: c.strength_psi,
    mpa: c.mpa,
    actualDiam: c.actual_diam,
    area: c.area_sqin,
    fracture: c.fracture,
    techBreak: c.tech_break,
    brokenDate: day(c.broken_date)
  }));
  const set = {
    id: row.id,
    setNo: meta.setNo || '',
    testNo: row.test_no || '',
    contract: row.contract || '',
    faProject: row.fa_project || '',
    contractor: row.contractor || '',
    subcontractor: row.subcontractor || '',
    supplier: row.supplier || '',
    mixDesign: row.mix_design || '',
    pourLocation: row.pour_location || '',
    castDate: day(row.cast_date),
    castTime: row.cast_time ? String(row.cast_time).slice(0, 5) : '',
    dateReceived: day(row.date_received),
    truckNo: row.truck_no || '',
    ticketNo: row.ticket_no || '',
    sampledBy: row.sampled_by || '',
    techNo: row.tech_no || '',
    sectionNo: row.section_no || '',
    concreteClass: row.concrete_class || '',
    county: row.county || '',
    cementSks: row.cement_sks || '',
    station: row.station || '',
    precast: row.precast || '',
    plant: row.plant || '',
    corrFactor: row.corr_factor || '',
    gps_coordinates: row.gps_coordinates || '',
    fresh: {
      slump: row.slump,
      air: row.air,
      unitWeight: row.unit_weight,
      concTemp: row.conc_temp,
      ambTemp: row.amb_temp
    },
    cylDiam: row.cyl_diam,
    requiredFc: row.required_fc,
    remarks: row.remarks || '',
    materials,
    cylinders: cyls,
    archived: !!meta.archived,
    approval: meta.approval && typeof meta.approval === 'object' ? meta.approval : null,
    mixDesignId: meta.mixDesignId || '',
    ownerId: row.owner_id || '',
    createdAt: row.created_at || meta.updatedAt || '',
    updatedAt: meta.updatedAt || row.created_at || ''
  };
  if (row.created_at || meta.updatedAt) set._cloudUpdatedAt = meta.updatedAt || row.created_at;
  return set;
}

function _concreteLocalTs(set) {
  const d = set?.updatedAt || set?.createdAt;
  return d ? new Date(d).getTime() : 0;
}

let _lastConcretePull = 0;
function refreshConcreteSetsIfConnected() {
  if (!db) return null;
  if (currentUser?.role === 'supplier') return null;
  const now = Date.now();
  if (now - _lastConcretePull < 30000) return null;
  _lastConcretePull = now;
  return (async () => {
    await flushConcreteSyncQueue();
    await pullAndMergeConcreteSets();
  })();
}

function getConcretePendingUpsertIds() {
  const ids = new Set();
  try {
    JSON.parse(localStorage.getItem(CONCRETE_SYNC_QUEUE_KEY) || '[]').forEach(e => {
      if (e.op === 'upsert' && e.set?.id) ids.add(e.set.id);
    });
  } catch (e) {}
  return ids;
}

function getConcretePendingDeleteIds() {
  const ids = new Set();
  try {
    JSON.parse(localStorage.getItem(CONCRETE_SYNC_QUEUE_KEY) || '[]').forEach(e => {
      if (e.op === 'delete' && e.id) ids.add(e.id);
    });
  } catch (e) {}
  return ids;
}

function mergeConcreteSets(localSets, cloudRows, cylinderRows) {
  const cylindersBySet = {};
  (cylinderRows || []).forEach(c => {
    if (!c || !c.set_id) return;
    if (!cylindersBySet[c.set_id]) cylindersBySet[c.set_id] = [];
    cylindersBySet[c.set_id].push(c);
  });
  const cloudSets = (cloudRows || []).map(row => concreteRowToSet(row, cylindersBySet[row.id] || [])).filter(Boolean);
  const byId = new Map();
  const pendingUpserts = getConcretePendingUpsertIds();
  const pendingDeletes = getConcretePendingDeleteIds();

  cloudSets.forEach(s => {
    if (pendingDeletes.has(s.id)) return;
    const cloudTs = s._cloudUpdatedAt ? new Date(s._cloudUpdatedAt).getTime() : 0;
    const copy = { ...s };
    delete copy._cloudUpdatedAt;
    byId.set(s.id, { set: copy, cloudTs, push: false });
  });

  (localSets || []).forEach(s => {
    if (!s || pendingDeletes.has(s.id)) return;
    const Offline = typeof labtrakOfflineApi === 'function' ? labtrakOfflineApi() : null;
    if (Offline && Offline.isDraftRow && Offline.isDraftRow(s)) return;
    const existing = byId.get(s.id);
    if (!existing) {
      // A set this browser already confirmed, and the cloud no longer has,
      // was deleted on another device. Anything never confirmed is still
      // only on this computer and has to be uploaded.
      if (s._cloudSynced && !pendingUpserts.has(s.id)) return;
      byId.set(s.id, { set: s, cloudTs: 0, push: true });
      return;
    }
    const localKey = concretePourKey(s);
    const cloudKey = concretePourKey(existing.set);
    if (localKey.replace(/\|/g, '') && cloudKey.replace(/\|/g, '') && localKey !== cloudKey) {
      // Same id was issued on two computers for two different pours.
      const renamed = retargetConcreteSetId(s, nextConcreteId([...(localSets || []), ...cloudSets]));
      byId.set(renamed.id, { set: renamed, cloudTs: 0, push: true });
      return;
    }
    const localTs = _concreteLocalTs(s);
    if (localTs > existing.cloudTs || pendingUpserts.has(s.id)) {
      byId.set(s.id, { set: s, cloudTs: existing.cloudTs, push: true });
    }
  });

  const merged = [];
  const toPush = [];
  byId.forEach(v => {
    merged.push(v.set);
    if (v.push) toPush.push(v.set);
  });
  merged.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  return { merged, toPush };
}

function queueConcreteSync(entry) {
  try {
    let q = JSON.parse(localStorage.getItem(CONCRETE_SYNC_QUEUE_KEY) || '[]');
    if (entry.op === 'upsert' && entry.set?.id) {
      q = q.filter(e => !(e.op === 'upsert' && e.set?.id === entry.set.id));
    } else if (entry.op === 'delete' && entry.id) {
      q = q.filter(e => !(e.op === 'delete' && e.id === entry.id) && !(e.op === 'upsert' && e.set && e.set.id === entry.id));
    }
    q.push({ ...entry, queued_at: new Date().toISOString() });
    localStorage.setItem(CONCRETE_SYNC_QUEUE_KEY, JSON.stringify(q.slice(-100)));
  } catch (e) {}
  updateSyncStatusChip();
}

function unqueueConcreteUpsert(id) {
  if (!id) return;
  try {
    const q = JSON.parse(localStorage.getItem(CONCRETE_SYNC_QUEUE_KEY) || '[]');
    const next = q.filter(e => !(e.op === 'upsert' && e.set?.id === id));
    localStorage.setItem(CONCRETE_SYNC_QUEUE_KEY, JSON.stringify(next));
  } catch (e) {}
}

function markConcreteSetSynced(id) {
  if (!id) return;
  const sets = loadConcreteSets();
  let changed = false;
  sets.forEach(s => {
    if (s.id === id && !s._cloudSynced) {
      s._cloudSynced = true;
      changed = true;
    }
  });
  if (changed) saveConcreteSets(sets);
  updateSyncStatusChip();
}

function concreteSyncFailureText(err) {
  const msg = ((err && (err.message || err.details)) || '').toLowerCase();
  const code = (err && err.code) || '';
  if (code === '42501' || msg.includes('row-level security') || msg.includes('permission denied')) {
    return 'Saved on this computer only. This sign-in cannot write concrete sets to the shared database yet, so your phone will not see them.';
  }
  return 'Saved on this computer. It will show on your phone when sync finishes.';
}

async function adoptConcreteSetIdIfNeeded(set) {
  const { data, error } = await db.from('concrete_sets')
    .select('id,contract,pour_location,cast_date,ticket_no,test_no')
    .eq('id', set.id)
    .maybeSingle();
  if (error || !data) return set;
  const cloudKey = concretePourKey({
    contract: data.contract,
    pourLocation: data.pour_location,
    castDate: data.cast_date,
    ticketNo: data.ticket_no,
    testNo: data.test_no
  });
  const localKey = concretePourKey(set);
  if (!cloudKey.replace(/\|/g, '') || !localKey.replace(/\|/g, '') || cloudKey === localKey) return set;
  const renamed = retargetConcreteSetId(set, nextConcreteId(loadConcreteSets().concat([{ id: data.id }])));
  replaceLocalConcreteSet(set.id, renamed);
  return renamed;
}

async function writeConcreteSetToCloud(set) {
  const row = concreteSetToRow(set);
  if (!row) return { ok: false, error: null, set };
  let payload = row;
  let { error } = await db.from('concrete_sets').upsert(payload, { onConflict: 'id' });
  if (error && labtrakActorColumnMissing(error)) {
    payload = labtrakStripActorCols(payload);
    ({ error } = await db.from('concrete_sets').upsert(payload, { onConflict: 'id' }));
  }
  if (error && labtrakOwnerColumnMissing(error)) {
    payload = Object.assign({}, payload);
    delete payload.owner_id;
    ({ error } = await db.from('concrete_sets').upsert(payload, { onConflict: 'id' }));
  }
  if (error) throw error;
  const cylRows = concreteCylindersToRows(set);
  const keep = new Set(cylRows.map(c => c.id));
  const upsertCylinders = (async () => {
    if (!cylRows.length) return;
    let { error: cylErr } = await db.from('concrete_cylinders').upsert(cylRows, { onConflict: 'id' });
    if (cylErr && labtrakActorColumnMissing(cylErr)) {
      ({ error: cylErr } = await db.from('concrete_cylinders').upsert(cylRows.map(labtrakStripActorCols), { onConflict: 'id' }));
    }
    if (cylErr) throw cylErr;
  })();
  const existingP = db.from('concrete_cylinders').select('id').eq('set_id', set.id);
  const [, existingRes] = await Promise.all([upsertCylinders, existingP]);
  const { data: existing, error: readErr } = existingRes || {};
  if (readErr) throw readErr;
  const drop = (existing || []).map(c => c.id).filter(id => id && !keep.has(id));
  if (drop.length) {
    const { error: delErr } = await db.from('concrete_cylinders').delete().in('id', drop);
    if (delErr) throw delErr;
  }
  if (set.ticketId && window.LabTrakTickets) {
    void Promise.resolve(window.LabTrakTickets.linkSet(set.ticketId, set.id)).catch(() => {});
  }
  return { ok: true, error: null, set };
}

async function syncConcreteSetToCloud(set) {
  if (!set || !set.id) return { ok: false, error: null };
  window._lastConcreteWriteAt = Date.now();
  queueConcreteSync({ op: 'upsert', set });
  if (!db) return { ok: false, error: null };
  try {
    if (typeof ensureWritableDbSession === 'function') {
      const session = await ensureWritableDbSession();
      if (session && session.ok === false && session.needAuth) return { ok: false, error: null };
    }
    const ready = await adoptConcreteSetIdIfNeeded(set);
    if (ready.id !== set.id) {
      unqueueConcreteUpsert(set.id);
      queueConcreteSync({ op: 'upsert', set: ready });
    }
    await writeConcreteSetToCloud(ready);
    markConcreteSetSynced(ready.id);
    unqueueConcreteUpsert(set.id);
    if (ready.id !== set.id) unqueueConcreteUpsert(ready.id);
    window._lastConcreteWriteAt = Date.now();
    return { ok: true, error: null };
  } catch (e) {
    console.warn('syncConcreteSetToCloud:', e);
    return { ok: false, error: e };
  }
}

async function deleteConcreteSetFromCloud(id) {
  if (!id) return;
  // Queue before the network call so a pull already in flight cannot put the set back.
  queueConcreteSync({ op: 'delete', id });
  if (!db) return;
  try {
    const { error: cylErr } = await db.from('concrete_cylinders').delete().eq('set_id', id);
    if (cylErr) throw cylErr;
    const { error } = await db.from('concrete_sets').delete().eq('id', id);
    if (error) throw error;
  } catch (e) {
    console.warn('deleteConcreteSetFromCloud:', e);
  }
}

async function flushConcreteSyncQueue() {
  if (!db) return;
  let q;
  try { q = JSON.parse(localStorage.getItem(CONCRETE_SYNC_QUEUE_KEY) || '[]'); } catch { return; }
  if (!q.length) return;
  const remaining = [];
  const syncedIds = [];
  for (const entry of q) {
    try {
      if (entry.op === 'delete') {
        const { error: cylErr } = await db.from('concrete_cylinders').delete().eq('set_id', entry.id);
        if (cylErr) throw cylErr;
        const { error } = await db.from('concrete_sets').delete().eq('id', entry.id);
        if (error) throw error;
      } else if (entry.set) {
        const result = await syncConcreteSetToCloud(entry.set);
        if (!result.ok) throw result.error || new Error('concrete sync failed');
        syncedIds.push(entry.set.id);
      }
    } catch (e) {
      console.warn('flushConcreteSyncQueue:', e);
      remaining.push(entry);
    }
  }
  try { localStorage.setItem(CONCRETE_SYNC_QUEUE_KEY, JSON.stringify(remaining)); } catch (e) {}
  syncedIds.forEach(markConcreteSetSynced);
  updateSyncStatusChip();
}

async function pushLeftoverConcreteSets() {
  if (!db) return;
  await flushConcreteSyncQueue();
  const local = typeof readConcreteSetCache === 'function' ? readConcreteSetCache() : [];
  for (const set of local) {
    if (!set || !set.id || set._cloudSynced) continue;
    const Offline = typeof labtrakOfflineApi === 'function' ? labtrakOfflineApi() : null;
    if (Offline && Offline.isDraftRow && Offline.isDraftRow(set)) continue;
    try { await syncConcreteSetToCloud(set); } catch (e) { console.warn('leftover concrete set', set.id, e); }
  }
}

let _concretePulledOnce = false;
async function pullAndMergeConcreteSets() {
  if (!db) {
    setLabtrakSourceUnreachable('The lab database is not configured.');
    return;
  }
  // Counts as a fresh pull for refreshConcreteSetsIfConnected, so the registry load in the
  // same refresh cycle does not read both concrete tables a second time.
  _lastConcretePull = Date.now();
  try {
    await pushLeftoverConcreteSets();
    const [data, cyls] = await Promise.all([
      fetchAllLabtrakRows(() => db.from('concrete_sets').select('*')),
      fetchAllLabtrakRows(() => db.from('concrete_cylinders').select('*')),
    ]);
    const pendingIds = getConcretePendingUpsertIds();
    const local = readConcreteSetCache().filter(s => s && pendingIds.has(s.id));
    const { merged, toPush } = mergeConcreteSets(local, data || [], cyls || []);
    const pushing = new Set(toPush.map(s => s.id));
    merged.forEach(s => { if (!pushing.has(s.id)) s._cloudSynced = true; });
    let prevRaw = null;
    try { prevRaw = localStorage.getItem(CONCRETE_KEY); } catch (e) { prevRaw = null; }
    const nextRaw = JSON.stringify(merged);
    const unchanged = nextRaw === prevRaw;
    if (!unchanged) saveConcreteSets(merged);
    for (const set of toPush) {
      await syncConcreteSetToCloud(set);
    }
    setLabtrakSourceState('ok');
    const firstPull = !_concretePulledOnce;
    _concretePulledOnce = true;
    if (!unchanged || firstPull) {
      if (activeConcSubTab === 'log') renderConcreteLog();
      if (activeConcSubTab === 'schedule') renderBreakSchedule();
      if (typeof renderConcreteHub === 'function') renderConcreteHub();
      if (document.getElementById('dashboard-view')?.classList.contains('active') && typeof renderSampleQueue === 'function') {
        renderSampleQueue(window._queueSamples);
      }
    }
  } catch (e) {
    console.warn('pullAndMergeConcreteSets:', e);
    setLabtrakSourceUnreachable(e);
  }
}
function nextConcreteId(sets) {
  const yr = new Date().getFullYear().toString().slice(-2);
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const taken = new Set();
  (sets || []).forEach(s => {
    if (!s) return;
    const id = String(s.id || '');
    if (id.indexOf('CON-') === 0) taken.add(id);
    if (s.setNo) taken.add(String(s.setNo));
  });
  let id = '';
  do {
    let tail = '';
    for (let i = 0; i < 4; i++) tail += alphabet[Math.floor(Math.random() * alphabet.length)];
    id = `CON-${yr}-${tail}`;
  } while (taken.has(id));
  return id;
}
function cylArea(diam) { return Math.PI * Math.pow(diam / 2, 2); }
function addDays(dateStr, days) {
  const d = new Date(dateStr + 'T12:00:00');
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0,10);
}
function formatDate(dateStr) {
  return labtrakFormatDate(dateStr, '—');
}
function formatDateShort(dateStr) {
  return labtrakFormatDate(dateStr, '');
}
function cylDueStatus(dueDate) {
  const today = new Date(); today.setHours(0,0,0,0);
  const due   = new Date(dueDate + 'T12:00:00'); due.setHours(0,0,0,0);
  const diff  = Math.round((due - today) / 86400000);
  if (diff < 0)   return { cls:'overdue',   label:'OVERDUE',   days: Math.abs(diff) + 'd ago' };
  if (diff === 0)  return { cls:'due-today', label:'DUE TODAY', days: 'today' };
  return { cls:'upcoming', label: diff + ' days', days: diff + 'd away' };
}

// ══════════════════════════════════════════════════════════════
// FRACTURE VISUAL PICKER
// ══════════════════════════════════════════════════════════════
function selectFractureType(type) {
  concreteSelectedFracture = String(type);
  document.querySelectorAll('.fracture-card').forEach(c => {
    c.classList.toggle('selected', c.dataset.type === String(type));
  });
  const lbl = document.getElementById('fractureSelectedLabel');
  if (lbl) lbl.textContent = '✓ Selected: ' + (FRACTURE_LABELS[String(type)] || '');
}

let concreteLogFilter = 'all';

// ══════════════════════════════════════════════════════════════
// TAB SWITCHING
// ══════════════════════════════════════════════════════════════
async function renderSupplierPortal() {
  const root = document.getElementById('supplierPortalRoot');
  // js/supplier-portal.js is lazy (js/core/lazy.js): load it the first time the portal renders.
  if (root && !window.LabTrakSupplierPortal && typeof ltLoadModule === 'function') {
    try { await ltLoadModule('supplier'); } catch (e) { return; }
  }
  if (!root || !window.LabTrakSupplierPortal) return;
  if (!db) { root.innerHTML = '<p class="mix-phone-count">Connect to the lab database to see your portal.</p>'; return; }
  await window.LabTrakSupplierPortal.mount(root, {
    db,
    plantKey: supplierPlantKey(),
    onAction(action) {
      if (action === 'edit-profile') switchConcreteTab('company');
      else if (action === 'new-mix') { switchConcreteTab('mixes'); if (typeof openMixDesignForm === 'function') openMixDesignForm(); }
      else if (action === 'all-mixes') switchConcreteTab('mixes');
      else if (action === 'tickets') switchConcreteTab('tickets');
    }
  });
}

function switchConcreteTab(tab, opts) {
  opts = opts || {};
  if (typeof applyMixDesignChrome === 'function') applyMixDesignChrome();
  if (currentUser?.role === 'supplier' && tab !== 'approved' && tab !== 'company' && tab !== 'tickets' && tab !== 'mixes') tab = 'portal';
  // Loads moved out of Concrete into the E-Ticketing module (etickets-view). Old callers,
  // shortcuts, Guided Mode steps and ?ticket= deep links that still ask for 'loads' land there.
  if (tab === 'loads') {
    if (typeof switchView === 'function') switchView('etickets', opts);
    return;
  }
  // Schedule and Break are merged into one Breaks tab; keep 'schedule' routing backwards-compatible.
  if (tab === 'schedule') tab = 'break';
  if (!opts.skipHistory && tab !== activeConcSubTab) navPushCurrent();
  activeConcSubTab = tab;
  closeMixApproval();
  closeMixDesignForm();
  closeMixDetail();
  closeSupplierProfileSheet();
  closeConcreteSet();
  closeBreakSheet();
  closeReportSheet();
  ['intake','tickets','log','break','report','mixes','approved','company','portal'].forEach(t => {
    const btn = document.getElementById('ctab-' + t);
    const sub = document.getElementById('csub-' + t);
    if (btn) btn.classList.toggle('active', t === tab);
    if (sub) sub.style.display = t === tab ? '' : 'none';
  });
  // Scroll to top after layout settles
  scrollActiveViewTop();
  if (tab === 'intake')   initConcreteIntakeForm();
  if (tab === 'log')      renderConcreteLog();
  if (tab === 'break')    populateBreakSetSelect();
  if (tab === 'report')   populateReportSetSelect();
  if (tab === 'mixes')    renderMixDesignLibrary();
  if (tab === 'approved') renderApprovedMixes();
  if (tab === 'company')  renderSupplierCompanyTab();
  if (tab === 'portal')   renderSupplierPortal();
  if (tab === 'tickets' && window.LabTrakTickets) window.LabTrakTickets.renderSupplierTickets();
  if (currentUser?.role === 'supplier') {
    const titleEl = document.getElementById('phoneModuleTitle');
    if (titleEl) {
      titleEl.textContent = tab === 'portal' ? 'Supplier portal' : (tab === 'approved' ? 'Approved mixes' : (tab === 'company' ? 'Company' : (tab === 'tickets' ? 'Tickets' : 'Mix designs')));
    }
  }
  if (tab !== 'report' && _approvalTarget && _approvalTarget._approvalKind === 'concrete') _approvalTarget = null;
  if (typeof concreteGuideOnViewChange === 'function') concreteGuideOnViewChange();
  // Guided Mode no longer auto-advances on tab switches (opening Breaks skipped the Breaks queue step).
}

// ══════════════════════════════════════════════════════════════
// INTAKE
// ══════════════════════════════════════════════════════════════
function initConcreteIntakeForm() {
  const sets = loadConcreteSets();
  const idField = document.getElementById('ci_set_id');
  const offline = typeof labtrakSampleCreateIsOffline === 'function' && labtrakSampleCreateIsOffline();
  if (idField) {
    idField.disabled = false;
    idField.placeholder = 'e.g. CON-26-001';
    if (offline) {
      idField.style.opacity = '1';
    } else if (!idField.value.trim()) {
      idField.value = nextConcreteId(sets);
      idField.style.opacity = '0.7';
    }
    idField.addEventListener('input', function() {
      this.style.opacity = this.value.trim() ? '1' : '0.7';
    }, { once: true });
  }
  const today = labtrakTodayISO();
  const now   = new Date().toTimeString().slice(0,5);
  const castDate = document.getElementById('ci_cast_date');
  const castTime = document.getElementById('ci_cast_time');
  if (!castDate.value) castDate.value = today;
  _autoFillTech(); // fill Sampled By with user's last name
  if (!castTime.value) castTime.value = now;
  refreshApprovedMixDropdown();
  if (typeof syncLabtrakOfflineSampleNumberFields === 'function') syncLabtrakOfflineSampleNumberFields();
}

function toggleConcreteCustomMix(forceShow) {
  const input = document.getElementById('ci_mix_design');
  const btn = document.getElementById('ci_mix_custom_toggle');
  if (!input) return;
  const show = typeof forceShow === 'boolean' ? forceShow : input.style.display === 'none';
  input.style.display = show ? '' : 'none';
  if (btn) btn.textContent = show ? '− Hide custom mix' : '+ Or type a custom mix';
  if (show && typeof forceShow !== 'boolean') input.focus();
}

function clearConcreteIntakeForm() {
  if (window.LabTrakTickets && window.LabTrakTickets.setPendingTicketId) window.LabTrakTickets.setPendingTicketId('', '');
  const ids = ['ci_contract','ci_fa_project','ci_contractor','ci_supplier','ci_mix_design','ci_mix_pick','ci_class',
   'ci_pour_location','ci_gps','ci_truck_no','ci_ticket_no','ci_sampled_by','ci_tech_no',
   'ci_slump','ci_air','ci_unit_wt','ci_conc_temp','ci_amb_temp','ci_remarks',
   'ci_test_no','ci_section_no','ci_cement_sks','ci_station','ci_subcontractor','ci_date_received',
   'ci_cement1','ci_cement2','ci_cement3','ci_admix1','ci_admix2','ci_admix3','ci_admix4','ci_aea',
   'ci_cement1_pct','ci_cement2_pct','ci_cement3_pct',
   'ci_admix1_oz','ci_admix2_oz','ci_admix3_oz','ci_admix4_oz','ci_aea_oz',
   'ci_water','ci_fine_agg','ci_coarse_agg','ci_fibers','ci_plant','ci_corr_factor','ci_required_fc'];
  ids.forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  document.getElementById('ci_cyl_diam').value = '4';
  document.getElementById('ci_age_7').value  = '2';
  document.getElementById('ci_age_14').value = '0';
  document.getElementById('ci_age_28').value = '2';
  document.getElementById('ci_age_56').value = '0';
  document.getElementById('custom-age-rows').innerHTML = '';
  document.getElementById('ci_set_id').value = '';  // reset so next open gets fresh auto-id
  toggleConcreteCustomMix(false);
  initConcreteIntakeForm();
}

async function submitConcreteIntake() {
  const gv = id => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
  const gn = id => { const v = parseFloat(document.getElementById(id)?.value); return isNaN(v) ? null : v; };

  const offlineCreate = typeof labtrakSampleCreateIsOffline === 'function' && labtrakSampleCreateIsOffline();
  const Offline = typeof labtrakOfflineApi === 'function' ? labtrakOfflineApi() : null;
  const setIdField = document.getElementById('ci_set_id');
  const typedSetNo = gv('ci_set_id');
  let setId;
  if (offlineCreate) {
    setId = Offline && Offline.newId ? Offline.newId() : ('OFFLINE_' + Date.now());
  } else {
    if (setIdField && !setIdField.value.trim()) {
      setIdField.value = nextConcreteId(loadConcreteSets());
    }
    setId = gv('ci_set_id');
  }
  const castDate = gv('ci_cast_date');
  if (!castDate) { showToast('Cast date is required', 'error'); return; }
  const requiredFc = gn('ci_required_fc');
  if (!requiredFc) { showToast("Required f'c is required", 'error'); return; }
  const diam = parseFloat(gv('ci_cyl_diam'));

  // Build age → count map from standard selects + custom rows
  const ageCounts = {};
  [7,14,28,56].forEach(age => {
    const el = document.getElementById('ci_age_' + age);
    const n  = el ? parseInt(el.value)||0 : 0;
    if (n > 0) ageCounts[age] = (ageCounts[age]||0) + n;
  });
  document.querySelectorAll('.custom-age-row').forEach(row => {
    const ageIn = row.querySelector('.cust-age-days');
    const cntIn = row.querySelector('.cust-age-count');
    const age   = parseInt(ageIn?.value);
    const n     = parseInt(cntIn?.value)||0;
    if (age > 0 && n > 0) ageCounts[age] = (ageCounts[age]||0) + n;
  });
  // Sort ages ascending
  const sortedAges = Object.keys(ageCounts).map(Number).sort((a,b)=>a-b);
  const cylinders = [];
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let idx = 0;
  sortedAges.forEach(age => {
    for (let i = 0; i < ageCounts[age]; i++) {
      cylinders.push({
        cylId: setId + '-' + letters[idx++],
        breakAge: age,
        dueDate: addDays(castDate, age),
        status: 'pending',
        load: null, strength: null, fracture: null, techBreak: null, brokenDate: null, actualDiam: null
      });
    }
  });
  if (cylinders.length === 0) { showToast('Add at least one cylinder', 'error'); return; }

  const pickedMix = mixDesigns().find(d => d.id === gv('ci_mix_pick') && d.status === 'approved') || {};
  const newSet = {
    id: setId,
    setNo: offlineCreate ? typedSetNo : '',
    testNo: gv('ci_test_no'),
    gps_coordinates: gv('ci_gps'),
    contract: gv('ci_contract'),
    faProject: gv('ci_fa_project'),
    contractor: gv('ci_contractor'),
    subcontractor: gv('ci_subcontractor'),
    supplier: gv('ci_supplier'),
    mixDesign: gv('ci_mix_design'),
    mixDesignId: pickedMix.id || '',
    ownerId: pickedMix.ownerId || '',
    pourLocation: gv('ci_pour_location'),
    castDate,
    castTime: gv('ci_cast_time'),
    dateReceived: gv('ci_date_received'),
    truckNo: gv('ci_truck_no'),
    ticketNo: gv('ci_ticket_no'),
    sampledBy: gv('ci_sampled_by'),
    techNo: gv('ci_tech_no'),
    sectionNo: gv('ci_section_no'),
    concreteClass: gv('ci_class'),
    county: gv('ci_county'),
    cementSks: gv('ci_cement_sks'),
    station: gv('ci_station'),
    precast: gv('ci_precast'),
    plant: gv('ci_plant'),
    corrFactor: gv('ci_corr_factor'),
    materials: {
      cement1: gv('ci_cement1'), cement1Pct: gn('ci_cement1_pct'),
      cement2: gv('ci_cement2'), cement2Pct: gn('ci_cement2_pct'),
      cement3: gv('ci_cement3'), cement3Pct: gn('ci_cement3_pct'),
      admix1: gv('ci_admix1'), admix1Oz: gn('ci_admix1_oz'),
      admix2: gv('ci_admix2'), admix2Oz: gn('ci_admix2_oz'),
      admix3: gv('ci_admix3'), admix3Oz: gn('ci_admix3_oz'),
      admix4: gv('ci_admix4'), admix4Oz: gn('ci_admix4_oz'),
      aea: gv('ci_aea'), aeaOz: gn('ci_aea_oz'),
      water: gv('ci_water'),
      fineAgg: gv('ci_fine_agg'),
      coarseAgg: gv('ci_coarse_agg'),
      fibers: gv('ci_fibers'),
    },
    fresh: {
      slump: gn('ci_slump'), air: gn('ci_air'),
      unitWeight: gn('ci_unit_wt'), concTemp: gn('ci_conc_temp'), ambTemp: gn('ci_amb_temp')
    },
    cylDiam: diam, requiredFc,
    remarks: gv('ci_remarks'),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    cylinders,
    ticketId: (window.LabTrakTickets && window.LabTrakTickets.pendingTicketId && window.LabTrakTickets.pendingTicketId(gv('ci_ticket_no'))) || ''
  };
  if (typeof R18Methods !== 'undefined' && R18Methods.detectTests) {
    newSet.r18_tests = R18Methods.detectTests(newSet);
  }

  if (offlineCreate) {
    if (!typedSetNo) delete newSet.setNo;
    queueConcreteDraft(newSet);
    if (typeof renderLabtrakOfflineDrafts === 'function') renderLabtrakOfflineDrafts();
    showToast(typedSetNo
      ? ('Saved on this device as ' + typedSetNo + '. Other devices see it after a successful push.')
      : 'Saved on this device. Other devices see it after a successful push.', 'info');
    clearConcreteIntakeForm();
    if (typeof scrollActiveViewTop === 'function') scrollActiveViewTop();
    return;
  }

  const sets = loadConcreteSets();
  sets.unshift(newSet);
  saveConcreteSets(sets);
  const saved = await syncConcreteSetToCloud(newSet);
  if (saved.ok) {
    showToast(`Set ${concreteSetLabel(newSet)} saved — ${cylinders.length} cylinders logged`, 'success');
  } else if (labtrakIsNetworkWriteError(saved.error) || !labtrakWriteIsOnline()) {
    saveConcreteSets(sets.filter(s => s.id !== newSet.id));
    if (typeof unqueueConcreteUpsert === 'function') unqueueConcreteUpsert(newSet.id);
    const uuid = Offline && Offline.newId ? Offline.newId() : ('OFFLINE_' + Date.now());
    const originalId = newSet.id;
    const draftSet = typeof retargetConcreteSetId === 'function' ? retargetConcreteSetId(newSet, uuid) : Object.assign({}, newSet, { id: uuid });
    if (!draftSet.setNo && originalId && String(originalId).indexOf('CON-') === 0) draftSet.setNo = originalId;
    queueConcreteDraft(draftSet);
    if (typeof renderLabtrakOfflineDrafts === 'function') renderLabtrakOfflineDrafts();
    showToast(draftSet.setNo
      ? ('Saved on this device as ' + draftSet.setNo + '. Other devices see it after a successful push.')
      : 'Saved on this device. Other devices see it after a successful push.', 'info');
    clearConcreteIntakeForm();
    if (typeof scrollActiveViewTop === 'function') scrollActiveViewTop();
    return;
  } else {
    showToast(concreteSyncFailureText(saved.error).replace('Saved on this computer', `Set ${concreteSetLabel(newSet)} saved on this computer`), saved.error ? 'error' : 'info');
  }
  clearConcreteIntakeForm();
  switchConcreteTab('log');
  if (typeof concreteGuideAdvanceTo === 'function') concreteGuideAdvanceTo('log');
}

// ══════════════════════════════════════════════════════════════
// CYLINDER LOG
// ══════════════════════════════════════════════════════════════
let concreteBreakFilter = 'all';
let _activeConcreteSetId = null;
let _activeConcreteBreakGroup = null;
let _activeConcreteReportId = null;

function setConcreteLogFilter(status) {
  concreteLogFilter = status || 'all';
  document.querySelectorAll('#clog-chips button').forEach(btn => {
    btn.classList.toggle('on', btn.dataset.status === concreteLogFilter);
  });
  renderConcreteLog();
}

function setConcreteBreakFilter(filter) {
  concreteBreakFilter = filter || 'all';
  document.querySelectorAll('#cbreak-chips button').forEach(btn => {
    btn.classList.toggle('on', btn.dataset.filter === concreteBreakFilter);
  });
  renderBreakQueue();
}

function concJs(value) {
  return String(value == null ? '' : value).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function concreteShortCylId(set, cyl) {
  const full = String(concreteCylLabel(set, cyl) || cyl?.cylId || '').trim();
  const prefix = String(concreteSetLabel(set) || set?.id || '').trim() + '-';
  if (prefix.length > 1 && full.startsWith(prefix)) return full.slice(prefix.length);
  const rawPrefix = String(set?.id || '').trim() + '-';
  if (rawPrefix.length > 1 && full.startsWith(rawPrefix)) return full.slice(rawPrefix.length);
  return full || 'cyl';
}

function concreteDueLabel(status) {
  if (status.cls === 'overdue') return 'Overdue';
  if (status.cls === 'due-today') return 'Due today';
  return status.label;
}

function groupPendingBreaks(sets) {
  const map = new Map();
  (sets || []).forEach(s => {
    (s.cylinders || []).forEach(c => {
      if (c.status !== 'pending' || !c.dueDate) return;
      const key = s.id + '::' + String(c.breakAge);
      if (!map.has(key)) {
        map.set(key, { key, set: s, breakAge: c.breakAge, dueDate: c.dueDate, st: cylDueStatus(c.dueDate), cyls: [] });
      }
      const g = map.get(key);
      g.cyls.push(c);
      if (String(c.dueDate) < String(g.dueDate)) {
        g.dueDate = c.dueDate;
        g.st = cylDueStatus(c.dueDate);
      }
    });
  });
  return [...map.values()].sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)));
}

function concreteBreakGroupRow(group) {
  const st = group.st || cylDueStatus(group.dueDate);
  const count = group.cyls.length;
  const cylCodes = group.cyls.map(c => concreteShortCylId(group.set, c)).join(', ');
  const firstCyl = group.cyls[0];
  const selCls = _activeConcreteBreakGroup === group.key ? ' selected' : '';
  return '<button type="button" class="mix-row' + selCls + '" data-break-group="' + mixEsc(group.key) + '" onclick="openBreakFor(\'' + concJs(group.set.id) + '\',\'' + concJs(firstCyl.cylId) + '\')">' +
    '<div class="mix-row-main">' +
      '<div class="mix-row-name">' + mixEsc(concreteSetLabel(group.set)) + ' · ' + mixEsc(group.breakAge) + '-day <span class="mix-row-badge">' + count + (count === 1 ? ' cylinder' : ' cylinders') + '</span></div>' +
      '<div class="mix-row-sub">' + mixEsc(group.set.pourLocation || group.set.contract || 'No location') + '</div>' +
      '<div class="mix-row-products">Due ' + mixEsc(formatDate(group.dueDate)) + (cylCodes ? (' · Cyl ' + mixEsc(cylCodes)) : '') + '</div>' +
    '</div>' +
    '<span class="mix-pill ' + mixEsc(st.cls) + '">' + mixEsc(concreteDueLabel(st)) + '</span>' +
    '<span class="mix-chevron" aria-hidden="true">›</span>' +
  '</button>';
}

function concreteBreakRow(item) {
  const st = cylDueStatus(item.dueDate);
  return '<button type="button" class="mix-row" onclick="openBreakFor(\'' + concJs(item.set.id) + '\',\'' + concJs(item.cylId) + '\')">' +
    '<div class="mix-row-main">' +
      '<div class="mix-row-name">' + mixEsc(concreteSetLabel(item.set)) + ' · ' + mixEsc(item.breakAge) + '-day</div>' +
      '<div class="mix-row-sub">' + mixEsc(item.set.pourLocation || 'No location') + '</div>' +
      '<div class="mix-row-products">Due ' + mixEsc(formatDate(item.dueDate)) + '</div>' +
    '</div>' +
    '<span class="mix-pill ' + mixEsc(st.cls) + '">' + mixEsc(concreteDueLabel(st)) + '</span>' +
    '<span class="mix-chevron" aria-hidden="true">›</span>' +
  '</button>';
}

function renderBreakCylPills(set, activeCyl) {
  const wrap = document.getElementById('cb-cyl-pills');
  if (!wrap) return;
  if (!set || !activeCyl) { wrap.style.display = 'none'; wrap.innerHTML = ''; return; }
  const sameAge = (set.cylinders || []).filter(c => String(c.breakAge) === String(activeCyl.breakAge));
  if (sameAge.length <= 1) { wrap.style.display = 'none'; wrap.innerHTML = ''; return; }
  wrap.style.display = 'flex';
  wrap.innerHTML = '<span class="cb-cyl-pills-lbl">' + mixEsc(activeCyl.breakAge) + '-day cylinders:</span>' +
    sameAge.map(c => {
      const code = concreteShortCylId(set, c);
      if (c.status === 'broken') {
        return '<span class="cb-cyl-pill done">Cyl ' + mixEsc(code) + ' ✓ ' + (c.strength ? (c.strength.toLocaleString() + ' psi') : 'Broken') + '</span>';
      }
      const on = c.cylId === activeCyl.cylId ? ' on' : '';
      return '<button type="button" class="cb-cyl-pill' + on + '" onclick="selectBreakCylPill(\'' + concJs(set.id) + '\',\'' + concJs(c.cylId) + '\')">Cyl ' + mixEsc(code) + '</button>';
    }).join('');
}

function selectBreakCylPill(setId, cylId) {
  const cylSel = document.getElementById('cb_cyl_select');
  if (cylSel) cylSel.value = cylId;
  populateBreakCylInfo();
}

function closeConcreteSet() {
  _activeConcreteSetId = null;
  document.querySelectorAll('#clog-body .mix-row.selected').forEach(el => el.classList.remove('selected'));
  const sheet = document.getElementById('concreteSetSheet');
  if (!sheet) return;
  sheet.classList.remove('open');
  sheet.innerHTML = '';
}

function closeBreakSheet() {
  _activeConcreteBreakGroup = null;
  document.querySelectorAll('#break-queue .mix-row.selected').forEach(el => el.classList.remove('selected'));
  document.getElementById('breakSheet')?.classList.remove('open');
}

function closeReportSheet() {
  _activeConcreteReportId = null;
  document.querySelectorAll('#crpt-list .mix-row.selected').forEach(el => el.classList.remove('selected'));
  document.getElementById('reportSheet')?.classList.remove('open');
}

function openBreakFor(setId, cylId) {
  if (activeConcSubTab !== 'break') switchConcreteTab('break');
  const sel = document.getElementById('cb_set_select');
  if (sel) sel.value = setId;
  populateBreakCylSelect();
  const set = loadConcreteSets().find(s => s.id === setId);
  let targetCyl = cylId ? (set?.cylinders || []).find(c => c.cylId === cylId) : null;
  if (!targetCyl && set) targetCyl = (set.cylinders || []).find(c => c.status === 'pending') || null;
  if (targetCyl) {
    const cyl = document.getElementById('cb_cyl_select');
    if (cyl) cyl.value = targetCyl.cylId;
    _activeConcreteBreakGroup = setId + '::' + String(targetCyl.breakAge);
    populateBreakCylInfo();
  }
  document.querySelectorAll('#break-queue .mix-row').forEach(el => {
    el.classList.toggle('selected', el.dataset.breakGroup === _activeConcreteBreakGroup);
  });
  const sheet = document.getElementById('breakSheet');
  if (sheet) { sheet.classList.add('open'); sheet.scrollTop = 0; }
}

function openConcreteReport(id) {
  if (activeConcSubTab !== 'report') switchConcreteTab('report');
  _activeConcreteReportId = id;
  document.querySelectorAll('#crpt-list .mix-row').forEach(el => {
    el.classList.toggle('selected', el.dataset.setId === id);
  });
  const sel = document.getElementById('crpt-set-select');
  if (sel) sel.value = id;
  renderBothConcreteReports(id);
  const sheet = document.getElementById('reportSheet');
  if (sheet) { sheet.classList.add('open'); sheet.scrollTop = 0; }
}

function openConcreteSet(id) {
  const set = loadConcreteSets().find(s => s.id === id);
  const sheet = document.getElementById('concreteSetSheet');
  if (!set || !sheet) return;
  _activeConcreteSetId = id;
  document.querySelectorAll('#clog-body .mix-row').forEach(el => {
    el.classList.toggle('selected', el.dataset.setId === id);
  });
  const fresh = [
    set.fresh && set.fresh.slump != null ? (set.fresh.slump + '" slump') : '',
    set.fresh && set.fresh.air != null ? (set.fresh.air + '% air') : '',
    set.fresh && set.fresh.unitWeight != null ? (set.fresh.unitWeight + ' pcf') : '',
    set.fresh && set.fresh.concTemp != null ? (set.fresh.concTemp + '°F') : ''
  ].filter(Boolean).join(' · ');
  const rows = [
    ['Location', set.pourLocation],
    ['Contract', set.contract],
    ['Contractor', set.contractor],
    ['Supplier', set.supplier],
    ['Mix', set.mixDesign],
    ['Cast', set.castDate ? formatDate(set.castDate) : ''],
    ['Fresh', fresh]
  ].filter(([, value]) => value != null && String(value).trim() !== '');
  const cyls = (set.cylinders || []).map(c => {
    const shortId = concreteShortCylId(set, c);
    if (c.status === 'broken') {
      return '<div class="mix-detail-row"><span>' + mixEsc(c.breakAge + '-day · Cyl ' + shortId) + '</span><strong>' +
        mixEsc(c.strength ? (c.strength.toLocaleString() + ' psi') : 'Broken') + '</strong></div>';
    }
    return '<button type="button" class="mix-row" onclick="openBreakFor(\'' + concJs(set.id) + '\',\'' + concJs(c.cylId) + '\')">' +
      '<div class="mix-row-main"><div class="mix-row-name">' + mixEsc(c.breakAge + '-day · Cyl ' + shortId) + '</div>' +
      '<div class="mix-row-sub">Due ' + mixEsc(formatDate(c.dueDate)) + '</div></div>' +
      '<span class="mix-pill ' + mixEsc(cylDueStatus(c.dueDate).cls) + '">' + mixEsc(concreteDueLabel(cylDueStatus(c.dueDate))) + '</span>' +
      '<span class="mix-chevron" aria-hidden="true">›</span></button>';
  }).join('');
  sheet.innerHTML = '<div class="mix-sheet-inner">' +
    '<button type="button" class="mix-sheet-back" onclick="closeConcreteSet()">‹ Cylinder log</button>' +
    '<h2 class="mix-detail-title">' + mixEsc(concreteSetLabel(set)) + '</h2>' +
    rows.map(([label, value]) => '<div class="mix-detail-row"><span>' + mixEsc(label) + '</span><strong>' + mixEsc(value) + '</strong></div>').join('') +
    '<div style="margin-top:16px;">' + cyls + '</div>' +
    '<div class="mix-detail-actions">' +
      '<button class="btn btn-primary" type="button" onclick="openConcreteReport(\'' + concJs(set.id) + '\')">Open report</button>' +
      '<button class="btn btn-danger-ghost" type="button" onclick="deleteConcreteSet(\'' + concJs(set.id) + '\')">Remove set</button>' +
    '</div></div>';
  sheet.classList.add('open');
  sheet.scrollTop = 0;
}

function renderConcreteLog() {
  const sets = loadConcreteSets();
  const search = (document.getElementById('clog-search')?.value || '').toLowerCase();
  const filter = concreteLogFilter || 'all';
  document.querySelectorAll('#clog-chips button').forEach(btn => {
    btn.classList.toggle('on', btn.dataset.status === filter);
  });

  const filtered = sets.filter(s => {
    const hay = [s.id, s.setNo, s.contract, s.pourLocation, s.contractor, s.supplier, s.mixDesign, s.testNo].join(' ').toLowerCase();
    const matchSearch = !search || search.trim().split(/\s+/).every(part => hay.includes(part));
    const pending = (s.cylinders || []).some(c => c.status === 'pending');
    const matchFilter = filter === 'all' || (filter === 'active' && pending) || (filter === 'complete' && !pending);
    return matchSearch && matchFilter;
  });

  const statsEl = document.getElementById('clog-stats');
  if (statsEl) {
    if (!sets.length) statsEl.textContent = 'None yet';
    else if (filtered.length === sets.length && filter === 'all' && !search.trim()) statsEl.textContent = sets.length + (sets.length === 1 ? ' set' : ' sets');
    else statsEl.textContent = filtered.length + ' of ' + sets.length;
  }

  const body = document.getElementById('clog-body');
  if (!body) return;
  if (!sets.length) {
    body.innerHTML = '<div class="mix-empty">No sets yet. Tap + to log a pour.</div>';
    return;
  }
  if (!filtered.length) {
    body.innerHTML = '<div class="mix-empty">Nothing matches that search.</div>';
    return;
  }

  body.innerHTML = filtered.map(s => {
    const pending = (s.cylinders || []).filter(c => c.status === 'pending').length;
    const broken = (s.cylinders || []).filter(c => c.status === 'broken').length;
    const overdue = (s.cylinders || []).filter(c => c.status === 'pending' && cylDueStatus(c.dueDate).cls === 'overdue').length;
    const meta = [s.contractor, s.mixDesign, s.castDate ? ('Cast ' + formatDate(s.castDate)) : ''].filter(Boolean).join(' · ');
    const products = [pending ? (pending + ' waiting') : '', broken ? (broken + ' broken') : '', overdue ? (overdue + ' overdue') : ''].filter(Boolean).join(' · ');
    const pill = overdue ? 'overdue' : (pending ? 'upcoming' : 'approved');
    const pillText = overdue ? 'Overdue' : (pending ? 'Active' : 'Complete');
    const selCls = _activeConcreteSetId === s.id ? ' selected' : '';
    return '<button type="button" class="mix-row' + selCls + '" data-set-id="' + mixEsc(s.id) + '" onclick="openConcreteSet(\'' + concJs(s.id) + '\')">' +
      '<div class="mix-row-main">' +
        '<div class="mix-row-name">' + mixEsc(concreteSetLabel(s)) + '</div>' +
        '<div class="mix-row-sub">' + mixEsc(s.pourLocation || s.contract || 'No location') + '</div>' +
        (meta || products ? '<div class="mix-row-products">' + mixEsc([meta, products].filter(Boolean).join(' · ')) + '</div>' : '') +
      '</div>' +
      '<span class="mix-pill ' + pill + '">' + pillText + '</span>' +
      '<span class="mix-chevron" aria-hidden="true">›</span>' +
    '</button>';
  }).join('');
}

function deleteConcreteSet(id) {
  const doomed = loadConcreteSets().find(s => s.id === id);
  const label = doomed ? concreteSetLabel(doomed) : id;
  if (!confirm('Delete set ' + label + '? This cannot be undone.')) return;
  const sets = loadConcreteSets().filter(s => s.id !== id);
  saveConcreteSets(sets);
  deleteConcreteSetFromCloud(id);
  closeConcreteSet();
  renderConcreteLog();
  showToast('Set ' + label + ' deleted', 'success');
}

function renderBreakSchedule() {
  renderBreakQueue();
}

function renderBreakQueue() {
  const sets = loadConcreteSets();
  const pending = [];
  sets.forEach(s => { (s.cylinders || []).forEach(c => { if (c.status === 'pending') pending.push({ ...c, set: s }); }); });

  const overdue = pending.filter(c => cylDueStatus(c.dueDate).cls === 'overdue').length;
  const dueToday = pending.filter(c => cylDueStatus(c.dueDate).cls === 'due-today').length;
  const upcoming = pending.filter(c => cylDueStatus(c.dueDate).cls === 'upcoming').length;

  const filter = concreteBreakFilter || 'all';
  const sumEl = document.getElementById('csched-summary');
  if (sumEl) sumEl.innerHTML =
    '<button type="button" class="concrete-stat overdue' + (filter === 'overdue' ? ' active' : '') + '" onclick="setConcreteBreakFilter(\'' + (filter === 'overdue' ? 'all' : 'overdue') + '\')"><b>' + overdue + '</b><span>Overdue</span></button>' +
    '<button type="button" class="concrete-stat today' + (filter === 'due-today' ? ' active' : '') + '" onclick="setConcreteBreakFilter(\'' + (filter === 'due-today' ? 'all' : 'due-today') + '\')"><b>' + dueToday + '</b><span>Today</span></button>' +
    '<button type="button" class="concrete-stat soon' + (filter === 'upcoming' ? ' active' : '') + '" onclick="setConcreteBreakFilter(\'' + (filter === 'upcoming' ? 'all' : 'upcoming') + '\')"><b>' + upcoming + '</b><span>Upcoming</span></button>';

  document.querySelectorAll('#cbreak-chips button').forEach(btn => {
    btn.classList.toggle('on', btn.dataset.filter === filter);
  });

  const body = document.getElementById('break-queue');
  if (!body) return;
  const groups = groupPendingBreaks(sets);
  if (!groups.length) {
    body.innerHTML = '<div class="mix-empty">No cylinders waiting. New pours show up here after intake.</div>';
    return;
  }
  const filtered = filter === 'all' ? groups : groups.filter(g => (g.st && g.st.cls) === filter);
  if (!filtered.length) {
    body.innerHTML = '<div class="mix-empty">No breaks in this filter.</div>';
    return;
  }
  body.innerHTML = filtered.map(concreteBreakGroupRow).join('');
}

// ══════════════════════════════════════════════════════════════
// BREAK ENTRY
// ══════════════════════════════════════════════════════════════
function populateBreakSetSelect() {
  const sets = loadConcreteSets();
  const sel = document.getElementById('cb_set_select');
  if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = '<option value="">— Choose Set —</option>' +
    sets.filter(s => s.cylinders.some(c => c.status === 'pending'))
        .map(s => `<option value="${s.id}" ${s.id === cur ? 'selected' : ''}>${concreteSetLabel(s)} — ${s.pourLocation || s.contract || 'Unlabeled'}</option>`).join('');
  if (cur) populateBreakCylSelect();
  renderBreakQueue();
}

function populateBreakCylSelect() {
  const setId = document.getElementById('cb_set_select')?.value;
  const sel   = document.getElementById('cb_cyl_select');
  if (!sel) return;
  sel.innerHTML = '<option value="">— Choose Cylinder —</option>';
  if (!setId) return;
  const set = loadConcreteSets().find(s => s.id === setId);
  if (!set) return;
  const pending = set.cylinders.filter(c => c.status === 'pending');
  sel.innerHTML += pending.map(c => {
    const st = cylDueStatus(c.dueDate);
    return `<option value="${c.cylId}">${concreteCylLabel(set, c)} — ${c.breakAge}-day — Due ${formatDate(c.dueDate)} (${st.label})</option>`;
  }).join('');
  document.getElementById('cb-info-banner').style.display = 'none';
  document.getElementById('cb-result-preview').style.display = 'none';
  document.getElementById('cb_actual_diam').value = set.cylDiam;
  document.getElementById('cb_break_date').value = labtrakTodayISO();
}

function populateBreakCylInfo() {
  const setId = document.getElementById('cb_set_select')?.value;
  const cylId = document.getElementById('cb_cyl_select')?.value;
  const banner = document.getElementById('cb-info-banner');
  if (!setId || !cylId) { banner.style.display = 'none'; return; }
  const set = loadConcreteSets().find(s => s.id === setId);
  if (!set) return;
  const cyl = set.cylinders.find(c => c.cylId === cylId);
  if (!cyl) return;
  banner.style.display = 'grid';
  document.getElementById('cb_info_set').textContent  = concreteSetLabel(set);
  document.getElementById('cb_info_age').textContent  = cyl.breakAge + '-day';
  document.getElementById('cb_info_due').textContent  = formatDate(cyl.dueDate);
  document.getElementById('cb_info_loc').textContent  = set.pourLocation || '—';
  document.getElementById('cb_info_fc').textContent   = set.requiredFc ? set.requiredFc.toLocaleString() + ' psi' : '—';
  document.getElementById('cb_info_diam').textContent = set.cylDiam + '"';
  document.getElementById('cb_actual_diam').value = set.cylDiam;
  renderBreakCylPills(set, cyl);
  calcBreakStrength();
}

function calcBreakStrength() {
  const load = parseFloat(document.getElementById('cb_load')?.value);
  const diam = parseFloat(document.getElementById('cb_actual_diam')?.value);
  const strEl = document.getElementById('cb_strength');
  const preview = document.getElementById('cb-result-preview');
  if (!strEl) return;
  if (isNaN(load) || isNaN(diam) || diam <= 0) { strEl.value = ''; preview.style.display = 'none'; return; }
  const strength = Math.round(load / cylArea(diam));
  const mpa = (strength * 0.00689476).toFixed(1);
  strEl.value = strength.toLocaleString() + ' psi  (' + mpa + ' MPa)';
  const setId = document.getElementById('cb_set_select')?.value;
  const set = setId ? loadConcreteSets().find(s => s.id === setId) : null;
  if (set && set.requiredFc) {
    const pct = (strength / set.requiredFc * 100).toFixed(1);
    const pass = strength >= set.requiredFc;
    preview.style.display = 'block';
    preview.style.background = pass ? 'rgba(46,125,82,0.12)' : 'rgba(168,48,48,0.12)';
    preview.style.border = `1px solid ${pass ? 'var(--green2)' : 'var(--red2)'}`;
    document.getElementById('cb-result-label').textContent = pass ? '✓ PASS' : '✗ FAIL';
    document.getElementById('cb-result-label').style.color = pass ? 'var(--green2)' : 'var(--red2)';
    document.getElementById('cb-result-sub').textContent = `${strength.toLocaleString()} psi vs ${set.requiredFc.toLocaleString()} psi required (${pct}% of f'c) · ${mpa} MPa`;
  }
}

async function submitBreakEntry() {
  const setId = document.getElementById('cb_set_select')?.value;
  const cylId = document.getElementById('cb_cyl_select')?.value;
  const load  = parseFloat(document.getElementById('cb_load')?.value);
  const diam  = parseFloat(document.getElementById('cb_actual_diam')?.value);
  const techBreak = document.getElementById('cb_tech')?.value?.trim();
  const breakDate = document.getElementById('cb_break_date')?.value;

  if (!setId || !cylId)           { showToast('Select a set and cylinder', 'error'); return; }
  if (isNaN(load) || load <= 0)   { showToast('Enter load applied (lbf)', 'error'); return; }
  if (isNaN(diam) || diam <= 0)   { showToast('Enter cylinder diameter', 'error'); return; }
  if (!concreteSelectedFracture)  { showToast('Select a fracture pattern', 'error'); return; }
  if (!breakDate)                  { showToast('Enter break date', 'error'); return; }

  const strength = Math.round(load / cylArea(diam));
  const mpa = parseFloat((strength * 0.00689476).toFixed(1));
  const sets = loadConcreteSets();
  const set  = sets.find(s => s.id === setId);
  if (!set) { showToast('Set not found', 'error'); return; }
  const cyl = set.cylinders.find(c => c.cylId === cylId);
  if (!cyl) { showToast('Cylinder not found', 'error'); return; }

  cyl.status     = 'broken';
  cyl.load       = load;
  cyl.strength   = strength;
  cyl.mpa        = mpa;
  cyl.actualDiam = diam;
  cyl.area       = parseFloat(cylArea(diam).toFixed(2));
  cyl.fracture   = concreteSelectedFracture;
  cyl.techBreak  = techBreak;
  cyl.brokenDate = breakDate;
  set.updatedAt = new Date().toISOString();
  if (typeof R18Methods !== 'undefined' && R18Methods.detectTests) {
    set.r18_tests = R18Methods.detectTests(set);
  }

  saveConcreteSets(sets);
  const saved = await syncConcreteSetToCloud(set);
  const pass = strength >= set.requiredFc;
  const result = `${cylId}: ${strength.toLocaleString()} psi — ${pass ? 'PASS' : 'FAIL'}`;
  if (saved.ok) {
    showToast(result, pass ? 'success' : 'error');
  } else {
    showToast(result + '. ' + concreteSyncFailureText(saved.error), saved.error ? 'error' : 'info');
  }
  clearBreakForm();
  populateBreakSetSelect();
  if (typeof concreteGuideAdvanceTo === 'function') concreteGuideAdvanceTo('report');
}

function clearBreakForm() {
  ['cb_load','cb_strength','cb_tech'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  document.getElementById('cb_break_date').value = labtrakTodayISO();
  document.getElementById('cb-info-banner').style.display = 'none';
  document.getElementById('cb-result-preview').style.display = 'none';
  concreteSelectedFracture = null;
  document.querySelectorAll('.fracture-card').forEach(c => c.classList.remove('selected'));
  const lbl = document.getElementById('fractureSelectedLabel');
  if (lbl) lbl.textContent = 'No fracture type selected';
}

// ══════════════════════════════════════════════════════════════
// REPORT — populate selector
// ══════════════════════════════════════════════════════════════
function populateReportSetSelect() {
  const sets = loadConcreteSets();
  const sel = document.getElementById('crpt-set-select');
  if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = '<option value="">— Select a Set to Report —</option>' +
    sets.map(s => `<option value="${s.id}" ${s.id === cur ? 'selected' : ''}>${concreteSetLabel(s)}${s.testNo ? ' · ' + s.testNo : ''} — ${s.pourLocation || s.contract || 'Unlabeled'} — Cast ${formatDateShort(s.castDate)}</option>`).join('');
  if (cur) renderBothConcreteReports(cur);
  renderConcreteReportList();
}

function renderConcreteReportList() {
  const list = document.getElementById('crpt-list');
  if (!list) return;
  const query = (document.getElementById('crpt-search')?.value || '').trim().toLowerCase();
  const sets = loadConcreteSets().filter(s => {
    if (!query) return true;
    const hay = [s.id, s.setNo, s.testNo, s.contract, s.pourLocation, s.contractor, s.mixDesign].join(' ').toLowerCase();
    return query.split(/\s+/).every(part => hay.includes(part));
  });
  if (!loadConcreteSets().length) {
    list.innerHTML = '<div class="mix-empty">No sets yet. Log a pour on Intake first.</div>';
    return;
  }
  if (!sets.length) {
    list.innerHTML = '<div class="mix-empty">Nothing matches that search.</div>';
    return;
  }
  list.innerHTML = sets.map(s => {
    const meta = [s.pourLocation || s.contract || 'No location', s.castDate ? ('Cast ' + formatDate(s.castDate)) : ''].filter(Boolean).join(' · ');
    const selCls = _activeConcreteReportId === s.id ? ' selected' : '';
    return '<button type="button" class="mix-row' + selCls + '" data-set-id="' + mixEsc(s.id) + '" onclick="openConcreteReport(\'' + concJs(s.id) + '\')">' +
      '<div class="mix-row-main">' +
        '<div class="mix-row-name">' + mixEsc(concreteSetLabel(s)) + '</div>' +
        '<div class="mix-row-sub">' + mixEsc(meta) + '</div>' +
      '</div>' +
      '<span class="mix-chevron" aria-hidden="true">›</span>' +
    '</button>';
  }).join('');
}
async function printConcreteReports() {
  const setId = document.getElementById('crpt-set-select') && document.getElementById('crpt-set-select').value;
  if (!setId) { showToast('Select a set first to generate the report', 'error'); return; }
  const set = loadConcreteSets().find(function(s){ return s.id === setId; });
  if (!set) { showToast('Set not found', 'error'); return; }
  if (typeof r18_prepareCompliance === 'function') {
    try { await r18_prepareCompliance(); } catch (e) {}
  }

  const pw = window.open('', '_blank', 'width=960,height=800,scrollbars=yes');
  if (!pw) { showToast('Pop-up blocked — allow pop-ups for this page and try again', 'error'); return; }

  // Extract all concrete report CSS from the main page stylesheet
  var styleSheets = Array.from(document.styleSheets);
  var allCss = '';
  styleSheets.forEach(function(ss) {
    try {
      Array.from(ss.cssRules||[]).forEach(function(r){ allCss += r.cssText + '\n'; });
    } catch(e) {}
  });

  // Base print overrides
  var baseCss =
    '*, *::before, *::after {' +
      '-webkit-print-color-adjust:exact !important;' +
      'print-color-adjust:exact !important;' +
      'color-adjust:exact !important;' +
      'forced-color-adjust:none !important;}' +
    'html,body{margin:0;padding:0;background:#fff;' +
      'font-family:Inter,"Segoe UI",Arial,sans-serif;font-size:9pt;color:#000;}' +
    '@page{size:letter portrait;margin:0.4in;}' +
    '.con-page-break{page-break-before:always;margin-top:0 !important;}' +
    'table{border-collapse:collapse;}' +
    'img{max-width:100%;}';

  pw.document.open();
  pw.document.write('<!DOCTYPE html><html><head><meta charset="UTF-8">');
  pw.document.write('<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap">');
  pw.document.write(('<title>' + LT_TENANT.agencyShort + ' Concrete Test Report<\/title>'));
  pw.document.write('<style>' + allCss + baseCss + '<\/style><\/head><body>');
  pw.document.write(renderDMF13(set));
  pw.document.write('<div class="con-page-break"><\/div>');
  pw.document.write(renderDMP15(set));
  pw.document.write('<scr' + 'ipt>');
  pw.document.write('window.addEventListener("load",function(){setTimeout(function(){window.print();},600);});');
  pw.document.write('window.addEventListener("afterprint",function(){window.close();});');
  pw.document.write('<\/scr' + 'ipt>');
  pw.document.write('<\/body><\/html>');
  pw.document.close();
}

async function renderBothConcreteReports(setId) {
  const out = document.getElementById('crpt-output');
  if (!setId) {
    if (out) out.innerHTML = '';
    _approvalTarget = null;
    const wrap = document.getElementById('crpt-approval');
    if (wrap) wrap.style.display = 'none';
    return;
  }
  const set = loadConcreteSets().find(s => s.id === setId);
  if (!set) {
    if (out) out.innerHTML = '<p style="color:var(--muted);font-family:var(--mono);padding:16px;">Set not found.</p>';
    return;
  }
  if (typeof r18_prepareCompliance === 'function') {
    try { await r18_prepareCompliance(); } catch (e) {}
  }
  if (out) out.innerHTML = renderDMF13(set) + renderDMP15(set);
  await maybeQueueConcreteApproval(set);
  const fresh = loadConcreteSets().find(s => s.id === set.id) || set;
  _approvalTarget = concreteApprovalSample(fresh);
  refreshReportEmailBtn(_approvalTarget);
}

// ══════════════════════════════════════════════════════════════
// SHARED BANNER (concrete reports — delegates to ddRptBanner)
// ══════════════════════════════════════════════════════════════
function conBanner(title, subtitle, rightLines) {
  const right = [subtitle, rightLines].filter(Boolean).join('<br>');
  return ddRptBanner(title, right);
}

function infoRow2(l1,v1,l2,v2) {
  return `<tr>
    <td style="font-size:8pt;color:#000;padding:2px 6px;white-space:nowrap;width:130px;">${l1}</td>
    <td style="font-size:8.5pt;font-weight:700;font-family:'DM Mono',monospace;padding:2px 6px;border-bottom:1px dotted #ccc;white-space:nowrap;">${v1||''}</td>
    <td style="font-size:8pt;color:#000;padding:2px 6px;white-space:nowrap;width:130px;">${l2||''}</td>
    <td style="font-size:8.5pt;font-weight:700;font-family:'DM Mono',monospace;padding:2px 6px;border-bottom:1px dotted #ccc;white-space:nowrap;">${v2||''}</td>
  </tr>`;
}

// ══════════════════════════════════════════════════════════════
// DMF-13 — AIR AND SLUMP REPORT
// ══════════════════════════════════════════════════════════════
function renderDMF13(set) {
  const m = set.materials || {};
  const CELL_LBL = 'background:#f5f7fa;font-size:8pt;color:#444;padding:5px 10px;font-weight:600;white-space:nowrap;vertical-align:middle;border:1px solid #ddd;';
  const CELL_VAL = 'font-size:9.5pt;font-weight:700;font-family:\'DM Mono\',monospace;padding:5px 10px;border:1px solid #ddd;vertical-align:middle;';
  const CELL_LBL2 = 'background:#f5f7fa;font-size:8pt;color:#444;padding:5px 10px;font-weight:600;white-space:nowrap;border:1px solid #ddd;vertical-align:middle;';
  const CELL_VAL2 = 'font-size:9.5pt;font-weight:700;font-family:\'DM Mono\',monospace;padding:5px 10px;border:1px solid #ddd;vertical-align:middle;';

  const fieldRow4 = (l1,v1,l2,v2) =>
    `<tr><td style="${CELL_LBL}">${l1}</td><td style="${CELL_VAL}">${v1||''}</td>` +
    `<td style="${CELL_LBL2}">${l2||''}</td><td style="${CELL_VAL2}">${v2||''}</td></tr>`;

  const infoR = (l1,v1,l2,v2) => `<tr>
    <td style="font-size:8.5pt;color:#444;font-style:italic;padding:4px 8px;white-space:nowrap;width:110px;">${l1}</td>
    <td style="font-size:9.5pt;font-weight:700;font-family:'DM Mono',monospace;padding:4px 8px;border-bottom:1px dotted #ccc;">${v1||''}</td>
    <td style="font-size:8.5pt;color:#444;font-style:italic;padding:4px 8px;white-space:nowrap;width:110px;">${l2||''}</td>
    <td style="font-size:9.5pt;font-weight:700;font-family:'DM Mono',monospace;padding:4px 8px;border-bottom:1px dotted #ccc;">${v2||''}</td>
  </tr>`;

  return ddRptWrap('DMF-13', `
    ${ddRptBanner('AIR AND SLUMP REPORT', `${LT_TENANT.forms.airSlump.banner}<br><strong>Contract:</strong> ${set.contract||'—'}<br><strong>Test No.:</strong> ${set.testNo||set.id}<br><strong>Date:</strong> ${formatDateShort(set.castDate)}`)}

    <!-- Contract info + Source of Material -->
    <table style="width:100%;border-collapse:collapse;border-top:1px solid #999;">
      <tr>
        <td style="width:50%;padding:8px 14px;border-right:1px solid #ddd;vertical-align:top;">
          <table style="width:100%;border-collapse:collapse;">
            ${infoR('Contract #:', set.contract, 'County:', set.county)}
            ${infoR('F.A. Project:', set.faProject, 'Ticket #:', set.ticketNo)}
            ${infoR('Date:', formatDateShort(set.castDate), 'Test No.:', set.testNo||set.id)}
            ${infoR('Contractor:', set.contractor, 'Subcontractor:', set.subcontractor)}
            ${infoR('Sampled By:', set.sampledBy, '', '')}
          </table>
        </td>
        <td style="width:50%;padding:8px 14px;vertical-align:top;">
          <div class="dd-rpt-section-head" style="margin-bottom:6px;">Source of Material</div>
          <table style="width:100%;border-collapse:collapse;">
            ${infoR('Brand AEA:', m.aea||'', 'GGBFS Corr. Factor:', set.corrFactor||'')}
            ${infoR('Cement:', m.cement1||'', 'Sand:', m.fineAgg||'')}
            ${infoR('Coarse Agg:', m.coarseAgg||'', 'Plant:', set.plant||set.supplier||'')}
            ${infoR('Admix 1:', m.admix1 ? m.admix1 + (m.admix1Oz ? ' — ' + m.admix1Oz + ' oz/sk' : '') : '', 'Admix 2:', m.admix2 ? m.admix2 + (m.admix2Oz ? ' — ' + m.admix2Oz + ' oz/sk' : '') : '')}
            ${infoR('AEA Amt (oz/sk):', m.aeaOz != null ? String(m.aeaOz) : '', 'GGBFS Corr. Factor:', set.corrFactor||'')}
          </table>
        </td>
      </tr>
    </table>

    <!-- Field data -->
    <div class="dd-rpt-section" style="padding:0;">
      <div class="dd-rpt-section-head" style="margin:0;border-left:none;border-right:none;">Field Data</div>
      <table class="dd-rpt-table" style="font-size:8.5pt;">
        <tbody>
          ${fieldRow4('Time Charged', set.castTime||'', 'Slump (in.) — T 119', set.fresh.slump != null ? set.fresh.slump + '"' : '')}
          ${fieldRow4('Truck # / Load #', set.truckNo||'', '% Air — T 152', set.fresh.air != null ? set.fresh.air + '%' : '')}
          ${fieldRow4('Class &amp; Section No.', (set.concreteClass||'') + (set.sectionNo ? ' / ' + set.sectionNo : ''), 'AEA Amt. (Oz/Sk)', m.aeaOz != null ? String(m.aeaOz) : '')}
          ${fieldRow4('Concrete Temp (°F) — T 309', set.fresh.concTemp != null ? set.fresh.concTemp + '°' : '', 'Air Temp (°F)', set.fresh.ambTemp != null ? set.fresh.ambTemp + '°' : '')}
          ${fieldRow4('Unit Weight (pcf) — T 121', set.fresh.unitWeight != null ? String(set.fresh.unitWeight) : '', 'Delivery Ticket #', set.ticketNo||'')}
          ${m.admix1 ? fieldRow4('Admix 1 — ' + m.admix1 + ' (Oz/Sk)', m.admix1Oz||'', m.admix2 ? 'Admix 2 — ' + m.admix2 + ' (Oz/Sk)' : 'Admix 2 (Oz/Sk)', m.admix2Oz||'') : ''}
          <tr><td colspan="4" class="dd-rpt-lbl" style="padding:8px 10px;"><strong>Location / Station / Lane / C/L:</strong> &nbsp;${set.pourLocation||''}</td></tr>
        </tbody>
      </table>
    </div>

    <!-- Remarks -->
    <div class="dd-rpt-section">
      <div style="font-size:8.5pt;font-weight:700;margin-bottom:6px;">REMARKS / ADDITIONAL NOTES:</div>
      <div style="font-size:9pt;min-height:60px;padding:4px 0;">${set.remarks||''}</div>
    </div>

    <!-- Cylinder summary bar -->
    <div class="dd-rpt-subbar" style="justify-content:flex-start;gap:24px;">
      <span><strong>Number Cyls. Made:</strong> ${set.cylinders.length}</span>
      <span><strong>Break Request (Days):</strong> ${[...new Set(set.cylinders.map(c=>c.breakAge))].sort((a,b)=>a-b).join(' + ')}</span>
      <span><strong>Cylinder Size:</strong> ${set.cylDiam}" × ${set.cylDiam === 4 ? '8' : '12'}"</span>
    </div>

    ${r18ComplianceBlock(set.sampledBy, { report: 'concrete', record: set })}
    ${ddRptSignatures(['Sampled By', 'Contractor', 'Subcontractor', 'Job Inspector'], [set.sampledBy||'', '', '', ''])}
    ${ddRptFooter((LT_TENANT.forms.airSlump.footer + ' · Signature Acknowledges Test Results'), typeof ltThisQrHtml === 'function' ? ltThisQrHtml('concrete', set.id) : '')}
  `, { concrete: 'dmf13' });
}


// ══════════════════════════════════════════════════════════════
// DMP-15 — COMPRESSION TEST REPORT

// Inline SVG for each AASHTO T22 fracture type (for report)
function fractureSVG(type, size) {
  size = size || 36;
  var s = size, h = Math.round(s * 1.5);
  var m = Math.round, hw = m(s/2);
  var svgs = {
    // 1a — single full-height X corner to corner
    '1a': '<line x1="4" y1="4" x2="' + (s-4) + '" y2="' + (h-4) + '" stroke-width="1.2"/>' +
          '<line x1="' + (s-4) + '" y1="4" x2="4" y2="' + (h-4) + '" stroke-width="1.2"/>',
    // 1b — single X, crossing point at ~1/3 from top (off-center high)
    '1b': '<line x1="4" y1="4" x2="' + (s-4) + '" y2="' + m(h*0.62) + '" stroke-width="1.2"/>' +
          '<line x1="' + (s-4) + '" y1="4" x2="4" y2="' + m(h*0.62) + '" stroke-width="1.2"/>',
    // 2a — identical to 2b but ONE center crack instead of three
    '2a': '<path d="M' + hw + ',4 C' + m(s*0.43) + ',' + m(h*0.2) + ' ' + m(s*0.55) + ',' + m(h*0.38) + ' ' + m(s*0.47) + ',' + m(h*0.56) + ' C' + m(s*0.43) + ',' + m(h*0.72) + ' ' + hw + ',' + m(h*0.84) + ' ' + hw + ',' + (h-4) + '" stroke-width="1"/>' +
          '<line x1="4" y1="' + (h-4) + '" x2="' + hw + '" y2="' + m(h*0.72) + '" stroke-width="1.2"/>' +
          '<line x1="' + (s-4) + '" y1="' + (h-4) + '" x2="' + hw + '" y2="' + m(h*0.72) + '" stroke-width="1.2"/>',
    // 2b — cone at bottom, vertical wavy cracks full height (through bottom cap), no cone at top
    '2b': '<path d="M' + m(s*0.25) + ',4 C' + m(s*0.22) + ',' + m(h*0.25) + ' ' + m(s*0.28) + ',' + m(h*0.5) + ' ' + m(s*0.25) + ',' + (h-4) + '" stroke-width="1"/>' +
          '<path d="M' + hw + ',4 C' + hw + ',' + m(h*0.25) + ' ' + hw + ',' + m(h*0.5) + ' ' + hw + ',' + (h-4) + '" stroke-width="1"/>' +
          '<path d="M' + m(s*0.75) + ',4 C' + m(s*0.73) + ',' + m(h*0.25) + ' ' + m(s*0.77) + ',' + m(h*0.5) + ' ' + m(s*0.75) + ',' + (h-4) + '" stroke-width="1"/>' +
          '<line x1="4" y1="' + (h-4) + '" x2="' + hw + '" y2="' + m(h*0.72) + '" stroke-width="1.2"/>' +
          '<line x1="' + (s-4) + '" y1="' + (h-4) + '" x2="' + hw + '" y2="' + m(h*0.72) + '" stroke-width="1.2"/>',
    // 3 — columnar vertical cracking through both ends, no cones
    '3':  '<path d="M' + m(s*0.27) + ',4 C' + m(s*0.23) + ',' + m(h*0.2) + ' ' + m(s*0.28) + ',' + m(h*0.38) + ' ' + m(s*0.25) + ',' + m(h*0.56) + ' C' + m(s*0.22) + ',' + m(h*0.74) + ' ' + m(s*0.27) + ',' + m(h*0.87) + ' ' + m(s*0.27) + ',' + (h-4) + '" stroke-width="1"/>' +
          '<path d="M' + m(s*0.47) + ',4 C' + m(s*0.5) + ',' + m(h*0.2) + ' ' + m(s*0.45) + ',' + m(h*0.38) + ' ' + m(s*0.48) + ',' + m(h*0.56) + ' C' + m(s*0.52) + ',' + m(h*0.74) + ' ' + m(s*0.47) + ',' + m(h*0.87) + ' ' + m(s*0.48) + ',' + (h-4) + '" stroke-width="1"/>' +
          '<path d="M' + m(s*0.67) + ',4 C' + m(s*0.63) + ',' + m(h*0.2) + ' ' + m(s*0.68) + ',' + m(h*0.38) + ' ' + m(s*0.65) + ',' + m(h*0.56) + ' C' + m(s*0.68) + ',' + m(h*0.74) + ' ' + m(s*0.65) + ',' + m(h*0.87) + ' ' + m(s*0.67) + ',' + (h-4) + '" stroke-width="1"/>',
    // 4 — diagonal fracture, no cracking through ends
    '4':  '<line x1="' + (s-4) + '" y1="4" x2="4" y2="' + (h-4) + '" stroke-width="1.5"/>',
    // 5a — side fracture at top cap: notch at top-left corner
    '5a': '<line x1="4" y1="4" x2="4" y2="' + m(h*0.28) + '" stroke-width="1.2"/>' +
          '<line x1="4" y1="' + m(h*0.28) + '" x2="' + hw + '" y2="4" stroke-width="1.2"/>',
    // 5b — side fracture at bottom cap: notch at bottom-right corner
    '5b': '<line x1="' + (s-4) + '" y1="' + (h-4) + '" x2="' + (s-4) + '" y2="' + m(h*0.72) + '" stroke-width="1.2"/>' +
          '<line x1="' + (s-4) + '" y1="' + m(h*0.72) + '" x2="' + hw + '" y2="' + (h-4) + '" stroke-width="1.2"/>',
    // 6 — rectangle + two Type 5a notches at BOTH top corners meeting at center top
    '6':  '<line x1="4" y1="4" x2="4" y2="' + m(h*0.28) + '" stroke-width="1.2"/>' +
          '<line x1="4" y1="' + m(h*0.28) + '" x2="' + hw + '" y2="4" stroke-width="1.2"/>' +
          '<line x1="' + (s-4) + '" y1="4" x2="' + (s-4) + '" y2="' + m(h*0.28) + '" stroke-width="1.2"/>' +
          '<line x1="' + (s-4) + '" y1="' + m(h*0.28) + '" x2="' + hw + '" y2="4" stroke-width="1.2"/>'
  };
  var inner = svgs[String(type)] || '';
  // Type 6 uses pentagon outline, others use standard rectangle
  var outline = '<rect x="2" y="2" width="' + (s-4) + '" height="' + (h-4) + '" stroke-width="1.5"/>';
  return '<svg viewBox="0 0 ' + s + ' ' + h + '" width="' + s + '" height="' + h + '" stroke="#000" fill="none" stroke-linecap="round">' +
    outline + inner + '<\/svg>';
}
// ══════════════════════════════════════════════════════════════
function renderDMP15(set) {
  const fc  = v => v != null && v !== '' ? v : '—';
  const fcBlank = v => v != null && v !== '' ? v : '';
  const m = set.materials || {};

  // Meets follows the acceptance age. A 7-day miss stays unchecked while a
  // later age is still waiting, and a later break that meets f'c checks Meets.
  const brokenCyls = (set.cylinders || []).filter(c => c.status === 'broken');
  const strengthVerdict = concreteStrengthVerdict(set);
  const meetsFc = strengthVerdict === 'pass';
  const failsFc = strengthVerdict === 'fail';

  // dotted leader helper
  const dr = (lbl, val) => `<div class="dmp15-row"><span class="dr-lbl">${lbl}</span><span class="dr-val">${val||''}</span></div>`;
  const mr = (lbl, brand, amt) => `<div class="dmp15-matrow"><span class="dm-lbl">${lbl}</span><span class="dm-brand">${brand||''}</span><span class="dm-amt">${amt||''}</span></div>`;

  // Build 8-row cylinder table
  const cylRows = [];
  for (let i = 0; i < 8; i++) {
    const c = set.cylinders[i];
    if (c && c.status === 'broken') {
      const mpa = c.mpa || parseFloat((c.strength * 0.00689476).toFixed(1));
      const area = c.area || parseFloat(cylArea(c.actualDiam || set.cylDiam).toFixed(2));
      cylRows.push(`<tr>
        <td class="td-lbl">${i+1}</td>
        <td>${formatDateShort(c.brokenDate)}</td>
        <td>${c.breakAge}</td>
        <td>${c.load ? c.load.toLocaleString() : ''}</td>
        <td class="${c.strength >= set.requiredFc ? 'td-pass' : 'td-fail'}">${c.strength ? c.strength.toLocaleString() : ''}</td>
        <td>${mpa || ''}</td>
        <td>${(c.actualDiam || set.cylDiam) || ''}</td>
        <td>${area || ''}</td>
      </tr>`);
    } else if (c && c.status === 'pending') {
      cylRows.push(`<tr>
        <td class="td-lbl">${i+1}</td>
        <td style="color:#888;">pending</td>
        <td>${c.breakAge}</td>
        <td></td><td></td><td></td>
        <td>${set.cylDiam}</td>
        <td>${parseFloat(cylArea(set.cylDiam).toFixed(2))}</td>
      </tr>`);
    } else {
      cylRows.push(`<tr><td class="td-lbl">${i+1}</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>`);
    }
  }

  // Break type boxes for each cylinder — with inline SVG diagram
  const breakBoxes = set.cylinders.slice(0,8).map((c,i) => {
    const fShort = c.fracture ? FRACTURE_SHORT[c.fracture] || ('T'+c.fracture) : '';
    const svg    = c.fracture ? fractureSVG(c.fracture, 32) : '';
    return `<div class="dmp15-break-box" style="text-align:center;padding:2px;">
      ${svg ? `<div style="line-height:0;margin:1px 0;">${svg}</div>` : '<div style="height:48px;"></div>'}
      <div class="bb-val" style="font-size:6.5pt;font-weight:600;">${fShort}</div>
    </div>`;
  }).join('');

  // Break type text list (kept for any other uses)
  const breakTypeList = set.cylinders.filter(c=>c.fracture).map((c,i) => FRACTURE_SHORT[c.fracture]).join('&nbsp;&nbsp;&nbsp;');

  return ddRptWrap('DMP-15', `
    ${ddRptBanner('COMPRESSION TEST REPORT', `${LT_TENANT.forms.compression.banner}<br>ASTM C-143, C-39, C-1231, C-231, C-1064<br><strong>Test No.:</strong> ${set.testNo||set.id}`)}

    <div class="dmp15-info">
      <div class="di-col">
        ${dr('TEST NO.............', set.testNo||set.id)}
        ${dr('CONTRACT NO.........', set.contract)}
        ${dr('COUNTY..............', set.county)}
        ${dr('CONTRACTOR..........', set.contractor)}
        ${dr('SUBCONTRACTOR.......', set.subcontractor)}
        ${dr('CONCRETE SUPPLIER...', set.plant||set.supplier)}
        ${dr('DATE RECEIVED.......', set.dateReceived ? formatDateShort(set.dateReceived) : '')}
        ${dr('DELIVERY TICKET #...', set.ticketNo)}
        ${dr('PRECAST SECTION.....', set.precast||'No')}
      </div>
      <div class="di-col">
        ${dr('SECTION NO..........', set.sectionNo)}
        ${dr('CLASS...............', set.concreteClass)}
        ${dr('CEMENT (SKS/CY).....', set.cementSks)}
        ${dr('DATE MADE...........', formatDateShort(set.castDate))}
        ${dr('MADE BY.............', set.sampledBy)}
        ${dr('STATION.............', set.station)}
        ${dr('F.A. PROJECT........', set.faProject)}
        ${dr('MIX DESIGN / CLASS..', set.mixDesign)}
      </div>
    </div>

    <div class="dmp15-body">
      <div class="dmp15-materials">
        <div style="font-size:8pt;font-weight:700;font-family:'Roboto Condensed',sans-serif;letter-spacing:1px;margin-bottom:4px;text-decoration:underline;">MATERIALS USED:</div>
        ${mr('CEMENT.............', m.cement1, m.cement1Pct != null ? m.cement1Pct + '%' : '')}
        ${mr('CEMENT2............', m.cement2, m.cement2Pct != null ? m.cement2Pct + '%' : '')}
        ${mr('CEMENT3............', m.cement3, m.cement3Pct != null ? m.cement3Pct + '%' : '')}
        ${mr('ADMIX 1............', m.admix1, m.admix1Oz != null ? m.admix1Oz + ' OZ./SACK' : '')}
        ${mr('ADMIX 2............', m.admix2, m.admix2Oz != null ? m.admix2Oz + ' OZ./SACK' : '')}
        ${mr('ADMIX 3............', m.admix3, m.admix3Oz != null ? m.admix3Oz + ' OZ./SACK' : '')}
        ${mr('ADMIX 4............', m.admix4, m.admix4Oz != null ? m.admix4Oz + ' OZ./SACK' : '')}
        ${mr('A.E.A..............', m.aea, m.aeaOz != null ? m.aeaOz + ' OZ./SACK' : '')}
        ${mr('WATER..............', m.water, '')}
        ${mr('FINE AGG...........', m.fineAgg, '')}
        ${mr('COARSE AGG.........', m.coarseAgg, '')}
        ${mr('FIBERS.............', m.fibers, m.fibers ? 'Lbs./C.Y.' : '')}
      </div>
      <div class="dmp15-cylinf">
        <div style="font-size:8pt;font-weight:700;font-family:'Roboto Condensed',sans-serif;letter-spacing:1px;margin-bottom:4px;text-decoration:underline;">CYLINDER INFORMATION:</div>
        <div class="dmp15-matrow"><span class="dm-lbl">DENSITY: (PSF)</span><span style="border-bottom:1px solid #999;flex:1;display:inline-block;height:12px;min-width:60px;"></span></div>
        <div class="dmp15-matrow" style="margin-top:6px;"><span class="dm-lbl">DEFECTS IN ENDS:</span><span style="border-bottom:1px solid #999;flex:1;display:inline-block;height:12px;min-width:60px;"></span></div>
      </div>
    </div>

    <div class="dmp15-temps">
      <div class="dt-left">
        <div class="dt-row"><span>AIR TEMP........... ${set.fresh.ambTemp != null ? set.fresh.ambTemp : ''}</span></div>
        <div class="dt-row"><span>CONCRETE TEMP...... ${set.fresh.concTemp != null ? set.fresh.concTemp : ''}</span></div>
      </div>
      <div class="dt-right">
        <div class="dmp15-results-title" style="margin:-5px -14px 5px;padding:3px 14px;font-size:8pt;font-weight:700;font-family:'Roboto Condensed',sans-serif;letter-spacing:1px;background:#e8edf2;border-bottom:1px solid #999;">TEST RESULTS:</div>
        <div class="dt-row"><span>SLUMP............. ${set.fresh.slump != null ? set.fresh.slump + ' in.' : ''}</span></div>
        <div class="dt-row"><span>% AIR............. ${set.fresh.air != null ? set.fresh.air + '%' : ''}</span></div>
      </div>
    </div>

    <div style="padding:0 0 0 0;">
      <table class="dmp15-table dd-rpt-table">
        <thead>
          <tr>
            <th style="width:20px;">#</th>
            <th>DATE TESTED</th>
            <th>CYLINDER AGE</th>
            <th>LOAD</th>
            <th>PSI</th>
            <th>MPA</th>
            <th>DIAMETER (IN.)</th>
            <th>CROSS SECT. AREA (SQ.IN)</th>
          </tr>
        </thead>
        <tbody>${cylRows.join('')}</tbody>
      </table>
    </div>

    <div class="dmp15-breaks">
      <div style="display:flex;gap:24px;align-items:flex-start;flex-wrap:wrap;">
        <div>
          <div style="font-size:8pt;font-weight:700;"># CYLS: ${set.cylinders.length} &nbsp;&nbsp; SIZE: ${set.cylDiam} X ${set.cylDiam === 4 ? '8' : '12'}</div>
          <div class="dmp15-breaks-grid" style="margin-top:6px;">${breakBoxes}</div>
        </div>
      </div>

    </div>

    <div class="dmp15-remarks">
      <div style="font-size:8pt;font-weight:700;margin-bottom:4px;">REMARKS:</div>
      <div style="font-size:8.5pt;">${set.remarks||''}</div>
    </div>

    <div class="dmp15-compliance">
      <div class="dc-left">
        <div class="dmp15-checkbox">
          <div class="cb-box">${meetsFc ? '✓' : ''}</div>
          <span style="font-weight:${meetsFc ? '700' : '400'};">MEETS STRENGTH REQUIREMENTS</span>
        </div>
        <div class="dmp15-checkbox">
          <div class="cb-box">${failsFc ? '✓' : ''}</div>
          <span style="font-weight:${failsFc ? '700' : '400'};">DOES NOT MEET STRENGTH REQUIREMENTS</span>
        </div>
      </div>
      <div class="dc-right">
        <div style="font-size:8pt;font-weight:700;margin-bottom:6px;">STRENGTH REQUIREMENT DETAILS:</div>
        <div style="font-size:8.5pt;">Required f'c: <strong>${set.requiredFc ? set.requiredFc.toLocaleString() + ' psi' : '—'}</strong></div>
        ${brokenCyls.length > 0 ? `<div style="font-size:8.5pt;margin-top:4px;">${brokenCyls.map(c => `${c.cylId} (${c.breakAge}-day): <strong style="color:${c.strength>=set.requiredFc?'#166534':'#991b1b'};">${c.strength ? c.strength.toLocaleString() : '—'} psi</strong>`).join('<br>')}</div>` : ''}
      </div>
    </div>

    ${r18ComplianceBlock(set.sampledBy, { report: 'concrete', record: set })}
    <div class="dmp15-sigs">
      <div class="sig-blk">
        <div style="font-size:7.5pt;color:#555;margin-bottom:2px;">REPORTED BY:</div>
        <div class="sb-line"></div><div class="sb-lbl">Signature</div>
      </div>
      <div class="sig-blk">
        <div style="font-size:7.5pt;color:#555;margin-bottom:2px;">DATE:</div>
        <div class="sb-line"></div>
      </div>
      <div class="sig-blk">
        <div style="font-size:7.5pt;color:#555;margin-bottom:2px;">CONCRETE SUPERVISOR:</div>
        <div class="sb-line"></div><div class="sb-lbl">Signature</div>
      </div>
      <div class="sig-blk">
        <div style="font-size:7.5pt;color:#555;margin-bottom:2px;">DATE:</div>
        <div class="sb-line"></div>
      </div>
      <div class="sig-blk">
        <div style="font-size:7.5pt;color:#555;margin-bottom:2px;">MATERIALS ENGINEER:</div>
        <div class="sb-line"></div><div class="sb-lbl">P.E. Signature</div>
      </div>
      <div class="sig-blk">
        <div style="font-size:7.5pt;color:#555;margin-bottom:2px;">DATE:</div>
        <div class="sb-line"></div>
      </div>
    </div>

    ${ddRptFooter(`${LT_TENANT.forms.compression.footer} · Set: ${set.id}`, typeof ltThisQrHtml === 'function' ? ltThisQrHtml('concrete', set.id) : '')}
  `, { concrete: 'dmp15', wide: false });
}
// The oldest age on the set is the acceptance break, usually 28 days.
// A low 7-day result does not fail the set. Once a later break meets f'c, the
// report checks Meets, including when the first break failed. An earlier break
// that already meets f'c also checks Meets while the final age is still waiting.
function concreteStrengthVerdict(set) {
  const required = Number(set && set.requiredFc);
  const cylinders = Array.isArray(set && set.cylinders) ? set.cylinders : [];
  if (!(required > 0)) return null;
  const broken = cylinders.filter(c => c && c.status === 'broken' && c.strength != null && c.strength !== '' && !isNaN(Number(c.strength)));
  if (!broken.length) return null;
  const ages = cylinders.map(c => Number(c.breakAge)).filter(n => n > 0);
  const finalAge = ages.length ? Math.max.apply(null, ages) : null;
  const meets = c => Number(c.strength) >= required;
  if (finalAge != null) {
    const finalBroken = broken.filter(c => Number(c.breakAge) === finalAge);
    if (finalBroken.length) return finalBroken.some(c => !meets(c)) ? 'fail' : 'pass';
  }
  if (broken.some(meets)) return 'pass';
  if (finalAge != null && broken.every(c => Number(c.breakAge) < finalAge)) return null;
  return 'fail';
}

function concreteResultConforms(set) {
  const verdict = concreteStrengthVerdict(set);
  if (verdict === 'pass') return true;
  if (verdict === 'fail') return false;
  return null;
}

function concreteApprovalSample(set) {
  if (!set) return null;
  const approval = set.approval && typeof set.approval === 'object' ? set.approval : {};
  const verdict = concreteResultConforms(set);
  return {
    id: set.id,
    conforms: verdict === true ? 'yes' : verdict === false ? 'no' : '',
    _approvalKind: 'concrete',
    _approvalTable: 'concrete',
    _concreteSetId: set.id,
    test_category: 'concrete',
    test_no: set.testNo || concreteSetLabel(set) || set.id,
    contract: set.contract || '',
    location: set.pourLocation || '',
    material_type: set.mixDesign || set.concreteClass || '',
    date_sampled: set.castDate || '',
    contractor: set.contractor || '',
    dist_status: approval.status || null,
    dist_submitted_by: approval.submitted_by || '',
    dist_approved_by: approval.approved_by || null,
    dist_approved_at: approval.approved_at || null,
    dist_rejected_reason: approval.rejected_reason || null,
  };
}
async function maybeQueueConcreteApproval(set) {
  if (!set) return null;
  const broken = (set.cylinders || []).some(cyl => cyl && (cyl.status === 'broken' || cyl.strength || cyl.load));
  if (!broken) return null;
  const sample = concreteApprovalSample(set);
  await ensureApprovalRoutes();
  const route = routeForSample(sample);
  if (!approvalRouteReady(route)) return null;
  if (sample.dist_status === 'pending_review' || sample.dist_status === 'pending_final' || sample.dist_status === 'approved') {
    return sample;
  }
  const updated = await writeApprovalStatus(sample, {
    dist_status: 'pending_review',
    dist_submitted_by: currentUser?.id || '',
    dist_approved_by: null,
    dist_approved_at: null,
    dist_rejected_reason: null,
  });
  if (!updated) return null;
  refreshApprovalBadge();
  const sectionName = approverNameById(route.section_approver_id);
  showToast(sectionName ? `Concrete report queued for ${sectionName} to review.` : 'Concrete report queued for approval.', 'success');
  return updated;
}
async function openConcreteApprovalReport(setId) {
  try {
    const pull = refreshConcreteSetsIfConnected();
    if (pull && typeof pull.then === 'function') await pull;
  } catch (e) {}
  switchView('concrete');
  const sel = document.getElementById('crpt-set-select');
  if (sel) sel.value = setId;
  switchConcreteTab('report');
}
function toggleConcreteHubWeather() {
  toggleHubWeather('concreteHubWeather', 'btnConcreteWeather');
}

function renderConcreteHub() {
  hubGreeting('chub_greet','chub_date','');
  const dateEl = document.getElementById('chub_date');
  if (dateEl) dateEl.textContent = LT_TENANT.labName;
  const sets  = loadConcreteSets().filter(s => !s.archived);
  const today = labtrakTodayISO();
  const weekEnd = labtrakLocalISODateOffset(7);

  // Gather all pending cylinders
  const allPend = [];
  sets.forEach(set => {
    (set.cylinders||[]).forEach(c => {
      if (c.status === 'pending' && c.dueDate) {
        const st = cylDueStatus(c.dueDate);
        allPend.push({ ...c, setId:set.id, location:set.pourLocation||set.location||'—', contract:set.contract||'—', st });
      }
    });
  });

  const overdue   = allPend.filter(c => c.st && c.st.cls === 'overdue').length;
  const dueToday  = allPend.filter(c => c.st && c.st.cls === 'due-today').length;
  const dueSoon   = allPend.filter(c => c.dueDate >= today && c.dueDate <= weekEnd).length;

  setText('ckpi_active',  sets.length);
  setText('ckpi_today',   dueToday);
  setText('ckpi_week',    dueSoon);
  setText('ckpi_overdue', overdue);

  if (overdue > 0) document.getElementById('ckpi_overdue_card')?.classList.add('hub-kpi-alert');
  if (dueToday > 0) document.getElementById('ckpi_today_card')?.classList.add('hub-kpi-alert');

  // Upcoming breaks (grouped by set + age, overdue + next 7 days)
  const hubEsc = value => String(value == null ? '' : value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const breaksEl = document.getElementById('chub_breaks');
  if (breaksEl) {
    const relevantGroups = groupPendingBreaks(sets)
      .filter(g => (g.st && g.st.cls === 'overdue') || (g.dueDate >= today && g.dueDate <= weekEnd))
      .slice(0, 8);
    if (!relevantGroups.length) {
      breaksEl.innerHTML = '<div class="hub-empty">No upcoming breaks.</div>';
    } else {
      breaksEl.innerHTML = relevantGroups.map(g => {
        const due = new Date(String(g.dueDate).slice(0, 10) + 'T12:00:00');
        const now = new Date(); now.setHours(12, 0, 0, 0);
        const daysDiff = Math.round((due - now) / 86400000);
        const cls = (g.st && g.st.cls) || 'upcoming';
        const label = cls === 'overdue' ? `${Math.abs(daysDiff)}d overdue` : cls === 'due-today' ? 'Due today' : `In ${daysDiff}d`;
        const title = g.cyls.length === 1
          ? `${concreteSetLabel(g.set)} · ${concreteShortCylId(g.set, g.cyls[0])} · ${g.breakAge}-day`
          : `${concreteSetLabel(g.set)} · ${g.breakAge}-day · ${g.cyls.length} cyl`;
        const loc = g.set.pourLocation || g.set.location || g.set.contract || '—';
        return `<div class="hub-break-row ${cls}" onclick="switchView('concrete');openBreakFor('${concJs(g.set.id)}','${concJs(g.cyls[0].cylId)}')">
          <div>
            <div class="hub-br-id">${hubEsc(title)}</div>
            <div class="hub-br-loc">${hubEsc(loc)}</div>
          </div>
          <span class="mix-pill ${hubEsc(cls)}">${hubEsc(label)}</span>
        </div>`;
      }).join('');
    }
  }

  // Recent sets (standardized MM/DD/YYYY dates)
  const setsEl = document.getElementById('chub_sets');
  if (setsEl) {
    const recent = [...sets].sort((a,b) => (b.castDate||'') > (a.castDate||'') ? 1 : -1).slice(0, 6);
    if (!recent.length) {
      setsEl.innerHTML = '<div class="hub-empty">No sets yet.</div>';
    } else {
      setsEl.innerHTML = recent.map(s => `
        <div class="hub-sample-row" onclick="switchView('concrete');switchConcreteTab('log');openConcreteSet('${concJs(s.id)}')">
          <div>
            <div class="hub-sr-id">${hubEsc(concreteSetLabel(s))}</div>
            <div class="hub-sr-info">${hubEsc(s.contract||'—')} · ${hubEsc(s.pourLocation||s.location||'—')}</div>
          </div>
          <div class="hub-sr-right">
            <div class="hub-sr-date">${hubEsc(s.castDate ? formatDate(s.castDate) : '—')}</div>
          </div>
        </div>`).join('');
    }
  }

  // Compact Mix designs summary bar
  const mixEl = document.getElementById('chub_mixes');
  if (mixEl) {
    let designs = [];
    if (typeof mixDesigns === 'function') {
      designs = mixDesigns().filter(d => typeof mixDesignVisible !== 'function' || mixDesignVisible(d));
    }
    if (!designs.length) {
      mixEl.innerHTML = '<span class="hub-empty" style="padding:0;">No mix designs yet.</span>';
    } else {
      const pending = designs.filter(d => d.status === 'pending').length;
      const approved = designs.filter(d => d.status === 'approved').length;
      const rejected = designs.filter(d => d.status === 'rejected').length;
      const pills = [];
      if (pending) pills.push(`<span class="mix-pill">${pending} pending</span>`);
      if (approved) pills.push(`<span class="mix-pill approved">${approved} approved</span>`);
      if (rejected) pills.push(`<span class="mix-pill rejected">${rejected} sent back</span>`);
      mixEl.innerHTML = pills.join('');
    }
  }
}
function queueConcreteDraft(set) {
  const prepared = labtrakQueueSampleCreate('concrete_sets', set);
  offlineQueueAdd({
    table: 'concrete_sets',
    op: 'insert',
    payload: prepared.payload,
    matchId: prepared.payload.id,
    tempId: prepared.payload.id,
    group: prepared.group
  });
  return prepared.payload;
}
async function labtrakLabHasConcreteSetNo(setNo, exceptId) {
  const n = String(setNo || '').trim();
  if (!n) return false;
  let cloud = [];
  try {
    if (typeof fetchAllLabtrakRows === 'function' && db) {
      cloud = await fetchAllLabtrakRows(() => db.from('concrete_sets').select('id,materials'));
    }
  } catch (e) { cloud = []; }
  const live = (typeof loadConcreteSets === 'function' ? (loadConcreteSets() || []) : []);
  const rows = (cloud || []).map(row => {
    const meta = row && row.materials && row.materials._labtrak ? row.materials._labtrak : {};
    return { id: row && row.id, setNo: meta.setNo || '' };
  }).concat(live);
  return rows.some(s => {
    if (!s) return false;
    if (exceptId && String(s.id) === String(exceptId)) return false;
    return String(s.id || '') === n || String(s.setNo || '') === n;
  });
}
async function labtrakConcreteTakenSets() {
  let cloud = [];
  try {
    if (typeof fetchAllLabtrakRows === 'function' && db) {
      cloud = await fetchAllLabtrakRows(() => db.from('concrete_sets').select('id,materials'));
    }
  } catch (e) { cloud = []; }
  const fromCloud = (cloud || []).map(row => {
    const meta = row && row.materials && row.materials._labtrak ? row.materials._labtrak : {};
    return { id: row && row.id, setNo: meta.setNo || '' };
  });
  const local = (typeof loadConcreteSets === 'function') ? (loadConcreteSets() || []) : [];
  const Offline = labtrakOfflineApi();
  const queued = Offline && typeof offlineQueueGet === 'function'
    ? Offline.queuedDraftRows(offlineQueueGet(), 'concrete_sets')
    : [];
  return fromCloud.concat(local, queued);
}

async function labtrakAssignConcreteSetNo(op, assignedByGroup) {
  const payload = op.payload || {};
  const group = op.group || payload._draft_group;
  if (group && assignedByGroup[group]) return assignedByGroup[group];
  const Offline = labtrakOfflineApi();
  const typed = Offline && Offline.hasSetNumber && Offline.hasSetNumber(payload)
    ? Offline.setNumberLabel(payload)
    : '';
  if (group && typed) assignedByGroup[group] = typed;
  return typed;
}

async function labtrakPushQueuedConcreteSet(op, assignedByGroup) {
  const Offline = labtrakOfflineApi();
  const assigned = await labtrakAssignConcreteSetNo(op, assignedByGroup);
  const set = Offline && Offline.preparePushConcreteInsert
    ? Offline.preparePushConcreteInsert(op.payload, assigned)
    : Object.assign({}, op.payload, assigned ? { setNo: assigned } : {});
  delete set._offline;
  delete set._awaiting_set_no;
  if (assigned && await labtrakLabHasConcreteSetNo(assigned, set.id)) {
    return { data: null, error: labtrakTagDuplicateError(null, 'set', assigned) };
  }
  try {
    const result = await writeConcreteSetToCloud(set);
    if (result && result.ok) return { data: result.set || set, error: null };
    const err = (result && result.error) || new Error('concrete push failed');
    if (assigned && labtrakIsDuplicateNumberError(err)) {
      return { data: null, error: labtrakTagDuplicateError(err, 'set', assigned) };
    }
    return { data: null, error: err };
  } catch (e) {
    if (assigned && labtrakIsDuplicateNumberError(e)) {
      return { data: null, error: labtrakTagDuplicateError(e, 'set', assigned) };
    }
    return { data: null, error: e };
  }
}

// Concrete Supplier: pick from supplier company profiles and suppliers already used
// on concrete sets, or type a new name.
function concreteSupplierChoices() {
  const names = [];
  const seen = new Set();
  const add = (v) => {
    const name = String(v == null ? '' : v).trim();
    const key = name.toLowerCase();
    if (!name || seen.has(key)) return;
    seen.add(key);
    names.push(name);
  };
  try {
    if (typeof supplierProfiles === 'function') supplierProfiles().forEach(p => add(p && p.companyName));
  } catch (e) {}
  try {
    if (typeof loadConcreteSets === 'function') loadConcreteSets().forEach(s => add(s && s.supplier));
  } catch (e) {}
  try {
    const G = window.LabTrakGlossary;
    (window.LabTrakGlossaryRows || []).forEach(r => { if (r && r.kind === 'supplier' && r.active !== false) add(r.term); });
  } catch (e) {}
  return names.sort((a, b) => a.localeCompare(b));
}
function refreshConcreteSupplierChoices() {
  const list = document.getElementById('ci_supplier_list');
  if (!list) return;
  const paint = () => {
    list.innerHTML = concreteSupplierChoices().map(n => '<option value="' + String(n).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;') + '"></option>').join('');
  };
  paint();
  if (typeof loadSupplierProfiles === 'function' && !list.dataset.loaded) {
    list.dataset.loaded = '1';
    Promise.resolve().then(() => loadSupplierProfiles()).then(paint).catch(() => {});
  }
}
