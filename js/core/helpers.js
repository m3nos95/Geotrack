function copyTextFallback(text) {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.top = '0';
  area.style.left = '0';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.focus();
  area.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
  area.remove();
  return ok;
}
// ══════════════════════════════════════════════
// HELPERS
// ══════════════════════════════════════════════
function normalizeLabData(ld) {
  if (ld == null || ld === '') return null;
  if (typeof ld === 'string') {
    try { ld = JSON.parse(ld); } catch { return null; }
  }
  return (typeof ld === 'object') ? ld : null;
}

function sampleHasLabData(sample) {
  const ld = normalizeLabData(sample?.lab_data);
  if (!ld) return false;
  function hasValue(v) {
    if (v == null || v === '') return false;
    if (typeof v === 'number') return !isNaN(v);
    if (typeof v === 'string') return v.trim().length > 0;
    if (typeof v === 'object') return Object.values(v).some(hasValue);
    return false;
  }
  const { notes, ...rest } = ld;
  return hasValue(rest);
}

/** Lab queue workflow stage (display only — DB status stays pending until complete). */
function getLabWorkflowStage(sample) {
  if (!sample) return { key: 'awaiting', label: 'AWAITING', badgeClass: 'awaiting' };
  if (sample.status === 'density') return { key: 'density', label: 'DENSITY', badgeClass: 'density' };
  if (sample.dist_status === 'pending_final') return { key: 'approval', label: 'FINAL APPROVAL', badgeClass: 'pending' };
  if (sample.dist_status === 'pending_review') {
    return { key: 'approval', label: routeForSample(sample) ? 'SECTION REVIEW' : 'APPROVAL', badgeClass: 'pending' };
  }
  if (sample.dist_status === 'rejected') return { key: 'rejected', label: 'REJECTED', badgeClass: 'rejected' };
  if (sample.status === 'complete') return { key: 'complete', label: 'COMPLETE', badgeClass: 'complete' };

  const hasReceived = !!(sample.date_received && String(sample.date_received).trim());
  const hasTested = !!(sample.date_tested && String(sample.date_tested).trim());
  const inLabWork = hasTested || sampleHasLabData(sample);

  if (!hasReceived) return { key: 'awaiting', label: 'AWAITING', badgeClass: 'awaiting' };
  if (!inLabWork) return { key: 'arrived', label: 'ARRIVED', badgeClass: 'arrived' };
  return { key: 'in_progress', label: 'IN PROGRESS', badgeClass: 'in-progress' };
}

function labWorkflowBadgeHtml(sample, style) {
  const st = getLabWorkflowStage(sample);
  return `<span class="badge badge-${st.badgeClass}" style="${style || 'font-size:8px;padding:1px 6px;'}">${st.label}</span>`;
}

function applyLabWorkflowBadge(el, sample) {
  if (!el) return;
  const st = getLabWorkflowStage(sample);
  el.className = `badge badge-${st.badgeClass}`;
  el.textContent = st.label;
}

function summarizeLabWorkflowStages(samples) {
  const counts = { awaiting: 0, arrived: 0, in_progress: 0 };
  filterSoilLabSamples(samples || [])
    .filter(s => s.status !== 'complete')
    .forEach(s => {
      const st = getLabWorkflowStage(s);
      if (st.key in counts) counts[st.key]++;
    });
  const parts = [];
  if (counts.awaiting) parts.push(`${counts.awaiting} awaiting`);
  if (counts.arrived) parts.push(`${counts.arrived} arrived`);
  if (counts.in_progress) parts.push(`${counts.in_progress} in progress`);
  return parts.length ? parts.join(' · ') : '0 in queue';
}

/** Strip undefined / non-finite numbers so JSONB writes succeed. */
function sanitizeForJsonb(value) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(sanitizeForJsonb);
  if (typeof value === 'object') {
    const out = {};
    Object.keys(value).forEach((k) => {
      const v = sanitizeForJsonb(value[k]);
      if (v !== undefined) out[k] = v;
    });
    return out;
  }
  return null;
}

