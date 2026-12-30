/* Screen layout for Field Control, Proctors and Core Drill.
 * Rearranges existing controls and mirrors results produced by the existing calculations.
 * No data is written here. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const phone = window.matchMedia('(max-width: 760px)');
  const drawers = {};
  const headers = [];
  const saves = [];
  let backdrop = null;
  let opened = null;
  let opener = null;

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function own(tag, cls, text) {
    const n = el(tag, cls, text);
    n.setAttribute('data-lf-own', '');
    return n;
  }
  function show(n, yes) {
    if (!n) return;
    const v = !yes;
    if (n.hidden !== v) n.hidden = v;
  }
  function text(n, value) {
    const s = value == null || value === '' ? '—' : String(value);
    if (n.textContent !== s) n.textContent = s;
  }
  function hidden(n) { return !n || n.hidden || n.style.display === 'none'; }
  function active(id) { const n = $(id); return !!n && n.classList.contains('active'); }
  function val(id) {
    const n = $(id);
    if (!n) return '';
    if (n.tagName === 'SELECT') {
      const o = n.options[n.selectedIndex];
      return n.value && o ? o.textContent.trim() : '';
    }
    return (n.value || '').trim();
  }
  function out(id) {
    const n = $(id);
    if (!n) return '';
    const s = ('value' in n && /^(INPUT|SELECT|TEXTAREA)$/.test(n.tagName) ? n.value : n.textContent) || '';
    return s.trim();
  }
  function present(id) {
    const s = out(id);
    return !!s && s !== '—' && s !== '-';
  }
  function unit(id, suffix) {
    return present(id) ? out(id) + (suffix || '') : '—';
  }
  function fmtDate(v) {
    if (!v) return '';
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    return m ? m[2] + '/' + m[3] + '/' + m[1] : v;
  }
  function parse(v) {
    if (!v) return null;
    if (typeof v === 'object') return v;
    try { return JSON.parse(v); } catch (e) { return null; }
  }
  function visiblePath(n) {
    if (!n) return false;
    for (let e = n; e && e.nodeType === 1; e = e.parentElement) {
      if (e.hidden || e.style.display === 'none') {
        // Stacked field sections override the original tab visibility on screen.
        if (/^fcsub-(dmf68c|lb68|sample)$/.test(e.id) && e.hasAttribute('data-lf-shown')) continue;
        return false;
      }
    }
    return true;
  }

  function closeDrawers(restore) {
    Object.keys(drawers).forEach(k => {
      const d = drawers[k];
      d.node.classList.remove('lf-open');
      document.querySelectorAll('[data-lf-drawer="' + k + '"]').forEach(b => b.setAttribute('aria-expanded', 'false'));
    });
    if (backdrop) {
      const was = opened;
      backdrop.hidden = true;
      opened = null;
      if (restore && was && opener && opener.isConnected) opener.focus({ preventScroll: true });
    }
    opened = null;
  }
  function registerDrawer(key, node, label, count, root) {
    if (!node.id) node.id = 'lf-list-' + key;
    node.classList.add('lf-drawer');
    const close = own('div', 'lf-drawer-close');
    close.appendChild(el('strong', '', label));
    const b = el('button', 'lf-btn', 'Close');
    b.type = 'button';
    b.setAttribute('aria-label', 'Close ' + label);
    b.addEventListener('click', () => closeDrawers(true));
    close.appendChild(b);
    node.prepend(close);
    node.tabIndex = -1;
    drawers[key] = { node, label, count, root, labels: [] };
    node.addEventListener('click', e => {
      if (!phone.matches) return;
      const b = e.target.closest('button, [role="button"]');
      if (!b) return;
      const action = b.getAttribute('onclick') || '';
      if (b.matches('.fc-proctor-item, .fc-labonly-proj, .lf-family-item') || /fcResumeSessionById|fcEditCore/.test(action)) {
        closeDrawers(false);
      }
    });
  }
  function drawerButton(key) {
    const d = drawers[key];
    const b = own('button', 'lf-btn lf-list-btn');
    b.type = 'button';
    b.dataset.lfDrawer = key;
    b.setAttribute('aria-controls', d.node.id);
    b.setAttribute('aria-expanded', 'false');
    const label = el('span', '', d.label);
    const count = el('span', 'lf-count', '0');
    b.appendChild(label);
    b.appendChild(count);
    d.labels.push({ label, count, button: b });
    b.addEventListener('click', () => {
      closeDrawers(false);
      refresh();
      opened = key;
      opener = b;
      d.node.classList.add('lf-open');
      b.setAttribute('aria-expanded', 'true');
      d.node.closest('.fc-theme').appendChild(backdrop);
      backdrop.hidden = false;
      d.node.focus({ preventScroll: true });
    });
    return b;
  }

  /* Header definition: key, status and metadata are read-only mirrors. */
  function header(name, keyLabel, keyFn, statusFn, fields, drawerKey) {
    const h = own('div', 'lf-header');
    h.id = 'lf-header-' + name;
    const info = el('div', 'lf-info');
    function block(label, cls) {
      const b = el('div', 'lf-block' + (cls ? ' ' + cls : ''));
      b.appendChild(el('div', 'lf-label', label));
      const v = el('div', 'lf-value', '—');
      b.appendChild(v);
      info.appendChild(b);
      return v;
    }
    const key = block(keyLabel, 'lf-key');
    const items = fields.map((f, i) => ({ fn: f[1], node: block(f[0], (f[2] || (i >= 3 ? 'lf-extra' : ''))) }));
    const status = el('span', 'lf-status');
    const actions = el('div', 'lf-actions');
    actions.appendChild(status);
    if (drawerKey) actions.appendChild(drawerButton(drawerKey));
    h.appendChild(info);
    h.appendChild(actions);
    headers.push({ h, update() {
      text(key, keyFn());
      text(status, statusFn());
      items.forEach(i => text(i.node, i.fn()));
    } });
    h.lfActions = actions;
    return h;
  }

  function summary(name, title, getter) {
    const s = own('div', 'lf-results');
    s.id = 'lf-results-' + name;
    const t = el('div', 'lf-results-title', title);
    const grid = el('div', 'lf-result-grid');
    s.appendChild(t);
    s.appendChild(grid);
    let signature = null;
    summaries.push({ s, update() {
      const rows = getter();
      const sig = JSON.stringify(rows);
      if (sig === signature) return;
      signature = sig;
      grid.replaceChildren();
      rows.forEach(r => {
        const p = el('div', 'lf-result' + (r[2] ? ' lf-' + r[2] : ''));
        p.appendChild(el('span', 'lf-label', r[0]));
        p.appendChild(el('strong', '', r[1] == null || r[1] === '' ? '—' : String(r[1])));
        grid.appendChild(p);
      });
      s.classList.toggle('lf-results-many', rows.length > 4);
    } });
    return s;
  }
  const summaries = [];

  function pair(nodes, result) {
    const p = el('div', 'lf-pair');
    const input = el('div', 'lf-pair-input');
    nodes[0].before(p);
    nodes.forEach(n => { if (n) input.appendChild(n); });
    p.appendChild(input);
    p.appendChild(result);
    return p;
  }
  function section(nodes, title) {
    const list = nodes.filter(Boolean);
    const s = el('section', 'lf-section');
    list[0].before(s);
    if (title) s.appendChild(own('div', 'lf-section-title', title));
    list.forEach(n => s.appendChild(n));
    return s;
  }
  function between(start, end) {
    const list = [];
    for (let n = start; n && n !== end; n = n.nextElementSibling) list.push(n);
    return list;
  }

  function saveBar(host, selectors) {
    const bar = own('div', 'lf-savebar');
    const entries = [];
    selectors.forEach((sel, index) => {
      const original = typeof sel === 'string' ? document.querySelector(sel) : sel;
      if (!original) return;
      const b = el('button', 'lf-save ' + (index === 0 ? 'lf-save-primary' : 'lf-save-secondary'));
      b.type = 'button';
      b.addEventListener('click', () => {
        if (!original.disabled) original.click();
      });
      original.classList.add('lf-original-save');
      bar.appendChild(b);
      entries.push({ original, b });
    });
    host.appendChild(bar);
    saves.push({ bar, entries });
    return bar;
  }
  function findSave(scope, onclick) {
    return [...document.querySelectorAll(scope + ' button')].find(b => (b.getAttribute('onclick') || '') === onclick);
  }

  function buildShell(container, firstNodes, mainNodes, key) {
    // Place the shell where the first state currently is.
    const shell = el('div', 'lf-shell');
    shell.id = 'lf-shell-' + key;
    const first = mainNodes[0];
    first.before(shell);
    const side = el('aside', 'lf-side');
    const main = el('div', 'lf-main');
    shell.appendChild(side);
    shell.appendChild(main);
    firstNodes.forEach(n => { if (n) side.appendChild(n); });
    mainNodes.forEach(n => { if (n) main.appendChild(n); });
    return { shell, side, main };
  }

  function countChildren(id, selector) {
    const n = $(id);
    if (!n) return 0;
    if (selector) return n.querySelectorAll(selector).length;
    return 0;
  }
  function fieldCount() {
    return countChildren('fc_open_sessions_list', 'button[onclick*="fcResumeSessionById"]');
  }
  function coreActive() { return !hidden($('fcsub-core')); }

  function recordStatus(r) {
    if (!r) return 'Not saved';
    if (r.status === 'closed') return 'Closed';
    if (r.status === 'approved' || r.dist_status === 'approved') return 'Approved';
    if (r._offline || r.status === 'draft') return 'Draft';
    return 'Open';
  }
  function savedResult() {
    const rec = typeof fcGetCachedDensityRecord === 'function' ? fcGetCachedDensityRecord() : null;
    return rec && typeof fcResultFromRecord === 'function' ? fcResultFromRecord(rec) : null;
  }
  function savedRows() {
    const rec = typeof fcGetCachedDensityRecord === 'function' ? fcGetCachedDensityRecord() : null;
    const result = savedResult();
    const nd = rec ? parse(rec.nuclear_data) : null;
    return [
      ['Compaction', result ? result.pct.toFixed(1) + '%' : '—'],
      ['Required', result ? result.required + '%' : (typeof LT_TENANT !== 'undefined' ? LT_TENANT.specs.compactionMinPct + '%' : '—')],
      ['Result', result ? (result.pass ? 'PASS' : 'FAIL') : '—', result ? (result.pass ? 'pass' : 'fail') : ''],
      ['Specimen dry density', nd && nd.R_calc != null ? nd.R_calc + ' pcf' : '—'],
      ['Sign-off', rec ? fcApprovalStateLabel(rec) : '—']
    ];
  }

  function setupField() {
    const view = $('fieldcontrol-view');
    const page = view.querySelector(':scope > .page-wide');
    const start = $('fc_start_state');
    const act = $('fc_active_state');
    const lab = $('fc_labonly_state');

    const guide = $('btnFieldGuidedModule');
    const toolbar = el('div', 'lf-toolbar');
    const head = page.querySelector(':scope > .fc-head');
    head.before(toolbar);
    toolbar.appendChild(head);
    toolbar.appendChild($('fc_status_line'));
    toolbar.appendChild($('fcModuleModeTabs'));
    toolbar.appendChild($('fcProctorsSubTabs'));
    toolbar.appendChild(guide);
    const oldGuide = page.querySelector(':scope > div:empty');
    if (oldGuide && !oldGuide.id) oldGuide.remove();

    const fieldLists = el('div', 'lf-side-group');
    fieldLists.id = 'lf-field-lists';
    const labLists = el('div', 'lf-side-group');
    labLists.id = 'lf-lab-lists';
    const shell = buildShell(page, [fieldLists, labLists], [start, lab, act], 'field');

    fieldLists.appendChild($('fc_open_sessions_card'));
    fieldLists.appendChild($('fc_saved_qr_card'));
    fieldLists.appendChild($('fc_density_records'));

    const labProjectList = $('fc_labonly_project_list');
    const labProjectStep = labProjectList.previousElementSibling;
    const projCard = el('div', 'card lf-list-card');
    labProjectStep.textContent = 'Projects';
    projCard.appendChild(labProjectStep);
    projCard.appendChild(labProjectList);
    labLists.appendChild(projCard);

    registerDrawer('field', shell.side, 'Open tests', fieldCount, view);

    // Start screen
    const startCard = $('fc_start_btns').closest('.card');
    startCard.classList.add('lf-group-card');
    const startHeader = header('start', 'Test No.', () => val('fc_s_testno'), () => 'New test', [
      ['Contract', () => val('fc_s_contract')],
      ['Location', () => val('fc_s_location')],
      ['Material', () => val('fc_s_material')],
      ['Technician', () => val('fc_s_tech')],
      ['Date', () => fmtDate(val('fc_s_date'))]
    ], 'field');
    start.prepend(startHeader);

    const category = $('fc_start_category_block');
    const g1 = $('fc_start_btns');
    const typeTitle = g1.previousElementSibling;
    section([typeTitle, g1, $('fc_intent_last_hint')]);
    const catKids = [...category.children];
    const split = catKids.findIndex((n, i) => i > 0 && n.classList.contains('fc-eyebrow'));
    if (split > 0) {
      section(catKids.slice(0, split));
      section(catKids.slice(split));
    }
    const startInfo = el('div', 'lf-start-info');
    [$('fc_tracker_chip'), $('fc_offline_empty')].forEach(n => {
      if (n === $('fc_tracker_chip')) n.before(startInfo);
      startInfo.appendChild(n);
    });

    // Lab-only sample
    const labPanel = lab.querySelector('.fc-labonly-panel');
    labPanel.classList.add('lf-group-card');
    const labOriginalHead = labPanel.firstElementChild;
    const labHeader = header('labonly', 'Lab sample', () => {
      const p = typeof _fcLabonlyProject !== 'undefined' ? _fcLabonlyProject : null;
      return p ? (p.contract || 'Project') : 'New';
    }, () => !hidden($('fc_labonly_saved')) ? 'Saved' : 'Not saved', [
      ['Purpose', () => $('fc_labonly_purpose_row').querySelector('.is-on')?.textContent.trim()],
      ['Source', () => val('fc_labonly_source')],
      ['Material', () => typeof fcLabonlyCurrentMaterial === 'function' ? valMaterial() : ''],
      ['Technician', () => val('fc_labonly_tech')],
      ['Date', () => fmtDate(val('fc_labonly_date'))]
    ], 'field');
    function valMaterial() { return fcLabonlyCurrentMaterial(); }
    labPanel.prepend(labHeader);
    labHeader.lfActions.appendChild(labOriginalHead.querySelector('button'));
    labOriginalHead.classList.add('lf-hide');

    const form = $('fc_labonly_form');
    const steps = [...form.children].filter(n => n.classList.contains('fc-labonly-step'));
    steps.forEach((step, i) => {
      const end = steps[i + 1] || form.querySelector(':scope > .btn-row');
      const nodes = between(step, end);
      if (nodes.length) section(nodes);
    });
    // Project summary remains part of the form even if its original step moved to the sidebar.
    const projectLine = $('fc_labonly_project_line');
    if (projectLine.parentElement === form) {
      const sec = section([projectLine]);
      sec.classList.add('lf-line-section');
    }
    const materialLine = own('div', 'lf-section');
    materialLine.appendChild(summary('labonly', 'Sample details', () => [
      ['Category', typeof fcLabonlyCurrentCategory === 'function' ? (fcLabonlyCurrentCategory() === 'aggregate' ? 'Aggregate' : 'Soil') : '—'],
      ['Material', fcLabonlyCurrentMaterial()],
      ['Where', val('fc_labonly_where_text') || (typeof _fcLabonlyWhereKind !== 'undefined' ? _fcLabonlyWhereKind : '')],
      ['Source', val('fc_labonly_source')]
    ]));
    const materialStep = steps.find(n => /material/i.test(n.textContent));
    if (materialStep && materialStep.parentElement && materialStep.parentElement.parentElement === form) {
      materialStep.parentElement.before(materialLine);
      // Keep the summary from becoming part of the selected source workflow.
    } else {
      form.querySelector(':scope > .btn-row').before(materialLine);
    }
    saveBar(lab, [$('fc_labonly_save')]);

    // Active test: keep every applicable section visible.
    const banner = $('fc_session_banner');
    act.prepend(banner);
    banner.classList.add('lf-active-header');
    const bannerLeft = banner.firstElementChild;
    const bannerStatus = own('span', 'lf-status', 'Active test');
    bannerStatus.id = 'lf-active-status';
    bannerLeft.appendChild(bannerStatus);
    banner.querySelector(':scope > div:last-child').prepend(drawerButton('field'));
    const meta = $('fc_session_meta');
    meta.classList.add('lf-active-meta');

    // Move the existing result strip into the stacked content; show a compact summary up front.
    const activeResults = summary('active', 'Test results', savedRows);
    $('fc_result_strip').after(activeResults);

    const tabs = act.querySelector('[data-guide="fc-tabs"]');
    if (tabs) tabs.removeAttribute('data-guide');
    $('fcsub-lb68').querySelector('.card').setAttribute('data-guide', 'fc-tabs');

    const nucCard = $('fcsub-dmf68c').querySelector('.card');
    nucCard.appendChild(summary('active-nuclear', 'Nuclear shot', () => {
      const rec = fcGetCachedDensityRecord();
      const nd = rec ? parse(rec.nuclear_data) : null;
      return [
        ['Status', rec && fcHasNuclearData(rec) ? 'Saved' : 'Pending', rec && fcHasNuclearData(rec) ? 'pass' : ''],
        ['Station', nd && nd.station],
        ['Density #', nd && nd.density_no]
      ];
    }));
    const lbCard = $('fcsub-lb68').querySelector('.card');
    const lbResults = summary('active-lb68', 'LB-68 results', () => {
      const rec = fcGetCachedDensityRecord();
      const r = savedResult();
      return [
        ['Status', rec && fcHasDensityData(rec) ? 'Saved' : 'Pending', rec && fcHasDensityData(rec) ? 'pass' : ''],
        ['Compaction', r ? r.pct.toFixed(1) + '%' : '—'],
        ['Result', r ? (r.pass ? 'PASS' : 'FAIL') : '—', r ? (r.pass ? 'pass' : 'fail') : '']
      ];
    });
    lbCard.appendChild(lbResults);

    const sample = $('fcsub-sample');
    sample.classList.add('lf-sample');
    sample.prepend(own('div', 'lf-section-title lf-sample-title', 'Lab bag'));
    const sampleSummary = summary('active-sample', 'Sample details', () => {
      const agg = $('f_test_category').value === 'aggregate';
      const linked = fcGetCachedLinkedSample();
      return [
        ['Status', linked && fcHasLabSampleSubmitted(linked) ? 'Submitted' : 'Pending'],
        ['Category', agg ? 'Aggregate' : 'Soil'],
        ['Contract', val(agg ? 'a_contract' : 'f_contract')],
        ['Material', val(agg ? 'a_material' : 'f_material_type')]
      ];
    });
    $('fc_sample_form').prepend(sampleSummary);
    saveBar(act, [act.querySelector('[data-guide="fc-lab-submit"]')]);
  }

  function setupOverlays() {
    // Density and nuclear worksheets share a read-only list of the tests already loaded.
    ['nuclear', 'density'].forEach(kind => {
      const overlay = $(kind + 'Overlay');
      const panel = overlay.querySelector(':scope > .edit-panel');
      const contentHost = kind === 'nuclear' ? panel.querySelector('.fc-nuc-main') : panel;
      const h2 = contentHost.querySelector(':scope > h2');
      const desc = h2.nextElementSibling;

      const side = own('aside', 'lf-side lf-overlay-side');
      side.removeAttribute('data-lf-own');
      side.id = 'lf-list-' + kind;
      const card = el('div', 'card lf-list-card');
      card.appendChild(el('div', 'lf-section-title', 'Field tests'));
      const list = own('div', 'lf-overlay-list');
      card.appendChild(list);
      side.appendChild(card);
      registerDrawer(kind, side, 'Field tests', () => overlayRows().length, overlay);

      const shell = el('div', 'lf-shell lf-overlay-shell');
      const main = el('div', 'lf-main');
      const existing = [...panel.childNodes];
      shell.appendChild(side);
      shell.appendChild(main);
      existing.forEach(n => main.appendChild(n));
      panel.appendChild(shell);

      const record = () => kind === 'nuclear' ? currentNuclearSample : currentDensitySample;
      const h = kind === 'nuclear'
        ? header('nuclear', 'Test No.', () => out('nuc_testno'), () => {
            const r = record(); return r && r.nuclear_data ? 'Saved' : recordStatus(r);
          }, [
            ['Contract', () => val('nuc_contract')],
            ['Material', () => val('nuc_material')],
            ['Station', () => val('nuc_station')],
            ['Density #', () => val('nuc_density_no')],
            ['Date', () => fmtDate(val('nuc_date'))]
          ], kind)
        : header('density', 'Test No.', () => out('den_testno'), () => {
            const r = record(); return r && r.density_data ? 'Saved' : recordStatus(r);
          }, [
            ['F.A. Project', () => val('den_fa_project')],
            ['Material', () => val('den_material_type')],
            ['Method', () => val('den_method')],
            ['Tested by', () => val('den_tested_by')],
            ['Date', () => fmtDate(val('den_date_tested'))]
          ], kind);

      // Keep original heading nodes because tenant/form configuration updates them.
      const titleWrap = el('div', 'lf-overlay-title');
      titleWrap.appendChild(h2);
      titleWrap.appendChild(desc);
      h.prepend(titleWrap);
      h.classList.add('lf-overlay-header');
      main.prepend(h);

      const qr = own('span', 'lf-qr');
      h.lfActions.prepend(qr);
      let qrKey = null;
      overlayLists.push({ kind, overlay, side, list, update() {
        const rows = overlayRows();
        const r = record();
        const sig = JSON.stringify([rows.map(x => [x.id, x.test_no, x.contract, x.location]), r && r.id]);
        if (list.dataset.sig !== sig) {
          list.dataset.sig = sig;
          list.replaceChildren();
          rows.forEach(x => {
            const item = el('div', 'lf-overlay-item' + (r && (r.id === x.id || r.sample_id === x.id || x.sample_id === r.id) ? ' active' : ''));
            item.appendChild(el('strong', '', String(x.test_no || '—')));
            item.appendChild(el('span', '', [x.contract, x.location].filter(Boolean).join(' · ') || '—'));
            list.appendChild(item);
          });
          if (!rows.length) list.appendChild(el('div', 'hub-empty', 'No field tests loaded.'));
          // Do not leave an empty column on desktop.
        }
        overlay.classList.toggle('lf-no-list', rows.length === 0);
        const sample = qrSample(r);
        const key = sample ? String(sample.id) + ':' + String(sample.test_no || '') : '';
        if (key !== qrKey) {
          qrKey = key;
          qr.innerHTML = sample && typeof labtrakReprintQrButton === 'function' ? labtrakReprintQrButton(sample) : '';
        }
      } });
    });

    // LB-68
    const denMain = $('densityOverlay').querySelector('.lf-main');
    const denGrid = denMain.querySelector(':scope > .fc-form-grid');
    section([denGrid], 'Test details');
    const denTableWrap = $('denTable').closest('.tbl-wrap');
    const denLabel = denTableWrap.previousElementSibling;
    const denNote = denTableWrap.nextElementSibling;
    const denSec = section([denLabel, denTableWrap, denNote && denNote.tagName === 'P' ? denNote : null]);
    const denResults = summary('density', 'LB-68 results', () => {
      const rows = [];
      for (let i = 0; i < 5; i++) {
        if (present('dr_pct_comp_' + i)) {
          const p = $('dr_pass_' + i);
          const state = p && p.classList.contains('is-pass') ? 'pass' : p && p.classList.contains('is-fail') ? 'fail' : '';
          rows.push(['Row ' + (i + 1) + (val('dr_location_' + i) ? ' · ' + val('dr_location_' + i) : ''), out('dr_pct_comp_' + i) + '% ' + (state === 'pass' ? 'PASS' : state === 'fail' ? 'FAIL' : ''), state]);
        }
      }
      return rows.length ? rows : [['Compaction', '—'], ['Result', '—']];
    });
    denMain.querySelector('.lf-header').after(denResults);
    const below = summary('density-rows', 'Calculated compaction', densityDetailRows);
    denSec.appendChild(below);

    $('denTable').querySelectorAll('thead th').forEach((th, i) => {
      densityLabels[i] = th.textContent.replace(/\s+/g, ' ').replace(/([a-z])\/\s*/i, '$1/ ').trim();
    });
    // Original headings use <br>; preserve a readable separation.
    $('denTable').querySelectorAll('thead th').forEach((th, i) => {
      densityLabels[i] = [...th.childNodes].map(n => n.textContent).join(' ').replace(/\s+/g, ' ').trim();
    });

    const denSave = findSave('#densityOverlay', 'saveDensityAndGenerate()');
    const denCancel = findSave('#densityOverlay', "document.getElementById('densityOverlay').classList.remove('open');scrollActiveViewTop()");
    const db = saveBar(denMain, [denSave, denCancel]);
    db.classList.add('lf-savebar-overlay');
    if (denSave) denSave.parentElement.classList.add('lf-overlay-original-actions');

    // Nuclear
    const nm = $('nuclearOverlay').querySelector('.fc-nuc-main');
    const grids = [...nm.querySelectorAll(':scope > .fc-form-grid')];
    section(grids, 'Test details & location');
    const eyebrows = [...nm.querySelectorAll(':scope > .fc-eyebrow')];
    const groups = eyebrows.map((e, i) => between(e, eyebrows[i + 1] || null));
    const titles = ['Density count (3 readings)', 'One-point Proctor specimen', 'Sample weights & gravel correction', 'Curve lookups & final results'];
    groups.forEach((g, i) => {
      const s = el('section', 'lf-section');
      g[0].before(s);
      s.appendChild(own('div', 'lf-section-title', titles[i] || g[0].textContent));
      g[0].classList.add('lf-hide');
      g.forEach(n => s.appendChild(n));
      if (i === 0) {
        pair(g.slice(1), summary('nuclear-count', 'Density results', () => [
          ['Compaction', unit('nuc_V', '%')],
          ['Dry density', unit('nuc_C', ' pcf')],
          ['Moisture', unit('nuc_K', '%')],
          ['Result', hidden($('fc_v_chip')) ? '—' : out('fc_v_chip'), hidden($('fc_v_chip')) ? '' : (out('fc_v_chip').toUpperCase() === 'PASS' ? 'pass' : 'fail')]
        ]));
      } else if (i === 1) {
        pair(g.slice(1), summary('nuclear-onepoint', 'Specimen results', () => [
          ['Wet density', unit('nuc_Q', ' pcf')],
          ['Dry density', unit('nuc_R', ' pcf')],
          ['Specimen moisture', unit('nuc_K2', '%')]
        ]));
      } else if (i === 2) {
        s.appendChild(summary('nuclear-gravel', 'Correction results', () => [
          ['Sample weight', out('nuc_F')],
          ['Dry weight − ¾″', out('nuc_L')],
          ['+ ¾″ material', unit('nuc_M', '%')]
        ]));
      } else if (i === 3) {
        s.appendChild(summary('nuclear-final', 'Final results', () => [
          ['Compaction', unit('nuc_V', '%')],
          ['Corrected max density', unit('nuc_U', ' pcf')],
          ['Optimum moisture', unit('nuc_T', '%')],
          ['% of optimum', unit('nuc_W', '%')]
        ]));
      }
    });
    const nmain = $('nuclearOverlay').querySelector('.lf-main');
    const ns = saveBar(nmain, [
      findSave('#nuclearOverlay', 'saveNuclearAndGenerate()'),
      findSave('#nuclearOverlay', "document.getElementById('nuclearOverlay').classList.remove('open');scrollActiveViewTop()")
    ]);
    ns.classList.add('lf-savebar-overlay');
    $('nuclearOverlay').querySelector('.fc-nuc-save-bar').classList.add('lf-overlay-original-actions');

    const top = summary('nuclear-top', 'Worksheet results', () => [
      ['Compaction', unit('nuc_V', '%')],
      ['Dry density', unit('nuc_C', ' pcf')],
      ['Moisture', unit('nuc_K', '%')],
      ['Result', hidden($('fc_v_chip')) ? '—' : out('fc_v_chip'), hidden($('fc_v_chip')) ? '' : (out('fc_v_chip').toUpperCase() === 'PASS' ? 'pass' : 'fail')]
    ]);
    top.classList.add('lf-phone-only');
    nmain.querySelector('.lf-header').after(top);
  }

  const overlayLists = [];
  const densityLabels = [];
  function densityDetailRows() {
    const rows = [];
    for (let i = 0; i < 5; i++) {
      if (!present('dr_pct_comp_' + i) && !present('dr_corr_max_' + i)) continue;
      rows.push(['Row ' + (i + 1) + ' · corrected max', unit('dr_corr_max_' + i, ' pcf')]);
      rows.push(['Row ' + (i + 1) + ' · % optimum moisture', unit('dr_pct_opt_moisture_' + i, '%')]);
    }
    return rows.length ? rows : [['Corrected max density', '—'], ['% optimum moisture', '—']];
  }
  function overlayRows() {
    const rows = [];
    const seen = new Set();
    const add = r => {
      if (!r || seen.has(r.id) || r.field_workflow === 'core_drill') return;
      seen.add(r.id);
      rows.push(r);
    };
    if (typeof _fcOpenTestsCache !== 'undefined' && _fcOpenTestsCache) {
      (_fcOpenTestsCache.tests || []).forEach(add);
      (_fcOpenTestsCache.closed || []).forEach(add);
    }
    (window.allFieldTests || []).slice(0, 25).forEach(add);
    return rows.slice(0, 25);
  }
  function qrSample(r) {
    if (!r) return null;
    try {
      if (typeof labtrakQrIsSample === 'function' && labtrakQrIsSample(r)) return r;
      if (typeof fcQrSampleForFieldTest === 'function') {
        const s = fcQrSampleForFieldTest(r);
        if (s && (typeof labtrakQrIsSample !== 'function' || labtrakQrIsSample(s))) return s;
      }
    } catch (e) {}
    return null;
  }

  function setupProctors() {
    const view = $('fieldcontrol-view');
    const pr = $('fc_proctor_state');
    const prLayout = pr.querySelector('.fc-proctor-layout');
    const prEditor = $('fcProctorEditor');
    $('fcProctorList').classList.add('lf-side');
    prLayout.classList.add('lf-shell', 'lf-existing-shell');
    prEditor.classList.add('lf-group-card');
    registerDrawer('proctor', $('fcProctorList'), 'Proctors', () => countChildren('fcProctorList', '.fc-proctor-item'), view);

    const ph = header('proctor', 'Proctor', () => val('pr_name') || 'New proctor', () => out('pr_status_lbl'), [
      ['Contract', () => val('pr_contract')],
      ['Material', () => val('pr_material')],
      ['Curve', () => val('pr_curve_no')],
      ['Technician', () => val('pr_tech')],
      ['Date', () => fmtDate(val('pr_date'))]
    ], 'proctor');
    prEditor.before(ph);
    // The header and editor need to occupy the same column.
    const prMain = el('div', 'lf-main');
    ph.before(prMain);
    prMain.appendChild(ph);
    prMain.appendChild(prEditor);

    const prResults = $('pr_max_dry').closest('.fc-result-strip');
    prResults.classList.add('lf-original-results');
    const prResultSummary = summary('proctor', 'Proctor results', () => [
      ['Max dry density', out('pr_max_dry')],
      ['Optimum moisture', out('pr_opt_moist')],
      ['Status', out('pr_status_lbl')]
    ]);

    ph.after(summary('proctor-top', 'Proctor results', () => [
      ['Max dry density', out('pr_max_dry')],
      ['Optimum moisture', out('pr_opt_moist')],
      ['Status', out('pr_status_lbl')]
    ]));

    const labGrid = prEditor.querySelector('.pr-lab-grid');
    section([labGrid], 'Proctor details');
    const sheet = prEditor.querySelector('.pr-sheet');
    const secs = [...sheet.querySelectorAll(':scope > .pr-sec')];
    secs.forEach(s => s.classList.add('lf-section'));
    const dataSec = $('prDataTable').closest('.pr-sec');
    dataSec.prepend(dataSec.querySelector('.pr-sec-title'));
    dataSec.querySelector('.pr-sec-title').after(prResultSummary);

    const recalc = findSave('#fcProctorEditor', 'fcProctorRecalc()');
    if (recalc) dataSec.appendChild(recalc.parentElement);
    dataSec.appendChild(prResults);
    dataSec.appendChild($('pr_bracket_warn'));
    prEditor.querySelector('.fc-foc-chart-box').classList.add('lf-section');
    prEditor.querySelector(':scope > .card-title').classList.add('lf-hide');
    saveBar(pr, [
      findSave('#fcProctorEditor', 'fcProctorSave(false)'),
      findSave('#fcProctorEditor', 'fcProctorSave(true)')
    ]);

    // One-point
    const opState = $('fc_onepoint_state');
    const op = $('fcOnePointEditor');
    op.classList.add('lf-group-card');
    const opSide = el('aside', 'lf-side card lf-list-card');
    opSide.appendChild(el('div', 'lf-section-title', 'Curve families'));
    const familyList = own('div', 'lf-family-list');
    opSide.appendChild(familyList);
    const opMain = el('div', 'lf-main');
    const opShell = el('div', 'lf-shell');
    opState.appendChild(opShell);
    opShell.appendChild(opSide);
    opShell.appendChild(opMain);
    opMain.appendChild(op);
    registerDrawer('onepoint', opSide, 'Families', () => $('op_family').options.length, view);
    const oh = header('onepoint', 'One-point', () => 'T 272', () => {
      const m = $('opCurveInfo');
      if (!out('opCurveInfo')) return 'Not entered';
      return m && m.classList.contains('is-fail') ? 'No matching curve' : 'Matched';
    }, [
      ['Family', () => val('op_family')],
      ['Method', () => val('op_spec')]
    ], 'onepoint');
    opMain.prepend(oh);

    const opGrid = op.querySelector(':scope > .form-grid');
    const opPair = pair([opGrid], summary('onepoint', 'One-point results', () => {
      const wet = fcOnePointWetDensity();
      const moist = fcProctorNum($('op_moist').value);
      const pick = wet != null && moist != null
        ? fcPickCurveFromOnePoint(wet, moist, $('op_family').value || fcActiveFamilyId('onepoint'))
        : null;
      const ok = pick && pick.fit !== false;
      return [
        ['Wet density', wet != null ? Number(wet).toFixed(1) + ' pcf' : '—'],
        ['Max density', ok ? pick.maxDry + ' pcf' : '—'],
        ['Optimum moisture', ok ? pick.optMoist + '%' : '—'],
        ['Match', ok ? (pick.blended ? 'Between ' + pick.between.length + ' curves' : (pick.curveNo != null && String(pick.curveNo).length < 12 ? 'Curve ' + pick.curveNo : 'Matched')) : '—']
      ];
    }));
    const opNotes = [$('op_provisional_note'), $('op_provisional_note').nextElementSibling];
    const opSec = section([...opNotes, opPair, $('op_result'), $('op_overlay_actions')], 'Readings');
    opSec.classList.add('lf-section');
    section([op.querySelector('.fc-chart2-main'), $('opCurveTable')], 'Curve chart');
    op.querySelector(':scope > .card-title').classList.add('lf-hide');
    let familySig = '';
    updaters.push(() => {
      const select = $('op_family');
      const opts = [...select.options];
      const sig = JSON.stringify([opts.map(o => [o.value, o.textContent]), select.value]);
      if (sig === familySig) return;
      familySig = sig;
      familyList.replaceChildren();
      opts.forEach(o => {
        const b = el('button', 'fc-proctor-item lf-family-item' + (o.value === select.value ? ' active' : ''));
        b.type = 'button';
        b.appendChild(el('strong', '', o.textContent));
        b.addEventListener('click', () => {
          select.value = o.value;
          select.dispatchEvent(new Event('change', { bubbles: true }));
        });
        familyList.appendChild(b);
      });
    });

    // Family of curves
    const foc = $('fc_foc_state');
    const focLayout = foc.querySelector('.fc-proctor-layout');
    const detail = $('fcFocFamilyDetail');
    focLayout.classList.add('lf-shell', 'lf-existing-shell');
    $('fcFocFamilyList').classList.add('lf-side');
    detail.classList.add('lf-group-card');
    registerDrawer('foc', $('fcFocFamilyList'), 'Families', () => countChildren('fcFocFamilyList', '.fc-proctor-item'), view);
    const focMain = el('div', 'lf-main');
    detail.before(focMain);
    const focCurves = () => {
      if (hidden($('fcFocDetailMeta'))) return [];
      return [...$('fcFocCurvesTable').children].filter(n => !n.classList.contains('hub-empty') && /pfc/.test(n.textContent));
    };
    const fh = header('foc', 'Family', () => out('fcFocDetailTitle'), () => {
      if (hidden($('fcFocDetailMeta'))) return 'None selected';
      return $('foc_name').readOnly ? 'Built-in' : 'Editable';
    }, [
      ['Contract', () => hidden($('fcFocDetailMeta')) ? '' : val('foc_contract')],
      ['Material', () => hidden($('fcFocDetailMeta')) ? '' : val('foc_material')]
    ], 'foc');
    focMain.appendChild(fh);
    focMain.appendChild(detail);
    $('fcFocDetailTitle').classList.add('lf-hide');
    const focSummary = summary('foc', 'Family results', () => {
      if (hidden($('fcFocDetailMeta'))) return [['Curves', '0']];
      const lines = [...$('fcFocCurvesTable').children].slice(1).filter(n => n.querySelector('button'));
      return [
        ['Curves', String(lines.length)],
        ['Chart window', out('fcFocChartCaption') || '—', 'wide']
      ];
    });
    $('fcFocDetailMeta').after(focSummary);
    [$('fcFocDetailMeta'), $('fcFocChartWrap'), $('fcFocCurvesTable'), $('fcFocAddRow'), $('fcFocAdminCurves'), $('fcFocEmptyHint')].forEach(n => n.classList.add('lf-section'));
    saveBar(foc, [findSave('#fcFocAdminCurves', 'fcFocSaveAdminCurves()')]);
  }
  const updaters = [];

  function setupCore() {
    const view = $('coredrill-view');
    const page = view.querySelector(':scope > .page-wide');
    const state = $('fc_core_state');
    const toolbar = state.querySelector(':scope > .fc-lib-toolbar');
    toolbar.classList.add('lf-toolbar', 'lf-core-toolbar');
    toolbar.appendChild($('cd_status_line'));

    const start = $('fc_core_start_card');
    const log = $('fcsub-core');
    const track = $('fc_core_track_list').parentElement;
    track.classList.add('card', 'lf-list-card', 'lf-core-track');
    const trackTitle = track.firstElementChild.firstElementChild;
    trackTitle.classList.add('lf-section-title');

    const sessionCard = $('fc_core_session_list').parentElement;
    const startLists = el('div', 'lf-side-group');
    const activeLists = el('div', 'lf-side-group');
    startLists.appendChild($('fc_core_open_card'));
    startLists.appendChild(track);
    activeLists.appendChild(sessionCard);

    const shell = buildShell(state, [startLists, activeLists], [start, log], 'core');
    registerDrawer('core', shell.side, 'Cores', () => coreActive()
      ? Number(out('fc_core_session_count') || 0)
      : coreTrackCount(), view);

    const h = header('core', 'Core #', () => coreActive() ? (out('fc_core_session_label').replace(/^Core #/, '') || val('fc_core_no')) : (val('fc_cd_coreno') || $('fc_cd_coreno').placeholder.replace(/\D.*$/, '') || $('fc_cd_coreno').placeholder),
      () => coreActive() ? (val('fc_core_edit_id') ? 'Editing core' : 'Active session') : 'New session', [
        ['Contract', () => val(coreActive() ? 'fc_core_contract' : 'fc_cd_contract')],
        ['Location', () => coreActive() ? val('fc_core_station') : val('fc_cd_location')],
        ['Layer', () => coreActive() ? val('fc_core_layer') : val('fc_cd_material')],
        ['Technician', () => coreActive() ? ((fcGetCachedHeaderRecord() || {}).sampled_by || '') : val('fc_cd_tech')]
      ], 'core');
    shell.main.prepend(h);

    const startGrid = start.querySelector('.form-grid');
    const startHeaderLabel = startGrid.previousElementSibling;
    section([startHeaderLabel, startGrid]);
    startHeaderLabel.classList.add('lf-hide');
    start.querySelector('.lf-section').prepend(own('div', 'lf-section-title', 'Core # & header'));
    start.classList.add('lf-group-card');

    const logCard = log.querySelector(':scope > .card');
    logCard.classList.add('lf-group-card');
    const logGrid = logCard.querySelector('.form-grid');
    const coreResults = summary('core', 'Core measurements', () => [
      ['Cores this session', out('fc_core_session_count') || '0'],
      ['Thickness', val('fc_core_thickness') ? val('fc_core_thickness') + ' in' : '—'],
      ['Hole depth', val('fc_core_depth') ? val('fc_core_depth') + ' in' : '—'],
      ['GPS', val('fc_core_gps') ? 'Captured' : 'Not captured']
    ]);
    section([pair([logGrid], coreResults)], 'Core log');
    saveBar(log, [findSave('#fcsub-core', 'fcSaveCore()')]);
    saveBar(start, [findSave('#fc_core_start_card', 'startFC_CoreSession()')]);
    // Starting a session is a primary action, but retain its original desktop appearance via CSS.

    updaters.push(() => {
      const on = coreActive();
      show(startLists, !on);
      show(activeLists, on);
      if (on && hidden(sessionCard)) sessionCard.hidden = false;
    });
  }
  function coreTrackCount() {
    const n = $('fc_core_track_list');
    if (!n) return 0;
    return [...n.children].filter(c => c.children.length > 0).length;
  }

  function refreshField() {
    const isLab = !hidden($('fc_labonly_state'));
    show($('lf-field-lists'), !isLab);
    show($('lf-lab-lists'), isLab);
    const d = drawers.field;
    d.label = isLab ? 'Projects' : 'Open tests';
    d.count = isLab ? () => countChildren('fc_labonly_project_list', '.fc-labonly-proj') : fieldCount;
    const closeLabel = d.node.querySelector('.lf-drawer-close strong');
    if (closeLabel && closeLabel.textContent !== d.label) closeLabel.textContent = d.label;

    const proctors = !hidden($('fc_proctors_home'));
    const sub = $('fcProctorsSubTabs');
    sub.classList.toggle('lf-subtabs-off', !proctors);

    ['dmf68c', 'lb68', 'sample'].forEach(t => {
      const tab = $('fctab-' + t);
      const subpanel = $('fcsub-' + t);
      const available = !!tab && tab.style.display !== 'none' && !tab.hidden;
      if (subpanel.hasAttribute('data-lf-shown') !== available) subpanel.toggleAttribute('data-lf-shown', available);
      if (subpanel.hasAttribute('data-lf-hidden') === available) subpanel.toggleAttribute('data-lf-hidden', !available);
    });

    const isActive = !hidden($('fc_active_state'));
    if (isActive) {
      if ($('fcsub-sample').hasAttribute('data-lf-shown')) {
        const tags = $('fcRequestTags');
        if (tags && !tags.dataset.bound && typeof renderFcRequestTags === 'function') renderFcRequestTags();
      }
      const rec = fcGetCachedHeaderRecord();
      const draft = rec && typeof fcRowIsDraft === 'function' && fcRowIsDraft(rec);
      text($('lf-active-status'), draft ? 'Draft on this device' : (rec && rec.status === 'closed' ? 'Closed' : 'Active test'));
      const strip = $('fc_result_strip');
      // The new summary presents the same saved result; keep the original approval detail.
      if (!strip.classList.contains('lf-active-original-strip')) strip.classList.add('lf-active-original-strip');
      const isLabOnly = $('fctab-dmf68c').style.display === 'none' && $('fctab-lb68').style.display === 'none';
      show($('lf-results-active'), !isLabOnly);
      const next = $('fc_next_bar');
      next.classList.toggle('lf-next-redundant', next.dataset.action !== 'new');
    }

    // Keep a readable message when the list is rendered on the left.
    const list = $('fc_open_sessions_list');
    if (list && !list.querySelector('button') && /start a new test above/.test(list.textContent)) {
      const n = list.firstElementChild;
      if (n && !n.children.length) n.textContent = n.textContent.replace('start a new test above', 'start a new test');
    }
  }

  function refresh() {
    if (!$('fieldcontrol-view') || !ready) return;
    const fcOn = active('fieldcontrol-view');
    const cdOn = active('coredrill-view');
    fcOn && refreshField();

    const overlaysOpen = $('nuclearOverlay').classList.contains('open') || $('densityOverlay').classList.contains('open');
    if (!fcOn && !cdOn && !overlaysOpen) return;

    updaters.forEach(fn => safe(fn));
    overlayLists.forEach(o => { if (o.overlay.classList.contains('open')) safe(o.update); });

    headers.forEach(h => {
      const root = h.h.closest('.fc-theme');
      if (root && (root.classList.contains('active') || root.classList.contains('open')) && visiblePath(h.h)) safe(h.update);
    });
    summaries.forEach(s => {
      const root = s.s.closest('.fc-theme');
      if (root && (root.classList.contains('active') || root.classList.contains('open')) && visiblePath(s.s)) safe(s.update);
    });

    Object.keys(drawers).forEach(k => {
      const d = drawers[k];
      const root = d.node.closest('.fc-theme');
      if (!root || !(root.classList.contains('active') || root.classList.contains('open'))) return;
      const c = String(d.count());
      d.labels.forEach(l => {
        if (l.label.textContent !== d.label) l.label.textContent = d.label;
        if (l.count.textContent !== c) l.count.textContent = c;
        l.button.setAttribute('aria-label', d.label + ', ' + c);
      });
    });

    // Mobile LB-68: label each cell so every reading can be entered without a very wide table.
    if ($('densityOverlay').classList.contains('open')) {
      $('denRows').querySelectorAll('tr').forEach(tr => {
        [...tr.children].forEach((td, i) => {
          if (densityLabels[i] && td.dataset.lfLabel !== densityLabels[i]) td.dataset.lfLabel = densityLabels[i];
        });
      });
    }

    saves.forEach(({ bar, entries }) => {
      let any = false;
      entries.forEach(({ original, b }) => {
        const vis = visiblePath(original) && !original.closest('.lf-hide');
        show(b, vis);
        if (b.disabled !== original.disabled) b.disabled = original.disabled;
        const label = original.textContent.replace(/\s+/g, ' ').trim();
        if (b.textContent !== label) b.textContent = label;
        if (vis) any = true;
      });
      show(bar, any);
    });

    if (opened) {
      const d = drawers[opened];
      const root = d.node.closest('.fc-theme');
      if (!phone.matches || !root || !(root.classList.contains('active') || root.classList.contains('open'))) closeDrawers(false);
    }
  }

  const errors = new Set();
  function safe(fn) {
    try { fn(); } catch (e) {
      if (!errors.has(e.message)) {
        errors.add(e.message);
        console.warn('Field layout:', e);
      }
    }
  }

  let ready = false;
  let timer = null;
  function schedule() {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      safe(refresh);
      if (observer) observer.takeRecords();
    }, 40);
  }
  let observer = null;

  function init() {
    if (ready || !$('fieldcontrol-view') || !$('coredrill-view')) return;
    const roots = ['fieldcontrol-view', 'coredrill-view', 'nuclearOverlay', 'densityOverlay'].map($).filter(Boolean);
    backdrop = own('div', 'lf-backdrop');
    backdrop.hidden = true;
    backdrop.addEventListener('click', () => closeDrawers(true));

    safe(setupField);
    safe(setupProctors);
    safe(setupCore);
    safe(setupOverlays);
    roots.forEach(r => r.classList.add('lf-ready'));

    // Stabilise drawer counts for inactive initial states.
    ready = true;
    safe(refresh);

    // Some existing forms fill inputs programmatically without dispatching events.
    setInterval(() => {
      if (document.hidden) return;
      schedule();
    }, 800);

    observer = new MutationObserver(records => {
      for (const r of records) {
        const t = r.target.nodeType === 1 ? r.target : r.target.parentElement;
        if (!t) continue;
        if (t.closest('[data-lf-own]')) continue;
        const root = t.closest('#fieldcontrol-view,#coredrill-view,#nuclearOverlay,#densityOverlay');
        if (root) { schedule(); return; }
      }
    });
    roots.forEach(r => observer.observe(r, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'disabled'] }));
    ['input', 'change', 'click'].forEach(type => document.addEventListener(type, e => {
      if (e.target.closest && e.target.closest('#fieldcontrol-view,#coredrill-view,#nuclearOverlay,#densityOverlay')) {
        schedule();
        setTimeout(schedule, 250);
      }
    }, true));
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && opened) {
        e.stopPropagation();
        closeDrawers(true);
      }
    }, true);
    const onResize = () => { closeDrawers(false); schedule(); };
    if (phone.addEventListener) phone.addEventListener('change', onResize);
    else if (phone.addListener) phone.addListener(onResize);

    // Guided Mode may target a control inside a closed phone drawer.
    new MutationObserver(() => {
      if (!phone.matches) return;
      const target = document.querySelector('.lf-drawer .guide-highlight, .lf-drawer [data-guide-active="true"], .lf-drawer .labtrak-guide-target');
      if (target) {
        const node = target.closest('.lf-drawer');
        const key = Object.keys(drawers).find(k => drawers[k].node === node);
        if (key && opened !== key) {
          const b = document.querySelector('[data-lf-drawer="' + key + '"]');
          if (b) b.click();
        }
      }
    }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
  }

  window.LabTrakFieldLayout = { refresh: () => safe(refresh) };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
