// ══════════════════════════════════════════════════════════════
// SUPPLIER COMPANY PROFILE
// One row per plant. The plant key is the supplier app user id,
// the same id mix designs store as owner_id. LabTrak has no
// separate plant id that ties two logins together.
// ══════════════════════════════════════════════════════════════
const SUPPLIER_PROFILE_KEY = 'labtrak_supplier_profiles';
let _supplierLogoDraft = '';

function supplierPlantKey() {
  return String(currentUser?.id || '').trim();
}

function supplierLogoSrc(value) {
  const src = String(value || '');
  if (/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(src) && src.length <= 700000) return src;
  return '';
}

function readSupplierProfileMap() {
  try {
    const raw = JSON.parse(localStorage.getItem(SUPPLIER_PROFILE_KEY) || '{}');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch (e) {
    return {};
  }
}

function writeSupplierProfileMap(map) {
  try { localStorage.setItem(SUPPLIER_PROFILE_KEY, JSON.stringify(map || {})); } catch (e) {}
}

function supplierProfileFromRow(row) {
  if (!row || !row.plant_key) return null;
  const years = row.years_in_service;
  const profile = {
    plantKey: String(row.plant_key).trim(),
    companyName: String(row.company_name || '').trim(),
    address: String(row.address || '').trim(),
    phone: String(row.phone || '').trim(),
    email: String(row.email || '').trim(),
    contactName: String(row.contact_name || '').trim(),
    logoData: supplierLogoSrc(row.logo_data),
    yearsInService: years == null || years === '' ? null : Number(years),
    note: String(row.note || '').trim(),
    updatedBy: String(row.updated_by || ''),
    updatedAt: row.updated_at || ''
  };
  if (!profile.plantKey || !profile.logoData) return null;
  return profile;
}

function supplierProfileToRow(profile) {
  return labtrakStampRow({
    plant_key: profile.plantKey,
    company_name: profile.companyName,
    address: profile.address,
    phone: profile.phone,
    email: profile.email,
    contact_name: profile.contactName,
    logo_data: profile.logoData,
    years_in_service: profile.yearsInService,
    note: profile.note || '',
    created_by: profile.createdBy || profile.created_by || '',
    updated_by: profile.updatedBy || labtrakActor(),
    updated_at: profile.updatedAt || new Date().toISOString()
  }, !profile.created_by && !profile.createdBy);
}

function supplierProfileCanRead() {
  return mixDesignCanReview() || currentUser?.role === 'supplier';
}

function supplierProfileVisible(profile) {
  if (!profile || !profile.plantKey) return false;
  if (currentUser?.role === 'supplier') return profile.plantKey === supplierPlantKey();
  return mixDesignCanReview();
}

function supplierProfiles() {
  if (typeof _labtrakSourceState !== 'undefined' && _labtrakSourceState === 'error') return [];
  return Object.values(readSupplierProfileMap()).map(supplierProfileFromRow).filter(supplierProfileVisible);
}

function supplierProfileByKey(plantKey) {
  const key = String(plantKey || '').trim();
  if (!key) return null;
  const profile = supplierProfileFromRow(readSupplierProfileMap()[key]);
  return supplierProfileVisible(profile) ? profile : null;
}

function supplierProfileForDesign(design) {
  return supplierProfileByKey(design && design.ownerId);
}

function rememberSupplierProfile(profile) {
  const map = readSupplierProfileMap();
  map[profile.plantKey] = supplierProfileToRow(profile);
  writeSupplierProfileMap(map);
}

function supplierProfileReadBlock(profile) {
  if (!mixDesignCanReview()) return '';
  if (!profile) {
    return '<div class="mix-company-read"><div class="mix-phone-count">This plant has not filled in a company profile.</div></div>';
  }
  const logo = supplierLogoSrc(profile.logoData);
  const rows = [
    ['Company', profile.companyName],
    ['Address', profile.address],
    ['Phone', profile.phone],
    ['Email', profile.email],
    ['Primary contact', profile.contactName]
  ];
  if (profile.yearsInService != null && Number.isFinite(profile.yearsInService)) {
    rows.push(['Years in service', String(profile.yearsInService)]);
  }
  if (profile.note) rows.push(['Note', profile.note]);
  return '<div class="mix-company-read">' +
    '<div class="mix-phone-count" style="margin-bottom:8px;">Company profile</div>' +
    (logo ? '<img class="mix-producer-logo" alt="" src="' + mixEsc(logo) + '">' : '') +
    rows.map(([label, value]) => '<div class="mix-detail-row"><span>' + mixEsc(label) + '</span><strong>' + mixEsc(value) + '</strong></div>').join('') +
    '</div>';
}

function deldotLockupSrc() {
  const img = document.querySelector('.r18-side-logo') || document.querySelector('.r18-header-logo');
  return (img && img.getAttribute('src')) || '';
}

function mixDeldotHeaderHtml() {
  const lockup = deldotLockupSrc();
  const mark = lockup
    ? ('<img class="mix-deldot-lockup" alt="' + LT_TENANT.agencyShort + '" src="') + mixEsc(lockup) + '">'
    : '';
  return '<header class="mix-deldot-head">' + mark + '</header>';
}

function mixProducerHtml(profile) {
  if (!profile) return '';
  const logo = supplierLogoSrc(profile.logoData);
  if (!logo) return '';
  const name = profile.companyName ? '<div class="mix-producer-name">' + mixEsc(profile.companyName) + '</div>' : '';
  return '<div class="mix-producer"><img class="mix-producer-logo" alt="' + mixEsc((profile.companyName || 'Producer') + ' logo') + '" src="' + mixEsc(logo) + '">' + name + '</div>';
}

function paintSupplierLogoPreview(src) {
  const box = document.getElementById('sp_logo_preview');
  if (!box) return;
  const logo = supplierLogoSrc(src);
  box.innerHTML = logo
    ? '<img class="mix-producer-logo" alt="Company logo preview" src="' + mixEsc(logo) + '">'
    : '<span class="supplier-logo-empty">No logo yet</span>';
}

function renderSupplierProfileForm() {
  if (currentUser?.role !== 'supplier') return;
  const profile = supplierProfileByKey(supplierPlantKey());
  const set = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.value = value == null ? '' : String(value);
  };
  set('sp_company', profile?.companyName || currentUser?.name || '');
  set('sp_address', profile?.address || '');
  set('sp_phone', profile?.phone || '');
  set('sp_email', profile?.email || (_supabaseAuthSession?.user?.email || ''));
  set('sp_contact', profile?.contactName || '');
  set('sp_years', profile && profile.yearsInService != null ? profile.yearsInService : '');
  set('sp_note', profile?.note || '');
  _supplierLogoDraft = profile?.logoData || '';
  paintSupplierLogoPreview(_supplierLogoDraft);
  const file = document.getElementById('sp_logo');
  if (file) file.value = '';
  const note = document.getElementById('supplierProfileSyncNote');
  if (note) {
    note.textContent = window._supplierProfileTableReady === false
      ? 'Saved on this browser until an admin runs the company profile SQL in Settings.'
      : '';
  }
  setSupplierActionMsg('supplierProfileMsg', '', '');
}

function supplierProfileQueryMatch(profile, query) {
  const parts = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!parts.length) return true;
  const hay = [
    profile.companyName,
    profile.contactName,
    profile.email,
    profile.phone,
    profile.address,
    profile.note
  ].join(' ').toLowerCase();
  return parts.every(part => hay.includes(part));
}

function supplierProfileRowButton(profile) {
  const key = concJs(profile.plantKey);
  const sub = [profile.contactName, profile.phone, profile.email].filter(Boolean).join(' · ');
  return '<button type="button" class="mix-row" onclick="openSupplierProfileRow(\'' + key + '\')">' +
    '<div class="mix-row-main">' +
      '<div class="mix-row-name">' + mixEsc(profile.companyName || 'Company') + '</div>' +
      (sub ? '<div class="mix-row-sub">' + mixEsc(sub) + '</div>' : '') +
    '</div>' +
    '<span class="mix-chevron" aria-hidden="true">›</span>' +
  '</button>';
}