/** Columns that exist on public.samples — strips unknown keys before Supabase writes. */
const SAMPLE_ROW_UPDATE_KEYS = new Set([
  'test_no', 'contract', 'fa_project', 'contractor', 'road', 'location', 'depth', 'elevation',
  'source', 'material_type', 'gps_coordinates', 'method_placed', 'sample_type', 'date_sampled',
  'sampled_by', 'remarks', 'status', 'lab_data', 'reported_by', 'reviewed_by', 'qa_supervisor',
  'ia_supervisor', 'geo_engineer', 'date_received', 'date_tested', 'date_reported', 'conforms',
  'lab_remarks', 'test_category', 'supplied_by', 'archived', 'dist_status', 'dist_submitted_by',
  'dist_approved_by', 'dist_approved_at', 'dist_rejected_reason', 'deleted_at', 'record_kind',
  'field_test_id', 'nuclear_data', 'density_data', 'created_by', 'updated_by', 'updated_at',
]);

function pickSampleRowUpdates(updates) {
  const out = {};
  Object.keys(updates || {}).forEach((k) => {
    if (SAMPLE_ROW_UPDATE_KEYS.has(k)) out[k] = updates[k];
  });
  const who = labtrakActor();
  if (!out.created_by) out.created_by = updates.created_by || who || '';
  out.updated_by = who || out.updated_by || '';
  if (!out.updated_at) out.updated_at = new Date().toISOString();
  return out;
}

// Moisture, Atterberg limits, and grain size are saved separately.
// Testing By is every technician who saved one of those sections.
const LAB_TESTING_SECTIONS = ['moisture', 'limits', 'grain_size'];

let slDirtySections = new Set();
let slLabWatchTimer = null;
let slLabWatchId = null;
let slLabSaveInFlight = false;

function labCurrentTechName() {
  const named = (currentUser && currentUser.name && String(currentUser.name).trim())
    || (_authProfile && _authProfile.display_name && String(_authProfile.display_name).trim())
    || '';
  if (named) return named;
  const email = (_supabaseAuthSession && _supabaseAuthSession.user && _supabaseAuthSession.user.email) || '';
  return email ? email.split('@')[0] : '';
}

function labSectionLabel(section) {
  if (section === 'moisture') return 'Moisture';
  if (section === 'limits') return 'Atterberg limits';
  if (section === 'grain_size') return 'Grain size';
  if (section === 'organic') return 'Organic content';
  return 'Lab data';
}

function labValuePresent(v) {
  if (v == null || v === '') return false;
  if (typeof v === 'number') return Number.isFinite(v);
  if (typeof v === 'string') return v.trim().length > 0;
  if (typeof v === 'boolean') return v;
  if (Array.isArray(v)) return v.some(labValuePresent);
  if (typeof v === 'object') return Object.keys(v).some(k => labValuePresent(v[k]));
  return false;
}

function labHasOwn(obj, key) {
  return !!obj && Object.prototype.hasOwnProperty.call(obj, key);
}

function labStable(v) {
  if (Array.isArray(v)) return v.map(labStable);
  if (v && typeof v === 'object') {
    const out = {};
    Object.keys(v).sort().forEach(k => { out[k] = labStable(v[k]); });
    return out;
  }
  return v;
}

function labSame(a, b) {
  return JSON.stringify(labStable(a)) === JSON.stringify(labStable(b));
}

function labSameStamp(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const left = Date.parse(a);
  const right = Date.parse(b);
  return Number.isFinite(left) && left === right;
}

function labUnionNames(lists) {
  const seen = new Set();
  const out = [];
  (lists || []).forEach(list => {
    (Array.isArray(list) ? list : []).forEach(raw => {
      const name = String(raw || '').trim();
      if (!name) return;
      const key = name.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      out.push(name);
    });
  });
  return out;
}

