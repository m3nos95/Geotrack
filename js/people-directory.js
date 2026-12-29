'use strict';
/* People directory (admin only): everyone with a login, their role and login email.
 * Data comes from public.st_admin_people()
 * (supabase/migrations/20261219_recovery_reset_target.sql), which raises for anyone
 * who is not an admin. Recovery email is set here (and in My account for yourself).
 * Send reset uses that recovery inbox, not leftover login email.
 * This file only draws what the function returns. */
(function (root) {
  var ROLES = {
    admin: 'Administrator', section_admin: 'Section Admin', field: 'Field Technician', lab: 'Lab Technician',
    concrete: 'Concrete Tech', supplier: 'Concrete Supplier', pm: 'Project Manager', ccrl: 'CCRL Assessor',
    core: 'Core Driller', consultant: 'Consultant', hotmix: 'Hot Mix', precast: 'Precast', chemlab: 'Chem Lab'
  };
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function icon(name) { var L = root.LTIcons; return L && L.has && L.has(name) ? L.i(name) : ''; }
  function roleLabel(r) { return ROLES[r] || (r ? String(r) : 'No role'); }
  function nameOf(p) { return String((p && (p.display_name || p.email)) || 'Unnamed'); }
  function initial(p) { return nameOf(p).trim().charAt(0).toUpperCase() || '?'; }
  function recoveryOf(p) { return String((p && p.recovery_email) || '').trim(); }
  function hasRecovery(p) { return !!recoveryOf(p); }

  // Inbox Send reset / Forgot password should use. Typed field wins, then saved
  // recovery. Never leftover login email (p.email) — that was the live bug.
  function resetTargetEmail(p, typed) {
    var raw = typed == null ? '' : String(typed).trim();
    if (raw) return cleanEmail(raw);
    return recoveryOf(p);
  }

  function cleanEmail(v) {
    var s = String(v == null ? '' : v).trim().toLowerCase();
    if (!s) return '';
    if (s.length > 200 || s.indexOf('@') < 1) return null;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return null;
    return s;
  }

  function rpcMissing(msg) {
    return /could not find|does not exist|schema cache|PGRST202|42883/i.test(String(msg || ''));
  }
  function rpcMsg(err, fallback) {
    var msg = String((err && (err.message || err)) || fallback || 'unknown error');
    return rpcMissing(msg)
      ? 'The people directory SQL has not been run yet. Copy it below and run it once in the Supabase SQL editor.'
      : msg;
  }

  function signIn(v, now) {
    if (!v) return 'Never signed in';
    var t = new Date(v).getTime();
    if (isNaN(t)) return 'Never signed in';
    var d = Math.floor(((now || Date.now()) - t) / 86400000);
    if (d <= 0) return 'Signed in today';
    if (d === 1) return 'Signed in yesterday';
    if (d < 45) return 'Signed in ' + d + ' days ago';
    return 'Signed in ' + new Date(t).toISOString().slice(0, 10);
  }
  function day(v) { return v ? String(v).slice(0, 10) : ''; }

  function filter(list, q, role) {
    var needle = String(q || '').trim().toLowerCase();
    return (list || []).filter(function (p) {
      if (role && role !== 'all' && p.role !== role) return false;
      if (!needle) return true;
      return [p.display_name, p.email, p.recovery_email, p.role, roleLabel(p.role), p.app_user_id, p.supplier_company_name, p.supplier_contact_email, p.supplier_contact_name]
        .some(function (x) { return x && String(x).toLowerCase().indexOf(needle) >= 0; });
    });
  }

  // Cap at the wire, then again after parse. 583 capped paint only; Chrome still
  // OOMed while JSON.parse'd a cartesian join (and any logo_data on those rows).
  var MAX_KEEP = 400;
  var PAGE_SIZE = 40;
  var PEOPLE_COLS = 'auth_user_id,app_user_id,display_name,role,active,can_approve_reports,email,created_at,last_sign_in_at,recovery_email,email_confirmed,supplier_plant_key,supplier_company_id,supplier_company_name,supplier_contact_name,supplier_contact_email,supplier_phone,supplier_address,pm_project_count,r18_title,r18_section';
  function slimPerson(p) {
    if (!p || typeof p !== 'object') return p;
    return {
      auth_user_id: p.auth_user_id, app_user_id: p.app_user_id, display_name: p.display_name,
      role: p.role, active: p.active, can_approve_reports: p.can_approve_reports, email: p.email,
      created_at: p.created_at, last_sign_in_at: p.last_sign_in_at, recovery_email: p.recovery_email,
      email_confirmed: p.email_confirmed, supplier_plant_key: p.supplier_plant_key,
      supplier_company_id: p.supplier_company_id, supplier_company_name: p.supplier_company_name,
      supplier_contact_name: p.supplier_contact_name, supplier_contact_email: p.supplier_contact_email,
      supplier_phone: p.supplier_phone, supplier_address: p.supplier_address,
      pm_project_count: p.pm_project_count, r18_title: p.r18_title, r18_section: p.r18_section
    };
  }
  function takePeople(raw) {
    var list = Array.isArray(raw) ? raw : [];
    var scan = list.length > MAX_KEEP * 4 ? MAX_KEEP * 4 : list.length;
    var seen = {};
    var out = [];
    for (var i = 0; i < scan && out.length < MAX_KEEP; i++) {
      var p = list[i];
      if (!p) continue;
      var id = p.auth_user_id != null ? String(p.auth_user_id) : '';
      if (id) {
        if (seen[id]) continue;
        seen[id] = 1;
      }
      out.push(slimPerson(p));
      if (p && p.logo_data) p.logo_data = null;
    }
    return { people: out, truncated: list.length > out.length, rawCount: list.length };
  }
  function fetchPeople(db) {
    if (!db || typeof db.rpc !== 'function') {
      return Promise.resolve({ data: [], error: { message: 'No database' } });
    }
    var req = db.rpc('st_admin_people');
    if (!req || typeof req.select !== 'function') return req;
    try {
      var slim = req.select(PEOPLE_COLS);
      if (slim && typeof slim.limit === 'function') slim = slim.limit(MAX_KEEP);
      return slim;
    } catch (e) {
      return req;
    }
  }
  function listHtml(shown, now, limit, pageSize) {
    var page = pageSize || PAGE_SIZE;
    var cap = Math.max(0, limit == null ? page : limit);
    var vis = (shown || []).slice(0, cap);
    if (!vis.length) return '<li class="pd-empty">No one matches.</li>';
    var html = '';
    for (var i = 0; i < vis.length; i++) html += rowHtml(vis[i], now);
    var left = shown.length - vis.length;
    if (left > 0) {
      var n = left < page ? left : page;
      html += '<li class="pd-more"><button type="button" class="pd-btn" data-pd-more="1">Show ' + n + ' more</button></li>';
    }
    return html;
  }
  function rolesIn(list) {
    var seen = {};
    (list || []).forEach(function (p) { if (p.role) seen[p.role] = (seen[p.role] || 0) + 1; });
    return Object.keys(seen).sort().map(function (r) { return { role: r, label: roleLabel(r), count: seen[r] }; });
  }

  function emailCell(email) {
    if (!email) return '<span class="pd-muted">No login email</span>';
    return '<span class="pd-email"><button type="button" class="pd-copy" data-pd-copy="' + esc(email) + '" title="Copy email">' + icon('copy') + '<span>' + esc(email) + '</span></button>' +
      '<a class="pd-mail" href="mailto:' + esc(email) + '" aria-label="Email ' + esc(email) + '">' + icon('mail') + '</a></span>';
  }
  function recoveryChip(p) {
    if (hasRecovery(p)) return '<span class="pd-chip pd-on">Recovery set</span>';
    return '<span class="pd-chip pd-off">No recovery</span>';
  }
  function rowHtml(p, now) {
    return '<li class="pd-row" data-pd-open="' + esc(p.auth_user_id) + '" tabindex="0" role="button" aria-label="Open profile for ' + esc(nameOf(p)) + '">' +
      '<div class="pd-av pd-role-' + esc(p.role) + '">' + esc(initial(p)) + '</div>' +
      '<div class="pd-main"><div class="pd-name">' + esc(nameOf(p)) + '</div>' +
      '<div class="pd-line"><span class="pd-chip pd-role-chip">' + esc(roleLabel(p.role)) + '</span>' +
      '<span class="pd-chip ' + (p.active ? 'pd-on' : 'pd-off') + '">' + (p.active ? 'Active' : 'Inactive') + '</span>' +
      recoveryChip(p) + '</div>' +
      '<div class="pd-line">' + emailCell(p.email) + '</div>' +
      '<div class="pd-sub">' + esc(signIn(p.last_sign_in_at, now)) + '</div></div>' +
      '<span class="pd-go">' + icon('chevron-right') + '</span></li>';
  }
  function kv(label, value) {
    if (value == null || value === '') return '';
    return '<div class="pd-kv"><span>' + esc(label) + '</span><b>' + value + '</b></div>';
  }
  function recoveryForm(p) {
    var rec = recoveryOf(p);
    var hint = rec
      ? 'Reset emails this recovery address, not leftover login email. Save first, or Send reset link will save it and then send.'
      : 'Not set. If they are locked out, Forgot password has nowhere they can open. Set an inbox they can reach.';
    var confirmNote = rec && !p.email_confirmed
      ? '<p class="pd-muted">This email is not confirmed yet, so a reset may not arrive. Saving recovery confirms it.</p>'
      : '';
    return '<div class="pd-sec">Recovery email</div><p class="pd-muted">' + hint + '</p>' + confirmNote +
      '<div class="pd-rec"><input type="email" class="pd-search" id="pdRecoveryEmail" value="' + esc(rec) + '" placeholder="name@example.com" autocomplete="off" aria-label="Recovery email">' +
      '<button type="button" class="pd-btn" data-pd-save-recovery="' + esc(p.auth_user_id) + '">Save</button></div>' +
      '<button type="button" class="pd-btn" data-pd-send-reset="' + esc(p.auth_user_id) + '">Send reset link</button>' +
      '<div class="pd-muted" id="pdRecoveryMsg" role="status" aria-live="polite"></div>';
  }
  function sheetHtml(p, now) {
    var sup = p.role === 'supplier';
    var out = '<div class="pd-sheet-head"><div class="pd-av pd-lg pd-role-' + esc(p.role) + '">' + esc(initial(p)) + '</div>' +
      '<div><div class="pd-sheet-name">' + esc(nameOf(p)) + '</div><div class="pd-line"><span class="pd-chip pd-role-chip">' + esc(roleLabel(p.role)) + '</span>' +
      '<span class="pd-chip ' + (p.active ? 'pd-on' : 'pd-off') + '">' + (p.active ? 'Active' : 'Inactive') + '</span>' +
      recoveryChip(p) + '</div></div>' +
      '<button type="button" class="pd-x" data-pd-close="1" aria-label="Close">' + icon('x') + '</button></div>';
    out += '<div class="pd-sec">Login</div>' +
      kv('Login email', p.email ? emailCell(p.email) : '<span class="pd-muted">None on file</span>') +
      kv('Last sign-in', esc(p.last_sign_in_at ? day(p.last_sign_in_at) + ' (' + signIn(p.last_sign_in_at, now).replace('Signed in ', '') + ')' : 'Never')) +
      kv('Account created', esc(day(p.created_at))) +
      kv('Can approve reports', p.can_approve_reports || p.role === 'admin' ? 'Yes' : 'No') +
      kv('LabTrak user id', esc(p.app_user_id)) + kv('Auth id', '<code>' + esc(p.auth_user_id) + '</code>');
    out += recoveryForm(p);
    if (sup) {
      out += '<div class="pd-sec">Supplier company</div>' +
        kv('Company', esc(p.supplier_company_name)) + kv('Plant key', esc(p.supplier_plant_key)) + kv('Company id', esc(p.supplier_company_id)) +
        kv('Contact', esc(p.supplier_contact_name)) + kv('Contact email', p.supplier_contact_email ? emailCell(p.supplier_contact_email) : '') +
        kv('Phone', p.supplier_phone ? '<a href="tel:' + esc(String(p.supplier_phone).replace(/[^0-9+]/g, '')) + '">' + esc(p.supplier_phone) + '</a>' : '') + kv('Address', esc(p.supplier_address));
      if (!p.supplier_company_name) out += '<p class="pd-muted">This supplier has not filled in a company profile yet.</p>';
    }
    if (p.role === 'pm') out += '<div class="pd-sec">Project manager</div>' + kv('Projects assigned', esc(p.pm_project_count == null ? 0 : p.pm_project_count));
    if (p.role === 'consultant') {
      out += '<div class="pd-sec">Consultant projects</div>' +
        '<p class="pd-muted">Assign the projects this consultant can view. They see source letters and completed lab reports for assigned projects only, read-only.</p>' +
        '<div id="pdConsultantProjects" data-pd-consultant-user="' + esc(p.app_user_id || '') + '"><p class="pd-muted">Loading projects…</p></div>' +
        '<div class="pd-muted" id="pdConsultantMsg" role="status" aria-live="polite"></div>';
    }
    if (p.r18_title || p.r18_section) out += '<div class="pd-sec">R-18 roster</div>' + kv('Title', esc(p.r18_title)) + kv('Section', esc(p.r18_section));
    return out;
  }

  var CSS = '.pd{color:var(--text)}.pd *{box-sizing:border-box}.pd-tools{display:grid;grid-template-columns:1fr auto;gap:8px;margin:8px 0}' +
    '.pd-search,.pd-sel{background:var(--panel);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:9px 10px;font:14px var(--sans);min-height:40px;width:100%}' +
    '.pd-sel{width:auto;max-width:48vw}.pd-count{font:12px var(--mono);color:var(--muted);margin:2px 0 8px}.pd-list{list-style:none;margin:0;padding:0}' +
    '.pd-row{display:flex;align-items:center;gap:10px;padding:10px;background:var(--panel);border:1px solid var(--border);border-radius:10px;margin-bottom:8px;cursor:pointer}' +
    '.pd-row:hover,.pd-row:focus{border-color:var(--accent2,#e09848);outline:none}.pd-main{flex:1;min-width:0}.pd-name{font:700 14px var(--sans);overflow-wrap:anywhere}' +
    '.pd-line{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:4px}.pd-sub,.pd-muted{font-size:12px;color:var(--muted)}.pd-sub{margin-top:3px}' +
    '.pd-av{width:36px;height:36px;border-radius:50%;display:grid;place-items:center;font:700 14px var(--sans);color:#fff;background:#4a5568;flex-shrink:0}.pd-lg{width:48px;height:48px;font-size:18px}' +
    '.pd-role-admin{background:#e09848}.pd-role-section_admin{background:#fb923c}.pd-role-field{background:#3b82f6}.pd-role-lab{background:#10b981}.pd-role-concrete{background:#8b5cf6}.pd-role-supplier{background:#b8860b}.pd-role-pm{background:#4a90e2}.pd-role-ccrl{background:#0f6e6a}.pd-role-core{background:#a855f7}.pd-role-consultant{background:#0f766e}' +
    '.pd-proj-list{display:flex;flex-direction:column;gap:6px;margin:8px 0}.pd-proj-item{display:flex;align-items:center;gap:10px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:var(--panel);cursor:pointer;min-height:40px;font-size:13px}.pd-proj-item input{width:16px;height:16px;accent-color:var(--accent2,#e09848);flex-shrink:0}.pd-proj-meta{color:var(--muted);font-size:12px}' +
    '.pd-chip{font:600 12px var(--sans);padding:2px 8px;border-radius:999px;border:1px solid var(--border);color:var(--text);white-space:nowrap}.pd-role-chip{border-color:var(--accent2,#e09848);color:var(--accent2,#e09848)}' +
    '.pd-on{color:var(--green2,#3fb950);border-color:currentColor}.pd-off{color:var(--muted)}' +
    '.pd-email{display:inline-flex;align-items:center;gap:4px;max-width:100%}.pd-copy{display:inline-flex;align-items:center;gap:6px;background:none;border:none;color:var(--text);font:13px var(--sans);padding:4px 0;cursor:pointer;min-height:32px;text-align:left;overflow-wrap:anywhere}' +
    '.pd-copy span{text-decoration:underline dotted}.pd-mail{display:inline-grid;place-items:center;width:32px;height:32px;border-radius:8px;border:1px solid var(--border);color:var(--accent2,#e09848)}' +
    '.pd-go{color:var(--muted)}.pd-empty{color:var(--muted);font-size:13px;padding:8px 0}.pd-more{padding:4px 0 10px;list-style:none}.pd-more .pd-btn{width:100%;justify-content:center}.pd-btn{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--border);background:transparent;color:var(--text);border-radius:8px;padding:8px 12px;font:600 13px var(--sans);cursor:pointer;min-height:38px}' +
    '.pd-rec{display:grid;grid-template-columns:1fr auto;gap:8px;margin:8px 0;align-items:center}.pd-rec .pd-search{min-width:0}' +
    '.pd-overlay{position:fixed;inset:0;z-index:100000;background:rgba(0,10,25,.72);display:flex;align-items:flex-end;justify-content:center}.pd-sheet{width:100%;max-width:560px;max-height:88vh;overflow:auto;background:var(--surface,#0b2038);border:1px solid var(--border);border-radius:16px 16px 0 0;padding:16px;color:var(--text)}' +
    '@media (min-width:700px){.pd-overlay{align-items:center}.pd-sheet{border-radius:16px}}' +
    '.pd-sheet-head{display:flex;align-items:center;gap:12px;margin-bottom:8px}.pd-sheet-head>div:nth-child(2){flex:1;min-width:0}.pd-sheet-name{font:700 18px var(--sans);overflow-wrap:anywhere}.pd-x{background:none;border:1px solid var(--border);color:var(--text);width:36px;height:36px;border-radius:8px;cursor:pointer;display:grid;place-items:center}' +
    '.pd-sec{font:700 12px var(--sans);letter-spacing:.06em;text-transform:uppercase;color:var(--accent2,#e09848);margin:14px 0 4px}.pd-kv{display:flex;justify-content:space-between;gap:12px;padding:7px 0;border-bottom:1px solid var(--border);font-size:13px}.pd-kv span{color:var(--muted);flex-shrink:0}.pd-kv b{font-weight:600;text-align:right;overflow-wrap:anywhere}.pd-kv code{font:12px var(--mono)}.pd-kv a{color:var(--accent2,#e09848)}';
  function ensureCss(doc) {
    if (!doc || doc.getElementById('pdCss')) return;
    var st = doc.createElement('style'); st.id = 'pdCss'; st.textContent = CSS; doc.head.appendChild(st);
  }

  function shell(state) {
    var roles = rolesIn(state.people);
    return '<div class="pd"><div class="pd-tools"><input type="search" class="pd-search" id="pdSearch" placeholder="Search name, email, role, company" value="' + esc(state.q) + '" autocomplete="off">' +
      '<select class="pd-sel" id="pdRole" aria-label="Filter by role"><option value="all">All roles (' + state.people.length + ')</option>' +
      roles.map(function (r) { return '<option value="' + esc(r.role) + '"' + (state.role === r.role ? ' selected' : '') + '>' + esc(r.label) + ' (' + r.count + ')</option>'; }).join('') + '</select></div>' +
      '<div class="pd-count" id="pdCount"></div><ul class="pd-list" id="pdList"></ul></div>';
  }

  function mount(rootEl, opts) {
    opts = opts || {};
    var doc = rootEl.ownerDocument;
    ensureCss(doc);
    var state = { people: [], q: '', role: 'all', now: opts.now || null, shownLimit: PAGE_SIZE, truncated: false, rawCount: 0 };
    var loadGen = 0;
    function paintList() {
      var shown = filter(state.people, state.q, state.role);
      var list = rootEl.querySelector('#pdList'), count = rootEl.querySelector('#pdCount');
      var extra = state.truncated ? ' (first ' + state.people.length + ' of ' + state.rawCount + ')' : '';
      if (count) {
        count.textContent = shown.length === state.people.length
          ? shown.length + ' people' + extra
          : shown.length + ' of ' + state.people.length + ' people' + extra;
      }
      if (list) list.innerHTML = listHtml(shown, state.now, state.shownLimit, PAGE_SIZE);
    }
    function closeSheet() {
      var o;
      while (doc && (o = doc.getElementById('pdOverlay'))) o.remove();
    }
    function openSheet(id) {
      var p = state.people.find(function (x) { return x.auth_user_id === id; });
      if (!p) return;
      closeSheet();
      var o = doc.createElement('div'); o.id = 'pdOverlay'; o.className = 'pd-overlay pd lt-theme';
      o.innerHTML = '<div class="pd-sheet" role="dialog" aria-modal="true" aria-label="Profile">' + sheetHtml(p, state.now) + '</div>';
      o.addEventListener('click', function (ev) { if (ev.target === o) closeSheet(); handle(ev); });
      o.addEventListener('change', function (ev) { handleConsultantToggle(ev, p); });
      doc.body.appendChild(o);
      if (p.role === 'consultant') populateConsultantProjects(p);
    }
    function setConsMsg(text) {
      var msg = doc.getElementById('pdConsultantMsg');
      if (msg) msg.textContent = text || '';
    }
    function consultantProjectsHtml(projects, assignedIds) {
      var set = {};
      (assignedIds || []).forEach(function (pid) { set[String(pid)] = true; });
      var count = (projects || []).filter(function (pr) { return set[String(pr.id)]; }).length;
      var head = kv('Projects assigned', esc(count));
      if (!projects || !projects.length) return head + '<p class="pd-muted">No active projects found.</p>';
      var rows = projects.map(function (pr) {
        var pid = String(pr.id || '');
        var checked = set[pid] ? ' checked' : '';
        var label = pr.contract || 'Project';
        var sub = pr.road || pr.description || pr.contractor || '';
        return '<label class="pd-proj-item"><input type="checkbox" data-pd-consultant-proj="' + esc(pid) + '"' + checked + '>' +
          '<span><b>' + esc(label) + '</b>' + (sub ? ' <span class="pd-proj-meta">· ' + esc(sub) + '</span>' : '') + '</span></label>';
      }).join('');
      return head + '<div class="pd-proj-list">' + rows + '</div>';
    }
    async function populateConsultantProjects(p) {
      var box = doc.getElementById('pdConsultantProjects');
      if (!box) return;
      if (!p.app_user_id) { box.innerHTML = '<p class="pd-muted">Link a LabTrak user id before assigning projects.</p>'; return; }
      try {
        var data;
        if (typeof opts.loadConsultantProjects === 'function') {
          data = await opts.loadConsultantProjects(p);
        } else if (opts.db && typeof opts.db.from === 'function') {
          var [projRes, assignRes] = await Promise.all([
            opts.db.from('projects').select('id,contract,road,description,contractor').is('deleted_at', null),
            opts.db.from('consultant_projects').select('project_id').eq('consultant_user_id', p.app_user_id)
          ]);
          if (assignRes && assignRes.error) throw assignRes.error;
          if (projRes && projRes.error) throw projRes.error;
          data = {
            projects: (projRes && projRes.data) || [],
            assignedIds: ((assignRes && assignRes.data) || []).map(function (r) { return r.project_id; })
          };
        } else {
          data = { projects: [], assignedIds: [] };
        }
        if (!doc.getElementById('pdConsultantProjects')) return;
        box.innerHTML = consultantProjectsHtml(data.projects || [], data.assignedIds || []);
      } catch (e) {
        var msg = String((e && (e.message || e)) || 'Could not load project assignments.');
        if (/consultant_projects|does not exist|schema cache|relation/i.test(msg)) {
          msg = 'Run the consultant portal SQL migration once in the Supabase SQL editor before assigning projects.';
        }
        box.innerHTML = '<p class="pd-muted">' + esc(msg) + '</p>';
      }
    }
    async function handleConsultantToggle(ev, p) {
      var cb = ev.target && ev.target.closest && ev.target.closest('[data-pd-consultant-proj]');
      if (!cb || !p || !p.app_user_id) return;
      var projectId = cb.getAttribute('data-pd-consultant-proj');
      var assign = !!cb.checked;
      cb.disabled = true;
      setConsMsg(assign ? 'Assigning project…' : 'Removing project…');
      try {
        if (typeof opts.toggleConsultantProject === 'function') {
          await opts.toggleConsultantProject(p, projectId, assign);
        } else if (opts.db && typeof opts.db.from === 'function') {
          var res = assign
            ? await opts.db.from('consultant_projects').insert({ consultant_user_id: p.app_user_id, project_id: projectId })
            : await opts.db.from('consultant_projects').delete().eq('consultant_user_id', p.app_user_id).eq('project_id', projectId);
          if (res && res.error) throw res.error;
        }
        var box = doc.getElementById('pdConsultantProjects');
        if (box) {
          var checked = box.querySelectorAll('[data-pd-consultant-proj]:checked').length;
          var kvVal = box.querySelector('.pd-kv b');
          if (kvVal) kvVal.textContent = String(checked);
        }
        setConsMsg(assign ? 'Project assigned.' : 'Project removed.');
        if (opts.toast) opts.toast(assign ? 'Project assigned to consultant' : 'Project removed from consultant');
      } catch (e) {
        cb.checked = !assign;
        setConsMsg(String((e && (e.message || e)) || 'Could not update project assignment.'));
      } finally {
        cb.disabled = false;
      }
    }
    function copy(text) {
      var done = function () { if (opts.toast) opts.toast('Copied ' + text); };
      if (root.navigator && root.navigator.clipboard && root.navigator.clipboard.writeText) root.navigator.clipboard.writeText(text).then(done).catch(function () { if (opts.copyFallback && opts.copyFallback(text)) done(); });
      else if (opts.copyFallback && opts.copyFallback(text)) done();
    }
    function setRecMsg(text) {
      var msg = doc.getElementById('pdRecoveryMsg');
      if (msg) msg.textContent = text || '';
    }
    function applyRow(id, row) {
      var p = state.people.find(function (x) { return x.auth_user_id === id; });
      if (!p || !row) return p;
      if (row.email != null) p.email = row.email;
      if (Object.prototype.hasOwnProperty.call(row, 'recovery_email')) p.recovery_email = row.recovery_email || '';
      if (row.email_confirmed != null) p.email_confirmed = !!row.email_confirmed;
      return p;
    }
    async function saveRecovery(id, saveOpts) {
      saveOpts = saveOpts || {};
      var input = doc.getElementById('pdRecoveryEmail');
      var raw = input ? String(input.value || '').trim() : '';
      var cleaned = cleanEmail(raw);
      if (raw && cleaned == null) { setRecMsg('Enter a valid email.'); return false; }
      var res;
      try { res = await opts.db.rpc('st_admin_set_recovery_email', { p_auth_user_id: id, p_email: cleaned || '' }); }
      catch (e) { res = { error: e }; }
      if (!res || res.error) { setRecMsg(rpcMsg(res && res.error, 'Could not save')); return false; }
      var row = Array.isArray(res.data) ? res.data[0] : res.data;
      if (!row) row = { recovery_email: cleaned || null };
      if (cleaned && !row.recovery_email) row.recovery_email = cleaned;
      applyRow(id, row);
      paintList();
      if (!saveOpts.quiet) {
        if (opts.toast) opts.toast(cleaned ? 'Recovery email saved' : 'Recovery email cleared');
        openSheet(id);
      }
      return true;
    }
    async function sendReset(id) {
      var input = doc.getElementById('pdRecoveryEmail');
      var typed = input ? String(input.value || '').trim() : '';
      var p = state.people.find(function (x) { return x.auth_user_id === id; });
      var email = resetTargetEmail(p, typed);
      if (email === null) { setRecMsg('Enter a valid email.'); return; }
      if (!email) { setRecMsg('Set a recovery email first.'); return; }
      if (email !== recoveryOf(p)) {
        var ok = await saveRecovery(id, { quiet: true });
        if (!ok) return;
        p = state.people.find(function (x) { return x.auth_user_id === id; });
        email = resetTargetEmail(p, typed) || email;
      }
      if (!opts.resetPassword) { setRecMsg('Cannot send a reset from this browser.'); return; }
      try {
        await opts.resetPassword(email);
        paintList();
        openSheet(id);
        setRecMsg('Reset link sent to ' + email + '. They open it on their device and choose a new password.');
        if (opts.toast) opts.toast('Reset link sent to ' + email);
      } catch (e) {
        setRecMsg(e && e.message ? e.message : 'Could not send the reset.');
      }
    }
    function handle(ev) {
      var t = ev.target;
      var c = t.closest && t.closest('[data-pd-copy]');
      if (c) { ev.stopPropagation(); copy(c.getAttribute('data-pd-copy')); return; }
      if (t.closest && t.closest('a.pd-mail')) { ev.stopPropagation(); return; }
      if (t.closest && t.closest('#pdRecoveryEmail')) { ev.stopPropagation(); return; }
      if (t.closest && t.closest('#pdConsultantProjects')) { ev.stopPropagation(); return; }
      var save = t.closest && t.closest('[data-pd-save-recovery]');
      if (save) { ev.stopPropagation(); saveRecovery(save.getAttribute('data-pd-save-recovery')); return; }
      var send = t.closest && t.closest('[data-pd-send-reset]');
      if (send) { ev.stopPropagation(); sendReset(send.getAttribute('data-pd-send-reset')); return; }
      if (t.closest && t.closest('[data-pd-close]')) { closeSheet(); return; }
      var more = t.closest && t.closest('[data-pd-more]');
      if (more) {
        ev.stopPropagation();
        state.shownLimit += PAGE_SIZE;
        paintList();
        return;
      }
      var r = t.closest && t.closest('[data-pd-open]');
      if (r) openSheet(r.getAttribute('data-pd-open'));
    }
    async function load() {
      var gen = ++loadGen;
      closeSheet();
      rootEl.innerHTML = '<p class="pd-empty">Loading people…</p>';
      var res;
      try { res = await fetchPeople(opts.db); } catch (e) { res = { error: e }; }
      if (gen !== loadGen) return null;
      if (!res || res.error) {
        rootEl.innerHTML = '<p class="pd-empty">' + esc(rpcMsg(res && res.error)) + '</p>';
        return null;
      }
      var raw = res.data;
      res.data = null;
      var taken = takePeople(raw);
      raw = null;
      state.people = taken.people;
      state.truncated = taken.truncated;
      state.rawCount = taken.rawCount;
      state.shownLimit = PAGE_SIZE;
      rootEl.innerHTML = shell(state);
      paintList();
      var search = rootEl.querySelector('#pdSearch');
      if (search) {
        search.addEventListener('input', function (e) {
          state.q = e.target.value;
          state.shownLimit = PAGE_SIZE;
          paintList();
        });
      }
      var roleSel = rootEl.querySelector('#pdRole');
      if (roleSel) roleSel.addEventListener('change', function (e) { state.role = e.target.value; state.shownLimit = PAGE_SIZE; paintList(); });
      rootEl.onclick = handle;
      rootEl.onkeydown = function (ev) { if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches && ev.target.matches('[data-pd-open]')) { ev.preventDefault(); handle(ev); } };
      return state.people;
    }
    return load().then(function (r) { return { state: state, reload: load, openSheet: openSheet, closeSheet: closeSheet, people: r }; });
  }

  var api = {
    ROLES: ROLES, esc: esc, roleLabel: roleLabel, signIn: signIn, filter: filter, rolesIn: rolesIn,
    rowHtml: rowHtml, sheetHtml: sheetHtml, recoveryForm: recoveryForm, hasRecovery: hasRecovery,
    cleanEmail: cleanEmail, resetTargetEmail: resetTargetEmail, rpcMsg: rpcMsg, mount: mount, CSS: CSS,
    MAX_KEEP: MAX_KEEP, PAGE_SIZE: PAGE_SIZE, PEOPLE_COLS: PEOPLE_COLS,
    slimPerson: slimPerson, takePeople: takePeople, fetchPeople: fetchPeople, listHtml: listHtml
  };
  root.LabTrakPeopleDirectory = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
