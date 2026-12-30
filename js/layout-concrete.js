/* Screen layout for Concrete, Mix Designs, E-Ticketing and the supplier portal.
   Presentation only: existing controls, event handlers and calculations are reused. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const val = id => { const e = $(id); return e && e.value != null ? String(e.value).trim() : ''; };
  const txt = id => { const e = $(id); return e ? e.textContent.trim() : ''; };
  const has = v => v !== null && v !== undefined && String(v).trim() !== '';
  const show = v => has(v) ? v : '—';
  const unit = (v, u) => has(v) ? String(v) + (u ? ' ' + u : '') : '';
  const date = d => has(d) && typeof formatDate === 'function' ? formatDate(d) : (d || '');
  const selectedText = id => {
    const e = $(id);
    if (!e || !e.value) return '';
    return e.options && e.selectedIndex >= 0 ? e.options[e.selectedIndex].textContent.trim() : e.value;
  };
  function make(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function put(e, html) {
    if (e && e._lcHtml !== html) { e.innerHTML = html; e._lcHtml = html; }
    return e;
  }
  function add(e, ...cls) { if (e) cls.forEach(c => { if (!e.classList.contains(c)) e.classList.add(c); }); }
  function toggle(e, c, on) { if (e && e.classList.contains(c) !== !!on) e.classList.toggle(c, !!on); }
  function hide(e) { add(e, 'lc-replaced'); }
  const num = v => Number(v).toLocaleString();

  function pills(items, cls) {
    return '<div class="' + (cls || 'lc-pills') + '">' + items.map(it => {
      const tone = it[2] ? ' lc-' + it[2] : '';
      return '<div class="lc-pill' + tone + '"><span>' + esc(it[0]) + '</span><strong>' + esc(show(it[1])) + '</strong></div>';
    }).join('') + '</div>';
  }
  // Static headings plus one live list; phone shows the same values as a compact results card.
  function summary(title) {
    const e = make('div', 'lc-summary');
    e.setAttribute('data-lc', 'summary');
    const h = make('div', 'lc-summary-title', title);
    const body = make('div', 'lc-summary-body');
    e.append(h, body);
    e.update = items => put(body, pills(items));
    return e;
  }
  function result(label) {
    const e = make('div', 'lc-result');
    const l = make('div', 'lc-result-label', label);
    const body = make('div', 'lc-result-body');
    e.append(l, body);
    e.update = items => put(body, pills(items, 'lc-result-grid'));
    return e;
  }
  function beside(grid, res) {
    const row = make('div', 'lc-result-row');
    grid.parentNode.insertBefore(row, grid);
    row.append(grid, res);
    return row;
  }
  function section(parent, title, nodes, before) {
    const s = make('section', 'lc-card');
    const h = make('div', 'lc-card-head');
    h.appendChild(make('div', 'lc-card-title', title));
    const list = nodes.filter(Boolean);
    s.appendChild(h);
    let ref = before;
    if (ref === undefined) ref = list.find(n => n.parentNode === parent) || null;
    if (ref && ref.parentNode === parent) parent.insertBefore(s, ref);
    else parent.appendChild(s);
    list.forEach(n => s.appendChild(n));
    return s;
  }
  const group = id => { const e = $(id); return e ? e.closest('.form-group') : null; };

  // ── Phone drawers ─────────────────────────────────────────────
  const drawers = {};
  const backdrop = make('div', 'lc-backdrop');
  let opened = null;
  function closeDrawer(restoreFocus) {
    if (!opened) return;
    const d = drawers[opened];
    opened = null;
    if (d) {
      toggle(d.side, 'lc-drawer-open', false);
      d.buttons.forEach(b => b.setAttribute('aria-expanded', 'false'));
      if (restoreFocus) {
        const b = d.buttons.find(x => x.isConnected && x.offsetParent !== null);
        if (b) b.focus();
      }
    }
    toggle(backdrop, 'lc-visible', false);
  }
  // Keep the drawer inside the visible work area, between the app's top and bottom navigation.
  function positionDrawer() {
    const d = opened && drawers[opened];
    if (!d) return;
    const view = d.side.closest('.view');
    if (!view) return;
    const r = view.getBoundingClientRect();
    const top = Math.max(0, Math.round(r.top));
    const bottom = Math.max(0, Math.round(window.innerHeight - r.bottom));
    [d.side, backdrop].forEach(e => {
      e.style.setProperty('--lc-drawer-top', top + 'px');
      e.style.setProperty('--lc-drawer-bottom', bottom + 'px');
      e.style.setProperty('--lc-drawer-left', Math.max(0, Math.round(r.left)) + 'px');
      e.style.setProperty('--lc-drawer-right', Math.max(0, Math.round(window.innerWidth - r.right)) + 'px');
    });
  }
  function openDrawer(key) {
    const d = drawers[key];
    if (!d) return;
    if (opened === key) { closeDrawer(true); return; }
    closeDrawer(false);
    opened = key;
    // Keep the backdrop in the same stacking context as the view.
    d.side.parentNode.insertBefore(backdrop, d.side);
    positionDrawer();
    toggle(d.side, 'lc-drawer-open', true);
    d.buttons.forEach(b => b.setAttribute('aria-expanded', 'true'));
    toggle(backdrop, 'lc-visible', true);
    d.close.focus({ preventScroll: true });
  }
  function register(key, side, name, counter) {
    if (!side) return null;
    if (side._lcKey && drawers[side._lcKey]) return drawers[side._lcKey];
    if (!side.id) side.id = 'lc-side-' + key;
    side._lcKey = key;
    add(side, 'lc-side');
    const top = make('div', 'lc-drawer-top');
    const back = make('button', 'lc-btn lc-drawer-back', 'Close record');
    back.type = 'button';
    back.hidden = true;
    const close = make('button', 'lc-btn lc-drawer-close', 'Close');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close ' + name.toLowerCase());
    close.addEventListener('click', () => closeDrawer(true));
    top.append(back, close);
    side.prepend(top);
    const d = { key, side, name, counter, buttons: [], close, back, returnAction: null };
    drawers[key] = d;
    back.addEventListener('click', () => { const fn = d.returnAction; closeDrawer(false); if (fn) fn(); schedule(); });
    side.addEventListener('click', ev => {
      const row = ev.target.closest('.mix-row, [data-lt-open]');
      if (row && opened === key) closeDrawer(false);
    });
    return d;
  }
  function drawerButton(key) {
    const d = drawers[key];
    if (!d) return null;
    const b = make('button', 'lc-btn lc-drawer-btn');
    b.type = 'button';
    b.setAttribute('aria-controls', d.side.id);
    b.setAttribute('aria-expanded', opened === key ? 'true' : 'false');
    const icon = make('span', 'lc-menu-icon', '☰');
    icon.setAttribute('aria-hidden', 'true');
    const label = make('span', '', d.name);
    const count = make('span', 'lc-count', '0');
    b.append(icon, label, count);
    b._count = count;
    b.addEventListener('click', () => openDrawer(key));
    d.buttons = d.buttons.filter(x => x.isConnected);
    d.buttons.push(b);
    return b;
  }

  function header(parent, key, original) {
    const h = make('header', 'lc-header');
    h.setAttribute('data-lc', 'header');
    const content = make('div', 'lc-header-content');
    h.appendChild(content);
    const db = key ? drawerButton(key) : null;
    if (db) h.appendChild(db);
    if (original && original.parentNode === parent) {
      parent.insertBefore(h, original);
      hide(original);
    } else parent.prepend(h);
    h.update = o => {
      const fields = (o.fields || []).map(f => '<div class="lc-meta"><span>' + esc(f[0]) + '</span><strong title="' + esc(show(f[1])) + '">' + esc(show(f[1])) + '</strong></div>').join('');
      put(content,
        '<div class="lc-identity"><span class="lc-kind">' + esc(o.kind) + '<b class="lc-mobile-status">' + esc(o.status ? ' · ' + o.status : '') + '</b></span><strong>' + esc(show(o.id)) + '</strong></div>' +
        '<span class="lc-status' + (o.tone ? ' lc-' + o.tone : '') + '">' + esc(o.status || '') + '</span>' +
        '<div class="lc-metas">' + fields + '</div>');
    };
    return h;
  }

  function split(root, side, main) {
    const s = make('div', 'lc-split');
    add(main, 'lc-main');
    root.append(s);
    s.append(side, main);
    return s;
  }
  function saveBar(e) { add(e, 'lc-savebar'); }

  const isOpen = id => !!($(id) && $(id).classList.contains('open'));
  const getSet = id => id && typeof loadConcreteSets === 'function' ? loadConcreteSets().find(s => String(s.id) === String(id)) : null;
  const statusOf = set => {
    const cs = set.cylinders || [];
    const pending = cs.filter(c => c.status === 'pending');
    const overdue = pending.some(c => c.dueDate && cylDueStatus(c.dueDate).cls === 'overdue');
    if (overdue) return ['Overdue', 'fail'];
    if (pending.length) return ['Active', ''];
    return ['Complete', 'pass'];
  };
  function setResults(set) {
    const cs = set.cylinders || [];
    const broken = cs.filter(c => c.status === 'broken');
    const v = concreteStrengthVerdict(set);
    const label = v === 'pass' ? 'Meets f\'c' : v === 'fail' ? 'Below f\'c' : 'Not final yet';
    const out = [["Required f'c", set.requiredFc ? num(set.requiredFc) + ' psi' : ''], ['Broken', broken.length + ' of ' + cs.length]];
    const last = broken.filter(c => has(c.strength)).slice().sort((a, b) => Number(a.breakAge) - Number(b.breakAge)).pop();
    if (last) out.push([last.breakAge + '-day strength', num(last.strength) + ' psi']);
    out.push(['Result', label, v === 'pass' ? 'pass' : v === 'fail' ? 'fail' : '']);
    return out;
  }
  const mixStatus = s => s === 'approved' ? 'Approved' : s === 'rejected' ? 'Sent back' : 'Pending';
  const mixTone = s => s === 'approved' ? 'pass' : s === 'rejected' ? 'fail' : '';
  function mixResults(d) {
    if (!d) return [];
    return [
      ["Required f'c", d.requiredFc ? num(d.requiredFc) + ' psi' : ''],
      ['Class', d.concreteClass || ''],
      ['Cement', unit(d.cementSks, 'SKS/CY')],
      ['Corr. factor', d.corrFactor]
    ];
  }

  // Existing list-and-detail screens
  const existing = [
    ['log', 'csub-log', 'Cylinder log', 'clog-body', 'concreteSetSheet'],
    ['breaks', 'csub-break', 'Breaks', 'break-queue', 'breakSheet'],
    ['reports', 'csub-report', 'Reports', 'crpt-list', 'reportSheet'],
    ['mixes', 'csub-mixes', 'Mixes', 'mixDesignList', null],
    ['directory', 'supplierProfileDirectory', 'Companies', 'supplierProfileList', 'supplierProfileSheet']
  ];
  function initExisting() {
    existing.forEach(([key, rootId, name, listId, sheetId]) => {
      const root = $(rootId);
      if (!root) return;
      const s = root.querySelector('.concrete-split');
      if (!s) return;
      const side = s.querySelector('.concrete-split-list');
      const main = s.querySelector('.concrete-split-detail');
      add(s, 'lc-split', 'lc-existing');
      add(main, 'lc-main');
      register(key, side, name, () => ($(listId) ? $(listId).querySelectorAll('.mix-row').length : 0));
      const empty = main.querySelector('.concrete-detail-empty');
      if (empty) {
        add(empty, 'lc-empty');
        const b = drawerButton(key);
        if (b) empty.prepend(b);
      }
    });
  }
  function updateExisting() {
    existing.forEach(([key, rootId, , , sheetId]) => {
      const d = drawers[key];
      if (!d) return;
      const root = $(rootId);
      const s = root && root.querySelector('.lc-existing');
      if (!s) return;
      const openSheet = s.querySelector('.mix-sheet.open');
      const was = s.classList.contains('lc-has-record');
      toggle(s, 'lc-has-record', !!openSheet);
      if (!was && openSheet && window.matchMedia('(max-width: 1000px)').matches) {
        const v = $('concrete-view');
        if (v) v.scrollTop = 0;
      }
      const back = openSheet && openSheet.querySelector('.mix-sheet-back');
      const visibleDrawerOpen = opened === key;
      if (!opened || visibleDrawerOpen) {
        d.returnAction = back ? () => back.click() : null;
        if (d.back.hidden !== !back) d.back.hidden = !back;
      }
    });
  }

  // ── Intake ────────────────────────────────────────────────────
  let intake = null;
  function initIntake() {
    const root = $('csub-intake');
    if (!root) return;
    const form = root.querySelector('.concrete-form');
    const oldHead = root.querySelector(':scope > .mix-phone-head');
    const side = make('aside', '', null);
    side.appendChild(make('div', 'mix-phone-title', 'Recent sets'));
    side.appendChild(make('div', 'mix-phone-count', 'Open a previous pour to review it.'));
    const search = make('input', 'mix-phone-search lc-search');
    search.type = 'search';
    search.placeholder = 'Search recent sets…';
    search.setAttribute('aria-label', 'Search recent sets');
    const list = make('div', 'lc-side-list');
    side.append(search, list);
    const main = make('div');
    const drafts = $('ci_offline_drafts');
    main.append(drafts, form);
    split(root, side, main);
    register('intake', side, 'Recent sets', () => list.querySelectorAll('.mix-row').length);
    const h = header(main, 'intake');
    hide(oldHead);
    const job = form.querySelector('[data-guide="intake-job"]');
    const freshGrid = form.querySelector('[data-guide="intake-fresh"]');
    const fresh = freshGrid.closest('.concrete-section-card');
    const cyl = form.querySelector('[data-guide="intake-cylinders"]');
    add(job, 'lc-card'); add(fresh, 'lc-card'); add(cyl, 'lc-card');
    add(form.querySelector('[data-guide="intake-extras"]'), 'lc-card');
    const freshRes = result('Fresh concrete recorded');
    beside(freshGrid, freshRes);
    const cylRes = result('Break schedule');
    const cylWrap = make('div', 'lc-inputs');
    const cylNodes = [...cyl.children].filter(n => !n.classList.contains('concrete-section-hdr'));
    cyl.appendChild(cylWrap);
    cylNodes.forEach(n => cylWrap.appendChild(n));
    beside(cylWrap, cylRes);
    const phone = summary('Set summary');
    add(phone, 'lc-phone-only');
    const submit = form.querySelector('.concrete-submit-bar');
    form.insertBefore(phone, submit);
    saveBar(submit);
    search.addEventListener('input', schedule);
    intake = { h, freshRes, cylRes, phone, list, search };
  }
  function updateIntake() {
    if (!intake) return;
    const sets = loadConcreteSets();
    const q = intake.search.value.trim().toLowerCase();
    const shown = sets.filter(s => !q || [concreteSetLabel(s), s.contract, s.pourLocation, s.supplier].join(' ').toLowerCase().includes(q));
    const listHtml = shown.length ? shown.slice(0, 30).map(s => {
      const st = statusOf(s);
      return '<button type="button" class="mix-row" data-lc-set="' + esc(s.id) + '"><div class="mix-row-main"><div class="mix-row-name">' + esc(concreteSetLabel(s)) +
        '</div><div class="mix-row-sub">' + esc(s.pourLocation || s.contract || 'No location') + '</div><div class="mix-row-products">' + esc(s.castDate ? 'Cast ' + date(s.castDate) : '') +
        '</div></div><span class="mix-pill ' + (st[1] === 'fail' ? 'overdue' : st[1] === 'pass' ? 'approved' : '') + '">' + esc(st[0]) + '</span></button>';
    }).join('') : '<div class="mix-empty">' + (sets.length ? 'Nothing matches that search.' : 'No sets yet.') + '</div>';
    put(intake.list, listHtml);
    const custom = $('ci_mix_design');
    const mix = (custom && custom.style.display !== 'none' && custom.value.trim()) || selectedText('ci_mix_pick') || val('ci_mix_design');
    const offline = typeof labtrakSampleCreateIsOffline === 'function' && labtrakSampleCreateIsOffline();
    intake.h.update({
      kind: 'New set', id: val('ci_set_id') || 'Auto-assigned', status: offline ? 'Offline draft' : 'Not saved',
      fields: [['Contract', val('ci_contract')], ['Location', val('ci_pour_location')], ['Mix', mix], ['Cast', date(val('ci_cast_date'))]]
    });
    const fresh = [
      ['Slump', unit(val('ci_slump'), 'in')],
      ['Air', unit(val('ci_air'), '%')],
      ['Unit weight', unit(val('ci_unit_wt'), 'pcf')],
      ['Concrete temp', unit(val('ci_conc_temp'), '°F')]
    ];
    intake.freshRes.update(fresh);
    const ages = {};
    [7, 14, 28, 56].forEach(a => { const n = parseInt(val('ci_age_' + a), 10) || 0; if (n > 0) ages[a] = (ages[a] || 0) + n; });
    document.querySelectorAll('#csub-intake .custom-age-row').forEach(row => {
      const a = parseInt((row.querySelector('.cust-age-days') || {}).value, 10);
      const n = parseInt((row.querySelector('.cust-age-count') || {}).value, 10) || 0;
      if (a > 0 && n > 0) ages[a] = (ages[a] || 0) + n;
    });
    const sorted = Object.keys(ages).map(Number).sort((a, b) => a - b);
    const total = sorted.reduce((n, a) => n + ages[a], 0);
    const cast = val('ci_cast_date');
    const scheduleItems = [['Cylinders', String(total)]];
    sorted.forEach(a => scheduleItems.push([a + '-day · ' + ages[a] + ' cyl', cast ? date(addDays(cast, a)) : a + ' days']));
    intake.cylRes.update(scheduleItems);
    intake.phone.update([["Required f'c", unit(val('ci_required_fc'), 'psi')], ['Cylinders', String(total)], fresh[0], fresh[1]]);
  }

  // ── Log, breaks, reports ──────────────────────────────────────
  function detailPairs(rows, title) {
    const s = make('section', 'lc-card');
    s.appendChild(make('div', 'lc-card-title', title));
    const g = make('div', 'lc-detail-grid');
    rows.forEach(r => g.appendChild(r));
    s.appendChild(g);
    return s;
  }
  function rowMap(inner) {
    const m = {};
    inner.querySelectorAll(':scope > .mix-detail-row').forEach(r => {
      const l = r.querySelector('span');
      const v = r.querySelector('strong');
      if (l && v) m[l.textContent.trim()] = v.textContent.trim();
    });
    return m;
  }
  function updateLog() {
    if (!isOpen('concreteSetSheet')) return;
    const inner = $('concreteSetSheet').querySelector(':scope > .mix-sheet-inner');
    if (!inner || inner._lcDone) return;
    const set = getSet(_activeConcreteSetId);
    if (!set) return;
    inner._lcDone = true;
    const title = inner.querySelector('.mix-detail-title');
    const h = header(inner, 'log');
    hide(title);
    const st = statusOf(set);
    h.update({ kind: 'Set', id: concreteSetLabel(set), status: st[0], tone: st[1],
      fields: [['Contract', set.contract], ['Location', set.pourLocation], ['Cast', date(set.castDate)], ['Mix', set.mixDesign]] });
    const sum = summary('Set results');
    sum.update(setResults(set));
    h.after(sum);
    const rows = [...inner.querySelectorAll(':scope > .mix-detail-row')];
    sum.after(detailPairs(rows, 'Pour details'));
    const actions = inner.querySelector(':scope > .mix-detail-actions');
    const cyl = actions ? actions.previousElementSibling : null;
    if (cyl && !cyl.classList.contains('lc-card')) section(inner, 'Cylinders', [cyl]);
    if (actions) add(actions, 'lc-actions');
  }

  let br = null;
  function initBreak() {
    const inner = $('breakSheet') && $('breakSheet').querySelector('.mix-sheet-inner');
    if (!inner) return;
    const title = [...inner.children].find(n => n.classList.contains('mix-phone-title'));
    const h = header(inner, 'breaks');
    hide(title);
    const banner = $('cb-info-banner');
    const selectors = group('cb_set_select').parentElement;
    const measurements = group('cb_load').parentElement;
    const fracture = $('fracturePicker').parentElement;
    const fractureLabel = [...fracture.children].find(n => /Fracture Pattern/.test(n.textContent) && !n.contains($('fracturePicker')));
    hide(fractureLabel);
    const preview = $('cb-result-preview');
    section(inner, 'Cylinder', [selectors, $('cb-cyl-pills')]);
    const test = section(inner, 'Break test', [measurements]);
    // The original strength field remains available to the existing save logic.
    add(group('cb_strength'), 'lc-mirrored-field');
    const res = result('Compressive strength');
    beside(measurements, res);
    section(inner, 'Fracture pattern', [fracture, preview]);
    const phone = summary('Break results');
    add(phone, 'lc-phone-only');
    const submit = inner.querySelector('.concrete-submit-bar');
    inner.insertBefore(phone, submit);
    saveBar(submit);
    hide(banner);
    br = { h, res, phone, test };
  }
  function updateBreak() {
    if (!br || !isOpen('breakSheet')) return;
    const set = getSet(val('cb_set_select'));
    const cyl = set && (set.cylinders || []).find(c => c.cylId === val('cb_cyl_select'));
    const due = cyl && cyl.dueDate ? cylDueStatus(cyl.dueDate) : null;
    br.h.update({
      kind: 'Record break', id: set ? concreteSetLabel(set) : '—',
      status: due ? concreteDueLabel(due) : 'Choose a cylinder', tone: due && due.cls === 'overdue' ? 'fail' : '',
      fields: [
        ['Cylinder', cyl ? concreteCylLabel(set, cyl) : ''],
        ['Break age', cyl ? cyl.breakAge + '-day' : ''],
        ['Location', set ? set.pourLocation : ''],
        ["Required f'c", set && set.requiredFc ? num(set.requiredFc) + ' psi' : '']
      ]
    });
    const preview = $('cb-result-preview');
    const hasPreview = preview && preview.style.display !== 'none' && val('cb_strength');
    const strength = val('cb_strength');
    const main = strength ? strength.split('  (')[0] : '';
    const items = [
      ['Strength', main],
      ['Check', hasPreview ? txt('cb-result-label') : '', hasPreview ? (txt('cb-result-label').includes('PASS') ? 'pass' : 'fail') : '']
    ];
    if (hasPreview) {
      const sub = txt('cb-result-sub');
      const pct = sub.match(/\(([\d.]+)% of f'c\)/);
      const mpa = sub.match(/·\s*([\d.]+ MPa)/);
      if (pct) items.push(["% of f'c", pct[1] + '%']);
      if (mpa) items.push(['MPa', mpa[1].replace(' MPa', '')]);
    }
    br.res.update(items);
    br.phone.update(items);
  }

  function updateReport() {
    if (!isOpen('reportSheet')) return;
    const inner = $('reportSheet').querySelector('.mix-sheet-inner');
    const set = getSet(_activeConcreteReportId);
    if (!inner || !set) return;
    let ui = inner._lcUi;
    if (!ui) {
      const h = header(inner, 'reports');
      const sum = summary('Report results');
      h.after(sum);
      const toolbar = inner.querySelector(':scope > .report-toolbar');
      if (toolbar) {
        add(toolbar, 'lc-header-tools');
        h.appendChild(toolbar);
      }
      ui = inner._lcUi = { h, sum };
    }
    const st = statusOf(set);
    ui.h.update({ kind: 'Report', id: concreteSetLabel(set), status: st[0], tone: st[1],
      fields: [['Contract', set.contract], ['Location', set.pourLocation], ['Cast', date(set.castDate)]] });
    ui.sum.update(setResults(set));
  }

  // ── Mix designs ───────────────────────────────────────────────
  let mixForm = null;
  function initMixForm() {
    const inner = $('mixDesignFormCard') && $('mixDesignFormCard').querySelector('.mix-sheet-inner');
    if (!inner) return;
    const title = $('mixDesignFormTitle');
    const h = header(inner, 'mixes');
    hide(title);
    const base = group('md_name').parentElement;
    const mat = inner.querySelector('.mix-mat-grid');
    const water = group('md_water').parentElement;
    const matTitle = [...inner.children].find(n => n.classList.contains('manual-section-title'));
    const note = $('mixDesignFormNote');
    const banner = $('md_review_banner');
    const actions = [...inner.children].find(n => n.classList.contains('btn-row'));
    const baseSummary = result('Mix specification');
    section(inner, 'Mix specification', [note, banner, base]);
    beside(base, baseSummary);
    section(inner, 'Materials used', [mat]);
    hide(matTitle);
    const otherRes = result('Other materials');
    section(inner, 'Water, aggregates and fibers', [water]);
    beside(water, otherRes);
    const phone = summary('Mix summary');
    add(phone, 'lc-phone-only');
    inner.insertBefore(phone, actions);
    saveBar(actions);
    // Material pairs: keep each brand next to its percentage.
    add(mat, 'lc-material-grid');
    mixForm = { h, baseSummary, otherRes, phone };
  }
  function updateMixForm() {
    if (!mixForm || !isOpen('mixDesignFormCard')) return;
    const d = typeof _mixEditingId !== 'undefined' && _mixEditingId ? mixDesigns().find(x => x.id === _mixEditingId) : null;
    mixForm.h.update({
      kind: d ? 'Edit mix design' : 'New mix design', id: val('md_name') || 'Untitled mix',
      status: d ? mixStatus(d.status) : 'Not saved', tone: d ? mixTone(d.status) : '',
      fields: [['Supplier', val('md_supplier')], ['Plant', val('md_plant')], ['Class', val('md_class')]]
    });
    const items = [
      ["Required f'c", unit(val('md_required_fc'), 'psi')],
      ['Class', val('md_class')],
      ['Cement', unit(val('md_cement_sks'), 'SKS/CY')],
      ['Corr. factor', val('md_corr_factor')]
    ];
    mixForm.baseSummary.update(items);
    mixForm.phone.update(items);
    mixForm.otherRes.update([
      ['Water', val('md_water')], ['Fine agg', val('md_fine_agg')],
      ['Coarse agg', val('md_coarse_agg')], ['Fibers', val('md_fibers')]
    ]);
  }

  function updateMixDetail() {
    if (!isOpen('mixDetailSheet')) return;
    const inner = $('mixDetailSheet').querySelector(':scope > .mix-sheet-inner');
    if (!inner || inner._lcDone) return;
    inner._lcDone = true;
    const title = inner.querySelector('.mix-detail-title');
    const rows = rowMap(inner);
    const action = inner.querySelector('[onclick*="openMixApproval"], [onclick*="reviewMixDesign"], [onclick*="editMixDesign"], [onclick*="deleteMixDesign"]');
    let d = null;
    if (action) {
      const list = mixDesigns();
      d = list.find(x => (action.getAttribute('onclick') || '').includes("'" + x.id + "'")) || null;
    }
    if (!d) d = mixDesigns().find(x => mixDesignVisible(x) && x.name === (title ? title.textContent.trim() : '')) || null;
    const h = header(inner, 'mixes');
    hide(title);
    h.update({ kind: 'Mix design', id: title ? title.textContent.trim() : '', status: d ? mixStatus(d.status) : rows.Status || '',
      tone: d ? mixTone(d.status) : '', fields: [['Supplier', rows.Supplier], ['Plant', rows.Plant], ['Submitted by', rows['Submitted by']]] });
    const sum = summary('Mix specification');
    sum.update(d ? mixResults(d) : [["Required f'c", rows["Required f'c"]], ['Class', rows.Class], ['Cement', rows.Cement]]);
    h.after(sum);
    const direct = [...inner.querySelectorAll(':scope > .mix-detail-row')];
    sum.after(detailPairs(direct, 'Mix details'));
    const company = inner.querySelector(':scope > .mix-company-read');
    if (company) {
      add(company, 'lc-card', 'lc-company-read');
      const grid = make('div', 'lc-detail-grid');
      [...company.querySelectorAll(':scope > .mix-detail-row')].forEach(n => grid.appendChild(n));
      company.appendChild(grid);
      inner.querySelector(':scope > .lc-card:not(.mix-company-read)').after(company);
    }
    const actions = inner.querySelector(':scope > .mix-detail-actions');
    if (actions) add(actions, 'lc-actions');
    const review = [...inner.querySelectorAll(':scope > .form-group')];
    if (review.length) section(inner, 'Review', review, actions || null);
  }

  function updateMixSelection() {
    const list = $('mixDesignList');
    if (!list) return;
    let activeId = null;
    if (isOpen('mixDesignFormCard')) activeId = typeof _mixEditingId !== 'undefined' ? _mixEditingId : null;
    else if (isOpen('mixDetailSheet')) {
      const a = $('mixDetailSheet').querySelector('[onclick*="openMixApproval"], [onclick*="reviewMixDesign"], [onclick*="editMixDesign"], [onclick*="deleteMixDesign"]');
      if (a) {
        const m = (a.getAttribute('onclick') || '').match(/'([^']+)'/);
        if (m) activeId = m[1];
      }
    }
    list.querySelectorAll('.mix-row').forEach(r => {
      const m = (r.getAttribute('onclick') || '').match(/openMixRow\('([^']+)'\)/);
      toggle(r, 'selected', !!activeId && !!m && m[1] === String(activeId));
    });
  }

  // Supplier approved mixes: retain the original click, which opens the official approval.
  let approved = null;
  function initApproved() {
    const root = $('csub-approved');
    if (!root) return;
    const side = make('aside');
    const main = make('div');
    [root.querySelector(':scope > .mix-phone-head'), $('approved-mix-search'), $('approvedMixList')].forEach(n => n && side.appendChild(n));
    split(root, side, main);
    register('approved', side, 'Approved mixes', () => $('approvedMixList').querySelectorAll('.mix-row').length);
    const h = header(main, 'approved');
    const sum = summary('Approved mix specification');
    const details = make('section', 'lc-card');
    main.append(sum, details);
    details.addEventListener('click', ev => {
      const b = ev.target.closest('[data-lc-approval]');
      if (b) openMixApproval(b.getAttribute('data-lc-approval'));
    });
    approved = { h, sum, details };
  }
  function updateApproved() {
    if (!approved) return;
    const all = supplierApprovedMixes();
    const query = val('approved-mix-search');
    const visible = typeof mixDesignQueryMatch === 'function' ? all.filter(d => mixDesignQueryMatch(d, query)) : all;
    const d = visible[0] || null;
    approved.h.update({
      kind: 'Approved mixes', id: d ? d.name : 'None yet', status: d ? 'Approved' : 'No approval',
      tone: d ? 'pass' : '', fields: d ? [['Supplier', d.supplier], ['Plant', d.plant]] : []
    });
    approved.sum.update(d ? mixResults(d).slice(0, 3).concat([['Approved designs', String(all.length)]]) : [['Approved designs', '0']]);
    put(approved.details, visible.length ? visible.map((m, i) =>
      '<div class="lc-approved-item"><div class="lc-approved-top"><div><div class="lc-card-title">' + esc(m.name) + '</div><div class="lc-sub">' +
      esc([m.supplier, m.plant, m.reviewedAt ? 'Approved ' + date(m.reviewedAt.slice(0, 10)) : ''].filter(Boolean).join(' · ')) +
      '</div></div><button type="button" class="btn ' + (i === 0 ? 'btn-primary' : 'btn-ghost') + '" data-lc-approval="' + esc(m.id) + '">View approval</button></div>' +
      '<div class="lc-detail-grid"><div class="mix-detail-row"><span>Class</span><strong>' + esc(m.concreteClass ? 'Class ' + m.concreteClass : '—') + '</strong></div>' +
      '<div class="mix-detail-row"><span>Required f\'c</span><strong>' + esc(m.requiredFc ? num(m.requiredFc) + ' psi' : '—') + '</strong></div>' +
      '<div class="mix-detail-row lc-wide"><span>Products</span><strong>' + esc(mixProductLine(m) || '—') + '</strong></div></div></div>'
    ).join('') : '<p class="lc-sub">Approved mix designs will appear here.</p>');
  }

  let approvalUi = null;
  function updateApproval() {
    const view = $('mixApprovalView');
    if (!view || view.style.display === 'none') return;
    const sheet = $('mixApprovalSheet');
    // The approval sheet itself is printed; only add a screen header beside its toolbar.
    if (!approvalUi) {
      const toolbar = view.querySelector(':scope > .btn-row');
      const h = header(view, null);
      if (toolbar) { add(toolbar, 'lc-header-tools'); h.appendChild(toolbar); }
      approvalUi = h;
    }
    const text = sheet ? sheet.textContent : '';
    const d = mixDesigns().find(m => m.status === 'approved' && text.includes(m.id));
    approvalUi.update({
      kind: 'Mix approval', id: d ? d.name : 'Approval sheet', status: 'Approved', tone: 'pass',
      fields: d ? [['Supplier', d.supplier], ["Required f'c", d.requiredFc ? num(d.requiredFc) + ' psi' : ''], ['Plant', d.plant]] : []
    });
  }

  // ── Supplier portal and company profile ───────────────────────
  function updateSupplier() {
    const portal = $('supplierPortalRoot') && $('supplierPortalRoot').querySelector('.sp-portal');
    if (!portal) return;
    let ui = portal._lcUi;
    if (!ui) {
      const grid = portal.querySelector('.sp-grid');
      const company = portal.querySelector('#spCompany');
      if (!grid || !company) return;
      add(grid, 'lc-supplier-grid');
      add(company, 'lc-side', 'lc-supplier-side');
      const right = make('div', 'lc-main');
      grid.appendChild(right);
      ['spBreaks', 'spMixes', 'spTickets'].forEach(id => { const n = portal.querySelector('#' + id); if (n) right.appendChild(n); });
      const hello = portal.querySelector('.sp-hello');
      // Keep the original subtitle, which guided mode and existing layouts use.
      const side = make('aside', 'lc-supplier-mobile-list');
      side.appendChild(make('div', 'mix-phone-title', 'Supplier records'));
      const list = make('div', 'lc-side-list');
      side.appendChild(list);
      grid.appendChild(side);
      if (drawers.supplierOverview) delete drawers.supplierOverview;
      register('supplierOverview', side, 'Records', () => list.querySelectorAll('.lc-overview-row').length);
      ['spMixes', 'spBreaks', 'spTickets'].forEach(id => {
        const sec = portal.querySelector('#' + id);
        const title = sec && sec.querySelector('.sp-title');
        if (!sec) return;
        sec.querySelectorAll('.sp-list li').forEach(li => {
          const b = make('button', 'mix-row lc-overview-row');
          b.type = 'button';
          const main = make('div', 'mix-row-main');
          main.appendChild(make('div', 'mix-row-name', (li.querySelector('b') || li).textContent));
          main.appendChild(make('div', 'mix-row-sub', title ? title.textContent : ''));
          b.appendChild(main);
          b.addEventListener('click', () => {
            closeDrawer(false);
            li.scrollIntoView({ block: 'center', behavior: 'smooth' });
          });
          list.appendChild(b);
        });
      });
      if (!list.children.length) list.appendChild(make('div', 'mix-empty', 'No records yet.'));
      const h = header(portal, 'supplierOverview', hello);
      hello.classList.remove('lc-replaced');
      add(hello, 'lc-supplier-intro', 'lc-replaced');
      portal.insertBefore(hello, grid);
      const sum = summary('Company summary');
      h.after(sum);
      ui = portal._lcUi = { h, sum, hello };
    }
    const company = portal.querySelector('#spCompany');
    const kv = {};
    company.querySelectorAll('.sp-kv > div').forEach(n => {
      const l = n.querySelector('span');
      if (l) kv[l.textContent.trim()] = n.textContent.slice(l.textContent.length).trim();
    });
    const mixes = portal.querySelector('#spMixes');
    const counts = [...mixes.querySelectorAll('.sp-count b')].map(n => n.textContent.trim());
    const breaks = portal.querySelector('#spBreaks');
    const tickets = portal.querySelector('#spTickets');
    ui.h.update({
      kind: 'Supplier portal', id: (portal.querySelector('.sp-hello-t') || {}).textContent || 'Supplier portal',
      status: company.querySelector('.sp-kv') ? 'Profile on file' : 'Profile needed',
      tone: company.querySelector('.sp-kv') ? 'pass' : '',
      fields: [['Contact', kv.Contact], ['Phone', kv.Phone], ['Email', kv.Email]]
    });
    const pass = breaks.querySelectorAll('.sp-list .sp-chip.sp-pass').length;
    const fail = breaks.querySelectorAll('.sp-list .sp-chip.sp-fail').length;
    const ticketSub = tickets.querySelector('.sp-sub');
    ui.sum.update([
      ['Approved mixes', counts[0] || '0', 'pass'],
      ['Pending mixes', counts[1] || '0'],
      ['Rejected mixes', counts[2] || '0'],
      ["Sets meeting f'c", String(pass), 'pass'],
      ["Sets below f'c", String(fail), fail ? 'fail' : ''],
      ['E-tickets', ticketSub ? ticketSub.textContent.trim().split(' ')[0] : '0']
    ]);
  }

  let company = null;
  function initCompany() {
    const root = $('csub-company');
    const editor = $('supplierProfileEditor');
    const form = $('supplierProfileForm');
    if (!root || !editor || !form) return;
    const side = make('aside');
    const head = root.querySelector(':scope > .mix-phone-head');
    side.appendChild(head);
    const sideInfo = make('div', 'lc-company-side');
    side.appendChild(sideInfo);
    const main = make('div', 'lc-company-main');
    root.insertBefore(main, editor);
    const s = make('div', 'lc-split lc-company-split');
    root.insertBefore(s, main);
    add(main, 'lc-main');
    s.append(side, main);
    main.appendChild(editor);
    side._lcSplit = s;
    // Toggle both panes with the editor, which existing code shows for suppliers.
    register('company', side, 'Company info', () => ['sp_company', 'sp_address', 'sp_phone', 'sp_email', 'sp_contact'].filter(id => val(id)).length + ($('sp_logo_preview') && $('sp_logo_preview').querySelector('img') ? 1 : 0));
    const h = header(main, 'company');

    const first = group('sp_company').parentElement;
    const extra = ['sp_years', 'sp_note'].map(group);
    const extrasGrid = make('div', 'form-grid');
    extra.forEach(n => extrasGrid.appendChild(n));
    section(form, 'Company and contact', [first]);
    const logo = group('sp_logo');
    section(form, 'Additional information', [extrasGrid]);
    section(form, 'Company logo', [logo]);
    [...editor.children].forEach(n => { if (n.tagName === 'P') add(n, 'lc-company-note'); });
    const sum = summary('Profile summary');
    add(sum, 'lc-phone-only');
    const actions = $('sp_save').parentElement;
    form.insertBefore(sum, $('supplierProfileMsg'));
    saveBar(actions);
    company = { h, sum, sideInfo, split: s, head };
  }
  function updateCompany() {
    if (!company) return;
    const editor = $('supplierProfileEditor');
    const supplier = editor.style.display !== 'none' && typeof currentUser !== 'undefined' && currentUser && currentUser.role === 'supplier';
    toggle(company.split, 'lc-hidden', !supplier);
    // Staff directory uses the same original heading; move it back above the directory.
    if (supplier) {
      const side = company.sideInfo.parentNode;
      if (company.head.parentNode !== side) {
        side.insertBefore(company.head, company.sideInfo);
      }
    } else if (company.head.parentNode !== $('csub-company')) {
      $('csub-company').insertBefore(company.head, company.split);
    }
    if (!supplier) return;
    const draft = supplierProfileDraft();
    const saved = supplierProfileByKey(draft.plantKey);
    const required = [
      ['Company name', draft.companyName], ['Address', draft.address], ['Phone', draft.phone],
      ['Email', draft.email], ['Primary contact', draft.contactName], ['Logo', draft.logoData]
    ];
    const missing = required.filter(r => !has(r[1])).map(r => r[0]);
    let changed = !saved;
    if (saved) {
      changed = ['companyName', 'address', 'phone', 'email', 'contactName', 'note', 'logoData'].some(k => String(saved[k] || '') !== String(draft[k] || '')) ||
        String(saved.yearsInService == null ? '' : saved.yearsInService) !== String(draft.yearsInService == null ? '' : draft.yearsInService);
    }
    company.h.update({
      kind: 'Company profile', id: draft.companyName || 'New company',
      status: !saved ? 'Not saved' : changed ? 'Unsaved changes' : 'Saved', tone: saved && !changed ? 'pass' : '',
      fields: [['Primary contact', draft.contactName], ['Phone', draft.phone], ['Email', draft.email]]
    });
    const items = [
      ['Required fields', (required.length - missing.length) + ' of ' + required.length, missing.length ? '' : 'pass'],
      ['Missing', missing.length ? String(missing.length) : '0', missing.length ? 'fail' : ''],
      ['Logo', draft.logoData ? 'Added' : 'None'],
      ['Years in service', has(draft.yearsInService) ? String(draft.yearsInService) : '']
    ];
    company.sum.update(items);
    put(company.sideInfo, '<div class="lc-card-title">Profile preview</div>' +
      [['Company', draft.companyName], ['Address', draft.address], ['Phone', draft.phone], ['Email', draft.email], ['Primary contact', draft.contactName]]
        .map(r => '<div class="lc-side-kv"><span>' + esc(r[0]) + '</span><strong>' + esc(show(r[1])) + '</strong></div>').join('') +
      '<div class="lc-side-kv"><span>Required fields</span><strong>' + esc((required.length - missing.length) + ' of ' + required.length) + '</strong></div>' +
      (missing.length ? '<div class="lc-side-kv"><span>Still needed</span><strong>' + esc(missing.join(', ')) + '</strong></div>' : ''));
  }

  function updateDirectory() {
    if (!isOpen('supplierProfileSheet')) return;
    const inner = $('supplierProfileSheet').querySelector(':scope > .mix-sheet-inner');
    if (!inner || inner._lcDone) return;
    inner._lcDone = true;
    const title = inner.querySelector('.mix-detail-title');
    const block = inner.querySelector('.mix-company-read');
    const rows = block ? rowMap(block) : {};
    const h = header(inner, 'directory');
    hide(title);
    h.update({ kind: 'Supplier company', id: title ? title.textContent.trim() : '', status: rows.Company ? 'Profile on file' : 'Profile needed',
      tone: rows.Company ? 'pass' : '', fields: [['Primary contact', rows['Primary contact']], ['Phone', rows.Phone], ['Email', rows.Email]] });
    const sum = summary('Company summary');
    sum.update([['Primary contact', rows['Primary contact']], ['Years in service', rows['Years in service']], ['Logo', block && block.querySelector('img') ? 'Added' : 'None']]);
    h.after(sum);
    if (block) {
      add(block, 'lc-company-read', 'lc-card');
      const grid = make('div', 'lc-detail-grid');
      const entries = [...block.querySelectorAll(':scope > .mix-detail-row')];
      entries.forEach(e => grid.appendChild(e));
      block.appendChild(grid);
    }
    const name = title ? title.textContent.trim() : '';
    document.querySelectorAll('#supplierProfileList .mix-row').forEach(r => {
      const n = r.querySelector('.mix-row-name');
      toggle(r, 'selected', !!n && n.textContent.trim() === name);
    });
  }

  // ── E-Ticketing ───────────────────────────────────────────────
  const CT = () => window.LabTrakConcreteTicket || null;
  function ticketApi() { return window.LabTrakTickets || null; }

  function quantityItems(t) {
    const c = CT();
    if (!c || !t) return [];
    const q = c.qtyValue(t);
    const u = c.qtyUnit(t);
    const r = c.reconcileQty(t);
    const clean = n => has(n) ? String(Math.round(Number(n) * 100) / 100) : '';
    return [
      ['Ticket quantity', has(q) ? q + ' ' + u : ''],
      ['Delivered', has(q) || has(t.delivered_qty) ? clean(r.delivered) + ' ' + u : ''],
      ['Waste', clean(r.waste) + ' ' + u],
      ['Accepted quantity', has(q) || has(t.delivered_qty) ? clean(r.accepted) + ' ' + u : '']
    ];
  }

  function updateLoads() {
    const root = $('ltLoadsRoot');
    if (!root) return;
    const list = $('ltLoadList');
    if (!list || !root.contains(list)) return;
    let ui = root._lcUi;
    if (!ui || !root.contains(ui.side)) {
      const side = make('aside');
      const main = make('div');
      const oldHead = root.querySelector(':scope > .mix-phone-head');
      const stack = root.querySelector(':scope > .lt-stack');
      const queue = $('ltQueueBanner');
      [oldHead, stack, list].forEach(n => n && side.appendChild(n));
      const pkg = $('ltPackagePanel'), missing = $('ltMissingPanel'), detail = $('ltLoadDetail');
      const h = header(main, null);
      const empty = make('div', 'lc-empty lc-standalone-empty');
      empty.innerHTML = '<div class="concrete-detail-empty-title">Choose a ticket</div><p>Open a load from the list to record delivery details or make a decision.</p>';
      main.append(empty);
      [queue, pkg, missing, detail].forEach(n => n && main.appendChild(n));
      const s = split(root, side, main);
      add(s, 'lc-ticket-split');
      // A new render replaces the previous sidebar; register the new one.
      if (drawers.tickets && drawers.tickets.side !== side) delete drawers.tickets;
      register('tickets', side, 'Tickets', () => list.querySelectorAll('.lt-ticket-card').length);
      const b = drawerButton('tickets');
      h.appendChild(b);
      ui = root._lcUi = { side, main, h, empty, s };
      add($('ltLoadSearch'), 'lc-search');
    }
    const detail = $('ltLoadDetail');
    const receive = detail && detail.querySelector('.lt-receive');
    const panel = ['ltPackagePanel', 'ltMissingPanel'].some(id => $(id) && !$(id).hidden);
    toggle(ui.s, 'lc-has-record', !!receive || panel);
    toggle(ui.empty, 'lc-hidden', !!receive || panel);
    toggle(ui.h, 'lc-hidden', !!receive);

    const cards = [...list.querySelectorAll('.lt-ticket-card')];
    ui.h.update({ kind: 'E-Ticketing', id: cards.length + (cards.length === 1 ? ' load' : ' loads'), status: panel ? 'Ticket tools' : 'No ticket open', fields: [] });

    const api = ticketApi();
    const current = api && typeof api.layoutTicketInfo === 'function' ? api.layoutTicketInfo() : null;
    cards.forEach(c => toggle(c, 'selected', !!receive && !!current && c.getAttribute('data-ticket-id') === String(current.id)));
    if (drawers.tickets) {
      const d = drawers.tickets;
      d.returnAction = receive ? () => { detail.innerHTML = ''; schedule(); } : null;
      if (d.back.hidden !== !receive) d.back.hidden = !receive;
    }
    if (!receive) return;

    let rui = receive._lcUi;
    if (!rui) {
      const title = receive.querySelector(':scope > .mix-phone-title');
      const meta = receive.querySelector(':scope > .lt-ticket-meta');
      const h = header(receive, 'tickets');
      hide(title); hide(meta);
      add(receive, 'lc-receive');
      const children = [...receive.children];
      const flags = [$('ltFlagPreview'), ...children.filter(n => n.classList.contains('lt-flag'))].filter(Boolean);
      const sum = summary('Load summary');
      h.after(sum);

      const take = (from, to) => {
        const all = [...receive.children];
        const i = all.indexOf(from), j = all.indexOf(to);
        return i >= 0 && j >= i ? all.slice(i, j + 1) : [from].filter(Boolean);
      };
      const jobNodes = take(group('lt_contract'), group('lt_pour_location'));
      const timeNodes = take(group('lt_arrival'), group('lt_truck_marked'));
      const payTitle = children.find(n => n.classList.contains('manual-section-title'));
      const payGrids = [0, 1, 2].map(i => { const g = group('lt_pi_no_' + i); return g ? g.parentElement : null; }).filter(Boolean);
      const qtyNodes = [group('lt_waste'), group('lt_delivered')];
      const testNodes = ['lt_water', 'lt_slump', 'lt_air', 'lt_conc_temp', 'lt_amb_temp', 'lt_gps'].map(group).filter(Boolean);
      const save = $('ltSaveReceipt');
      const saveRow = save ? save.parentElement : null;
      const checkNodes = [...flags];

      const wrapGrid = (titleText, nodes) => {
        const sec = section(receive, titleText, []);
        const g = make('div', 'lc-fields');
        nodes.filter(Boolean).forEach(n => g.appendChild(n));
        sec.appendChild(g);
        return { sec, g };
      };
      const checks = section(receive, 'Ticket checks', checkNodes);
      wrapGrid('Contract and pour', jobNodes);
      wrapGrid('Delivery', timeNodes);
      const q = wrapGrid('Quantities', qtyNodes);
      const qres = result('Quantity reconciliation');
      beside(q.g, qres);
      section(receive, 'Pay items (up to 3)', payGrids);
      payGrids.forEach(g => add(g, 'lc-fields'));
      hide(payTitle);
      const tests = wrapGrid('Tests and location', testNodes);
      const gps = $('ltGpsBtn');
      if (gps) {
        add(gps, 'lc-gps');
        tests.sec.appendChild(gps);
      }
      const decisionRow = receive.querySelector('#ltReject, #ltCast, #ltReissue, #ltAccept');
      const decisionNodes = [group('lt_note'), group('lt_reason'), decisionRow ? decisionRow.closest('.btn-row') : null];
      section(receive, 'Decision', decisionNodes);
      const ordered = ['Ticket checks', 'Contract and pour', 'Delivery', 'Quantities', 'Pay items (up to 3)', 'Tests and location', 'Decision'];
      ordered.forEach(name => {
        const card = [...receive.children].find(n => n.classList.contains('lc-card') && n.querySelector('.lc-card-title') && n.querySelector('.lc-card-title').textContent === name);
        if (card) receive.appendChild(card);
      });
      if (saveRow) {
        receive.appendChild(saveRow);
        saveBar(saveRow);
      }
      add(flags[0], 'lc-flags');
      rui = receive._lcUi = { h, sum, qres, checks };
    }
    rui.checks && toggle(rui.checks, 'lc-hidden', !$('ltFlagPreview').children.length && !rui.checks.querySelector('.lt-flag:not(#ltFlagPreview)'));
    const c = CT();
    const base = current || {};
    const t = Object.assign({}, base, {
      contract: val('lt_contract'),
      delivered_qty: val('lt_delivered'),
      waste_qty: val('lt_waste')
    });
    const labels = { draft: 'Draft', blocked: 'Blocked', issued: 'Issued', received: 'Received', accepted: 'Accepted', rejected: 'Rejected', void: 'Void' };
    rui.h.update({
      kind: 'E-ticket', id: base.ticket_no || (receive.querySelector('.mix-phone-title') || {}).textContent || '',
      status: labels[base.status] || base.status || '',
      tone: base.status === 'accepted' ? 'pass' : (base.status === 'rejected' || base.status === 'blocked') ? 'fail' : '',
      fields: [
        ['Contract', val('lt_contract')],
        ['Truck', base.truck_no],
        ['Material', base.material_kind === 'asphalt' ? 'Hot Mix' : 'Concrete'],
        ['Date', date(base.ticket_date)]
      ]
    });
    if (!c && !current) {
      const qty = [];
      rui.sum.update(qty);
      rui.qres.update(qty);
    } else {
      const q = quantityItems(t);
      rui.qres.update(q);
      const flagCount = $('ltFlagPreview') ? $('ltFlagPreview').children.length : 0;
      rui.sum.update([q[0], q[3], ['Slump', unit(val('lt_slump'), 'in')], ['Checks flagged', String(flagCount), flagCount ? 'fail' : '']]
        .filter((x, i) => i !== 2 || c && c.isConcreteKind(t)));
    }
  }

  function updateSupplierTickets() {
    const root = $('ltTicketsRoot');
    const list = $('ltTicketList');
    if (!root || !list || !root.contains(list)) return;
    let ui = root._lcUi;
    const form = $('ltDigitalForm');
    if (!ui || !root.contains(ui.side)) {
      const side = make('aside');
      const main = make('div');
      const old = root.querySelector(':scope > .mix-phone-head');
      const fallback = root.querySelector(':scope > .lt-fallback');
      const issue = $('ltIssueDigitalBtn');
      const issueRow = issue && issue.parentElement;
      const queue = $('ltQueueBanner');
      side.appendChild(make('div', 'mix-phone-title', 'Issued tickets'));
      side.appendChild(list);
      const s = split(root, side, main);
      if (drawers.supplierTickets && drawers.supplierTickets.side !== side) delete drawers.supplierTickets;
      register('supplierTickets', side, 'Issued tickets', () => list.querySelectorAll('.lt-ticket-card').length);
      const h = header(main, 'supplierTickets');
      const sum = summary('Ticket summary');
      main.append(sum);
      add(old, 'lc-intro');
      [old, queue, form, fallback, issueRow].forEach(n => n && main.appendChild(n));
      saveBar(issueRow);
      add(fallback, 'lc-card');
      ui = root._lcUi = { side, main, h, sum, s };
    }
    const api = ticketApi();
    const c = CT();
    if (!api || !c || !api.readDigitalForm || !form) return;
    // Read only the displayed values; the existing reader returns a separate object.
    const read = key => {
      const e = form.querySelector('[data-lt-df="' + key + '"]');
      return e ? (e.type === 'checkbox' ? e.checked : String(e.value || '').trim()) : '';
    };
    const t = api.readDigitalForm();
    const missing = c.missingRequiredFields(t) || [];
    ui.h.update({
      kind: 'New e-ticket', id: read('ticket_no') || 'Untitled', status: 'Not issued',
      fields: [['Contract', read('contract')], ['Truck', read('truck_no')], ['Plant', read('plant')], ['Date', date(read('ticket_date'))]]
    });
    const q = c.qtyValue(t);
    const items = [
      ['Quantity', has(q) ? q + ' ' + c.qtyUnit(t) : ''],
      ['Required data missing', String(missing.length), missing.length ? 'fail' : 'pass'],
      ['Daily running total', read('daily_running_total')],
      ['Load', read('load_no')]
    ];
    ui.sum.update(items);
    // Put a result card beside the quantity section without changing its inputs.
    let qtySec = null;
    for (const key of ['quantity_cy', 'net_wt']) {
      const e = form.querySelector('[data-lt-df="' + key + '"]');
      if (e) { qtySec = e.closest('.lt-digital-sec'); break; }
    }
    if (qtySec) {
      if (!qtySec._lcResult) {
        const g = qtySec.querySelector(':scope > .form-grid');
        if (g) {
          const res = result('Load quantity');
          beside(g, res);
          qtySec._lcResult = res;
        }
      }
      if (qtySec._lcResult) qtySec._lcResult.update([items[0], items[1]]);
    }
  }

  // ── Scheduling ────────────────────────────────────────────────
  let timer = null;
  let observer = null;
  let started = false;
  const views = () => [$('concrete-view'), $('etickets-view')].filter(Boolean);
  function schedule() {
    if (timer || !started) return;
    timer = setTimeout(run, 30);
  }
  function active(id) {
    const e = $(id);
    return !!e && e.style.display !== 'none';
  }
  function safe(name, fn) {
    try { fn(); } catch (e) { console.error('Concrete layout (' + name + '):', e); }
  }
  function run() {
    timer = null;
    if (observer) observer.disconnect();
    try {
      const cv = $('concrete-view'), ev = $('etickets-view');
      if (cv && cv.classList.contains('active')) {
        if (active('csub-intake')) safe('intake', updateIntake);
        if (active('csub-log')) safe('log', updateLog);
        if (active('csub-break')) safe('breaks', updateBreak);
        if (active('csub-report')) safe('reports', updateReport);
        if (active('csub-mixes')) { safe('mix form', updateMixForm); safe('mix detail', updateMixDetail); safe('mix selection', updateMixSelection); }
        if (active('csub-approved')) safe('approved', updateApproved);
        if (active('csub-portal')) safe('supplier', updateSupplier);
        if (active('csub-company')) { safe('company', updateCompany); safe('directory', updateDirectory); }
        if (active('csub-tickets')) safe('supplier tickets', updateSupplierTickets);
        safe('approval', updateApproval);
        safe('drawers', updateExisting);
      }
      if (ev && ev.classList.contains('active')) safe('tickets', updateLoads);
      Object.keys(drawers).forEach(k => {
        const d = drawers[k];
        const n = String(d.counter());
        d.buttons = d.buttons.filter(b => b.isConnected);
        d.buttons.forEach(b => { if (b._count.textContent !== n) b._count.textContent = n; });
      });
      if (opened) {
        const d = drawers[opened];
        const view = d && d.side.closest('.view');
        const sub = d && d.side.closest('[id^="csub-"]');
        if (!d || (view && !view.classList.contains('active')) || (sub && sub.style.display === 'none')) closeDrawer(false);
      }
    } finally {
      observe();
    }
  }
  function observe() {
    if (!observer) return;
    views().forEach(v => observer.observe(v, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] }));
  }

  function start() {
    if (started || !$('concrete-view')) return;
    backdrop.addEventListener('click', () => closeDrawer(true));
    document.body.appendChild(backdrop);
    safe('split', initExisting);
    safe('intake init', initIntake);
    safe('break init', initBreak);
    safe('mix init', initMixForm);
    safe('approved init', initApproved);
    safe('company init', initCompany);

    $('csub-intake').addEventListener('click', ev => {
      const b = ev.target.closest('[data-lc-set]');
      if (!b) return;
      const id = b.getAttribute('data-lc-set');
      switchConcreteTab('log');
      openConcreteSet(id);
    });
    document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && opened) closeDrawer(true); });
    window.addEventListener('resize', positionDrawer);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', positionDrawer);
    window.matchMedia('(max-width: 1000px)').addEventListener('change', () => closeDrawer(false));
    started = true;
    observer = new MutationObserver(records => {
      // Report sheets are rendered asynchronously; ignore changes inside printed report content
      // unless the report view needs its outer summary.
      if (records.length) schedule();
    });
    views().forEach(v => {
      add(v, 'lc-view');
      ['input', 'change'].forEach(type => v.addEventListener(type, schedule));
      v.addEventListener('click', schedule);
    });
    // Open the matching drawer when Guided Mode highlights a control inside it.
    document.addEventListener('focusin', ev => {
      if (!window.matchMedia('(max-width: 1000px)').matches) return;
      const side = ev.target.closest && ev.target.closest('.lc-side');
      if (!side) return;
      const key = side._lcKey;
      if (key && opened !== key && getComputedStyle(side).display === 'none') openDrawer(key);
    });
    run();
  }

  // Guided Mode can call this to reveal a target that lives in a closed phone drawer.
  window.labtrakConcreteLayoutReveal = function (target) {
    if (!target || !target.closest || !window.matchMedia('(max-width: 1000px)').matches) return;
    const side = target.closest('.lc-side');
    if (side && side._lcKey && opened !== side._lcKey) {
      const s = side.closest('.lc-existing, .lc-ticket-split');
      if (s && !s.classList.contains('lc-has-record')) return;
      openDrawer(side._lcKey);
    }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