function labSectionMeasurement(lab, section) {
  lab = lab || {};
  if (section === 'moisture') return lab.moisture || null;
  if (section === 'limits') return { liquid_limit: lab.liquid_limit || null, plastic_limit: lab.plastic_limit || null };
  if (section === 'organic') return lab.organic || null;
  if (section === 'grain_size') {
    return {
      sieves: lab.sieves || null,
      sieve_data: lab.sieve_data || null,
      total_sample_wt: lab.total_sample_wt == null ? null : lab.total_sample_wt,
      wash_sample_wt: lab.wash_sample_wt == null ? null : lab.wash_sample_wt,
      soil_sieve_nest: lab.soil_sieve_nest || null,
      agg_type: lab.agg_type || null,
    };
  }
  return null;
}

function labSectionHasEntry(lab, section) {
  return labValuePresent(labSectionMeasurement(lab, section));
}

function labMoisturePercent(block) {
  const wet = parseFloat(block && (block.wt_wet != null ? block.wt_wet : block.wt_wet_soil_bottle));
  const dry = parseFloat(block && (block.wt_dry != null ? block.wt_dry : block.wt_dry_bottle));
  const tare = parseFloat(block && (block.wt_tare != null ? block.wt_tare : block.wt_bottle));
  if (![wet, dry, tare].every(Number.isFinite)) return null;
  const water = wet - dry;
  const drySoil = dry - tare;
  if (!(drySoil > 0) || water < 0) return null;
  return (water / drySoil) * 100;
}

function labTestingByNames(lab) {
  lab = normalizeLabData(lab) || {};
  const techs = (lab.section_techs && typeof lab.section_techs === 'object') ? lab.section_techs : {};
  return labUnionNames(LAB_TESTING_SECTIONS.map(sec => techs[sec]));
}

function labTestingByLine(lab) {
  return labTestingByNames(lab).join(', ');
}

function mergeLabSections(serverLab, localLab, dirtySections, techName) {
  const server = normalizeLabData(serverLab) || {};
  const local = normalizeLabData(localLab) || {};
  const requested = dirtySections instanceof Set ? dirtySections : new Set(dirtySections || []);
  const dirty = new Set();
  ['moisture', 'limits', 'grain_size', 'organic'].forEach(sec => {
    if (requested.has(sec) && labSectionHasEntry(local, sec)) dirty.add(sec);
  });
  const out = Object.assign({}, server);
  if (dirty.has('moisture') && labHasOwn(local, 'moisture')) out.moisture = local.moisture;
  if (dirty.has('limits')) {
    if (labHasOwn(local, 'liquid_limit')) out.liquid_limit = local.liquid_limit;
    if (labHasOwn(local, 'plastic_limit')) out.plastic_limit = local.plastic_limit;
  }
  if (dirty.has('organic') && labHasOwn(local, 'organic')) out.organic = local.organic;
  if (dirty.has('grain_size')) {
    if (labHasOwn(local, 'sieves')) out.sieves = local.sieves;
    if (labHasOwn(local, 'soil_sieve_nest') && local.soil_sieve_nest) out.soil_sieve_nest = local.soil_sieve_nest;
    if (labHasOwn(local, 'sieve_data')) out.sieve_data = local.sieve_data;
    if (labHasOwn(local, 'agg_type') && local.agg_type) out.agg_type = local.agg_type;
    if (labHasOwn(local, 'total_sample_wt') && local.total_sample_wt != null) out.total_sample_wt = local.total_sample_wt;
    if (labHasOwn(local, 'wash_sample_wt') && local.wash_sample_wt != null) out.wash_sample_wt = local.wash_sample_wt;
  }
  const serverTechs = (server.section_techs && typeof server.section_techs === 'object') ? server.section_techs : {};
  const localTechs = (local.section_techs && typeof local.section_techs === 'object') ? local.section_techs : {};
  const techs = {};
  LAB_TESTING_SECTIONS.forEach(sec => {
    const prior = serverTechs[sec];
    techs[sec] = dirty.has(sec)
      ? labUnionNames([prior, localTechs[sec], techName ? [techName] : []])
      : labUnionNames([prior]);
  });
  out.section_techs = techs;
  if (!out.notes && local.notes) out.notes = local.notes;
  return out;
}