function closeSupplierProfileSheet() {
  const sheet = document.getElementById('supplierProfileSheet');
  if (!sheet) return;
  sheet.classList.remove('open');
  sheet.innerHTML = '';
}

function paintSupplierProfileDirectory() {
  const list = document.getElementById('supplierProfileList');
  if (!list) return;
  if (!mixDesignCanReview()) {
    list.innerHTML = '';
    return;
  }
  if (typeof db === 'undefined' || !db) {
    list.innerHTML = '<div class="mix-empty">Sign in to LabTrak to load company profiles.</div>';
    return;
  }
  if (window._supplierProfileTableReady === false) {
    list.innerHTML = '<div class="mix-empty">Shared company profiles need the company profile SQL. In Settings, choose Copy company profile SQL, paste it into the Supabase SQL editor, and click Run.</div>';
    return;
  }
  if (typeof _labtrakSourceState !== 'undefined' && _labtrakSourceState === 'error') {
    list.innerHTML = '<div class="mix-empty">Could not load company profiles from LabTrak.</div>';
    return;
  }
  const query = document.getElementById('supplier-profile-search')?.value || '';
  const library = supplierProfiles()
    .slice()
    .sort((a, b) => String(a.companyName || '').localeCompare(String(b.companyName || '')));
  const shown = library.filter(p => supplierProfileQueryMatch(p, query));
  if (!library.length) {
    list.innerHTML = '<div class="mix-empty">No plant has filled in a company profile yet.</div>';
    return;
  }
  if (!shown.length) {
    list.innerHTML = '<div class="mix-empty">Nothing matches that search.</div>';
    return;
  }
  list.innerHTML = shown.map(supplierProfileRowButton).join('');
}

async function renderSupplierCompanyTab() {
  applyMixDesignChrome();
  const supplier = currentUser?.role === 'supplier';
  const review = mixDesignCanReview();
  const editor = document.getElementById('supplierProfileEditor');
  const directory = document.getElementById('supplierProfileDirectory');
  const lead = document.getElementById('supplierCompanyLead');
  if (editor) editor.style.display = supplier ? '' : 'none';
  if (directory) directory.style.display = review ? '' : 'none';
  if (lead) {
    lead.textContent = supplier
      ? 'One profile for this plant. The logo prints on approved mix sheets.'
      : 'Open a plant to read the profile it saved.';
  }
  if (supplier) renderSupplierProfileForm();
  if (review) {
    try { await loadSupplierProfiles(); } catch (e) {}
    paintSupplierProfileDirectory();
  }
}

async function openSupplierProfileRow(plantKey) {
  if (!mixDesignCanReview()) return;
  try { await loadSupplierProfiles(); } catch (e) {}
  const profile = supplierProfileByKey(plantKey);
  const sheet = document.getElementById('supplierProfileSheet');
  if (!sheet) return;
  sheet.innerHTML = '<div class="mix-sheet-inner">' +
    '<button type="button" class="mix-sheet-back" onclick="closeSupplierProfileSheet()">‹ Company</button>' +
    '<h2 class="mix-detail-title">' + mixEsc((profile && profile.companyName) || 'Company') + '</h2>' +
    supplierProfileReadBlock(profile) +
    '</div>';
  sheet.classList.add('open');
  sheet.scrollTop = 0;
}

function supplierProfileProblems(draft) {
  const missing = [];
  if (!draft.companyName || draft.companyName.length > 120) missing.push('a company name');
  if (!draft.address || draft.address.length > 300) missing.push('an address');
  const digits = String(draft.phone || '').replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 20 || String(draft.phone || '').length > 40) missing.push('a phone number');
  if (!draft.email || draft.email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email)) missing.push('a valid email');
  if (!draft.contactName || draft.contactName.length > 80) missing.push('a primary contact');
  if (!supplierLogoSrc(draft.logoData)) missing.push('a logo');
  if (draft.yearsInService != null && (!Number.isInteger(draft.yearsInService) || draft.yearsInService < 0 || draft.yearsInService > 200)) {
    missing.push('years in service as a whole number from 0 to 200');
  }
  if ((draft.note || '').length > 500) missing.push('a shorter note');
  return missing;
}

