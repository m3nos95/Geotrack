// ════════════════════════════════════════════════════════════════
// SOURCE COMPANIES, CONTACTS & PER-SOURCE REPORT DISTRIBUTION
// ════════════════════════════════════════════════════════════════

let scCompanies = [];
let scContacts = [];
let scCompanyMap = [];
let scLoaded = false;
let scSelectedCompanyId = null;
let scFilterMode = 'all'; // 'all' | 'unconfirmed' | 'no_contact'
let scSearchQuery = '';
let scPreviewState = null;
const _scPmEmailCache = {};

const SC_INTERNAL_STORAGE_KEY = 'st_report_internal_dist';
const SC_PENDING_EMAIL_QUEUE_KEY = 'st_pending_report_emails';

function scEsc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function scNormalizeKey(name) {
  return String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function scParseEmailList(raw) {
  const arr = Array.isArray(raw) ? raw : String(raw || '').split(/[,;\n\r]+/);
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    const email = String(item || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
    if (seen.has(email)) continue;
    seen.add(email);
    out.push(email);
  }
  return out;
}

function scIsMissingTable(err) {
  const c = String((err && err.code) || '');
  const m = String((err && (err.message || err.details || err.hint)) || err || '');
  return c === 'PGRST205' || c === '42P01' || /does not exist|could not find the table/i.test(m);
}

function scGetInternalConfig() {
  try {
    const raw = localStorage.getItem(SC_INTERNAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        emails: scParseEmailList(parsed.emails || ''),
        ccLabOnSourceCopies: parsed.ccLabOnSourceCopies !== false,
      };
    }
  } catch (e) {}
  return { emails: [], ccLabOnSourceCopies: true };
}

function scWriteInternalConfigLocal(cfg) {
  const clean = {
    emails: scParseEmailList(cfg?.emails || ''),
    ccLabOnSourceCopies: cfg?.ccLabOnSourceCopies !== false,
  };
  try { localStorage.setItem(SC_INTERNAL_STORAGE_KEY, JSON.stringify(clean)); } catch (e) {}
  return clean;
}

async function scLoadInternalConfig() {
  const local = scGetInternalConfig();
  if (typeof sharedOfficeLoad === 'function') {
    try {
      const remote = await sharedOfficeLoad('report_internal_distribution');
      if (remote && (remote.emails !== undefined || remote.ccLabOnSourceCopies !== undefined)) {
        return scWriteInternalConfigLocal(remote);
      }
    } catch (e) {}
  }
  return local;
}

function scSaveInternalConfig(cfg) {
  const clean = scWriteInternalConfigLocal(cfg);
  if (typeof sharedOfficeSave === 'function') {
    sharedOfficeSave('report_internal_distribution', {
      emails: clean.emails.join(', '),
      ccLabOnSourceCopies: clean.ccLabOnSourceCopies,
    });
  }
  return clean;
}

function scInternalDomains() {
  const domains = new Set();
  const cfg = scGetInternalConfig();
  cfg.emails.forEach(e => {
    const d = e.split('@')[1];
    if (d) domains.add(d.toLowerCase());
  });
  if (typeof LT_TENANT !== 'undefined' && LT_TENANT && LT_TENANT.emailPlaceholder) {
    const d = String(LT_TENANT.emailPlaceholder).split('@')[1];
    if (d) domains.add(d.toLowerCase());
  }
  return Array.from(domains);
}

function scFindExternalProjectEmails(projects) {
  const allowed = new Set(scInternalDomains());
  const flagged = [];
  (projects || []).forEach(p => {
    if (!p || p.deleted_at || !p.email_distribution) return;
    scParseEmailList(p.email_distribution).forEach(email => {
      const domain = (email.split('@')[1] || '').toLowerCase();
      const isInternal = allowed.has(domain) || domain.endsWith('.gov');
      if (!isInternal) {
        flagged.push({
          projectId: p.id || null,
          contract: p.contract || '',
          road: p.road || '',
          email,
        });
      }
    });
  });
  return flagged;
}

function scSampleSourceName(sample) {
  if (!sample) return '';
  const isAgg = sample.test_category === 'aggregate';
  return String(isAgg ? (sample.supplied_by || sample.source || '') : (sample.source || sample.supplied_by || '')).trim();
}

function scResolveSampleCompany(sample) {
  const rawSource = scSampleSourceName(sample);
  if (!rawSource) return { company: null, rawSource: '', stockpileKey: '', reason: 'no_source_on_sample' };
  const key = scNormalizeKey(rawSource);
  const activeCompanies = (scCompanies || []).filter(c => c && c.active !== false);
  const byId = new Map(activeCompanies.map(c => [String(c.id), c]));

  const mapHit = (scCompanyMap || []).find(m => m && scNormalizeKey(m.stockpile_key) === key);
  if (mapHit && byId.has(String(mapHit.company_id))) {
    return { company: byId.get(String(mapHit.company_id)), rawSource, stockpileKey: key, reason: 'mapped' };
  }
  const direct = activeCompanies.find(c => scNormalizeKey(c.name_key || c.name) === key);
  if (direct) {
    return { company: direct, rawSource, stockpileKey: key, reason: 'direct_company' };
  }
  return { company: null, rawSource, stockpileKey: key, reason: 'unmapped_source' };
}

function scActiveContactsForCompany(companyId) {
  if (!companyId) return [];
  return (scContacts || []).filter(c => c && c.active !== false && String(c.company_id) === String(companyId));
}

async function scResolveProjectPmEmail(proj) {
  const mgr = String(proj?.project_manager || '').trim();
  if (!mgr) return null;
  if (Object.prototype.hasOwnProperty.call(_scPmEmailCache, mgr)) return _scPmEmailCache[mgr];
  if (!db || typeof db.rpc !== 'function') return null;
  try {
    const { data, error } = await db.rpc('st_project_pm_email', { p_manager: mgr });
    if (error) return null;
    const email = (data && typeof data === 'string' && data.includes('@')) ? data.trim().toLowerCase() : null;
    _scPmEmailCache[mgr] = email;
    return email;
  } catch (e) {
    return null;
  }
}