function patchCachedSampleRow(row) {
  if (!row || !row.id) return;
  try {
    const raw = localStorage.getItem('labtrak_cached_samples');
    const rows = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(rows)) return;
    const i = rows.findIndex(s => s && s.id === row.id);
    if (i >= 0) rows[i] = Object.assign({}, rows[i], row);
    else rows.unshift(row);
    cacheLabtrakSamples(rows);
  } catch (e) {}
}

/** Re-read the sample, overlay only the sections this browser edited, and write that back. */
async function slPersistMergedSample(id, updates, dirtySections) {
  if (!id || !updates || !db) {
    showToast('Not connected to database', 'error');
    return null;
  }
  const techName = labCurrentTechName();
  let lastError = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const read = await db.from('samples').select('*').eq('id', id).single();
    if (read.error || !read.data) {
      lastError = read.error || new Error('Sample not found');
      break;
    }
    const fresh = read.data;
    const localLab = updates.lab_data != null ? updates.lab_data : fresh.lab_data;
    const merged = mergeLabSections(fresh.lab_data, localLab, dirtySections, techName);
    if (typeof R18Methods !== 'undefined' && R18Methods.stampTestsOnLab) {
      R18Methods.stampTestsOnLab(merged, { test_category: fresh.test_category });
    }
    let body = pickSampleRowUpdates(Object.assign({}, updates, { lab_data: sanitizeForJsonb(merged) }));
    let query = db.from('samples').update(body).eq('id', id).select('*');
    const locked = attempt < 4 && !!fresh.updated_at;
    if (locked) query = query.eq('updated_at', fresh.updated_at);
    let written = await query;
    if (written.error && labtrakActorColumnMissing(written.error)) {
      body = labtrakStripActorCols(body);
      query = db.from('samples').update(body).eq('id', id).select('*');
      if (locked) query = query.eq('updated_at', fresh.updated_at);
      written = await query;
    }
    if (written.error) {
      lastError = written.error;
      continue;
    }
    const row = Array.isArray(written.data) ? written.data[0] : null;
    if (!row) continue;
    row.lab_data = normalizeLabData(row.lab_data);
    upsertAllSample(row);
    patchCachedSampleRow(row);
    return row;
  }
  console.error('slPersistMergedSample:', lastError);
  const detail = lastError && lastError.message ? lastError.message : 'another save landed first. Try again.';
  showToast('Save failed: ' + detail, 'error');
  return null;
}

/** Update a sample row and return the persisted row, or null on failure. */
async function slPersistSample(id, updates) {
  if (!id || !updates || !db) {
    showToast('Not connected to database', 'error');
    return null;
  }
  const body = pickSampleRowUpdates(updates);
  if (body.lab_data != null) body.lab_data = sanitizeForJsonb(body.lab_data);
  let { data, error } = await db.from('samples').update(body).eq('id', id).select('*').single();
  if (error && labtrakActorColumnMissing(error)) {
    ({ data, error } = await db.from('samples').update(labtrakStripActorCols(body)).eq('id', id).select('*').single());
  }
  if (error) {
    console.error('slPersistSample:', error);
    showToast('Save failed: ' + error.message, 'error');
    return null;
  }
  if (data) {
    data.lab_data = normalizeLabData(data.lab_data);
    upsertAllSample(data);
  }
  return data;
}

function markLabtrakBootDone() {
  window._labtrakBootDone = true;
}

