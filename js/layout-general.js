(function () {
  'use strict';
  // Presentation only: mirrors records already available to the signed-in user.
  var $ = function (id) { return document.getElementById(id); };
  var phone = window.matchMedia('(max-width: 768px)');
  var timer = null;
  var selected = '';
  var selectedProject = null;
  var drawers = [];

  function node(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }
  function btn(text, cls, fn) {
    var b = node('button', cls || 'lg-btn', text);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  }
  function set(n, text) {
    if (!n) return;
    text = text == null || text === '' ? '—' : String(text);
    if (n.textContent !== text) n.textContent = text;
  }
  function txt(n) { return n ? (n.textContent || '').replace(/\s+/g, ' ').trim() : ''; }
  function cls(n, c, on) { if (n && n.classList.contains(c) !== !!on) n.classList.toggle(c, !!on); }
  function exclude(n) { return !n || !!n.closest('.dd-rpt, .lb44, .con-report, #report-view, #appsources-view'); }
  function signature(n, value, build) {
    if (n._lgSignature === value) return;
    n._lgSignature = value;
    n.replaceChildren();
    build(n);
  }
  function field(label, value) {
    var d = node('div', 'lg-field');
    d.appendChild(node('span', 'lg-label', label));
    d.appendChild(node('strong', 'lg-value', value == null || value === '' ? '—' : value));
    return d;
  }
  function result(label, value) {
    var d = node('div', 'lg-result');
    d.appendChild(node('span', '', label));
    d.appendChild(node('strong', '', value == null || value === '' ? '—' : value));
    return d;
  }
  function fill(n, pairs, maker) {
    signature(n, JSON.stringify(pairs), function (box) {
      pairs.forEach(function (p) { box.appendChild(maker(p[0], p[1])); });
    });
  }
  function header(root, clsName) {
    var h = node('div', 'lg-header ' + (clsName || ''));
    var main = node('h2', 'lg-title');
    var meta = node('div', 'lg-meta');
    var actions = node('div', 'lg-actions');
    h.append(main, meta, actions);
    if (root) root.insertBefore(h, root.firstChild);
    return { el: h, title: main, meta: meta, actions: actions };
  }
  function summary(parent, title, before) {
    var s = node('section', 'lg-summary');
    s.appendChild(node('h3', 'lg-summary-title', title));
    s.grid = node('div', 'lg-results');
    s.appendChild(s.grid);
    if (before) parent.insertBefore(s, before);
    else parent.appendChild(s);
    return s;
  }
  function closeDrawers() {
    drawers.forEach(function (d) {
      cls(d.side, 'lg-drawer-open', false);
      d.button.setAttribute('aria-expanded', 'false');
      d.back.hidden = true;
    });
  }
  function drawer(side, host, label) {
    side.classList.add('lg-side');
    if (!side.id) side.id = 'lg-side-' + drawers.length;
    var d = { side: side };
    d.button = btn('', 'lg-btn lg-drawer-btn', function () {
      var open = !side.classList.contains('lg-drawer-open');
      closeDrawers();
      if (open) {
        cls(side, 'lg-drawer-open', true);
        d.button.setAttribute('aria-expanded', 'true');
        d.back.hidden = false;
        var f = side.querySelector('button, input, select');
        if (f) f.focus({ preventScroll: true });
      }
    });
    d.label = node('span', '', label);
    d.count = node('span', 'lg-count', '0');
    d.button.append(d.label, d.count);
    d.button.setAttribute('aria-controls', side.id);
    d.button.setAttribute('aria-expanded', 'false');
    d.back = node('div', 'lg-backdrop');
    d.back.hidden = true;
    d.back.addEventListener('click', closeDrawers);
    host.prepend(d.button);
    side.parentNode.insertBefore(d.back, side.nextSibling);
    var close = btn('Close', 'lg-btn lg-drawer-close', function () {
      closeDrawers();
      d.button.focus({ preventScroll: true });
    });
    side.insertBefore(close, side.firstChild);
    d.setCount = function (n) { set(d.count, String(n)); };
    drawers.push(d);
    return d;
  }
  function sidePanel(title) {
    var s = node('aside', 'lg-side');
    var h = node('div', 'lg-side-head');
    h.appendChild(node('h2', '', title));
    s.appendChild(h);
    s.list = node('div', 'lg-list');
    s.appendChild(s.list);
    return s;
  }
  function listButton(title, sub, status, active, fn) {
    var b = btn('', 'lg-item' + (active ? ' active' : ''), function () {
      closeDrawers();
      fn();
    });
    if (active) b.setAttribute('aria-current', 'true');
    var top = node('span', 'lg-item-top');
    top.appendChild(node('strong', '', title || '—'));
    if (status) top.appendChild(node('span', 'lg-status', status));
    b.appendChild(top);
    if (sub) b.appendChild(node('span', 'lg-item-sub', sub));
    return b;
  }
  function split(view, container, mainSelector) {
    var c = container;
    c.classList.add('lg-split');
    var main = node('div', 'lg-main');
    main.classList.add(mainSelector || 'lg-content');
    return main;
  }
  function projectCards() { return Array.from(document.querySelectorAll('#projectsGrid .project-card')); }
  function isPortal() {
    return typeof currentUser !== 'undefined' && currentUser && (currentUser.role === 'consultant' || currentUser.role === 'pm');
  }
  function allowedSamples() {
    try {
      if (typeof samplesReadAllowed === 'function' && !samplesReadAllowed()) return [];
      if (typeof currentUser !== 'undefined' && currentUser && currentUser.role === 'supplier') return [];
      var rows = typeof allSamples !== 'undefined' && Array.isArray(allSamples) ? allSamples : [];
      rows = rows.filter(function (s) { return s && !s.archived && !s.deleted_at; });
      if (typeof currentUser !== 'undefined' && currentUser && currentUser.role === 'consultant') {
        rows = rows.filter(function (s) { return s.status === 'complete' || s.status === 'approved'; });
      }
      return rows;
    } catch (e) { return []; }
  }
  function date(v) {
    if (!v) return '—';
    try { if (typeof labtrakFormatDate === 'function') return labtrakFormatDate(v); } catch (e) {}
    return String(v).slice(0, 10);
  }
  function sampleResults(s) {
    if (!s || s._registrySource) return [];
    var lab = s.lab_data || {};
    if (typeof lab === 'string') { try { lab = JSON.parse(lab); } catch (e) { lab = {}; } }
    var out = [];
    try {
      var m = typeof labMoisturePercent === 'function' ? labMoisturePercent(lab.moisture || {}) : null;
      out.push(['Moisture %', m == null ? '—' : m.toFixed(1) + '%']);
    } catch (e) {}
    try {
      if (typeof atterbergCalc === 'function' && s.test_category !== 'aggregate') {
        var a = atterbergCalc(lab);
        out.push(['Liquid Limit', a.llDisplay || '—'], ['Plastic Limit', a.plDisplay || '—'], ['Plasticity Index', a.piDisplay || '—']);
      }
    } catch (e) {}
    return out;
  }
  function statusText(s) {
    return s && s.status ? String(s.status).replace(/[_-]/g, ' ') : '—';
  }

  var ui = {};

  function initHome() {
    var v = $('home-view'), c = v && v.querySelector('.dash-container');
    if (!c) return;
    var side = sidePanel('Recent samples');
    side.id = 'lg-home-side';
    var main = split(v, c);
    while (c.firstChild) main.appendChild(c.firstChild);
    c.append(side, main);
    var dh = c.querySelector('.dash-header');
    dh.classList.add('lg-header', 'lg-existing-header');
    ui.homeDrawer = drawer(side, dh, 'Recent samples');
    var sm = summary(main, 'Lab overview', c.querySelector('.home-launcher'));
    ui.homeSummary = sm;
    var all = btn('View all samples', 'lg-btn lg-side-action', function () {
      closeDrawers();
      if (typeof switchView === 'function') switchView('dashboard');
    });
    side.appendChild(all);
    ui.homeSide = side;
    ui.homeAll = all;
  }
  function updateHome() {
    if (!ui.homeSide) return;
    var rows = allowedSamples().slice();
    rows.sort(function (a, b) { return String(b.date_sampled || '').localeCompare(String(a.date_sampled || '')); });
    var recent = rows.slice(0, 12);
    var data = recent.map(function (s) { return [String(s.id), String(s.test_no || 'Sample'), [s.contract, s.location].filter(Boolean).join(' · '), statusText(s)]; });
    signature(ui.homeSide.list, JSON.stringify(data), function (box) {
      data.forEach(function (d) {
        box.appendChild(listButton(d[1], d[2], d[3], false, function () {
          if (typeof openSampleHub === 'function') openSampleHub(d[0]);
        }));
      });
      if (!data.length) box.appendChild(node('p', 'lg-empty', 'No recent samples.'));
    });
    ui.homeDrawer.setCount(recent.length);
    var can = false;
    try { can = typeof samplesReadAllowed === 'function' && samplesReadAllowed() && !(currentUser && currentUser.role === 'supplier'); } catch (e) {}
    cls(ui.homeSide.parentNode, 'lg-no-side', !can);
    ui.homeSummary.hidden = !can;
    if (can) {
      var complete = rows.filter(function (s) { return s.status === 'complete' || s.status === 'approved'; }).length;
      var projects = Array.isArray(typeof allProjects !== 'undefined' ? allProjects : null) ? allProjects.length : 0;
      fill(ui.homeSummary.grid, [['Samples', rows.length], ['Pending', rows.length - complete], ['Complete', complete], ['Projects', projects]], result);
    }
  }

  function tableRecords() {
    var body = $('sampleTableBody');
    var out = [];
    if (!body) return out;
    Array.from(body.rows).forEach(function (r, i) {
      if (r.cells.length < 8 || r.hidden || r.style.display === 'none') return;
      var menu = r.querySelector('.action-menu[id^="menu_"]');
      var ext = r.querySelector('[data-source]');
      var key = menu ? menu.id.slice(5) : ext ? 'ext:' + ext.getAttribute('data-source') + ':' + ext.getAttribute('data-source-id') : 'row:' + i + ':' + txt(r.cells[0]);
      var cells = Array.from(r.cells).map(txt);
      out.push({ key: key, row: r, id: menu ? menu.id.slice(5) : null, cells: cells });
    });
    return out;
  }
  function initDashboard() {
    var v = $('dashboard-view'), c = v && v.querySelector('.page-wide');
    if (!c) return;
    var card = c.querySelector('[data-tour="sample-registry"]');
    if (!card) return;
    var side = sidePanel('Samples');
    side.id = 'lg-samples-side';
    var main = split(v, c);
    while (c.firstChild) main.appendChild(c.firstChild);
    c.append(side, main);
    var h = header(main);
    var d = drawer(side, h.el, 'Samples');
    var sm = summary(main, 'Sample results', card);
    // Keep the existing registry statistics as a separate overview.
    card.classList.add('lg-registry');
    ui.dash = { side: side, h: h, d: d, sm: sm, card: card };
  }
  function originalAction(rec, fragment) {
    if (!rec) return null;
    return Array.from(rec.row.querySelectorAll('.action-menu-item')).find(function (n) {
      return (n.getAttribute('onclick') || '').indexOf(fragment) !== -1;
    }) || null;
  }
  function updateDashboard() {
    var u = ui.dash;
    if (!u) return;
    var recs = tableRecords();

    // On phones the existing filtered queue determines which records are shown.
    var queue = phone.matches ? Array.from(document.querySelectorAll('#sampleQueueList .queue-card')) : [];
    if (queue.length) {
      var qkeys = new Set();
      queue.forEach(function (q) {
        var m = (q.getAttribute('onclick') || '').match(/openSampleHub\('(.*)'\)/);
        if (m) qkeys.add(m[1]);
        else if (q.hasAttribute('data-source')) qkeys.add('ext:' + q.getAttribute('data-source') + ':' + q.getAttribute('data-source-id'));
      });
      var filtered = recs.filter(function (r) { return qkeys.has(r.key); });
      if (filtered.length || qkeys.size) recs = filtered;
    }

    var current = recs.find(function (r) { return r.key === selected; }) || recs[0] || null;
    if (current) selected = current.key;
    var data = recs.map(function (r) { return [r.key, r.cells.slice(0, 8)]; });
    signature(u.side.list, JSON.stringify([data, current && current.key]), function (box) {
      recs.forEach(function (r) {
        box.appendChild(listButton(r.cells[0], [r.cells[1], r.cells[3]].filter(function (x) { return x && x !== '—'; }).join(' · '), r.cells[7], r === current, function () {
          selected = r.key;
          updateDashboard();
        }));
      });
      if (!recs.length) box.appendChild(node('p', 'lg-empty', 'No samples to show.'));
    });
    u.d.setCount(recs.length);
    Array.from(document.querySelectorAll('#sampleTableBody tr')).forEach(function (r) {
      cls(r, 'lg-selected-row', !!current && r === current.row);
    });

    var bc = $('projectBreadcrumb');
    var project = bc && bc.style.display !== 'none' ? txt($('breadcrumbProjectName')) : '';
    var sample = null;
    if (current && current.id) sample = allowedSamples().find(function (s) { return String(s.id) === current.id; }) || null;
    if (!current) {
      set(u.h.title, project || 'All Samples');
      fill(u.h.meta, [], field);
      signature(u.h.actions, '', function () {});
      fill(u.sm.grid, ['statTotal', 'statPending', 'statComplete', 'statToday'].map(function (id, i) {
        return [['Total Samples', 'Awaiting Lab', 'Complete', 'Today'][i], txt($(id)) || '0'];
      }), result);
      set(u.sm.firstChild, 'Sample overview');
      return;
    }
    set(u.h.title, 'Sample ' + current.cells[0]);
    var meta = [];
    if (project) meta.push(['Project', project]);
    meta.push(['Contract', current.cells[1]], ['Location', current.cells[3]], ['Material', current.cells[4]], ['Date Sampled', current.cells[6]]);
    fill(u.h.meta, meta, field);
    var actions = [
      ['Lab Entry', "loadIntoLab(", true],
      ['Reprint QR slip', 'reprintSampleQrSlip', false],
      ['Edit Info', 'openEditSample(', false],
      ['History', 'showSampleHistory(', false]
    ].filter(function (a) { return !!originalAction(current, a[1]); });
    var extOpen = current.row.querySelector('.sample-row-actions .action-btn-main:not(.danger)');
    signature(u.h.actions, JSON.stringify([current.key, current.cells[7], actions.map(function (a) { return a[0]; }), !!extOpen]), function (box) {
      box.appendChild(node('span', 'lg-status', current.cells[7] || '—'));
      function now() { return tableRecords().find(function (r) { return r.key === selected; }); }
      actions.forEach(function (a) {
        var b = btn(a[0], a[2] ? 'lg-btn lg-primary' : 'lg-btn', function () {
          var r = now(), target = originalAction(r, a[1]);
          if (target) target.click();
        });
        if (a[1] === 'reprintSampleQrSlip') b.classList.add('lt-qr-reprint');
        box.appendChild(b);
      });
      if (extOpen) box.appendChild(btn('Open', 'lg-btn lg-primary', function () {
        var r = now(), target = r && r.row.querySelector('.sample-row-actions .action-btn-main:not(.danger)');
        if (target) target.click();
      }));
    });
    var results = sampleResults(sample);
    if (results.length) {
      set(u.sm.firstChild, 'Sample results');
      fill(u.sm.grid, results, result);
    } else {
      set(u.sm.firstChild, 'Sample overview');
      fill(u.sm.grid, ['statTotal', 'statPending', 'statComplete', 'statToday'].map(function (id, i) {
        return [['Total Samples', 'Awaiting Lab', 'Complete', 'Today'][i], txt($(id)) || '0'];
      }), result);
    }
  }

  function initProjects() {
    var v = $('projects-view'), c = v && v.querySelector('.page-wide');
    if (!c) return;
    var grid = $('projectsGrid'), oldHead = c.querySelector('[data-tour="projects-header"]');
    var detail = $('pmProjectDetail');
    var side = sidePanel('Projects');
    side.id = 'lg-projects-side';
    var main = split(v, c);
    c.append(side, main);
    side.insertBefore(grid, side.list);
    side.list.remove();
    var h = header(main);
    var d = drawer(side, h.el, 'Projects');
    oldHead.classList.add('lg-project-heading');
    // Move the existing primary action into the compact header.
    var add = $('btnNewProject');
    if (add) h.actions.appendChild(add);
    var oldActions = oldHead.lastElementChild;
    if (oldActions) h.actions.appendChild(oldActions);
    main.appendChild(oldHead);
    main.insertBefore(h.el, oldHead);
    var sm = summary(main, 'Project overview');
    main.appendChild(detail);
    ui.projects = { side: side, h: h, d: d, sm: sm, grid: grid, detail: detail, oldHead: oldHead };
    grid.addEventListener('click', function (e) {
      var card = e.target.closest('.project-card');
      if (!card) return;
      if (!e.target.closest('.pc-actions')) {
        selectedProject = txt(card.querySelector('.pc-contract'));
        closeDrawers();
        schedule();
      }
    }, true);
  }
  function updateProjects() {
    var u = ui.projects;
    if (!u) return;
    var cards = projectCards();
    u.d.setCount(cards.length);
    var portal = isPortal();
    if (portal && u.detail.style.display !== 'none') {
      var detailTitle = txt(u.detail.querySelector(':scope > .card > .card-title'));
      var match = cards.slice().sort(function (a, b) {
        return txt(b.querySelector('.pc-contract')).length - txt(a.querySelector('.pc-contract')).length;
      }).find(function (c) {
        var id = txt(c.querySelector('.pc-contract'));
        return detailTitle === id || detailTitle.indexOf(id + ' — ') === 0;
      });
      if (match) selectedProject = txt(match.querySelector('.pc-contract'));
    }
    var chosen = null;
    if (portal && selectedProject != null) {
      chosen = cards.find(function (c) { return txt(c.querySelector('.pc-contract')) === selectedProject; }) || null;
    }
    cards.forEach(function (c) { cls(c, 'lg-selected', c === chosen); });
    cls(u.oldHead, 'lg-project-heading', true);
    var values = {}, labels = [];
    var source = chosen ? [chosen] : cards;
    source.forEach(function (c) {
      c.querySelectorAll('.pc-stat').forEach(function (s, i) {
        var l = txt(s.querySelector('.l'));
        if (labels.indexOf(l) === -1) { labels.push(l); values[l] = 0; }
        values[l] += Number(txt(s.querySelector('.n'))) || 0;
      });
    });
    if (chosen) {
      set(u.h.title, txt(chosen.querySelector('.pc-contract')));
      fill(u.h.meta, [
        ['Project', txt(chosen.querySelector('.pc-name'))],
        ['Contractor', txt(chosen.querySelector('.pc-meta'))],
        ['Access', currentUser.role === 'consultant' ? 'Read-only' : 'Project manager']
      ], field);
    } else {
      set(u.h.title, portal ? txt($('projViewTitle')) || 'Your projects' : 'Projects');
      fill(u.h.meta, [
        ['Projects', cards.length],
        ['Access', portal ? (currentUser.role === 'consultant' ? 'Read-only' : 'Project manager') : 'Project list']
      ], field);
    }
    var pairs = chosen ? [] : [['Projects', cards.length]];
    labels.forEach(function (l) { pairs.push([l.charAt(0) + l.slice(1).toLowerCase(), values[l]]); });
    fill(u.sm.grid, pairs, result);
    set(u.sm.firstChild, chosen ? 'Project summary' : 'Project overview');
    // When there are no detail records, give the wider area the project information.
    var p = u.preview;
    if (!p) {
      p = u.preview = node('section', 'lg-project-preview');
      u.detail.parentNode.insertBefore(p, u.detail);
    }
    var showPreview = !portal;
    p.hidden = !showPreview;
    if (showPreview) {
      var entries = cards.map(function (c) {
        return {
          contract: txt(c.querySelector('.pc-contract')),
          name: txt(c.querySelector('.pc-name')),
          meta: Array.from(c.querySelectorAll('.pc-meta')).map(txt).filter(Boolean),
          stats: Array.from(c.querySelectorAll('.pc-stat')).map(function (s) { return [txt(s.querySelector('.l')).toLowerCase().replace(/^./, function (x) { return x.toUpperCase(); }), txt(s.querySelector('.n'))]; })
        };
      });
      signature(p, JSON.stringify(entries), function (box) {
        if (!entries.length) {
          var empty = node('div', 'lg-card');
          empty.append(node('h3', 'lg-summary-title', 'Project details'), node('p', 'lg-empty', 'Projects and their sample counts will appear here.'));
          box.appendChild(empty);
        }
        entries.forEach(function (e, i) {
          var card = node('div', 'lg-card lg-project-card');
          var copy = node('div', 'lg-project-copy');
          copy.appendChild(field('Contract', e.contract));
          copy.appendChild(field('Project', e.name));
          if (e.meta.length) copy.appendChild(field('Details', e.meta.join(' · ')));
          var stats = node('div', 'lg-results lg-inline-results');
          e.stats.forEach(function (s) { stats.appendChild(result(s[0], s[1])); });
          var open = btn('View samples', 'lg-btn', function () {
            var original = projectCards()[i];
            if (original) original.click();
          });
          card.append(copy, stats, open);
          box.appendChild(card);
        });
      });
    }
  }

  function initSettings() {
    var setup = $('setupOverlay'), group = $('settingsGroupOverlay');
    if (setup) {
      var card = setup.querySelector('.setup-card');
      var list = $('settingsGroupList');
      var h = header(card, 'lg-settings-heading');
      set(h.title, 'Settings');
      var sub = card.querySelector('.setup-sub');
      var logo = card.querySelector('.setup-logo');
      // Arrange the landing page as a settings index beside an overview.
      var side = sidePanel('Settings groups');
      side.id = 'lg-setup-side';
      var main = node('div', 'lg-main lg-setup-main');
      side.appendChild(list);
      main.appendChild(h.el);
      var overview = summary(main, 'Current settings');
      ui.setupOverview = overview;
      var intro = node('div', 'lg-card lg-settings-index');
      main.appendChild(intro);
      var remaining = Array.from(card.children);
      remaining.forEach(function (ch) {
        if (ch === logo || ch === sub) card.removeChild(ch);
        else { main.appendChild(ch); }
      });
      if (logo) logo.remove();
      if (sub) sub.remove();
      // Keep the tenant's branding and lab name available in the header.
      if (sub) h.meta.appendChild(sub);
      if (logo) h.actions.appendChild(logo);
      card.append(side, main);
      card.classList.add('lg-settings-shell');
      ui.setup = { side: side, h: h, intro: intro, d: drawer(side, h.el, 'Settings') };
    }
    if (group) {
      var screen = group.querySelector('.glossary-screen');
      var body = $('settingsGroupBody');
      var old = screen.querySelector('.glossary-screen-head');
      var side2 = sidePanel('Settings');
      side2.id = 'lg-settings-side';
      screen.prepend(side2);
      screen.classList.add('lg-settings-screen');
      old.classList.add('lg-existing-header');
      var status = node('div', 'lg-settings-save-status lg-status');
      old.appendChild(status);
      ui.settings = { side: side2, d: drawer(side2, old, 'Settings'), status: status };
    }
  }
  function settingsEntries() {
    return Array.from(document.querySelectorAll('#settingsGroupList [data-settings-group]')).filter(function (w) {
      return w.style.display !== 'none' && !w.hidden;
    }).map(function (w) {
      var b = w.querySelector('button');
      return { wrap: w, id: w.getAttribute('data-settings-group'), title: txt(w.querySelector('.glossary-open-title')), sub: txt(w.querySelector('.glossary-open-sub')), button: b };
    }).filter(function (e) { return e.button; });
  }
  function updateSettings() {
    if (!ui.setup) return;
    var entries = settingsEntries();
    ui.setup.d.setCount(entries.length);
    var active = document.querySelector('#settingsGroupOverlay .settings-group-panel:not([hidden])');
    var activeId = active ? active.id.replace('settingsGroup-', '') : '';
    var theme = document.documentElement.dataset.theme === 'light' ? 'Light' : 'Dark';
    var account = '';
    try { if (typeof currentUser !== 'undefined' && currentUser) account = currentUser.role || ''; } catch (e) {}
    fill(ui.setupOverview.grid, [['Display', theme], ['Available groups', entries.length], ['Role', account], ['Version', txt($('appBuildStamp')).replace(/^LabTrak build\s*/i, '') || '—']], result);
    var data = entries.map(function (e) { return [e.id, e.title, e.sub]; });
    signature(ui.setup.intro, JSON.stringify(data), function (box) {
      box.appendChild(node('h3', 'lg-summary-title', 'Settings overview'));
      entries.forEach(function (e) {
        var row = node('div', 'lg-setting-row');
        row.appendChild(field(e.title, e.sub));
        row.appendChild(btn('Open', 'lg-btn', function () {
          var original = Array.from(document.querySelectorAll('#settingsGroupList [data-settings-group]')).find(function (w) { return w.getAttribute('data-settings-group') === e.id; });
          if (original) original.querySelector('button').click();
        }));
        box.appendChild(row);
      });
    });
    if (ui.settings) {
      ui.settings.d.setCount(entries.length);
      signature(ui.settings.side.list, JSON.stringify([data, activeId]), function (box) {
        entries.forEach(function (e) {
          box.appendChild(listButton(e.title, e.sub, '', e.id === activeId, function () {
            var original = Array.from(document.querySelectorAll('#settingsGroupList [data-settings-group]')).find(function (w) { return w.getAttribute('data-settings-group') === e.id; });
            if (original) original.querySelector('button').click();
          }));
        });
      });
      set(ui.settings.status, $('settingsGroup-appearance') === active ? theme + ' mode' : 'Settings');
    }
  }

  var generic = [
    ['calendar-view', 'Calendar'],
    ['scan-view', 'Scan'],
    ['labarrival-view', 'Lab Sample Arrival'],
    ['hotmix-view', 'Hot Mix Asphalt'],
    ['precast-view', 'Pre-Cast Concrete'],
    ['chemlab-view', 'Chemistry Lab'],
    ['fieldhub-view', 'Field Control'],
    ['labhub-view', 'Soil & Agg'],
    ['conchub-view', 'Concrete']
  ];
  function initGeneric() {
    ui.generic = [];
    generic.forEach(function (g) {
      var v = $(g[0]);
      if (!v) return;
      var c = v.firstElementChild;
      if (!c) return;
      var h = header(c);
      var banner = c.querySelector(':scope > .lt-banner');
      if (banner) banner.classList.add('lg-redundant');
      if (['hotmix-view', 'precast-view', 'chemlab-view'].includes(g[0])) {
        var old = c.children[1];
        if (old && !old.classList.contains('card')) old.classList.add('lg-redundant');
      }
      var sm = null;
      if (g[0] === 'labarrival-view') {
        var recent = c.querySelectorAll(':scope > .card');
        if (recent.length > 1) {
          c.classList.add('lg-arrival');
          var d = drawer(recent[1], h.el, 'Recent arrivals');
          ui.arrival = d;
        }
        sm = summary(c, 'Arrival summary', c.querySelector(':scope > .card'));
      }
      if (g[0] === 'scan-view') {
        sm = summary(c, 'Scan results', c.querySelector(':scope > .card'));
      }
      ui.generic.push({ id: g[0], title: g[1], c: c, h: h, sm: sm });
    });
  }
  function updateGeneric() {
    (ui.generic || []).forEach(function (g) {
      var v = $(g.id);
      if (!v.classList.contains('active')) return;
      set(g.h.title, g.title);
      var meta = [], sm = null;
      var lab = txt($('dashDate'));
      if (g.id === 'calendar-view') {
        var f = $('dash-cal-filter');
        meta = [['Month', txt($('dash-cal-month-label'))], ['Filter', f && f.selectedOptions[0] ? f.selectedOptions[0].textContent : 'All Events']];
      } else if (g.id === 'scan-view' || g.id === 'labarrival-view') {
        var input = $(g.id === 'scan-view' ? 'manualTestNo' : 'la_manual_testno');
        meta = [['Test No.', input && input.value ? input.value : 'Scan or enter a sample'], ['Status', g.id === 'scan-view' ? ($('scanResult') && $('scanResult').style.display !== 'none' ? 'Sample found' : 'Ready to scan') : 'Receiving samples']];
        if (g.id === 'labarrival-view') {
          sm = [['This session', txt($('la_count_session'))], ['Today', txt($('la_count_today'))], ['Receiving as', txt($('la_receiver'))]];
          var log = $('la_session_log');
          ui.arrival.setCount(Number(txt($('la_count_session'))) || (log ? Array.from(log.children).length : 0));
        } else if ($('scanResult') && $('scanResult').style.display !== 'none') {
          sm = [['Sample', txt($('scanResultContent')).slice(0, 160)]];
        } else {
          sm = [['Scan status', 'Ready']];
        }
      } else if (['hotmix-view', 'precast-view', 'chemlab-view'].includes(g.id)) {
        meta = [['Status', 'Planned module']];
      } else {
        meta = [['Laboratory', lab || '—']];
      }
      fill(g.h.meta, meta, field);
      if (g.sm && sm) fill(g.sm.grid, sm, result);
    });
  }

  // The original save control remains the only control that performs a save.
  var saveRoots = ['settingsGroupOverlay', 'editSampleOverlay', 'projectOverlay', 'editOverlay', 'labarrival-view'];
  function candidates(root) {
    return Array.from(root.querySelectorAll('button')).filter(function (b) {
      if (b.closest('.lg-savebar') || exclude(b)) return false;
      var oc = b.getAttribute('onclick') || '';
      var text = txt(b);
      if (!( /^save[A-Z]/.test(oc) || /^applyEditsAndRegenerate|^laLoadByTestNo/.test(oc) || /^(save|update password)\b/i.test(text))) return false;
      if (/delete|purge|remove/i.test(oc)) return false;
      return b.getClientRects().length > 0 && getComputedStyle(b).visibility !== 'hidden';
    });
  }
  var focusedSave = new WeakMap();
  function updateSaves() {
    saveRoots.forEach(function (id) {
      var root = $(id);
      if (!root) return;
      var panel = root.querySelector('.edit-panel') || root;
      var bar = panel.querySelector(':scope > .lg-savebar');
      var active = phone.matches && root.getClientRects().length > 0 && getComputedStyle(root).display !== 'none' && (root.classList.contains('active') || root.classList.contains('open'));
      if (id === 'labarrival-view') active = phone.matches && root.classList.contains('active');
      var list = active ? candidates(root) : [];
      if (!list.length) {
        if (bar) bar.hidden = true;
        return;
      }
      var target = focusedSave.get(root);
      if (!target || list.indexOf(target) === -1) target = list.length === 1 ? list[0] : list.find(function (b) {
        var sec = b.closest('.setup-collapse');
        return sec && sec.classList.contains('is-open');
      }) || list[0];
      if (!bar) {
        bar = node('div', 'lg-savebar');
        var b = btn('', 'lg-btn lg-primary', function () {
          var original = bar._target;
          if (original && original.isConnected && !original.disabled && original.getClientRects().length) original.click();
        });
        bar.appendChild(b);
        panel.appendChild(bar);
      }
      if (id !== 'editSampleOverlay' && id !== 'projectOverlay' && id !== 'editOverlay') cls(bar, 'lg-savebar-fixed', id === 'settingsGroupOverlay');
      cls(bar, 'lg-savebar-page', id === 'labarrival-view');
      bar.hidden = false;
      bar._target = target;
      set(bar.firstChild, txt(target));
      if (bar.firstChild.disabled !== target.disabled) bar.firstChild.disabled = target.disabled;
      cls(panel, 'lg-has-proxy', true);
    });
  }
  function initEdit() {
    ['editSampleOverlay', 'projectOverlay', 'editOverlay'].forEach(function (id) {
      var root = $(id), panel = root && root.querySelector('.edit-panel');
      if (!panel) return;
      var h = header(panel);
      var original = panel.querySelector(':scope > h2');
      if (original) {
        h.title.remove();
        h.el.insertBefore(original, h.el.firstChild);
        h.title = original;
      }
      ui[id] = h;
    });
  }
  function updateEdit() {
    ['editSampleOverlay', 'projectOverlay', 'editOverlay'].forEach(function (id) {
      var h = ui[id], root = $(id);
      if (!h || !root.classList.contains('open')) return;
      var isProject = id === 'projectOverlay';
      var recId = $(isProject ? 'proj_id' : 'es_id');
      var pairs = [];
      if (isProject) {
        pairs = [['Contract', ($('proj_contract') || {}).value || 'Not entered'], ['Status', recId && recId.value ? 'Existing project' : 'New project']];
      } else {
        var first = root.querySelector('.edit-panel input:not([type="hidden"])');
        pairs = [['Record', isProject ? 'Project' : 'Sample']];
        if (first && first.value) {
          var lab = first.closest('.mf') && first.closest('.mf').querySelector('label');
          if (lab) pairs.push([txt(lab), first.value]);
        }
      }
      fill(h.meta, pairs, field);
    });
  }

  function update() {
    timer = null;
    [updateHome, updateDashboard, updateProjects, updateSettings, updateGeneric, updateEdit, updateSaves].forEach(function (fn) {
      try { fn(); } catch (e) { console.error('LabTrak layout:', fn.name, e.stack || e.message); }
    });
  }
  function schedule() {
    if (timer == null) timer = setTimeout(update, 120);
  }
  function start() {
    [initHome, initDashboard, initProjects, initSettings, initGeneric, initEdit].forEach(function (fn) {
      try { fn(); } catch (e) { console.error('LabTrak layout:', fn.name, e.stack || e.message); }
    });
    var options = { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'], characterData: true };
    // Observe source containers only, so generated presentation nodes do not retrigger updates.
    var observer = new MutationObserver(function (records) {
      for (var i = 0; i < records.length; i++) {
        var t = records[i].target;
        if (t.nodeType !== 1) t = t.parentElement;
        if (t && !t.closest('.lg-side > .lg-list, .lg-results, .lg-meta, .lg-project-preview, .lg-savebar')) { schedule(); break; }
      }
    });
    ['dashboard-view', 'projects-view', 'setupOverlay', 'settingsGroupOverlay', 'scan-view', 'labarrival-view', 'calendar-view', 'editSampleOverlay', 'projectOverlay', 'editOverlay'].forEach(function (id) {
      if ($(id)) observer.observe($(id), options);
    });
    // Settings overview is inside an observed root; it only writes when its values change.
    Array.from(document.querySelectorAll('.view')).forEach(function (v) {
      if (v.id === 'appsources-view' || v.id === 'report-view') return;
      new MutationObserver(schedule).observe(v, { attributes: true, attributeFilter: ['class'] });
    });
    new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    document.addEventListener('input', function (e) {
      saveRoots.forEach(function (id) {
        var r = $(id);
        if (!r || !r.contains(e.target)) return;
        var sec = e.target.closest('.setup-collapse') || r;
        var found = candidates(r).find(function (b) { return sec.contains(b); });
        if (found) focusedSave.set(r, found);
      });
      if (e.target.closest && e.target.closest('#scan-view, #labarrival-view, #editSampleOverlay, #projectOverlay, #editOverlay, #calendar-view')) schedule();
    });
    document.addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('#home-view, #projects-view, #dashboard-view, #setupOverlay, #settingsGroupOverlay, #calendar-view')) schedule();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        var opened = drawers.find(function (d) { return d.side.classList.contains('lg-drawer-open'); });
        if (opened) { closeDrawers(); opened.button.focus({ preventScroll: true }); }
      }
    });
    if (phone.addEventListener) phone.addEventListener('change', function () { closeDrawers(); schedule(); });
    var last = '';
    setInterval(function () {
      if (document.hidden) return;
      var home = $('home-view');
      if (home && home.classList.contains('active')) {
        var rows = allowedSamples();
        var sig = JSON.stringify([document.documentElement.dataset.theme, rows.length, typeof allProjects !== 'undefined' && allProjects ? allProjects.length : 0, rows.map(function (s) { return [s.id, s.status, s.test_no, s.date_sampled].join('|'); }).join(';')]);
        if (sig !== last) { last = sig; updateHome(); }
      }
    }, 1200);
    update();
  }
  // Keep the All Samples actions menu, including Reprint QR slip, outside the
  // scrolling table's clipping area.
  function positionSampleMenu() {
    var m = document.querySelector('#dashboard-view .action-menu.open');
    if (!m || !m.parentElement) return;
    var anchor = m.parentElement.querySelector('.action-btn-main') || m.parentElement;
    m.classList.add('lg-floating-menu');
    var a = anchor.getBoundingClientRect();
    var r = m.getBoundingClientRect();
    var left = Math.max(8, Math.min(a.right - r.width, window.innerWidth - r.width - 8));
    var top = a.bottom + 4;
    if (top + r.height > window.innerHeight - 8 && a.top - r.height - 4 >= 8) top = a.top - r.height - 4;
    top = Math.max(8, Math.min(top, window.innerHeight - r.height - 8));
    // Compensate for any transformed ancestor that becomes the containing block.
    m.style.setProperty('left', left + 'px', 'important');
    m.style.setProperty('top', top + 'px', 'important');
    var actual = m.getBoundingClientRect();
    if (Math.abs(actual.left - left) > 1 || Math.abs(actual.top - top) > 1) {
      m.style.setProperty('left', (left + left - actual.left) + 'px', 'important');
      m.style.setProperty('top', (top + top - actual.top) + 'px', 'important');
    }
  }
  if (typeof window.toggleDropdown === 'function') {
    var originalToggleDropdown = window.toggleDropdown;
    window.toggleDropdown = function () {
      var result = originalToggleDropdown.apply(this, arguments);
      positionSampleMenu();
      return result;
    };
  }
  window.addEventListener('resize', positionSampleMenu);
  window.addEventListener('scroll', function () {
    var m = document.querySelector('#dashboard-view .action-menu.open');
    if (m) positionSampleMenu();
  }, true);

  var lastView = '';
  function closeDrawersOnNavigation() {
    var v = document.querySelector('.view.active');
    var id = v ? v.id : '';
    if (id !== lastView) { lastView = id; closeDrawers(); }
  }
  document.addEventListener('click', function () { setTimeout(closeDrawersOnNavigation, 0); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