async function scLoadAll(force) {
  if (scLoaded && !force) return { ok: true };
  await scLoadInternalConfig();
  if (!db) return { ok: false, missing: false };
  try {
    const [cRes, ctRes, mRes] = await Promise.all([
      db.from('source_companies').select('*').order('name'),
      db.from('source_contacts').select('*').order('name'),
      db.from('source_company_map').select('*').order('stockpile_location'),
    ]);
    if (cRes.error && scIsMissingTable(cRes.error)) {
      scLoaded = false;
      return { ok: false, missing: true };
    }
    if (cRes.error) return { ok: false, error: cRes.error.message };
    scCompanies = cRes.data || [];
    scContacts = ctRes.data || [];
    scCompanyMap = mRes.data || [];
    scLoaded = true;
    scUpdateSourcesNoContactBadge();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e && e.message ? e.message : e) };
  }
}

function scUpdateSourcesNoContactBadge() {
  const badge = document.getElementById('src-companies-badge');
  if (!badge) return;
  const activeCompanies = (scCompanies || []).filter(c => c && c.active !== false);
  const noContactCount = activeCompanies.filter(c => scActiveContactsForCompany(c.id).length === 0).length;
  if (noContactCount > 0) {
    badge.textContent = String(noContactCount) + ' no contact';
    badge.style.display = '';
  } else {
    badge.style.display = 'none';
  }
}

// ── External email audit helper (Settings + Project modal + Companies) ───────

function scRenderExternalEmailAudit(containerId) {
  const el = document.getElementById(containerId);
  if (!el) return;
  const projects = typeof allProjects !== 'undefined' ? allProjects : [];
  const flagged = scFindExternalProjectEmails(projects);
  if (!flagged.length) {
    el.innerHTML = '';
    el.style.display = 'none';
    return;
  }
  el.style.display = '';
  const rows = flagged.slice(0, 12).map(f => `
    <div class="sc-audit-row">
      <div class="sc-audit-info">
        <strong>${scEsc(f.email)}</strong>
        <span>${scEsc(f.contract || 'Project')}${f.road ? ' · ' + scEsc(f.road) : ''}</span>
      </div>
      <div class="sc-audit-actions">
        <button type="button" class="sc-btn sc-btn-sm" onclick="scRemoveExternalFromProject('${scEsc(f.projectId || '')}','${scEsc(f.email)}','${scEsc(containerId)}')">Remove from project</button>
      </div>
    </div>
  `).join('');
  const more = flagged.length > 12 ? `<div class="sc-muted" style="margin-top:6px;">+${flagged.length - 12} more external address(es)</div>` : '';
  el.innerHTML = `
    <div class="sc-warn-banner">
      <div class="sc-warn-title">External emails found in project distribution (${flagged.length})</div>
      <div class="sc-warn-desc">Contractor and source emails should not live in project info, or they receive every source's reports. Remove them from project info and add them under Source Companies instead.</div>
      <div class="sc-audit-list">${rows}</div>
      ${more}
      ${containerId !== 'sc-companies-audit' ? '<div style="margin-top:8px;"><button type="button" class="sc-btn sc-btn-sm sc-btn-primary" onclick="srcOpenCompaniesScreen()">Open Source Companies</button></div>' : ''}
    </div>
  `;
}

async function scRemoveExternalFromProject(projectId, email, containerId) {
  if (!projectId || !email || !db) return;
  const projects = typeof allProjects !== 'undefined' ? allProjects : [];
  const proj = projects.find(p => String(p.id) === String(projectId));
  if (!proj) return;
  const remaining = scParseEmailList(proj.email_distribution || '').filter(e => e !== email.toLowerCase());
  const nextVal = remaining.join(', ');
  const { error } = await db.from('projects').update({ email_distribution: nextVal || null }).eq('id', projectId);
  if (error) {
    if (typeof showToast === 'function') showToast('Could not update project: ' + error.message, 'error');
    return;
  }
  proj.email_distribution = nextVal;
  if (typeof showToast === 'function') showToast('Removed ' + email + ' from ' + (proj.contract || 'project'), 'success');
  scRenderExternalEmailAudit(containerId);
  scRenderExternalEmailAudit('sl_external_email_audit');
  scRenderExternalEmailAudit('sc-companies-audit');
}

function scCheckProjectEmailInput() {
  const input = document.getElementById('proj_email_dist');
  const warn = document.getElementById('proj_email_external_warn');
  if (!input || !warn) return;
  const flagged = scFindExternalProjectEmails([{ id: 'draft', contract: '', email_distribution: input.value }]);
  if (flagged.length) {
    warn.textContent = 'External email detected (' + flagged.map(f => f.email).join(', ') + '). Keep project info for internal staff only — add source contacts in Approved Sources → Source Companies.';
    warn.style.display = '';
  } else {
    warn.textContent = '';
    warn.style.display = 'none';
  }
}

// ── Offline queue for report emails ──────────────────────────────────────────