function clearQueryParam(name) {
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(name)) return;
    url.searchParams.delete(name);
    history.replaceState({}, '', url.pathname + url.search + url.hash);
  } catch (e) {}
}

function clearSampleQueryParam() {
  clearQueryParam('sample');
}

async function fetchSample(id, opts) {
  opts = opts || {};
  if (!id) return null;
  const cached = (allSamples || []).find(s => s.id === id);
  const cacheHasLab = sampleHasLabData(cached);
  const useCache = cached && !opts.forceFresh && (!opts.requireLabData || cacheHasLab);
  if (useCache) return cached;

  if (!navigator.onLine || !db) {
    if (cached) return cached;
    if (!opts.quiet) showToast('Sample not available offline', 'info');
    return null;
  }
  const { data, error } = await db.from('samples').select('*').eq('id', id).single();
  if (error) {
    if (cached) return cached;
    if (!opts.quiet) showToast('Sample not found', 'error');
    else console.warn('Sample lookup missed', id, error.code || error.message || error);
    return null;
  }
  if (data) {
    data.lab_data = normalizeLabData(data.lab_data);
    upsertAllSample(data);
  }
  return data;
}

function upsertAllSample(sample) {
  if (!sample?.id) return;
  if (!allSamples) allSamples = [];
  const i = allSamples.findIndex(s => s.id === sample.id);
  if (i >= 0) {
    const prev = allSamples[i];
    const merged = { ...prev, ...sample };
    if (!Object.prototype.hasOwnProperty.call(sample, 'lab_data') && prev.lab_data != null) {
      merged.lab_data = prev.lab_data;
    } else if (sample.lab_data != null) {
      merged.lab_data = normalizeLabData(sample.lab_data);
    }
    allSamples[i] = merged;
  } else {
    if (sample.lab_data != null) sample.lab_data = normalizeLabData(sample.lab_data);
    allSamples.unshift(sample);
  }
}

/** Merge pending-approval rows from DB — in-memory list can lag behind the badge count. */
async function slRefreshPendingApprovalSamples() {
  if (!db) return;
  try {
    const data = await fetchAllLabtrakRows(() => db.from('samples').select('*')
      .in('dist_status', ['pending_review', 'pending_final'])
      .is('deleted_at', null));
    if (!data) return;
    data.forEach(upsertAllSample);
  } catch (e) { console.warn('slRefreshPendingApprovalSamples:', e); }
}

function v(id) { return document.getElementById(id)?.value?.trim() || ''; }

function showToast(msg, type = '') {
  if (!labtrakUserIsSignedIn() && isLabtrakPreAuthSourceMessage(msg)) return;
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'toast' + (type ? ' ' + type : '');
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 3500);
}
function getLogoSrc() {
  // Report banners use the tenant DelDOT lockup directly. The nav logo <img> only gets its src
  // later (copied from the R-18 side logo), so reading it could leave a report without a logo.
  const lockup = (typeof LT_TENANT !== 'undefined' && LT_TENANT.logo && LT_TENANT.logo.lockup) || '';
  if (lockup) return lockup;
  const img = document.querySelector('.r18-side-logo') || document.querySelector('.nav-logo img');
  return img ? (img.getAttribute('src') || '') : '';
}

