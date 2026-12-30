'use strict';
/* Supplier portal: one home for a supplier login with four sections.
 *   1. Company profile   2. Mixes   3. Break results and reports   4. E-tickets
 * Everything here is read through company-scoped database views
 * (supabase/migrations/20261216_supplier_portal.sql). Break values only arrive
 * once the lab has approved the set report, so this file never filters for that
 * itself; it just shows what the database releases. */
(function (root) {
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function icon(name) {
    var L = root.LTIcons;
    return L && L.has && L.has(name) ? L.i(name) : '';
  }
  function num(v) { var n = Number(v); return v === null || v === '' || v === undefined || isNaN(n) ? null : n; }
  function day(v) { return v ? String(v).slice(0, 10) : ''; }

  var MIX_STATUS = { approved: 'Approved', pending: 'Pending', rejected: 'Sent back' };
  var TICKET_STATUS = {
    draft: 'Draft', blocked: 'Blocked', issued: 'Issued', received: 'Received on site',
    accepted: 'Accepted', rejected: 'Rejected', void: 'Void'
  };

  function summarizeMixes(mixes) {
    var out = { approved: 0, pending: 0, rejected: 0, total: 0 };
    (mixes || []).forEach(function (m) {
      var s = MIX_STATUS[m && m.status] ? m.status : 'pending';
      out[s] += 1; out.total += 1;
    });
    return out;
  }

  function cylindersBySet(cyls) {
    var map = {};
    (cyls || []).forEach(function (c) {
      if (!c || !c.set_id) return;
      (map[c.set_id] = map[c.set_id] || []).push(c);
    });
    return map;
  }

  // Same rule as the lab report (concreteStrengthVerdict): the oldest age on the
  // set is the acceptance break. Every final-age break must meet f'c to pass.
  // Before the final age is broken, an early break that meets f'c passes; an
  // early low break is not a failure yet.
  function setVerdict(set, cyls) {
    var required = num(set && set.required_fc);
    if (!(set && set.released)) return 'pending';
    if (!(required > 0)) return 'none';
    var broken = (cyls || []).filter(function (c) { return num(c.strength_psi) !== null; });
    if (!broken.length) return 'pending';
    var finalAge = num(set.final_age);
    if (finalAge === null) {
      broken.forEach(function (c) { var a = num(c.break_age); if (a !== null && (finalAge === null || a > finalAge)) finalAge = a; });
    }
    var meets = function (c) { return num(c.strength_psi) >= required; };
    var atFinal = broken.filter(function (c) { return num(c.break_age) === finalAge; });
    if (atFinal.length) return atFinal.every(meets) ? 'pass' : 'fail';
    if (broken.some(meets)) return 'pass';
    return 'pending';
  }

  function finalBreaks(set, cyls) {
    var finalAge = num(set && set.final_age);
    var list = (cyls || []).filter(function (c) { return num(c.strength_psi) !== null; });
    if (finalAge === null) return list;
    return list.filter(function (c) { return num(c.break_age) === finalAge; });
  }

  // Per mix: acceptance-age breaks from released sets only.
  function mixStats(sets, cyls) {
    var bySet = cylindersBySet(cyls);
    var groups = {};
    (sets || []).forEach(function (s) {
      if (!s || !s.released) return;
      var key = s.mix_design_id || s.mix_design || 'Unnamed mix';
      var g = groups[key] || (groups[key] = { key: key, name: s.mix_design || key, sets: 0, count: 0, sum: 0, low: 0, min: null, requiredFc: num(s.required_fc) });
      g.sets += 1;
      finalBreaks(s, bySet[s.id]).forEach(function (c) {
        var psi = num(c.strength_psi);
        g.count += 1; g.sum += psi;
        if (g.min === null || psi < g.min) g.min = psi;
        var req = num(s.required_fc);
        if (req > 0 && psi < req) g.low += 1;
      });
    });
    return Object.keys(groups).map(function (k) {
      var g = groups[k];
      return { key: g.key, name: g.name, sets: g.sets, count: g.count, average: g.count ? Math.round(g.sum / g.count) : null, low: g.low, min: g.min, requiredFc: g.requiredFc };
    }).sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
  }

  function verdictChip(v) {
    var label = { pass: 'Meets f\'c', fail: 'Below f\'c', pending: 'Awaiting lab release', none: 'No f\'c on file' }[v] || v;
    var ic = { pass: 'circle-check', fail: 'circle-x', pending: 'clock', none: 'alert' }[v] || 'circle';
    return '<span class="sp-chip sp-' + esc(v) + '">' + icon(ic) + esc(label) + '</span>';
  }
  function statusChip(kind, status) {
    var label = (kind === 'mix' ? MIX_STATUS : TICKET_STATUS)[status] || status || 'Unknown';
    var tone = { approved: 'pass', accepted: 'pass', received: 'info', issued: 'info', pending: 'pending', draft: 'pending', blocked: 'fail', rejected: 'fail', void: 'none' }[status] || 'none';
    return '<span class="sp-chip sp-' + tone + '">' + esc(label) + '</span>';
  }

  function reportHtml(set, cyls, profile) {
    var p = profile || {};
    var rows = (cyls || []).slice().sort(function (a, b) { return (num(a.break_age) || 0) - (num(b.break_age) || 0); }).map(function (c) {
      var req = num(set.required_fc);
      var psi = num(c.strength_psi);
      return '<tr><td>' + esc(c.id) + '</td><td>' + esc(c.break_age) + '</td><td>' + esc(day(c.broken_date)) + '</td><td>' + (psi === null ? '' : esc(Math.round(psi))) +
        '</td><td>' + esc(c.fracture || '') + '</td><td>' + (req > 0 && psi !== null ? (psi >= req ? 'Meets' : 'Below') : '') + '</td></tr>';
    }).join('');
    var v = setVerdict(set, cyls);
    return '<!doctype html><html><head><meta charset="utf-8"><title>Break report ' + esc(set.test_no || set.id) + '</title>' +
      '<style>body{font:13px/1.4 Arial,sans-serif;color:#111;margin:24px}h1{font-size:18px;margin:0 0 4px}table{border-collapse:collapse;width:100%;margin-top:12px}' +
      'td,th{border:1px solid #999;padding:4px 6px;text-align:left}th{background:#eee}.meta td{border:none;padding:2px 8px 2px 0}.v{font-weight:bold;margin-top:12px}</style></head><body>' +
      '<h1>Concrete compressive strength: released results</h1>' +
      '<div>' + esc(p.company_name || set.supplier || '') + (set.plant ? ' · Plant ' + esc(set.plant) : '') + '</div>' +
      '<table class="meta"><tr><td>Set</td><td>' + esc(set.test_no || set.id) + '</td><td>Cast</td><td>' + esc(day(set.cast_date)) + '</td></tr>' +
      '<tr><td>Mix</td><td>' + esc(set.mix_design || '') + '</td><td>Class</td><td>' + esc(set.concrete_class || '') + '</td></tr>' +
      '<tr><td>Contract</td><td>' + esc(set.contract || '') + '</td><td>Ticket</td><td>' + esc(set.ticket_no || '') + '</td></tr>' +
      '<tr><td>Required f\'c</td><td>' + esc(set.required_fc == null ? '' : set.required_fc) + ' psi</td><td>Released</td><td>' + esc(day(set.released_at)) + '</td></tr></table>' +
      '<table><thead><tr><th>Cylinder</th><th>Age (days)</th><th>Broken</th><th>Strength (psi)</th><th>Fracture</th><th>vs f\'c</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<div class="v">Result: ' + esc({ pass: 'Meets required f\'c', fail: 'Below required f\'c', pending: 'Not final yet', none: 'No required f\'c on file' }[v]) + '</div>' +
      '<p style="color:#555;margin-top:16px">Only results the DelDOT lab has approved are shown.</p></body></html>';
  }

  function reportCsv(set, cyls) {
    var q = function (v) { var s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    var lines = [['set', 'mix', 'cast_date', 'required_fc', 'cylinder', 'age_days', 'broken_date', 'strength_psi', 'fracture'].join(',')];
    (cyls || []).forEach(function (c) {
      lines.push([set.test_no || set.id, set.mix_design, day(set.cast_date), set.required_fc, c.id, c.break_age, day(c.broken_date), c.strength_psi, c.fracture].map(q).join(','));
    });
    return lines.join('\n') + '\n';
  }

  function sectionHead(ic, title, sub, actions) {
    return '<div class="sp-head"><div class="sp-head-ic">' + icon(ic) + '</div><div class="sp-head-txt"><div class="sp-title">' + esc(title) + '</div>' +
      (sub ? '<div class="sp-sub">' + esc(sub) + '</div>' : '') + '</div>' + (actions || '') + '</div>';
  }

  function render(data) {
    data = data || {};
    var profile = data.profile || null;
    var mixes = data.mixes || [];
    var sets = data.sets || [];
    var cyls = data.cylinders || [];
    var tickets = data.tickets || [];
    var bySet = cylindersBySet(cyls);
    var ms = summarizeMixes(mixes);
    var stats = mixStats(sets, cyls);

    var prof = profile
      ? '<div class="sp-kv"><div><span>Company</span>' + esc(profile.company_name) + '</div>' +
        '<div><span>Contact</span>' + esc(profile.contact_name) + '</div>' +
        '<div><span>Phone</span>' + esc(profile.phone) + '</div>' +
        '<div><span>Email</span>' + esc(profile.email) + '</div>' +
        '<div class="sp-wide"><span>Address</span>' + esc(profile.address) + '</div></div>'
      : '<p class="sp-empty">No company profile yet. Add one so DelDOT has your plant contact on file.</p>';

    var mixRows = mixes.slice(0, 8).map(function (m) {
      return '<li><div class="sp-li-main"><b>' + esc(m.name) + '</b><span>' + esc([m.concrete_class, m.required_fc ? m.required_fc + ' psi' : '', m.plant].filter(Boolean).join(' · ')) + '</span>' +
        (m.status === 'rejected' && m.review_note ? '<span class="sp-note">' + esc(m.review_note) + '</span>' : '') + '</div>' + statusChip('mix', m.status) + '</li>';
    }).join('');

    var setRows = sets.slice(0, 12).map(function (s) {
      var v = setVerdict(s, bySet[s.id]);
      var fb = finalBreaks(s, bySet[s.id]);
      var avg = fb.length ? Math.round(fb.reduce(function (a, c) { return a + num(c.strength_psi); }, 0) / fb.length) : null;
      return '<li><div class="sp-li-main"><b>' + esc(s.test_no || s.id) + '</b><span>' + esc([day(s.cast_date), s.mix_design, s.required_fc ? 'f\'c ' + s.required_fc : ''].filter(Boolean).join(' · ')) + '</span>' +
        (avg !== null ? '<span>Final-age average ' + esc(avg) + ' psi (' + fb.length + ' cyl)</span>' : '') + '</div>' + verdictChip(v) +
        (s.released ? '<button type="button" class="sp-btn sp-icon-btn" data-sp-report="' + esc(s.id) + '" aria-label="Report for ' + esc(s.test_no || s.id) + '">' + icon('file-text') + 'Report</button>' : '') + '</li>';
    }).join('');

    var statRows = stats.map(function (g) {
      return '<tr><td>' + esc(g.name) + '</td><td>' + g.count + '</td><td>' + (g.average === null ? '–' : g.average) + '</td><td' + (g.low ? ' class="sp-low"' : '') + '>' + g.low + '</td></tr>';
    }).join('');

    var ticketRows = tickets.slice(0, 10).map(function (t) {
      return '<li><div class="sp-li-main"><b>Ticket ' + esc(t.ticket_no) + '</b><span>' + esc([day(t.ticket_date || t.created_at), t.material_kind && t.material_kind !== 'concrete' ? (t.material_kind === 'asphalt' ? 'Hot Mix' : 'Unsupported material') : '', t.mix_name_raw || t.material_type, t.net_wt ? t.net_wt + ' ton' : (t.quantity_cy ? t.quantity_cy + ' cy' : ''), t.plant].filter(Boolean).join(' · ')) + '</span>' +
        (t.status === 'rejected' && t.decision_note ? '<span class="sp-note">' + esc(t.decision_note) + '</span>' : '') + '</div>' + statusChip('ticket', t.status) + '</li>';
    }).join('');

    return '<div class="sp-portal">' +
      '<div class="sp-hello"><div class="sp-hello-t">' + esc((profile && profile.company_name) || 'Supplier portal') + '</div>' +
      '<div class="sp-sub">Your company\'s mixes, released break results and e-tickets.</div></div>' +
      '<div class="sp-grid">' +
      '<section class="sp-card" id="spCompany">' + sectionHead('building', 'Company profile', 'Contact details DelDOT uses for your plant.',
        '<button type="button" class="sp-btn" data-sp-action="edit-profile">' + icon('pencil') + 'Edit</button>') + prof + '</section>' +
      '<section class="sp-card" id="spMixes">' + sectionHead('flask-conical', 'Mixes', ms.total + ' on file',
        '<button type="button" class="sp-btn sp-primary" data-sp-action="new-mix">' + icon('plus') + 'Submit mix</button>') +
        '<div class="sp-counts"><div class="sp-count sp-pass"><b>' + ms.approved + '</b>Approved</div><div class="sp-count sp-pending"><b>' + ms.pending + '</b>Pending</div><div class="sp-count sp-fail"><b>' + ms.rejected + '</b>Rejected</div></div>' +
        (mixRows ? '<ul class="sp-list">' + mixRows + '</ul>' : '<p class="sp-empty">No mixes yet.</p>') +
        (mixes.length > 8 ? '<button type="button" class="sp-link" data-sp-action="all-mixes">All ' + mixes.length + ' mixes' + icon('chevron-right') + '</button>' : '') + '</section>' +
      '<section class="sp-card sp-span" id="spBreaks">' + sectionHead('compression', 'Break results and reports', 'Released by the DelDOT lab. Read only.') +
        (statRows ? '<div class="sp-table-wrap"><table class="sp-table"><thead><tr><th>Mix</th><th>Breaks</th><th>Avg psi</th><th>Low</th></tr></thead><tbody>' + statRows + '</tbody></table></div>' : '') +
        (setRows ? '<ul class="sp-list">' + setRows + '</ul>' : '<p class="sp-empty">No concrete sets for your company yet.</p>') + '</section>' +
      '<section class="sp-card sp-span" id="spTickets">' + sectionHead('clipboard-list', 'E-tickets', tickets.length + ' ticket' + (tickets.length === 1 ? '' : 's'),
        '<button type="button" class="sp-btn" data-sp-action="tickets">' + icon('clipboard-list') + 'Fill digital ticket</button>') +
        (ticketRows ? '<ul class="sp-list">' + ticketRows + '</ul>' : '<p class="sp-empty">No tickets yet.</p>') + '</section>' +
      '</div></div>';
  }

  var CSS = '.sp-portal{box-sizing:border-box;width:100%;max-width:min(1180px,calc(100vw - 28px));margin:0 auto;padding:4px 0 24px}.sp-portal *{box-sizing:border-box}.sp-hello{margin:2px 0 14px}.sp-hello-t{font:700 22px/1.2 var(--display,var(--sans));color:var(--text)}' +
    '.sp-sub{color:var(--muted);font-size:13px}.sp-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}.sp-span{grid-column:1/-1}' +
    '.sp-card{background:var(--panel);border:1px solid var(--border);border-radius:var(--radius-lg,12px);padding:14px;min-width:0}' +
    '.sp-head{display:flex;align-items:center;gap:10px;margin-bottom:10px}.sp-head-txt{flex:1;min-width:0}.sp-head-ic{width:34px;height:34px;border-radius:9px;display:grid;place-items:center;background:color-mix(in srgb,var(--accent2,#e09848) 16%,transparent);color:var(--accent2,#e09848);font-size:18px}' +
    '.sp-title{font-weight:700;color:var(--text);font-size:15px}.sp-btn{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--border);background:transparent;color:var(--text);border-radius:8px;padding:7px 11px;font:600 13px var(--sans);cursor:pointer;min-height:36px;white-space:nowrap}' +
    '.sp-primary{background:var(--accent2,#e09848);border-color:var(--accent2,#e09848);color:#111}.sp-link{background:none;border:none;color:var(--accent2,#e09848);font-weight:600;cursor:pointer;margin-top:8px;display:inline-flex;align-items:center;gap:4px}' +
    '.sp-kv{display:grid;grid-template-columns:1fr 1fr;gap:8px 14px;font-size:14px;color:var(--text)}.sp-kv span{display:block;color:var(--muted);font-size:11px;text-transform:uppercase;letter-spacing:.04em}.sp-wide{grid-column:1/-1}' +
    '.sp-counts{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:10px}.sp-count{border:1px solid var(--border);border-radius:9px;padding:8px;text-align:center;font-size:12px;color:var(--muted)}.sp-count b{display:block;font-size:20px;color:var(--text)}' +
    '.sp-list{list-style:none;margin:0;padding:0}.sp-list li{display:flex;align-items:center;gap:10px;padding:9px 0;border-top:1px solid var(--border)}.sp-li-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}' +
    '.sp-li-main b{color:var(--text);font-size:14px}.sp-li-main span{color:var(--muted);font-size:12px;overflow-wrap:anywhere}.sp-li-main .sp-note{color:var(--red2,#e5484d)}' +
    '.sp-chip{display:inline-flex;align-items:center;gap:4px;font:600 11px var(--sans);padding:3px 8px;border-radius:999px;white-space:nowrap;border:1px solid currentColor}' +
    '.sp-pass{color:var(--green2,#3fb950)}.sp-fail{color:var(--red2,#e5484d)}.sp-pending{color:var(--gold,#d4a72c)}.sp-info{color:var(--blue2,#58a6ff)}.sp-none{color:var(--muted)}.sp-count.sp-pass b{color:var(--green2,#3fb950)}.sp-count.sp-fail b{color:var(--red2,#e5484d)}.sp-count.sp-pending b{color:var(--gold,#d4a72c)}' +
    '.sp-table-wrap{overflow-x:auto;margin-bottom:6px}.sp-table{width:100%;border-collapse:collapse;font-size:13px;color:var(--text)}.sp-table th{color:var(--muted);text-align:left;font-weight:600;font-size:11px;text-transform:uppercase;padding:6px 8px;border-bottom:1px solid var(--border)}' +
    '.sp-table td{padding:6px 8px;border-bottom:1px solid var(--border)}.sp-table td.sp-low{color:var(--red2,#e5484d);font-weight:700}.sp-empty{color:var(--muted);font-size:13px;margin:6px 0}' +
    '@media (max-width:760px){.sp-grid{grid-template-columns:1fr}.sp-kv{grid-template-columns:1fr}.sp-list li{flex-wrap:wrap}.sp-list li .sp-chip{order:2}.sp-icon-btn{order:3}}';

  function ensureCss(doc) {
    if (!doc || doc.getElementById('spPortalCss')) return;
    var st = doc.createElement('style');
    st.id = 'spPortalCss';
    st.textContent = CSS;
    doc.head.appendChild(st);
  }

  async function fetchAll(db) {
    var pick = async function (q) { var r = await q; if (r.error) throw r.error; return r.data || []; };
    var res = await Promise.all([
      pick(db.from('supplier_profiles').select('plant_key,company_id,company_name,contact_name,phone,email,address')),
      pick(db.from('mix_designs').select('id,name,status,concrete_class,required_fc,plant,owner_id,review_note,updated_at').order('updated_at', { ascending: false })),
      pick(db.from('concrete_sets_supplier').select('*').order('cast_date', { ascending: false }).limit(500)),
      pick(db.from('concrete_cylinders_supplier').select('*').limit(5000)),
      pick(db.from('concrete_tickets_supplier').select('id,ticket_no,ticket_date,created_at,status,plant,quantity_cy,net_wt,material_kind,material_type,mix_name_raw,decision_note').order('created_at', { ascending: false }).limit(200))
    ]);
    return { profiles: res[0], mixes: res[1], sets: res[2], cylinders: res[3], tickets: res[4] };
  }

  var _last = null;
  async function mount(rootEl, opts) {
    opts = opts || {};
    var doc = rootEl.ownerDocument;
    ensureCss(doc);
    rootEl.innerHTML = '<p class="sp-empty">Loading your portal…</p>';
    var data;
    try {
      data = opts.data || await fetchAll(opts.db);
    } catch (e) {
      rootEl.innerHTML = '<p class="sp-empty">Could not load the portal from the lab database. ' + esc(e && e.message || e) + '</p>';
      return null;
    }
    var plant = opts.plantKey || '';
    var profile = (data.profiles || []).find(function (p) { return p.plant_key === plant; }) || (data.profiles || [])[0] || null;
    _last = Object.assign({}, data, { profile: profile });
    rootEl.innerHTML = render(_last);
    rootEl.onclick = function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-sp-action],[data-sp-report]');
      if (!b) return;
      var rep = b.getAttribute('data-sp-report');
      if (rep) { openReport(rep); return; }
      if (opts.onAction) opts.onAction(b.getAttribute('data-sp-action'));
    };
    return _last;
  }

  function openReport(setId) {
    if (!_last) return;
    var set = (_last.sets || []).find(function (s) { return s.id === setId; });
    if (!set) return;
    var cyls = cylindersBySet(_last.cylinders)[setId] || [];
    var w = root.open ? root.open('', '_blank') : null;
    if (!w) return;
    w.document.write(reportHtml(set, cyls, _last.profile));
    w.document.write('<p><button onclick="print()">Print / Save PDF</button> <a download="break-report-' + esc(set.test_no || set.id) + '.csv" href="data:text/csv;charset=utf-8,' + encodeURIComponent(reportCsv(set, cyls)) + '">Download CSV</a></p>');
    w.document.close();
  }

  var api = { esc: esc, summarizeMixes: summarizeMixes, setVerdict: setVerdict, mixStats: mixStats, finalBreaks: finalBreaks, reportHtml: reportHtml, reportCsv: reportCsv, render: render, mount: mount, fetchAll: fetchAll, openReport: openReport, CSS: CSS };
  root.LabTrakSupplierPortal = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