function scReadPendingEmailQueue() {
  try {
    const raw = localStorage.getItem(SC_PENDING_EMAIL_QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) { return []; }
}

function scWritePendingEmailQueue(items) {
  try { localStorage.setItem(SC_PENDING_EMAIL_QUEUE_KEY, JSON.stringify(items || [])); } catch (e) {}
}

function scQueuePendingReportEmail(item) {
  const q = scReadPendingEmailQueue();
  q.push({ ...item, queuedAt: new Date().toISOString() });
  scWritePendingEmailQueue(q);
}

async function scFlushPendingReportEmails() {
  if (!navigator.onLine || !db) return;
  const q = scReadPendingEmailQueue();
  if (!q.length) return;
  const remaining = [];
  let sentCount = 0;
  for (const job of q) {
    try {
      const { data, error } = await db.functions.invoke('send-report-email', { body: job.invokeBody });
      if (error || data?.error) throw new Error(data?.error || error?.message || 'Send failed');
      sentCount++;
    } catch (e) {
      remaining.push(job);
    }
  }
  scWritePendingEmailQueue(remaining);
  if (sentCount > 0 && typeof showToast === 'function') {
    showToast('Sent ' + sentCount + ' queued report email' + (sentCount !== 1 ? 's' : '') + ' ✓', 'success');
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { scFlushPendingReportEmails(); });
}

// ── Report Send Preview Modal ────────────────────────────────────────────────

async function openReportSendPreview(sample, opts) {
  if (!sample) return false;
  const mode = (opts && opts.mode) || 'approve';
  const resendOf = (opts && opts.resendOf) || null;
  const onlyVersion = (opts && opts.onlyVersion) || null;

  const modal = document.getElementById('rpt-send-preview-modal');
  const bodyEl = document.getElementById('rpt-send-preview-body');
  if (!modal || !bodyEl) {
    if (typeof autoEmailReport === 'function') return autoEmailReport(sample);
    return false;
  }

  bodyEl.innerHTML = '<div class="sc-muted" style="padding:18px 0;">Loading recipients and source company…</div>';
  modal.style.display = 'flex';

  const loadRes = await scLoadAll();
  const cfg = scGetInternalConfig();
  const proj = (typeof allProjects !== 'undefined' ? allProjects : []).find(p =>
    p.contract && sample.contract &&
    p.contract.toLowerCase() === sample.contract.toLowerCase()
  );

  const globalLab = cfg.emails || [];
  const projInternal = scParseEmailList(proj?.email_distribution || '');
  const pmEmail = await scResolveProjectPmEmail(proj);
  const internalTo = scParseEmailList([
    ...globalLab,
    ...projInternal,
    ...(pmEmail ? [pmEmail] : []),
  ]);

  const resolved = scResolveSampleCompany(sample);
  const company = resolved.company;
  const sourceContacts = company ? scActiveContactsForCompany(company.id) : [];
  const sourceTo = scParseEmailList(sourceContacts.map(c => c.email));

  const mat = typeof sampleApprovalMaterial === 'function' ? sampleApprovalMaterial(sample) : 'soil';
  const rptType = mat === 'aggregate' ? 'Aggregate Sieve Analysis'
    : mat === 'compaction' ? 'LB-68 Field Density'
    : mat === 'concrete' ? 'Concrete Strength Report'
    : 'LB-44 Soil Analysis';
  const conform = typeof reportEmailResult === 'function' ? reportEmailResult(sample) : '—';
  const subject = `LabTrak Report – ${sample.contract || 'Contract'} – ${sample.test_no || sample.id} – ${conform}`;
  const filename = `LabTrak_${String(sample.test_no || sample.id || 'Report').replace(/[^a-zA-Z0-9_-]/g,'_')}_${String(sample.contract || 'Report').replace(/[^a-zA-Z0-9_-]/g,'_')}.pdf`;

  scPreviewState = {
    sample,
    proj,
    mode,
    resendOf,
    rptType,
    conform,
    subject,
    filename,
    globalLab,
    projInternal,
    pmEmail,
    internalTo,
    resolved,
    company,
    sourceContacts,
    sourceTo,
    ccLabOnSource: cfg.ccLabOnSourceCopies !== false,
    checkInternal: onlyVersion ? (onlyVersion === 'internal') : internalTo.length > 0,
    checkSource: onlyVersion ? (onlyVersion === 'source' && sourceTo.length > 0) : sourceTo.length > 0,
    tablesMissing: !!loadRes.missing,
  };

  scRenderSendPreview();
  return true;
}

function scRenderSendPreview() {
  const st = scPreviewState;
  const bodyEl = document.getElementById('rpt-send-preview-body');
  const sendBtn = document.getElementById('rpt-send-confirm-btn');
  if (!st || !bodyEl) return;

  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  const gmailOk = typeof gmailSendReady === 'function' ? gmailSendReady() : true;

  const internalChips = st.internalTo.map(email => {
    const isPm = st.pmEmail && email === st.pmEmail;
    const isGlobal = st.globalLab.includes(email);
    const tag = isPm ? 'PM' : (isGlobal ? 'Lab' : 'Project');
    return `<span class="sc-chip">${scEsc(email)} <em class="sc-chip-tag">${tag}</em></span>`;
  }).join('');

  let sourceBodyHtml = '';
  if (st.tablesMissing) {
    sourceBodyHtml = `<div class="sc-warn-inline">Source contacts SQL not installed yet. Run <code>20261231_sos_source_contacts.sql</code> in Supabase to enable per-source copies.</div>`;
  } else if (!st.company) {
    const rawNote = st.resolved.rawSource
      ? `Sample source "<strong>${scEsc(st.resolved.rawSource)}</strong>" is not mapped to a Source Company yet.`
      : 'This sample has no source or pit recorded.';
    sourceBodyHtml = `
      <div class="sc-warn-inline">
        <strong>No source company: source not emailed</strong><br>
        ${rawNote} Internal recipients still receive the report.
        <div style="margin-top:6px;"><button type="button" class="sc-btn sc-btn-sm" onclick="srcOpenCompaniesScreen()">Map in Source Companies</button></div>
      </div>
    `;
  } else if (!st.sourceTo.length) {
    sourceBodyHtml = `
      <div class="sc-bad-inline">
        <strong>No contact on file for ${scEsc(st.company.name)} — source not emailed</strong><br>
        Add an active contact on this company so they receive their own copy.
        <div style="margin-top:6px;"><button type="button" class="sc-btn sc-btn-sm" onclick="srcOpenCompaniesScreen('${scEsc(st.company.id)}')">Add contact for ${scEsc(st.company.name)}</button></div>
      </div>
    `;
  } else {
    const sourceChips = st.sourceContacts.map(c =>
      `<span class="sc-chip">${scEsc(c.email)}${c.name ? ' <em class="sc-chip-tag">' + scEsc(c.name) + '</em>' : ''}</span>`
    ).join('');
    const ccPreview = st.ccLabOnSource && st.globalLab.length
      ? st.globalLab.map(e => `<span class="sc-chip sc-chip-muted">${scEsc(e)}</span>`).join('')
      : '<span class="sc-muted">None</span>';
    sourceBodyHtml = `
      <div class="sc-pv-line"><span class="sc-lbl">Company:</span> <strong>${scEsc(st.company.name)}</strong></div>
      <div class="sc-pv-line"><span class="sc-lbl">To:</span> <div class="sc-chips">${sourceChips}</div></div>
      <div class="sc-pv-line" style="margin-top:6px;">
        <label class="sc-check-row">
          <input type="checkbox" id="sc-pv-cc-lab" ${st.ccLabOnSource ? 'checked' : ''} onchange="scTogglePreviewCc(this.checked)">
          <span>CC internal lab distribution (${st.globalLab.length})</span>
        </label>
        <div class="sc-chips" style="margin-top:4px;">${ccPreview}</div>
      </div>
      <div class="sc-privacy-note">Sent as a separate email to ${scEsc(st.company.name)} only. Other companies and contractors are never copied.</div>
    `;
  }

  const notices = [];
  if (isOffline) {
    notices.push('<div class="sc-warn-inline"><strong>You are offline.</strong> Confirm will queue the selected email(s) on this device and send them automatically once you reconnect.</div>');
  } else if (!gmailOk) {
    notices.push('<div class="sc-bad-inline"><strong>Gmail not configured.</strong> Add your Gmail address in Settings → Auto-Email before sending.</div>');
  }

  bodyEl.innerHTML = `
    <div class="sc-pv-summary">
      <div><span class="sc-lbl">Report</span><strong>${scEsc(st.rptType)} · Test ${scEsc(st.sample.test_no || '—')}</strong></div>
      <div><span class="sc-lbl">Contract</span><strong>${scEsc(st.sample.contract || '—')}</strong></div>
      <div><span class="sc-lbl">Result</span><strong>${scEsc(st.conform)}</strong></div>
      <div><span class="sc-lbl">PDF Attachment</span><strong>${scEsc(st.filename)}</strong></div>
    </div>
    ${notices.join('')}

    <div class="sc-version-card">
      <label class="sc-version-hdr">
        <input type="checkbox" id="sc-pv-chk-internal" ${st.checkInternal ? 'checked' : ''} ${!st.internalTo.length ? 'disabled' : ''} onchange="scTogglePreviewVersion('internal', this.checked)">
        <span class="sc-version-title">Internal copy (Lab list + PM)</span>
        <span class="sc-version-count">${st.internalTo.length} recipient${st.internalTo.length !== 1 ? 's' : ''}</span>
      </label>
      <div class="sc-version-body">
        ${st.internalTo.length
          ? `<div class="sc-chips">${internalChips}</div>`
          : '<div class="sc-muted">No internal lab list, project staff list, or PM email configured. Add one in Settings → Auto-Email or Project Info.</div>'}
      </div>
    </div>

    <div class="sc-version-card">
      <label class="sc-version-hdr">
        <input type="checkbox" id="sc-pv-chk-source" ${st.checkSource ? 'checked' : ''} ${!st.sourceTo.length ? 'disabled' : ''} onchange="scTogglePreviewVersion('source', this.checked)">
        <span class="sc-version-title">Source copy${st.company ? ' — ' + scEsc(st.company.name) : ''}</span>
        <span class="sc-version-count">${st.sourceTo.length ? (st.sourceTo.length + ' contact' + (st.sourceTo.length !== 1 ? 's' : '')) : 'Not sent'}</span>
      </label>
      <div class="sc-version-body">${sourceBodyHtml}</div>
    </div>
  `;

  if (sendBtn) {
    const count = (st.checkInternal && st.internalTo.length ? 1 : 0) + (st.checkSource && st.sourceTo.length ? 1 : 0);
    sendBtn.disabled = count === 0 || (!isOffline && !gmailOk);
    sendBtn.textContent = isOffline
      ? ('Queue ' + count + ' email' + (count !== 1 ? 's' : '') + ' for later')
      : ('Confirm & Send (' + count + ' email' + (count !== 1 ? 's' : '') + ')');
  }
}

function scTogglePreviewVersion(which, checked) {
  if (!scPreviewState) return;
  if (which === 'internal') scPreviewState.checkInternal = !!checked;
  if (which === 'source') scPreviewState.checkSource = !!checked;
  scRenderSendPreview();
}

function scTogglePreviewCc(checked) {
  if (!scPreviewState) return;
  scPreviewState.ccLabOnSource = !!checked;
  scRenderSendPreview();
}

function closeReportSendPreview() {
  const modal = document.getElementById('rpt-send-preview-modal');
  if (modal) modal.style.display = 'none';
  scPreviewState = null;
}

async function confirmReportSendPreview() {
  const st = scPreviewState;
  if (!st) return;
  const sendBtn = document.getElementById('rpt-send-confirm-btn');
  if (sendBtn) { sendBtn.disabled = true; sendBtn.textContent = 'Generating PDF…'; }

  const pdfBase64 = typeof generateReportPdfBase64 === 'function' ? await generateReportPdfBase64() : null;
  if (!pdfBase64) {
    if (typeof showToast === 'function') showToast('PDF generation failed — check console for details', 'error');
    if (sendBtn) sendBtn.disabled = false;
    scRenderSendPreview();
    return;
  }

  const { user: gmailUser, pass: gmailAppPassword } = typeof getGmailCredentials === 'function'
    ? getGmailCredentials() : { user: '', pass: '' };
  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;

  const baseBody = {
    subject:        st.subject,
    filename:       st.filename,
    pdfBase64,
    gmailUser,
    reportType:     st.rptType,
    contract:       st.sample.contract || '—',
    testNo:         st.sample.test_no || '—',
    material:       st.sample.material_type || '—',
    location:       st.sample.location || '—',
    dateSampled:    st.sample.date_sampled && typeof labtrakFormatDate === 'function' ? labtrakFormatDate(st.sample.date_sampled) : (st.sample.date_sampled || '—'),
    dateTested:     typeof labtrakFormatDate === 'function' ? labtrakFormatDate(st.sample.date_tested || labtrakTodayISO()) : (st.sample.date_tested || '—'),
    result:         st.conform,
    reportedBy:     st.sample.reported_by || '—',
    road:           st.proj?.road || '—',
    contractor:     st.proj?.contractor || st.sample.contractor || '—',
    projectManager: st.proj?.project_manager || null,
    sampleId:       st.sample.id || null,
    resendOf:       st.resendOf || null,
    sentBy:         (typeof currentUser !== 'undefined' && currentUser?.name) ? currentUser.name : null,
  };
  if (typeof isValidAppPassword === 'function' && isValidAppPassword(gmailAppPassword)) {
    baseBody.gmailAppPassword = gmailAppPassword;
  }

  const jobs = [];
  if (st.checkInternal && st.internalTo.length) {
    jobs.push({
      label: 'Internal copy',
      invokeBody: {
        ...baseBody,
        reportVersion: 'internal',
        to: st.internalTo.join(', '),
      },
    });
  }
  if (st.checkSource && st.sourceTo.length && st.company) {
    const ccList = st.ccLabOnSource ? st.globalLab : [];
    jobs.push({
      label: st.company.name + ' copy',
      invokeBody: {
        ...baseBody,
        reportVersion: 'source',
        companyId: st.company.id,
        to: st.sourceTo.join(', '),
        cc: ccList.join(', '),
      },
    });
  }

  if (isOffline) {
    jobs.forEach(j => scQueuePendingReportEmail(j));
    closeReportSendPreview();
    if (typeof showToast === 'function') {
      showToast('Queued ' + jobs.length + ' report email' + (jobs.length !== 1 ? 's' : '') + ' for when you are back online', 'info');
    }
    return;
  }

  if (sendBtn) sendBtn.textContent = 'Sending…';
  const results = [];
  for (const job of jobs) {
    try {
      const { data, error } = await db.functions.invoke('send-report-email', { body: job.invokeBody });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      results.push({ label: job.label, ok: true });
    } catch (e) {
      const parsed = typeof parseInvokeError === 'function' ? await parseInvokeError(e) : String(e && e.message ? e.message : e);
      const msg = typeof formatEmailSendError === 'function' ? formatEmailSendError(parsed) : parsed;
      results.push({ label: job.label, ok: false, error: msg });
    }
  }

  if (!st.tablesMissing && !st.checkSource && db) {
    const skipStatus = !st.company ? 'skipped_no_company' : (!st.sourceTo.length ? 'skipped_no_contact' : null);
    if (skipStatus) {
      try {
        await db.from('report_email_sends').insert({
          sample_id: st.sample.id || null,
          test_no: st.sample.test_no || null,
          contract: st.sample.contract || null,
          company_id: st.company ? st.company.id : null,
          company_name: st.company ? st.company.name : null,
          version: 'source',
          recipients_to: [],
          recipients_cc: [],
          subject: st.subject,
          status: skipStatus,
          error: skipStatus === 'skipped_no_company' ? 'No source company mapped' : 'No active contacts on file',
          sent_by: (typeof currentUser !== 'undefined' && currentUser?.name) ? currentUser.name : null,
        });
      } catch (e) {}
    }
  }

  const sampleRef = st.sample;
  closeReportSendPreview();

  const okCount = results.filter(r => r.ok).length;
  const failed = results.filter(r => !r.ok);
  if (typeof showToast === 'function') {
    if (!failed.length) {
      showToast('Sent ' + okCount + ' report email' + (okCount !== 1 ? 's' : '') + ' ✓', 'success');
    } else {
      showToast('Sent ' + okCount + ', failed ' + failed.length + ': ' + failed[0].label + ' (' + failed[0].error + ')', 'error');
    }
  }
  scLoadReportSendLog(sampleRef);
}

// ── Report Sent Log panel (below report toolbar, hidden in print) ────────────

async function scLoadReportSendLog(sample) {
  const wrap = document.getElementById('rpt-send-log-wrap');
  const body = document.getElementById('rpt-send-log-body');
  const countEl = document.getElementById('rpt-send-log-count');
  if (!wrap || !body) return;
  const role = typeof currentUser !== 'undefined' ? currentUser?.role : '';
  const isStaff = ['admin', 'section_admin', 'lab', 'field', 'concrete', 'hotmix', 'precast', 'chemlab'].includes(role);
  if (!sample || !db || !isStaff) {
    wrap.style.display = 'none';
    return;
  }
  try {
    let q = db.from('report_email_sends').select('*').order('sent_at', { ascending: false }).limit(25);
    if (sample.id) q = q.eq('sample_id', sample.id);
    else if (sample.test_no) q = q.eq('test_no', String(sample.test_no));
    else { wrap.style.display = 'none'; return; }
    const { data, error } = await q;
    if (error) {
      wrap.style.display = 'none';
      return;
    }
    const rows = data || [];
    wrap.style.display = '';
    if (countEl) countEl.textContent = String(rows.length);
    if (!rows.length) {
      body.innerHTML = '<div class="sc-muted" style="padding:8px 0;">No emails logged for this report yet.</div>';
      return;
    }
    body.innerHTML = `
      <table class="sc-log-table">
        <thead><tr><th>When</th><th>Version</th><th>To</th><th>CC</th><th>Status</th><th>Sent by</th><th></th></tr></thead>
        <tbody>
          ${rows.map(r => `
            <tr>
              <td>${r.sent_at ? scEsc(new Date(r.sent_at).toLocaleString()) : '—'}</td>
              <td>${r.version === 'internal' ? 'Internal (Lab + PM)' : ('Source · ' + scEsc(r.company_name || 'Unmapped'))}</td>
              <td>${(r.recipients_to || []).length ? scEsc(r.recipients_to.join(', ')) : '—'}</td>
              <td>${(r.recipients_cc || []).length ? scEsc(r.recipients_cc.join(', ')) : '—'}</td>
              <td><span class="sc-status-pill sc-st-${scEsc(r.status)}">${scEsc(scStatusLabel(r.status))}</span>${r.error ? '<div class="sc-muted" style="font-size:11px;">' + scEsc(r.error) + '</div>' : ''}</td>
              <td>${scEsc(r.sent_by || '—')}</td>
              <td><button type="button" class="sc-btn sc-btn-sm" onclick="scResendFromLog('${scEsc(r.id)}','${scEsc(r.version)}')">Resend</button></td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
  } catch (e) {
    wrap.style.display = 'none';
  }
}

function scStatusLabel(st) {
  if (st === 'sent') return 'Sent';
  if (st === 'failed') return 'Failed';
  if (st === 'skipped_no_company') return 'No company';
  if (st === 'skipped_no_contact') return 'No contact';
  return st || '—';
}

function scResendFromLog(sendId, version) {
  const sample = (typeof slCurrentSample !== 'undefined' && slCurrentSample) || (typeof currentSample !== 'undefined' && currentSample);
  if (!sample) return;
  openReportSendPreview(sample, { mode: 'resend', resendOf: sendId, onlyVersion: version });
}

// ── Source Companies & Contacts Screen ───────────────────────────────────────

async function srcOpenCompaniesScreen(preselectCompanyId) {
  const modal = document.getElementById('src-companies-modal');
  if (!modal) return;
  modal.style.display = 'flex';
  const listEl = document.getElementById('sc-company-list');
  const detailEl = document.getElementById('sc-company-detail');
  if (listEl) listEl.innerHTML = '<div class="sc-muted" style="padding:14px;">Loading companies…</div>';
  if (detailEl) detailEl.innerHTML = '';

  const res = await scLoadAll(true);
  if (res.missing) {
    if (listEl) listEl.innerHTML = '';
    if (detailEl) {
      detailEl.innerHTML = '<div class="sc-warn-inline"><strong>Migration required:</strong> Run <code>supabase/migrations/20261231_sos_source_contacts.sql</code> in the Supabase SQL Editor, then reopen this screen.</div>';
    }
    return;
  }
  if (!res.ok) {
    if (detailEl) detailEl.innerHTML = '<div class="sc-bad-inline">Could not load source companies: ' + scEsc(res.error || 'Unknown error') + '</div>';
    return;
  }
  if (preselectCompanyId) scSelectedCompanyId = preselectCompanyId;
  else if (!scSelectedCompanyId && scCompanies.length) scSelectedCompanyId = scCompanies[0].id;
  scRenderExternalEmailAudit('sc-companies-audit');
  scRenderCompaniesScreen();
}

function srcCloseCompaniesScreen() {
  const modal = document.getElementById('src-companies-modal');
  if (modal) modal.style.display = 'none';
}

function scSetCompanyFilter(mode) {
  scFilterMode = mode || 'all';
  scRenderCompaniesScreen();
}

function scSetCompanySearch(val) {
  scSearchQuery = String(val || '').trim().toLowerCase();
  scRenderCompaniesScreen();
}

function scSelectCompany(id) {
  scSelectedCompanyId = id;
  scRenderCompaniesScreen();
}

function scRenderCompaniesScreen() {
  const listEl = document.getElementById('sc-company-list');
  const summaryEl = document.getElementById('sc-companies-summary');
  if (!listEl) return;

  const active = (scCompanies || []).filter(c => c && c.active !== false);
  const unconfirmedCount = active.filter(c => !c.confirmed).length;
  const noContactCount = active.filter(c => scActiveContactsForCompany(c.id).length === 0).length;

  if (summaryEl) {
    summaryEl.textContent = `${active.length} companies · ${unconfirmedCount} unconfirmed · ${noContactCount} no contact`;
  }

  document.querySelectorAll('#src-companies-modal [data-sc-filter]').forEach(btn => {
    btn.classList.toggle('sc-pill-on', btn.getAttribute('data-sc-filter') === scFilterMode);
  });

  const filtered = active.filter(c => {
    const pits = (scCompanyMap || []).filter(m => String(m.company_id) === String(c.id));
    const contacts = scActiveContactsForCompany(c.id);
    if (scFilterMode === 'unconfirmed' && c.confirmed) return false;
    if (scFilterMode === 'no_contact' && contacts.length > 0) return false;
    if (scSearchQuery) {
      const hay = (c.name + ' ' + pits.map(p => p.stockpile_location).join(' ') + ' ' + contacts.map(x => x.email + ' ' + x.name).join(' ')).toLowerCase();
      if (!hay.includes(scSearchQuery)) return false;
    }
    return true;
  });

  if (!filtered.length) {
    listEl.innerHTML = '<div class="sc-muted" style="padding:16px;">No companies match your filter.</div>';
  } else {
    listEl.innerHTML = filtered.map(c => {
      const pits = (scCompanyMap || []).filter(m => String(m.company_id) === String(c.id));
      const contacts = scActiveContactsForCompany(c.id);
      const sel = String(c.id) === String(scSelectedCompanyId);
      return `
        <button type="button" class="sc-comp-item ${sel ? 'on' : ''}" onclick="scSelectCompany('${scEsc(c.id)}')">
          <div class="sc-comp-row">
            <span class="sc-comp-name">${scEsc(c.name)}</span>
            ${contacts.length
              ? `<span class="sc-badge-ok">${contacts.length} contact${contacts.length !== 1 ? 's' : ''}</span>`
              : '<span class="sc-badge-bad">No contact</span>'}
          </div>
          <div class="sc-comp-meta">
            <span>${pits.length} pit${pits.length !== 1 ? 's' : ''}</span>
            <span>·</span>
            <span>${c.confirmed ? 'Confirmed' : 'Unconfirmed'}</span>
          </div>
        </button>
      `;
    }).join('');
  }

  const current = active.find(c => String(c.id) === String(scSelectedCompanyId)) || filtered[0] || null;
  if (current) scSelectedCompanyId = current.id;
  scRenderCompanyDetail(current);
}

function scRenderCompanyDetail(company) {
  const el = document.getElementById('sc-company-detail');
  if (!el) return;
  if (!company) {
    el.innerHTML = '<div class="sc-muted" style="padding:20px;">Select a company or click "+ Add Company" to get started.</div>';
    return;
  }
  const pits = (scCompanyMap || []).filter(m => String(m.company_id) === String(company.id));
  const contacts = (scContacts || []).filter(c => String(c.company_id) === String(company.id));
  const activeContacts = contacts.filter(c => c.active !== false);
  const others = (scCompanies || []).filter(c => c && c.active !== false && String(c.id) !== String(company.id));

  const mappedKeys = new Set((scCompanyMap || []).map(m => scNormalizeKey(m.stockpile_key)));
  const allStockpiles = typeof srcStockpiles !== 'undefined' ? (srcStockpiles || []) : [];
  const unmappedPits = allStockpiles.filter(sp => sp && sp.name && !mappedKeys.has(scNormalizeKey(sp.name)));

  el.innerHTML = `
    <div class="sc-detail-hdr">
      <div>
        <h3 class="sc-detail-title">${scEsc(company.name)}</h3>
        <div class="sc-muted">${company.confirmed ? 'Confirmed company' : 'Seeded from Approved Sources — confirm or merge'}</div>
      </div>
      <div class="sc-detail-actions">
        ${!company.confirmed ? `<button type="button" class="sc-btn sc-btn-primary" onclick="scConfirmCompany('${scEsc(company.id)}')">Confirm</button>` : ''}
      </div>
    </div>

    ${others.length ? `
      <div class="sc-merge-bar">
        <span class="sc-lbl">Merge into another company:</span>
        <select id="sc-merge-target" class="sc-input" style="max-width:240px;">
          <option value="">Choose target company…</option>
          ${others.map(o => `<option value="${scEsc(o.id)}">${scEsc(o.name)}</option>`).join('')}
        </select>
        <button type="button" class="sc-btn sc-btn-sm" onclick="scMergeCompany('${scEsc(company.id)}')">Merge</button>
      </div>
    ` : ''}

    <div class="sc-section">
      <div class="sc-section-hdr">
        <h4>Contacts (${activeContacts.length} active)</h4>
      </div>
      ${!activeContacts.length ? '<div class="sc-bad-inline" style="margin-bottom:10px;"><strong>No contact on file.</strong> Source copies for ' + scEsc(company.name) + ' will not be emailed until an active contact is added.</div>' : ''}
      <div class="sc-contact-list">
        ${contacts.map(ct => `
          <div class="sc-contact-row ${ct.active === false ? 'inactive' : ''}">
            <div class="sc-contact-main">
              <strong>${scEsc(ct.email)}</strong>
              <span>${scEsc(ct.name || 'No name')}${ct.role ? ' · ' + scEsc(ct.role) : ''}</span>
            </div>
            <div class="sc-contact-btns">
              <button type="button" class="sc-btn sc-btn-sm" onclick="scToggleContactActive('${scEsc(ct.id)}', ${ct.active === false ? 'true' : 'false'})">${ct.active === false ? 'Activate' : 'Pause'}</button>
              <button type="button" class="sc-btn sc-btn-sm sc-btn-danger" onclick="scDeleteContact('${scEsc(ct.id)}')">Delete</button>
            </div>
          </div>
        `).join('')}
      </div>
      <form class="sc-add-contact" onsubmit="scAddContact(event, '${scEsc(company.id)}')">
        <input type="text" id="sc-ct-name" class="sc-input" placeholder="Contact name">
        <input type="email" id="sc-ct-email" class="sc-input" placeholder="email@company.com *" required>
        <input type="text" id="sc-ct-role" class="sc-input" placeholder="Role (e.g. QC Manager)">
        <button type="submit" class="sc-btn sc-btn-primary">+ Add Contact</button>
      </form>
    </div>

    <div class="sc-section">
      <div class="sc-section-hdr">
        <h4>Mapped Pits / Stockpiles (${pits.length})</h4>
      </div>
      ${pits.length ? `
        <div class="sc-pit-list">
          ${pits.map(p => `
            <div class="sc-pit-row">
              <span>${scEsc(p.stockpile_location || p.stockpile_key)}</span>
              <select class="sc-input sc-input-sm" onchange="scReassignPit('${scEsc(p.stockpile_key)}', this.value)">
                ${(scCompanies || []).filter(c => c.active !== false).map(o => `<option value="${scEsc(o.id)}" ${String(o.id) === String(company.id) ? 'selected' : ''}>${scEsc(o.name)}</option>`).join('')}
              </select>
            </div>
          `).join('')}
        </div>
      ` : '<div class="sc-muted">No pits mapped yet.</div>'}
      ${unmappedPits.length ? `
        <div class="sc-map-unmapped">
          <select id="sc-unmapped-pit" class="sc-input" style="max-width:280px;">
            <option value="">Map an unmapped pit…</option>
            ${unmappedPits.map(sp => `<option value="${scEsc(sp.name)}">${scEsc(sp.name)}</option>`).join('')}
          </select>
          <button type="button" class="sc-btn sc-btn-sm" onclick="scMapPitToCompany('${scEsc(company.id)}')">Map pit</button>
        </div>
      ` : ''}
    </div>

    <div class="sc-section">
      <div class="sc-section-hdr">
        <h4>Sent Report Log (${scEsc(company.name)})</h4>
      </div>
      <div id="sc-company-send-log" class="sc-muted">Loading send log…</div>
    </div>
  `;

  scLoadCompanySendLog(company.id);
}

async function scLoadCompanySendLog(companyId) {
  const el = document.getElementById('sc-company-send-log');
  if (!el || !db) return;
  try {
    const { data, error } = await db.from('report_email_sends')
      .select('*')
      .eq('company_id', companyId)
      .order('sent_at', { ascending: false })
      .limit(25);
    if (error) { el.textContent = 'Could not load log.'; return; }
    const rows = data || [];
    if (!rows.length) { el.textContent = 'No reports emailed to this company yet.'; return; }
    el.innerHTML = `
      <table class="sc-log-table">
        <thead><tr><th>When</th><th>Test No</th><th>Contract</th><th>To</th><th>Status</th><th>By</th></tr></thead>
        <tbody>
          ${rows.map(r => `
            <tr>
              <td>${r.sent_at ? scEsc(new Date(r.sent_at).toLocaleString()) : '—'}</td>
              <td>${scEsc(r.test_no || '—')}</td>
              <td>${scEsc(r.contract || '—')}</td>
              <td>${(r.recipients_to || []).length ? scEsc(r.recipients_to.join(', ')) : '—'}</td>
              <td><span class="sc-status-pill sc-st-${scEsc(r.status)}">${scEsc(scStatusLabel(r.status))}</span></td>
              <td>${scEsc(r.sent_by || '—')}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
  } catch (e) {
    el.textContent = 'Could not load log.';
  }
}

async function scPromptAddCompany() {
  const name = (prompt('New source company name:') || '').trim();
  if (!name || !db) return;
  const { data, error } = await db.from('source_companies').insert({
    name,
    confirmed: true,
    created_by: (typeof currentUser !== 'undefined' && currentUser?.name) ? currentUser.name : null,
  }).select('*').single();
  if (error) {
    if (typeof showToast === 'function') showToast('Add company failed: ' + error.message, 'error');
    return;
  }
  await scLoadAll(true);
  if (data?.id) scSelectedCompanyId = data.id;
  scRenderCompaniesScreen();
  if (typeof showToast === 'function') showToast(name + ' added ✓', 'success');
}

async function scConfirmCompany(companyId) {
  if (!db) return;
  const { error } = await db.from('source_companies').update({ confirmed: true, updated_at: new Date().toISOString() }).eq('id', companyId);
  if (error) { if (typeof showToast === 'function') showToast('Confirm failed: ' + error.message, 'error'); return; }
  await db.from('source_company_map').update({ confirmed: true }).eq('company_id', companyId);
  await scLoadAll(true);
  scRenderCompaniesScreen();
  if (typeof showToast === 'function') showToast('Company confirmed ✓', 'success');
}

async function scMergeCompany(fromId) {
  const targetId = document.getElementById('sc-merge-target')?.value;
  if (!targetId || targetId === fromId || !db) return;
  const fromComp = scCompanies.find(c => String(c.id) === String(fromId));
  const toComp = scCompanies.find(c => String(c.id) === String(targetId));
  if (!fromComp || !toComp) return;
  if (!confirm(`Merge "${fromComp.name}" into "${toComp.name}"? All mapped pits and contacts will move to "${toComp.name}".`)) return;

  await db.from('source_company_map').update({ company_id: targetId, confirmed: true }).eq('company_id', fromId);
  const moving = (scContacts || []).filter(c => String(c.company_id) === String(fromId));
  for (const ct of moving) {
    const res = await db.from('source_contacts').update({ company_id: targetId }).eq('id', ct.id);
    if (res.error) await db.from('source_contacts').delete().eq('id', ct.id);
  }
  await db.from('source_companies').delete().eq('id', fromId);
  await scLoadAll(true);
  scSelectedCompanyId = targetId;
  scRenderCompaniesScreen();
  if (typeof showToast === 'function') showToast(`Merged into ${toComp.name} ✓`, 'success');
}

async function scAddContact(ev, companyId) {
  ev.preventDefault();
  if (!db) return;
  const name = (document.getElementById('sc-ct-name')?.value || '').trim();
  const email = (document.getElementById('sc-ct-email')?.value || '').trim().toLowerCase();
  const role = (document.getElementById('sc-ct-role')?.value || '').trim();
  if (!email) return;
  const { error } = await db.from('source_contacts').insert({
    company_id: companyId,
    name,
    email,
    role,
    active: true,
    created_by: (typeof currentUser !== 'undefined' && currentUser?.name) ? currentUser.name : null,
  });
  if (error) {
    if (typeof showToast === 'function') showToast('Add contact failed: ' + error.message, 'error');
    return;
  }
  await scLoadAll(true);
  scRenderCompaniesScreen();
  if (typeof showToast === 'function') showToast('Contact added ✓', 'success');
}

async function scToggleContactActive(contactId, active) {
  if (!db) return;
  const { error } = await db.from('source_contacts').update({ active: !!active, updated_at: new Date().toISOString() }).eq('id', contactId);
  if (error) { if (typeof showToast === 'function') showToast('Update failed: ' + error.message, 'error'); return; }
  await scLoadAll(true);
  scRenderCompaniesScreen();
}

async function scDeleteContact(contactId) {
  if (!db || !confirm('Remove this contact?')) return;
  const { error } = await db.from('source_contacts').delete().eq('id', contactId);
  if (error) { if (typeof showToast === 'function') showToast('Delete failed: ' + error.message, 'error'); return; }
  await scLoadAll(true);
  scRenderCompaniesScreen();
}

async function scReassignPit(stockpileKey, newCompanyId) {
  if (!db || !stockpileKey || !newCompanyId) return;
  const { error } = await db.from('source_company_map').update({
    company_id: newCompanyId,
    confirmed: true,
    mapped_by: (typeof currentUser !== 'undefined' && currentUser?.name) ? currentUser.name : null,
    mapped_at: new Date().toISOString(),
  }).eq('stockpile_key', stockpileKey);
  if (error) { if (typeof showToast === 'function') showToast('Reassign failed: ' + error.message, 'error'); return; }
  await scLoadAll(true);
  scRenderCompaniesScreen();
  if (typeof showToast === 'function') showToast('Pit moved ✓', 'success');
}

async function scMapPitToCompany(companyId) {
  const pitName = document.getElementById('sc-unmapped-pit')?.value;
  if (!pitName || !db) return;
  const { error } = await db.from('source_company_map').upsert({
    stockpile_key: scNormalizeKey(pitName),
    stockpile_location: pitName,
    company_id: companyId,
    confirmed: true,
    mapped_by: (typeof currentUser !== 'undefined' && currentUser?.name) ? currentUser.name : null,
    mapped_at: new Date().toISOString(),
  }, { onConflict: 'stockpile_key' });
  if (error) { if (typeof showToast === 'function') showToast('Map pit failed: ' + error.message, 'error'); return; }
  await scLoadAll(true);
  scRenderCompaniesScreen();
  if (typeof showToast === 'function') showToast('Pit mapped ✓', 'success');
}