function readSupplierLogo(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('Choose a logo.'));
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      reject(new Error('That logo is too large.'));
      return;
    }
    if (!/^image\/(png|jpeg|webp|gif|svg\+xml)$/.test(file.type || '')) {
      reject(new Error('Use a PNG, JPG, WEBP, GIF, or SVG logo.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read that logo.'));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxEdge = 480;
        const longest = Math.max(img.width || 1, img.height || 1);
        const scale = Math.min(1, maxEdge / longest);
        const w = Math.max(1, Math.round((img.width || 1) * scale));
        const h = Math.max(1, Math.round((img.height || 1) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Could not prepare that logo.'));
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        let hasAlpha = false;
        try {
          const pixels = ctx.getImageData(0, 0, w, h).data;
          for (let i = 3; i < pixels.length; i += 16) {
            if (pixels[i] < 250) { hasAlpha = true; break; }
          }
        } catch (e) {
          hasAlpha = true;
        }
        let out = '';
        try {
          out = hasAlpha ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.92);
          if (!hasAlpha) {
            const png = canvas.toDataURL('image/png');
            if (png.length < out.length) out = png;
          }
        } catch (e) {
          reject(new Error('Save the logo as a PNG or JPG.'));
          return;
        }
        if (!supplierLogoSrc(out)) {
          reject(new Error('That logo is too large. Use a simpler file.'));
          return;
        }
        resolve(out);
      };
      img.onerror = () => reject(new Error('Could not read that logo.'));
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

async function onSupplierLogoPicked(input) {
  const file = input && input.files && input.files[0];
  if (!file) return;
  try {
    _supplierLogoDraft = await readSupplierLogo(file);
    paintSupplierLogoPreview(_supplierLogoDraft);
    setSupplierActionMsg('supplierProfileMsg', '', '');
  } catch (e) {
    showToast(e.message || 'Could not use that logo.', 'error');
  }
}

function supplierProfileDraft() {
  const yearsRaw = (document.getElementById('sp_years')?.value || '').trim();
  let years = null;
  if (yearsRaw !== '') {
    const n = Number(yearsRaw);
    years = Number.isFinite(n) ? n : NaN;
  }
  return {
    plantKey: supplierPlantKey(),
    companyName: (document.getElementById('sp_company')?.value || '').trim(),
    address: (document.getElementById('sp_address')?.value || '').trim(),
    phone: (document.getElementById('sp_phone')?.value || '').trim(),
    email: (document.getElementById('sp_email')?.value || '').trim(),
    contactName: (document.getElementById('sp_contact')?.value || '').trim(),
    logoData: _supplierLogoDraft,
    yearsInService: years,
    note: (document.getElementById('sp_note')?.value || '').trim(),
    updatedBy: currentUser?.name || supplierPlantKey(),
    updatedAt: new Date().toISOString()
  };
}

async function saveSupplierProfile(event) {
  if (event && event.preventDefault) event.preventDefault();
  if (currentUser?.role !== 'supplier') {
    showToast('The plant fills in its own company profile.', 'error');
    return false;
  }
  const draft = supplierProfileDraft();
  if (!draft.plantKey) {
    showToast('Sign in as the plant before saving the company profile.', 'error');
    return false;
  }
  const problems = supplierProfileProblems(draft);
  if (problems.length) {
    const text = 'Add ' + problems.join(', ') + '.';
    setSupplierActionMsg('supplierProfileMsg', text, 'bad');
    showToast(text, 'error');
    return false;
  }
  const btn = document.getElementById('sp_save');
  if (btn) btn.disabled = true;
  rememberSupplierProfile(draft);
  let synced = !db;
  try {
    if (db && window._supplierProfileTableReady !== false) {
      const saved = await db.from('supplier_profiles').upsert(supplierProfileToRow(draft), { onConflict: 'plant_key' });
      if (saved.error) {
        if (mixTableMissing(saved.error)) {
          window._supplierProfileTableReady = false;
          synced = false;
        } else {
          throw saved.error;
        }
      } else {
        window._supplierProfileTableReady = true;
        synced = true;
      }
    }
  } catch (e) {
    console.warn('saveSupplierProfile:', e);
    if (btn) btn.disabled = false;
    const text = 'Saved on this browser. The shared profile did not update.';
    setSupplierActionMsg('supplierProfileMsg', text, 'bad');
    showToast(text, 'error');
    return false;
  }
  if (btn) btn.disabled = false;
  const text = synced
    ? 'Company profile saved for this plant.'
    : 'Saved on this browser until an admin runs the company profile SQL in Settings.';
  renderSupplierProfileForm();
  setSupplierActionMsg('supplierProfileMsg', text, synced ? 'ok' : 'wait');
  const note = document.getElementById('supplierProfileSyncNote');
  if (note && !synced) note.textContent = '';
  showToast(synced ? 'Company profile saved' : 'Saved on this browser', synced ? 'success' : 'info');
  return false;
}

async function loadSupplierProfiles() {
  if (typeof db === 'undefined' || !db) {
    setLabtrakSourceUnreachable('The lab database is not configured.');
    return [];
  }
  try {
    await pushLeftoverSupplierProfiles();
    let remote;
    try {
      remote = await fetchAllLabtrakRows(() => db.from('supplier_profiles').select('*'), null, 'plant_key');
    } catch (tableErr) {
      if (mixTableMissing(tableErr) && !labtrakActorColumnMissing(tableErr)) {
        window._supplierProfileTableReady = false;
        return supplierProfiles();
      }
      throw tableErr;
    }
    window._supplierProfileTableReady = true;
    const map = {};
    (remote || []).forEach(row => {
      const profile = supplierProfileFromRow(row);
      if (!profile) return;
      map[profile.plantKey] = row;
    });
    writeSupplierProfileMap(map);
    if (document.getElementById('csub-company')?.style.display !== 'none') {
      renderSupplierProfileForm();
      if (typeof paintSupplierProfileDirectory === 'function') paintSupplierProfileDirectory();
    }
    setLabtrakSourceState('ok');
    return supplierProfiles();
  } catch (e) {
    console.warn('loadSupplierProfiles:', e);
    setLabtrakSourceUnreachable(e);
    return [];
  }
}

// ══════════════════════════════════════════════════════════════
// MIX DESIGNS
// Saved locally and shared in the mix_designs table.
// Until that table exists, designs stay in lab_spec_config id mix_designs.
// A pour copies the fields. It never writes back to the design.
// ══════════════════════════════════════════════════════════════
const MIX_DESIGN_KEY = 'labtrak_mix_designs';
const MIX_DESIGN_ROW_ID = 'mix_designs';
let _mixEditingId = null;
let mixLibraryStatus = 'all';

const MIX_MAT_FIELDS = [
  ['cement1', 'md_cement1', 'ci_cement1', 'text'],
  ['cement1Pct', 'md_cement1_pct', 'ci_cement1_pct', 'num'],
  ['cement2', 'md_cement2', 'ci_cement2', 'text'],
  ['cement2Pct', 'md_cement2_pct', 'ci_cement2_pct', 'num'],
  ['cement3', 'md_cement3', 'ci_cement3', 'text'],
  ['cement3Pct', 'md_cement3_pct', 'ci_cement3_pct', 'num'],
  ['admix1', 'md_admix1', 'ci_admix1', 'text'],
  ['admix1Oz', 'md_admix1_oz', 'ci_admix1_oz', 'num'],
  ['admix2', 'md_admix2', 'ci_admix2', 'text'],
  ['admix2Oz', 'md_admix2_oz', 'ci_admix2_oz', 'num'],
  ['admix3', 'md_admix3', 'ci_admix3', 'text'],
  ['admix3Oz', 'md_admix3_oz', 'ci_admix3_oz', 'num'],
  ['admix4', 'md_admix4', 'ci_admix4', 'text'],
  ['admix4Oz', 'md_admix4_oz', 'ci_admix4_oz', 'num'],
  ['aea', 'md_aea', 'ci_aea', 'text'],
  ['aeaOz', 'md_aea_oz', 'ci_aea_oz', 'num'],
  ['water', 'md_water', 'ci_water', 'text'],
  ['fineAgg', 'md_fine_agg', 'ci_fine_agg', 'text'],
  ['coarseAgg', 'md_coarse_agg', 'ci_coarse_agg', 'text'],
  ['fibers', 'md_fibers', 'ci_fibers', 'text']
];

function mixEsc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function mixNum(value) {
  if (value === '' || value == null) return null;
  const n = typeof value === 'number' ? value : parseFloat(value);
  return Number.isFinite(n) ? n : null;
}

function mixField(id) {
  const el = document.getElementById(id);
  return el ? String(el.value || '').trim() : '';
}

function blankMixMaterials() {
  const materials = {};
  MIX_MAT_FIELDS.forEach(([key, , , kind]) => { materials[key] = kind === 'num' ? null : ''; });
  return materials;
}

function normalizeMixMaterials(raw) {
  const materials = blankMixMaterials();
  const src = raw && typeof raw === 'object' ? raw : {};
  MIX_MAT_FIELDS.forEach(([key, , , kind]) => {
    materials[key] = kind === 'num' ? mixNum(src[key]) : String(src[key] == null ? '' : src[key]).trim();
  });
  return materials;
}

function normalizeMixDesign(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim();
  const name = String(raw.name || '').trim();
  if (!id || !name) return null;
  const status = raw.status === 'approved' || raw.status === 'rejected' ? raw.status : 'pending';
  return {
    id,
    name,
    supplier: String(raw.supplier || '').trim(),
    concreteClass: String(raw.concreteClass || '').trim(),
    requiredFc: mixNum(raw.requiredFc),
    cementSks: String(raw.cementSks || '').trim(),
    plant: String(raw.plant || '').trim(),
    corrFactor: String(raw.corrFactor || '').trim(),
    materials: normalizeMixMaterials(raw.materials),
    status,
    reviewNote: String(raw.reviewNote || ''),
    submittedBy: String(raw.submittedBy || ''),
    ownerId: String(raw.ownerId || ''),
    reviewedBy: String(raw.reviewedBy || ''),
    reviewedAt: raw.reviewedAt || '',
    createdAt: raw.createdAt || '',
    updatedAt: raw.updatedAt || raw.createdAt || '',
    batchTargets: (raw.batchTargets && typeof raw.batchTargets === 'object')
      ? raw.batchTargets
      : ((raw.batch_targets && typeof raw.batch_targets === 'object') ? raw.batch_targets : null)
  };
}

function readMixDesignDoc() {
  try {
    const raw = JSON.parse(localStorage.getItem(MIX_DESIGN_KEY) || 'null');
    if (raw && Array.isArray(raw.designs)) {
      return { designs: raw.designs.map(normalizeMixDesign).filter(Boolean) };
    }
  } catch (e) {}
  return { designs: [] };
}

const MIX_DESIGN_UNSYNCED_KEY = 'labtrak_unsynced_mix_ids';

function readUnsyncedMixDesignIds() {
  try {
    const raw = JSON.parse(localStorage.getItem(MIX_DESIGN_UNSYNCED_KEY) || '[]');
    return new Set(Array.isArray(raw) ? raw.filter(Boolean) : []);
  } catch (e) {
    return new Set();
  }
}

function markUnsyncedMixDesignIds(ids) {
  const set = readUnsyncedMixDesignIds();
  (ids || []).forEach(id => { if (id) set.add(id); });
  try { localStorage.setItem(MIX_DESIGN_UNSYNCED_KEY, JSON.stringify([...set])); } catch (e) {}
}

function clearUnsyncedMixDesignIds(ids) {
  const set = readUnsyncedMixDesignIds();
  (ids || []).forEach(id => { if (id) set.delete(id); });
  try { localStorage.setItem(MIX_DESIGN_UNSYNCED_KEY, JSON.stringify([...set])); } catch (e) {}
}

function writeMixDesignDoc(designs) {
  localStorage.setItem(MIX_DESIGN_KEY, JSON.stringify({
    designs: designs.map(normalizeMixDesign).filter(Boolean),
    updatedAt: new Date().toISOString()
  }));
}

function mixDesigns() {
  if (typeof _labtrakSourceState !== 'undefined' && _labtrakSourceState === 'error') return [];
  return readMixDesignDoc().designs;
}

function mergeMixDesigns(local, remote) {
  const byId = new Map();
  (remote || []).forEach(item => {
    const design = normalizeMixDesign(item);
    if (design) byId.set(design.id, design);
  });
  (local || []).forEach(item => {
    const design = normalizeMixDesign(item);
    if (!design) return;
    const prev = byId.get(design.id);
    if (!prev || String(design.updatedAt || '') >= String(prev.updatedAt || '')) byId.set(design.id, design);
  });
  return [...byId.values()];
}

function mixDesignStamp(list) {
  return (list || []).map(d => d.id + '@' + (d.updatedAt || '')).sort().join('|');
}

function mixDesignCanReview() {
  const role = currentUser?.role || '';
  return role === 'admin' || role === 'section_admin' || role === 'concrete';
}

function mixDesignCanSubmit() {
  return mixDesignCanReview() || currentUser?.role === 'supplier';
}

function mixDesignVisible(design) {
  if (!design) return false;
  if (mixDesignCanReview()) return true;
  // Field, lab, and other staff roles can view approved mixes (matches mix_designs_approved_read RLS).
  if (currentUser?.role && currentUser.role !== 'supplier' && design.status === 'approved') return true;
  // Suppliers already receive company-scoped rows from mix_designs RLS.
  return currentUser?.role === 'supplier';
}

function mixDesignCanEdit(design) {
  if (!design || design.status === 'approved') return false;
  if (mixDesignCanReview()) return true;
  return currentUser?.role === 'supplier' && design.ownerId === currentUser.id;
}

function mixDesignOwnerId(existing) {
  if (existing && existing.ownerId) return existing.ownerId;
  if (currentUser?.role === 'supplier') return supplierPlantKey() || currentUser.id || '';
  const plant = mixField('md_plant').toLowerCase();
  const supplier = mixField('md_supplier').toLowerCase();
  const rows = Object.values(readSupplierProfileMap());
  const plantHit = rows.find(p => String((p && (p.plant_key || p.plantKey)) || '').trim().toLowerCase() === plant);
  if (plant && plantHit) return String(plantHit.plant_key || plantHit.plantKey);
  const nameHits = rows.filter(p => {
    const n = String((p && (p.company_name || p.companyName)) || '').trim().toLowerCase();
    return n && n === supplier;
  });
  const companies = {};
  nameHits.forEach(p => {
    companies[String(p.company_id || p.companyId || p.plant_key || p.plantKey || '')] = p;
  });
  if (Object.keys(companies).length === 1) {
    return String(nameHits[0].plant_key || nameHits[0].plantKey || '');
  }
  return currentUser?.id || '';
}

function applyMixDesignChrome() {
  const supplier = currentUser?.role === 'supplier';
  ['intake', 'log', 'break', 'report'].forEach(tab => {
    const btn = document.getElementById('ctab-' + tab);
    if (btn) btn.style.display = supplier ? 'none' : '';
  });
  const approvedTab = document.getElementById('ctab-approved');
  if (approvedTab) approvedTab.style.display = supplier ? '' : 'none';
  const portalTab = document.getElementById('ctab-portal');
  if (portalTab) portalTab.style.display = supplier ? '' : 'none';
  const ticketsTab = document.getElementById('ctab-tickets');
  if (ticketsTab) ticketsTab.style.display = supplier ? '' : 'none';
  const companyTab = document.getElementById('ctab-company');
  if (companyTab) companyTab.style.display = supplier ? '' : 'none';
  const mixCompaniesBtn = document.getElementById('btnMixCompanies');
  if (mixCompaniesBtn) mixCompaniesBtn.style.display = (!supplier && mixDesignCanReview()) ? '' : 'none';
  const companyBackBtn = document.getElementById('btnCompanyBackToMixes');
  if (companyBackBtn) companyBackBtn.style.display = (!supplier && mixDesignCanReview()) ? '' : 'none';
  const guide = document.getElementById('btnConcreteGuidedTabs');
  if (guide) guide.style.display = supplier ? 'none' : '';
  const approveNow = document.getElementById('md_approve_now');
  if (approveNow) approveNow.style.display = mixDesignCanReview() ? '' : 'none';
  const addBtn = document.querySelector('#csub-mixes .mix-phone-add');
  if (addBtn) addBtn.style.display = mixDesignCanSubmit() ? '' : 'none';
  const approvedChip = document.querySelector('#md-status-chips button[data-status="approved"]');
  if (approvedChip) approvedChip.style.display = '';
  const note = document.getElementById('mixDesignFormNote');
  if (note) {
    note.textContent = supplier
      ? 'Approved designs stay on Mixes and in the e-ticket Mix Design ID list. You can still submit a new design.'
      : 'An approved design fills a new pour. The pour keeps its own copy, so editing the pour does not change the design.';
  }
  const app = document.getElementById('app');
  if (app) app.classList.toggle('supplier-mode', supplier);
}

function refreshApprovedMixDropdown() {
  const sel = document.getElementById('ci_mix_pick');
  if (!sel) return;
  const current = sel.value;
  const approved = mixDesigns()
    .filter(d => d.status === 'approved')
    .sort((a, b) => a.name.localeCompare(b.name));
  sel.innerHTML = '<option value="">Approved design…</option>' + approved.map(d => {
    const bits = [d.name, d.supplier].filter(Boolean);
    return '<option value="' + mixEsc(d.id) + '">' + mixEsc(bits.join(' · ')) + '</option>';
  }).join('');
  if (current && approved.some(d => d.id === current)) sel.value = current;
}

function openConcreteMaterialsPanel() {
  const body = document.getElementById('ci_materials_body');
  const toggle = document.getElementById('ci_materials_toggle');
  if (body) body.style.display = '';
  const arrow = toggle?.querySelector('.toggle-arrow');
  if (arrow) arrow.textContent = '▾';
}

function applyApprovedMixDesign(id) {
  const design = mixDesigns().find(d => d.id === id && d.status === 'approved');
  if (!design) return;
  const setVal = (elId, value) => {
    const el = document.getElementById(elId);
    if (el) el.value = value == null ? '' : String(value);
  };
  setVal('ci_mix_design', design.name);
  setVal('ci_supplier', design.supplier);
  setVal('ci_class', design.concreteClass);
  setVal('ci_required_fc', design.requiredFc == null ? '' : design.requiredFc);
  setVal('ci_cement_sks', design.cementSks);
  setVal('ci_plant', design.plant);
  setVal('ci_corr_factor', design.corrFactor);
  const materials = design.materials || {};
  MIX_MAT_FIELDS.forEach(([key, , intakeId]) => setVal(intakeId, materials[key]));
  openConcreteMaterialsPanel();
  showToast(design.name + ' filled in. Enter the pour details.', 'success');
}

function readMixMaterialsFromForm() {
  const materials = blankMixMaterials();
  MIX_MAT_FIELDS.forEach(([key, formId, , kind]) => {
    materials[key] = kind === 'num' ? mixNum(mixField(formId)) : mixField(formId);
  });
  return materials;
}

function clearMixDesignForm() {
  _mixEditingId = null;
  ['md_name', 'md_supplier', 'md_class', 'md_required_fc', 'md_cement_sks', 'md_plant', 'md_corr_factor']
    .forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  MIX_MAT_FIELDS.forEach(([, formId]) => { const el = document.getElementById(formId); if (el) el.value = ''; });
  const title = document.getElementById('mixDesignFormTitle');
  if (title) title.textContent = 'New mix design';
  const banner = document.getElementById('md_review_banner');
  if (banner) { banner.style.display = 'none'; banner.textContent = ''; }
}

function editMixDesign(id) {
  const design = mixDesigns().find(d => d.id === id);
  if (!design || !mixDesignCanEdit(design)) {
    showToast('Approved designs stay locked. Send one back to edit it.', 'info');
    return;
  }
  _mixEditingId = design.id;
  const setVal = (elId, value) => {
    const el = document.getElementById(elId);
    if (el) el.value = value == null ? '' : String(value);
  };
  setVal('md_name', design.name);
  setVal('md_supplier', design.supplier);
  setVal('md_class', design.concreteClass);
  setVal('md_required_fc', design.requiredFc);
  setVal('md_cement_sks', design.cementSks);
  setVal('md_plant', design.plant);
  setVal('md_corr_factor', design.corrFactor);
  MIX_MAT_FIELDS.forEach(([key, formId]) => setVal(formId, design.materials?.[key]));
  const title = document.getElementById('mixDesignFormTitle');
  if (title) title.textContent = 'Edit mix design';
  const banner = document.getElementById('md_review_banner');
  if (banner) {
    if (design.reviewNote) {
      banner.style.display = '';
      banner.textContent = (design.status === 'rejected' ? 'Sent back: ' : 'Note: ') + design.reviewNote;
    } else {
      banner.style.display = 'none';
      banner.textContent = '';
    }
  }
  closeMixDetail();
  const sheet = document.getElementById('mixDesignFormCard');
  if (sheet) { sheet.classList.add('open'); sheet.scrollTop = 0; }
}

function setMixLibraryStatus(status) {
  mixLibraryStatus = status || 'all';
  document.querySelectorAll('#md-status-chips button').forEach(btn => {
    btn.classList.toggle('on', btn.dataset.status === mixLibraryStatus);
  });
  renderMixDesignLibrary();
}

function openMixDesignForm() {
  if (!mixDesignCanSubmit()) return;
  clearMixDesignForm();
  const sheet = document.getElementById('mixDesignFormCard');
  if (sheet) { sheet.classList.add('open'); sheet.scrollTop = 0; }
}

function closeMixDesignForm() {
  const sheet = document.getElementById('mixDesignFormCard');
  if (sheet) sheet.classList.remove('open');
}

function closeMixDetail() {
  const sheet = document.getElementById('mixDetailSheet');
  if (!sheet) return;
  sheet.classList.remove('open');
  sheet.innerHTML = '';
}

async function openMixRow(id) {
  try { await loadSupplierProfiles(); } catch (e) {}
  const design = mixDesigns().find(d => d.id === id);
  if (!design || !mixDesignVisible(design)) return;
  if (design.status === 'approved' && currentUser?.role === 'supplier') {
    openMixApproval(id);
    return;
  }
  const sheet = document.getElementById('mixDetailSheet');
  if (!sheet) return;
  const safeId = mixEsc(design.id);
  const statusLabel = design.status === 'rejected' ? 'Sent back' : (design.status === 'approved' ? 'Approved' : 'Pending');
  const rows = [
    ['Supplier', design.supplier],
    ['Class', design.concreteClass ? ('Class ' + design.concreteClass) : ''],
    ["Required f'c", design.requiredFc ? (Number(design.requiredFc).toLocaleString() + ' psi') : ''],
    ['Cement', design.cementSks ? (design.cementSks + ' SKS/CY') : ''],
    ['Plant', design.plant],
    ['Corr. factor', design.corrFactor],
    ['Products', mixProductLine(design)],
    ['Submitted by', design.submittedBy],
    ['Status', statusLabel]
  ].filter(([, value]) => value != null && String(value).trim() !== '');
  const actions = [];
  if (design.status === 'approved') actions.push('<button class="btn btn-primary" type="button" onclick="openMixApproval(\'' + safeId + '\')">View approval</button>');
  if (mixDesignCanReview() && design.status !== 'approved') actions.push('<button class="btn btn-primary" type="button" onclick="reviewMixDesign(\'' + safeId + '\',\'approved\')">Approve</button>');
  if (mixDesignCanReview() && design.status !== 'rejected') actions.push('<button class="btn btn-ghost" type="button" onclick="reviewMixDesign(\'' + safeId + '\',\'rejected\')">Send back</button>');
  if (mixDesignCanEdit(design)) {
    actions.push('<button class="btn btn-ghost" type="button" onclick="editMixDesign(\'' + safeId + '\')">Edit</button>');
    actions.push('<button class="btn btn-danger-ghost" type="button" onclick="deleteMixDesign(\'' + safeId + '\')">Remove</button>');
  }
  const note = mixDesignCanReview()
    ? '<div class="form-group" style="margin-top:14px;"><label>Note if you send this back</label><input id="md_note_' + safeId + '" value="' + mixEsc(design.reviewNote || '') + '"></div>'
    : (design.reviewNote ? '<div class="mix-detail-row"><span>Note</span><strong>' + mixEsc(design.reviewNote) + '</strong></div>' : '');
  sheet.innerHTML = '<div class="mix-sheet-inner">' +
    '<button type="button" class="mix-sheet-back" onclick="closeMixDetail()">‹ Mix designs</button>' +
    '<h2 class="mix-detail-title">' + mixEsc(design.name) + '</h2>' +
    supplierProfileReadBlock(supplierProfileForDesign(design)) +
    rows.map(([label, value]) => '<div class="mix-detail-row"><span>' + mixEsc(label) + '</span><strong>' + mixEsc(value) + '</strong></div>').join('') +
    note +
    (actions.length ? '<div class="mix-detail-actions">' + actions.join('') + '</div>' : '') +
    '</div>';
  sheet.classList.add('open');
  sheet.scrollTop = 0;
}

function mixDesignToRow(design) {
  return labtrakStampRow({
    id: design.id,
    name: design.name,
    supplier: design.supplier,
    concrete_class: design.concreteClass,
    required_fc: design.requiredFc,
    cement_sks: design.cementSks,
    plant: design.plant,
    corr_factor: design.corrFactor,
    materials: design.materials || {},
    status: design.status,
    review_note: design.reviewNote || '',
    submitted_by: design.submittedBy || '',
    owner_id: design.ownerId || '',
    reviewed_by: design.reviewedBy || '',
    reviewed_at: design.reviewedAt || null,
    created_at: design.createdAt || new Date().toISOString(),
    updated_at: design.updatedAt || new Date().toISOString(),
    created_by: design.createdBy || design.created_by || '',
    updated_by: design.updatedBy || design.updated_by || '',
    batch_targets: design.batchTargets || null
  }, !design.createdAt && !design.created_by);
}

function mixDesignFromRow(row) {
  if (!row || typeof row !== 'object') return null;
  return normalizeMixDesign({
    id: row.id,
    name: row.name,
    supplier: row.supplier,
    concreteClass: row.concrete_class,
    requiredFc: row.required_fc,
    cementSks: row.cement_sks,
    plant: row.plant,
    corrFactor: row.corr_factor,
    materials: row.materials,
    status: row.status,
    reviewNote: row.review_note,
    submittedBy: row.submitted_by,
    ownerId: row.owner_id,
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    batchTargets: row.batch_targets
  });
}

function mixTableMissing(error) {
  if (!error) return false;
  const msg = (error.message || '').toLowerCase();
  return error.code === '42P01' || error.code === 'PGRST205' || msg.includes('does not exist') || msg.includes('could not find the table') || msg.includes('schema cache');
}

function mixDesignRowsToWrite(designs) {
  const list = (designs || []).map(normalizeMixDesign).filter(Boolean);
  if (mixDesignCanReview()) return list;
  if (currentUser?.role === 'supplier') {
    return list.filter(d => d.ownerId === currentUser.id && d.status !== 'approved');
  }
  return [];
}

function showMixDesignDbNote() {
  const note = document.getElementById('mixDesignDbNote');
  if (!note) return;
  const role = currentUser?.role || '';
  const show = window._mixTableReady === false && (role === 'admin' || role === 'section_admin');
  note.style.display = show ? '' : 'none';
}

function mixDesignsChangedIds(previous, next) {
  const prevById = new Map((previous || []).map(d => [d.id, d]));
  const changed = [];
  (next || []).forEach(d => {
    const old = prevById.get(d.id);
    if (!old || JSON.stringify(old) !== JSON.stringify(d)) changed.push(d.id);
  });
  return changed;
}

async function persistMixDesigns(designs, opts) {
  const previous = mixDesigns();
  const options = opts && typeof opts === 'object' ? opts : {};
  let next = (designs || []).map(normalizeMixDesign).filter(Boolean);
  const upsertIds = Array.isArray(options.upsertIds) ? options.upsertIds : mixDesignsChangedIds(previous, next);
  const deleteIds = Array.isArray(options.deleteIds)
    ? options.deleteIds
    : (previous || []).filter(p => !next.some(n => n.id === p.id) && mixDesignCanEdit(p)).map(d => d.id);
  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (typeof db === 'undefined' || !db || isOffline) {
    writeMixDesignDoc(next);
    if (upsertIds.length) markUnsyncedMixDesignIds(upsertIds);
    if (deleteIds.length) clearUnsyncedMixDesignIds(deleteIds);
    renderMixDesignLibrary();
    refreshApprovedMixDropdown();
    return false;
  }
  try {
    if (window._mixTableReady !== false) {
      const saved = await saveMixDesignRows(previous, next, { upsertIds, deleteIds });
      if (saved === 'missing') {
        window._mixTableReady = false;
      } else {
        window._mixTableReady = true;
        writeMixDesignDoc(next);
        clearUnsyncedMixDesignIds(upsertIds.concat(deleteIds));
        renderMixDesignLibrary();
        refreshApprovedMixDropdown();
        return saved;
      }
    }
    const blobOk = await persistMixDesignBlob(next);
    if (blobOk) {
      writeMixDesignDoc(next);
      clearUnsyncedMixDesignIds(upsertIds.concat(deleteIds));
      renderMixDesignLibrary();
      refreshApprovedMixDropdown();
    }
    return blobOk;
  } catch (e) {
    console.warn('persistMixDesigns:', e);
    if (options.revertOnError) {
      writeMixDesignDoc(previous);
      renderMixDesignLibrary();
      refreshApprovedMixDropdown();
    }
    return false;
  }
}

async function saveMixDesignRows(previous, next, opts) {
  const options = opts && typeof opts === 'object' ? opts : {};
  const upsertIdSet = Array.isArray(options.upsertIds)
    ? new Set(options.upsertIds)
    : new Set(mixDesignsChangedIds(previous, next));
  const candidates = (next || []).filter(d => d && upsertIdSet.has(d.id));
  const rows = mixDesignRowsToWrite(candidates).map(mixDesignToRow);
  if (rows.length) {
    let saved = await db.from('mix_designs').upsert(rows, { onConflict: 'id' });
    if (saved.error && labtrakActorColumnMissing(saved.error)) {
      saved = await db.from('mix_designs').upsert(rows.map(labtrakStripActorCols), { onConflict: 'id' });
    }
    if (saved.error) {
      if (mixTableMissing(saved.error) && !labtrakActorColumnMissing(saved.error)) return 'missing';
      throw saved.error;
    }
  }
  const deleteIds = Array.isArray(options.deleteIds)
    ? options.deleteIds
    : (previous || []).filter(p => !next.some(n => n.id === p.id) && mixDesignCanEdit(p)).map(d => d.id);
  if (deleteIds.length) {
    const deleted = await db.from('mix_designs').delete().in('id', deleteIds);
    if (deleted.error) {
      if (mixTableMissing(deleted.error)) return 'missing';
      throw deleted.error;
    }
  }
  return true;
}

async function persistMixDesignBlob(next) {
  const { data, error } = await db.from('lab_spec_config').select('config').eq('id', MIX_DESIGN_ROW_ID).maybeSingle();
  if (error) throw error;
  const remote = Array.isArray(data?.config?.designs) ? data.config.designs : [];
  const merged = mergeMixDesigns(next, remote);
  writeMixDesignDoc(merged);
  const saved = await db.from('lab_spec_config').upsert({
    id: MIX_DESIGN_ROW_ID,
    config: { designs: merged },
    updated_at: new Date().toISOString(),
    updated_by: currentUser?.name || currentUser?.id || ''
  }, { onConflict: 'id' });
  if (saved.error) throw saved.error;
  renderMixDesignLibrary();
  refreshApprovedMixDropdown();
  return true;
}

async function loadMixDesigns() {
  const local = mixDesigns();
  if (typeof db === 'undefined' || !db) {
    renderMixDesignLibrary();
    refreshApprovedMixDropdown();
    setLabtrakSourceUnreachable('The lab database is not configured.');
    return [];
  }
  try {
    await pushLeftoverMixDesigns();
    let remoteAll;
    try {
      remoteAll = await fetchAllLabtrakRows(() => db.from('mix_designs').select('*'));
    } catch (tableErr) {
      if (mixTableMissing(tableErr) && !labtrakActorColumnMissing(tableErr)) {
        window._mixTableReady = false;
        return loadMixDesignsFromConfig(local);
      }
      throw tableErr;
    }
    window._mixTableReady = true;
    const pending = {};
    if (_mixEditingId) {
      const editing = local.find(d => d && d.id === _mixEditingId);
      if (editing) pending[editing.id] = editing;
    }
    const working = buildLabtrakWorkingList(
      (remoteAll || []).map(mixDesignFromRow).filter(Boolean),
      pending,
      new Set()
    );
    // RLS returns the supplier's whole company (all its plants); editing still
    // stays with the owning plant (mixDesignCanEdit checks ownerId).
    const remote = working;
    writeMixDesignDoc(remote);
    renderMixDesignLibrary();
    refreshApprovedMixDropdown();
    setLabtrakSourceState('ok');
    return mixDesigns();
  } catch (e) {
    console.warn('loadMixDesigns:', e);
    setLabtrakSourceUnreachable(e);
    renderMixDesignLibrary();
    refreshApprovedMixDropdown();
    return [];
  }
}

async function loadMixDesignsFromConfig(local) {
  try {
    const { data, error } = await db.from('lab_spec_config').select('config').eq('id', MIX_DESIGN_ROW_ID).maybeSingle();
    if (error) throw error;
    const hasRemote = !!(data?.config && Array.isArray(data.config.designs));
    const remote = hasRemote ? data.config.designs : [];
    const merged = mergeMixDesigns(local, remote);
    writeMixDesignDoc(merged);
    renderMixDesignLibrary();
    refreshApprovedMixDropdown();
    if (!hasRemote || mixDesignStamp(merged) !== mixDesignStamp(remote.map(normalizeMixDesign).filter(Boolean))) {
      await persistMixDesignBlob(merged);
    }
    return mixDesigns();
  } catch (e) {
    console.warn('loadMixDesigns:', e);
    renderMixDesignLibrary();
    refreshApprovedMixDropdown();
    return local;
  }
}

async function saveMixDesign(approveNow) {
  if (!mixDesignCanSubmit()) {
    showToast('Concrete staff and suppliers submit mix designs.', 'error');
    return;
  }
  const name = mixField('md_name');
  const supplier = mixField('md_supplier');
  if (name.length < 2) { showToast('Name the mix design', 'error'); return; }
  if (!supplier) { showToast('Supplier is required', 'error'); return; }
  const existing = _mixEditingId ? mixDesigns().find(d => d.id === _mixEditingId) : null;
  if (existing && !mixDesignCanEdit(existing)) {
    showToast('Approved designs stay locked. Send it back to edit.', 'error');
    return;
  }
  const approve = !!(approveNow && mixDesignCanReview());
  const now = new Date().toISOString();
  const record = {
    id: existing?.id || ('md_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)),
    name,
    supplier,
    concreteClass: mixField('md_class'),
    requiredFc: mixNum(mixField('md_required_fc')),
    cementSks: mixField('md_cement_sks'),
    plant: mixField('md_plant'),
    corrFactor: mixField('md_corr_factor'),
    materials: readMixMaterialsFromForm(),
    status: approve ? 'approved' : 'pending',
    reviewNote: existing?.reviewNote || '',
    submittedBy: existing?.submittedBy || currentUser?.name || '',
    ownerId: mixDesignOwnerId(existing),
    reviewedBy: approve ? (currentUser?.name || '') : (existing?.reviewedBy || ''),
    reviewedAt: approve ? now : (existing?.reviewedAt || ''),
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    batchTargets: existing?.batchTargets ?? null
  };
  const designs = mixDesigns();
  const next = existing ? designs.map(d => d.id === record.id ? record : d) : [record, ...designs];
  const hasOnlineDb = typeof db !== 'undefined' && !!db && (typeof navigator === 'undefined' || navigator.onLine !== false);
  const shared = await persistMixDesigns(next, { upsertIds: [record.id], revertOnError: hasOnlineDb });
  if (!shared && hasOnlineDb) {
    showToast('Could not save mix design to the database. Your entries are still in the form.', 'error');
    return;
  }
  clearMixDesignForm();
  closeMixDesignForm();
  showToast(approve ? (shared ? 'Mix design approved' : 'Approved on this browser') : (shared ? 'Mix design submitted' : 'Saved on this browser'), shared ? 'success' : 'info');
}

async function reviewMixDesign(id, status) {
  if (!mixDesignCanReview()) return;
  const existing = mixDesigns().find(d => d.id === id);
  if (!existing) return;
  const noteEl = document.getElementById('md_note_' + id);
  const note = status === 'rejected' ? String(noteEl?.value || existing.reviewNote || '').trim() : (existing.reviewNote || '');
  if (status === 'rejected' && !note) {
    showToast('Add a note so the supplier knows what to change', 'error');
    if (noteEl) noteEl.focus();
    return;
  }
  const now = new Date().toISOString();
  const record = {
    ...existing,
    status,
    reviewNote: status === 'approved' ? '' : note,
    reviewedBy: currentUser?.name || '',
    reviewedAt: now,
    updatedAt: now
  };
  const shared = await persistMixDesigns(mixDesigns().map(d => d.id === id ? record : d), { upsertIds: [id], revertOnError: true });
  if (_mixEditingId === id) clearMixDesignForm();
  closeMixDetail();
  showToast(status === 'approved' ? 'Mix design approved' : 'Sent back', shared ? 'success' : 'info');
}

async function deleteMixDesign(id) {
  const design = mixDesigns().find(d => d.id === id);
  if (!design || !mixDesignCanEdit(design)) return;
  if (!confirm('Remove ' + design.name + '?')) return;
  const shared = await persistMixDesigns(mixDesigns().filter(d => d.id !== id), { deleteIds: [id], revertOnError: true });
  if (_mixEditingId === id) {
    clearMixDesignForm();
    closeMixDesignForm();
  }
  closeMixDetail();
  showToast(shared ? 'Mix design removed' : 'Removed on this browser', shared ? 'success' : 'info');
}

function mixDesignSearchText(design) {
  const materials = design.materials || {};
  const bits = [
    design.id, design.name, design.supplier, design.concreteClass, design.requiredFc,
    design.cementSks, design.plant, design.corrFactor, design.status,
    design.status === 'rejected' ? 'sent back' : '',
    design.submittedBy, design.reviewedBy, design.reviewNote
  ];
  Object.keys(materials).forEach(key => bits.push(materials[key]));
  return bits.filter(value => value != null && String(value).trim() !== '').join(' ').toLowerCase();
}

function mixDesignQueryMatch(design, query) {
  const parts = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!parts.length) return true;
  const hay = mixDesignSearchText(design);
  return parts.every(part => hay.includes(part));
}

function mixProductLine(design) {
  const materials = design.materials || {};
  return ['cement1', 'cement2', 'cement3', 'admix1', 'admix2', 'admix3', 'admix4', 'aea', 'fineAgg', 'coarseAgg', 'water', 'fibers']
    .map(key => materials[key])
    .filter(value => value != null && String(value).trim() !== '')
    .join(' · ');
}

function mixRowButton(design, action) {
  const safeId = mixEsc(design.id);
  const meta = [design.supplier, design.concreteClass ? ('Class ' + design.concreteClass) : '', design.requiredFc ? (Number(design.requiredFc).toLocaleString() + ' psi') : '', design.plant].filter(Boolean).join(' · ');
  const products = mixProductLine(design);
  const label = { pending: 'Pending', approved: 'Approved', rejected: 'Sent back' };
  return '<button type="button" class="mix-row" onclick="' + action + '(\'' + safeId + '\')">' +
    '<div class="mix-row-main">' +
      '<div class="mix-row-name">' + mixEsc(design.name) + '</div>' +
      (meta ? '<div class="mix-row-sub">' + mixEsc(meta) + '</div>' : '') +
      (products ? '<div class="mix-row-products">' + mixEsc(products) + '</div>' : '') +
    '</div>' +
    '<span class="mix-pill ' + mixEsc(design.status || '') + '">' + (label[design.status] || 'Pending') + '</span>' +
    '<span class="mix-chevron" aria-hidden="true">›</span>' +
  '</button>';
}

function renderMixDesignLibrary() {
  applyMixDesignChrome();
  showMixDesignDbNote();
  if (typeof renderConcreteHub === 'function') renderConcreteHub();
  const list = document.getElementById('mixDesignList');
  if (!list) return;
  document.querySelectorAll('#md-status-chips button').forEach(btn => {
    btn.classList.toggle('on', btn.dataset.status === mixLibraryStatus);
  });
  const rank = { pending: 0, rejected: 1, approved: 2 };
  const query = document.getElementById('md-search')?.value || '';
  const status = mixLibraryStatus || 'all';
  const library = mixDesigns()
    .filter(mixDesignVisible)
    .sort((a, b) => (rank[a.status] - rank[b.status]) || String(b.updatedAt).localeCompare(String(a.updatedAt)));
  const designs = library.filter(d => (status === 'all' || d.status === status) && mixDesignQueryMatch(d, query));
  const count = document.getElementById('md-search-count');
  const filtering = status !== 'all' || String(query).trim() !== '';
  if (count) {
    if (!library.length) count.textContent = 'None yet';
    else if (!filtering) count.textContent = library.length + (library.length === 1 ? ' design' : ' designs');
    else count.textContent = designs.length + ' of ' + library.length;
  }
  if (!library.length) {
    list.innerHTML = mixDesignCanSubmit()
      ? '<div class="mix-empty">No mix designs yet. Tap + to add one.</div>'
      : '<div class="mix-empty">No approved mix designs yet.</div>';
    return;
  }
  if (!designs.length) {
    list.innerHTML = '<div class="mix-empty">Nothing matches that search.</div>';
    return;
  }
  list.innerHTML = designs.map(d => mixRowButton(d, 'openMixRow')).join('');
}

function supplierApprovedMixes() {
  return mixDesigns()
    .filter(d => d.status === 'approved' && mixDesignVisible(d))
    .sort((a, b) => String(b.reviewedAt || b.updatedAt).localeCompare(String(a.reviewedAt || a.updatedAt)));
}

function renderApprovedMixes() {
  applyMixDesignChrome();
  const list = document.getElementById('approvedMixList');
  if (!list) return;
  const library = supplierApprovedMixes();
  const query = document.getElementById('approved-mix-search')?.value || '';
  const designs = library.filter(d => mixDesignQueryMatch(d, query));
  if (!library.length) {
    list.innerHTML = ('<div class="mix-empty">No approved mixes yet. Submit one on Mixes. It shows up here after ' + LT_TENANT.agencyShort + ' approves it.</div>');
    return;
  }
  if (!designs.length) {
    list.innerHTML = '<div class="mix-empty">Nothing matches that search.</div>';
    return;
  }
  list.innerHTML = designs.map(d => mixRowButton(d, 'openMixApproval')).join('');
}

function mixReportDate(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}

function mixApprovalLines(design) {
  const materials = design.materials || {};
  const rows = [
    ['Cement 1', 'cement1', 'cement1Pct', '%'],
    ['Cement 2', 'cement2', 'cement2Pct', '%'],
    ['Cement 3', 'cement3', 'cement3Pct', '%'],
    ['Admix 1', 'admix1', 'admix1Oz', 'oz/sk'],
    ['Admix 2', 'admix2', 'admix2Oz', 'oz/sk'],
    ['Admix 3', 'admix3', 'admix3Oz', 'oz/sk'],
    ['Admix 4', 'admix4', 'admix4Oz', 'oz/sk'],
    ['AEA', 'aea', 'aeaOz', 'oz/sk'],
    ['Water source', 'water'],
    ['Fine aggregate', 'fineAgg'],
    ['Coarse aggregate', 'coarseAgg'],
    ['Fibers (lbs/cy)', 'fibers']
  ];
  return rows.map(([label, key, amountKey, unit]) => {
    const brand = materials[key];
    const amount = amountKey ? materials[amountKey] : null;
    const hasBrand = brand != null && String(brand).trim() !== '';
    const hasAmount = amount != null && amount !== '' && Number.isFinite(Number(amount));
    if (!hasBrand && !hasAmount) return '';
    let value = hasBrand ? String(brand) : '';
    if (hasAmount) value = (value ? value + ' · ' : '') + amount + (unit ? ' ' + unit : '');
    return '<tr><td class="dd-rpt-lbl">' + mixEsc(label) + '</td><td>' + mixEsc(value) + '</td></tr>';
  }).filter(Boolean);
}

function mixApprovalHtml(design) {
  const klass = design.concreteClass ? ('Class ' + design.concreteClass) : '';
  const psi = design.requiredFc ? (Number(design.requiredFc).toLocaleString() + ' psi') : '';
  const approvedBy = design.reviewedBy || LT_TENANT.testingAgency;
  const approvedOn = mixReportDate(design.reviewedAt || design.updatedAt) || '—';
  const lines = mixApprovalLines(design);
  const materialTable = '<table class="dd-rpt-table"><thead><tr><th style="text-align:left;">MATERIAL</th><th>VALUE</th></tr></thead><tbody>' +
    (lines.length ? lines.join('') : '<tr><td class="dd-rpt-lbl" colspan="2">No materials recorded</td></tr>') +
    '</tbody></table>';
  const inner = mixDeldotHeaderHtml() +
    mixProducerHtml(supplierProfileForDesign(design)) +
    '<div class="mix-rpt-title"><div class="big">MIX DESIGN APPROVAL</div><div class="id">APPROVED<br>' + mixEsc(design.id) + '</div></div>' +
    ddRptSubbar([mixEsc(design.supplier || ''), mixEsc(klass), mixEsc(design.plant || '')].filter(Boolean)) +
    ddRptKvGrid([
      ['Mix name:', mixEsc(design.name)],
      ['Supplier:', mixEsc(design.supplier || '—')],
      ['Class:', mixEsc(klass || '—')],
      ["Required f'c:", mixEsc(psi || '—')],
      ['Cement (SKS/CY):', mixEsc(design.cementSks || '—')],
      ['Plant:', mixEsc(design.plant || '—')],
      ['GGBFS corr. factor:', mixEsc(design.corrFactor || '—')],
      ['Submitted by:', mixEsc(design.submittedBy || design.supplier || '—')]
    ]) +
    '<div class="dd-rpt-section"><div class="dd-rpt-section-head">MATERIALS</div>' + materialTable + '</div>' +
    '<div class="dd-rpt-section"><div class="dd-rpt-section-head">OFFICIAL APPROVAL</div>' +
      '<div class="mix-approval-stamp"><div class="mix-approval-mark">APPROVED</div>' +
      ('<div><strong>' + LT_TENANT.agencyName + '</strong><br>' + LT_TENANT.labNameHtml + '<br>Approved for use on ' + LT_TENANT.agencyShort + ' projects</div></div>') +
      (design.reviewNote ? '<div style="font-size:9pt;margin-top:4px;"><strong>Note:</strong> ' + mixEsc(design.reviewNote) + '</div>' : '') +
    '</div>' +
    ddRptSignatures(
      ['Submitted by', 'Approved by', 'Approval date'],
      [mixEsc(design.submittedBy || design.supplier || ''), mixEsc(approvedBy), mixEsc(approvedOn)]
    ) +
    ddRptFooter('Mix design ' + mixEsc(design.id) + ' · ' + mixEsc(design.name));
  return ddRptWrap('mix-approval', inner);
}

async function openMixApproval(id) {
  try { await loadSupplierProfiles(); } catch (e) {}
  const design = mixDesigns().find(d => d.id === id);
  if (!design || design.status !== 'approved') return;
  if (!mixDesignCanReview() && !mixDesignVisible(design)) return;
  closeMixDetail();
  closeMixDesignForm();
  const view = document.getElementById('mixApprovalView');
  const sheet = document.getElementById('mixApprovalSheet');
  if (!view || !sheet) return;
  sheet.innerHTML = mixApprovalHtml(design);
  view.style.display = 'block';
  view.scrollTop = 0;
  const concrete = document.getElementById('concrete-view');
  if (concrete) concrete.scrollTop = 0;
}

function closeMixApproval() {
  const view = document.getElementById('mixApprovalView');
  if (view) view.style.display = 'none';
}

function mixApprovalPrintCss() {
  return ddRptPrintCss() + `
    .dd-rpt-info{padding:8px 14px;border-bottom:1px solid #999;font-size:9pt;}
    .dd-rpt-info-grid{display:grid;grid-template-columns:1fr 1fr;gap:4px 16px;}
    .dd-rpt-kv .k{color:#444;}
    .dd-rpt-kv .v{font-weight:700;}
    .dd-rpt-section-head{background:#d0d8e4;border:1px solid #999;padding:5px 10px;font-size:8pt;font-weight:700;letter-spacing:0.5px;margin-bottom:8px;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
    .dd-rpt-sigs{border-top:1px solid #999;display:grid;grid-template-columns:repeat(3,1fr);padding:8px 14px;gap:8px;}
    .sig-block{text-align:center;}
    .sig-line{border-bottom:1px solid #555;min-height:28px;margin-bottom:3px;display:flex;align-items:flex-end;justify-content:center;font-size:9pt;}
    .sig-lbl{font-size:7pt;text-transform:uppercase;}
    .mix-approval-stamp{display:flex;align-items:center;gap:14px;border:3px solid #166534;color:#166534;padding:10px 12px;margin-bottom:10px;}
    .mix-approval-mark{font-weight:800;letter-spacing:2px;font-size:16pt;border:2px solid #166534;padding:6px 10px;}
    .mix-deldot-head{position:relative;display:flex;align-items:center;background:#041428;padding:12px 16px 16px;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
    .mix-deldot-head::after{content:"";position:absolute;left:0;right:0;bottom:0;height:4px;background:#f77706;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
    .mix-deldot-lockup{display:block;height:40px;width:auto;max-width:220px;background:none;border:0;box-shadow:none;border-radius:0;}
    .mix-producer{display:flex;align-items:center;gap:14px;padding:12px 16px;background:#fff;border-bottom:1px solid #999;}
    .mix-producer-logo{display:block;height:auto;width:auto;max-height:56px;max-width:180px;object-fit:contain;background:transparent;border:0;box-shadow:none;border-radius:0;}
    .mix-producer-name{font-size:11pt;font-weight:700;color:#111;line-height:1.25;}
    .mix-rpt-title{display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:8px 14px;border-bottom:1px solid #999;background:#fff;color:#111;}
    .mix-rpt-title .big{font-size:13pt;font-weight:700;letter-spacing:1px;}
    .mix-rpt-title .id{font-size:8pt;text-align:right;line-height:1.35;}
    @media print{.dd-rpt-banner,.dd-rpt-section-head,.dd-rpt-subbar,.dd-rpt-footer,.mix-approval-stamp,.mix-deldot-head,.mix-deldot-head::after{-webkit-print-color-adjust:exact;print-color-adjust:exact;}}
  `;
}

function printMixApproval() {
  const sheet = document.getElementById('mixApprovalSheet');
  if (!sheet || !sheet.innerHTML.trim()) return;
  const pw = window.open('', '_blank', 'width=900,height=800');
  if (!pw) {
    showToast('Pop-up blocked. Allow pop-ups to print or save a PDF.', 'error');
    return;
  }
  pw.document.write(('<!DOCTYPE html><html><head><title>Mix Design Approval — ' + LT_TENANT.agencyShort + '</title><style>') + mixApprovalPrintCss() + '</style></head><body>' + sheet.innerHTML + '</body></html>');
  pw.document.close();
  pw.focus();
  setTimeout(function() { try { pw.print(); } catch (e) {} }, 400);
}
