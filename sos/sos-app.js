/* DelDOT SOS letter app — UI on top of SOSEngine / SOSData */
(function () {
  'use strict';

  const STORE = {
    items: 'deldot_sos_items_v2',
    cc: 'deldot_sos_cc_v2',
    cc_lib: 'deldot_sos_cc_lib',
    cc_lib_ready: 'deldot_sos_cc_lib_ready',
    cc_lib_sort: 'deldot_sos_cc_lib_sort',
    cc_retired: 'deldot_sos_cc_retired',
    revisions: 'deldot_sos_revisions_v2',
    rev: 'deldot_sos_currentrev_v2',
    project: 'deldot_sos_project_v2',
    contractors: 'deldot_sos_contractors',
    projects: 'deldot_sos_projects_lib',
    contacts: 'deldot_sos_contacts_lib',
    sources: 'deldot_sos_sources',
    specs: 'deldot_sos_specs',
    warnings: 'deldot_sos_warnings_v2',
    lists: 'deldot_sos_lists_v1',
    cc_rules: 'deldot_sos_cc_rules_v1',
    cc_samplers: 'deldot_sos_cc_samplers_v1',
    author: 'deldot_sos_author_v1',
    letter: 'deldot_sos_letter_html_v1',
    filed: 'deldot_sos_filed_v1',
  };

  const actionMeta = {
    approved: { label: 'APPROVED', cls: 'action-approved' },
    test: { label: 'MUST BE TESTED', cls: 'action-test' },
    'not-approved': { label: 'NOT APPROVED', cls: 'action-not-approved' },
    apl: { label: 'APL', cls: 'action-apl' },
    'on-file': { label: 'ON FILE', cls: 'action-on-file' },
    visual: { label: 'VISUAL INSP.', cls: 'action-visual' },
    submit: { label: 'SUBMIT', cls: 'action-submit' },
  };

  function ls_get(key, fallback) {
    try {
      const r = localStorage.getItem(key);
      if (r == null) return fallback;
      return JSON.parse(r);
    } catch (e) { return fallback; }
  }
  let workspaceReady = false;
  let applyingRemote = false;
  let workspaceTimer = null;
  let workspacePushing = false;
  let workspacePushAgain = false;
  let filedByContract = {};
  let toldToSignIn = false;
  let sosSourceState = 'loading';
  let sosSourceHadCloud = false;
  let sessionWorkspaceDirty = false;
  let cloudCacheReady = false;
  const SOS_PAGE = 1000;
  const SOS_PAGE_MIN = 20;

  function ls_set(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
    if (workspaceReady && !applyingRemote) sessionWorkspaceDirty = true;
    scheduleWorkspacePush();
  }

  let items = [];
  let ccList = [];
  let ccLib = [];
  let ccLibSortDir = 'asc';
  let ccRetired = [];
  let ccAssignments = [];
  let samplerContacts = {};
  let revisions = [];
  let currentRev = 1;
  let sourceLib = [];
  let specLib = [];
  let specTags = [];
  let subItemTags = [];
  let editingItemId = null;
  let parsedImport = null;
  let liveLists = (typeof SOSLists !== 'undefined' && SOSLists.emptyBundle) ? SOSLists.emptyBundle() : { tack: { entries: [] }, aggregate: { entries: [] } };
  let warnings = [];
  let signatureImage = '';
  let signedAt = '';
  let highlightMode = false;
  let letterPreviewDirty = false;
  let srcFocusIdx = { primary: -1, alt: -1 };
  let specDdFocusIdx = -1;
  let slActiveTags = [];
  let _srcModalCallback = null;
  let _pdfJsLoading = null;
  let _xlsxLoading = null;
  let lastSubmittal = null;
  let lastSubmittals = [];
  const PDFJS_SRC = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js';
  const PDFJS_WORKER_SRC = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
  const XLSX_SRC = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
  const LIB_TABLE_CAP = 250;

  function sosRangeNotAllowed(err) {
    const msg = String((err && (err.message || err.details || err.code || err)) || '');
    return /PGRST103|416|not satisfiable|max.rows|requested range|range header/i.test(msg);
  }
  function sosActorColumnMissing(err) {
    const msg = String((err && (err.message || err.details || err.code || err)) || '');
    return /created_by|updated_by|schema cache|PGRST204/i.test(msg);
  }
  /* Page until a request comes back empty. A short page is not "the last page":
     PostgREST silently truncates to db-max-rows (often 30). Asking for 1000 and
     getting 30 used to stop the loop, so a phone showed ~30 letters or projects. */
  async function fetchAllSosRows(makeQuery, pageSize, orderCol) {
    let size = pageSize || SOS_PAGE;
    const col = orderCol || 'id';
    const rows = [];
    const seen = new Set();
    let from = 0;
    while (from < 500000) {
      let res;
      try {
        res = await makeQuery().order(col, { ascending: true }).range(from, from + size - 1);
      } catch (err) {
        if (sosRangeNotAllowed(err) && size > SOS_PAGE_MIN) {
          size = Math.max(SOS_PAGE_MIN, Math.floor(size / 2));
          continue;
        }
        throw err;
      }
      if (res.error) {
        if (sosRangeNotAllowed(res.error) && size > SOS_PAGE_MIN) {
          size = Math.max(SOS_PAGE_MIN, Math.floor(size / 2));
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
    }
    return rows;
  }
  function leftoverWorkspaceFromCache() {
    return {
      items: ls_get(STORE.items, []),
      cc: ls_get(STORE.cc, []),
      revisions: ls_get(STORE.revisions, []),
      currentRev: ls_get(STORE.rev, 1),
      warnings: ls_get(STORE.warnings, []),
      project: ls_get(STORE.project, {}),
      author: ls_get(STORE.author, {}),
      contractors: ls_get(STORE.contractors, []),
      projects: ls_get(STORE.projects, []),
      contacts: ls_get(STORE.contacts, []),
      sources: ls_get(STORE.sources, []),
      specs: ls_get(STORE.specs, []),
      ccLib: ls_get(STORE.cc_lib, []),
      ccRetired: ls_get(STORE.cc_retired, []),
      ccSort: ls_get(STORE.cc_lib_sort, 'asc'),
      ccRules: ls_get(STORE.cc_rules, []),
      samplers: ls_get(STORE.cc_samplers, {}),
      letter: ls_get(STORE.letter, null),
      lists: ls_get(STORE.lists, null),
      signatureImage: (function () { try { return localStorage.getItem('sosSignatureImage') || ''; } catch (e) { return ''; } })(),
      filedByContract: ls_get(STORE.filed, {}),
    };
  }
  /* Cloud workspace is the working copy. Pending upserts are in-flight saves only.
     Local-only leftovers are not kept here — they upload first, then appear from cloud. */
  function buildSosWorkingWorkspace(cloudPayload, pendingPayload) {
    if (pendingPayload && workspaceHasWork(pendingPayload) && sessionWorkspaceDirty) return pendingPayload;
    return cloudPayload || {};
  }
  function sosUnreachableMessage(err) {
    const msg = String((err && (err.message || err.details || err.hint || err.code || err)) || '');
    if (/jwt|not authenticated|sign in|401/i.test(msg)) {
      return 'Sign in to LabTrak in this browser. Source of Supply will not use this device\'s saved letters.';
    }
    if (/sos_letters|labtrak_shared|schema cache|does not exist|PGRST205/i.test(msg)) {
      return 'Source of Supply tables are missing. In LabTrak Settings, choose Copy SoS SQL and run it once. Source of Supply will not use this device\'s saved letters.';
    }
    if (msg && msg !== 'offline') return 'The lab database is unreachable. Source of Supply will not use this device\'s saved letters. ' + msg;
    return 'The lab database is unreachable. Source of Supply will not use this device\'s saved letters.';
  }
  function setSosSourceUnreachable(err) {
    sosSourceState = 'error';
    const msg = sosUnreachableMessage(err);
    paintSosSourceBanner(msg, 'red');
    setLetterActionStatus(msg, 'red');
  }
  function paintSosSourceBanner(msg, color) {
    const el = document.getElementById('sos-source-banner');
    if (!el) return;
    if (!msg) {
      el.hidden = true;
      el.textContent = '';
      return;
    }
    el.hidden = false;
    el.textContent = msg;
    el.className = 'letter-save-status' + (color === 'green' ? ' is-ok' : color === 'red' ? ' is-err' : ' is-info');
  }

  function persistAll() {
    ls_set(STORE.items, items);
    ls_set(STORE.cc, ccList);
    ls_set(STORE.revisions, revisions);
    ls_set(STORE.rev, currentRev);
    ls_set(STORE.warnings, warnings);
    persistProject();
  }
  function persistProject() {
    ls_set(STORE.project, {
      contract: val('ph-contract'),
      title: val('ph-title'),
      contractor: val('ph-contractor'),
      contractorAddr: val('ph-contractor-addr'),
      district: val('ph-district'),
      contact: val('ph-contact'),
      date: val('ph-date'),
      docKind: val('ph-dockind'),
      signedAt: signedAt || '',
    });
    const name = val('ph-contractor');
    const addr = val('ph-contractor-addr');
    if (name) saveContractorToLib(name, addr);
    const contract = val('ph-contract');
    const title = val('ph-title');
    if (contract) saveProjectToLib(contract, title);
    if (val('ph-contact')) saveContactToLib(val('ph-contact'));
    persistAuthor();
  }
  function defaultAuthor() {
    const a = (typeof SOSData !== 'undefined' && SOSData.CONTACTS && SOSData.CONTACTS.letterAuthor)
      ? SOSData.CONTACTS.letterAuthor
      : { name: 'Steven Peretiatko', title: 'Materials Technician', phone: '302-760-2375' };
    return { name: a.name || '', title: a.title || '', phone: a.phone || '' };
  }
  function currentAuthor() {
    const d = defaultAuthor();
    return {
      name: val('ph-author-name').trim() || d.name,
      title: val('ph-author-title').trim() || d.title,
      phone: val('ph-author-phone').trim() || d.phone,
    };
  }
  function persistAuthor() {
    ls_set(STORE.author, currentAuthor());
  }
  function loadAuthor() {
    const saved = cloudCacheReady ? (ls_get(STORE.author, null) || {}) : {};
    const d = defaultAuthor();
    setVal('ph-author-name', saved.name || d.name);
    setVal('ph-author-title', saved.title || d.title);
    setVal('ph-author-phone', saved.phone || d.phone);
  }
  function val(id) {
    const el = document.getElementById(id);
    return el ? el.value : '';
  }
  function setVal(id, v) {
    const el = document.getElementById(id);
    if (el) el.value = v == null ? '' : v;
  }

  function headerToday() {
    if (typeof SOSEngine !== 'undefined' && SOSEngine.todayISO) return SOSEngine.todayISO();
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function saveContractorToLib(name, addr) {
    let lib = ls_get(STORE.contractors, []);
    const idx = lib.findIndex(c => c.name.toLowerCase() === name.toLowerCase());
    const entry = { name, addr: addr || '' };
    if (idx >= 0) lib[idx] = entry; else lib.unshift(entry);
    ls_set(STORE.contractors, lib.slice(0, 40));
  }
  function saveProjectToLib(contract, title) {
    let lib = ls_get(STORE.projects, []);
    const idx = lib.findIndex(p => p.contract.toLowerCase() === contract.toLowerCase());
    const entry = { contract, title: title || '' };
    if (idx >= 0) lib[idx] = entry; else lib.unshift(entry);
    ls_set(STORE.projects, lib.slice(0, 40));
  }
  function saveContactToLib(name) {
    let lib = ls_get(STORE.contacts, []);
    if (!lib.find(c => c.toLowerCase() === name.toLowerCase())) {
      lib.unshift(name);
      ls_set(STORE.contacts, lib.slice(0, 40));
    }
  }

  function loadProjectHeader() {
    const p = cloudCacheReady ? ls_get(STORE.project, {}) : {};
    setVal('ph-contract', p.contract || '');
    setVal('ph-title', p.title || '');
    setVal('ph-contractor', p.contractor || '');
    setVal('ph-contractor-addr', p.contractorAddr || '');
    if (p.district) setVal('ph-district', p.district);
    setVal('ph-contact', p.contact || '');
    setVal('ph-date', p.date || headerToday());
    if (p.docKind) setVal('ph-dockind', p.docKind);
    signedAt = p.signedAt || '';
    document.getElementById('rev-display').textContent = 'REV ' + String(currentRev).padStart(2, '0');
    updateContractWarn();
    refreshSpecYearFromContract();
  }

  function updateContractWarn() {
    const el = document.getElementById('ph-contract');
    if (!el) return;
    el.classList.toggle('warn', !el.value.trim());
  }

  function refreshSpecYearFromContract() {
    const el = document.getElementById('ph-specyear');
    if (!el) return;
    const contract = val('ph-contract');
    const rec = (typeof SOSLists !== 'undefined' && SOSLists.lookupAwardedContract)
      ? SOSLists.lookupAwardedContract(listsForEngine(), contract)
      : null;
    if (rec && rec.specYear) {
      el.value = rec.specYear;
      const bits = [rec.specYear];
      if (rec.fap) bits.push(rec.fap);
      if (rec.title) bits.push(rec.title);
      el.title = bits.join(' · ');
      return;
    }
    if (rec) {
      el.value = rec.catalogYear ? ('spec year ' + rec.catalogYear) : '';
      el.placeholder = rec.catalogYear ? '' : 'on awarded list — spec year not listed';
      el.title = rec.title
        ? rec.title + (rec.specYear ? '' : ' · spec year not listed on the Awarded Contract List')
        : 'On the Awarded Contract List, but no spec year is printed.';
      return;
    }
    const book = (typeof SOSLists !== 'undefined' && SOSLists.currentBookMeta)
      ? SOSLists.currentBookMeta(listsForEngine())
      : null;
    if (book) {
      el.value = book.shortLabel;
      const why = (contract && /^T/i.test(contract.trim()))
        ? 'Not on the Awarded Contract List'
        : 'Not on the Awarded Contract List (application / agreement)';
      el.title = why + ' — item numbers checked against the ' + book.bookName + '.';
      return;
    }
    el.value = '';
    el.placeholder = (contract && /^T/i.test(contract.trim())) ? 'not on awarded list' : '—';
    el.title = 'Controlling specification year from the Awarded Contract List.';
  }

  function wireProjectPersist() {
    ['ph-contract', 'ph-title', 'ph-contractor', 'ph-contractor-addr', 'ph-district', 'ph-contact', 'ph-date', 'ph-dockind', 'ph-author-name', 'ph-author-title', 'ph-author-phone'].forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', () => {
        persistProject();
        updateContractWarn();
        if (id === 'ph-contract') refreshSpecYearFromContract();
        if (id === 'ph-district') {
          if (items.length) applyCcRulesToLetter();
        }
        if (id === 'ph-contact') {
          if (items.length) applyCcRulesToLetter();
          else syncContractManagerToLetter();
        }
        if (id === 'ph-contract' && items.length && !letterPreviewDirty) applyListsToOpenLetter();
        if (!letterPreviewDirty) renderLetter();
        renderWarnings();
      });
      el.addEventListener('blur', () => {
        persistProject();
        if (id === 'ph-contract') scheduleLabtrakProjectCheck('blur');
      });
    });
  }

  function loadSourceLib() {
    if (cloudCacheReady) sourceLib = ls_get(STORE.sources, sourceLib || []);
    if (!Array.isArray(sourceLib)) sourceLib = [];
    if (!sourceLib.length) {
      sourceLib = SOSData.SOURCE_SEEDS.map((s, i) => ({ id: 's' + (i + 1), contact: '', ...s }));
      ls_set(STORE.sources, sourceLib);
    }
  }
  function saveSourceLib() {
    ls_set(STORE.sources, sourceLib);
    updateSourceLibCounts();
  }
  function specPickerDesc(entry) {
    if (!entry) return '';
    const catalog = (SOSData.SPEC_CATALOG && (SOSData.SPEC_CATALOG[entry.num] || SOSData.SPEC_CATALOG[String(entry.num || '').replace(/^#/, '')])) || {};
    const extra = [entry.lastSrcName].filter(Boolean);
    return SOSData.cleanSpecLibraryDesc(entry.desc, extra) || catalog.desc || '';
  }

  function updateSourceLibCounts() {
    const n = document.getElementById('sources-count');
    if (n) n.textContent = sourceLib.length;
    const l = document.getElementById('lib-count-label');
    if (l) l.textContent = sourceLib.length + ' suppliers';
  }
  function updateSpecLibCounts() {
    const n = document.getElementById('specs-count');
    if (n) n.textContent = specLib.length;
  }
  function loadSpecLib() {
    if (cloudCacheReady) specLib = ls_get(STORE.specs, specLib || []);
    if (!Array.isArray(specLib)) specLib = [];
    if (!specLib.length) {
      specLib = Object.entries(SOSData.SPEC_CATALOG).map(([num, v]) => ({
        num, desc: v.desc, tags: v.tags || [], notes: '', lastSrcName: '', lastSrcLoc: '', lastSrcAddr: '', lastSrcPhone: '',
      }));
      saveSpecLib();
      return;
    }
    const byNum = new Map();
    specLib.forEach((s) => {
      const num = String(s.num || '').toUpperCase().replace(/^([^#])/, '#$1');
      if (!num || num === '#') return;
      if (!byNum.has(num)) byNum.set(num, s);
    });
    let added = 0;
    Object.entries(SOSData.SPEC_CATALOG).forEach(([num, v]) => {
      const key = String(num).toUpperCase().replace(/^([^#])/, '#$1');
      if (byNum.has(key)) return;
      byNum.set(key, {
        num: key, desc: v.desc || '', tags: v.tags || [], notes: '',
        lastSrcName: '', lastSrcLoc: '', lastSrcAddr: '', lastSrcPhone: '',
      });
      added += 1;
    });
    specLib = [...byNum.values()];
    if (added) saveSpecLib();
    else updateSpecLibCounts();
  }
  function saveSpecLib() {
    ls_set(STORE.specs, specLib);
    updateSpecLibCounts();
  }
  function ccNameKey(name) {
    return (SOSData.normalizeCcName || ((n) => String(n || '').trim().toLowerCase()))(name);
  }

  function loadRetiredNames() {
    const raw = cloudCacheReady ? ls_get(STORE.cc_retired, []) : [];
    ccRetired = Array.isArray(raw) ? raw.map(ccNameKey).filter(Boolean) : [];
  }

  function persistRetiredNames() {
    ls_set(STORE.cc_retired, ccRetired);
  }

  function isRetiredName(name) {
    return ccRetired.indexOf(ccNameKey(name)) !== -1;
  }

  function retireName(name) {
    const n = ccNameKey(name);
    if (!n || isRetiredName(n)) return;
    ccRetired.push(n);
    persistRetiredNames();
  }

  function unretireName(name) {
    const n = ccNameKey(name);
    ccRetired = ccRetired.filter(x => x !== n);
    persistRetiredNames();
  }

  function persistCCLib() {
    ccLib = SOSData.sortCcPeople(ccLib, ccLibSortDir);
    ls_set(STORE.cc_lib, ccLib);
    ls_set(STORE.cc_lib_sort, ccLibSortDir);
  }

  function loadCCLib() {
    loadRetiredNames();
    const ready = cloudCacheReady && !!ls_get(STORE.cc_lib_ready, false);
    ccLibSortDir = (cloudCacheReady ? ls_get(STORE.cc_lib_sort, 'asc') : 'asc') === 'desc' ? 'desc' : 'asc';
    ccLib = cloudCacheReady ? ls_get(STORE.cc_lib, []) : [];
    if (!Array.isArray(ccLib)) ccLib = [];
    if (!ready && !ccLib.length) {
      ccLib = SOSData.CC_LIBRARY_SEEDS.map((p, i) => ({ id: 'cl' + (i + 1), role: p.role || '', ...p }));
    }
    ccLib = SOSData.filterRetiredCcPeople(ccLib, ccRetired);
    persistCCLib();
    ls_set(STORE.cc_lib_ready, true);
  }

  function cloneCcAssignments(list) {
    return (list || []).map((a, i) => ({
      id: a.id || ('cc-' + Date.now() + '-' + i),
      name: a.name || '',
      org: a.org || 'DelDOT',
      phone: a.phone || '',
      role: a.role || '',
      always: !!a.always,
      groups: Array.isArray(a.groups) ? a.groups.slice() : [],
      districts: Array.isArray(a.districts) ? a.districts.slice() : [],
    })).filter(a => !a.name || !isRetiredName(a.name));
  }

  function loadCcRules() {
    const saved = cloudCacheReady ? ls_get(STORE.cc_rules, null) : null;
    ccAssignments = cloneCcAssignments(saved && saved.length ? saved : SOSData.CC_ASSIGNMENT_SEEDS);
    const sam = cloudCacheReady ? ls_get(STORE.cc_samplers, null) : null;
    samplerContacts = {
      sampling: Object.assign({}, SOSData.CONTACTS.sampling, sam && sam.sampling),
      samplingNorth: Object.assign({}, SOSData.CONTACTS.samplingNorth, sam && sam.samplingNorth),
      samplingCanal: Object.assign({}, SOSData.CONTACTS.samplingCanal, sam && sam.samplingCanal),
    };
  }

  function persistCcRules() {
    ls_set(STORE.cc_rules, ccAssignments);
    ls_set(STORE.cc_samplers, samplerContacts);
  }

  function listsForEngine() {
    return Object.assign({}, liveLists, {
      ccAssignments,
      contacts: samplerContacts,
      retiredCc: ccRetired,
    });
  }

  function currentProjectForCc() {
    return {
      contact: val('ph-contact'),
      district: val('ph-district'),
    };
  }

  function contractManagerName() {
    return (val('ph-contact') || '').trim();
  }

  function isContractManagerOnLetter(person) {
    const name = contractManagerName();
    return !!(name && person && ccNameKey(person.name) === ccNameKey(name));
  }

  function syncContractManagerCcList() {
    const before = (ccList || []).map(c => ccNameKey(c && c.name)).join('\n');
    if (typeof SOSEngine !== 'undefined' && SOSEngine.ensureContractManagerOnCc) {
      ccList = SOSEngine.ensureContractManagerOnCc(ccList, contractManagerName());
    }
    return (ccList || []).map(c => ccNameKey(c && c.name)).join('\n') !== before;
  }

  function patchLetterCcBlock() {
    const doc = document.getElementById('letter-doc');
    if (!doc) return;
    const wrap = doc.querySelector('.letter-cc');
    if (!wrap) return;
    const html = (window.SOSLetterExport && SOSLetterExport.letterCcHtml)
      ? SOSLetterExport.letterCcHtml(ccList, esc, {
        emptyHtml: '<em style="color:#aaa;">(none)</em>',
        editAttr: letterEditAttr('cc'),
      })
      : ('cc: ' + (ccList.map(cc => `${esc(cc.name)}, ${esc(cc.org)}`).join('<br>') || '<em style="color:#aaa;">(none)</em>'));
    wrap.innerHTML = html;
    if (letterPreviewDirty) persistLetterHtml();
  }

  function syncContractManagerToLetter() {
    syncContractManagerCcList();
    persistAll();
    renderCC();
    renderCCLib();
    if (letterPreviewDirty) {
      patchLetterCcBlock();
      updateLetterEditBanner();
    } else {
      renderLetter();
    }
  }

  window.applyCcRulesToLetter = function () {
    ccList = SOSEngine.buildCcList(currentProjectForCc(), listsForEngine(), items);
    syncContractManagerCcList();
    persistAll();
    renderCC();
    renderCCLib();
    if (letterPreviewDirty) {
      patchLetterCcBlock();
      updateLetterEditBanner();
    } else {
      renderLetter();
    }
  };

  window.renderCcRules = function () {
    const tbody = document.getElementById('cc-rules-tbody');
    if (!tbody) return;
    const groups = SOSData.CC_MATERIAL_GROUPS || [];
    const districts = SOSData.CC_DISTRICTS || [];
    tbody.innerHTML = ccAssignments.map(a => {
      const chips = groups.map(g => {
        const on = (a.groups || []).includes(g.id);
        return `<label style="display:inline-flex;align-items:center;gap:4px;margin:2px 8px 2px 0;font-size:11px;white-space:nowrap;">
          <input type="checkbox" ${on ? 'checked' : ''} onchange="toggleCcRuleGroup('${esc(a.id)}','${g.id}',this.checked)"> ${esc(g.label)}
        </label>`;
      }).join('');
      const districtChips = districts.map(d => {
        const on = (a.districts || []).includes(d.id);
        return `<label style="display:inline-flex;align-items:center;gap:4px;margin:2px 8px 2px 0;font-size:11px;white-space:nowrap;">
          <input type="checkbox" ${on ? 'checked' : ''} onchange="toggleCcRuleDistrict('${esc(a.id)}','${d.id}',this.checked)"> ${esc(d.label)}
        </label>`;
      }).join('');
      const always = a.always
        ? 'checked' : '';
      const results = a.role === 'results' ? 'checked' : '';
      return `<tr>
        <td>
          <input class="form-input" value="${esc(a.name)}" onchange="setCcRuleField('${esc(a.id)}','name',this.value)" style="min-width:120px;">
          <div style="font-size:10px;color:var(--text-dim);margin-top:4px;">
            <label><input type="checkbox" ${results} onchange="setCcRuleField('${esc(a.id)}','role',this.checked?'results':'')"> Lab results (ACTION notes)</label>
          </div>
        </td>
        <td><input class="form-input" value="${esc(a.phone)}" onchange="setCcRuleField('${esc(a.id)}','phone',this.value)" placeholder="optional"></td>
        <td>
          ${chips}
          <div style="margin-top:4px;">${districtChips}
            <span style="font-size:10px;color:var(--text-dim);">(blank = all districts)</span>
          </div>
          <label style="display:inline-flex;align-items:center;gap:4px;margin:2px 0;font-size:11px;font-weight:600;">
            <input type="checkbox" ${always} onchange="setCcRuleField('${esc(a.id)}','always',this.checked)"> Always
          </label>
        </td>
        <td><button class="btn btn-ghost btn-sm btn-icon" onclick="deleteCcRule('${esc(a.id)}')" style="color:var(--red);">✕</button></td>
      </tr>`;
    }).join('');
    renderSamplerFields();
  };

  function renderSamplerFields() {
    const el = document.getElementById('cc-sampler-fields');
    if (!el) return;
    const rows = [
      ['sampling', 'South'],
      ['samplingNorth', 'North'],
      ['samplingCanal', 'Canal'],
    ];
    el.innerHTML = rows.map(([key, label]) => {
      const c = samplerContacts[key] || {};
      return `<div style="background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);padding:10px;">
        <div style="font-size:11px;font-weight:700;margin-bottom:6px;">${label}</div>
        <input class="form-input" value="${esc(c.name || '')}" onchange="setSamplerField('${key}','name',this.value)" placeholder="Name" style="margin-bottom:6px;">
        <input class="form-input" value="${esc(c.phone || '')}" onchange="setSamplerField('${key}','phone',this.value)" placeholder="Phone">
      </div>`;
    }).join('');
  }

  window.setCcRuleField = function (id, field, value) {
    const row = ccAssignments.find(a => a.id === id);
    if (!row) return;
    const prevName = row.name;
    if (field === 'always') row.always = !!value;
    else row[field] = value;
    if (field === 'name' && value && String(value).trim()) {
      const next = String(value).trim();
      row.name = next;
      if (prevName && ccNameKey(prevName) !== ccNameKey(next)) {
        applyCcNameChange(prevName, { name: next, org: row.org || 'DelDOT', role: row.role || '' });
        row.name = next;
      } else {
        upsertCcLibPerson(next, row.org || 'DelDOT', { force: true });
      }
    }
    persistCcRules();
    if (items.length) applyCcRulesToLetter();
    else { renderLetter(); renderCCLib(); renderCC(); }
  };

  window.toggleCcRuleGroup = function (id, groupId, on) {
    const row = ccAssignments.find(a => a.id === id);
    if (!row) return;
    const set = new Set(row.groups || []);
    if (on) set.add(groupId); else set.delete(groupId);
    row.groups = [...set];
    persistCcRules();
    if (items.length) applyCcRulesToLetter();
  };

  window.toggleCcRuleDistrict = function (id, districtId, on) {
    const row = ccAssignments.find(a => a.id === id);
    if (!row) return;
    const set = new Set(row.districts || []);
    if (on) set.add(districtId); else set.delete(districtId);
    row.districts = [...set];
    persistCcRules();
    if (items.length) applyCcRulesToLetter();
  };

  window.addCcRule = function () {
    ccAssignments.push({
      id: 'cc-' + Date.now(),
      name: '',
      org: 'DelDOT',
      phone: '',
      role: '',
      always: false,
      groups: [],
      districts: [],
    });
    persistCcRules();
    renderCcRules();
  };

  window.deleteCcRule = function (id) {
    ccAssignments = ccAssignments.filter(a => a.id !== id);
    persistCcRules();
    renderCcRules();
    if (items.length) applyCcRulesToLetter();
  };

  window.resetCcRules = function () {
    ccAssignments = cloneCcAssignments(SOSData.CC_ASSIGNMENT_SEEDS);
    samplerContacts = {
      sampling: Object.assign({}, SOSData.CONTACTS.sampling),
      samplingNorth: Object.assign({}, SOSData.CONTACTS.samplingNorth),
      samplingCanal: Object.assign({}, SOSData.CONTACTS.samplingCanal),
    };
    persistCcRules();
    renderCcRules();
    if (items.length) applyCcRulesToLetter();
  };

  window.setSamplerField = function (key, field, value) {
    if (!samplerContacts[key]) samplerContacts[key] = { name: '', phone: '', org: 'Materials & Research' };
    samplerContacts[key][field] = value;
    persistCcRules();
    if (items.length) applyCcRulesToLetter();
    renderWarnings();
  };

  function autoSaveSource(name, loc, addr, phone, extra) {
    if (!name) return;
    const exists = sourceLib.find(s => s.name.toLowerCase() === name.toLowerCase() && (s.loc || '').toLowerCase() === (loc || '').toLowerCase());
    if (exists) {
      if (loc && !exists.loc) exists.loc = loc;
      if (addr && !exists.addr) exists.addr = addr;
      if (phone && !exists.phone) exists.phone = phone;
      if (extra && extra.tags) {
        exists.tags = [...new Set([...(exists.tags || []), ...extra.tags])];
      }
      if (!(extra && extra.silent)) saveSourceLib();
      return;
    }
    sourceLib.push({
      id: 's' + Date.now() + '-' + sourceLib.length,
      name,
      loc: loc || '',
      addr: addr || '',
      phone: phone || '',
      contact: '',
      tags: (extra && extra.tags) || [],
    });
    if (!(extra && extra.silent)) saveSourceLib();
  }
  function autoSaveSpec(num, desc, srcName, srcLoc, srcAddr, srcPhone, extra) {
    if (!num) return;
    const key = String(num).toUpperCase().replace(/^([^#])/, '#$1');
    const cleaned = SOSData.cleanSpecLibraryDesc(desc, srcName ? [srcName] : []);
    const existing = specLib.find(s => s.num === key);
    if (!existing) {
      specLib.push({ num: key, desc: cleaned || '', lastSrcName: srcName || '', lastSrcLoc: srcLoc || '', lastSrcAddr: srcAddr || '', lastSrcPhone: srcPhone || '', tags: [], notes: '' });
    } else {
      existing.desc = SOSData.preferSpecDesc(existing.desc, cleaned);
      if (srcName) existing.lastSrcName = srcName;
      if (srcLoc) existing.lastSrcLoc = srcLoc;
      if (srcAddr) existing.lastSrcAddr = srcAddr;
      if (srcPhone) existing.lastSrcPhone = srcPhone;
    }
    if (!(extra && extra.silent)) saveSpecLib();
  }

  window.switchTab = function (name, el) {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    (el || document.querySelector('.tab[data-tab="' + name + '"]')).classList.add('active');
    document.getElementById('tab-' + name).classList.add('active');
    if (name === 'cc') { renderCCLib(); renderCCHarvestStatus(); renderCcRules(); }
    if (name === 'sources') renderSourceLib();
    if (name === 'specs') renderSpecLibTab();
    if (name === 'lists') renderLists();
  };

  window.renderItems = function () {
    const tbody = document.getElementById('items-tbody');
    const filter = val('filter-action');
    const visible = filter ? items.filter(i => i.action === filter) : items;
    tbody.innerHTML = '';
    document.getElementById('items-empty').style.display = items.length ? 'none' : 'block';
    document.getElementById('items-table-wrap').style.display = items.length ? 'block' : 'none';
    visible.forEach(item => {
      const am = actionMeta[item.action] || actionMeta.approved;
      const specs = item.letterSpecs || item.specs || [];
      const flags = item.reviewFlags || [];
      const altHtml = item.altName
        ? `<div class="source-alt">${esc(item.altName)}${item.altLoc ? ' — ' + esc(item.altLoc) : ''}</div>` : '';
      const subHtml = (item.subItems || []).map(s => `<div style="font-size:11px;color:var(--text-mid);">• ${esc(s)}</div>`).join('');
      const flagHtml = flags.map(f => `<div class="review-flag">⚠ ${esc(f)}</div>`).join('');
      const tr = document.createElement('tr');
      if (flags.length) tr.classList.add('item-review');
      tr.innerHTML = `
        <td><div class="spec-multi">${specs.map(s => `<div class="spec-num">${esc(s)}</div>`).join('')}</div></td>
        <td><span style="font-weight:500;">${esc(item.desc || '')}</span>${subHtml ? `<div style="margin-top:3px;">${subHtml}</div>` : ''}</td>
        <td>
          <div class="source-primary">${esc(item.srcName || '')}${item.srcLoc ? ' — ' + esc(item.srcLoc) : ''}</div>
          ${altHtml}
        </td>
        <td>
          <span class="action-badge ${am.cls}"><span class="action-dot"></span>${am.label}</span>
          ${item.apl ? '<span class="apl-flag">APL</span>' : ''}
          ${item.actionNotes ? `<div class="action-notes">${esc(item.actionNotes).slice(0, 90)}${item.actionNotes.length > 90 ? '…' : ''}</div>` : ''}
          ${flagHtml}
          ${item.rule ? `<div class="rule-chip">${esc(item.rule)}</div>` : ''}
          <div style="display:flex;gap:4px;margin-top:6px;">
            <button class="btn btn-ghost btn-sm" onclick="editItem(${item.id})" style="font-size:11px;padding:3px 10px;">✎ Edit</button>
            <button class="btn btn-ghost btn-sm" onclick="deleteItem(${item.id})" style="font-size:11px;padding:3px 10px;color:var(--red);">✕</button>
          </div>
        </td>`;
      tbody.appendChild(tr);
    });
    document.getElementById('items-count').textContent = items.length;
  };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  window.renderCC = function () {
    const tbody = document.getElementById('cc-tbody');
    tbody.innerHTML = ccList.map(cc => {
      const locked = isContractManagerOnLetter(cc);
      return `
      <tr>
        <td style="font-weight:500;">${esc(cc.name)}${locked ? ' <span style="font-family:var(--mono);font-size:10px;color:var(--text-mid);">contract manager</span>' : ''}</td>
        <td><span style="font-family:var(--mono);font-size:10px;background:var(--blue-bg);color:var(--deldot);border:1px solid #b0c4e0;border-radius:2px;padding:2px 5px;">${esc(cc.org)}</span></td>
        <td>
          <div style="display:flex;align-items:center;gap:4px;">
            <button class="btn btn-ghost btn-sm btn-icon" onclick="openCCModal('', '${esc(String(cc.id))}')" title="Edit name / org">✎</button>
            ${locked
              ? '<span style="font-size:10px;color:var(--text-mid);" title="DelDOT Contact stays on cc">locked</span>'
              : `<button class="btn btn-ghost btn-sm btn-icon" onclick="deleteCC(${cc.id})" style="color:var(--red);" title="Remove from this letter">✕</button>`}
          </div>
        </td>
      </tr>`;
    }).join('');
    document.getElementById('cc-count').textContent = ccList.length;
    const activeEl = document.getElementById('cc-active-count');
    if (activeEl) activeEl.textContent = `(${ccList.length})`;
  };

  window.renderCCLib = function () {
    const q = (document.getElementById('cc-lib-search')?.value || '').toLowerCase();
    const tbody = document.getElementById('cc-lib-tbody');
    const activeNames = new Set(ccList.map(c => c.name.toLowerCase()));
    const filtered = SOSData.sortCcPeople(
      ccLib.filter(p => !q || p.name.toLowerCase().includes(q) || (p.org || '').toLowerCase().includes(q)),
      ccLibSortDir
    );
    tbody.innerHTML = filtered.map(p => {
      const onLetter = activeNames.has(p.name.toLowerCase());
      const idJs = JSON.stringify(p.id);
      return `<tr style="${onLetter ? 'opacity:.55;' : ''}">
        <td style="font-weight:500;">${esc(p.name)}</td>
        <td>${esc(p.org)}</td>
        <td>
          <div style="display:flex;align-items:center;gap:4px;flex-wrap:nowrap;">
            <button class="btn btn-ghost btn-sm btn-icon" onclick='openCCModal(${idJs})' title="Edit spelling / org">✎</button>
            ${onLetter ? '<span style="font-size:10px;color:var(--text-dim);">on letter</span>'
              : `<button class="btn btn-primary btn-sm" style="font-size:10px;padding:2px 8px;" onclick='addCCFromLib(${idJs})'>+ Add</button>`}
            <button class="btn btn-ghost btn-sm btn-icon" onclick='deleteCCFromLib(${idJs})' title="Remove from master list (retired)" style="color:var(--red);">✕</button>
          </div>
        </td>
      </tr>`;
    }).join('');
    document.getElementById('cc-lib-count').textContent = `(${filtered.length})`;
    const ind = document.getElementById('cc-lib-sort-ind');
    if (ind) ind.textContent = ccLibSortDir === 'desc' ? 'Z–A' : 'A–Z';
    const btn = document.getElementById('cc-lib-sort-btn');
    if (btn) btn.title = ccLibSortDir === 'desc' ? 'Sorted Z–A. Click for A–Z.' : 'Sorted A–Z. Click for Z–A.';
  };
  window.sortCCLib = function (dir) {
    if (dir === 'asc' || dir === 'desc') ccLibSortDir = dir;
    else ccLibSortDir = ccLibSortDir === 'asc' ? 'desc' : 'asc';
    ls_set(STORE.cc_lib, ccLib);
    renderCCLib();
  };
  window.addCCFromLib = function (libId) {
    const entry = ccLib.find(p => p.id === libId);
    if (!entry || ccList.find(c => c.name.toLowerCase() === entry.name.toLowerCase())) return;
    ccList.push({ id: Date.now(), name: entry.name, org: entry.org, role: entry.role || '' });
    persistAll(); renderCC(); renderCCLib(); renderLetter();
  };
  window.deleteCC = function (id) {
    const row = ccList.find(c => c.id === id);
    if (row && isContractManagerOnLetter(row)) return;
    ccList = ccList.filter(c => c.id !== id);
    persistAll(); renderCC(); renderCCLib(); renderLetter();
  };
  window.deleteCCFromLib = function (libId) {
    const person = ccLib.find(p => p.id === libId);
    if (!person) return;
    const key = ccNameKey(person.name);
    retireName(person.name);
    ccLib = ccLib.filter(p => p.id !== libId);
    persistCCLib();
    ccList = ccList.filter(c => ccNameKey(c.name) !== key);
    ccAssignments = ccAssignments.filter(a => ccNameKey(a.name) !== key);
    persistCcRules();
    if (liveLists.ccAlways && liveLists.ccAlways.length) {
      liveLists.ccAlways = liveLists.ccAlways.filter(p => ccNameKey(typeof p === 'string' ? p : p.name) !== key);
      persistLists();
    }
    persistAll();
    renderCCLib();
    renderCC();
    renderCcRules();
    renderLetter();
  };
  function setCcOrgSelect(org) {
    const sel = document.getElementById('cc-org');
    if (!sel) return;
    const v = org || 'DelDOT';
    if (![...sel.options].some(o => o.value === v || o.text === v)) {
      const opt = document.createElement('option');
      opt.value = v;
      opt.textContent = v;
      sel.appendChild(opt);
    }
    sel.value = v;
  }

  function applyCcNameChange(oldName, person) {
    const name = String(person.name || '').trim();
    if (!name) return;
    const org = person.org || 'DelDOT';
    const role = person.role || '';
    const oldKey = ccNameKey(oldName);
    const newKey = ccNameKey(name);
    unretireName(name);
    if (oldKey && oldKey !== newKey) retireName(oldName);
    let lib = (oldKey && ccLib.find(p => ccNameKey(p.name) === oldKey))
      || ccLib.find(p => ccNameKey(p.name) === newKey);
    if (lib) {
      lib.name = name;
      lib.org = org;
      lib.role = role;
    } else {
      ccLib.push({ id: 'cl' + Date.now(), name, org, role });
    }
    persistCCLib();
    ccList.forEach(c => {
      if (ccNameKey(c.name) === oldKey || ccNameKey(c.name) === newKey) {
        c.name = name;
        c.org = org;
        if (role) c.role = role;
      }
    });
    ccAssignments.forEach(a => {
      if (oldKey && ccNameKey(a.name) === oldKey) a.name = name;
    });
    persistCcRules();
    if (liveLists.ccAlways && liveLists.ccAlways.length) {
      liveLists.ccAlways = liveLists.ccAlways.map(p => {
        const n = typeof p === 'string' ? p : p.name;
        if (ccNameKey(n) !== oldKey) return p;
        return typeof p === 'string' ? name : Object.assign({}, p, { name, org });
      });
      persistLists();
    }
  }

  window.saveCC = function () {
    const name = val('cc-name').trim();
    if (!name) return;
    const org = val('cc-org') || 'DelDOT';
    const role = val('cc-role').trim();
    const libId = val('cc-edit-lib-id');
    const letterId = val('cc-edit-letter-id');
    const addToLetter = !!(document.getElementById('cc-add-to-letter') && document.getElementById('cc-add-to-letter').checked);
    let oldName = name;
    if (libId) {
      const p = ccLib.find(x => String(x.id) === String(libId));
      if (p) oldName = p.name;
    } else if (letterId) {
      const c = ccList.find(x => String(x.id) === String(letterId));
      if (c) oldName = c.name;
    }
    applyCcNameChange(oldName, { name, org, role });
    if (addToLetter) addPersonToLetter(name, org);
    closeModal('cc-modal');
    persistAll();
    renderCCLib();
    renderCC();
    renderCcRules();
    renderLetter();
  };

  window.renderRevisions = function () {
    const tl = document.getElementById('rev-timeline');
    if (!revisions.length) {
      tl.innerHTML = '<div class="empty-state"><div class="empty-label">No revisions yet — import a form to start REV 01</div></div>';
    } else {
      tl.innerHTML = [...revisions].reverse().map(rev => `
        <div class="rev-item">
          <div class="rev-num">REV ${String(rev.num).padStart(2, '0')}</div>
          <div class="rev-meta">
            <div class="rev-date">${esc(rev.date)}</div>
            <div class="rev-note">${esc(rev.notes)}</div>
            ${(rev.items || []).length ? `<div class="rev-changes">${rev.items.map(i => `<span class="rev-change-chip">${esc(i)}</span>`).join('')}</div>` : ''}
          </div>
        </div>`).join('');
    }
    document.getElementById('rev-count').textContent = revisions.length;
    document.getElementById('rev-display').textContent = 'REV ' + String(currentRev).padStart(2, '0');
  };
  window.saveRevision = function () {
    const notes = val('rev-notes').trim();
    const itemsStr = val('rev-items').trim();
    currentRev++;
    revisions.push({
      num: currentRev,
      date: headerToday(),
      notes: notes || 'No notes.',
      items: itemsStr ? itemsStr.split(',').map(s => s.trim()) : [],
    });
    persistAll();
    closeModal('rev-modal');
    renderRevisions();
  };

  function actionHtml(item) {
    const notes = (item.actionNotes || '').split('\n').filter(Boolean);
    const first = notes[0] || '';
    const rest = notes.slice(1);
    let html = '';
    if (item.action === 'test') html += `<span class="letter-highlight" style="background:#ffff80;">${esc(first || 'Must be tested and approved prior to use.')}</span>`;
    else if (item.action === 'not-approved') html += `<strong>${esc(first || 'Not approved.')}</strong>`;
    else html += esc(first);
    rest.forEach(line => { html += '<br>' + esc(line); });
    return html;
  }

  function letterEditAttr(kind) {
    return `contenteditable="true" spellcheck="true" class="letter-edit" data-edit="${kind}"`;
  }

  function persistLetterHtml() {
    const doc = document.getElementById('letter-doc');
    if (!doc) return;
    ls_set(STORE.letter, { dirty: !!letterPreviewDirty, html: letterPreviewDirty ? doc.innerHTML : '' });
  }

  function clearLetterEdits() {
    letterPreviewDirty = false;
    ls_set(STORE.letter, { dirty: false, html: '' });
    updateLetterEditBanner();
  }

  function markLetterDirty() {
    letterPreviewDirty = true;
    persistLetterHtml();
    updateLetterEditBanner();
  }

  function updateLetterEditBanner() {
    const el = document.getElementById('letter-edit-banner');
    if (!el) return;
    el.hidden = !letterPreviewDirty;
  }

  function setLetterEditable(on) {
    document.querySelectorAll('#letter-doc [data-edit]').forEach((el) => {
      el.setAttribute('contenteditable', on ? 'true' : 'false');
    });
  }

  function itemByEditId(id) {
    const want = String(id);
    return items.find((i) => String(i.id) === want);
  }

  function applyLetterFieldEdit(el) {
    const kind = el.getAttribute('data-edit');
    const id = el.getAttribute('data-item-id');
    const text = (el.innerText || '').replace(/\u00a0/g, ' ').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
    if (kind === 'source') {
      const item = itemByEditId(id);
      if (!item || !SOSEngine.parseSourceLineText) return;
      const parsed = SOSEngine.parseSourceLineText(text);
      if (parsed.srcName) {
        item.srcName = parsed.srcName;
        item.srcLoc = parsed.srcLoc;
        item.mfgName = parsed.srcName;
        item.mfgLoc = parsed.srcLoc;
      }
      item.altName = parsed.altName;
      item.altLoc = parsed.altLoc;
      if (parsed.altName) item.altMfgName = parsed.altName;
      persistAll();
      renderItems();
    } else if (kind === 'action') {
      const item = itemByEditId(id);
      if (!item) return;
      item.actionNotes = text;
      persistAll();
      renderItems();
    } else if (kind === 'to') {
      const lines = text.split('\n').map((s) => s.trim()).filter(Boolean);
      if (lines[0] && lines[0] !== '[Contractor]') {
        setVal('ph-contractor', lines[0]);
        setVal('ph-contractor-addr', lines.slice(1).join('\n'));
        persistProject();
      }
    } else if (kind === 'questions') {
      const m = text.match(/call me at\s+(.+)$/i);
      if (m) {
        setVal('ph-author-phone', m[1].trim());
        persistAuthor();
      }
    }
  }

  function wireLetterEditing() {
    const doc = document.getElementById('letter-doc');
    if (!doc) return;
    if (doc.dataset.editWired !== '1') {
      doc.dataset.editWired = '1';
      doc.addEventListener('input', (e) => {
        const t = e.target && e.target.closest && e.target.closest('[data-edit]');
        if (!t) return;
        markLetterDirty();
      });
      doc.addEventListener('focusout', (e) => {
        const t = e.target && e.target.closest && e.target.closest('[data-edit]');
        if (!t) return;
        applyLetterFieldEdit(t);
      });
      doc.addEventListener('paste', (e) => {
        const t = e.target && e.target.closest && e.target.closest('[data-edit]');
        if (!t) return;
        e.preventDefault();
        const paste = (e.clipboardData || window.clipboardData).getData('text/plain');
        document.execCommand('insertText', false, paste);
      });
      doc.addEventListener('dragover', (e) => { e.preventDefault(); });
      doc.addEventListener('drop', (e) => { e.preventDefault(); });
    }
    setLetterEditable(!highlightMode);
  }

  function loadLetterEdits() {
    const saved = cloudCacheReady ? ls_get(STORE.letter, null) : null;
    if (!saved || !saved.dirty || !saved.html) return;
    const doc = document.getElementById('letter-doc');
    if (!doc) return;
    letterPreviewDirty = true;
    doc.innerHTML = saved.html;
    wireLetterEditing();
    updateLetterEditBanner();
  }

  window.renderLetter = function (force) {
    const rebuild = force === true || (force && force.force);
    if (syncContractManagerCcList()) {
      persistAll();
      renderCC();
    }
    if (letterPreviewDirty && !rebuild) {
      patchLetterCcBlock();
      updateLetterEditBanner();
      return;
    }
    if (rebuild) letterPreviewDirty = false;
    const contract = val('ph-contract');
    const title = (val('ph-title') || '').toUpperCase();
    const contractor = val('ph-contractor');
    const contrAddr = (val('ph-contractor-addr') || '').trim();
    const dateStr = SOSEngine.formatLongDate(val('ph-date'));
    if (!signedAt) {
      signedAt = new Date().toISOString();
      persistProject();
    }
    const author = currentAuthor();
    const digitalLines = (SOSEngine.digitalSignatureLines
      ? SOSEngine.digitalSignatureLines(signedAt, author.name)
      : ['Digitally signed by', author.name]).map(esc).join('<br>');
    const sigImg = signatureImage
      ? `<img class="letter-sig-img" src="${signatureImage}" alt="signature" contenteditable="false">`
      : '';
    const addrHtml = contrAddr
      ? contrAddr.split('\n').map(l => esc(l.trim())).filter(Boolean).join('<br>')
      : '<em style="color:#aaa;">[Contractor address — click ✎]</em>';
    const phrase = SOSEngine.contractPhrase({
      contract: contract || '[NUMBER]',
      title,
      docKind: val('ph-dockind'),
    });

    const sections = SOSLetterExport.letterItemsHtml(items, {
      esc,
      letterSectionLines: SOSEngine.letterSectionLines,
      sourceLine: SOSEngine.sourceLine,
      actionHtml,
    });

    const ccHtml = (window.SOSLetterExport && SOSLetterExport.letterCcHtml)
      ? SOSLetterExport.letterCcHtml(ccList, esc, {
        emptyHtml: '<em style="color:#aaa;">(none)</em>',
        editAttr: letterEditAttr('cc'),
      })
      : ('<div class="letter-cc" ' + letterEditAttr('cc') + '>cc: '
        + (ccList.map(cc => `${esc(cc.name)}, ${esc(cc.org)}`).join('<br>') || '<em style="color:#aaa;">(none)</em>')
        + '</div>');
    const empty = !items.length
      ? '<p style="color:#888;font-style:italic;">Drop a contractor SOS spreadsheet or form PDF on the Import tab to generate this letter.</p>' : '';

    const headerSrc = new URL('sos/letterhead-header.jpg', window.location.href).href;
    const footerSrc = new URL('sos/letterhead-footer.png', window.location.href).href;
    const inner = `
      <div class="letter-letterhead" contenteditable="false">
        <img src="${headerSrc}" alt="State of Delaware Department of Transportation">
        <div class="letter-secretary">${esc(SOSData.CONTACTS.secretary)}<br>Secretary</div>
      </div>
      <div class="letter-date" ${letterEditAttr('date')}>${esc(dateStr)}</div>
      <div class="letter-to" ${letterEditAttr('to')}>${esc(contractor || '[Contractor]')}<br>${addrHtml}</div>
      <div class="letter-body">
        <p ${letterEditAttr('intro')}>The following material sources have been reviewed by this office for <strong>${esc(phrase)}</strong> as to their acceptability for use on this project. Please note that all materials must conform to the Standard Specifications, and Special Provisions, and/or Plans governing this project. The following action must be taken in order that we may expedite the inspection and approval of the material.</p>
      </div>
      ${empty}${sections}
      <div class="letter-closing">
      <hr class="letter-divider">
      <div class="letter-questions" ${letterEditAttr('questions')}>If you have any questions, please call me at ${esc(author.phone)}.</div>
      <div class="letter-sig${signatureImage ? ' has-image' : ''}">
        Sincerely,
        <div class="letter-sig-row">
          ${sigImg}
          <div class="letter-sig-digital">${digitalLines}</div>
        </div>
        <div class="letter-sig-name">${esc(author.name)}<br>${esc(author.title)}</div>
      </div>
      <div class="letter-cc">${ccHtml}</div>
      </div>
    `;
    const wrap = window.SOSLetterExport && SOSLetterExport.wrapLetterPages;
    const doc = document.getElementById('letter-doc');
    doc.innerHTML = wrap
      ? wrap(inner, footerSrc)
      : inner + `<div class="letter-official-footer"><img src="${footerSrc}" alt="DelDOT"></div>`;
    wireLetterEditing();
    updateLetterEditBanner();
    persistLetterHtml();
  };
  window.refreshLetter = function () {
    persistProject();
    clearLetterEdits();
    if (typeof applyListsToOpenLetter === 'function' && items.length) applyListsToOpenLetter();
    else renderLetter(true);
  };

  window.renderWarnings = function () {
    const box = document.getElementById('warn-box');
    const contractFilled = !!val('ph-contract').trim();
    const list = [...warnings].filter(w => {
      if (!contractFilled) return true;
      return !/blank on the form|application \/ contract number is blank/i.test(w);
    });
    if (!contractFilled && items.length && !list.some(w => /blank/i.test(w))) {
      list.unshift('Application / contract number is blank — required on the issued letter.');
    }
    if (!list.length) { box.style.display = 'none'; box.innerHTML = ''; return; }
    box.style.display = 'block';
    box.innerHTML = `<div class="warn-banner"><strong>REVIEW</strong><div style="margin-top:4px;">${list.map(w => '• ' + esc(w)).join('<br>')}</div></div>`;
  };

  window.openModal = function (id) { document.getElementById(id).classList.add('open'); };
  window.closeModal = function (id) { document.getElementById(id).classList.remove('open'); };
  window.openContractorModal = function () {
    const addr = val('ph-contractor-addr');
    const parts = addr.split('\n');
    setVal('cm-name', val('ph-contractor'));
    setVal('cm-street', parts[0] || '');
    setVal('cm-citystatezip', parts.slice(1).join(', ') || '');
    openModal('contractor-modal');
  };
  window.saveContractorModal = function () {
    const name = val('cm-name').trim();
    const addr = [val('cm-street').trim(), val('cm-citystatezip').trim()].filter(Boolean).join('\n');
    if (!name) { alert('Company name required.'); return; }
    setVal('ph-contractor', name);
    setVal('ph-contractor-addr', addr);
    persistProject(); renderLetter(true); closeModal('contractor-modal');
  };
  window.openAddModal = function () {
    editingItemId = null;
    specTags = []; subItemTags = [];
    renderSpecTags(); renderSubItemTags();
    ['f-desc', 'f-src-name', 'f-src-loc', 'f-src-addr', 'f-src-phone', 'f-alt-name', 'f-alt-loc', 'f-alt-addr', 'f-action-notes', 'f-test-date'].forEach(id => setVal(id, ''));
    setVal('f-action', 'approved');
    document.getElementById('f-apl').checked = false;
    document.getElementById('f-one-source').checked = false;
    document.getElementById('f-on-file').checked = false;
    fillActionNotePresets();
    fillActionNotesForType('approved', { force: true });
    openModal('add-modal');
  };

  function fillActionNotePresets() {
    const sel = document.getElementById('f-action-note-preset');
    if (!sel) return;
    const current = val('f-action-notes');
    const presets = SOSData.actionNotePresets(val('ph-district'), listsForEngine());
    sel.innerHTML = '<option value="">Choose a stock note…</option>' + presets.map(p =>
      `<option value="${esc(p.id)}">${esc(p.label)}</option>`
    ).join('');
    const match = presets.find(p => p.notes.trim() === String(current || '').trim());
    sel.value = match ? match.id : '';
  }

  function notesAreStock(text) {
    const t = String(text || '').trim();
    if (!t) return true;
    return SOSData.actionNotePresets(val('ph-district'), listsForEngine()).some(p => p.notes.trim() === t)
      || Object.values(SOSData.ACTION_TEXT).some(s => String(s).trim() === t);
  }

  function fillActionNotesForType(action, opts) {
    const notes = SOSData.stockNotesForAction(action, val('ph-district'), listsForEngine());
    const el = document.getElementById('f-action-notes');
    if (!el) return;
    const force = !!(opts && opts.force);
    if (!force && !notesAreStock(el.value)) return;
    el.value = notes;
    if (action === 'apl') document.getElementById('f-apl').checked = true;
    if (action === 'on-file') document.getElementById('f-on-file').checked = true;
    fillActionNotePresets();
  }

  window.onItemActionTypeChange = function () {
    fillActionNotesForType(val('f-action'), { force: editingItemId == null || notesAreStock(val('f-action-notes')) });
  };

  window.applyActionNotePreset = function (id) {
    if (!id) return;
    const preset = SOSData.actionNotePresets(val('ph-district'), listsForEngine()).find(p => p.id === id);
    if (!preset) return;
    setVal('f-action-notes', preset.notes);
    if (preset.action) setVal('f-action', preset.action);
    if (preset.action === 'apl') document.getElementById('f-apl').checked = true;
    if (preset.action === 'on-file') document.getElementById('f-on-file').checked = true;
  };
  window.openCCModal = function (libId, letterId) {
    setVal('cc-edit-lib-id', libId || '');
    setVal('cc-edit-letter-id', letterId != null && letterId !== '' ? String(letterId) : '');
    setVal('cc-name', '');
    setVal('cc-role', '');
    setCcOrgSelect('DelDOT');
    const addBox = document.getElementById('cc-add-to-letter');
    const title = document.getElementById('cc-modal-title');
    if (libId) {
      const p = ccLib.find(x => String(x.id) === String(libId));
      if (p) {
        setVal('cc-name', p.name);
        setCcOrgSelect(p.org || 'DelDOT');
        setVal('cc-role', p.role || '');
      }
      if (title) title.textContent = 'Edit library person';
      if (addBox) addBox.checked = !!(p && ccList.some(c => ccNameKey(c.name) === ccNameKey(p.name)));
    } else if (letterId != null && letterId !== '') {
      const c = ccList.find(x => String(x.id) === String(letterId));
      if (c) {
        setVal('cc-name', c.name);
        setCcOrgSelect(c.org || 'DelDOT');
        setVal('cc-role', c.role || '');
      }
      if (title) title.textContent = 'Edit name on this letter';
      if (addBox) addBox.checked = true;
    } else {
      if (title) title.textContent = 'Add CC person';
      if (addBox) addBox.checked = true;
    }
    openModal('cc-modal');
  };
  window.openRevModal = function () { setVal('rev-notes', ''); setVal('rev-items', ''); openModal('rev-modal'); };

  window.renderSpecTags = function () {
    const container = document.getElementById('spec-tags-container');
    const input = document.getElementById('spec-tag-input');
    container.querySelectorAll('.spec-tag').forEach(e => e.remove());
    specTags.forEach((tag, i) => {
      const span = document.createElement('span');
      span.className = 'spec-tag';
      span.innerHTML = `${esc(tag)} <span class="spec-tag-x" onclick="removeSpecTag(${i})">×</span>`;
      container.insertBefore(span, input);
    });
  };
  window.removeSpecTag = function (i) { specTags.splice(i, 1); renderSpecTags(); };
  window.handleSpecTagInput = function (e) {
    const input = e.target;
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      let v = input.value.trim().replace(/,$/, '');
      if (v) {
        if (!v.startsWith('#')) v = '#' + v;
        v = v.toUpperCase();
        if (!specTags.includes(v)) specTags.push(v);
        input.value = '';
        renderSpecTags();
        document.getElementById('spec-dd').classList.remove('open');
      }
    }
    if (e.key === 'Backspace' && input.value === '' && specTags.length) { specTags.pop(); renderSpecTags(); }
  };
  window.specDropdownSearch = function (q) {
    const dd = document.getElementById('spec-dd');
    q = (q || '').trim().toLowerCase().replace(/^#/, '');
    if (!q) { dd.classList.remove('open'); dd.innerHTML = ''; return; }
    const seen = new Set();
    const matches = specLib.filter((s) => {
      const num = String(s.num || '').toUpperCase();
      if (seen.has(num)) return false;
      const label = specPickerDesc(s);
      const hit = num.replace('#', '').toLowerCase().includes(q) || label.toLowerCase().includes(q);
      if (!hit) return false;
      seen.add(num);
      return true;
    }).slice(0, 12);
    if (!matches.length) { dd.classList.remove('open'); return; }
    dd.innerHTML = matches.map(s => {
      const label = specPickerDesc(s);
      return `<div class="spec-dd-option" onmousedown="specDdSelect(event,'${s.num.replace(/'/g, "\\'")}')"><span class="spec-dd-num">${esc(s.num)}</span><span class="spec-dd-desc">${esc(label)}</span></div>`;
    }).join('');
    dd.classList.add('open');
  };
  window.specDdSelect = function (e, num) {
    e.preventDefault();
    if (!specTags.includes(num)) specTags.push(num);
    const entry = specLib.find(s => s.num === num);
    const label = specPickerDesc(entry);
    if (label && !val('f-desc')) setVal('f-desc', label);
    document.getElementById('spec-tag-input').value = '';
    document.getElementById('spec-dd').classList.remove('open');
    renderSpecTags();
  };

  window.renderSubItemTags = function () {
    const container = document.getElementById('subitem-tags-container');
    const input = document.getElementById('subitem-tag-input');
    container.querySelectorAll('.spec-tag').forEach(e => e.remove());
    subItemTags.forEach((tag, i) => {
      const span = document.createElement('span');
      span.className = 'spec-tag';
      span.style.background = 'var(--green-bg)';
      span.innerHTML = `${esc(tag)} <span class="spec-tag-x" onclick="removeSubItemTag(${i})">×</span>`;
      container.insertBefore(span, input);
    });
  };
  window.removeSubItemTag = function (i) { subItemTags.splice(i, 1); renderSubItemTags(); };
  window.handleSubItemInput = function (e) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      const v = e.target.value.trim().replace(/,$/, '');
      if (v) { subItemTags.push(v); e.target.value = ''; renderSubItemTags(); }
    }
  };

  window.srcAutocomplete = function (which, q) {
    const dd = document.getElementById(which === 'primary' ? 'src-dd-primary' : 'src-dd-alt');
    q = (q || '').trim().toLowerCase();
    srcFocusIdx[which] = -1;
    if (!q) { dd.classList.remove('open'); return; }
    const matches = sourceLib.filter(s =>
      s.name.toLowerCase().includes(q) || (s.loc || '').toLowerCase().includes(q) || (s.tags || []).some(t => t.toLowerCase().includes(q))
    ).slice(0, 8);
    dd.innerHTML = matches.map(s =>
      `<div class="src-option" onmousedown="srcSelect(event,'${which}','${s.id}')">
        <div class="src-option-name">${esc(s.name)}</div>
        <div class="src-option-detail">${esc(s.loc || '')}${s.addr ? ' · ' + esc(s.addr) : ''}</div>
      </div>`
    ).join('') || '<div style="padding:8px 10px;font-size:11px;color:var(--text-dim);">No matches</div>';
    dd.classList.add('open');
  };
  window.srcSelect = function (e, which, id) {
    e.preventDefault();
    const s = sourceLib.find(x => x.id === id);
    if (!s) return;
    document.getElementById(which === 'primary' ? 'src-dd-primary' : 'src-dd-alt').classList.remove('open');
    if (which === 'primary') {
      setVal('f-src-name', s.name); setVal('f-src-loc', s.loc || ''); setVal('f-src-addr', s.addr || ''); setVal('f-src-phone', s.phone || '');
    } else {
      setVal('f-alt-name', s.name); setVal('f-alt-loc', s.loc || ''); setVal('f-alt-addr', s.addr || '');
    }
  };
  window.srcKeyNav = function () {};

  window.saveItem = function () {
    const pending = val('spec-tag-input').trim();
    if (pending) {
      specTags.push(pending.startsWith('#') ? pending.toUpperCase() : '#' + pending.toUpperCase());
      setVal('spec-tag-input', '');
    }
    const subPend = val('subitem-tag-input').trim();
    if (subPend) subItemTags.push(subPend);
    if (!specTags.length) { alert('Add at least one spec number.'); return; }
    const newItem = {
      id: editingItemId || Date.now(),
      specs: [...specTags],
      letterSpecs: [...specTags],
      desc: SOSData.cleanSpecLibraryDesc(val('f-desc'), val('f-src-name') ? [val('f-src-name')] : []) || val('f-desc'),
      subItems: [...subItemTags],
      srcName: val('f-src-name'),
      srcLoc: val('f-src-loc'),
      srcAddr: val('f-src-addr'),
      srcPhone: val('f-src-phone'),
      altName: val('f-alt-name'),
      altLoc: val('f-alt-loc'),
      altAddr: val('f-alt-addr'),
      action: val('f-action'),
      actionNotes: val('f-action-notes'),
      apl: document.getElementById('f-apl').checked,
      oneSource: document.getElementById('f-one-source').checked,
      onFile: document.getElementById('f-on-file').checked,
      testDate: val('f-test-date'),
      family: SOSEngine.familyFromSpec(specTags[0], val('f-desc'), subItemTags.join(' ')),
    };
    autoSaveSource(newItem.srcName, newItem.srcLoc, newItem.srcAddr, newItem.srcPhone);
    newItem.specs.forEach(n => autoSaveSpec(n, newItem.desc, newItem.srcName, newItem.srcLoc, newItem.srcAddr, newItem.srcPhone));
    if (editingItemId != null) {
      const idx = items.findIndex(i => i.id === editingItemId);
      // Keep metadata the modal does not edit (primaryNeedsTest, altTestDate,
      // specDescs, formSpecs, hiddenSpecs, reviewFlags, groupedFrom, …) so the
      // letter keeps "(requires testing)", alt tested dates, and review flags.
      if (idx >= 0) {
        const merged = Object.assign({}, items[idx], newItem, { id: items[idx].id });
        if (newItem.action !== 'test') merged.primaryNeedsTest = false;
        items[idx] = merged;
      }
      editingItemId = null;
    } else items.push(newItem);
    persistAll();
    closeModal('add-modal');
    renderItems(); renderLetter(true); renderSourceLib();
  };
  window.editItem = function (id) {
    const item = items.find(i => i.id === id);
    if (!item) return;
    editingItemId = id;
    specTags = [...(item.letterSpecs || item.specs || [])];
    subItemTags = [...(item.subItems || [])];
    renderSpecTags(); renderSubItemTags();
    setVal('f-desc', item.desc || '');
    setVal('f-src-name', item.srcName || '');
    setVal('f-src-loc', item.srcLoc || '');
    setVal('f-src-addr', item.srcAddr || '');
    setVal('f-src-phone', item.srcPhone || '');
    setVal('f-alt-name', item.altName || '');
    setVal('f-alt-loc', item.altLoc || '');
    setVal('f-alt-addr', item.altAddr || '');
    setVal('f-action', item.action || 'approved');
    setVal('f-action-notes', item.actionNotes || '');
    setVal('f-test-date', item.testDate || '');
    document.getElementById('f-apl').checked = !!item.apl;
    document.getElementById('f-one-source').checked = !!item.oneSource;
    document.getElementById('f-on-file').checked = !!item.onFile;
    fillActionNotePresets();
    openModal('add-modal');
  };
  window.deleteItem = function (id) {
    if (!confirm('Remove this item?')) return;
    items = items.filter(i => i.id !== id);
    persistAll(); renderItems(); renderLetter(true);
  };
  window.clearAllItems = function () {
    newLetter();
  };

  window.newLetter = function (opts) {
    const silent = !!(opts && opts.silent);
    if (!silent && jobIsDirty() && !confirm('Start a new letter? This clears the current job (header, items, CC on this letter, revisions). The name library, APL, and chart stay.')) {
      return false;
    }
    resetCurrentJob();
    switchTab('import', document.querySelector('.tab[data-tab="import"]'));
    return true;
  };

  function jobIsDirty() {
    return items.length > 0
      || ccList.length > 0
      || !!(val('ph-contract') || val('ph-title') || val('ph-contractor'));
  }

  function resetCurrentJob() {
    items = [];
    ccList = [];
    warnings = [];
    revisions = [];
    currentRev = 1;
    parsedImport = null;
    lastSubmittal = null;
    lastSubmittals = [];
    setVal('ph-contract', '');
    setVal('ph-title', '');
    setVal('ph-contractor', '');
    setVal('ph-contractor-addr', '');
    setVal('ph-contact', '');
    setVal('ph-dockind', 'application');
    setVal('ph-date', headerToday());
    signedAt = new Date().toISOString();
    const rev = document.getElementById('rev-display');
    if (rev) rev.textContent = 'REV 01';
    const preview = document.getElementById('import-preview-block');
    if (preview) preview.style.display = 'none';
    const drop = document.getElementById('drop-label');
    if (drop) drop.textContent = 'Drop DelDOT SOS spreadsheet here';
    const file = document.getElementById('file-input');
    if (file) file.value = '';
    const status = document.getElementById('import-status');
    if (status) status.style.display = 'none';
    persistAll();
    updateContractWarn();
    refreshSpecYearFromContract();
    clearLetterEdits();
    renderItems();
    renderCC();
    renderCCLib();
    renderRevisions();
    renderLetter(true);
    renderWarnings();
  }

  window.renderSourceLib = function () {
    const tbody = document.getElementById('lib-tbody');
    const q = (document.getElementById('lib-search')?.value || '').toLowerCase();
    const filtered = q
      ? sourceLib.filter(s => s.name.toLowerCase().includes(q) || (s.loc || '').toLowerCase().includes(q) || (s.tags || []).some(t => t.toLowerCase().includes(q)))
      : sourceLib;
    const shown = filtered.slice(0, LIB_TABLE_CAP);
    const extra = (filtered.length > LIB_TABLE_CAP)
      ? `<tr><td colspan="6" style="font-size:11px;color:var(--text-mid);padding:10px;">Showing ${LIB_TABLE_CAP} of ${filtered.length} sources. Type more of the name to narrow it down.</td></tr>`
      : '';
    tbody.innerHTML = shown.map(s => `
      <tr>
        <td style="font-weight:500;">${esc(s.name)}</td>
        <td>${esc(s.loc || '')}</td>
        <td>${esc(s.addr || '')}</td>
        <td style="font-family:var(--mono);font-size:11px;">${esc(s.phone || '')}</td>
        <td>${(s.tags || []).map(t => `<span class="lib-tag">${esc(t)}</span>`).join('')}</td>
        <td><button class="btn btn-ghost btn-sm" onclick="openSourceModal('${s.id}')">✎</button></td>
      </tr>`).join('') + extra;
    saveSourceLib();
  };
  window.openSourceModal = function (editId, prefillName, callback) {
    setVal('sl-edit-id', editId || '');
    slActiveTags = [];
    _srcModalCallback = callback || null;
    ['sl-name', 'sl-loc', 'sl-addr', 'sl-phone', 'sl-contact'].forEach(id => setVal(id, ''));
    if (editId) {
      const s = sourceLib.find(x => x.id === editId);
      if (s) {
        setVal('sl-name', s.name); setVal('sl-loc', s.loc || ''); setVal('sl-addr', s.addr || '');
        setVal('sl-phone', s.phone || ''); setVal('sl-contact', s.contact || '');
        slActiveTags = [...(s.tags || [])];
      }
    } else if (prefillName) setVal('sl-name', prefillName);
    renderSlPresetTags(); renderSlActiveTags();
    openModal('source-modal');
  };
  function renderSlPresetTags() {
    document.getElementById('sl-tag-preset').innerHTML = SOSData.PRESET_TAGS.map(t => {
      const active = slActiveTags.includes(t);
      return `<button class="btn btn-sm" style="font-size:10px;font-family:var(--mono);padding:3px 8px;${active ? 'background:var(--deldot);color:white;' : 'background:var(--surface2);border:1px solid var(--border);'}" onclick="togglePresetTag('${t}')">${t}</button>`;
    }).join('');
  }
  window.togglePresetTag = function (tag) {
    const i = slActiveTags.indexOf(tag);
    if (i >= 0) slActiveTags.splice(i, 1); else slActiveTags.push(tag);
    renderSlPresetTags(); renderSlActiveTags();
  };
  window.addCustomTag = function () {
    const v = val('sl-tag-input').trim();
    if (v && !slActiveTags.includes(v)) slActiveTags.push(v);
    setVal('sl-tag-input', '');
    renderSlActiveTags();
  };
  function renderSlActiveTags() {
    document.getElementById('sl-tags-active').innerHTML = slActiveTags.map((t, i) =>
      `<span class="lib-tag">${esc(t)} <span class="lib-tag-x" onclick="removeSlTag(${i})">×</span></span>`
    ).join('') || '<span style="font-size:11px;color:var(--text-dim);">No tags</span>';
  }
  window.removeSlTag = function (i) { slActiveTags.splice(i, 1); renderSlActiveTags(); renderSlPresetTags(); };
  window.saveSource = function () {
    const name = val('sl-name').trim();
    if (!name) return;
    const entry = { id: val('sl-edit-id') || ('s' + Date.now()), name, loc: val('sl-loc'), addr: val('sl-addr'), phone: val('sl-phone'), contact: val('sl-contact'), tags: [...slActiveTags] };
    const idx = sourceLib.findIndex(s => s.id === entry.id);
    if (idx >= 0) sourceLib[idx] = entry; else sourceLib.push(entry);
    saveSourceLib(); closeModal('source-modal'); renderSourceLib();
  };

  window.renderSpecLibTab = function () {
    const tbody = document.getElementById('spec-lib-tbody');
    const q = (document.getElementById('spec-lib-search')?.value || '').toLowerCase();
    const filtered = (q ? specLib.filter(s => s.num.toLowerCase().includes(q) || (s.desc || '').toLowerCase().includes(q)) : [...specLib])
      .sort((a, b) => a.num.localeCompare(b.num));
    const shown = filtered.slice(0, LIB_TABLE_CAP);
    const extra = (filtered.length > LIB_TABLE_CAP)
      ? `<tr><td colspan="4" style="font-size:11px;color:var(--text-mid);padding:10px;">Showing ${LIB_TABLE_CAP} of ${filtered.length} specs. Type a spec number to find the rest.</td></tr>`
      : '';
    tbody.innerHTML = shown.map(s => `
      <tr>
        <td><span style="font-family:var(--mono);font-weight:700;color:var(--deldot);">${esc(s.num)}</span></td>
        <td>${esc(specPickerDesc(s) || s.desc || '')}</td>
        <td>${esc(s.lastSrcName || '—')}</td>
        <td><button class="btn btn-ghost btn-sm" onclick="openSpecLibModal('${s.num.replace(/'/g, "\\'")}')">✎</button></td>
      </tr>`).join('') + extra;
    document.getElementById('specs-count').textContent = specLib.length;
    const lab = document.getElementById('spec-lib-count-label');
    if (lab) lab.textContent = shown.length + ' of ' + specLib.length + ' specs';
  };
  window.openSpecLibModal = function (num) {
    setVal('sl-spec-edit-id', num || '');
    setVal('sl-spec-num', ''); setVal('sl-spec-desc', ''); setVal('sl-spec-notes', '');
    if (num) {
      const e = specLib.find(s => s.num === num);
      if (e) { setVal('sl-spec-num', e.num); setVal('sl-spec-desc', e.desc || ''); setVal('sl-spec-notes', e.notes || ''); }
    }
    openModal('spec-lib-modal');
  };
  window.saveSpecLibEntry = function () {
    let num = val('sl-spec-num').trim().toUpperCase();
    if (!num) return;
    if (!num.startsWith('#')) num = '#' + num;
    const existing = specLib.find(s => s.num === num);
    if (existing) { existing.desc = SOSData.cleanSpecLibraryDesc(val('sl-spec-desc')) || val('sl-spec-desc'); existing.notes = val('sl-spec-notes'); }
    else specLib.push({ num, desc: SOSData.cleanSpecLibraryDesc(val('sl-spec-desc')) || val('sl-spec-desc'), notes: val('sl-spec-notes'), tags: [], lastSrcName: '', lastSrcLoc: '' });
    saveSpecLib(); closeModal('spec-lib-modal'); renderSpecLibTab();
  };

  function persistLists() {
    ls_set(STORE.lists, {
      aggregate: liveLists.aggregate || { entries: [] },
      sosDatabase: liveLists.sosDatabase && liveLists.sosDatabase.items
        ? { kind: 'sos-database', file: liveLists.sosDatabase.file || '', modified: liveLists.sosDatabase.modified || '', items: liveLists.sosDatabase.items }
        : undefined,
      fetchedAt: liveLists.fetchedAt || '',
      ccAlways: liveLists.ccAlways || [],
      language: liveLists.language || null,
    });
  }

  function looksLikeLanguageHarvest(obj) {
    return !!(obj && obj.kind === 'issued-language' && obj.bySpec && typeof obj.bySpec === 'object');
  }

  function looksLikeLibraryHarvest(obj) {
    return !!(obj && (obj.kind === 'issued-libraries' || obj.kind === 'issued-sources')
      && (Array.isArray(obj.sources) || Array.isArray(obj.specs)));
  }

  function ingestLibraryHarvest(bundle) {
    (bundle.sources || []).forEach(s => {
      autoSaveSource(s.name, s.loc, s.addr, s.phone, { tags: s.tags || [], silent: true });
    });
    (bundle.specs || []).forEach(s => {
      autoSaveSpec(s.num, s.desc, s.lastSrcName, s.lastSrcLoc, s.lastSrcAddr, s.lastSrcPhone, { silent: true });
    });
    saveSourceLib();
    saveSpecLib();
    renderSourceLib();
    renderSpecLibTab();
    const el = document.getElementById('lists-status') || document.getElementById('lib-harvest-status') || document.getElementById('spec-harvest-status');
    const msg = 'Loaded ' + (bundle.sources || []).length + ' sources and ' + (bundle.specs || []).length + ' specs from ' + (bundle.letters || 0) + ' issued letters. Saved in this browser.';
    ['lib-harvest-status', 'spec-harvest-status', 'lists-status'].forEach(id => {
      const n = document.getElementById(id);
      if (!n) return;
      n.style.display = 'block';
      n.className = 'ok-banner';
      n.textContent = msg;
    });
    if (el && el.id === 'lists-status') { /* already set */ }
  }

  function mergeLiveListsIntoLibraries() {
    const specByNum = new Set(specLib.map(s => String(s.num || '').toUpperCase()));
    let specAdded = 0;
    if (liveLists.sosDatabase && liveLists.sosDatabase.items) {
      Object.keys(liveLists.sosDatabase.items).forEach(num => {
        const rec = liveLists.sosDatabase.items[num];
        if (!rec || rec.na) return;
        const key = '#' + String(num).replace(/^#/, '');
        if (specByNum.has(key.toUpperCase())) return;
        autoSaveSpec(key, rec.desc || '', '', '', '', '', { silent: true });
        specAdded += 1;
      });
    }
    const srcKey = (n, loc) => String(n || '').toLowerCase() + '\0' + String(loc || '').toLowerCase();
    const haveSrc = new Set(sourceLib.map(s => srcKey(s.name, s.loc)));
    let srcAdded = 0;
    (liveLists.aggregate && liveLists.aggregate.entries || []).forEach(e => {
      if (!e.name) return;
      if (haveSrc.has(srcKey(e.name, e.loc))) return;
      const tags = e.material ? [e.material] : [];
      autoSaveSource(e.name, e.loc || '', '', '', { tags, silent: true });
      haveSrc.add(srcKey(e.name, e.loc));
      srcAdded += 1;
    });
    if (srcAdded) saveSourceLib();
    else updateSourceLibCounts();
    if (specAdded) saveSpecLib();
    else updateSpecLibCounts();
  }

  function ingestLanguageHarvest(language) {
    liveLists.language = language;
    persistLists();
    renderLists();
    applyListsToOpenLetter();
    const el = document.getElementById('lists-status');
    if (el) {
      const n = Object.keys((language && language.bySpec) || {}).length;
      el.style.display = 'block';
      el.className = 'ok-banner';
      el.textContent = 'Loaded issued-letter language for ' + n + ' spec numbers from ' + (language.letters || 0) + ' letters. Chart / APL still decide approved vs must-be-tested.';
    }
  }

  function looksLikeCcHarvest(obj) {
    if (!obj || typeof obj !== 'object') return false;
    if (obj.tack || obj.striping || obj.crack) return false;
    return Array.isArray(obj.always) || Array.isArray(obj.people);
  }

  function upsertCcLibPerson(name, org, opts) {
    const n = String(name || '').trim();
    if (!n) return null;
    if (!(opts && opts.force) && isRetiredName(n)) return null;
    const existing = ccLib.find(p => p.name.toLowerCase() === n.toLowerCase());
    if (existing) return existing;
    const entry = { id: 'cl' + Date.now() + '-' + ccLib.length, name: n, org: org || 'DelDOT', role: '' };
    ccLib.push(entry);
    persistCCLib();
    return entry;
  }

  function addPersonToLetter(name, org) {
    const n = String(name || '').trim();
    if (!n) return;
    if (ccList.find(c => c.name.toLowerCase() === n.toLowerCase())) return;
    ccList.push({ id: Date.now() + ccList.length, name: n, org: org || 'DelDOT', role: '' });
  }

  function ingestCcHarvest(harvest) {
    const always = harvest.always || [];
    const people = harvest.people && harvest.people.length ? harvest.people : always;
    people.forEach(p => {
      const name = typeof p === 'string' ? p : p.name;
      const org = (p && p.org) || 'DelDOT';
      upsertCcLibPerson(name, org);
    });
    liveLists.ccAlways = always.map(p => (
      typeof p === 'string' ? { name: p, org: 'DelDOT' } : { name: p.name, org: p.org || 'DelDOT' }
    )).filter(p => p.name && !isRetiredName(p.name));
    persistLists();
    renderCCLib();
    renderCCHarvestStatus(harvest);
    renderLists();
    applyListsToOpenLetter();
    if (parsedImport && parsedImport.cc) {
      ccList = parsedImport.cc;
      syncContractManagerCcList();
      persistAll();
      renderCC();
      renderLetter();
    }
  }

  function renderCCHarvestStatus(harvest) {
    const el = document.getElementById('cc-harvest-status');
    if (!el) return;
    const always = (harvest && harvest.always) || liveLists.ccAlways || [];
    const letters = harvest && harvest.letters;
    if (!always.length && !letters) {
      el.textContent = 'Use + Add person to put someone in the library (and on this letter). ✎ fixes spelling — the old spelling is retired so SOS-cc.json will not put the typo back. ✕ on a library row removes a retired person from the master list.';
      return;
    }
    const names = always.map(p => typeof p === 'string' ? p : p.name).filter(Boolean);
    el.textContent = (letters ? ('Read from ' + letters + ' issued letters. ') : '') +
      'Library names: ' + (names.join(', ') || '(none)') + '. They are not auto-copied — assign materials above, or use + Harvested names.';
  }

  window.addStandardCcToLetter = window.applyCcRulesToLetter;

  window.addHarvestedAlwaysToLetter = function () {
    (liveLists.ccAlways || []).forEach(p => {
      const name = typeof p === 'string' ? p : p.name;
      if (isRetiredName(name)) return;
      addPersonToLetter(name, (p && p.org) || 'DelDOT');
    });
    persistAll(); renderCC(); renderCCLib(); renderLetter();
  };

  window.handleCcFile = async function (file) {
    if (!file) return;
    try {
      const harvest = JSON.parse(await file.text());
      if (!looksLikeCcHarvest(harvest)) {
        const el = document.getElementById('cc-harvest-status');
        if (el) el.textContent = 'That JSON is not a SOS-cc.json harvest (needs an always or people list).';
        return;
      }
      ingestCcHarvest(harvest);
    } catch (e) {
      const el = document.getElementById('cc-harvest-status');
      if (el) el.textContent = 'Could not read CC file: ' + e.message;
    }
  };

  function ingestSosDatabase(db) {
    liveLists.sosDatabase = db;
    persistLists();
    mergeLiveListsIntoLibraries();
    renderLists();
    renderSpecLibTab();
    applyListsToOpenLetter();
  }

  function workbookToNamedSheets(wb) {
    return (wb.SheetNames || []).map(name => ({
      name,
      rows: XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '' }),
    }));
  }

  function ingestAggregateGrid(grid, filename) {
    liveLists.aggregate = SOSLists.parseAggregateChartGrid(grid, { filename });
    persistLists();
    mergeLiveListsIntoLibraries();
    renderLists();
    renderSourceLib();
    applyListsToOpenLetter();
  }

  function applyListsToOpenLetter() {
    const parsed = (parsedImport && parsedImport.parsed && parsedImport.parsed.items && parsedImport.parsed.items.length)
      ? parsedImport.parsed
      : (items.length ? {
        project: {
          contract: val('ph-contract'),
          title: val('ph-title'),
          contractor: val('ph-contractor'),
          contractorAddr: val('ph-contractor-addr'),
          contact: val('ph-contact'),
          district: val('ph-district'),
          date: val('ph-date'),
          docKind: val('ph-dockind'),
        },
        items: items,
        warnings: [],
      } : null);
    if (!parsed) return;
    const result = SOSEngine.applyWorkflow(parsed, { lists: listsForEngine() });
    if (parsedImport && parsedImport.parsed) parsedImport = { parsed: parsedImport.parsed, ...result };
    items = (result.items || []).map((it, i) => ({ ...it, id: it.id || Date.now() + i }));
    warnings = result.warnings || [];
    syncContractManagerCcList();
    persistAll();
    renderImportPreview();
    renderItems();
    renderLetter(true);
    renderWarnings();
  }

  window.handleListFile = async function (file) {
    if (!file) return;
    try {
      if (/\.json$/i.test(file.name)) {
        const text = await file.text();
        const bundle = JSON.parse(text);
        if (looksLikeCcHarvest(bundle)) {
          ingestCcHarvest(bundle);
          return;
        }
        if (looksLikeLanguageHarvest(bundle)) {
          ingestLanguageHarvest(bundle);
          return;
        }
        if (looksLikeLibraryHarvest(bundle)) {
          ingestLibraryHarvest(bundle);
          return;
        }
        liveLists = SOSLists.mergeBundle(liveLists, bundle);
        persistLists();
        renderLists();
        refreshSpecYearFromContract();
        applyListsToOpenLetter();
        return;
      }
      if (!/\.xlsx?$/i.test(file.name)) return;
      await loadXlsx();
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array', cellDates: false });
      const sheets = workbookToNamedSheets(wb);
      if (SOSLists.looksLikeSosDatabase(file.name, sheets)) {
        ingestSosDatabase(SOSLists.parseSosDatabaseSheets(sheets, { filename: file.name }));
        return;
      }
      const grid = SOSEngine.workbookToGrid(wb);
      ingestAggregateGrid(grid, file.name);
    } catch (e) {
      console.error(e);
      const el = document.getElementById('lists-status');
      if (el) { el.style.display = 'block'; el.className = 'warn-banner'; el.textContent = 'Could not load list file: ' + e.message; }
    }
  };

  window.reloadAplSnapshot = async function () {
    await loadAplSnapshot();
    applyListsToOpenLetter();
    renderLists();
  };

  window.pullOfficeChart = async function () {
    const status = document.getElementById('lists-status');
    const setStatus = (msg, ok) => {
      if (!status) return;
      status.style.display = 'block';
      status.className = ok ? 'ok-banner' : 'warn-banner';
      status.textContent = msg;
    };
    setStatus('Pulling Approved Source List from the Geo Construction share…', true);
    const urls = ['/api/pull-chart', 'http://127.0.0.1:18765/api/pull-chart', 'http://localhost:18765/api/pull-chart'];
    let lastErr = '';
    for (const url of urls) {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) {
          lastErr = url + ' HTTP ' + res.status;
          continue;
        }
        const body = await res.json();
        if (body && body.ok && body.aggregate && body.aggregate.entries && body.aggregate.entries.length) {
          liveLists.aggregate = body.aggregate;
          persistLists();
          applyListsToOpenLetter();
          renderLists();
          setStatus('Loaded ' + body.aggregate.entries.length + ' chart rows from ' + (body.path || 'Approved Source List.xlsx') + '. GABC / borrow / millings ACTIONS were refreshed.', true);
          return;
        }
        lastErr = (body && body.error) || 'Helper returned no chart rows.';
      } catch (e) {
        lastErr = e.message || String(e);
      }
    }
    setStatus(
      'Could not read the office share from this browser. Double-click start-sos.bat, leave that window open, then click Pull chart again. Or drop Approved Source List.xlsx here. Last error: ' + lastErr,
      false
    );
  };

  window.clearAggregateChart = function () {
    liveLists.aggregate = { kind: 'aggregate', file: '', entries: [] };
    persistLists();
    renderLists();
  };

  async function loadAplSnapshot() {
    try {
      const res = await fetch('sos/lists/apl-snapshot.json', { cache: 'no-store' });
      if (!res.ok) return;
      const bundle = await res.json();
      const saved = ls_get(STORE.lists, null);
      liveLists = SOSLists.mergeBundle(bundle, saved ? {
        aggregate: saved.aggregate,
        ccAlways: saved.ccAlways,
        sosDatabase: saved.sosDatabase,
        language: saved.language,
      } : {});
      if (bundle.fetchedAt) liveLists.fetchedAt = bundle.fetchedAt;
      if (!liveLists.sosDatabase || !liveLists.sosDatabase.items || !Object.keys(liveLists.sosDatabase.items).length) {
        await loadSosDatabaseSnapshot();
      }
      await loadAggregateSnapshot();
    } catch (e) {
      const saved = ls_get(STORE.lists, null);
      if (saved && saved.aggregate) liveLists.aggregate = saved.aggregate;
      if (saved && saved.ccAlways) liveLists.ccAlways = saved.ccAlways;
      if (saved && saved.sosDatabase) liveLists.sosDatabase = saved.sosDatabase;
      if (saved && saved.language) liveLists.language = saved.language;
      if (!liveLists.sosDatabase || !liveLists.sosDatabase.items || !Object.keys(liveLists.sosDatabase.items).length) {
        await loadSosDatabaseSnapshot();
      }
      await loadAggregateSnapshot();
    }
  }

  async function loadSosDatabaseSnapshot() {
    try {
      const res = await fetch('sos/lists/sos-database-snapshot.json', { cache: 'no-store' });
      if (!res.ok) return;
      const db = await res.json();
      if (db && db.items) liveLists.sosDatabase = db;
    } catch (e) {}
  }

  async function loadAggregateSnapshot() {
    try {
      const res = await fetch('sos/lists/aggregate-snapshot.json', { cache: 'no-store' });
      if (!res.ok) return;
      const chart = await res.json();
      if (chart && chart.entries && chart.entries.length) liveLists.aggregate = chart;
    } catch (e) {}
  }

  window.renderLists = function () {
    const tbody = document.getElementById('lists-tbody');
    const status = document.getElementById('lists-status');
    const links = document.getElementById('apl-link-list');
    if (!tbody) return;
    if (status) {
      status.style.display = 'block';
      status.className = 'ok-banner';
      status.textContent = SOSLists.summary(liveLists);
    }
    const rows = [
      ['Tack coat APL', liveLists.tack && liveLists.tack.modified, (liveLists.tack && liveLists.tack.entries || []).length],
      ['Pavement marking APL', liveLists.striping && liveLists.striping.modified, (liveLists.striping && (liveLists.striping.manufacturers || liveLists.striping.entries) || []).length],
      ['Crack seal APL', liveLists.crack && liveLists.crack.modified, (liveLists.crack && liveLists.crack.entries || []).length],
      ['Aggregate chart', liveLists.aggregate && liveLists.aggregate.file, (liveLists.aggregate && liveLists.aggregate.entries || []).length],
      ['SOS Database', liveLists.sosDatabase && liveLists.sosDatabase.modified, liveLists.sosDatabase && liveLists.sosDatabase.items ? Object.keys(liveLists.sosDatabase.items).length : 0],
      ['Awarded contracts / spec year', (function () {
        const cat = typeof SOSLists !== 'undefined' && SOSLists.specYearCatalog
          ? SOSLists.specYearCatalog(liveLists) : null;
        return cat && cat.awarded && cat.awarded.asOf;
      })(), (function () {
        const cat = typeof SOSLists !== 'undefined' && SOSLists.specYearCatalog
          ? SOSLists.specYearCatalog(liveLists) : null;
        return cat && cat.awarded && cat.awarded.contracts ? Object.keys(cat.awarded.contracts).length : 0;
      })()],
      ['Current book (jobs not on awarded list)', (function () {
        const book = typeof SOSLists !== 'undefined' && SOSLists.currentBookMeta
          ? SOSLists.currentBookMeta(liveLists) : null;
        return book ? book.bookName : '';
      })(), (function () {
        const book = typeof SOSLists !== 'undefined' && SOSLists.currentBookMeta
          ? SOSLists.currentBookMeta(liveLists) : null;
        return book ? book.catalogYear : 0;
      })()],
      ['CC harvest (library)', (liveLists.ccAlways || []).length ? 'library only' : '', (liveLists.ccAlways || []).length],
      ['Issued letter language', liveLists.language && liveLists.language.letters ? (liveLists.language.letters + ' letters') : '', liveLists.language && liveLists.language.bySpec ? Object.keys(liveLists.language.bySpec).length : 0],
    ];
    tbody.innerHTML = rows.map(r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1] || '—')}</td><td>${esc(String(r[2]))}</td></tr>`).join('');
    const n = (liveLists.aggregate && liveLists.aggregate.entries || []).length + (liveLists.tack && liveLists.tack.entries || []).length;
    const count = document.getElementById('lists-count');
    if (count) count.textContent = n;
    if (links && !links.childElementCount && SOSLists.APL_PDFS) {
      links.innerHTML = Object.values(SOSLists.APL_PDFS).map(info =>
        `<a class="btn btn-ghost btn-sm" href="${esc(info.url)}" target="_blank" rel="noopener">${esc(info.label)}</a>`
      ).join('');
    }
  };

  function setImportStatus(msg, color) {
    const wrap = document.getElementById('import-status');
    const txt = document.getElementById('import-status-text');
    wrap.style.display = 'block';
    txt.className = color === 'green' ? 'ok-banner' : color === 'red' ? 'warn-banner' : 'warn-banner';
    if (color !== 'green' && color !== 'red') txt.style.background = 'var(--blue-bg)';
    txt.textContent = msg;
  }

  function commitImportResult(result, file, kindLabel) {
    parsedImport = result;
    const rows = (result.ungrouped && result.ungrouped.length) ? result.ungrouped.length : (result.parsed && result.parsed.items ? result.parsed.items.length : result.items.length);
    const label = typeof file === 'string' ? file : (file && file.name) || 'these files';
    if (jobIsDirty() && !confirm('Replace the current letter with ' + label + '?\n\nThis clears the previous job. Click Cancel to keep it and only preview the new form.')) {
      warnings = result.warnings || [];
      setImportStatus('Parsed ' + result.items.length + ' items. Current letter was kept. Click Load into letter to replace it, or New letter to start blank.', 'blue');
      renderImportPreview();
      renderWarnings();
      return;
    }
    warnings = result.warnings || [];
    setImportStatus(`Parsed ${result.items.length} letter item${result.items.length === 1 ? '' : 's'} from ${rows} ${kindLabel} row${rows === 1 ? '' : 's'}. Loaded as a new letter.`, 'green');
    renderImportPreview();
    importAllParsed();
  }

  function loadCdnScript(src, globalName, loadingSlot, missingMsg, networkMsg) {
    if (window[globalName]) return Promise.resolve(window[globalName]);
    if (loadingSlot.get()) return loadingSlot.get();
    const pending = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = function () {
        if (!window[globalName]) {
          loadingSlot.set(null);
          reject(new Error(missingMsg));
          return;
        }
        resolve(window[globalName]);
      };
      s.onerror = function () {
        loadingSlot.set(null);
        reject(new Error(networkMsg));
      };
      document.head.appendChild(s);
    });
    loadingSlot.set(pending);
    return pending;
  }

  function loadPdfJs() {
    return loadCdnScript(
      PDFJS_SRC,
      'pdfjsLib',
      { get: function () { return _pdfJsLoading; }, set: function (v) { _pdfJsLoading = v; } },
      'PDF reader loaded but pdfjsLib is missing.',
      'Could not load the PDF reader (needs network). Drop the .xls if you have it.'
    ).then(function (lib) {
      if (lib.GlobalWorkerOptions && !lib.GlobalWorkerOptions.workerSrc) {
        lib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_SRC;
      }
      return lib;
    });
  }

  function loadXlsx() {
    return loadCdnScript(
      XLSX_SRC,
      'XLSX',
      { get: function () { return _xlsxLoading; }, set: function (v) { _xlsxLoading = v; } },
      'Spreadsheet reader loaded but XLSX is missing.',
      'Could not load the spreadsheet reader (needs network). Drop the form PDF if you have it.'
    );
  }

  async function handleImportPdf(file) {
    return handleImportFiles([file]);
  }

  function fileListArray(list) {
    return Array.prototype.slice.call(list || []).filter(Boolean);
  }

  function isListDropName(name) {
    return /\.json$/i.test(name)
      || (typeof SOSLists !== 'undefined' && SOSLists.looksLikeAggregateChart(name))
      || (typeof SOSLists !== 'undefined' && SOSLists.looksLikeSosDatabase(name, []));
  }

  function isSosFormName(name) {
    return /\.(xlsx?|pdf)$/i.test(name || '');
  }

  function joinFileNames(files) {
    const names = (files || []).map(f => f && f.name).filter(Boolean);
    if (!names.length) return 'these files';
    if (names.length === 1) return names[0];
    if (names.length === 2) return names[0] + ' and ' + names[1];
    return names.slice(0, -1).join(', ') + ', and ' + names[names.length - 1];
  }

  async function parseImportFileToSheets(file) {
    if (/\.pdf$/i.test(file.name)) {
      await loadPdfJs();
      if (typeof SosFormPdf === 'undefined') {
        return { skip: 'error', name: file.name, error: 'PDF importer is not loaded. Refresh the page.' };
      }
      const buf = await file.arrayBuffer();
      const kept = copyFileBytes(buf);
      const parsed = await SosFormPdf.parsePdf(buf, { filename: file.name });
      if (parsed.kind === 'issued-letter') {
        return { skip: 'issued-letter', name: file.name };
      }
      if (parsed.kind !== 'contractor-form' || !(parsed.items || []).length) {
        return {
          skip: 'unreadable',
          name: file.name,
          error: parsed.error || 'Could not read a Source of Supply form from this PDF.',
        };
      }
      rememberSubmittal(file, kept);
      return {
        name: file.name,
        sheets: [{ name: file.name, rows: SosFormPdf.gridFromForm(parsed) }],
        project: parsed.project || null,
      };
    }
    if (!/\.xlsx?$/i.test(file.name)) {
      return { skip: 'type', name: file.name };
    }
    await loadXlsx();
    const buf = await file.arrayBuffer();
    const kept = copyFileBytes(buf);
    const wb = XLSX.read(buf, { type: 'array', cellDates: false });
    const grid = SOSEngine.workbookToGrid(wb);
    if (SOSLists.looksLikeAggregateChart(file.name, grid)) {
      ingestAggregateGrid(grid, file.name);
      return { skip: 'chart', name: file.name };
    }
    rememberSubmittal(file, kept);
    const sheets = SOSEngine.workbookToSheets(wb).map((s) => ({
      name: file.name + (s.name ? ' / ' + s.name : ''),
      rows: s.rows,
      hiddenRows: s.hiddenRows || [],
    }));
    return { name: file.name, sheets };
  }

  window.handleImportFile = async function (file) {
    if (!file) return;
    return handleImportFiles([file]);
  };

  window.handleImportFiles = async function (fileList) {
    const files = fileListArray(fileList);
    if (!files.length) return;
    const listFiles = files.filter(f => isListDropName(f.name));
    const formFiles = files.filter(f => !isListDropName(f.name) && isSosFormName(f.name));
    const other = files.filter(f => !listFiles.includes(f) && !formFiles.includes(f));
    for (let i = 0; i < listFiles.length; i++) {
      await handleListFile(listFiles[i]);
    }
    if (!formFiles.length) {
      if (other.length) {
        setImportStatus('Drop the contractor SOS .xls / .xlsx / .pdf form (not an issued M&R letter PDF).', 'red');
      }
      const input = document.getElementById('file-input');
      if (input) input.value = '';
      return;
    }

    const labelEl = document.getElementById('drop-label');
    if (labelEl) labelEl.textContent = formFiles.length === 1 ? formFiles[0].name : (formFiles.length + ' files');
    setImportStatus(
      formFiles.length === 1 ? 'Reading ' + formFiles[0].name + '…' : 'Reading ' + formFiles.length + ' files…',
      'blue'
    );

    lastSubmittals = [];
    lastSubmittal = null;
    const sheets = [];
    const used = [];
    const skipped = [];
    try {
      for (let i = 0; i < formFiles.length; i++) {
        const file = formFiles[i];
        setImportStatus(
          formFiles.length === 1
            ? (/pdf$/i.test(file.name) ? 'Reading PDF…' : 'Reading spreadsheet…')
            : ('Reading ' + (i + 1) + ' of ' + formFiles.length + ': ' + file.name),
          'blue'
        );
        const parsed = await parseImportFileToSheets(file);
        if (parsed.skip === 'issued-letter') {
          skipped.push(file.name + ' (issued M&R letter — not imported)');
          continue;
        }
        if (parsed.skip === 'chart') {
          skipped.push(file.name + ' (aggregate chart — loaded on APL / Chart)');
          continue;
        }
        if (parsed.skip) {
          skipped.push(file.name + (parsed.error ? ': ' + parsed.error : ' (skipped)'));
          continue;
        }
        (parsed.sheets || []).forEach(s => sheets.push(s));
        used.push(file.name);
      }
      if (!sheets.length) {
        const why = skipped.length ? skipped.join(' ') : 'No contractor SOS form found in the drop.';
        setImportStatus(why, 'red');
        return;
      }
      const result = SOSEngine.processSosSheets(sheets, {
        filename: used[0] || formFiles[0].name,
        lists: listsForEngine(),
      });
      if (used.length > 1) {
        result.warnings = [...(result.warnings || []), 'Read ' + used.length + ' files (' + used.join(', ') + ').'];
      }
      skipped.forEach(s => { result.warnings = [...(result.warnings || []), 'Skipped ' + s]; });
      const kindLabel = used.length > 1 ? 'file' : (/\.pdf$/i.test(used[0] || '') ? 'form' : 'spreadsheet');
      commitImportResult(result, joinFileNames(formFiles.filter(f => used.includes(f.name))), kindLabel);
    } catch (e) {
      console.error(e);
      setImportStatus('Could not parse this drop: ' + e.message, 'red');
    } finally {
      const input = document.getElementById('file-input');
      if (input) input.value = '';
    }
  };

  function applyProjectToHeader(p, replace) {
    const current = {
      contract: val('ph-contract'),
      title: val('ph-title'),
      contractor: val('ph-contractor'),
      contractorAddr: val('ph-contractor-addr'),
      contact: val('ph-contact'),
      district: val('ph-district'),
      docKind: val('ph-dockind'),
      date: val('ph-date'),
    };
    const overlay = (SOSEngine && SOSEngine.overlayProject)
      ? SOSEngine.overlayProject
      : function (c, i) { return Object.assign({}, c, i); };
    const next = overlay(current, p || {}, !!replace);
    setVal('ph-contract', next.contract);
    setVal('ph-title', next.title);
    setVal('ph-contractor', next.contractor);
    setVal('ph-contractor-addr', next.contractorAddr);
    setVal('ph-contact', next.contact);
    if (next.docKind) setVal('ph-dockind', next.docKind);
    if (next.district) {
      const sel = document.getElementById('ph-district');
      const want = String(next.district).toLowerCase();
      if (sel) {
        for (const opt of sel.options) {
          if (opt.value.toLowerCase() === want || want.includes(opt.value.toLowerCase()) || opt.value.toLowerCase().includes(want.split(/\s+/)[0])) {
            sel.value = opt.value; break;
          }
        }
      }
    }
    if (next.date) setVal('ph-date', next.date);
    else if (replace || !val('ph-date')) setVal('ph-date', headerToday());
    if (replace) signedAt = new Date().toISOString();
    updateContractWarn();
    refreshSpecYearFromContract();
    persistProject();
    scheduleLabtrakProjectCheck('import');
  }

  function renderImportPreview() {
    const block = document.getElementById('import-preview-block');
    const tbody = document.getElementById('import-preview-tbody');
    if (!parsedImport) { block.style.display = 'none'; return; }
    tbody.innerHTML = parsedImport.items.map(item => {
      const am = actionMeta[item.action] || actionMeta.approved;
      const specs = item.letterSpecs || item.specs;
      const flags = item.reviewFlags || [];
      return `<tr class="${flags.length ? 'item-review' : ''}">
        <td>${specs.map(s => `<div class="spec-num">${esc(s)}</div>`).join('')}</td>
        <td><div style="font-weight:500;">${esc(item.desc)}</div>${(item.subItems || []).map(s => `<div style="font-size:11px;color:var(--text-mid);">• ${esc(s)}</div>`).join('')}${flags.map(f => `<div class="review-flag">⚠ ${esc(f)}</div>`).join('')}</td>
        <td><div class="source-primary">${esc(item.srcName || '')}${item.srcLoc ? ' — ' + esc(item.srcLoc) : ''}</div>
            ${item.altName ? `<div class="source-alt">${esc(item.altName)}${item.altLoc ? ' — ' + esc(item.altLoc) : ''}</div>` : ''}</td>
        <td><span class="action-badge ${am.cls}">${am.label}</span></td>
        <td><div class="rule-chip">${esc(item.rule || '')}</div></td>
      </tr>`;
    }).join('');
    document.getElementById('import-preview-title').textContent =
      `${parsedImport.items.length} letter items (rules applied)`;
    block.style.display = 'block';
  }

  window.importAllParsed = function () {
    if (!parsedImport) return 0;
    applyProjectToHeader(parsedImport.project, true);
    items = (parsedImport.items || []).map((it, i) => ({ ...it, id: Date.now() + i }));
    ccList = parsedImport.cc || [];
    syncContractManagerCcList();
    warnings = parsedImport.warnings || [];
    revisions = [{ num: 1, date: val('ph-date') || headerToday(), notes: 'Initial issue from contractor SOS spreadsheet.', items: [] }];
    currentRev = 1;
    items.forEach(it => {
      autoSaveSource(it.srcName, it.srcLoc, it.srcAddr, it.srcPhone);
      if (it.altName) autoSaveSource(it.altName, it.altLoc, it.altAddr, it.altPhone);
      (it.specs || []).forEach(n => autoSaveSpec(n, it.desc, it.srcName, it.srcLoc, it.srcAddr, it.srcPhone));
    });
    persistAll();
    renderItems(); renderCC(); renderCCLib(); renderRevisions(); renderSourceLib(); renderSpecLibTab();
    clearLetterEdits();
    renderLetter(true); renderWarnings();
    switchTab('items', document.querySelector('.tab[data-tab="items"]'));
    setImportStatus('Letter loaded. Fill the application/contract number if it is highlighted, then print. Drop another .xls or click New letter to start the next job.', 'green');
    return items.length;
  };
  window.clearImportPreview = function () {
    parsedImport = null;
    document.getElementById('import-preview-block').style.display = 'none';
    document.getElementById('drop-label').textContent = 'Drop DelDOT SOS spreadsheet here';
    document.getElementById('file-input').value = '';
  };

  window.exportItemsXls = async function () {
    try {
      await loadXlsx();
    } catch (e) {
      setImportStatus(e.message, 'red');
      return;
    }
    const rows = [['Spec', 'Description', 'Sub-items', 'Source', 'Location', 'Alt', 'Action', 'Notes', 'Rule']];
    items.forEach(it => {
      rows.push([
        (it.letterSpecs || it.specs || []).join(' '),
        it.desc, (it.subItems || []).join('; '),
        it.srcName, it.srcLoc, it.altName ? it.altName + ' - ' + (it.altLoc || '') : '',
        it.action, it.actionNotes, it.rule,
      ]);
    });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'SOS');
    const slug = (val('ph-contract') || 'sos').replace(/[^\w.-]+/g, '_');
    XLSX.writeFile(wb, slug + '_SOS_items.xlsx');
  };

  window.uploadSignature = function (event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function (e) {
      normalizeSignatureImage(e.target.result, (dataUrl) => {
        signatureImage = dataUrl;
        try { localStorage.setItem('sosSignatureImage', signatureImage); } catch (e) {}
        scheduleWorkspacePush();
        renderLetter(true);
      });
    };
    reader.readAsDataURL(file);
    event.target.value = '';
  };

  function normalizeSignatureImage(dataUrl, done) {
    const img = new Image();
    img.onload = function () {
      try {
        const maxSide = 1800;
        let srcW = img.naturalWidth || img.width;
        let srcH = img.naturalHeight || img.height;
        const shrink = Math.min(1, maxSide / Math.max(srcW, srcH));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(srcW * shrink));
        canvas.height = Math.max(1, Math.round(srcH * shrink));
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const trimmed = trimSignatureCanvas(canvas);
        const TARGET_H = 140;
        const TARGET_W = 320;
        const scale = Math.min(1, TARGET_H / trimmed.height, TARGET_W / trimmed.width);
        const out = document.createElement('canvas');
        out.width = Math.max(1, Math.round(trimmed.width * scale));
        out.height = Math.max(1, Math.round(trimmed.height * scale));
        const octx = out.getContext('2d');
        octx.imageSmoothingEnabled = true;
        octx.imageSmoothingQuality = 'high';
        octx.drawImage(trimmed, 0, 0, out.width, out.height);
        done(out.toDataURL('image/png'));
      } catch (err) {
        done(dataUrl);
      }
    };
    img.onerror = function () { done(dataUrl); };
    img.src = dataUrl;
  }

  function trimSignatureCanvas(canvas) {
    const ctx = canvas.getContext('2d');
    const { width, height } = canvas;
    const data = ctx.getImageData(0, 0, width, height).data;
    let top = 0, bottom = height - 1, left = 0, right = width - 1;
    const empty = (x, y) => {
      const i = (y * width + x) * 4;
      const a = data[i + 3];
      if (a < 12) return true;
      return data[i] > 246 && data[i + 1] > 246 && data[i + 2] > 246;
    };
    while (top < height && Array.from({ length: width }, (_, x) => empty(x, top)).every(Boolean)) top++;
    while (bottom > top && Array.from({ length: width }, (_, x) => empty(x, bottom)).every(Boolean)) bottom--;
    while (left < width && Array.from({ length: height }, (_, y) => empty(left, y)).every(Boolean)) left++;
    while (right > left && Array.from({ length: height }, (_, y) => empty(right, y)).every(Boolean)) right--;
    const pad = 4;
    const x = Math.max(0, left - pad);
    const y = Math.max(0, top - pad);
    const w = Math.min(width - x, right - left + 1 + pad * 2);
    const h = Math.min(height - y, bottom - top + 1 + pad * 2);
    if (w < 8 || h < 8) return canvas;
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    out.getContext('2d').drawImage(canvas, x, y, w, h, 0, 0, w, h);
    return out;
  }

  function printLetterCss() {
    return (window.SOSLetterExport && SOSLetterExport.printLetterCss()) || '';
  }

  function rememberSubmittal(file, buf) {
    if (!file || !buf) return;
    try {
      const view = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
      const bytes = new Uint8Array(view.byteLength);
      bytes.set(view);
      const rec = { name: file.name || 'submittal.xls', bytes };
      lastSubmittals = lastSubmittals || [];
      lastSubmittals.push(rec);
      lastSubmittal = rec;
    } catch (e) {
      lastSubmittal = { name: file.name || 'submittal.xls', bytes: null };
    }
  }

  function copyFileBytes(buf) {
    const view = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const out = new Uint8Array(view.byteLength);
    out.set(view);
    return out;
  }

  function safeFolderBit(raw, fallback) {
    const s = String(raw || '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/['’`]/g, '')
      .replace(/[^A-Za-z0-9_-]+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^[-_.]+|[-_.]+$/g, '')
      .slice(0, 60)
      .replace(/[-_.]+$/g, '');
    if (!s || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(s)) return fallback || '';
    return s;
  }

  /** Date + application/contract # only. Titles like "Chapel Creek (Gaines) #602951138" are not used — # & ' / trailing dots break Windows. */
  function trainingSlug() {
    const rawDay = String(headerToday() || '');
    const day = /^\d{4}-\d{2}-\d{2}$/.test(rawDay) ? rawDay : new Date().toISOString().slice(0, 10);
    let rawId = val('ph-contract');
    if (typeof SOSEngine !== 'undefined' && SOSEngine.cleanContractNo) {
      rawId = SOSEngine.cleanContractNo(rawId) || rawId;
    }
    const id = safeFolderBit(rawId, '');
    return id ? (day + '_' + id) : (day + '_letter');
  }

  function currentLetterText() {
    const el = document.getElementById('letter-doc');
    return el ? String(el.innerText || el.textContent || '').trim() : '';
  }

  function trainingReadmeText() {
    const who = [val('ph-contract'), val('ph-title'), val('ph-contractor')].filter(Boolean).join(' · ') || '(fill the header)';
    return [
      'SOS training pack',
      'Job: ' + who,
      '',
      'This folder is how the program keeps learning:',
      '  1. submittal.xls / .xlsx / .pdf  — contractor Source of Supply form (several files if they split the job)',
      '  2. program-output.html / .txt    — the letter this tool produced (your typed edits included)',
      '  3. issued.pdf                    — the SOS letter that was already sent (the one you are training against)',
      '',
      'Copy the issued SOS PDF into this folder and name it issued.pdf. Nothing is emailed or sent from this save.',
      'Once a week, double-click learn-new-jobs.bat (training packs only), then drop SOS-language.json on APL / Chart,',
      'SOS-libraries.json on Source Library, and SOS-cc.json on CC.',
      '',
    ].join('\n');
  }

  function trainingItemsJson() {
    return JSON.stringify({
      kind: 'training-pack',
      savedAt: new Date().toISOString(),
      project: {
        contract: val('ph-contract'),
        title: val('ph-title'),
        contractor: val('ph-contractor'),
        contractorAddr: val('ph-contractor-addr'),
        contact: val('ph-contact'),
        district: val('ph-district'),
        date: val('ph-date'),
        docKind: val('ph-dockind'),
      },
      cc: ccList,
      warnings: warnings,
      items: items.map(it => ({
        specs: it.letterSpecs || it.specs,
        family: it.family,
        action: it.action,
        rule: it.rule,
        section: (typeof SOSEngine !== 'undefined' && SOSEngine.letterSectionLines)
          ? SOSEngine.letterSectionLines(it).join(' / ')
          : (it.desc || ''),
        source: (typeof SOSEngine !== 'undefined' && SOSEngine.sourceLine)
          ? SOSEngine.sourceLine(it).replace(/\n/g, ' | ')
          : (it.srcName || ''),
        notes: it.actionNotes,
        subs: it.subItems || [],
      })),
    }, null, 2);
  }

  function bytesToBase64(u8) {
    let s = '';
    const step = 0x8000;
    for (let i = 0; i < u8.length; i += step) {
      s += String.fromCharCode.apply(null, u8.subarray(i, i + step));
    }
    return btoa(s);
  }

  function crc32(u8) {
    let c = 0xffffffff;
    for (let i = 0; i < u8.length; i++) {
      c ^= u8[i];
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function zipStore(files) {
    const enc = new TextEncoder();
    const locals = [];
    const centrals = [];
    let offset = 0;
    files.forEach(f => {
      const name = enc.encode(f.name);
      const data = f.bytes;
      const crc = crc32(data);
      const local = new Uint8Array(30 + name.length + data.length);
      const lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(8, 0, true);
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, name.length, true);
      local.set(name, 30);
      local.set(data, 30 + name.length);
      const central = new Uint8Array(46 + name.length);
      const cv = new DataView(central.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, name.length, true);
      cv.setUint32(42, offset, true);
      central.set(name, 46);
      locals.push(local);
      centrals.push(central);
      offset += local.length;
    });
    const centralSize = centrals.reduce((n, b) => n + b.length, 0);
    const end = new Uint8Array(22);
    const ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    const out = new Uint8Array(offset + centralSize + 22);
    let p = 0;
    locals.forEach(b => { out.set(b, p); p += b.length; });
    centrals.forEach(b => { out.set(b, p); p += b.length; });
    out.set(end, p);
    return out;
  }

  function utf8Bytes(s) {
    return new TextEncoder().encode(String(s || ''));
  }

  function buildTrainingFiles() {
    const files = [
      { name: 'README.txt', text: trainingReadmeText() },
      { name: 'program-output.html', text: (document.getElementById('letter-doc') || {}).innerHTML || '' },
      { name: 'program-output.txt', text: currentLetterText() },
      { name: 'items.json', text: trainingItemsJson() },
    ];
    if (lastSubmittals && lastSubmittals.length) {
      const used = new Set();
      lastSubmittals.forEach((rec, i) => {
        if (!rec || !rec.bytes || !rec.bytes.length) return;
        const ext = (String(rec.name).match(/\.(xlsx?|pdf)$/i) || ['.xls'])[0].toLowerCase();
        let name = (i === 0 ? 'submittal' : 'submittal-' + (i + 1)) + ext;
        let n = i + 1;
        while (used.has(name)) {
          n += 1;
          name = 'submittal-' + n + ext;
        }
        used.add(name);
        const entry = { name, bytes: rec.bytes };
        try {
          if (rec.bytes.length <= 6 * 1024 * 1024) entry.base64 = bytesToBase64(rec.bytes);
        } catch (e) {}
        files.push(entry);
      });
    } else if (lastSubmittal && lastSubmittal.bytes && lastSubmittal.bytes.length) {
      const ext = (String(lastSubmittal.name).match(/\.(xlsx?|pdf)$/i) || ['.xls'])[0].toLowerCase();
      const entry = { name: 'submittal' + ext, bytes: lastSubmittal.bytes };
      try {
        if (lastSubmittal.bytes.length <= 6 * 1024 * 1024) {
          entry.base64 = bytesToBase64(lastSubmittal.bytes);
        }
      } catch (e) {}
      files.push(entry);
    }
    return files;
  }

  function downloadTrainingZip(slug, files) {
    const packed = files.map(f => ({
      name: f.name,
      bytes: f.bytes || utf8Bytes(f.text || ''),
    }));
    const zip = zipStore(packed);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([zip], { type: 'application/zip' }));
    a.download = slug + '_training.zip';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  function trainingSaveUrls() {
    const proto = (typeof location !== 'undefined' && location.protocol) || '';
    const host = (typeof location !== 'undefined' && location.hostname) || '';
    const port = (typeof location !== 'undefined' && location.port) || '';
    const local = 'http://127.0.0.1:18765/api/save-training';
    if (proto === 'http:' || proto === 'https:') {
      const urls = ['/api/save-training'];
      const onHelper = (host === '127.0.0.1' || host === 'localhost') && port === '18765';
      if (!onHelper) urls.push(local);
      return urls;
    }
    return [local];
  }

  function fetchWithTimeout(url, opts, ms) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = setTimeout(() => { if (ctrl) ctrl.abort(); }, ms);
    const req = fetch(url, Object.assign({}, opts, ctrl ? { signal: ctrl.signal } : {}));
    return req.finally(() => clearTimeout(timer));
  }

  function setLetterActionStatus(msg, color) {
    const el = document.getElementById('letter-save-status');
    if (el) {
      el.hidden = !msg;
      el.textContent = msg || '';
      el.className = 'letter-save-status' + (
        color === 'green' ? ' is-ok' : color === 'red' ? ' is-err' : ' is-info'
      );
    }
    try {
      if (msg) setImportStatus(msg, color);
    } catch (e) {}
  }

  window.saveTrainingPack = async function () {
    if (window.saveTrainingPack.busy) return;
    window.saveTrainingPack.busy = true;
    try {
      if (!items.length && !currentLetterText()) {
        setLetterActionStatus('Load a contractor form and build the letter before saving a training pack.', 'red');
        return;
      }
      setLetterActionStatus('Saving training pack…', 'blue');
      const slug = trainingSlug();
      const files = buildTrainingFiles();
      const payload = {
        slug,
        files: files.map(f => ({ name: f.name, text: f.text, base64: f.base64 })),
      };
      const urls = trainingSaveUrls();
      let lastErr = '';
      for (const url of urls) {
        try {
          const ms = url.charAt(0) === '/' ? 8000 : 2500;
          const res = await fetchWithTimeout(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          }, ms);
          const text = await res.text();
          let body = null;
          try { body = JSON.parse(text); } catch (e) {
            lastErr = url + ' HTTP ' + res.status;
            continue;
          }
          if (body && body.ok && body.dest) {
            setLetterActionStatus('Saved this form + this program letter to ' + body.dest + '. Copy the SOS PDF you already issued into that folder and name it issued.pdf. Nothing is sent out.', 'green');
            return;
          }
          lastErr = (body && body.error) || ('HTTP ' + res.status);
        } catch (e) {
          lastErr = (e && e.name === 'AbortError') ? 'helper did not answer in time' : (e.message || String(e));
        }
      }
      downloadTrainingZip(slug, files);
      setLetterActionStatus(
        'Downloaded ' + slug + '_training.zip (folder save did not finish: ' + (lastErr || 'no response') + '). Unzip into Desktop SOS Program\\jobs\\, then copy the issued SOS PDF into that folder as issued.pdf.',
        'blue'
      );
    } catch (e) {
      setLetterActionStatus('Could not save the training pack: ' + (e.message || String(e)), 'red');
    } finally {
      window.saveTrainingPack.busy = false;
    }
  };

  function letterLabtrakPayload() {
    const contract = val('ph-contract').trim();
    const project = {
      contract: contract,
      title: val('ph-title').trim(),
      contractor: val('ph-contractor').trim(),
      contractorAddr: val('ph-contractor-addr'),
      district: val('ph-district'),
      contact: val('ph-contact').trim(),
      date: val('ph-date'),
      docKind: val('ph-dockind'),
    };
    const sources = (items || []).map(item => ({
      specs: item.letterSpecs || item.specs || [],
      material: item.desc || '',
      source: item.srcName || '',
      location: item.srcLoc || '',
      action: item.action || '',
      actionNotes: item.actionNotes || '',
    }));
    let letterText = '';
    if (typeof SOSEngine !== 'undefined' && SOSEngine.letterPlainText) {
      try { letterText = SOSEngine.letterPlainText(project, items, ccList); } catch (e) {}
    }
    const doc = document.getElementById('letter-doc');
    const letterDate = /^\d{4}-\d{2}-\d{2}$/.test(project.date) ? project.date : null;
    return {
      contract: contract,
      title: project.title,
      contractor: project.contractor,
      district: project.district || '',
      contact: project.contact,
      letter_date: letterDate,
      doc_kind: project.docKind || '',
      revision: Number(currentRev) || null,
      sources: sources,
      cc: (ccList || []).map(c => ({ name: c.name || '', org: c.org || '' })),
      letter_text: letterText,
      letter_html: doc ? doc.innerHTML : '',
    };
  }
  window.letterLabtrakPayload = letterLabtrakPayload;

  function loadSupabaseJs() {
    if (window.supabase && window.supabase.createClient) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js';
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('Could not reach LabTrak.'));
      document.head.appendChild(script);
    });
  }

  async function labtrakClient() {
    await loadSupabaseJs();
    let url = 'https://qlwaqdlldldyoshyglmu.supabase.co';
    let key = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFsd2FxZGxsZGxkeW9zaHlnbG11Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzg2MDQxOTEsImV4cCI6MjA5NDE4MDE5MX0.VRDDiDxGay5npABiVHiJ1o0-M6mHrwAVWaclWMBNU_k';
    try {
      url = localStorage.getItem('labtrak_sb_url') || url;
      key = localStorage.getItem('labtrak_sb_anon_key') || key;
    } catch (e) {}
    return window.supabase.createClient(url, key, {
      auth: { persistSession: true, autoRefreshToken: true, storage: localStorage },
    });
  }

  let labtrakCheckTimer = null;
  let labtrakPromptOpen = false;
  let labtrakPromptResolver = null;
  let labtrakPromptPromise = null;
  let labtrakKnownOk = {};
  let labtrakDismissed = {};

  function contractKey(raw) {
    return String(raw || '').trim().toLowerCase().replace(/[\s\-]/g, '');
  }

  function projectMatchesContract(project, contract) {
    if (!project || !project.contract || !contract) return false;
    const a = String(project.contract).trim();
    const b = String(contract).trim();
    if (a.toLowerCase() === b.toLowerCase()) return true;
    const ka = contractKey(a);
    const kb = contractKey(b);
    return !!(ka && kb && ka === kb);
  }

  function readCachedLabtrakProjects() {
    try {
      const raw = localStorage.getItem('labtrak_cached_projects');
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list.filter(p => p && !p.deleted_at) : [];
    } catch (e) { return []; }
  }

  function rememberLabtrakProject(row) {
    if (!row || !row.contract) return;
    const list = readCachedLabtrakProjects();
    const idx = list.findIndex(p => (row.id && p.id === row.id) || projectMatchesContract(p, row.contract));
    if (idx >= 0) list[idx] = Object.assign({}, list[idx], row);
    else list.unshift(row);
    try { localStorage.setItem('labtrak_cached_projects', JSON.stringify(list)); } catch (e) {}
  }

  function setLabtrakContractHint(msg) {
    const el = document.getElementById('ph-labtrak-hint');
    if (!el) return;
    if (!msg) {
      el.hidden = true;
      el.textContent = '';
      return;
    }
    el.hidden = false;
    el.textContent = msg;
  }

  function clearMissingProjectStatus() {
    setLabtrakContractHint('');
    const el = document.getElementById('letter-save-status');
    if (el && /create this project/i.test(el.textContent || '')) setLetterActionStatus('', 'blue');
    const wrap = document.getElementById('import-status');
    const txt = document.getElementById('import-status-text');
    if (wrap && txt && /create this project/i.test(txt.textContent || '')) {
      wrap.style.display = 'none';
      txt.textContent = '';
    }
  }

  function setSosProjStatus(msg) {
    const el = document.getElementById('sos-proj-status');
    if (el) el.textContent = msg || '';
  }

  function awardedRecord(contract) {
    if (typeof SOSLists === 'undefined' || !SOSLists.lookupAwardedContract) return null;
    try { return SOSLists.lookupAwardedContract(listsForEngine(), contract); }
    catch (e) { return null; }
  }

  function findLabtrakProjectIn(list, contract) {
    const rows = list || [];
    return rows.find(p => projectMatchesContract(p, contract)) || null;
  }

  function peekLabtrakSession() {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || '';
        if (!k) continue;
        if (k.indexOf('auth-token') === -1 && k.indexOf('supabase.auth') === -1) continue;
        const v = localStorage.getItem(k);
        if (v && /access_token/.test(v)) return true;
      }
    } catch (e) {}
    return false;
  }

  async function lookupLabtrakProject(contract) {
    const want = String(contract || '').trim();
    if (!want) return { found: false, project: null };
    if (!peekLabtrakSession()) return { found: false, project: null, unsigned: true };
    try {
      const client = await labtrakClient();
      const { data: sessionData } = await client.auth.getSession();
      const session = sessionData && sessionData.session;
      if (!session) return { found: false, project: null, unsigned: true };
      const list = await fetchAllSosRows(() => client.from('projects').select('*').is('deleted_at', null), null, 'id');
      try { localStorage.setItem('labtrak_cached_projects', JSON.stringify(list)); } catch (e) {}
      const hit = findLabtrakProjectIn(list, want);
      return hit ? { found: true, project: hit, from: 'db' } : { found: false, project: null };
    } catch (e) {
      return { found: false, project: null, error: e };
    }
  }

  function consumeLabtrakOpenContext() {
    try {
      const raw = sessionStorage.getItem('labtrak_sos_ctx');
      if (!raw) return;
      sessionStorage.removeItem('labtrak_sos_ctx');
      const ctx = JSON.parse(raw);
      if (!ctx || !ctx.contract) return;
      if (!val('ph-contract').trim()) {
        setVal('ph-contract', ctx.contract);
        if (ctx.road && !val('ph-title').trim()) setVal('ph-title', ctx.road);
        if (ctx.contractor && !val('ph-contractor').trim()) setVal('ph-contractor', ctx.contractor);
        persistProject();
        updateContractWarn();
        refreshSpecYearFromContract();
      }
    } catch (e) {}
  }

  function applyCreatedProjectToSos(proj) {
    if (!proj) return;
    if (proj.contract) setVal('ph-contract', proj.contract);
    if (proj.road) setVal('ph-title', proj.road);
    if (proj.contractor) setVal('ph-contractor', proj.contractor);
    persistProject();
    updateContractWarn();
    refreshSpecYearFromContract();
    if (!letterPreviewDirty) renderLetter();
    labtrakKnownOk[contractKey(proj.contract)] = true;
    setLabtrakContractHint('');
  }

  function finishLabtrakPrompt(result) {
    const modal = document.getElementById('labtrak-project-modal');
    if (modal) modal.classList.remove('open');
    labtrakPromptOpen = false;
    labtrakPromptPromise = null;
    const resolve = labtrakPromptResolver;
    labtrakPromptResolver = null;
    if (resolve) resolve(result || { ok: false, cancelled: true });
  }

  async function labtrakPmUsers() {
    try {
      const raw = localStorage.getItem('st_users');
      const local = raw ? JSON.parse(raw) : [];
      if (Array.isArray(local) && local.length) {
        const pms = local.filter(u => u && u.role === 'pm');
        if (pms.length) return pms;
      }
    } catch (e) {}
    try {
      const client = await labtrakClient();
      const { data } = await client.from('st_users').select('id,name,role');
      return (data || []).filter(u => u && u.role === 'pm');
    } catch (e) { return []; }
  }

  async function fillSosProjectManagerSelect(selected) {
    const el = document.getElementById('sos-proj-manager');
    if (!el) return;
    const users = await labtrakPmUsers();
    const current = String(selected || '').trim();
    const known = users.some(u => String(u.id) === current);
    const byName = users.find(u => u.name && current && u.name.trim().toLowerCase() === current.toLowerCase());
    let html = '<option value="">No project manager</option>';
    users.forEach(u => {
      html += '<option value="' + esc(u.id) + '">' + esc(u.name || u.id) + '</option>';
    });
    if (current && !known && !byName) {
      html += '<option value="' + esc(current) + '">' + esc(current) + ' (saved name)</option>';
    }
    el.innerHTML = html;
    el.value = known ? current : (byName ? byName.id : current);
  }

  async function fillSosProjectModal(contract) {
    const awarded = awardedRecord(contract);
    setVal('sos-proj-contract', contract || '');
    setVal('sos-proj-road', val('ph-title').trim() || (awarded && awarded.title) || '');
    setVal('sos-proj-contractor', val('ph-contractor').trim() || '');
    setVal('sos-proj-fa', (awarded && awarded.fap) || '');
    setVal('sos-proj-email', '');
    const track = document.getElementById('sos-proj-track');
    if (track) track.checked = false;
    setSosProjStatus('');
    const copy = document.getElementById('sos-proj-copy');
    if (copy) {
      copy.textContent = 'This contract is not in LabTrak projects yet. Create it before you continue.';
    }
    fillSosProjectManagerSelect('');
  }

  function promptCreateLabtrakProject(contract) {
    labtrakPromptPromise = new Promise(function (resolve) {
      labtrakPromptOpen = true;
      labtrakPromptResolver = resolve;
      fillSosProjectModal(contract);
      setLabtrakContractHint('Not in LabTrak projects yet — create it before you continue.');
      openModal('labtrak-project-modal');
    });
    return labtrakPromptPromise;
  }

  function scheduleLabtrakProjectCheck(reason) {
    if (applyingRemote) return;
    clearTimeout(labtrakCheckTimer);
    labtrakCheckTimer = setTimeout(function () {
      ensureLabtrakProject({ reason: reason || 'check' });
    }, 80);
  }

  async function ensureLabtrakProject(opts) {
    const reason = (opts && opts.reason) || 'check';
    const contract = val('ph-contract').trim();
    if (!contract) {
      clearMissingProjectStatus();
      return { ok: true, skipped: true };
    }
    const key = contractKey(contract);
    if (labtrakKnownOk[key]) {
      clearMissingProjectStatus();
      return { ok: true, existed: true };
    }
    if (labtrakPromptOpen && labtrakPromptPromise) return labtrakPromptPromise;
    const looked = await lookupLabtrakProject(contract);
    if (val('ph-contract').trim() !== contract) return ensureLabtrakProject(opts);
    if (looked.error) {
      setSosSourceUnreachable(looked.error);
      return { ok: false, unreachable: true };
    }
    if (looked.unsigned) {
      setLetterActionStatus('Sign in to LabTrak in this browser. Source of Supply will not use this device\'s saved letters.', 'red');
      return { ok: false, unsigned: true };
    }
    if (looked.found) {
      labtrakKnownOk[key] = true;
      clearMissingProjectStatus();
      return { ok: true, existed: true, project: looked.project };
    }
    if (labtrakDismissed[key] && reason !== 'file') {
      setLabtrakContractHint('Not in LabTrak projects yet — create it before you continue.');
      return { ok: true, dismissed: true };
    }
    if (labtrakPromptOpen && labtrakPromptPromise) return labtrakPromptPromise;
    return promptCreateLabtrakProject(contract);
  }

  window.cancelSosLabtrakProject = function () {
    if (!labtrakPromptOpen && !document.getElementById('labtrak-project-modal')?.classList.contains('open')) return;
    const contract = val('sos-proj-contract').trim() || val('ph-contract').trim();
    if (contract) labtrakDismissed[contractKey(contract)] = true;
    setLabtrakContractHint('Not in LabTrak projects yet — create it before you continue.');
    finishLabtrakPrompt({ ok: false, cancelled: true });
  };

  window.saveSosLabtrakProject = async function () {
    const gv = id => document.getElementById(id)?.value?.trim() || null;
    const data = {
      contract:           gv('sos-proj-contract'),
      road:               gv('sos-proj-road'),
      contractor:         gv('sos-proj-contractor'),
      fa_project:         gv('sos-proj-fa'),
      project_manager:    gv('sos-proj-manager'),
      email_distribution: gv('sos-proj-email'),
      track_sources:      document.getElementById('sos-proj-track')?.checked || false,
    };
    if (!data.contract) {
      setSosProjStatus('Contract number is required');
      return;
    }
    setSosProjStatus('Saving project…');
    try {
      const client = await labtrakClient();
      const { data: sessionData } = await client.auth.getSession();
      const session = sessionData && sessionData.session;
      if (!session) {
        setSosProjStatus('Sign in to LabTrak in this browser, then save the project.');
        return;
      }
      let error;
      ({ error } = await client.from('projects').insert(data));
      if (error && /duplicate|unique/i.test(error.message || '')) {
        const looked = await lookupLabtrakProject(data.contract);
        if (looked.found) {
          applyCreatedProjectToSos(looked.project);
          finishLabtrakPrompt({ ok: true, existed: true, project: looked.project });
          return;
        }
      }
      if (error) {
        const msg = error.message || 'Could not save the project.';
        const roleHint = /row-level security|policy|42501|permission/i.test(msg)
          ? ' Only administrators can create LabTrak projects.'
          : '';
        setSosProjStatus('Save failed: ' + msg + roleHint);
        return;
      }
      rememberLabtrakProject(data);
      const looked = await lookupLabtrakProject(data.contract);
      const saved = looked.project || data;
      applyCreatedProjectToSos(saved);
      try {
        if (window.opener && !window.opener.closed && typeof window.opener.loadProjects === 'function') {
          window.opener.loadProjects();
        }
      } catch (e) {}
      setLetterActionStatus('LabTrak project created for ' + data.contract + '.', 'green');
      finishLabtrakPrompt({ ok: true, created: true, project: saved });
    } catch (e) {
      setSosProjStatus((e && e.message) || 'Could not save the project.');
    }
  };

  window.ensureLabtrakProject = ensureLabtrakProject;
  window.lookupLabtrakProject = lookupLabtrakProject;

  function scheduleWorkspacePush() {
    if (!workspaceReady || applyingRemote) return;
    clearTimeout(workspaceTimer);
    workspaceTimer = setTimeout(pushWorkspace, 900);
  }

  function collectWorkspace() {
    return {
      items: items,
      cc: ccList,
      revisions: revisions,
      currentRev: currentRev,
      warnings: warnings,
      project: ls_get(STORE.project, {}),
      author: ls_get(STORE.author, {}),
      contractors: ls_get(STORE.contractors, []),
      projects: ls_get(STORE.projects, []),
      contacts: ls_get(STORE.contacts, []),
      sources: sourceLib,
      specs: specLib,
      ccLib: ccLib,
      ccRetired: ccRetired,
      ccSort: ccLibSortDir,
      ccRules: ccAssignments,
      samplers: samplerContacts,
      letter: ls_get(STORE.letter, null),
      lists: ls_get(STORE.lists, null),
      signatureImage: signatureImage || '',
      filedByContract: filedByContract,
    };
  }

  function workspaceHasWork(payload) {
    if (!payload) return false;
    if (Array.isArray(payload.items) && payload.items.length) return true;
    if (payload.project && payload.project.contract) return true;
    if (Array.isArray(payload.sources) && payload.sources.length) return true;
    if (Array.isArray(payload.specs) && payload.specs.length) return true;
    return false;
  }

  function applyWorkspace(payload) {
    applyingRemote = true;
    try {
      if (Array.isArray(payload.items)) { items = payload.items; ls_set(STORE.items, items); }
      if (Array.isArray(payload.cc)) { ccList = payload.cc; ls_set(STORE.cc, ccList); }
      if (Array.isArray(payload.revisions)) { revisions = payload.revisions; ls_set(STORE.revisions, revisions); }
      if (payload.currentRev != null) { currentRev = payload.currentRev; ls_set(STORE.rev, currentRev); }
      if (Array.isArray(payload.warnings)) { warnings = payload.warnings; ls_set(STORE.warnings, warnings); }
      if (payload.project) ls_set(STORE.project, payload.project);
      if (payload.author) ls_set(STORE.author, payload.author);
      if (Array.isArray(payload.contractors)) ls_set(STORE.contractors, payload.contractors);
      if (Array.isArray(payload.projects)) ls_set(STORE.projects, payload.projects);
      if (Array.isArray(payload.contacts)) ls_set(STORE.contacts, payload.contacts);
      if (Array.isArray(payload.sources)) { sourceLib = payload.sources; ls_set(STORE.sources, sourceLib); }
      if (Array.isArray(payload.specs)) { specLib = payload.specs; ls_set(STORE.specs, specLib); }
      if (Array.isArray(payload.ccLib)) { ccLib = payload.ccLib; ls_set(STORE.cc_lib, ccLib); ls_set(STORE.cc_lib_ready, true); }
      if (Array.isArray(payload.ccRetired)) { ccRetired = payload.ccRetired; ls_set(STORE.cc_retired, ccRetired); }
      if (payload.ccSort) { ccLibSortDir = payload.ccSort === 'desc' ? 'desc' : 'asc'; ls_set(STORE.cc_lib_sort, ccLibSortDir); }
      if (Array.isArray(payload.ccRules)) { ccAssignments = payload.ccRules; ls_set(STORE.cc_rules, ccAssignments); }
      if (payload.samplers && typeof payload.samplers === 'object') { samplerContacts = payload.samplers; ls_set(STORE.cc_samplers, samplerContacts); }
      if (payload.letter) ls_set(STORE.letter, payload.letter);
      if (payload.lists) ls_set(STORE.lists, payload.lists);
      if (payload.signatureImage) {
        signatureImage = payload.signatureImage;
        try { localStorage.setItem('sosSignatureImage', signatureImage); } catch (e) {}
      }
      filedByContract = payload.filedByContract || {};
      ls_set(STORE.filed, filedByContract);
    } finally {
      applyingRemote = false;
    }
    cloudCacheReady = true;
    loadAuthor();
    loadProjectHeader();
    loadSourceLib();
    loadSpecLib();
    loadCCLib();
    loadCcRules();
    renderItems();
    renderCC();
    renderRevisions();
    renderWarnings();
    loadLetterEdits();
    renderLetter();
    updateSourceLibCounts();
    updateSpecLibCounts();
    if (typeof renderCcRules === 'function') renderCcRules();
    if (typeof loadAplSnapshot === 'function') {
      loadAplSnapshot().then(function () {
        if (typeof renderLists === 'function') renderLists();
        renderLetter();
      });
    }
  }

  async function fileLetterOnProject(client, session) {
    const letter = letterLabtrakPayload();
    if (!letter.contract) return { ok: true, skipped: true };
    if (!letter.sources.length && !(letter.letter_html || '').trim()) return { ok: true, skipped: true };
    const key = letter.contract.toLowerCase();
    if (!filedByContract[key]) filedByContract[key] = crypto.randomUUID();
    ls_set(STORE.filed, filedByContract);
    const actor = (session.user && session.user.email) || '';
    const row = Object.assign({ id: filedByContract[key] }, letter, {
      saved_by: actor,
      created_by: actor,
      updated_by: actor,
      updated_at: new Date().toISOString(),
    });
    let { error } = await client.from('sos_letters').upsert(row, { onConflict: 'id' });
    if (error && sosActorColumnMissing(error)) {
      const stripped = Object.assign({}, row);
      delete stripped.created_by;
      delete stripped.updated_by;
      ({ error } = await client.from('sos_letters').upsert(stripped, { onConflict: 'id' }));
    }
    if (error) return { ok: false, error: error };
    return { ok: true, contract: letter.contract };
  }

  async function upsertSosWorkspace(client, session, payload) {
    const actor = (session.user && session.user.email) || '';
    const row = {
      id: 'sos',
      payload: payload,
      updated_at: new Date().toISOString(),
      updated_by: actor,
      created_by: actor,
    };
    let { error } = await client.from('labtrak_shared').upsert(row, { onConflict: 'id' });
    if (error && sosActorColumnMissing(error)) {
      const stripped = { id: 'sos', payload: payload, updated_at: row.updated_at, updated_by: actor };
      ({ error } = await client.from('labtrak_shared').upsert(stripped, { onConflict: 'id' }));
    }
    return error;
  }

  async function pushLeftoverSos(client, session, remote, letterIds) {
    const leftover = leftoverWorkspaceFromCache();
    if (!workspaceHasWork(remote) && workspaceHasWork(leftover)) {
      const err = await upsertSosWorkspace(client, session, leftover);
      if (err) throw err;
    }
    const project = leftover.project || {};
    const key = String(project.contract || '').toLowerCase();
    const letterId = leftover.filedByContract && leftover.filedByContract[key];
    if (!letterId || (letterIds && letterIds[letterId]) || !project.contract) return;
    const sources = (leftover.items || []).map(item => ({
      specs: item.letterSpecs || item.specs || [],
      material: item.desc || '',
      source: item.srcName || '',
      location: item.srcLoc || '',
      action: item.action || '',
      actionNotes: item.actionNotes || '',
    }));
    const html = leftover.letter && leftover.letter.html ? leftover.letter.html : '';
    if (!sources.length && !String(html).trim()) return;
    const actor = (session.user && session.user.email) || '';
    const row = {
      id: letterId,
      contract: project.contract,
      title: project.title || '',
      contractor: project.contractor || '',
      district: project.district || '',
      contact: project.contact || '',
      letter_date: /^\d{4}-\d{2}-\d{2}$/.test(project.date || '') ? project.date : null,
      doc_kind: project.docKind || '',
      revision: Number(leftover.currentRev) || null,
      sources: sources,
      cc: (leftover.cc || []).map(c => ({ name: c.name || '', org: c.org || '' })),
      letter_text: leftover.letter && leftover.letter.text ? leftover.letter.text : '',
      letter_html: html,
      saved_by: actor,
      created_by: actor,
      updated_by: actor,
      updated_at: new Date().toISOString(),
    };
    let { error } = await client.from('sos_letters').upsert(row, { onConflict: 'id' });
    if (error && sosActorColumnMissing(error)) {
      delete row.created_by;
      delete row.updated_by;
      ({ error } = await client.from('sos_letters').upsert(row, { onConflict: 'id' }));
    }
    if (error) throw error;
  }

  async function pushWorkspace() {
    if (workspacePushing) { workspacePushAgain = true; return; }
    workspacePushing = true;
    try {
      const client = await labtrakClient();
      const { data: sessionData } = await client.auth.getSession();
      const session = sessionData && sessionData.session;
      if (!session) {
        setSosSourceUnreachable({ message: 'Sign in to LabTrak in this browser.' });
        return;
      }
      const filed = await fileLetterOnProject(client, session);
      const payload = collectWorkspace();
      const error = await upsertSosWorkspace(client, session, payload);
      if (error) {
        setSosSourceUnreachable(error);
        return;
      }
      sessionWorkspaceDirty = false;
      sosSourceState = 'ok';
      paintSosSourceBanner('', 'green');
      if (filed && filed.error) setSosSourceUnreachable(filed.error);
    } catch (e) {
      setSosSourceUnreachable(e);
    } finally {
      workspacePushing = false;
      if (workspacePushAgain) {
        workspacePushAgain = false;
        scheduleWorkspacePush();
      }
    }
  }

  async function pullWorkspace() {
    try {
      const client = await labtrakClient();
      const { data: sessionData } = await client.auth.getSession();
      const session = sessionData && sessionData.session;
      if (!session) {
        setSosSourceUnreachable({ message: 'Sign in to LabTrak in this browser.' });
        workspaceReady = true;
        return;
      }
      const { data, error } = await client.from('labtrak_shared').select('payload').eq('id', 'sos').maybeSingle();
      if (error) {
        setSosSourceUnreachable(error);
        workspaceReady = true;
        return;
      }
      let letterRows = [];
      try {
        letterRows = await fetchAllSosRows(() => client.from('sos_letters').select('id').is('deleted_at', null), null, 'id');
      } catch (letterErr) {
        if (!/sos_letters|schema cache|does not exist|PGRST205/i.test(String(letterErr && letterErr.message || letterErr))) {
          setSosSourceUnreachable(letterErr);
          workspaceReady = true;
          return;
        }
      }
      const letterIds = {};
      (letterRows || []).forEach(row => { if (row && row.id) letterIds[row.id] = true; });
      const remote = data && data.payload;
      await pushLeftoverSos(client, session, remote, letterIds);
      const { data: again, error: againErr } = await client.from('labtrak_shared').select('payload').eq('id', 'sos').maybeSingle();
      if (againErr) {
        setSosSourceUnreachable(againErr);
        workspaceReady = true;
        return;
      }
      const cloud = (again && again.payload) || remote || {};
      const working = buildSosWorkingWorkspace(cloud, sessionWorkspaceDirty ? collectWorkspace() : null);
      if (workspaceHasWork(working)) applyWorkspace(working);
      else {
        loadAuthor();
        setVal('ph-date', headerToday());
        loadSourceLib();
        loadSpecLib();
      }
      sosSourceHadCloud = true;
      sosSourceState = 'ok';
      workspaceReady = true;
      paintSosSourceBanner('', 'green');
      setLetterActionStatus('', 'blue');
      if (workspaceHasWork(working) || sessionWorkspaceDirty) pushWorkspace();
      scheduleLabtrakProjectCheck('open');
    } catch (e) {
      setSosSourceUnreachable(e);
      workspaceReady = true;
    }
  }

  window.saveLetterToLabtrak = async function () {
    if (window.saveLetterToLabtrak.busy) return;
    const payload = letterLabtrakPayload();
    if (!payload.contract) {
      setLetterActionStatus('Enter the contract number. That number links the letter to the project.', 'red');
      return;
    }
    const ensured = await ensureLabtrakProject({ reason: 'file' });
    if (!ensured.ok) {
      setLetterActionStatus('Create this project in LabTrak before you file the letter.', 'red');
      return;
    }
    window.saveLetterToLabtrak.busy = true;
    setLetterActionStatus('Filing this letter on the project…', 'blue');
    try {
      const client = await labtrakClient();
      const { data: sessionData } = await client.auth.getSession();
      const session = sessionData && sessionData.session;
      if (!session) {
        setLetterActionStatus('Sign in to LabTrak in this browser, then file the letter again.', 'red');
        return;
      }
      const filed = await fileLetterOnProject(client, session);
      if (filed.error) {
        const missing = /sos_letters|schema cache|relation|does not exist/i.test(filed.error.message || '');
        setSosSourceUnreachable(filed.error);
        setLetterActionStatus(sosUnreachableMessage(filed.error), 'red');
        return;
      }
      workspaceReady = true;
      await pushWorkspace();
      setLetterActionStatus('Filed on contract ' + payload.contract + '. Every signed-in browser loads this letter, and the project manager can open it.', 'green');
    } catch (e) {
      setLetterActionStatus((e && e.message) || 'Could not file the letter.', 'red');
    } finally {
      window.saveLetterToLabtrak.busy = false;
    }
  };

  window.printLetter = function () {
    const html = document.getElementById('letter-doc').innerHTML;
    const w = window.open('', '_blank');
    w.document.write(`<!DOCTYPE html><html><head><title>SOS Letter</title>
<style>${printLetterCss()}</style></head><body>${html}</body></html>`);
    w.document.close();
    setTimeout(() => w.print(), 400);
  };

  function waitForImage(img) {
    if (img.complete && img.naturalWidth) return Promise.resolve();
    return new Promise(resolve => {
      const done = () => resolve();
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
      setTimeout(done, 1500);
    });
  }

  function canvasImageDataUrl(img) {
    const src = img.getAttribute('src') || img.src || '';
    if (src.indexOf('data:') === 0) return src;
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) return '';
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d').drawImage(img, 0, 0);
    const jpeg = /\.jpe?g(\?|$)/i.test(src);
    return c.toDataURL(jpeg ? 'image/jpeg' : 'image/png');
  }

  async function fetchImageDataUrl(src) {
    const res = await fetch(src);
    const blob = await res.blob();
    return await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
  }

  async function embedImagesAsDataUrls(root) {
    const imgs = Array.from(root.querySelectorAll('img'));
    for (const img of imgs) {
      await waitForImage(img);
      const src = img.getAttribute('src') || img.src || '';
      if (!src || src.indexOf('data:') === 0) continue;
      let data = '';
      try { data = canvasImageDataUrl(img); } catch (e) { data = ''; }
      if (!data) {
        try { data = await fetchImageDataUrl(src); } catch (e2) { data = src; }
      }
      if (data) img.setAttribute('src', data);
    }
  }

  function convertLayoutForWord(root) {
    root.querySelectorAll('.letter-row').forEach(row => {
      const kids = Array.from(row.children);
      if (kids.length < 2) return;
      const table = document.createElement('table');
      table.setAttribute('class', 'letter-row-table');
      table.setAttribute('width', '100%');
      table.setAttribute('border', '0');
      table.setAttribute('cellpadding', '0');
      table.setAttribute('cellspacing', '0');
      const tr = document.createElement('tr');
      const tdLabel = document.createElement('td');
      tdLabel.setAttribute('class', kids[0].className || 'letter-field-label');
      tdLabel.setAttribute('valign', 'top');
      tdLabel.setAttribute('width', '90');
      tdLabel.style.width = '72pt';
      tdLabel.style.fontWeight = /letter-label-section/.test(tdLabel.className) ? '700' : '400';
      tdLabel.style.textDecoration = 'none';
      tdLabel.style.paddingRight = '6pt';
      tdLabel.style.paddingBottom = '0';
      tdLabel.innerHTML = kids[0].innerHTML;
      const tdVal = document.createElement('td');
      tdVal.setAttribute('valign', 'top');
      tdVal.style.paddingBottom = '3pt';
      tdVal.innerHTML = kids.slice(1).map(k => k.innerHTML).join('');
      tr.appendChild(tdLabel);
      tr.appendChild(tdVal);
      table.appendChild(tr);
      row.parentNode.replaceChild(table, row);
    });
    root.querySelectorAll('.letter-sig-row').forEach(row => {
      const table = document.createElement('table');
      table.setAttribute('border', '0');
      table.setAttribute('cellpadding', '0');
      table.setAttribute('cellspacing', '0');
      const tr = document.createElement('tr');
      Array.from(row.children).forEach(child => {
        const td = document.createElement('td');
        td.setAttribute('valign', 'bottom');
        td.style.paddingRight = '16pt';
        td.appendChild(child.cloneNode(true));
        tr.appendChild(td);
      });
      table.appendChild(tr);
      row.parentNode.replaceChild(table, row);
    });
  }

  window.exportLetterDoc = async function () {
    const src = document.getElementById('letter-doc');
    if (!src || !window.SOSLetterExport) return;
    const clone = src.cloneNode(true);
    await embedImagesAsDataUrls(clone);
    convertLayoutForWord(clone);
    const body = SOSLetterExport.rewriteHighlightsForWord(clone.innerHTML);
    const contract = val('ph-contract');
    const filename = SOSLetterExport.letterExportFilename(contract, 'doc');
    const html = SOSLetterExport.wrapWordHtml(body, filename.replace(/\.doc$/i, ''));
    const blob = new Blob(['\ufeff', html], { type: 'application/msword' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  window.toggleHighlightMode = function () {
    highlightMode = !highlightMode;
    const btn = document.getElementById('highlight-btn');
    const scroll = document.querySelector('.letter-scroll');
    btn.classList.toggle('active', highlightMode);
    scroll.classList.toggle('highlight-mode', highlightMode);
    btn.textContent = highlightMode ? '🖊 Highlighting…' : '🖊 Highlight';
    setLetterEditable(!highlightMode);
  };
  window.clearHighlights = function () {
    const doc = document.getElementById('letter-doc');
    doc.querySelectorAll('mark.user-highlight').forEach(el => {
      const p = el.parentNode;
      while (el.firstChild) p.insertBefore(el.firstChild, el);
      p.removeChild(el);
      p.normalize();
    });
  };
  document.addEventListener('mouseup', () => {
    if (!highlightMode) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    const doc = document.getElementById('letter-doc');
    if (!doc.contains(range.commonAncestorContainer)) return;
    try {
      const mark = document.createElement('mark');
      mark.className = 'user-highlight';
      range.surroundContents(mark);
      sel.removeAllRanges();
    } catch (e) {
      try {
        const mark = document.createElement('mark');
        mark.className = 'user-highlight';
        mark.appendChild(range.extractContents());
        range.insertNode(mark);
        sel.removeAllRanges();
      } catch (e2) {}
    }
  });

  function wireDropZone(el) {
    if (!el) return;
    el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('drag-over'); });
    el.addEventListener('dragleave', () => el.classList.remove('drag-over'));
    el.addEventListener('drop', e => {
      e.preventDefault();
      el.classList.remove('drag-over');
      const file = e.dataTransfer.files[0];
      const files = e.dataTransfer.files;
      if (!files || !files.length) return;
      if (el.id === 'lists-drop-zone' || el.id === 'sources-drop-zone' || el.id === 'specs-drop-zone') handleListFile(file);
      else if (el.id === 'cc-drop-zone') handleCcFile(file);
      else handleImportFiles(files);
    });
  }

  document.querySelectorAll('.modal-backdrop').forEach(bd => {
    bd.addEventListener('click', e => {
      if (e.target !== bd) return;
      if (bd.id === 'labtrak-project-modal') {
        cancelSosLabtrakProject();
        return;
      }
      bd.classList.remove('open');
    });
  });

  function initApp() {
    sosSourceState = 'loading';
    paintSosSourceBanner('Loading Source of Supply from LabTrak…', 'blue');
    setLetterActionStatus('Loading Source of Supply from LabTrak…', 'blue');
    setVal('ph-date', headerToday());
    consumeLabtrakOpenContext();
    wireProjectPersist();
    wireDropZone(document.getElementById('drop-zone'));
    document.querySelectorAll('.landing-drop').forEach(wireDropZone);
    wireDropZone(document.getElementById('lists-drop-zone'));
    wireDropZone(document.getElementById('cc-drop-zone'));
    wireDropZone(document.getElementById('sources-drop-zone'));
    wireDropZone(document.getElementById('specs-drop-zone'));
    renderItems();
    renderCC();
    renderRevisions();
    renderLetter();
    renderWarnings();
    setTimeout(function () {
      loadAplSnapshot().then(() => {
        mergeLiveListsIntoLibraries();
        renderLists();
        renderCCHarvestStatus();
        pullWorkspace();
      });
    }, 0);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initApp);
  else initApp();
})();