// ══════════════════════════════════════════════
// DATES
// ══════════════════════════════════════════════
// One local-date "today" for every default date. new Date().toISOString() is UTC,
// so after 7 PM Eastern it returns tomorrow. Stored dates stay YYYY-MM-DD.
function labtrakLocalISODate(d) {
  const dt = d instanceof Date ? d : (d == null || d === '' ? new Date() : new Date(d));
  if (isNaN(dt.getTime())) return '';
  const p = n => String(n).padStart(2, '0');
  return dt.getFullYear() + '-' + p(dt.getMonth() + 1) + '-' + p(dt.getDate());
}
function labtrakTodayISO() {
  return labtrakLocalISODate(new Date());
}
// Local YYYY-MM-DD a number of days from today (negative = past).
function labtrakLocalISODateOffset(days) {
  const dt = new Date();
  dt.setHours(12, 0, 0, 0);
  dt.setDate(dt.getDate() + (Number(days) || 0));
  return labtrakLocalISODate(dt);
}
// One display format for dates users see: MM/DD/YYYY. Storage is unchanged.
// Plain YYYY-MM-DD values are reformatted as written (no time-zone shift).
function labtrakFormatDate(value, empty) {
  const blank = empty == null ? '' : empty;
  if (value == null) return blank;
  const s = String(value).trim();
  if (!s) return blank;
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return m[2] + '/' + m[3] + '/' + m[1];
  m = /^(\d{4})-(\d{2})-(\d{2})[T ]/.exec(s);
  if (m) {
    const dt = new Date(s);
    if (!isNaN(dt.getTime())) return labtrakFormatDate(labtrakLocalISODate(dt), blank);
    return m[2] + '/' + m[3] + '/' + m[1];
  }
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) return m[1].padStart(2, '0') + '/' + m[2].padStart(2, '0') + '/' + m[3];
  return s;
}

// ══════════════════════════════════════════════
// PROJECT LOOKUP BY CONTRACT
// ══════════════════════════════════════════════
// One lookup for every form that fills project details from a contract number.
function labtrakContractKey(contract) {
  return String(contract == null ? '' : contract).trim().toLowerCase();
}
function labtrakFindProjectByContract(contract, projects) {
  const want = labtrakContractKey(contract);
  if (!want) return null;
  const list = projects || (typeof allProjects !== 'undefined' ? allProjects : []) || [];
  return list.find(p => p && !p.deleted_at && labtrakContractKey(p.contract) === want) || null;
}

// ══════════════════════════════════════════════
// REPORT GLOSSARY SUGGESTIONS ON FORMS
// ══════════════════════════════════════════════
// Suggest shared glossary terms (contractors, technicians, suppliers, materials,
// sources, roads, locations) while typing on the main forms, not only on
// handwritten sheets. Suggestions only; nothing is replaced automatically.
const LABTRAK_GLOSSARY_FIELD_KIND = {
  // contract numbers
  es_contract: 'contract', ci_contract: 'contract', f_contract: 'contract', a_contract: 'contract',
  fc_s_contract: 'contract', sl_ns_contract: 'contract', sl_ns_a_contract: 'contract', fc_cd_contract: 'contract',
  // contractors
  es_contractor: 'contractor', ci_contractor: 'contractor', f_contractor: 'contractor', a_contractor: 'contractor',
  fc_s_contractor: 'contractor', sl_ns_contractor: 'contractor', sl_ns_a_contractor: 'contractor', proj_contractor: 'contractor',
  // roads
  es_road: 'road', f_road: 'road', fc_s_road: 'road', sl_ns_road: 'road', proj_road: 'road',
  // people
  es_sampled_by: 'technician', f_sampled_by: 'technician', a_sampled_by: 'technician', sl_ns_sampled_by: 'technician',
  sl_ns_a_sampled_by: 'technician', fc_s_tech: 'technician',
  // sources and suppliers
  es_source: 'source', f_source: 'source', sl_ns_source: 'source', ci_supplier: 'supplier', a_supplied_by: 'supplier',
  sl_ns_a_supplied_by: 'supplier',
  // materials
  es_material_type: 'material', f_material_type: 'material', a_material: 'material', sl_ns_material_type: 'material',
  sl_ns_a_material: 'material',
  // locations
  es_location: 'location', f_location: 'location', sl_ns_location: 'location', ci_pour_location: 'location'
};

