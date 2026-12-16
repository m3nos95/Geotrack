/* ======================================================
   R-18 CHECKLIST EVALUATIONS — UI (Training & Evals → Checklists)
   Logic: js/r18-checklists.js (window.R18Checklists). SQL:
   supabase/migrations/20261214_r18_eval_checklists.sql. Reads R-18 state from
   window.r18_state (users, methods, currentLabId). Talks to Supabase through `db`.
   Drafts autosave on the device and sync when online; signing needs a connection.
   ====================================================== */
(function () {
  'use strict';
  const C = window.R18Checklists;
  if (!C) return;
  let _db = null;
  const getDb = () => _db || (typeof db !== 'undefined' ? db : null);
  const ls = () => { try { return window.localStorage; } catch (e) { return null; } };
  const esc = C.esc;
  const st = () => window.r18_state || {};
  const me = () => (typeof currentUser !== 'undefined' && currentUser) ? currentUser : null;
  const isAdmin = () => { const u = me(); return !!u && (u.role === 'admin' || u.role === 'section_admin'); };
  const isEvaluator = () => { const u = me(); return !!u && u.role !== 'ccrl' && (isAdmin() || !!u.can_approve_reports); };
  const toast = (m) => { if (typeof showToast === 'function') showToast(m); else console.log(m); };
  const when = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); };
  const build = () => (typeof APP_BUILD !== 'undefined' ? APP_BUILD : '');

  const camel = s => s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
  const snake = s => s.replace(/[A-Z]/g, c => '_' + c.toLowerCase());
  const fromRow = r => { const o = {}; for (const k in r) o[camel(k)] = r[k]; return o; };
  const TEMPLATE_COLS = ['id', 'labId', 'methodId', 'methodCode', 'designation', 'edition', 'version', 'title', 'steps', 'intervalMonths', 'status', 'supersedesId', 'notes'];
  const EVAL_COLS = ['id', 'labId', 'r18UserId', 'techName', 'techLabtrakUserId', 'methodId', 'methodCode', 'templateId', 'templateVersion', 'templateSnapshot', 'kind', 'evalDate', 'location', 'evaluatorName', 'evaluatorAppUserId', 'steps', 'overall', 'comments', 'photos', 'techAck', 'nextDue'];
  const toRow = (o, cols) => { const r = {}; cols.forEach(k => { if (o[k] !== undefined) r[snake(k)] = o[k]; }); return r; };

  const INHOUSE_CACHE = 'r18cl:v1:inhouse:';
  const S = { templates: [], inhouse: [], evals: [], ready: null, offline: false, open: null, timer: null, sub: 'due' };
  window.r18cl_state = S;

  /* ---------- data ---------- */
  async function load() {
    const labId = String(st().currentLabId || '');
    const d = getDb();
    const store = ls();
    if (!d) { S.ready = false; return; }
    try {
      const t = await d.from('r18_checklist_templates').select('*').eq('lab_id', labId).order('method_code', { ascending: true });
      if (t.error) throw t.error;
      S.templates = (t.data || []).map(fromRow);
      try { store && store.setItem(C.TEMPLATE_CACHE_PREFIX + labId, JSON.stringify(S.templates)); } catch (e) {}
      const ih = await d.from('r18_inhouse_methods').select('*').eq('lab_id', labId).order('method_code', { ascending: true });
      if (ih.error) throw ih.error;
      S.inhouse = (ih.data || []).map(fromRow);
      try { store && store.setItem(INHOUSE_CACHE + labId, JSON.stringify(S.inhouse)); } catch (e) {}
      const e = await d.from('r18_evaluations').select('*').eq('lab_id', labId).order('eval_date', { ascending: false });
      if (e.error) throw e.error;
      const merged = C.mergeDrafts((e.data || []).map(fromRow), C.loadDraftsLocal(store).filter(x => x.ev.labId === labId));
      S.evals = merged.map(x => Object.assign(x.ev, { _pending: !!x.pending }));
      S.ready = true; S.offline = false;
    } catch (err) {
      const blob = JSON.stringify(err || {}) + String(err && err.message);
      if (/42P01|PGRST205|does not exist|schema cache/i.test(blob)) { S.ready = false; return; }
      S.offline = true; S.ready = true;
      try { S.templates = JSON.parse((store && store.getItem(C.TEMPLATE_CACHE_PREFIX + labId)) || '[]'); } catch (e2) { S.templates = []; }
      try { S.inhouse = JSON.parse((store && store.getItem(INHOUSE_CACHE + labId)) || '[]'); } catch (e3) { S.inhouse = []; }
      S.evals = C.loadDraftsLocal(store).filter(x => x.ev.labId === labId).map(x => Object.assign(x.ev, { _pending: true }));
    }
  }

  async function pushEval(ev) {
    const d = getDb();
    C.saveDraftLocal(ls(), ev, true);
    ev._pending = true;
    if (!d || (typeof navigator !== 'undefined' && navigator.onLine === false)) { S.offline = true; return false; }
    const { error } = await d.from('r18_evaluations').upsert(toRow(ev, EVAL_COLS), { onConflict: 'id' });
    if (error) { S.offline = true; return false; }
    C.saveDraftLocal(ls(), ev, false); ev._pending = false; S.offline = false;
    return true;
  }
  async function flushPending() {
    for (const ev of S.evals.filter(e => e._pending && e.status === 'draft')) await pushEval(ev);
    paintSaveState();
  }
  if (typeof window.addEventListener === 'function') window.addEventListener('online', () => { flushPending().catch(() => {}); });

  const findEval = id => S.evals.find(e => e.id === id);
  const findTpl = id => S.templates.find(t => t.id === id);
  const person = id => (st().users || []).find(u => String(u.id) === String(id));
  const catalog = () => (st().methods || []).filter(m => m && m.active !== false);

  /* ---------- layer ---------- */
  function layer(html) {
    let root = document.getElementById('r18cl-root');
    if (!root) { root = document.createElement('div'); root.id = 'r18cl-root'; root.className = 'r18cl'; document.body.appendChild(root); }
    root.innerHTML = html ? `<div class="r18cl-backdrop"><div class="r18cl-sheet" role="dialog" aria-modal="true">${html}</div></div>` : '';
    return root;
  }
  window.r18cl_close = () => { clearTimeout(S.timer); S.open = null; layer(''); };

  /* ---------- Checklists tab ---------- */
  function dueBadge(row) {
    const label = { overdue: 'Overdue', failed: 'Re-train / re-evaluate', due_soon: 'Due in ' + row.days + 'd', current: 'Current' }[row.state];
    return `<span class="r18cl-pill ${row.state}">${esc(label)}</span>`;
  }
  const IH_PILL = ` <span class="r18cl-pill inhouse" title="Not on ${LT_TENANT.agencyShort}'s AASHTO scope of accreditation">${esc(C.IN_HOUSE_LABEL)}</span>`;
  const isInHouseSnap = (snap) => !!snap && snap.scope_kind === 'in_house';
  function evalLine(e) {
    const snap = e.templateSnapshot || {};
    const p = C.progress(e);
    const st8 = e.status === 'draft' ? `Draft · ${p.marked}/${p.total} marked${e._pending ? ' · on this device' : ''}` : e.status === 'signed' ? `Signed · ${e.overall === 'pass' ? 'Pass' : 'Fail'}` : 'Superseded';
    return `<button type="button" class="r18cl-row" onclick="r18cl_openEval('${e.id}')">
      <span class="r18cl-row-main"><b>${esc(e.techName)}</b> · ${esc(C.labelWithEdition(snap))}${isInHouseSnap(snap) ? IH_PILL : ''}${e.revision > 1 ? ' · rev ' + e.revision : ''}</span>
      <span class="r18cl-row-sub">${esc(e.evalDate)} · ${esc(e.evaluatorName || '')} · ${esc(st8)}${e.techAck ? ' · acknowledged' : ''}</span></button>`;
  }

  async function renderTab(root) {
    root.innerHTML = '<div class="r18cl-tab"><div class="r18cl-muted">Loading checklists…</div></div>';
    await load();
    paintTab(root);
  }
  function paintTab(root) {
    root = root || document.getElementById('r18cl-tab-root');
    if (!root) return;
    if (S.ready === false) {
      root.innerHTML = `<div class="r18cl-tab" id="r18cl-tab-root"><div class="r18cl-note">Checklist evaluations need one SQL file. An admin runs <code>supabase/migrations/20261214_r18_eval_checklists.sql</code> in the Supabase SQL editor once, then opens this tab again.</div></div>`;
      return;
    }
    const mineOnly = !isEvaluator() && !(me() && me().role === 'ccrl');
    const due = C.dueList(S.evals);
    const drafts = S.evals.filter(e => e.status === 'draft');
    const signed = S.evals.filter(e => e.status !== 'draft');
    const tabs = [['due', 'Due & recent'], ['templates', 'Checklist templates']];
    const head = `<div class="r18cl-tabs">${tabs.map(([id, l]) => `<button type="button" class="r18cl-chip ${S.sub === id ? 'on' : ''}" onclick="r18cl_sub('${id}')">${l}</button>`).join('')}
      ${S.offline ? '<span class="r18cl-pill due_soon">Offline · drafts save on this device</span>' : ''}</div>`;
    let body = '';
    if (S.sub === 'templates') body = templatesHtml();
    else body = `
      ${isEvaluator() ? `<div class="r18cl-actions"><button type="button" class="r18cl-btn primary" onclick="r18cl_pickNew()">+ Start checklist evaluation</button></div>` : ''}
      <h3>${mineOnly ? 'My evaluations' : 'Re-evaluation due'}</h3>
      ${due.length ? `<div class="r18cl-list">${due.map(r => `<div class="r18cl-due"><span><b>${esc(r.techName)}</b> · ${esc(r.label)}${r.inHouse ? IH_PILL : ''}</span><span>${r.nextDue ? 'Next due ' + esc(r.nextDue) : 'No due date'} ${dueBadge(r)}</span></div>`).join('')}</div>` : '<div class="r18cl-muted">No signed checklist evaluations yet.</div>'}
      ${drafts.length ? `<h3>In progress</h3><div class="r18cl-list">${drafts.map(evalLine).join('')}</div>` : ''}
      <h3>Signed records</h3>
      ${signed.length ? `<div class="r18cl-list">${signed.map(evalLine).join('')}</div>` : '<div class="r18cl-muted">None yet. Handwritten PDFs on file stay valid for older evaluations.</div>'}`;
    root.innerHTML = `<div class="r18cl-tab" id="r18cl-tab-root">${head}<p class="r18cl-govern">${esc(C.GOVERNS_NOTE)}</p>${body}</div>`;
  }
  window.r18cl_sub = (id) => { S.sub = id; paintTab(); };

  const Scope = () => window.R18Scope || { SECTIONS: [], METHODS: [], byKey: () => null };
  const catalogFor = (key) => catalog().find(m => C.normCode(m.code) === key) || null;
  window.r18cl_scopeOpen = window.r18cl_scopeOpen || {};

  const ihEntry = (r) => ({ key: C.normCode(r.methodCode), designation: r.designation, title: r.title || '', inHouse: true, rowId: r.id, active: r.active !== false });
  const methodRow = (m, inHouse) => {
    const vers = S.templates.filter(t => t.methodCode === m.key).sort((a, b) => b.version - a.version);
    const active = vers.find(t => t.status === 'active');
    const draft = vers.find(t => t.status === 'draft');
    const off = inHouse && m.active === false;
    const btns = !isAdmin() ? '' : [
      draft ? `<button type="button" class="r18cl-btn" onclick="r18cl_editTemplate('${draft.id}')">Edit draft v${draft.version}</button>` : '',
      !vers.length && !off ? `<button type="button" class="r18cl-btn" onclick="r18cl_startTemplate('${esc(m.key)}')">New checklist</button>` : '',
      active && !draft ? `<button type="button" class="r18cl-btn" onclick="r18cl_cloneTemplate('${active.id}')">New edition (v${active.version + 1})</button>` : '',
      inHouse ? `<button type="button" class="r18cl-btn ghost" onclick="r18cl_inhouseToggle('${esc(m.rowId)}')">${off ? 'Put back on list' : 'Remove from list'}</button>` : ''
    ].join('');
    const line = active ? `Active v${active.version} · ${esc(C.labelWithEdition(active))} · ${active.steps.length} steps · every ${active.intervalMonths} mo`
      : draft ? `Draft v${draft.version} · ${draft.edition ? 'ed. ' + esc(draft.edition) + ' (verify)' : 'edition not set'}` : 'No checklist yet';
    const cat = catalogFor(m.key) ? '' : ' <span class="r18cl-pill" title="Not in Accredited methods">not in catalog</span>';
    const tag = inHouse ? ` <span class="r18cl-pill inhouse" title="Not on ${LT_TENANT.agencyShort}'s AASHTO scope of accreditation">${esc(C.IN_HOUSE_LABEL)}</span>${off ? ' <span class="r18cl-pill">off the list: no new evaluations</span>' : ''}` : '';
    return `<div class="r18cl-due"><span><b>${esc(m.designation)}</b> <span class="r18cl-muted">${esc(m.title)}</span>${tag}${cat}<br><span class="r18cl-muted">${line}${m.covers && m.covers.length ? ' · covers ' + m.covers.length + ' analytes' : ''}</span></span><span class="r18cl-btns">${btns}</span></div>`;
  };
  const inhouseEntries = () => S.inhouse.map(ihEntry);
  const missingDefaults = () => C.INHOUSE_DEFAULTS.filter(d => !S.inhouse.some(r => C.normCode(r.methodCode) === d.key) && !Scope().byKey(d.key));

  function templatesHtml() {
    const sc = Scope();
    const total = sc.METHODS.length;
    const have = new Set(S.templates.map(t => t.methodCode));
    const missing = sc.METHODS.filter(m => !have.has(m.key));
    const extra = S.templates.filter(t => !C.methodAllowed(t.methodCode, S.inhouse));
    const blocks = sc.SECTIONS.map(sec => {
      const list = sc.METHODS.filter(m => m.sections.indexOf(sec.id) >= 0);
      if (!list.length) return '';
      const rows = list.map(m => methodRow(m, false)).join('');
      const open = window.r18cl_scopeOpen[sec.id] !== false && (window.r18cl_scopeOpen[sec.id] || list.length <= 12);
      return `<details class="r18cl-sec" ${open ? 'open' : ''} ontoggle="r18cl_scopeOpen['${sec.id}']=this.open"><summary>${esc(sec.label)} <span class="r18cl-muted">${list.length}</span></summary><div class="r18cl-list">${rows}</div></details>`;
    }).join('');
    const ih = inhouseEntries();
    const defs = missingDefaults();
    const ihBlock = `<details class="r18cl-sec inhouse" id="r18cl-inhouse" ${window.r18cl_scopeOpen.inhouse !== false ? 'open' : ''} ontoggle="r18cl_scopeOpen.inhouse=this.open"><summary>${esc(C.IN_HOUSE_LABEL)} <span class="r18cl-muted">${ih.length}</span></summary>
      <p class="r18cl-muted">Methods the lab runs that ${LT_TENANT.agencyShort} is not accredited for. Checklists here are always tagged in-house, on screen and on the printed record. Only admins edit this list.</p>
      <div class="r18cl-list">${ih.map(m => methodRow(m, true)).join('') || '<div class="r18cl-muted">None yet.</div>'}</div>
      ${isAdmin() ? `<div class="r18cl-actions">${defs.length ? `<button type="button" class="r18cl-btn" onclick="r18cl_inhouseDefaults()">Add ${esc(defs.map(d => d.designation.replace(/^AASHTO /, '')).join(', '))}</button>` : ''}
        <input class="r18cl-in" id="r18cl-ih-des" placeholder="Designation, e.g. AASHTO T 99" style="max-width:220px"><input class="r18cl-in" id="r18cl-ih-title" placeholder="Short title" style="max-width:260px"><button type="button" class="r18cl-btn" onclick="r18cl_inhouseAdd()">Add in-house method</button></div>` : ''}</details>`;
    return (isAdmin() ? `<div class="r18cl-actions"><button type="button" class="r18cl-btn" id="r18cl-sync-open" onclick="r18cl_syncOpen()">Sync scope into Accredited methods</button></div>${SY.open ? syncHtml() : ''}` : '') + `<p class="r18cl-govern">Checklists exist for the methods on ${LT_TENANT.agencyShort}'s AASHTO scope of accreditation (certificate generated ${esc(sc.GENERATED || '')}): ${total} checklists, plus the in-house list below. When AASHTO re-issues the scope, the list is updated in the app.</p>
      ${isAdmin() && missing.length ? `<div class="r18cl-actions"><button type="button" class="r18cl-btn primary" onclick="r18cl_addStarters()">Add ${missing.length} starter checklist${missing.length === 1 ? '' : 's'}</button><span class="r18cl-muted">Drafts with the edition prefilled from the public catalog where confirmed. Verify each against your lab copy, check the steps, then activate.</span></div>` : ''}
      ${extra.length ? `<div class="r18cl-note">${extra.length} checklist${extra.length === 1 ? ' is' : 's are'} for a method that is on neither the scope nor the in-house list (${esc(extra.map(t => t.designation).join(', '))}). Existing records keep working; no new evaluations can start from ${extra.length === 1 ? 'it' : 'them'}.</div>` : ''}
      ${blocks}${ihBlock}`;
  }

  /* ---------- templates (admin) ---------- */
  async function saveTemplate(tpl) {
    const d = getDb();
    if (!d) throw new Error('Connect to save templates.');
    if (!C.methodAllowed(tpl.methodCode, S.inhouse)) throw new Error(('Not on the ' + LT_TENANT.agencyShort + ' scope or the in-house list.'));
    const row = toRow(tpl, TEMPLATE_COLS);
    if (!row.id) delete row.id;
    const { data, error } = await d.from('r18_checklist_templates').upsert(row, { onConflict: 'id' }).select('*');
    if (error) throw error;
    const saved = fromRow((data && data[0]) || row);
    S.templates = S.templates.filter(t => t.id !== saved.id).concat([saved]);
    return saved;
  }
  window.r18cl_addStarters = async () => {
    const labId = String(st().currentLabId || '');
    const have = new Set(S.templates.map(t => t.methodCode));
    const missing = Scope().METHODS.filter(m => !have.has(m.key));
    try {
      for (const m of missing) await saveTemplate(C.starterTemplate(m, labId, catalogFor(m.key)));
      toast('Added ' + missing.length + ' starter checklists as drafts.');
    } catch (e) { toast('Could not add checklists: ' + (e.message || e)); }
    paintTab();
  };
  window.r18cl_startTemplate = async (key) => {
    key = C.normCode(key);
    const m = Scope().byKey(key) || inhouseEntries().find(x => x.key === key && x.active);
    if (!m) return toast(('That method is on neither the ' + LT_TENANT.agencyShort + ' scope nor the in-house list, so it has no checklist.'));
    const labId = String(st().currentLabId || '');
    try { const t = await saveTemplate(C.starterTemplate(m, labId, catalogFor(m.key))); window.r18cl_editTemplate(t.id); }
    catch (e) { toast('Could not create the checklist: ' + (e.message || e)); }
  };
  async function saveInhouse(row) {
    const d = getDb();
    if (!d) throw new Error('Connect to save.');
    if (!isAdmin()) throw new Error('Only admins edit the in-house list.');
    const { data, error } = await d.from('r18_inhouse_methods').upsert(toRow(row, ['id', 'labId', 'methodCode', 'designation', 'title', 'active']), { onConflict: row.id ? 'id' : 'lab_id,method_code' }).select('*');
    if (error) throw error;
    const saved = fromRow((data && data[0]) || row);
    S.inhouse = S.inhouse.filter(x => x.id !== saved.id && C.normCode(x.methodCode) !== C.normCode(saved.methodCode)).concat([saved]);
    return saved;
  }
  window.r18cl_inhouseDefaults = async () => {
    const labId = String(st().currentLabId || '');
    try {
      for (const dft of missingDefaults()) await saveInhouse({ labId, methodCode: dft.key, designation: dft.designation, title: dft.title, active: true });
      toast('Added to the in-house list. Use New checklist on each to create its draft.');
    } catch (e) { toast('Could not add: ' + (e.message || e)); }
    paintTab();
  };
  window.r18cl_inhouseAdd = async () => {
    const des = (document.getElementById('r18cl-ih-des') || {}).value || '';
    const title = (document.getElementById('r18cl-ih-title') || {}).value || '';
    const key = C.normCode(des);
    if (!des.trim() || !key) return toast('Type the method designation, e.g. AASHTO T 99.');
    if (Scope().byKey(key)) return toast(('That method is already on the ' + LT_TENANT.agencyShort + ' scope. It does not go on the in-house list.'));
    try { await saveInhouse({ labId: String(st().currentLabId || ''), methodCode: key, designation: des.trim(), title: title.trim(), active: true }); toast('Added to the in-house list.'); }
    catch (e) { toast('Could not add: ' + (e.message || e)); }
    paintTab();
  };
  window.r18cl_inhouseToggle = async (id) => {
    const r = S.inhouse.find(x => x.id === id); if (!r) return;
    try { await saveInhouse(Object.assign({}, r, { active: r.active === false })); toast(r.active === false ? 'Back on the list.' : 'Removed from the list. Existing records are kept.'); }
    catch (e) { toast('Could not change: ' + (e.message || e)); }
    paintTab();
  };
  window.r18cl_cloneTemplate = async (id) => {
    const src = findTpl(id); if (!src) return;
    try { const t = await saveTemplate(C.cloneTemplate(src, S.templates)); window.r18cl_editTemplate(t.id); }
    catch (e) { toast('Could not clone: ' + (e.message || e)); }
  };
  window.r18cl_editTemplate = (id) => {
    const t = findTpl(id); if (!t) return;
    S.open = { type: 'template', id };
    const steps = t.steps.map((s, i) => `<div class="r18cl-tstep"><span class="r18cl-num">${i + 1}</span>
      <input class="r18cl-in" maxlength="${C.MAX_STEP_CHARS}" data-step="${esc(s.id)}" value="${esc(s.text)}" aria-label="Step ${i + 1}">
      <input class="r18cl-in ref" maxlength="12" data-ref="${esc(s.id)}" value="${esc(s.ref || '')}" placeholder="§ ref" aria-label="Section ref">
      <button type="button" class="r18cl-btn ghost" onclick="r18cl_tplStep('${esc(s.id)}','del')" aria-label="Remove step"><i class="lti lti-x" aria-hidden="true"></i></button></div>`).join('');
    layer(`<div class="r18cl-head"><div><div class="r18cl-kicker">Checklist template · v${t.version} · ${esc(t.status)}</div><h2>${esc(t.designation)} ${esc(t.title || '')}</h2></div>
      <button type="button" class="r18cl-btn ghost" onclick="r18cl_close()">Close</button></div>
      <div class="r18cl-body">
      <p class="r18cl-govern">Write short steps in your own words. Do not copy text from the AASHTO standard. ${esc(C.GOVERNS_NOTE)}</p>
      <div class="r18cl-grid3">
        <label>Designation<input class="r18cl-in" id="r18cl-t-des" value="${esc(t.designation)}"></label>
        <label>Edition<input class="r18cl-in" id="r18cl-t-ed" value="${esc(t.edition)}" placeholder="e.g. 26 or 22 (2026)">${t.status !== 'active' && t.edition && t.edition === C.editionFor(t.methodCode) ? `<span class="r18cl-hint" id="r18cl-t-edhint">${esc(C.EDITION_HINT)} (checked ${esc(C.EDITIONS_CHECKED)})</span>` : (!t.edition ? `<span class="r18cl-hint">Edition not confirmed from a public catalog. Set it from your copy of the standard.</span>` : '')}</label>
        <label>Re-evaluate every (months)<input class="r18cl-in" id="r18cl-t-int" type="number" min="1" max="60" value="${esc(t.intervalMonths)}"></label>
      </div>
      <div class="r18cl-tsteps">${steps}</div>
      <button type="button" class="r18cl-btn" onclick="r18cl_tplStep('','add')">+ Add step</button>
      <div class="r18cl-err" id="r18cl-t-err"></div></div>
      <div class="r18cl-foot"><button type="button" class="r18cl-btn" onclick="r18cl_tplSave('draft')">Save draft</button>
      <button type="button" class="r18cl-btn primary" onclick="r18cl_tplSave('active')">Activate${t.supersedesId ? ' (retires the old version)' : ''}</button></div>`);
  };
  function readTplForm(t) {
    const out = Object.assign({}, t);
    out.designation = document.getElementById('r18cl-t-des').value.trim();
    out.edition = document.getElementById('r18cl-t-ed').value.trim();
    out.intervalMonths = Number(document.getElementById('r18cl-t-int').value) || C.DEFAULT_INTERVAL_MONTHS;
    out.steps = t.steps.map(s => ({ id: s.id, text: (document.querySelector(`[data-step="${s.id}"]`) || {}).value || '', ref: (document.querySelector(`[data-ref="${s.id}"]`) || {}).value || '' }));
    return out;
  }
  window.r18cl_tplStep = (sid, op) => {
    const t = findTpl(S.open && S.open.id); if (!t) return;
    const cur = readTplForm(t);
    if (op === 'del') cur.steps = cur.steps.filter(s => s.id !== sid);
    if (op === 'add') { let n = cur.steps.length + 1; while (cur.steps.some(s => s.id === 's' + String(n).padStart(2, '0'))) n++; cur.steps.push({ id: 's' + String(n).padStart(2, '0'), text: '', ref: '' }); }
    Object.assign(t, cur); window.r18cl_editTemplate(t.id);
  };
  window.r18cl_tplSave = async (status) => {
    const t = findTpl(S.open && S.open.id); if (!t) return;
    const next = readTplForm(t);
    const errs = C.templateErrors(next, status);
    const box = document.getElementById('r18cl-t-err');
    if (errs.length) { box.innerHTML = errs.map(esc).join('<br>'); return; }
    try {
      if (status === 'active') {
        const old = S.templates.find(x => x.methodCode === t.methodCode && x.status === 'active' && x.id !== t.id);
        if (old) await saveTemplate(Object.assign({}, old, { status: 'retired' }));
      }
      await saveTemplate(Object.assign(next, { status }));
      toast(status === 'active' ? 'Checklist active. New evaluations use this version.' : 'Draft saved.');
      window.r18cl_close(); paintTab();
    } catch (e) { box.textContent = 'Could not save: ' + (e.message || e); }
  };

  /* ---------- start an evaluation ---------- */
  window.r18cl_pickNew = (userId, methodCode) => {
    const people = (st().users || []).slice().sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const active = S.templates.filter(t => t.status === 'active' && C.methodAllowed(t.methodCode, S.inhouse));
    if (!active.length) { toast('No active checklists yet. An admin activates them under Checklist templates.'); return; }
    const u = me();
    layer(`<div class="r18cl-head"><div><div class="r18cl-kicker">New checklist evaluation</div><h2>Who and what</h2></div><button type="button" class="r18cl-btn ghost" onclick="r18cl_close()">Close</button></div>
      <div class="r18cl-body"><div class="r18cl-grid2">
      <label>Technician<select class="r18cl-in" id="r18cl-n-user">${people.map(p => `<option value="${esc(p.id)}" ${String(p.id) === String(userId) ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
      <label>Method<select class="r18cl-in" id="r18cl-n-tpl">${active.map(t => `<option value="${esc(t.id)}" ${t.methodCode === C.normCode(methodCode) ? 'selected' : ''}>${esc(C.labelWithEdition(t))} ${esc(t.title || '')}${C.isOnScope(t.methodCode) ? '' : ' [' + esc(C.IN_HOUSE_LABEL) + ']'}</option>`).join('')}</select></label>
      <label>Kind<select class="r18cl-in" id="r18cl-n-kind"><option value="evaluation">Competency evaluation</option><option value="training">Training</option></select></label>
      <label>Date<input class="r18cl-in" id="r18cl-n-date" type="date" value="${C.todayKey()}"></label>
      <label>Location<input class="r18cl-in" id="r18cl-n-loc" placeholder="e.g. Dover soils lab, Rt 1 project"></label>
      <label>Evaluator<input class="r18cl-in" id="r18cl-n-evr" value="${esc(u ? u.name : '')}"></label>
      </div></div>
      <div class="r18cl-foot"><button type="button" class="r18cl-btn primary" onclick="r18cl_createEval()">Begin checklist</button></div>`);
  };
  window.r18cl_createEval = async () => {
    const tpl = findTpl(document.getElementById('r18cl-n-tpl').value);
    const p = person(document.getElementById('r18cl-n-user').value);
    if (!tpl || !p) return toast('Pick a technician and a method.');
    const u = me();
    const ev = C.newEvaluation({
      id: (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()),
      template: tpl, person: p, labId: st().currentLabId, kind: document.getElementById('r18cl-n-kind').value,
      date: document.getElementById('r18cl-n-date').value, location: document.getElementById('r18cl-n-loc').value,
      evaluatorName: document.getElementById('r18cl-n-evr').value, evaluatorAppUserId: u && u.id
    });
    S.evals.unshift(ev);
    await pushEval(ev);
    window.r18cl_openEval(ev.id);
  };

  /* ---------- the runner ---------- */
  function segBtns(ev, s, locked) {
    return C.RESULTS.map(r => `<button type="button" class="r18cl-seg ${r.id} ${s.result === r.id ? 'on' : ''}" ${locked ? 'disabled' : ''}
      aria-pressed="${s.result === r.id}" onclick="r18cl_mark('${s.id}','${r.id}')">${r.label}</button>`).join('');
  }
  window.r18cl_openEval = (id) => {
    const ev = findEval(id); if (!ev) return;
    S.open = { type: 'eval', id };
    const snap = ev.templateSnapshot || {};
    const locked = C.isLocked(ev) || !isEvaluator();
    const p = C.progress(ev);
    const marks = {}; ev.steps.forEach(s => { marks[s.id] = s; });
    const rows = (snap.steps || []).map((s, i) => {
      const m = marks[s.id] || { result: '', note: '' };
      return `<div class="r18cl-step ${m.result || 'open'}"><div class="r18cl-step-txt"><span class="r18cl-num">${i + 1}</span>${esc(s.text)}${s.ref ? ` <span class="r18cl-muted">§${esc(s.ref)}</span>` : ''}</div>
        <div class="r18cl-segs">${segBtns(ev, m, locked)}</div>
        ${locked ? (m.note ? `<div class="r18cl-muted r18cl-stepnote">${esc(m.note)}</div>` : '') : `<input class="r18cl-in r18cl-stepnote" placeholder="${m.result === 'fail' ? 'What was missed? (required)' : 'Note (optional)'}" value="${esc(m.note)}" oninput="r18cl_note('${s.id}', this.value)">`}</div>`;
    }).join('');
    const sig = ev.evaluatorSignature || {};
    const ack = ev.techAck || {};
    const canAckOwn = ev.status === 'signed' && !ev.techAck && me() && ev.techLabtrakUserId && String(me().id) === String(ev.techLabtrakUserId);
    const photos = (ev.photos || []).map((ph, i) => `<figure><img src="${esc(ph.src)}" alt="">${locked ? '' : `<button type="button" class="r18cl-btn ghost" onclick="r18cl_photoDel(${i})">Remove</button>`}</figure>`).join('');
    const statusPill = ev.status === 'draft' ? `<span class="r18cl-pill due_soon" id="r18cl-save">${ev._pending ? 'Saved on this device' : 'Saved'}</span>`
      : `<span class="r18cl-pill ${ev.status === 'signed' ? 'current' : 'failed'}">${ev.status === 'signed' ? 'Signed · locked' : 'Superseded'}</span>`;
    layer(`<div class="r18cl-head"><div><div class="r18cl-kicker">${ev.kind === 'training' ? 'Training' : 'Competency evaluation'} · template v${ev.templateVersion}${ev.revision > 1 ? ' · record rev ' + ev.revision : ''}</div>
      <h2>${esc(C.labelWithEdition(snap))} <span class="r18cl-muted">${esc(snap.title || '')}</span>${isInHouseSnap(snap) ? IH_PILL : ''}</h2>
      <div class="r18cl-meta">${esc(ev.techName)} · evaluated by ${esc(ev.evaluatorName)} · ${esc(ev.evalDate)}${ev.location ? ' · ' + esc(ev.location) : ''}</div></div>
      <div class="r18cl-btns">${statusPill}<button type="button" class="r18cl-btn" onclick="r18cl_print('${ev.id}')">Print / PDF</button><button type="button" class="r18cl-btn ghost" onclick="r18cl_close();r18cl_refreshTab()">Close</button></div></div>
      <div class="r18cl-body">
      <p class="r18cl-govern">${esc(C.GOVERNS_NOTE)}</p>
      ${ev.revisionOf ? `<p class="r18cl-note">Correction of a signed record. Reason: ${esc(ev.revisionReason)}</p>` : ''}
      <div class="r18cl-progress"><div style="width:${p.total ? Math.round(100 * p.marked / p.total) : 0}%"></div></div>
      <div class="r18cl-muted" id="r18cl-tally">${p.marked}/${p.total} marked · ${p.pass} pass · ${p.fail} fail · ${p.na} N/A</div>
      <div class="r18cl-steps">${rows}</div>
      <div class="r18cl-grid2">
        <label>Overall result<div class="r18cl-segs">${['pass', 'fail'].map(r => `<button type="button" class="r18cl-seg ${r} ${ev.overall === r ? 'on' : ''}" ${locked ? 'disabled' : ''} onclick="r18cl_overall('${r}')">${r === 'pass' ? 'Pass' : 'Fail'}</button>`).join('')}</div></label>
        <label>Comments${locked ? `<div>${esc(ev.comments) || '—'}</div>` : `<textarea class="r18cl-in" rows="2" oninput="r18cl_field('comments', this.value)">${esc(ev.comments)}</textarea>`}</label>
      </div>
      <div class="r18cl-photos">${photos}${locked || (ev.photos || []).length >= C.MAX_PHOTOS ? '' : `<label class="r18cl-btn">+ Photo<input type="file" accept="image/*" capture="environment" hidden onchange="r18cl_photo(event)"></label>`}</div>
      <div class="r18cl-grid2 r18cl-sigs">
        <div><div class="r18cl-kicker">Technician acknowledgement</div>
          ${ack.name ? `<div class="r18cl-signed">${ack.drawn ? `<img src="${esc(ack.drawn)}" alt="">` : ''}<b>${esc(ack.name)}</b> · ${ack.how === 'own_login' ? 'own login' : 'in person'}${ack.acked_at ? ' · ' + esc(when(ack.acked_at)) : ''}</div>`
            : ev.status === 'draft' && !locked ? `<input class="r18cl-in" id="r18cl-ack-name" placeholder="Tech types their name (in person)" value="">
              <canvas class="r18cl-pad" id="r18cl-ack-pad" width="520" height="120"></canvas><button type="button" class="r18cl-btn ghost" onclick="r18cl_clearPad('r18cl-ack-pad')">Clear</button>
              <button type="button" class="r18cl-btn" onclick="r18cl_ackInPerson()">Tech acknowledges</button>`
            : canAckOwn ? `<input class="r18cl-in" id="r18cl-ack-name" placeholder="Type your name" value="${esc(me().name)}"><button type="button" class="r18cl-btn primary" onclick="r18cl_ackOwn()">I have reviewed this evaluation</button>`
            : '<div class="r18cl-muted">Not yet acknowledged. The tech can acknowledge in their own login.</div>'}
        </div>
        <div><div class="r18cl-kicker">Evaluator signature</div>
          ${sig.name ? `<div class="r18cl-signed">${sig.drawn ? `<img src="${esc(sig.drawn)}" alt="">` : ''}<b>${esc(sig.name)}</b> · ${esc(when(sig.signed_at))}${ev.contentHash ? `<div class="r18cl-muted r18cl-hash">SHA-256 ${esc(ev.contentHash.slice(0, 16))}…</div>` : ''}</div>`
            : locked ? '<div class="r18cl-muted">Not signed.</div>'
            : `<input class="r18cl-in" id="r18cl-sig-name" placeholder="Type your name to sign" value="${esc(ev.evaluatorName)}">
              <canvas class="r18cl-pad" id="r18cl-sig-pad" width="520" height="120"></canvas><button type="button" class="r18cl-btn ghost" onclick="r18cl_clearPad('r18cl-sig-pad')">Clear</button>`}
        </div>
      </div>
      <div class="r18cl-err" id="r18cl-err"></div>
      ${ev.status !== 'draft' ? '<div id="r18cl-audit" class="r18cl-audit"></div>' : ''}
      </div>
      <div class="r18cl-foot">
        ${ev.status === 'draft' && isEvaluator() ? `<button type="button" class="r18cl-btn danger" onclick="r18cl_deleteDraft()">Delete draft</button><span class="r18cl-grow"></span><button type="button" class="r18cl-btn primary" onclick="r18cl_sign()">Sign &amp; lock</button>` : ''}
        ${ev.status === 'signed' && isEvaluator() ? `<span class="r18cl-grow"></span><button type="button" class="r18cl-btn" onclick="r18cl_revise()">Correct (new revision)</button>` : ''}
      </div>`);
    ['r18cl-sig-pad', 'r18cl-ack-pad'].forEach(initPad);
    if (ev.status !== 'draft') loadAudit(ev.id);
  };
  window.r18cl_refreshTab = () => paintTab();

  function current() { return findEval(S.open && S.open.id); }
  function autosave(ev, repaint) {
    C.saveDraftLocal(ls(), ev, true); ev._pending = true;
    paintSaveState();
    clearTimeout(S.timer);
    S.timer = setTimeout(() => { pushEval(ev).then(paintSaveState).catch(() => {}); }, 700);
    if (repaint) { const y = (document.querySelector('.r18cl-body') || {}).scrollTop || 0; window.r18cl_openEval(ev.id); const b = document.querySelector('.r18cl-body'); if (b) b.scrollTop = y; }
  }
  function paintSaveState() {
    const el = document.getElementById('r18cl-save'); const ev = current();
    if (el && ev) el.textContent = ev._pending ? (S.offline ? 'Offline · saved on this device' : 'Saving…') : 'Saved';
  }
  window.r18cl_mark = (sid, r) => { const ev = current(); if (!ev || C.isLocked(ev)) return; const s = ev.steps.find(x => x.id === sid); C.setMark(ev, sid, s && s.result === r ? '' : r); if (!ev.overall || C.suggestedOverall(ev) === 'fail') ev.overall = C.suggestedOverall(ev); autosave(ev, true); };
  window.r18cl_note = (sid, v) => { const ev = current(); if (!ev || C.isLocked(ev)) return; C.setMark(ev, sid, undefined, v); autosave(ev, false); };
  window.r18cl_overall = (r) => { const ev = current(); if (!ev || C.isLocked(ev)) return; if (r === 'pass' && C.progress(ev).fail) { toast('A failed step means the overall result is fail.'); return; } ev.overall = r; autosave(ev, true); };
  window.r18cl_field = (k, v) => { const ev = current(); if (!ev || C.isLocked(ev)) return; ev[k] = v; autosave(ev, false); };

  window.r18cl_photo = (e) => {
    const f = e.target.files && e.target.files[0]; const ev = current(); if (!f || !ev) return;
    const img = new Image(); const url = URL.createObjectURL(f);
    img.onload = () => {
      const k = Math.min(1, 1280 / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      ev.photos = (ev.photos || []).concat([{ src: c.toDataURL('image/jpeg', 0.72), caption: '', at: new Date().toISOString() }]).slice(0, C.MAX_PHOTOS);
      autosave(ev, true);
    };
    img.src = url;
  };
  window.r18cl_photoDel = (i) => { const ev = current(); if (!ev) return; ev.photos.splice(i, 1); autosave(ev, true); };

  function initPad(id) {
    const c = document.getElementById(id); if (!c || !c.getContext) return;
    const g = c.getContext('2d'); g.lineWidth = 2.4; g.lineCap = 'round'; g.strokeStyle = '#000';
    let down = false; c._inked = false;
    const pt = (e) => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height]; };
    c.addEventListener('pointerdown', e => { down = true; c.setPointerCapture && c.setPointerCapture(e.pointerId); const [x, y] = pt(e); g.beginPath(); g.moveTo(x, y); e.preventDefault(); });
    c.addEventListener('pointermove', e => { if (!down) return; const [x, y] = pt(e); g.lineTo(x, y); g.stroke(); c._inked = true; e.preventDefault(); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => c.addEventListener(n, () => { down = false; }));
  }
  window.r18cl_clearPad = (id) => { const c = document.getElementById(id); if (c) { c.getContext('2d').clearRect(0, 0, c.width, c.height); c._inked = false; } };
  const padData = (id) => { const c = document.getElementById(id); return c && c._inked ? c.toDataURL('image/png') : null; };

  window.r18cl_ackInPerson = () => {
    const ev = current(); if (!ev) return;
    const name = (document.getElementById('r18cl-ack-name') || {}).value || '';
    if (!name.trim()) return toast('The tech types their name to acknowledge.');
    ev.techAck = { name: name.trim(), drawn: padData('r18cl-ack-pad'), how: 'in_person', acked_at: new Date().toISOString() };
    autosave(ev, true);
  };
  window.r18cl_ackOwn = async () => {
    const ev = current(); const d = getDb(); if (!ev || !d) return;
    const name = (document.getElementById('r18cl-ack-name') || {}).value || '';
    const { data, error } = await d.rpc('r18_eval_acknowledge', { p_id: ev.id, p_ack: { name: name.trim() } });
    if (error) return toast('Could not acknowledge: ' + (error.message || ''));
    Object.assign(ev, fromRow(Array.isArray(data) ? data[0] : data)); window.r18cl_openEval(ev.id);
  };

  window.r18cl_sign = async () => {
    const ev = current(); const d = getDb(); if (!ev) return;
    const name = ((document.getElementById('r18cl-sig-name') || {}).value || '').trim();
    const errs = C.signErrors(ev, name);
    const box = document.getElementById('r18cl-err');
    if (errs.length) { box.innerHTML = errs.map(esc).join('<br>'); return; }
    if (!d || (typeof navigator !== 'undefined' && navigator.onLine === false)) { box.textContent = 'Signing needs a connection so the server can time-stamp and lock the record. Your marks are saved on this device.'; return; }
    if (!(await pushEval(ev))) { box.textContent = 'Could not reach LabTrak. Your marks are saved on this device. Try again when online.'; return; }
    const { data, error } = await d.rpc('r18_eval_sign', { p_id: ev.id, p_signature: { name, drawn: padData('r18cl-sig-pad'), typed: true, client_at: new Date().toISOString() } });
    if (error) { box.textContent = String(error.message || error).replace(/^r18cl:\s*/, ''); return; }
    Object.assign(ev, fromRow(Array.isArray(data) ? data[0] : data), { _pending: false });
    C.dropDraftLocal(ls(), ev.id);
    if (ev.revisionOf) { const old = findEval(ev.revisionOf); if (old) { old.status = 'superseded'; old.supersededBy = ev.id; } }
    await linkTraining(ev);
    toast('Signed and locked. The supporting record is in LabTrak.');
    window.r18cl_openEval(ev.id);
  };

  // Keep the existing Training & Evals status (current / expired / missing) in step.
  async function linkTraining(ev) {
    const d = getDb(); if (!d) return;
    const tid = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now());
    const row = C.trainingRowFor(ev, tid);
    const snakeRow = {}; Object.keys(row).forEach(k => { snakeRow[snake(k)] = row[k]; });
    snakeRow.created_at = snakeRow.updated_at = new Date().toISOString();
    let r = await d.from('r18_trainings').upsert(snakeRow, { onConflict: 'id' });
    if (r.error) { delete snakeRow.evaluation_id; r = await d.from('r18_trainings').upsert(snakeRow, { onConflict: 'id' }); }
    if (r.error) { toast('Signed. Could not add the Training & Evals row: ' + (r.error.message || '')); return; }
    await d.rpc('r18_eval_link_training', { p_id: ev.id, p_training_id: tid });
    ev.trainingId = tid;
    if (Array.isArray(st().trainings)) st().trainings.push(row);
  }

  window.r18cl_revise = async () => {
    const ev = current(); const d = getDb(); if (!ev || !d) return;
    const reason = (typeof prompt === 'function') ? prompt('What needs correcting? This is kept in the audit trail.') : '';
    if (!reason || !reason.trim()) return;
    const { data, error } = await d.rpc('r18_eval_revise', { p_id: ev.id, p_reason: reason.trim() });
    if (error) return toast('Could not start a revision: ' + String(error.message || '').replace(/^r18cl:\s*/, ''));
    await load(); window.r18cl_openEval(String(data));
  };
  window.r18cl_deleteDraft = async () => {
    const ev = current(); const d = getDb(); if (!ev) return;
    if (typeof confirm === 'function' && !confirm('Delete this unsigned draft?')) return;
    if (d) { const { error } = await d.from('r18_evaluations').delete().eq('id', ev.id); if (error) return toast('Could not delete: ' + (error.message || '')); }
    C.dropDraftLocal(ls(), ev.id); S.evals = S.evals.filter(e => e.id !== ev.id); window.r18cl_close(); paintTab();
  };

  async function loadAudit(id) {
    const d = getDb(); const box = document.getElementById('r18cl-audit'); if (!d || !box) return;
    const { data } = await d.from('r18_evaluation_audit').select('*').eq('evaluation_id', id).order('at', { ascending: true });
    const rows = (data || []).map(fromRow);
    const ev = findEval(id); if (ev) ev._audit = rows;
    if (rows.length) box.innerHTML = '<div class="r18cl-kicker">Audit trail</div>' + rows.map(a => `<div class="r18cl-muted">${esc(when(a.at))} · ${esc(a.action)} · ${esc(a.actorName || '')}</div>`).join('');
  }

  window.r18cl_print = (id) => {
    const ev = findEval(id); if (!ev) return;
    const lab = (st().labs || []).find(l => l.id === st().currentLabId);
    const html = C.printHtml(ev, { labName: lab && lab.name, build: build(), audit: ev._audit || [] });
    const w = window.open('', '_blank');
    if (!w) { toast('Allow pop-ups to print this record.'); return; }
    w.document.open(); w.document.write(html); w.document.close();
    setTimeout(() => { try { w.focus(); w.print(); } catch (e) {} }, 350);
  };

  // Block for the person's Trainings modal (js/modules/r18-app.js r18_openTrainingsModal).
  function trainingsBlock(userId) {
    const mine = S.evals.filter(e => String(e.r18UserId) === String(userId) && e.status !== 'superseded');
    const list = mine.length ? mine.map(evalLine).join('') : '<div class="r18cl-muted">No checklist evaluations yet.</div>';
    return `<div class="r18cl r18cl-inline"><div class="r18cl-kicker">Checklist evaluations</div>${list}
      ${isEvaluator() ? `<button type="button" class="r18cl-btn primary" onclick="r18cl_pickNew('${esc(userId)}')">Start checklist evaluation</button>` : ''}</div>`;
  }


  /* ---------- Sync scope into Accredited methods (admin only) ---------- */
  const SY = { open: false, plan: null, include: {}, catalog: [], log: [], busy: false, result: null, error: '' };
  window.r18cl_sync_state = SY;
  const ihActive = () => S.inhouse.filter(r => r.active !== false);
  function defaultInclude() {
    const cat = SY.catalog;
    ihActive().forEach(r => { const k = C.normCode(r.methodCode); if (!(k in SY.include)) SY.include[k] = cat.some(m => String(m.code || '').toUpperCase().replace(/\s+/g, '-') === k); });
  }
  async function loadSyncData() {
    const d = getDb(); const labId = String(st().currentLabId || '');
    const c = await d.from('r18_test_methods').select('*').eq('lab_id', labId);
    if (c.error) throw c.error;
    SY.catalog = (c.data || []).map(fromRow);
    const l = await d.from('r18_catalog_sync_log').select('*').eq('lab_id', labId).order('at', { ascending: false }).limit(5);
    SY.log = l.error ? [] : (l.data || []);
  }
  function buildPlan() {
    const include = Object.keys(SY.include).filter(k => SY.include[k]);
    return C.planCatalogSync({
      labId: String(st().currentLabId || ''), scope: Scope().METHODS, inhouse: S.inhouse, catalog: SY.catalog,
      templates: S.templates, evals: S.evals, trainings: st().trainings || [], includeInhouse: include
    });
  }
  window.r18cl_syncOpen = async () => {
    if (!isAdmin()) return toast('Only admins sync the catalog.');
    SY.open = true; SY.result = null; SY.error = '';
    try { await load(); await loadSyncData(); defaultInclude(); SY.plan = buildPlan(); }
    catch (e) { SY.error = 'Could not read the catalog: ' + (e.message || e); }
    paintTab();
  };
  window.r18cl_syncClose = () => { SY.open = false; paintTab(); };
  window.r18cl_syncToggle = (key) => { SY.include[key] = !SY.include[key]; SY.plan = buildPlan(); paintTab(); };
  window.r18cl_syncRun = async () => {
    if (!isAdmin() || SY.busy) return;
    const d = getDb(); SY.busy = true;
    try {
      await loadSyncData(); SY.plan = buildPlan();  // re-plan against fresh data so a second run adds nothing
      const p = SY.plan; const labId = String(st().currentLabId || '');
      let added = 0, tpl = 0, ev = 0, tr = 0;
      for (const a of p.add) {
        const rows = [a].map(a => ({ id: a.id, lab_id: a.labId, code: a.code, designation: a.designation, title: a.title, section: a.section, report_keys: a.reportKeys, active: true, sort_order: a.sortOrder }));
        const r = await d.from('r18_test_methods').insert(rows).select('*');
        if (r.error) { if (/duplicate|unique|23505/i.test(JSON.stringify(r.error))) continue; throw r.error; }
        added += (r.data || []).length;
        (r.data || []).forEach(x => { if (Array.isArray(st().methods)) st().methods.push(fromRow(x)); });
      }
      for (const l of p.templateLinks) { const r = await d.from('r18_checklist_templates').update({ method_id: l.methodId }).eq('id', l.id).is('method_id', null); if (r.error) throw r.error; tpl++; }
      for (const l of p.evalLinks) { const r = await d.from('r18_evaluations').update({ method_id: l.methodId }).eq('id', l.id).eq('status', 'draft').is('method_id', null); if (r.error) throw r.error; ev++; }
      for (const l of p.trainingLinks) {
        const r = await d.from('r18_trainings').update({ method_id: l.methodId }).eq('id', l.id).is('method_id', null); if (r.error) throw r.error; tr++;
        const t = (st().trainings || []).find(x => String(x.id) === String(l.id)); if (t) t.methodId = l.methodId;
      }
      const detail = { added: p.add.map(a => a.code), added_in_house: p.add.filter(a => a.inHouse).map(a => a.code), linked_templates: tpl, linked_draft_evaluations: ev, linked_training_rows: tr, include_inhouse: Object.keys(SY.include).filter(k => SY.include[k]) };
      const lg = await d.from('r18_catalog_sync_log').insert({ lab_id: labId, detail });
      SY.result = { added, tpl, ev, tr, logged: !lg.error };
      await load(); await loadSyncData(); SY.plan = buildPlan();
    } catch (e) { SY.error = 'Sync stopped: ' + (e.message || e) + '. It is safe to run again.'; }
    SY.busy = false; paintTab();
  };
  function syncHtml() {
    const p = SY.plan;
    const ih = ihActive();
    const list = (arr) => arr.map(a => `<li><b>${esc(a.designation)}</b> <span class="r18cl-muted">${esc(a.title)}</span>${a.inHouse ? ' ' + IH_PILL : ''}</li>`).join('');
    const scopeAdd = p ? p.add.filter(a => !a.inHouse) : [], ihAdd = p ? p.add.filter(a => a.inHouse) : [];
    return `<div class="r18cl-sync" id="r18cl-sync">
      <div class="r18cl-head"><div><div class="r18cl-kicker">Admin only</div><h2>Sync scope into Accredited methods</h2></div><button type="button" class="r18cl-btn ghost" onclick="r18cl_syncClose()">Close</button></div>
      <p class="r18cl-muted">Adds methods from ${LT_TENANT.agencyShort}'s AASHTO scope that are missing from Accredited methods, and links checklists and evaluations to them so signing updates the status matrix. Existing catalog rows are never deleted or renamed. Running it again adds nothing new.</p>
      ${SY.error ? `<div class="r18cl-note">${esc(SY.error)}</div>` : ''}
      ${SY.result ? `<div class="r18cl-note" id="r18cl-sync-result">Done: added ${SY.result.added} method${SY.result.added === 1 ? '' : 's'}, linked ${SY.result.tpl} template${SY.result.tpl === 1 ? '' : 's'}, ${SY.result.ev} draft evaluation${SY.result.ev === 1 ? '' : 's'} and ${SY.result.tr} training row${SY.result.tr === 1 ? '' : 's'}.${SY.result.logged ? ' Logged.' : ' The log entry could not be written.'}</div>` : ''}
      ${p ? `<h3>Preview</h3>
      <div class="r18cl-muted" id="r18cl-sync-counts">Will add <b>${scopeAdd.length}</b> scope method${scopeAdd.length === 1 ? '' : 's'} and <b>${ihAdd.length}</b> in-house method${ihAdd.length === 1 ? '' : 's'}. Already in the catalog: ${p.already.length}. Links to fill: ${p.templateLinks.length} templates, ${p.evalLinks.length} draft evaluations, ${p.trainingLinks.length} training rows.</div>
      ${scopeAdd.length ? `<details open><summary>Scope methods to add (${scopeAdd.length})</summary><ul class="r18cl-sync-list">${list(scopeAdd)}</ul></details>` : ''}
      ${ihAdd.length ? `<details open><summary>In-house methods to add (${ihAdd.length}), tagged not accredited</summary><ul class="r18cl-sync-list">${list(ihAdd)}</ul></details>` : ''}
      <h3>In-house methods</h3>
      <p class="r18cl-muted">In-house methods are not on the AASHTO scope. Tick one to add it to Accredited methods. It is tagged "not accredited" in its title only when this sync adds it; rows already in the catalog are left as they are.</p>
      <div class="r18cl-list">${ih.map(r => { const k = C.normCode(r.methodCode); const inCat = SY.catalog.some(m => String(m.code || '').toUpperCase().replace(/\s+/g, '-') === k); return `<label class="r18cl-due"><span><input type="checkbox" data-ih="${esc(k)}" ${SY.include[k] ? 'checked' : ''} onchange="r18cl_syncToggle('${esc(k)}')"> <b>${esc(r.designation)}</b> <span class="r18cl-muted">${esc(r.title || '')}</span> ${IH_PILL}${inCat ? ' <span class="r18cl-pill">already in catalog</span>' : ''}</span></label>`; }).join('') || '<div class="r18cl-muted">No in-house methods.</div>'}</div>
      <div class="r18cl-actions"><button type="button" class="r18cl-btn primary" id="r18cl-sync-go" onclick="r18cl_syncRun()" ${p.changes ? '' : 'disabled'}>${p.changes ? 'Confirm and sync' : 'Nothing to sync'}</button></div>` : ''}
      ${SY.log.length ? `<h3>Recent syncs</h3><div class="r18cl-list">${SY.log.map(l => `<div class="r18cl-due"><span>${esc(when(l.at))} · ${esc(l.actor_name || '')}</span><span class="r18cl-muted">added ${((l.detail || {}).added || []).length}, linked ${((l.detail || {}).linked_templates || 0)} templates, ${((l.detail || {}).linked_training_rows || 0)} training rows</span></div>`).join('')}</div>` : ''}
    </div>`;
  }

  window.R18ChecklistUI = { renderTab, trainingsBlock, load, _setDb: (d) => { _db = d; }, _state: S };
})();
