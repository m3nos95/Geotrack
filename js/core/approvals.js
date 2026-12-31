// ── Save email settings (admin) ────────────────────────────────
function getGmailCredentials() {
  const user = (localStorage.getItem('sl_gmail_from') || '').trim();
  const pass = (localStorage.getItem('sl_gmail_app_password') || '').replace(/\s+/g, '');
  return { user, pass };
}

function isValidAppPassword(pass) {
  return pass.replace(/\s+/g, '').length === 16;
}

function gmailSendReady() {
  const { user } = getGmailCredentials();
  return !!(db && user);
}

// ── Generate PDF from the rendered report element ───────────────
async function generateReportPdfBase64() {
  const subject = typeof approvalSubject === 'function' ? approvalSubject() : null;
  const reportEl = (subject && isConcreteApprovalRecord(subject))
    ? document.getElementById('crpt-output')
    : document.getElementById('lb44Output');
  if (!reportEl || !reportEl.innerHTML.trim()) return null;
  if (typeof html2pdf !== 'function') { console.warn('html2pdf not loaded'); return null; }
  await new Promise(r => requestAnimationFrame(r));
  try {
    const opt = {
      margin:      [0.35, 0.35, 0.35, 0.35],
      filename:    'report.pdf',
      image:       { type: 'jpeg', quality: 0.92 },
      html2canvas: { scale: 2, useCORS: true, logging: false, backgroundColor: '#ffffff' },
      jsPDF:       { unit: 'in', format: 'letter', orientation: 'portrait' },
    };
    const dataUri = await html2pdf().set(opt).from(reportEl).outputPdf('datauristring');
    return dataUri.split(',')[1]; // base64 only
  } catch (e) {
    console.error('PDF generation failed:', e);
    return null;
  }
}

// ── Auto-email report to project distribution list ─────────────

function buildReportEmailBody(sample, proj, rptType, conform) {
  const lines = [
    `A ${rptType} report has been completed in ${LT_TENANT.agencyShort} LabTrak.`,
    '',
    `Contract:        ${sample.contract || '—'}`,
    `Road / Project:  ${proj?.road || '—'}`,
    `Contractor:      ${proj?.contractor || sample.contractor || '—'}`,
  ];
  if (proj?.project_manager) lines.push(`Project Manager: ${proj.project_manager}`);
  lines.push(
    '',
    `Test No:      ${sample.test_no || '—'}`,
    `Date Sampled: ${sample.date_sampled ? labtrakFormatDate(sample.date_sampled) : '—'}`,
    `Date Tested:  ${labtrakFormatDate(sample.date_tested || labtrakTodayISO())}`,
    `Material:     ${sample.material_type || '—'}`,
    `Location:     ${sample.location || '—'}`,
    '',
    `Result: ${conform}`,
    '',
    `Reported by:  ${sample.reported_by || '—'}`,
    '',
    '─────────────────────────────────────────',
    ('Automated notification from ' + LT_TENANT.agencyShort + ' LabTrak.'),
    'Open LabTrak to view the full report and print/save as PDF to attach.',
    '(Configure Gmail in Settings → Auto-Email for automatic PDF attachment.)'
  );
  return lines.join('\n');
}