function labtrakGlossaryTermsForKind(kind) {
  const rows = (typeof window !== 'undefined' && Array.isArray(window.LabTrakGlossaryRows)) ? window.LabTrakGlossaryRows : [];
  const seen = new Set();
  const out = [];
  rows.forEach(r => {
    if (!r || r.kind !== kind || r.active === false) return;
    const term = String(r.term || '').trim();
    const key = term.toLowerCase();
    if (!term || seen.has(key)) return;
    seen.add(key);
    out.push(term);
  });
  return out.sort((a, b) => a.localeCompare(b)).slice(0, 200);
}

function labtrakAttachGlossarySuggestions(root) {
  const scope = root || document;
  Object.keys(LABTRAK_GLOSSARY_FIELD_KIND).forEach(id => {
    const el = scope.getElementById ? scope.getElementById(id) : document.getElementById(id);
    if (!el || el.tagName !== 'INPUT' || (el.type && el.type !== 'text')) return;
    if (el.getAttribute('list')) return; // already has its own picker
    const listId = 'lt_gloss_' + id;
    let list = document.getElementById(listId);
    if (!list) {
      list = document.createElement('datalist');
      list.id = listId;
      document.body.appendChild(list);
    }
    el.setAttribute('list', listId);
    el.setAttribute('autocomplete', 'off');
    const paint = () => {
      const esc = v => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
      list.innerHTML = labtrakGlossaryTermsForKind(LABTRAK_GLOSSARY_FIELD_KIND[id]).map(t => '<option value="' + esc(t) + '"></option>').join('');
    };
    el.addEventListener('focus', () => {
      paint();
      if (!list.childNodes.length && typeof pullLabTrakGlossary === 'function') {
        Promise.resolve().then(() => pullLabTrakGlossary()).then(paint).catch(() => {});
      }
    });
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => labtrakAttachGlossarySuggestions());
  else labtrakAttachGlossarySuggestions();
}

// ══════════════════════════════════════════════
// SHARED SAMPLE LIST
// ══════════════════════════════════════════════
// One status label, date, and row source for All Samples, the phone Queue,
// the Soil Lab queue, hub queues, and phone Recent activity.
function labtrakSampleListStatus(sample) {
  if (!sample) return { label: 'AWAITING', cls: 'awaiting', key: 'awaiting' };
  const concrete = sample._registrySource === 'concrete' || sample._queueKind === 'concrete' || sample.test_category === 'concrete';
  if (concrete) {
    const st = sample.status || 'pending';
    if (st === 'complete') return { label: 'COMPLETE', cls: 'complete', key: 'complete' };
    return { label: 'QUEUE', cls: 'pending', key: 'pending' };
  }
  if (sample._registrySource === 'core' || sample._registrySource === 'borelog') {
    return { label: 'COMPLETE', cls: 'complete', key: 'complete' };
  }
  const stage = getLabWorkflowStage(sample);
  return { label: stage.label, cls: stage.badgeClass, key: stage.key };
}

function labtrakSampleListDate(sample) {
  if (!sample) return '—';
  return labtrakFormatDate(sample.date_sampled || sample.date_tested || '', '—');
}

function labtrakSampleListSource(samples) {
  if (typeof registryRows === 'function') return registryRows(samples || (typeof allSamples !== 'undefined' ? allSamples : []) || []);
  return (samples || []).slice();
}

function labtrakSampleListSort(rows, order) {
  const dir = order === 'oldest' ? 1 : -1;
  return (rows || []).slice().sort((a, b) => {
    const da = String((a && (a.date_sampled || a.created_at)) || '');
    const db = String((b && (b.date_sampled || b.created_at)) || '');
    return dir * da.localeCompare(db);
  });
}

function labtrakSampleListBadgeHtml(sample, style) {
  const st = labtrakSampleListStatus(sample);
  const safe = String(st.label || '').replace(/&/g,'&amp;').replace(/</g,'&lt;');
  return '<span class="badge badge-' + String(st.cls || 'pending') + '"' + (style ? ' style="' + style + '"' : '') + '>' + safe + '</span>';
}