function openReportMailto(dist, subject, body) {
  const mailto = `mailto:${encodeURIComponent(dist)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  window.location.href = mailto;
}

async function parseInvokeError(err) {
  if (!err) return 'Email send failed';
  const ctx = err.context;
  if (ctx) {
    const readBody = (fn) => {
      const r = typeof ctx.clone === 'function' ? ctx.clone() : ctx;
      return fn(r);
    };
    try {
      const body = await readBody(r => r.json());
      if (body?.error) return String(body.error);
      if (body?.message) return String(body.message);
    } catch { /* not JSON */ }
    try {
      const text = await readBody(r => r.text());
      if (text?.trim()) return text.trim();
    } catch { /* ignore */ }
  }
  const msg = err.message || String(err);
  if (/^Edge Function returned a non-2xx/i.test(msg)) {
    return 'Edge function returned an error — check Supabase function logs';
  }
  return msg;
}

function formatEmailSendError(msg) {
  if (!msg) return 'Email send failed';
  const text = String(msg);
  if (/535|badcredentials|username and password not accepted|rejected the app password/i.test(text)) {
    const { user, pass } = getGmailCredentials();
    const hint = pass
      ? 'The saved app password may be wrong — it must be 16 characters from Google App Passwords, not your regular Gmail password.'
      : 'Set GMAIL_APP_PASSWORD in Supabase Edge Function Secrets, or enter a 16-character App Password in Settings and Save.';
    return `Gmail rejected login for ${user || 'your account'}. ${hint}`;
  }
  if (/GMAIL_USER|GMAIL_APP_PASSWORD|not configured/i.test(text)) {
    return 'Gmail not configured — add address and app password in Settings → Auto-Email';
  }
  if (/not found|404|requested function|does not exist/i.test(text) && !/non-2xx/i.test(text)) {
    return 'send-report-email edge function not deployed — deploy from supabase/functions/send-report-email';
  }
  return text;
}
function reportEmailResult(sample) {
  if (sample && isCompactionApprovalRecord(sample)) {
    const rows = (parseDensityData(sample.density_data).rows || []).filter(row => row && (row.pct_comp || row.comp_req));
    if (!rows.length) return 'PENDING REVIEW';
    const failed = rows.some(row => row.pct_comp && row.comp_req && parseFloat(row.pct_comp) < parseFloat(row.comp_req));
    return failed ? 'DOES NOT CONFORM' : 'CONFORMS';
  }
  const verdict = sampleReportConforms(sample);
  if (verdict === false) return 'DOES NOT CONFORM';
  if (verdict === true) return 'CONFORMS';
  return 'NOT JUDGED';
}

async function autoEmailReport(sample) {
  if (!sample) return false;
  const proj = (allProjects || []).find(p =>
    p.contract && sample.contract &&
    p.contract.toLowerCase() === sample.contract.toLowerCase()
  );
  const dist = (proj?.email_distribution || '').trim();
  if (!dist) return false;  // no distribution configured — skip silently

  const mat = sampleApprovalMaterial(sample);
  const rptType = mat === 'aggregate' ? 'Aggregate Sieve Analysis'
    : mat === 'compaction' ? 'LB-68 Field Density'
    : mat === 'concrete' ? 'Concrete Strength Report'
    : 'LB-44 Soil Analysis';
  // Match the printed report. A stored value of "auto" only means the result
  // is calculated from the lab data — it is not a pass.
  const conform = reportEmailResult(sample);

  const subject  = `LabTrak Report – ${sample.contract || 'Contract'} – ${sample.test_no || sample.id} – ${conform}`;
  const filename = `LabTrak_${(sample.test_no || sample.id).replace(/[^a-zA-Z0-9_-]/g,'_')}_${(sample.contract||'Report').replace(/[^a-zA-Z0-9_-]/g,'_')}.pdf`;
  const toList   = dist.split(',').map(e => e.trim()).filter(Boolean);
  const { user: gmailUser, pass: gmailAppPassword } = getGmailCredentials();

  if (!gmailSendReady()) {
    showToast('Gmail not configured — add your Gmail address in Settings → Auto-Email', 'error');
    return false;
  }

  showToast('Generating PDF…', 'info');
  const pdfBase64 = await generateReportPdfBase64();
  if (!pdfBase64) {
    showToast('PDF generation failed — check console for details', 'error');
    return false;
  }

  showToast('Sending email via Gmail…', 'info');
  try {
    const invokeBody = {
      to:             toList.join(', '),
      subject,
      filename,
      pdfBase64,
      gmailUser,
      reportType:     rptType,
      contract:       sample.contract       || '—',
      testNo:         sample.test_no        || '—',
      material:       sample.material_type  || '—',
      location:       sample.location       || '—',
      dateSampled:    sample.date_sampled ? labtrakFormatDate(sample.date_sampled) : '—',
      dateTested:     labtrakFormatDate(sample.date_tested || labtrakTodayISO()),
      result:         conform,
      reportedBy:     sample.reported_by    || '—',
      road:           proj?.road            || '—',
      contractor:     proj?.contractor      || sample.contractor || '—',
      projectManager: proj?.project_manager || null,
    };
    if (isValidAppPassword(gmailAppPassword)) invokeBody.gmailAppPassword = gmailAppPassword;

    const { data, error } = await db.functions.invoke('send-report-email', { body: invokeBody });
    if (error) throw error;
    if (data?.error) throw new Error(data.error);
    const n = toList.length;
    showToast(`Report emailed to ${n} recipient${n !== 1 ? 's' : ''} ✓`, 'success');
    return true;
  } catch (e) {
    console.error('Email error:', e);
    const parsed = await parseInvokeError(e);
    showToast('Email failed: ' + formatEmailSendError(parsed), 'error');
    return false;
  }
}

function emailCurrentReport() {
  const sample = slCurrentSample || currentSample;
  if (!sample) return;
  if (typeof openReportSendPreview === 'function') {
    openReportSendPreview(sample, { mode: 'resend' });
    return;
  }
  autoEmailReport(sample);
}

// ── Returns true if the current user can approve reports ──────────
function canApproveReports() {
  if (!currentUser) return false;
  if (currentUser.role === 'admin') return true;
  return !!(currentUser.can_approve_reports);
}

// ── Update approval badge + dashboard banner ───────────────────
let _refreshApprovalBadgeInFlight = null;
async function refreshApprovalBadge() {
  if (_refreshApprovalBadgeInFlight) return _refreshApprovalBadgeInFlight;
  _refreshApprovalBadgeInFlight = (async () => {
  const badge  = document.getElementById('approvalBadge');
  const banner = document.getElementById('approvalAlertBanner');
  const text   = document.getElementById('approvalAlertText');

  const isApprover = canApproveReports();

  // Hide everything if user can't approve
  if (!isApprover) {
    if (badge)  badge.style.display  = 'none';
    if (banner) banner.style.display = 'none';
    return;
  }

  await ensureApprovalRoutes();

  // Lab reports, compaction sign-off, and concrete reports this person can act on.
  let mine = await collectMyApprovalQueue();

  // Fall back to a direct query when the in-memory lab list has not caught up
  if (!mine.some(sample => isSoilLabSample(sample)) && db && !(typeof _samplesCloudComplete !== 'undefined' && _samplesCloudComplete && (allSamples || []).length)) {
    try {
      const data = await fetchAllLabtrakRows(() => db.from('samples')
        .select('id, dist_status, dist_submitted_by, test_category, dist_approved_by, record_kind, sample_type, status, deleted_at')
        .is('deleted_at', null));
      (data || []).filter(sample => isSoilLabSample(sample) && reportAwaitingMyApproval(sample)).forEach(sample => {
        if (!mine.some(item => item.id === sample.id)) mine.push(sample);
      });
    } catch(e) { /* silent */ }
  }

  const count = mine.length;
  if (count > 0) {
    // Rail badge
    if (badge) {
      badge.textContent  = count > 9 ? '9+' : String(count);
      badge.style.display = '';
    }
    // Dashboard banner
    if (banner) banner.style.display = '';
    if (text)   text.textContent = approvalBannerText(mine);
  } else {
    if (badge)  badge.style.display  = 'none';
    if (banner) banner.style.display = 'none';
  }
  })().finally(() => { _refreshApprovalBadgeInFlight = null; });
  return _refreshApprovalBadgeInFlight;
}

// Show/hide toolbar buttons based on dist status and user role
function refreshReportEmailBtn(sample) {
  const btn        = document.getElementById('rpt-email-btn');
  const appBtn     = document.getElementById('rpt-approve-btn');
  const rejBtn     = document.getElementById('rpt-reject-btn');
  const pendNotice = document.getElementById('rpt-pending-notice');
  const appNotice  = document.getElementById('rpt-approved-notice');

  const proj = (allProjects || []).find(p =>
    p.contract && sample?.contract &&
    p.contract.toLowerCase() === sample.contract.toLowerCase()
  );
  const globalInternal = typeof scGetInternalConfig === 'function' ? (scGetInternalConfig().emails || []) : [];
  const hasDist    = !!(proj?.email_distribution?.trim() || globalInternal.length || proj?.project_manager || sample?.supplied_by || sample?.source);
  const status     = sample?.dist_status;
  if (!_approvalRoutes) {
    if (appBtn) appBtn.style.display = 'none';
    if (rejBtn) rejBtn.style.display = 'none';
    ensureApprovalRoutes().then(() => refreshReportEmailBtn(sample));
    return;
  }
  const turn       = sample ? approvalTurn(sample) : null;
  const isPending  = !!turn;
  const isApproved = status === 'approved';
  const isApprover = canApproveReports() && canApproveThisReport(sample);
  const compaction = isCompactionApprovalRecord(sample);
  const concrete = isConcreteApprovalRecord(sample);

  // Resend stays with the lab. Field techs only read the finished report.
  const fieldReader = currentUser?.role === 'field' || currentUser?.role === 'pm' || currentUser?.role === 'consultant';
  if (btn) btn.style.display = (!fieldReader && !concrete && hasDist && isApproved && gmailSendReady()) ? '' : 'none';
  const editBtn = document.getElementById('rpt-soillab-edit-btn');
  if (editBtn && (compaction || concrete || !roleCanUseSoilModule())) editBtn.style.display = 'none';

  const approveLabel = turn?.kind === 'section'
    ? (compaction ? 'Sign off' : 'Approve')
    : turn?.kind === 'final' ? 'Final approval and send'
    : 'Approve and send';
  if (appBtn) {
    appBtn.style.display = (!concrete && isPending && isApprover) ? '' : 'none';
    appBtn.textContent = approveLabel;
  }
  if (rejBtn) rejBtn.style.display = (!concrete && isPending && isApprover) ? '' : 'none';
  const crptWrap = document.getElementById('crpt-approval');
  const crptApprove = document.getElementById('crpt-approve-btn');
  const crptReject = document.getElementById('crpt-reject-btn');
  const crptPending = document.getElementById('crpt-pending-notice');
  const crptApproved = document.getElementById('crpt-approved-notice');
  if (crptWrap) crptWrap.style.display = concrete && (isPending || isApproved) ? '' : 'none';
  if (crptApprove) {
    crptApprove.style.display = (concrete && isPending && isApprover) ? '' : 'none';
    crptApprove.textContent = approveLabel;
  }
  if (crptReject) crptReject.style.display = (concrete && isPending && isApprover) ? '' : 'none';
  if (crptPending) {
    crptPending.style.display = concrete && isPending ? '' : 'none';
    if (concrete && isPending) crptPending.textContent = approvalNoticeText(sample);
  }
  if (crptApproved) {
    crptApproved.style.display = concrete && isApproved ? '' : 'none';
    if (concrete && isApproved) {
      const who = sample?.dist_approved_by ? ` by ${sample.dist_approved_by}` : '';
      crptApproved.textContent = `Approved and distributed${who}.`;
    }
  }

  if (pendNotice) {
    pendNotice.style.display = (!concrete && isPending) ? '' : 'none';
    if (!concrete && isPending) pendNotice.textContent = approvalNoticeText(sample);
  }
  if (appNotice) {
    appNotice.style.display = isApproved ? '' : 'none';
    if (isApproved) {
      const who = sample?.dist_approved_by ? ` by ${sample.dist_approved_by}` : '';
      appNotice.textContent = `Approved and distributed${who}.`;
    }
  }
  if (typeof scLoadReportSendLog === 'function') scLoadReportSendLog(sample);
}

// ── Approve report and fire the email ─────────────────────────────
async function slApproveForDistribution() {
  const subject = approvalSubject();
  if (!subject) return;
  await ensureApprovalRoutes();
  const decision = approvalDecision(subject);
  if (!decision.ok) {
    showToast('This report is waiting for someone else.', 'error');
    refreshReportEmailBtn(subject);
    return;
  }
  const approvedBy = currentUser?.name || 'Admin';
  const approvedAt = new Date().toISOString();
  const patch = decision.email
    ? { dist_status: 'approved', dist_approved_by: approvedBy, dist_approved_at: approvedAt }
    : { dist_status: 'pending_final', dist_approved_by: approvedBy };
  const updated = await writeApprovalStatus(subject, patch);
  if (!updated) return;
  const kind = sampleApprovalMaterial(updated);
  const onSamples = !updated._approvalTable || updated._approvalTable === 'samples';
  if (onSamples) {
    logSampleHistory({
      sampleId: updated.id,
      testNo: updated.test_no,
      action: decision.email ? 'dist_approved' : 'dist_section_approved',
      details: { approved_by: approvedBy, stage: decision.stage },
    });
  }
  if (kind === 'compaction' || kind === 'concrete') _approvalTarget = updated;
  else _approvalTarget = null;
  slCurrentSample = updated;
  currentSample = updated;
  if (onSamples) allSamples = allSamples.map(s => s.id === updated.id ? { ...s, ...updated } : s);

  refreshReportEmailBtn(updated);
  refreshApprovalBadge();

  // Soil and aggregate stay on the printed report. Compaction and concrete
  // are already on their own report, which has no lab worksheet to reload.
  if (kind !== 'compaction' && kind !== 'concrete') await slViewReport();

  if (!decision.email) {
    const finalName = approverNameById(decision.finalApproverId) || 'the final approver';
    const verb = kind === 'compaction' ? 'Signed off' : 'Reviewed';
    showToast(`${verb}. Waiting for ${finalName} for final approval and distribution.`, 'success');
    return;
  }

  if ((kind === 'soil' || kind === 'aggregate') && db) {
    const { data: freshSample } = await db.from('samples').select('*').eq('id', updated.id).single();
    await srcSyncFromSample(freshSample || updated);
  }

  showToast(decision.stage === 'final' ? 'Final approval recorded — review recipients before sending' : 'Report approved — review recipients before sending', 'success');
  if (typeof openReportSendPreview === 'function') {
    await openReportSendPreview(updated, { mode: 'approve' });
  } else {
    await autoEmailReport(updated);
  }
}


// ─────────────────────────────────────────────────────────────────

// ── Reject modal ───────────────────────────────────────────────────
function slOpenRejectModal() {
  if (!approvalSubject()) return;
  const commentEl = document.getElementById('slRejectComment');
  if (commentEl) commentEl.value = '';
  document.getElementById('slRejectModal').classList.add('open');
}

async function slSubmitRejection() {
  const subject = approvalSubject();
  if (!subject) return;
  await ensureApprovalRoutes();
  if (!canApproveThisReport(subject)) {
    showToast('This report is waiting for someone else.', 'error');
    return;
  }
  const comment = (document.getElementById('slRejectComment')?.value || '').trim();
  const reason = comment || '(No reason provided)';
  const updated = await writeApprovalStatus(subject, {
    dist_status: 'rejected',
    dist_rejected_reason: reason,
    dist_approved_by: null,
    dist_approved_at: null,
  });
  if (!updated) return;
  const kind = sampleApprovalMaterial(updated);
  const onSamples = !updated._approvalTable || updated._approvalTable === 'samples';
  if (onSamples) {
    logSampleHistory({ sampleId: updated.id, testNo: updated.test_no, action: 'dist_rejected', details: { reason } });
    allSamples = allSamples.map(s => s.id === updated.id ? { ...s, ...updated } : s);
  }
  _approvalTarget = (kind === 'compaction' || kind === 'concrete') ? updated : null;
  slCurrentSample = updated;
  currentSample = updated;

  document.getElementById('slRejectModal').classList.remove('open');
  refreshReportEmailBtn(updated);
  refreshApprovalBadge();
  showToast(kind === 'compaction' ? 'Compaction sent back.' : 'Report rejected. The technician will see it on the next load.', 'info');
  if (kind === 'concrete' || kind === 'compaction') return;
  switchView('soillab');
}
// ── Approval paths ─────────────────────────────────────────────
// Each section has its own two-step path: a section reviewer, then the
// person who gives final approval and sends the email.
// Soil and aggregate lab reports — including bags Field Control collects —
// stay on the soil path. Compaction sign-off is the field path.
// Stored in lab_spec_config id "approval_routes" so every browser shares it.
const APPROVAL_ROUTE_STORAGE_KEY = 'labtrak_approval_routes';
const APPROVAL_ROUTE_ROW_ID = 'approval_routes';
const APPROVAL_PATHS = [
  {
    id: 'soil-aggregate',
    materials: ['soil', 'aggregate'],
    title: 'Soil and aggregate',
    note: 'Lab reports, including soil and aggregate bags Field Control collects. Those lab tests still go through the soil lab.',
    sectionHelp: 'This person approves the lab report. The email still waits.',
  },
  {
    id: 'concrete',
    materials: ['concrete'],
    title: 'Concrete',
    note: 'Concrete strength reports, once a cylinder has been broken.',
    sectionHelp: 'This person approves the strength report. The email still waits.',
  },
  {
    id: 'field-compaction',
    materials: ['compaction'],
    title: 'Field control compaction',
    note: 'LB-68 compaction sign-off. Lab bags collected in the field stay on the soil and aggregate path.',
    sectionHelp: 'This person signs off the compaction. The email still waits.',
  },
];
let _approvalRoutes = null;
let _approvalRoutesPromise = null;
let _approvalTarget = null;

function approvalEsc(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

function findUserByName(users, fullName) {
  const want = String(fullName || '').trim().toLowerCase();
  if (!want) return null;
  const list = users || [];
  const exact = list.find(u => String(u.name || '').trim().toLowerCase() === want);
  if (exact) return exact;
  const parts = want.split(/\s+/);
  if (parts.length < 2) return null;
  const hits = list.filter(u => {
    const name = String(u.name || '').trim().toLowerCase();
    return name.startsWith(parts[0] + ' ') && name.endsWith(' ' + parts[parts.length - 1]);
  });
  return hits.length === 1 ? hits[0] : null;
}

function defaultApprovalRoute(users) {
  const section = findUserByName(users, 'Aaron Wieczorek');
  const finalApprover = findUserByName(users, 'Jay Evans');
  return {
    id: 'soil-aggregate',
    materials: ['soil', 'aggregate'],
    section_approver_id: section?.id || '',
    final_approver_id: finalApprover?.id || '',
  };
}

function approvalPathDef(id) {
  return APPROVAL_PATHS.find(path => path.id === id) || null;
}

function normalizeApprovalRoutes(raw) {
  const list = Array.isArray(raw?.routes) ? raw.routes : [];
  const byId = {};
  list.forEach(route => {
    const mats = [...new Set((route?.materials || []).map(m => String(m || '').toLowerCase()))];
    let key = String(route?.id || '');
    if (!approvalPathDef(key)) {
      if (mats.includes('concrete')) key = 'concrete';
      else if (mats.includes('compaction')) key = 'field-compaction';
      else if (mats.includes('soil') || mats.includes('aggregate')) key = 'soil-aggregate';
      else return;
    }
    const def = approvalPathDef(key);
    let materials;
    if (key === 'soil-aggregate') {
      materials = mats.filter(m => m === 'soil' || m === 'aggregate');
      if (!materials.length) materials = ['soil', 'aggregate'];
    } else {
      materials = def.materials.slice();
    }
    byId[key] = {
      id: key,
      materials,
      section_approver_id: String(route?.section_approver_id || ''),
      final_approver_id: String(route?.final_approver_id || ''),
    };
  });
  return {
    routes: APPROVAL_PATHS.map(def => byId[def.id] || {
      id: def.id,
      materials: def.materials.slice(),
      section_approver_id: '',
      final_approver_id: '',
    }),
  };
}

function approvalRouteReady(route) {
  return !!(route && route.section_approver_id && route.final_approver_id && route.materials?.length);
}

function isCompactionApprovalRecord(sample) {
  if (!sample || sample.deleted_at) return false;
  if (sample._approvalKind === 'compaction') return true;
  if (sample.sample_type === 'nuclear_placeholder' || sample.sample_type === 'aggregate_placeholder') return false;
  if (sample.record_kind === 'linked' || sample.record_kind === 'lab_sample') return false;
  if (sample.sample_type === 'Field Control' && sample.record_kind !== 'density_test') return false;
  if (sample.record_kind === 'density_test' || sample.sample_type === 'density_test') return true;
  if (sample.status === 'density') return true;
  if (sample._fc_table === 'field_tests' || sample._approvalTable === 'field_tests') return true;
  if (sample.field_workflow === 'density_only') return true;
  return false;
}

function isConcreteApprovalRecord(sample) {
  if (!sample) return false;
  if (sample._approvalKind === 'concrete' || sample._queueKind === 'concrete') return true;
  if (String(sample.test_category || '').toLowerCase() === 'concrete') return true;
  if (Array.isArray(sample.cylinders) && (sample.testNo || sample.pourLocation || sample.mixDesign)) return true;
  return false;
}

function sampleApprovalMaterial(sample) {
  if (isCompactionApprovalRecord(sample)) return 'compaction';
  if (isConcreteApprovalRecord(sample)) return 'concrete';
  const cat = String(sample?.test_category || 'soil').trim().toLowerCase();
  if (cat === 'aggregate') return 'aggregate';
  if (cat === 'soil' || cat === '') return 'soil';
  return cat;
}

function routeForSample(sample) {
  const material = sampleApprovalMaterial(sample);
  return (_approvalRoutes?.routes || []).find(route => approvalRouteReady(route) && route.materials.includes(material)) || null;
}

function distStatusAwaitingApproval(status) {
  return status === 'pending_review' || status === 'pending_final';
}

function approvalTurn(sample) {
  if (!sample) return null;
  const route = routeForSample(sample);
  if (route) {
    if (sample.dist_status === 'pending_review') return { kind: 'section', route };
    if (sample.dist_status === 'pending_final') return { kind: 'final', route };
    return null;
  }
  if (sample.dist_status === 'pending_review') return { kind: 'legacy', route: null };
  return null;
}

function approverNameById(id) {
  if (!id) return '';
  const user = (_stUsersCache || []).find(u => u.id === id);
  return user?.name || '';
}

function ensureApprovalRoutes() {
  if (_approvalRoutes && (_approvalRoutes.routes || []).some(approvalRouteReady)) {
    return Promise.resolve(_approvalRoutes);
  }
  if (!_approvalRoutesPromise) {
    _approvalRoutesPromise = loadApprovalRoutes().catch(err => {
      _approvalRoutesPromise = null;
      throw err;
    });
  }
  return _approvalRoutesPromise;
}

async function loadApprovalRoutes() {
  let fromDb = null;
  if (db) {
    try {
      const { data, error } = await db.from('lab_spec_config').select('config').eq('id', APPROVAL_ROUTE_ROW_ID).maybeSingle();
      if (!error && data?.config) fromDb = normalizeApprovalRoutes(data.config);
    } catch (e) { console.warn('loadApprovalRoutes:', e); }
  }
  if (fromDb?.routes?.some(approvalRouteReady)) {
    _approvalRoutes = fromDb;
    try { localStorage.setItem(APPROVAL_ROUTE_STORAGE_KEY, JSON.stringify(fromDb)); } catch (e) {}
    return _approvalRoutes;
  }
  try {
    const raw = localStorage.getItem(APPROVAL_ROUTE_STORAGE_KEY);
    if (raw) {
      const local = normalizeApprovalRoutes(JSON.parse(raw));
      if (local.routes.some(approvalRouteReady)) {
        _approvalRoutes = local;
        return _approvalRoutes;
      }
    }
  } catch (e) {}
  const users = await getUsers();
  const route = defaultApprovalRoute(users);
  _approvalRoutes = { routes: [route] };
  if (approvalRouteReady(route)) {
    try { localStorage.setItem(APPROVAL_ROUTE_STORAGE_KEY, JSON.stringify(_approvalRoutes)); } catch (e) {}
    if (db) await persistApprovalRoutes(_approvalRoutes, { quiet: true });
  }
  return _approvalRoutes;
}

async function persistApprovalRoutes(doc, opts) {
  const norm = normalizeApprovalRoutes(doc);
  const soil = norm.routes.find(route => route.id === 'soil-aggregate');
  if (!soil?.materials?.length) {
    if (!opts?.quiet) showToast('Choose soil, aggregate, or both.', 'error');
    return false;
  }
  _approvalRoutes = norm;
  _approvalRoutesPromise = Promise.resolve(norm);
  try { localStorage.setItem(APPROVAL_ROUTE_STORAGE_KEY, JSON.stringify(norm)); } catch (e) {}
  if (!db) {
    if (!opts?.quiet) showToast('Approval paths saved on this browser. Connect to share them with everyone.', 'info');
    return true;
  }
  try {
    const { error } = await db.from('lab_spec_config').upsert({
      id: APPROVAL_ROUTE_ROW_ID,
      config: norm,
      updated_at: new Date().toISOString(),
      updated_by: currentUser?.name || currentUser?.id || '',
    }, { onConflict: 'id' });
    if (error) throw error;
    return true;
  } catch (e) {
    console.warn('persistApprovalRoutes:', e);
    if (!opts?.quiet) showToast('Could not save the approval paths: ' + (e.message || e), 'error');
    return false;
  }
}

function approvalSubject() {
  return _approvalTarget || slCurrentSample || currentSample || null;
}

function parseDensityData(value) {
  if (!value) return {};
  if (typeof value === 'string') {
    try { return JSON.parse(value) || {}; } catch (e) { return {}; }
  }
  return (typeof value === 'object') ? { ...value } : {};
}

function compactionApprovalSample(record) {
  if (!record) return null;
  const onFieldTest = record._approvalTable === 'field_tests'
    || record._fc_table === 'field_tests'
    || !!record.field_workflow;
  const approval = parseDensityData(record.density_data).approval || {};
  return {
    ...record,
    _approvalKind: 'compaction',
    _approvalTable: onFieldTest ? 'field_tests' : 'samples',
    test_no: record.test_no || record.testNo || '',
    contract: record.contract || '',
    dist_status: onFieldTest ? (approval.status || null) : (record.dist_status || null),
    dist_submitted_by: onFieldTest ? (approval.submitted_by || '') : (record.dist_submitted_by || ''),
    dist_approved_by: onFieldTest ? (approval.approved_by || null) : (record.dist_approved_by || null),
    dist_approved_at: onFieldTest ? (approval.approved_at || null) : (record.dist_approved_at || null),
    dist_rejected_reason: onFieldTest ? (approval.rejected_reason || null) : (record.dist_rejected_reason || null),
  };
}


function approvalPatchToStamp(record, patch) {
  return {
    status: patch.dist_status,
    submitted_by: Object.prototype.hasOwnProperty.call(patch, 'dist_submitted_by') ? patch.dist_submitted_by : (record.dist_submitted_by || ''),
    approved_by: Object.prototype.hasOwnProperty.call(patch, 'dist_approved_by') ? patch.dist_approved_by : (record.dist_approved_by || null),
    approved_at: Object.prototype.hasOwnProperty.call(patch, 'dist_approved_at') ? patch.dist_approved_at : (record.dist_approved_at || null),
    rejected_reason: Object.prototype.hasOwnProperty.call(patch, 'dist_rejected_reason') ? patch.dist_rejected_reason : (record.dist_rejected_reason || null),
  };
}

let _approvalFieldTestsCache = { at: 0, rows: null };
async function writeApprovalStatus(record, patch) {
  if (!record) return null;
  const table = record._approvalTable || 'samples';
  if (table === 'concrete') {
    const setId = record._concreteSetId || record.id;
    const sets = loadConcreteSets();
    const set = sets.find(item => item.id === setId);
    if (!set) return null;
    set.approval = approvalPatchToStamp(concreteApprovalSample(set), patch);
    set.updatedAt = new Date().toISOString();
    saveConcreteSets(sets);
    syncConcreteSetToCloud(set).catch(e => console.warn('concrete approval sync:', e));
    return concreteApprovalSample(set);
  }
  if (table === 'field_tests') {
    const density = parseDensityData(record.density_data);
    density.approval = approvalPatchToStamp(record, patch);
    const { error } = await dbWrite('field_tests', 'update', { density_data: density }, record.id);
    if (error) {
      showToast('Sign-off update failed: ' + (error.message || error), 'error');
      return null;
    }
    _approvalFieldTestsCache.at = 0;
    fcCacheRecord('field_tests', record.id, { density_data: density });
    if (currentDensitySample && currentDensitySample.id === record.id) currentDensitySample.density_data = density;
    return compactionApprovalSample({ ...record, density_data: density, _fc_table: 'field_tests', _approvalTable: 'field_tests' });
  }
  if (!db) { showToast('Not connected to database', 'error'); return null; }
  const body = pickSampleRowUpdates(patch);
  const { data, error } = await db.from('samples').update(body).eq('id', record.id).select('*').single();
  if (error) {
    showToast('Approval update failed: ' + error.message, 'error');
    return null;
  }
  const updated = { ...record, ...data, lab_data: normalizeLabData(data.lab_data) };
  if (isCompactionApprovalRecord(updated)) {
    updated._approvalKind = 'compaction';
    updated._approvalTable = 'samples';
  }
  upsertAllSample(updated);
  if (currentDensitySample && currentDensitySample.id === updated.id) {
    currentDensitySample = { ...currentDensitySample, ...updated };
  }
  return updated;
}

async function queueCompactionApproval(record) {
  if (!record || typeof fcHasDensityData !== 'function' || !fcHasDensityData(record)) return null;
  if (record.record_kind === 'linked' || record.record_kind === 'lab_sample') return null;
  if (record.sample_type === 'Field Control' && record.record_kind !== 'density_test') return null;
  const sample = compactionApprovalSample(record);
  if (!sample || sampleApprovalMaterial(sample) !== 'compaction') return null;
  await ensureApprovalRoutes();
  const route = routeForSample(sample);
  if (!approvalRouteReady(route)) return null;
  if (sample.dist_status === 'pending_review' || sample.dist_status === 'pending_final' || sample.dist_status === 'approved') {
    return { record: sample, newlyQueued: false };
  }
  const updated = await writeApprovalStatus(sample, {
    dist_status: 'pending_review',
    dist_submitted_by: currentUser?.id || '',
    dist_approved_by: null,
    dist_approved_at: null,
    dist_rejected_reason: null,
  });
  if (!updated) return null;
  refreshApprovalBadge();
  const sectionName = approverNameById(route.section_approver_id);
  showToast(sectionName ? `Compaction queued for ${sectionName} to sign off.` : 'Compaction queued for sign-off.', 'success');
  return { record: updated, newlyQueued: true };
}


async function collectMyApprovalQueue() {
  await ensureApprovalRoutes();
  const mine = (allSamples || []).filter(sample => isSoilLabSample(sample) && reportAwaitingMyApproval(sample));
  (allSamples || []).filter(isCompactionApprovalRecord).forEach(sample => {
    const shaped = compactionApprovalSample(sample);
    if (shaped && reportAwaitingMyApproval(shaped) && !mine.some(item => item.id === shaped.id)) mine.push(shaped);
  });
  if (db && approvalRouteReady((_approvalRoutes?.routes || []).find(route => route.id === 'field-compaction'))) {
    try {
      let data;
      if (_approvalFieldTestsCache.at && Date.now() - _approvalFieldTestsCache.at < 20000) {
        data = _approvalFieldTestsCache.rows;
      } else {
        data = await fetchAllLabtrakRows(() => db.from('field_tests')
          .select('id,test_no,contract,location,material_type,date_sampled,test_category,density_data,field_workflow,status,sampled_by')
          .not('density_data', 'is', null));
        _approvalFieldTestsCache = { at: Date.now(), rows: data || [] };
      }
      (data || []).forEach(row => {
        const shaped = compactionApprovalSample({ ...row, _fc_table: 'field_tests' });
        if (shaped && reportAwaitingMyApproval(shaped) && !mine.some(item => item.id === shaped.id)) mine.push(shaped);
      });
    } catch (e) { console.warn('compaction approval queue:', e); }
  }
  if (approvalRouteReady((_approvalRoutes?.routes || []).find(route => route.id === 'concrete'))) {
    try {
      const pull = refreshConcreteSetsIfConnected();
      if (pull && typeof pull.then === 'function') await pull;
    } catch (e) {}
    (typeof loadConcreteSets === 'function' ? loadConcreteSets() : []).forEach(set => {
      const shaped = concreteApprovalSample(set);
      if (shaped && reportAwaitingMyApproval(shaped)) mine.push(shaped);
    });
  }
  return mine;
}

async function openCompactionReport(record) {
  let row = record;
  const table = record?._approvalTable === 'field_tests' || record?._fc_table === 'field_tests' ? 'field_tests' : 'samples';
  if (table === 'field_tests') {
    const fresh = await fcFetchRecord(record.id, 'field_tests');
    if (fresh) row = fresh;
  } else {
    const fresh = await fetchSample(record.id);
    if (fresh) row = { ...fresh, _fc_table: 'samples' };
  }
  const sample = compactionApprovalSample(row);
  currentDensitySample = { ...row, _fc_table: sample._approvalTable };
  const data = parseDensityData(row.density_data);
  await renderLB68(row, data);
  _approvalTarget = sample;
  slCurrentSample = sample;
  currentSample = sample;
  switchView('report');
  const editBtn = document.getElementById('rpt-soillab-edit-btn');
  if (editBtn) editBtn.style.display = 'none';
  syncReportChrome();
  refreshReportEmailBtn(sample);
}


function reportAwaitingMyApproval(sample) {
  return !!(sample && distStatusAwaitingApproval(sample.dist_status) && canApproveThisReport(sample));
}

function approvalBannerText(mine) {
  const count = mine.length;
  const word = count === 1 ? 'report' : 'reports';
  const finals = mine.filter(sample => approvalTurn(sample)?.kind === 'final').length;
  const sections = mine.filter(sample => approvalTurn(sample)?.kind === 'section').length;
  if (finals && !sections) return `${count} ${word} waiting for your final approval and distribution.`;
  if (sections && !finals) return `${count} ${word} waiting for your review. Email is not sent until final approval.`;
  return `${count} ${word} waiting for your approval.`;
}

function approvalNoticeText(sample) {
  const turn = approvalTurn(sample);
  if (!turn) return 'Waiting for approval.';
  const mine = canApproveThisReport(sample);
  if (turn.kind === 'legacy') {
    return mine ? 'Your approval sends the email.' : 'Waiting for approval before the email is sent.';
  }
  const sectionName = approverNameById(turn.route.section_approver_id) || 'the section reviewer';
  const finalName = approverNameById(turn.route.final_approver_id) || 'the final approver';
  if (turn.kind === 'section') {
    if (sampleApprovalMaterial(sample) === 'compaction') {
      return mine
        ? `Your sign-off. Approving sends this to ${finalName}. The email is not sent yet.`
        : `Waiting for ${sectionName} to sign off. The email is not sent until ${finalName} gives final approval.`;
    }
    return mine
      ? `Your review. Approving sends this to ${finalName}. The email is not sent yet.`
      : `Waiting for ${sectionName}. The email is not sent until ${finalName} gives final approval.`;
  }
  const reviewed = sample.dist_approved_by ? `${sample.dist_approved_by} already reviewed it. ` : '';
  return mine
    ? `${reviewed}Your final approval sends the email.`
    : `${reviewed}Waiting for ${finalName} for final approval and distribution.`;
}

function approvalDecision(sample) {
  if (!canApproveReports() || !canApproveThisReport(sample)) return { ok: false };
  const turn = approvalTurn(sample);
  if (!turn) return { ok: false };
  if (turn.kind === 'section') {
    return { ok: true, email: false, stage: 'section', finalApproverId: turn.route.final_approver_id };
  }
  return { ok: true, email: true, stage: turn.kind, finalApproverId: '' };
}

// Reports that are not on an approval path still use technician assignments.
function legacyCanApproveThisReport(sample) {
  if (!currentUser) return false;
  const myAssignments = currentUser.assigned_tech_ids || [];
  const submittedBy   = sample?.dist_submitted_by || '';
  if (myAssignments.length) return myAssignments.includes(submittedBy);

  const claimedByOthers = new Set();
  (_stUsersCache || []).forEach(user => {
    if (user.id === currentUser.id) return;
    if (user.role !== 'admin' && !user.can_approve_reports) return;
    (user.assigned_tech_ids || []).forEach(id => claimedByOthers.add(id));
  });
  if (submittedBy && claimedByOthers.has(submittedBy)) return false;
  return true;
}

function canApproveThisReport(sample) {
  if (!currentUser || !sample) return false;
  const isApprover = currentUser.role === 'admin' || currentUser.can_approve_reports;
  if (!isApprover) return false;
  const turn = approvalTurn(sample);
  if (!turn) return false;
  if (turn.kind === 'section') return currentUser.id === turn.route.section_approver_id;
  if (turn.kind === 'final') return currentUser.id === turn.route.final_approver_id;
  return legacyCanApproveThisReport(sample);
}
