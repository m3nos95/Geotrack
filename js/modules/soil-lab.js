/** True when a row belongs in Soil Lab queue / lab pending counts (excludes FC density stubs). */
function isSoilLabSample(s) {
  if (!s || s.deleted_at) return false;
  const Offline = labtrakOfflineApi();
  if (Offline && Offline.isDraftRow(s)) return false;
  if (s.record_kind === 'density_test') return false;
  if (s.sample_type === 'nuclear_placeholder' || s.sample_type === 'aggregate_placeholder' || s.sample_type === 'density_test') return false;
  if (s.status === 'density') return false;
  return true;
}

function filterSoilLabSamples(samples) {
  return (samples || []).filter(isSoilLabSample);
}

// Field techs can read finished soil and aggregate reports.
// The soil lab, its queue, and BoreLog stay with lab roles.
function roleCanUseSoilModule() {
  const role = currentUser?.role || '';
  if (!currentUser || role === 'admin') return true;
  if (role === 'section_admin' && !(currentUser.restricted_hubs && currentUser.restricted_hubs.length)) return true;
  const tabs = (currentUser.restricted_hubs && currentUser.restricted_hubs.length)
    ? currentUser.restricted_hubs
    : ((ROLE_DEFS[role] && ROLE_DEFS[role].tabs) || []);
  return tabs.includes('soillab') || tabs.includes('labhub');
}

function isFinalLabResult(s) {
  if (!isSoilLabSample(s) || s.status !== 'complete' || s.dist_status === 'rejected') return false;
  const cat = String(s.test_category || 'soil').toLowerCase();
  return cat === 'soil' || cat === 'aggregate' || cat === '';
}

function countPendingLabSamples(samples) {
  return filterSoilLabSamples(samples).filter(s => !s.status || s.status === 'pending').length;
}

/** Legacy FC density / placeholder rows — not real lab samples; safe to soft-delete. */
function isLabOrphanStub(s) {
  if (!s || s.deleted_at) return false;
  if (s.record_kind === 'density_test') return true;
  if (s.sample_type === 'nuclear_placeholder' || s.sample_type === 'aggregate_placeholder' || s.sample_type === 'density_test') return true;
  if (s.status === 'density') return true;
  return false;
}
let _slDeleteTarget = null;
let _slUndoTimer    = null;
function slReturnToSoilLab() {
  leaveReport();
}

function slReturnToSoilLabEdit() {
  if (!roleCanUseSoilModule()) { leaveReport(); return; }
  const btn = document.getElementById('rpt-soillab-edit-btn');
  if (btn) btn.style.display = 'none';
  if (!slCurrentSample) { switchView('soillab'); return; }
  switchView('soillab');
  slLoadSample(slCurrentSample.id, { edit: true });
}

function slCanDeleteFromQueue(s) {
  if (!currentUser || !s) return false;
  if (currentUser.role === 'admin') return true;
  if (canApproveReports() && slIsCorruptSample(s)) return true;
  const corrupt = slIsCorruptSample(s);
  const pending = !s.status || s.status === 'pending';
  return pending || corrupt;
}

function slIsCorruptSample(s) {
  if (!s) return false;
  const locked = s.status === 'complete' || s.dist_status === 'pending_review' || s.dist_status === 'pending_final';
  return locked && !sampleHasLabData(s);
}

async function slQueueDeleteSample(id, ev) {
  if (ev) { ev.stopPropagation(); ev.preventDefault(); }
  let s = (allSamples || []).find(x => x.id === id);
  if (!s) s = await fetchSample(id, { forceFresh: true });
  if (!s) { showToast('Sample not found', 'error'); return; }
  if (!slCanDeleteFromQueue(s)) {
    showToast('You do not have permission to delete this sample', 'error');
    return;
  }
  slCurrentSample = s;
  slDeleteSample();
}

function slReprintQrSlip() {
  if (!slCurrentSample) { showToast('No sample loaded', 'error'); return false; }
  return reprintSampleQrSlip(slCurrentSample.id, slCurrentSample);
}

function slShowBrokenSamplePanel(sample) {
  document.getElementById('sl_empty_state').style.display = 'none';
  const content = document.getElementById('sl_lab_content');
  content.style.display = 'flex';
  content.style.flexDirection = 'column';
  slSetMobileDetail(true);

  document.getElementById('sl_b_testno').textContent     = sample.test_no;
  document.getElementById('sl_b_contract').textContent   = sample.contract || '—';
  document.getElementById('sl_b_location').textContent   = sample.location || '—';
  document.getElementById('sl_b_material').textContent   = sample.material_type || '—';
  document.getElementById('sl_b_date').textContent       = fmtSoilDate(sample.date_sampled);
  document.getElementById('sl_b_sampled_by').textContent = sample.sampled_by || '—';

  applyLabWorkflowBadge(document.getElementById('sl_b_status_badge'), sample);
  labtrakSyncOpenQrButtons('sl_reprint_qr_btn', sample);

  document.getElementById('sl_soil_entry').style.display = 'none';
  document.getElementById('sl_agg_entry').style.display  = 'none';
  const chrome = document.getElementById('sl_entry_chrome');
  if (chrome) chrome.style.display = 'none';
  const broken = document.getElementById('sl_broken_notice');
  if (broken) broken.style.display = 'block';
  const doneBanner = document.getElementById('sl_already_done');
  if (doneBanner) doneBanner.style.display = 'none';

  const rptBtn = document.getElementById('sl_view_report_btn');
  if (rptBtn) rptBtn.style.display = 'none';
  slUpdateDeleteButton();
}

/** Reset corrupt / empty approval samples so the tech can re-enter data. */
async function slSendBackForReentry() {
  if (!slCurrentSample || !db) return;
  const target = slCurrentSample;
  const updates = {
    status: 'pending',
    dist_status: null,
    dist_submitted_by: null,
    dist_approved_by: null,
    dist_approved_at: null,
    dist_rejected_reason: null,
    lab_data: null,
  };
  const { error } = await db.from('samples').update(updates).eq('id', target.id);
  if (error) { showToast('Could not reset sample: ' + error.message, 'error'); return; }
  logSampleHistory({
    sampleId: target.id,
    testNo: target.test_no,
    action: 'sent_back_for_reentry',
    details: { reason: 'missing_lab_data' },
  });
  const updated = { ...target, ...updates };
  slCurrentSample = updated;
  currentSample = updated;
  upsertAllSample(updated);
  slRenderQueue();
  refreshApprovalBadge();
  showToast(`Sample ${target.test_no} sent back for lab re-entry`, 'success');
  slHideBrokenNotice();
  await slLoadSample(target.id);
}

function slHideBrokenNotice() {
  const broken = document.getElementById('sl_broken_notice');
  if (broken) broken.style.display = 'none';
  const chrome = document.getElementById('sl_entry_chrome');
  if (chrome) chrome.style.display = '';
}

// Display only: stored ISO dates (YYYY-MM-DD) shown as MM/DD/YYYY.
function fmtSoilDate(dateStr) {
  return labtrakFormatDate(dateStr, '—');
}

function slUpdateDeleteButton() {
  const section = document.getElementById('sl_delete_section');
  if (!section) return;
  const s = slCurrentSample;
  const canDelete = s && slCanDeleteFromQueue(s);
  section.style.display = canDelete ? 'block' : 'none';
}

function slDeleteSample() {
  if (!slCurrentSample) return;
  const modal = document.getElementById('sl-delete-modal');
  const label = document.getElementById('sl-delete-modal-id');
  if (label) {
    const parts = [slCurrentSample.test_no, slCurrentSample.contract, slCurrentSample.location || slCurrentSample.material_type].filter(Boolean);
    label.textContent = parts.join(' · ');
  }
  if (modal) modal.classList.add('open');
}

function slHideDeleteModal() {
  const modal = document.getElementById('sl-delete-modal');
  if (modal) modal.classList.remove('open');
}

async function slConfirmDelete() {
  if (!slCurrentSample || !db) return;
  slHideDeleteModal();
  const target = slCurrentSample;
  const testNo = target.test_no || 'Sample';

  const { error } = await db.from('samples').update({ deleted_at: new Date().toISOString() }).eq('id', target.id);
  if (error) { showToast('Delete failed: ' + error.message, 'error'); return; }
  logSampleHistory({ sampleId: target.id, testNo, action: 'soft_deleted' });

  dropSampleFromAllSamplesStore(target.id);
  if (typeof paintAllSamples === 'function') paintAllSamples();

  // Clear entry panel
  slCurrentSample = null;
  slHideBrokenNotice();
  const emptyState = document.getElementById('sl_empty_state');
  const labContent = document.getElementById('sl_lab_content');
  if (emptyState) emptyState.style.display = '';
  if (labContent) labContent.style.display = 'none';

  slRenderQueue();
  if (typeof updateTopbarStatus === 'function') updateTopbarStatus();
  if (typeof renderDashboard === 'function') renderDashboard();
  _slDeleteTarget = target;
  _showDeleteToast(testNo);
}

function _showDeleteToast(testNo) {
  if (_slUndoTimer) clearTimeout(_slUndoTimer);
  const t = document.getElementById('toast');
  t.innerHTML = '<i class="lti lti-trash" aria-hidden="true"></i> <strong>' + testNo + '</strong> deleted' +
    '<button class="undo-btn" onclick="slUndoDelete()">UNDO</button>';
  t.className = 'toast show';
  _slUndoTimer = setTimeout(function() {
    t.classList.remove('show');
    _slDeleteTarget = null;
  }, 6000);
}

async function slUndoDelete() {
  if (!_slDeleteTarget || !db) return;
  if (_slUndoTimer) clearTimeout(_slUndoTimer);
  document.getElementById('toast').classList.remove('show');
  const target = _slDeleteTarget;
  _slDeleteTarget = null;

  const { error } = await db.from('samples').update({ deleted_at: null }).eq('id', target.id);
  if (error) { showToast('Undo failed: ' + error.message, 'error'); return; }
  logSampleHistory({ sampleId: target.id, testNo: target.test_no, action: 'restored' });

  // Restore to in-memory array
  if (allSamples) allSamples.unshift(target);
  slRenderQueue();
  showToast('Restored — ' + (target.test_no || 'sample') + ' is back in queue', 'success');
}
// ══════════════════════════════════════════════════════════════
let slCurrentSample  = null;
let slStatusFilter   = 'pending'; // 'active' | 'pending' | 'archive'
let slCatFilter      = 'all';   // 'all' | 'soil' | 'aggregate'
let slMineFilter     = 'all';   // 'all' | 'mine'
let slLastLabData    = null;

// ── Mobile layout: queue ↔ sample detail ─────────────────────
const SL_MOBILE_BREAK = 768;
let _slResizeTimer;

function slIsMobileLayout() {
  return window.innerWidth <= SL_MOBILE_BREAK;
}

function slSetMobileDetail(on) {
  const layout = document.querySelector('#soillab-view .soillab-layout');
  if (!layout) return;
  if (!slIsMobileLayout()) {
    layout.classList.remove('sl-mobile-detail');
    return;
  }
  layout.classList.toggle('sl-mobile-detail', !!on);
}

function slBackToQueue(opts) {
  opts = opts || {};
  if (!opts.skipHistory && slIsMobileLayout() && document.querySelector('#soillab-view .soillab-layout')?.classList.contains('sl-mobile-detail')) {
    navPushCurrent();
  }
  slSetMobileDetail(false);
  const panel = document.getElementById('sl_entry_panel');
  if (panel) panel.scrollTop = 0;
}

function slSyncMobileLayout() {
  const soillab = document.getElementById('soillab-view');
  if (!soillab || !soillab.classList.contains('active')) return;
  if (!slIsMobileLayout()) {
    slSetMobileDetail(false);
    return;
  }
  const hasSample = slCurrentSample && document.getElementById('sl_lab_content')?.style.display !== 'none';
  slSetMobileDetail(!!hasSample);
}

window.addEventListener('resize', () => {
  clearTimeout(_slResizeTimer);
  _slResizeTimer = setTimeout(slSyncMobileLayout, 150);
});

// ── Init when tab is activated ─────────────────────────────────
async function loadSoilLab() {
  const sub = document.getElementById('sl_queue_sub');
  if (sub && !(allSamples || []).length) sub.textContent = 'Loading samples…';
  if (typeof slRenderQueue === 'function') slRenderQueue();
  await ensureSamplesLoaded();
  slRenderSoilSieveTable(getActiveSoilSieveNestId());
  slRenderQueue();
  slSyncMobileLayout();
}

// ── Filter helpers ─────────────────────────────────────────────
function slSetFilter(type, value, btn) {
  if (type === 'status') {
    slStatusFilter = value;
    document.querySelectorAll('#soillab-view .sl-filter-btn.sl-f-status')
      .forEach(b => b.classList.remove('active'));
    if (value === 'approval') void slRefreshPendingApprovalSamples().then(() => slRenderQueue());
  } else if (type === 'scope') {
    slMineFilter = value;
    document.querySelectorAll('#soillab-view .sl-filter-btn.sl-f-scope')
      .forEach(b => b.classList.remove('active'));
  } else {
    slCatFilter = value;
    document.querySelectorAll('#soillab-view .sl-filter-btn.sl-f-cat')
      .forEach(b => b.classList.remove('active'));
  }
  btn.classList.add('active');
  slRenderQueue();
}

function slFilterQueue() { slRenderQueue(); }

// ── Jump directly to the approval queue from dashboard ─────────
function slGoToApprovalQueue() {
  void (async () => {
    const mine = await collectMyApprovalQueue();
    const lab = mine.filter(sample => isSoilLabSample(sample) && !isCompactionApprovalRecord(sample) && !isConcreteApprovalRecord(sample));
    if (lab.length) {
      slStatusFilter = 'approval';
      switchView('soillab');
      await slRefreshPendingApprovalSamples();
      document.querySelectorAll('#soillab-view .sl-filter-btn.sl-f-status')
        .forEach(b => b.classList.remove('active'));
      const btn = document.getElementById('sl-filter-approval');
      if (btn) btn.classList.add('active');
      slRenderQueue();
      const firstPending = lab.find(sampleHasLabData) || lab[0];
      if (firstPending) await slOpenPendingReport(firstPending.id);
      return;
    }
    const compaction = mine.find(isCompactionApprovalRecord);
    if (compaction) { await openCompactionReport(compaction); return; }
    const concrete = mine.find(isConcreteApprovalRecord);
    if (concrete) await openConcreteApprovalReport(concrete._concreteSetId || concrete.id);
  })();
}

// ── Render queue list ──────────────────────────────────────────
function slRenderQueue() {
  const list = document.getElementById('sl_queue_list');
  if (!list) return;

  let samples = filterSoilLabSamples(allSamples || []);

  // Category filter
  if (slCatFilter !== 'all') {
    samples = samples.filter(s => (s.test_category || 'soil') === slCatFilter);
  }
  // Status filter
  if (slStatusFilter === 'active') {
    samples = samples.filter(s => s.status !== 'complete');
  } else if (slStatusFilter === 'pending') {
    samples = samples.filter(s => !s.status || s.status === 'pending');
  } else if (slStatusFilter === 'archive') {
    samples = samples.filter(s => s.status === 'complete');
    samples.sort((a, b) => (b.date_sampled || '').localeCompare(a.date_sampled || ''));
  } else if (slStatusFilter === 'approval') {
    samples = samples.filter(reportAwaitingMyApproval);
    samples.sort((a, b) => (b.date_sampled || '').localeCompare(a.date_sampled || ''));
  } else {
    samples = samples.filter(s => !s.status || s.status === 'pending');
  }
  // Search
  const q = (document.getElementById('sl_search')?.value || '').toLowerCase().trim();
  if (q) {
    samples = samples.filter(s =>
      (s.test_no     || '').toLowerCase().includes(q) ||
      (s.contract    || '').toLowerCase().includes(q) ||
      (s.location    || '').toLowerCase().includes(q) ||
      (s.material_type || '').toLowerCase().includes(q) ||
      (s.sampled_by  || '').toLowerCase().includes(q)
    );
  }
  // Mine filter — show only samples by the logged-in user
  if (slMineFilter === 'mine' && currentUser) {
    const myLast = (currentUser.name || '').split(' ').pop().toLowerCase();
    const myFull = (currentUser.name || '').toLowerCase();
    samples = samples.filter(function(s) {
      const by = (s.sampled_by || '').toLowerCase();
      return by === myLast || by === myFull || (myLast.length > 1 && by.includes(myLast));
    });
  }

  // Update subtitle
  const labSamples = filterSoilLabSamples(allSamples || []);
  const pending  = countPendingLabSamples(allSamples);
  const archived = labSamples.filter(s => s.status === 'complete').length;
  const sub = document.getElementById('sl_queue_sub');
  const approvalCount = labSamples.filter(reportAwaitingMyApproval).length;
  if (sub) {
    if (slStatusFilter === 'archive') {
      sub.textContent = `${archived} archived · ${summarizeLabWorkflowStages(allSamples)}`;
    } else if (slStatusFilter === 'approval') {
      sub.textContent = `${approvalCount} report${approvalCount !== 1 ? 's' : ''} waiting for you`;
    } else {
      sub.textContent = summarizeLabWorkflowStages(allSamples) + ` · ${archived} archived`;
    }
  }

  if (!samples.length) {
    list.innerHTML = slStatusFilter === 'archive'
      ? '<div class="sl-empty">No archived samples.</div>'
      : slStatusFilter === 'approval'
      ? '<div class="sl-empty">No reports awaiting approval.</div>'
      : '<div class="sl-empty">No samples match this filter.</div>';
    return;
  }

  function _slRenderCard(s) {
    const isAgg    = (s.test_category || 'soil') === 'aggregate';
    const isDone   = s.status === 'complete';
    const isActive = slCurrentSample && slCurrentSample.id === s.id;
    const locText  = (s.location || s.material_type || '—').substring(0, 30);
    const openFn   = slStatusFilter === 'approval' ? `slOpenPendingReport('${s.id}')` : `slLoadSample('${s.id}')`;
    const corrupt  = slIsCorruptSample(s);
    const stage    = getLabWorkflowStage(s);
    const stageLabel = String(stage.label || '').toLowerCase().replace(/\b[a-z]/g, ch => ch.toUpperCase());
    const delBtn   = slCanDeleteFromQueue(s)
      ? `<button type="button" class="sl-qc-delete" title="Remove from queue" aria-label="Remove from queue" onclick="slQueueDeleteSample('${s.id}', event)">×</button>`
      : '';
    return `<div class="sl-queue-card${isActive ? ' active' : ''}${isDone ? ' complete' : ''}${corrupt ? ' corrupt' : ''}"
                 onclick="${openFn}">
      <div class="sl-qc-top">
        <span class="sl-qc-testno">${s.test_no}${corrupt ? ' <span class="sl-qc-empty">(empty)</span>' : ''}</span>
        <span class="sl-qc-badges">
          <span class="badge badge-${stage.badgeClass} sl-qc-badge">${stageLabel}</span>
          ${s.special_requests ? '<span class="sl-qc-req">Request</span>' : ''}
          ${delBtn}
        </span>
      </div>
      <div class="sl-qc-contract">${s.contract || '—'}</div>
      <div class="sl-qc-meta">
        <span class="sl-cat-tag${isAgg ? ' agg' : ''}">${isAgg ? 'Agg' : 'Soil'}</span>
        <span class="sl-qc-loc">${locText}</span>
      </div>
      <div class="sl-qc-date">${fmtSoilDate(s.date_sampled)}</div>
    </div>`;
  }

  if (slStatusFilter === 'archive') {
    // Group by month (YYYY-MM), newest first
    const byMonth = {};
    samples.forEach(function(s) {
      const key = (s.date_sampled || '').substring(0, 7) || 'unknown';
      if (!byMonth[key]) byMonth[key] = [];
      byMonth[key].push(s);
    });
    const monthKeys = Object.keys(byMonth).sort().reverse();
    list.innerHTML = monthKeys.map(function(key) {
      const label = key === 'unknown' ? 'Unknown Date'
        : new Date(key + '-02').toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
      return `<div class="sl-archive-month">${label}<span>${byMonth[key].length} sample${byMonth[key].length !== 1 ? 's' : ''}</span></div>`
        + byMonth[key].map(_slRenderCard).join('');
    }).join('');
  } else {
    list.innerHTML = samples.map(_slRenderCard).join('');
  }

  // ── Command Palette auto-select: if palette navigated here to a specific sample ──
  if (window._cmdPaletteTarget) {
    const _targetId = window._cmdPaletteTarget;
    window._cmdPaletteTarget = null;
    requestAnimationFrame(() => {
      // Try to find the card by its onclick attribute value
      const cards = list.querySelectorAll('.sl-queue-card');
      for (const card of cards) {
        const fn = card.getAttribute('onclick') || '';
        if (fn.includes(_targetId)) {
          card.click();
          card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          break;
        }
      }
    });
  }
}
let slQrScanner = null;
let slScannerOn = false;
let slTestQrScanner = null;
let slTestScannerOn = false;
let _slLastTestScan = { id: null, ts: 0 };
const SL_TEST_SCAN_DEBOUNCE_MS = 3500;

function stopSlTestScanner() {
  if (slTestQrScanner) {
    slTestQrScanner.stop().catch(() => {});
    slTestQrScanner = null;
  }
  slTestScannerOn = false;
  const wrap = document.getElementById('sl-test-scanner-wrap');
  if (wrap) wrap.style.display = 'none';
}

function slToggleTestScanner() {
  const wrap = document.getElementById('sl-test-scanner-wrap');
  if (!wrap) return;
  if (slTestScannerOn) {
    stopSlTestScanner();
    return;
  }
  wrap.style.display = 'block';
  const readerEl = document.getElementById('sl-test-reader');
  if (!readerEl) return;
  if (slTestQrScanner) {
    slTestQrScanner.stop().catch(() => {});
    slTestQrScanner = null;
  }

  const isSecure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if (!isSecure) {
    readerEl.innerHTML =
      '<p style="color:var(--gold);font-family:var(--mono);font-size:11px;padding:12px;text-align:center;">HTTPS required for camera.<br>Enter Date Tested manually.</p>';
    slTestScannerOn = true;
    return;
  }

  readerEl.innerHTML = '<p style="color:var(--muted);font-family:var(--mono);font-size:11px;padding:12px;text-align:center;"><i class="lti lti-hourglass" aria-hidden="true"></i> Requesting camera…</p>';
  Html5Qrcode.getCameras().then(cams => {
    if (!cams || !cams.length) {
      readerEl.innerHTML = '<p style="color:var(--muted);font-family:var(--mono);font-size:11px;text-align:center;padding:12px;">No camera found.</p>';
      return;
    }
    slTestQrScanner = new Html5Qrcode('sl-test-reader');
    const cfg = { fps: 10, qrbox: { width: 220, height: 220 } };
    slTestQrScanner.start(cams[cams.length - 1].id, cfg, slOnTestScanSuccess, () => {})
      .catch(() => slTestQrScanner.start({ facingMode: { ideal: 'environment' } }, cfg, slOnTestScanSuccess, () => {})
        .catch(err => {
          readerEl.innerHTML = '<p style="color:var(--muted);font-family:var(--mono);font-size:11px;text-align:center;padding:12px;">Camera error: ' + (err.message || err) + '</p>';
          slTestQrScanner = null;
        }));
  }).catch(() => {
    readerEl.innerHTML = '<p style="color:var(--muted);font-family:var(--mono);font-size:11px;text-align:center;padding:12px;">Camera unavailable.</p>';
  });
  slTestScannerOn = true;
}

async function slOnTestScanSuccess(text) {
  if (window.ltHandleScanText && await ltHandleScanText(text)) {
    if (slTestQrScanner) { slTestQrScanner.stop().catch(()=>{}); slTestQrScanner = null; }
    return;
  }
  const sampleId = _laParseSampleIdFromQr(text);
  const now = Date.now();
  if (_slLastTestScan.id === sampleId && now - _slLastTestScan.ts < SL_TEST_SCAN_DEBOUNCE_MS) return;
  _slLastTestScan = { id: sampleId, ts: now };

  const sample = await fetchSample(sampleId);
  if (!sample) return;

  if (!slCurrentSample || slCurrentSample.id !== sample.id) {
    await slLoadSample(sample.id);
  }
  await recordLabTestStart(sample.id, 'qr', sample);
}

async function recordLabTestStart(sampleId, source, prefetchedSample) {
  const sample = prefetchedSample || await fetchSample(sampleId);
  if (!sample) return;

  const testedAt = new Date().toISOString();
  const dateTested = _laLocalDate();
  const hadDateTested = !!(sample.date_tested && sample.date_tested.trim());

  const updates = {};
  if (!hadDateTested) updates.date_tested = dateTested;

  let updatedSample = sample;
  if (Object.keys(updates).length) {
    const { data, error, queued } = await dbWrite('samples', 'update', updates, sample.id);
    if (error) {
      showToast('Could not update sample: ' + error.message, 'error');
      return;
    }
    updatedSample = data || { ...sample, ...updates };
    const idx = (allSamples || []).findIndex(s => s.id === sample.id);
    if (idx >= 0) allSamples[idx] = { ...allSamples[idx], ...updates };
    else if (allSamples) allSamples.unshift(updatedSample);
    if (queued) showToast('Saved locally — will sync when online', 'info');
  }

  await logSampleHistory({
    sampleId: sample.id,
    testNo: sample.test_no,
    action: 'lab_testing_started',
    details: {
      tested_at: testedAt,
      date_tested: updatedSample.date_tested || dateTested,
      source: source || 'qr',
      prior_date_tested: hadDateTested ? sample.date_tested : null,
    },
  });

  const effectiveDateTested = updatedSample.date_tested || dateTested;
  syncDateTestedToForms(sample.id, effectiveDateTested);

  const timeStr = new Date(testedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (hadDateTested) {
    showToast('✓ #' + sample.test_no + ' testing logged again at ' + timeStr + ' (tested ' + sample.date_tested + ')', 'success');
  } else {
    showToast('✓ #' + sample.test_no + ' testing started — ' + timeStr, 'success');
  }
  if (typeof slRenderQueue === 'function') slRenderQueue();
  if (typeof renderLabHub === 'function') renderLabHub();
}

function slToggleScanner() {
  const wrap = document.getElementById('sl-scanner-wrap');
  if (slScannerOn) {
    if (slQrScanner) { slQrScanner.stop().catch(()=>{}); slQrScanner = null; }
    wrap.style.display = 'none';
    slScannerOn = false;
  } else {
    wrap.style.display = 'block';
    document.getElementById('sl-reader').innerHTML = '';
    slQrScanner = new Html5Qrcode('sl-reader');
    Html5Qrcode.getCameras().then(cams => {
      if (!cams || !cams.length) { document.getElementById('sl-reader').innerHTML = '<p style="color:var(--muted);font-size:11px;text-align:center;padding:16px;">No camera found.</p>'; return; }
      const cfg = { fps: 10, qrbox: { width: 200, height: 200 } };
      slQrScanner.start(cams[cams.length - 1].id, cfg, slOnScanSuccess, ()=>{})
        .catch(() => slQrScanner.start({ facingMode:'environment' }, cfg, slOnScanSuccess, ()=>{})
          .catch(() => { document.getElementById('sl-reader').innerHTML = '<p style="color:var(--muted);font-size:11px;text-align:center;padding:16px;">Camera unavailable.</p>'; }));
    }).catch(() => { document.getElementById('sl-reader').innerHTML = '<p style="color:var(--muted);font-size:11px;text-align:center;padding:16px;">Camera unavailable.</p>'; });
    slScannerOn = true;
  }
}

async function slOnScanSuccess(text) {
  if (window.ltHandleScanText && await ltHandleScanText(text)) {
    if (slQrScanner) { slQrScanner.stop().catch(()=>{}); slQrScanner = null; }
    const wrap = document.getElementById('sl-scanner-wrap');
    if (wrap) wrap.style.display = 'none';
    slScannerOn = false;
    return;
  }
  if (slQrScanner) { slQrScanner.stop().catch(()=>{}); slQrScanner = null; }
  document.getElementById('sl-scanner-wrap').style.display = 'none';
  slScannerOn = false;
  let sampleId = text;
  try { const u = new URL(text); sampleId = u.searchParams.get('sample') || text; } catch {}
  await slLoadSample(sampleId);
  if (typeof showToast === 'function') showToast('Sample loaded from QR scan', 'success');
}

let slEditingComplete = false;

// Open a completed / pending-approval sample on its report (approval queue, etc.)
async function slOpenPendingReport(id) {
  slEditingComplete = false;
  await slRefreshPendingApprovalSamples();
  let sample = await fetchSample(id, { forceFresh: true, requireLabData: true });
  if (!sample) return;
  if (!sampleHasLabData(sample) && sample.status === 'complete') {
    await new Promise(r => setTimeout(r, 400));
    sample = await fetchSample(id, { forceFresh: true, requireLabData: true }) || sample;
  }
  slCurrentSample = sample;
  slRenderQueue();
  if (!sampleHasLabData(sample)) {
    showToast('No lab data on this sample — send back for re-entry or remove it', 'error');
    slShowBrokenSamplePanel(sample);
    return;
  }
  await slViewReport();
}

async function slLoadSample(id, opts) {
  opts = opts || {};
  if (!opts.skipHistory) {
    const changing = !slCurrentSample || slCurrentSample.id !== id;
    const openingDetail = slIsMobileLayout() && changing;
    if (changing || openingDetail) navPushCurrent();
  }
  if (opts.edit) slEditingComplete = true;
  else if (!opts.keepEditFlag) slEditingComplete = false;

  const forceFresh = !opts.edit;
  let sample = await fetchSample(id, { forceFresh, requireLabData: !opts.edit });
  if (!sample) return;
  slDirtySections = new Set();
  slCurrentSample = sample;

  // Refresh queue to show active highlight
  slRenderQueue();

  const isLockedComplete = sample.status === 'complete' || sample.dist_status === 'pending_review' || sample.dist_status === 'pending_final';
  if (!opts.edit && !opts.noAutoReport && isLockedComplete) {
    if (!sampleHasLabData(sample)) {
      sample = await fetchSample(id, { forceFresh: true, requireLabData: true }) || sample;
      slCurrentSample = sample;
    }
    if (sampleHasLabData(sample)) {
      await slViewReport();
      return;
    }
    showToast('No lab data on this sample — send back for re-entry or remove it', 'error');
    slShowBrokenSamplePanel(sample);
    return;
  }

  slHideBrokenNotice();

  // Show lab content
  document.getElementById('sl_empty_state').style.display  = 'none';
  const content = document.getElementById('sl_lab_content');
  content.style.display = 'flex';
  content.style.flexDirection = 'column';
  slSetMobileDetail(true);

  // Fill banner
  document.getElementById('sl_b_testno').textContent     = sample.test_no;
  document.getElementById('sl_b_contract').textContent   = sample.contract || '—';
  document.getElementById('sl_b_location').textContent   = sample.location || '—';
  document.getElementById('sl_b_material').textContent   = sample.material_type || '—';
  document.getElementById('sl_b_date').textContent       = fmtSoilDate(sample.date_sampled);
  document.getElementById('sl_b_sampled_by').textContent = sample.sampled_by || '—';

  applyLabWorkflowBadge(document.getElementById('sl_b_status_badge'), sample);
  labtrakSyncOpenQrButtons('sl_reprint_qr_btn', sample);

  // Show/hide report button
  const rptBtn = document.getElementById('sl_view_report_btn');
  if (rptBtn) rptBtn.style.display = sampleHasLabData(sample) ? '' : 'none';
  slUpdateDeleteButton();

  // Already-complete notice
  const doneBanner = document.getElementById('sl_already_done');
  if (doneBanner) doneBanner.style.display = sampleHasLabData(sample) ? 'flex' : 'none';

  // Rejection banner
  const rejBanner  = document.getElementById('sl_rejection_banner');
  const rejComment = document.getElementById('sl_rejection_comment');
  if (rejBanner) {
    if (sample.dist_status === 'rejected') {
      rejBanner.style.display = '';
      if (rejComment) rejComment.textContent = sample.dist_rejected_reason || '(No reason provided)';
    } else {
      rejBanner.style.display = 'none';
    }
  }

  // Special request alert banner
  const srBanner = document.getElementById('sl_special_request_banner');
  const srText   = document.getElementById('sl_special_request_text');
  if (srBanner && srText) {
    if (sample.special_requests && sample.special_requests.trim()) {
      srText.textContent = sample.special_requests.trim();
      srBanner.style.display = '';
    } else {
      srBanner.style.display = 'none';
    }
  }

  // Show correct entry section
  const isAgg = sample.test_category === 'aggregate';
  document.getElementById('sl_soil_entry').style.display = isAgg ? 'none' : 'block';
  document.getElementById('sl_agg_entry').style.display  = isAgg ? 'block' : 'none';

  // Aggregate: populate sieve inputs, then fill saved weights
  if (isAgg && sample.agg_type) {
    setTimeout(() => {
      slPopulateAggSieves(sample.agg_type);
      // Fill saved sieve weights after inputs are rendered
      if (sample.lab_data && sample.lab_data.sieve_data) {
        const sd = sample.lab_data.sieve_data;
        Object.keys(sd).forEach(key => {
          if (key === 'pan_weight') return;
          const el = document.getElementById('sl_agg_' + key);
          if (el && sd[key] != null) el.value = sd[key];
        });
        const panEl = document.getElementById('sl_agg_pan');
        if (panEl && sd.pan_weight != null) panEl.value = sd.pan_weight;
        slUpdateSieveLive(); // recalc % passing column
      }
    }, 50);
  }

  // Prefill existing lab data if present
  if (sample.lab_data) {
    slPrefill(sample.lab_data, isAgg, sample);
  }

  // Default date reported to today if blank; received/tested come from sample record
  const today = labtrakTodayISO();
  const reportedEl = document.getElementById('sl_date_reported');
  if (reportedEl && !reportedEl.value) reportedEl.value = today;

  // Report sign-offs: blank fields start from the sample's project (matched by contract).
  slPrefillProjectSignoffs(sample, { fresh: !opts.keepEditFlag });
  if (sample.date_received) {
    const recvEl = document.getElementById('sl_date_received');
    if (recvEl) recvEl.value = sample.date_received;
  }
  if (sample.date_tested) {
    const testedEl = document.getElementById('sl_date_tested');
    if (testedEl) testedEl.value = sample.date_tested;
  }

  slRenderTestingBy(sample.lab_data);
  slUpdateMoisturePreview();
  slDirtySections = new Set();
  slWatchOpenSample();

  // Scroll entry panel to top
  const panel = document.getElementById('sl_entry_panel');
  if (panel) panel.scrollTop = 0;
}

// ── Report sign-offs from the project ──────────────────────────
// Projects store Reported By, Reviewed By, QA Supervisor and Geotechnical Engineer.
// A blank report field starts with the project's name; anything already on the
// sample or typed in the form is left alone.
const SL_PROJECT_SIGNOFFS = [
  ['sl_reported_by', 'reported_by'],
  ['sl_reviewed_by', 'reviewed_by'],
  ['sl_qa_sup', 'qa_supervisor'],
  ['sl_geo_eng', 'geo_engineer'],
];
let _slSignoffSampleId = null;

function slProjectForSample(sample) {
  const contract = String((sample && sample.contract) || '').trim().toLowerCase();
  if (!contract || typeof allProjects === 'undefined' || !Array.isArray(allProjects)) return null;
  return allProjects.find(p => p && !p.deleted_at && String(p.contract || '').trim().toLowerCase() === contract) || null;
}

function slApplyProjectSignoffs(sample, proj, fresh) {
  if (!proj) return;
  const ld = (sample && sample.lab_data) || {};
  SL_PROJECT_SIGNOFFS.forEach(([id, col]) => {
    const el = document.getElementById(id);
    if (!el) return;
    const own = String((sample && sample[col]) || ld[col] || '').trim();
    if (own) { el.value = own; return; }
    // Not saved on the sample: start blank on a fresh open, keep anything typed since.
    if (fresh) el.value = '';
    if (String(el.value || '').trim()) return;
    const fromProject = String(proj[col] || '').trim();
    if (fromProject) el.value = fromProject;
  });
}

function slPrefillProjectSignoffs(sample, opts) {
  opts = opts || {};
  if (!sample) return;
  const fresh = !!opts.fresh && _slSignoffSampleId !== sample.id;
  _slSignoffSampleId = sample.id;
  if (fresh) {
    // A fresh open starts from this sample's own saved names, not the last sample's.
    const ld = sample.lab_data || {};
    SL_PROJECT_SIGNOFFS.forEach(([id, col]) => {
      const el = document.getElementById(id);
      if (el) el.value = String(sample[col] || ld[col] || '').trim();
    });
  }
  const proj = slProjectForSample(sample);
  if (proj) { slApplyProjectSignoffs(sample, proj, fresh); return; }
  if (typeof allProjects !== 'undefined' && Array.isArray(allProjects) && allProjects.length) return;
  if (typeof loadProjects !== 'function') return;
  Promise.resolve().then(() => loadProjects()).then(() => {
    if (!slCurrentSample || slCurrentSample.id !== sample.id) return;
    slApplyProjectSignoffs(slCurrentSample, slProjectForSample(slCurrentSample), false);
  }).catch(() => {});
}

// ── Pre-fill form with existing lab data ───────────────────────
function slPrefill(labData, isAgg, sample, skipSections) {
  const skip = skipSections || new Set();
  function se(id, val) { const el = document.getElementById(id); if (el && val != null && val !== '') el.value = val; }
  function put(id, val) {
    const el = document.getElementById(id);
    if (!el) return;
    el.value = val == null ? '' : val;
  }
  const write = skip.size ? put : se;
  if (!skip.has('moisture')) {
    const moist = labData.moisture || {};
    write('sl_moist_tin', moist.container_no);
    write('sl_moist_wet', moist.wt_wet);
    write('sl_moist_dry', moist.wt_dry);
    write('sl_moist_tare', moist.wt_tare);
    slUpdateMoisturePreview();
  }
  if (isAgg) {
    // Aggregate: pre-fill sieve weights
    if (!skip.has('grain_size') && labData.sieve_data) {
      const sd = labData.sieve_data;
      Object.keys(sd).forEach(key => {
        const el = document.getElementById('sl_agg_' + key);
        if (el && sd[key] != null) el.value = sd[key];
      });
      const panEl = document.getElementById('sl_agg_pan');
      if (panEl && sd.pan_weight != null) panEl.value = sd.pan_weight;
      const beforeEl = document.getElementById('sl_agg_wash_before');
      if (beforeEl && (sd.wash_before != null || labData.wash_before != null)) beforeEl.value = sd.wash_before != null ? sd.wash_before : labData.wash_before;
      const afterEl = document.getElementById('sl_agg_wash_after');
      if (afterEl && (sd.wash_after != null || labData.wash_after != null)) afterEl.value = sd.wash_after != null ? sd.wash_after : labData.wash_after;
      slUpdateSieveLive();
    }
  } else {
    // Soil: pre-fill all measurement fields
    const ll  = labData.liquid_limit  || {};
    const pl  = labData.plastic_limit || {};
    const org = labData.organic       || {};
    const sv  = labData.sieves        || {};
    if (!skip.has('limits')) {
      write('sl_ll_bottle', ll.bottle_no);   write('sl_ll_wet', ll.wt_wet_soil_bottle);
      write('sl_ll_dry', ll.wt_dry_bottle);  write('sl_ll_tare', ll.wt_bottle);
      write('sl_ll_blows', ll.blows);
      write('sl_pl_bottle', pl.bottle_no);   write('sl_pl_wet', pl.wt_wet_soil_bottle);
      write('sl_pl_dry', pl.wt_dry_bottle);  write('sl_pl_tare', pl.wt_bottle);
      const npEl = document.getElementById('sl_pl_np');
      if (npEl) npEl.checked = !!(pl.non_plastic || pl.np);
      atlPrefill('sl', labData);
    }
    if (!skip.has('organic')) {
      write('sl_org_bottle', org.bottle_no); write('sl_org_pre', org.wt_wet_soil_bottle);
      write('sl_org_post', org.wt_dry_bottle); write('sl_org_tare', org.wt_bottle);
    }
    const nestId = sample.soil_sieve_nest || labData.soil_sieve_nest || Object.keys(SOIL_SIEVE_NESTS)[0] || 'deldot_two_split';
    if (!skip.has('grain_size')) {
      write('sl_total_wt', labData.total_sample_wt);
      write('sl_wash_wt',  labData.wash_sample_wt);
      slRenderSoilSieveTable(nestId);
    }
    if (!skip.has('grain_size')) {
      function rSv(k, legacy) {
        const val = sv[k] != null ? sv[k] : (legacy ? sv[legacy] : null);
        return val == null ? null : (typeof val === 'object' ? val.wt_retained : val);
      }
      const nest = SOIL_SIEVE_NESTS[nestId];
      if (nest) {
        const legacyMap = { '2in': 'in2', '1in': 'in1', '0.375in': 'in38' };
        [...(nest.split1 || []), ...(nest.split2 || [])].forEach(key => {
          write(soilSieveFieldId(key), rSv(key, legacyMap[key]));
        });
      }
    }
  }
  slRenderTestingBy(labData);

  // Report fields live on the sample. A remote refresh must not overwrite them mid-edit.
  if (!skipSections) {
    const s = sample || {};
    se('sl_reported_by',   s.reported_by    || labData.reported_by);
    se('sl_reviewed_by',   s.reviewed_by    || labData.reviewed_by);
    se('sl_qa_sup',        s.qa_supervisor  || labData.qa_supervisor);
    se('sl_ia_sup',        s.ia_supervisor  || labData.ia_supervisor);
    se('sl_geo_eng',       s.geo_engineer   || labData.geo_engineer);
    se('sl_date_received', s.date_received  || labData.date_received);
    se('sl_date_tested',   s.date_tested    || labData.date_tested);
    se('sl_date_reported', s.date_reported  || labData.date_reported);
    se('sl_remarks',       s.lab_remarks    || labData.lab_remarks);
  }
}

// ── Aggregate sieve inputs ─────────────────────────────────────
function slPopulateAggSieves(aggType) {
  const spec      = AGG_TYPES[aggType];
  const container = document.getElementById('sl_agg_sieve_container');
  if (!spec || !container) return;
  const isFine = aggType === 'fine';
  let html = '';
  if (isFine) {
    html += `<div class="manual-grid two" style="margin-bottom:12px;">
      <div class="mf"><label>Dry mass before washing (g)</label><input type="number" step="0.1" id="sl_agg_wash_before" oninput="slUpdateSieveLive()"></div>
      <div class="mf"><label>Dry mass after washing (g)</label><input type="number" step="0.1" id="sl_agg_wash_after" oninput="slUpdateSieveLive()"></div>
    </div>`;
  }
  html += `<table class="sieve-manual-table"><thead><tr>
    <th>SIEVE</th>
    <th>ACCUM. WT. RETAINED (g)</th>
    <th style="min-width:110px;">% PASSING</th>
  </tr></thead><tbody>`;
  for (const key of spec.sieves) {
    const label    = SIEVE_LABELS[key] || key;
    const specRange = spec.specs && spec.specs[key];
    const specStr  = specRange && specRange[0] != null
      ? ` <span style="color:var(--muted);font-size:9px;">(${specRange[0]}–${specRange[1]}% pass)</span>`
      : '';
    html += `<tr id="sl_agg_row_${key}">
      <td>${label}${specStr}</td>
      <td><input type="number" step="0.1" id="sl_agg_${key}"
        oninput="slUpdateSieveLive()" style="width:100%;"></td>
      <td id="sl_agg_live_${key}" style="text-align:center;font-family:var(--mono);font-size:13px;font-weight:700;color:var(--muted);">—</td>
    </tr>`;
  }
  html += `</tbody></table><div class="sl-calc-flags" id="sl_agg_flags"></div>`;
  container.innerHTML = html;
  const panLabel = document.querySelector('#sl_agg_pan')?.previousElementSibling;
  if (panLabel) panLabel.textContent = isFine ? 'PAN (g)' : 'PAN WT. = TOTAL SAMPLE (g)';

  const panEl = document.getElementById('sl_agg_pan');
  if (panEl && !panEl.dataset.liveWired) {
    panEl.addEventListener('input', slUpdateSieveLive);
    panEl.dataset.liveWired = '1';
  }
  slUpdateSieveLive();
}

function slShowCalcFlags(msgs) {
  let el = document.getElementById('sl_agg_flags') || document.getElementById('sl_soil_flags');
  if (!el) {
    const host = document.getElementById('sl_soil_sieve_tbody');
    if (host && host.parentElement) {
      el = document.createElement('div');
      el.id = 'sl_soil_flags';
      el.className = 'sl-calc-flags';
      host.parentElement.insertAdjacentElement('afterend', el);
    }
  }
  if (!el) return;
  el.innerHTML = (msgs || []).map(m => String(m)).join('<br>');
}

// ── Live sieve % passing update ──────────────────────────────
function slUpdateSieveLive() {
  if (!slCurrentSample) return;
  const aggType = slCurrentSample.agg_type;
  const spec = aggType ? AGG_TYPES[aggType] : null;
  if (!spec) return;
  const local = slCollectAggLab();
  const calc = calculateAggregate(local.sieve_data, aggType);
  const flagKeys = {};
  (calc && calc.flags || []).forEach(f => { if (f.key) flagKeys[f.key] = f; });
  slShowCalcFlags((calc && calc.flags || []).map(f => f.message));

  for (const key of spec.sieves) {
    const cell = document.getElementById('sl_agg_live_' + key);
    const row = document.getElementById('sl_agg_row_' + key);
    if (row) row.classList.toggle('sieve-flag-row', !!flagKeys[key]);
    if (!cell) continue;
    const r = calc && calc.results && calc.results.find(x => x.key === key);
    if (!r || r.status === 'NT' || r.pctPass === 'NT' || r.pctPass === '') {
      cell.textContent = 'NT';
      cell.style.color = 'var(--muted)';
      continue;
    }
    cell.textContent = String(r.pctPass) + '%';
    if (r.status === 'FAIL' || flagKeys[key]) cell.style.color = 'var(--red2)';
    else if (r.status === 'PASS') cell.style.color = 'var(--green2)';
    else cell.style.color = 'var(--text)';
  }
}
// ─────────────────────────────────────────────────────────────

// ── Collect report fields ──────────────────────────────────────
function slReportFields() {
  function vv(id) { return document.getElementById(id)?.value?.trim() || ''; }
  return {
    reported_by:   vv('sl_reported_by'),
    reviewed_by:   vv('sl_reviewed_by'),
    qa_supervisor: vv('sl_qa_sup'),
    ia_supervisor: vv('sl_ia_sup'),
    geo_engineer:  vv('sl_geo_eng'),
    date_received: vv('sl_date_received'),
    date_tested:   vv('sl_date_tested'),
    date_reported: vv('sl_date_reported'),
    lab_remarks:   vv('sl_remarks'),
  };
}

// ── Main submit ────────────────────────────────────────────────
async function slSubmitEntry() {
  if (!slCurrentSample) { showToast('No sample loaded', 'error'); return; }
  if (slCurrentSample.test_category === 'aggregate') {
    await slGenerateAggReport();
    return;
  }
  await slGenerateFromManual();
}

// ── Soil manual entry → report ─────────────────────────────────
async function slGenerateFromManual() {
  if (!slCurrentSample) { showToast('No sample loaded', 'error'); return; }
  await slFinishLab(slCollectSoilLab());
}

// ── Queue for approval or email immediately ────────────────────
async function slHandleDistribution(sample) {
  if (!sampleHasLabData(sample)) return;
  const proj = (allProjects || []).find(p =>
    p.contract && sample?.contract &&
    p.contract.toLowerCase() === sample.contract.toLowerCase()
  );
  const globalLabDist  = typeof scGetInternalConfig === 'function' ? (scGetInternalConfig().emails || []) : [];
  const hasDist        = !!(proj?.email_distribution?.trim() || globalLabDist.length || proj?.project_manager || sample?.supplied_by || sample?.source);
  const tracksSource   = !!(proj?.track_sources);
  const pushToSources  = !!(sample?.push_to_sources);

  // Queue for approval if: has email dist list, OR project tracks sources, OR sample flagged
  if (!hasDist && !tracksSource && !pushToSources) return;

  // Stamp sync_to_chart so approval step knows to update the reference chart
  const syncToChart = !!(tracksSource || pushToSources);

  // Always queue for admin approval first — Gmail only needed at send time
  if (!db) { showToast('Not connected to database', 'error'); return; }
  const { data, error } = await db.from('samples').update(pickSampleRowUpdates({
    dist_status: 'pending_review',
    dist_submitted_by: currentUser?.id || '',
    dist_approved_by: null,
    dist_approved_at: null,
    dist_rejected_reason: null,
  })).eq('id', sample.id).select('*').single();
  if (error) { console.error('dist_status update failed:', error.message); return; }
  logSampleHistory({ sampleId: sample.id, testNo: sample.test_no, action: 'dist_queued', details: { sync_to_chart: syncToChart } });
  const updated = data
    ? { ...data, lab_data: normalizeLabData(data.lab_data), sync_to_chart: syncToChart }
    : { ...sample, dist_status: 'pending_review', dist_submitted_by: currentUser?.id || '', dist_approved_by: null, dist_approved_at: null, dist_rejected_reason: null, sync_to_chart: syncToChart };
  slCurrentSample = updated;
  currentSample   = updated;
  upsertAllSample(updated);
  await ensureApprovalRoutes();
  refreshApprovalBadge();
  const route = routeForSample(updated);
  const sectionName = route ? approverNameById(route.section_approver_id) : '';
  showToast(sectionName
    ? `Queued for ${sectionName} to review. Email waits for final approval.`
    : 'Report queued for approval.', 'success');
}

// ── Shared finish: save + render + switch view ─────────────────
async function slFinishLab(parsed) {
  if (!slCurrentSample) return;
  if (slCurrentSample.lab_data && slCurrentSample.status === 'complete' && !slEditingComplete) {
    showToast('This sample is already complete — use Edit Report to change data', 'error');
    return;
  }
  const nestId = getActiveSoilSieveNestId();
  parsed.soil_sieve_nest = nestId;
  if (isNoWashSplitNest(nestId)) parsed.wash_sample_wt = null;
  const at = atterbergCalc(parsed);
  const calcPreview = calculateSieve(parsed, nestId, at);
  if (calcPreview && calcPreview.blockingErrors && calcPreview.blockingErrors.length) {
    showToast(calcPreview.blockingErrors[0], 'error');
    slShowCalcFlags(calcPreview.blockingErrors);
    return;
  }
  if (slEditingComplete && slCurrentSample.status === 'complete') {
    if (!confirmRetakeSpecSnapshot()) return;
  }
  parsed.spec_snapshot = takeSpecSnapshot('soil', slCurrentSample, parsed);
  parsed.classification = calcPreview && calcPreview.classification;
  slLastLabData = parsed;
  const dirty = new Set(slDirtySections);
  const kept = await slPersistMergedSample(slCurrentSample.id, slSectionSaveUpdates(parsed), dirty);
  if (!kept) return;
  const keptLab = kept.lab_data || parsed;
  const total = keptLab.total_sample_wt || (keptLab.sieve_data && keptLab.sieve_data.pan_weight);
  if (!total) {
    slAcceptSectionSave(kept, dirty);
    showToast('Saved. Enter grain size before generating the report.', 'info');
    return;
  }
  const fields = slReportFields();
  const judged = sampleReportConforms({ ...kept, lab_data: keptLab, test_category: kept.test_category || 'soil' });
  const conforms = judged === true ? 'yes' : (judged === false ? 'no' : 'pending');
  const saved = await slPersistMergedSample(kept.id, Object.assign({ status: 'complete', lab_data: parsed, conforms: conforms }, fields), dirty);
  if (!saved) return;
  if (!sampleHasLabData(saved)) {
    showToast('Lab data did not save — check connection and try again', 'error');
    return;
  }
  logSampleHistory({ sampleId: saved.id, testNo: saved.test_no, action: 'lab_complete', details: { type: 'soil', status: 'complete', testing_by: labTestingByLine(saved.lab_data) } });
  slDirtySections = new Set();
  currentSample = saved;
  slCurrentSample = saved;
  const reportLab = saved.lab_data || keptLab;
  const calc = calculateSieve(reportLab, reportLab.soil_sieve_nest || nestId, atterbergCalc(reportLab));
  await renderLB44(saved, reportLab, calc);
  switchView('report');
  showToast('LB-44 generated ✓', 'success');
  await slHandleDistribution(saved);
  refreshReportEmailBtn(saved);
  slEditingComplete = false;
}

// ── Aggregate manual report ────────────────────────────────────
async function slGenerateAggReport() {
  if (!slCurrentSample) { showToast('No sample loaded', 'error'); return; }
  if (slCurrentSample.lab_data && slCurrentSample.status === 'complete' && !slEditingComplete) {
    showToast('This sample is already complete — use Edit Report to change data', 'error');
    return;
  }
  const aggType = slCurrentSample.agg_type;
  if (!aggType || !AGG_TYPES[aggType]) { showToast('No aggregate type on this sample', 'error'); return; }

  const local = slCollectAggLab();
  const aggCalcPreview = calculateAggregate(local.sieve_data, local.agg_type || aggType);
  if (aggCalcPreview && aggCalcPreview.blockingErrors && aggCalcPreview.blockingErrors.length) {
    showToast(aggCalcPreview.blockingErrors[0], 'error');
    slShowCalcFlags(aggCalcPreview.blockingErrors);
    slUpdateSieveLive();
    return;
  }
  if (slEditingComplete && slCurrentSample.status === 'complete') {
    if (!confirmRetakeSpecSnapshot()) return;
  }
  local.spec_snapshot = takeSpecSnapshot('aggregate', slCurrentSample, local);
  const dirty = new Set(slDirtySections);
  const kept = await slPersistMergedSample(slCurrentSample.id, slSectionSaveUpdates(local), dirty);
  if (!kept) return;
  const keptLab = kept.lab_data || local;
  const pan = (keptLab.sieve_data && (keptLab.sieve_data.pan_weight || keptLab.sieve_data.wash_before)) || keptLab.total_sample_wt;
  if (!pan) {
    slAcceptSectionSave(kept, dirty);
    showToast('Saved. Enter the pan weight before generating the report.', 'info');
    return;
  }
  const fields = slReportFields();
  const conforms = aggCalcVerdict(calculateAggregate(keptLab.sieve_data, keptLab.agg_type || aggType, local.spec_snapshot));
  const saved = await slPersistMergedSample(kept.id, Object.assign({ status: 'complete', lab_data: local, conforms: conforms }, fields), dirty);
  if (!saved) return;
  if (!sampleHasLabData(saved)) {
    showToast('Lab data did not save — check connection and try again', 'error');
    return;
  }
  logSampleHistory({ sampleId: saved.id, testNo: saved.test_no, action: 'lab_complete', details: { type: 'aggregate', status: 'complete', agg_type: aggType, testing_by: labTestingByLine(saved.lab_data) } });
  slDirtySections = new Set();
  const reportLab = saved.lab_data || keptLab;
  const aggCalc = calculateAggregate(reportLab.sieve_data, reportLab.agg_type || aggType, reportLab.spec_snapshot) || aggCalcPreview;
  currentSample = saved;
  slCurrentSample = saved;
  await renderAggregateReport(saved, aggCalc);
  switchView('report');
  showToast('Aggregate report generated ✓', 'success');
  await slHandleDistribution(saved);
  refreshReportEmailBtn(saved);
  slEditingComplete = false;
}

// ── View report for loaded sample ──────────────────────────────
async function slViewReport() {
  if (!slCurrentSample) return;
  _approvalTarget = null;
  const fresh = await fetchSample(slCurrentSample.id, { forceFresh: true, requireLabData: true });
  if (!fresh || !sampleHasLabData(fresh)) { showToast('No lab data found', 'error'); return; }
  slCurrentSample = fresh;
  if (fresh.test_category === 'aggregate') {
    const aggCalc = calculateAggregate(fresh.lab_data.sieve_data, fresh.lab_data.agg_type || fresh.agg_type, fresh.lab_data.spec_snapshot);
    await renderAggregateReport(fresh, aggCalc);
  } else {
    const calc = calculateSieve(fresh.lab_data, fresh.soil_sieve_nest || fresh.lab_data?.soil_sieve_nest, atterbergCalc(fresh.lab_data));
    await renderLB44(fresh, fresh.lab_data, calc);
  }
  currentSample = fresh;
  switchView('report');
  // Show soil-lab edit button if this report was opened from soil lab
  const _editBtn = document.getElementById('rpt-soillab-edit-btn');
  if (_editBtn) _editBtn.style.display = (slCurrentSample && roleCanUseSoilModule()) ? '' : 'none';
  syncReportChrome();
  // Show email button if project has a distribution list
  refreshReportEmailBtn(fresh);
}

// ── Open nuclear density for loaded sample ─────────────────────
function slOpenNuclear() {
  if (!slCurrentSample) return;
  openNuclearDensity(slCurrentSample.id);
}

// ══════════════════════════════════════════════════════════════
// SOIL LAB — CREATE NEW SAMPLE
// ══════════════════════════════════════════════════════════════

let _slNsCat = 'soil'; // current category in the new-sample overlay

function slOpenNewSample() {
  _slNsCat = 'soil';
  const today = labtrakTodayISO();

  // Reset category tabs
  slNsSwitchCat('soil');

  // Clear all fields
  ['sl_ns_testno','sl_ns_contract','sl_ns_fa_project','sl_ns_contractor','sl_ns_road',
   'sl_ns_location','sl_ns_depth','sl_ns_elevation','sl_ns_source','sl_ns_material_type',
   'sl_ns_method_placed','sl_ns_remarks',
   'sl_ns_a_size_no','sl_ns_a_lab_no','sl_ns_a_material','sl_ns_a_est_qty',
   'sl_ns_a_examined_for','sl_ns_a_sampled_at','sl_ns_a_sampled_from','sl_ns_a_contract',
   'sl_ns_a_supplied_by','sl_ns_a_supply_location','sl_ns_a_contractor',
   'sl_ns_a_sampled_by','sl_ns_sampled_by'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  const sampleTypeEl = document.getElementById('sl_ns_sample_type');
  if (sampleTypeEl) sampleTypeEl.value = 'Field Control';
  const errEl = document.getElementById('sl_ns_err');
  if (errEl) errEl.textContent = '';

  // Set today's date
  const dateEl = document.getElementById('sl_ns_date_sampled');
  if (dateEl) dateEl.value = today;

  // Auto-fill tech name from currentUser
  const techEl = document.getElementById('sl_ns_sampled_by');
  if (techEl && currentUser && !techEl.value) {
    techEl.value = currentUser.initials || currentUser.name || '';
  }

  // Suggest next test number only when the lab can assign one now.
  if (typeof labtrakSampleCreateIsOffline === 'function' && labtrakSampleCreateIsOffline()) {
    syncLabtrakOfflineSampleNumberFields();
  } else {
    getNextTestNumber('soil').then(n => {
      const el = document.getElementById('sl_ns_testno');
      const hint = document.getElementById('sl_ns_testno_hint');
      if (el && !el.dataset.userTouched) el.value = n != null ? String(n) : '';
      if (hint) hint.textContent = n != null ? `(suggested: ${n})` : '';
      if (typeof syncLabtrakOfflineSampleNumberFields === 'function') syncLabtrakOfflineSampleNumberFields();
    });
  }

  document.getElementById('slNewSampleOverlay').classList.add('open');
}

function slNsSwitchCat(cat) {
  _slNsCat = cat;
  const soilTab = document.getElementById('sl_ns_tab_soil');
  const aggTab  = document.getElementById('sl_ns_tab_agg');
  const soilFld = document.getElementById('sl_ns_soil_fields');
  const aggFld  = document.getElementById('sl_ns_agg_fields');
  const aggRow  = document.getElementById('sl_ns_agg_type_row');
  const hint    = document.getElementById('sl_ns_testno_hint');

  if (soilTab) soilTab.classList.toggle('active', cat === 'soil');
  if (aggTab)  aggTab.classList.toggle('active',  cat === 'aggregate');
  if (soilFld) soilFld.style.display = cat === 'soil' ? '' : 'none';
  if (aggFld)  aggFld.style.display  = cat === 'aggregate' ? '' : 'none';
  if (aggRow)  aggRow.style.display  = cat === 'aggregate' ? '' : 'none';

  if (typeof labtrakSampleCreateIsOffline === 'function' && labtrakSampleCreateIsOffline()) {
    if (hint) hint.textContent = '(type it)';
    if (typeof syncLabtrakOfflineSampleNumberFields === 'function') syncLabtrakOfflineSampleNumberFields();
    return;
  }
  // Re-suggest test number for the chosen category
  getNextTestNumber(cat).then(n => {
    const el = document.getElementById('sl_ns_testno');
    if (el && !el.dataset.userTouched) el.value = n != null ? String(n) : '';
    if (hint) hint.textContent = n != null ? `(suggested: ${n})` : '';
  });
}

function slNsAutoFillProject(contract) {
  if (!contract) return;
  const proj = (allProjects || []).find(p =>
    p.contract && p.contract.toLowerCase() === contract.toLowerCase()
  );
  if (!proj) return;
  const set = (id, val) => { const el = document.getElementById(id); if (el && val) el.value = val; };
  set('sl_ns_fa_project', proj.fa_project);
  set('sl_ns_contractor', proj.contractor);
  set('sl_ns_road',       proj.road);
  set('sl_ns_a_contract', proj.contract);
  set('sl_ns_a_contractor', proj.contractor);
  const filled = [proj.contractor, proj.fa_project, proj.road].filter(Boolean).join(' · ');
  if (filled) showToast('✓ Project auto-filled', 'success');
}

async function slCreateNewSample() {
  const errEl = document.getElementById('sl_ns_err');
  if (errEl) errEl.textContent = '';

  const isAgg  = _slNsCat === 'aggregate';
  const today  = labtrakTodayISO();
  const gv     = id => (document.getElementById(id)?.value?.trim() || null);
  const offlineCreate = typeof labtrakSampleCreateIsOffline === 'function' && labtrakSampleCreateIsOffline();
  const reqNo  = gv('sl_ns_testno');
  const dateSampled = document.getElementById('sl_ns_date_sampled')?.value || today;

  // Build record
  let record;
  if (isAgg) {
    const material = gv('sl_ns_a_material');
    if (!material) {
      if (errEl) errEl.textContent = 'Material type is required for aggregate samples.';
      return;
    }
    record = {
      test_category:   'aggregate',
      sample_type:     'Field Control',
      agg_type:        document.getElementById('sl_ns_agg_type')?.value || null,
      contract:        gv('sl_ns_a_contract'),
      contractor:      gv('sl_ns_a_contractor'),
      location:        gv('sl_ns_a_sampled_at'),
      source:          gv('sl_ns_a_supplied_by'),
      sampled_by:      gv('sl_ns_a_sampled_by'),
      date_sampled:    dateSampled,
      material_type:   material,
      size_no:         gv('sl_ns_a_size_no'),
      lab_no:          gv('sl_ns_a_lab_no'),
      est_quantity:    gv('sl_ns_a_est_qty'),
      sampled_at:      gv('sl_ns_a_sampled_at'),
      examined_for:    gv('sl_ns_a_examined_for'),
      sampled_from:    gv('sl_ns_a_sampled_from'),
      supplied_by:     gv('sl_ns_a_supplied_by'),
      supply_location: gv('sl_ns_a_supply_location'),
      status:          'pending',
    };
  } else {
    const contract = gv('sl_ns_contract');
    if (!contract) {
      if (errEl) errEl.textContent = 'Contract number is required.';
      return;
    }
    record = {
      test_category:  'soil',
      sample_type:    gv('sl_ns_sample_type') || 'Field Control',
      contract,
      fa_project:     gv('sl_ns_fa_project'),
      contractor:     gv('sl_ns_contractor'),
      road:           gv('sl_ns_road'),
      location:       gv('sl_ns_location'),
      depth:          gv('sl_ns_depth'),
      elevation:      gv('sl_ns_elevation'),
      source:         gv('sl_ns_source'),
      material_type:  gv('sl_ns_material_type'),
      method_placed:  gv('sl_ns_method_placed'),
      date_sampled:   dateSampled,
      sampled_by:     gv('sl_ns_sampled_by'),
      remarks:        gv('sl_ns_remarks'),
      status:         'pending',
    };
  }

  // Disable button while saving
  const btn = document.getElementById('sl_ns_submit_btn');
  if (btn) { btn.textContent = 'Creating…'; btn.disabled = true; }

  // Attempt insert with retry on test_no conflict when online. Offline drafts
  // keep a stable id and the number the tech typed (if any).
  let inserted = null, lastError = null, queued = false;
  const draftGroup = labtrakDraftGroup();
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = { ...record };
    if (attempt === 0 && reqNo) row.test_no = reqNo;
    else if (attempt > 0 && !offlineCreate) {
      const next = await getNextTestNumber(_slNsCat);
      if (next != null) row.test_no = String(next);
    }
    const result = await dbWrite('samples', 'insert', row, null, { group: draftGroup });
    if (!result.error) { inserted = result.data; queued = !!result.queued; break; }
    lastError = result.error;
    const msg = (result.error.message || '').toLowerCase();
    if (!msg.includes('duplicate') && !msg.includes('unique') && !msg.includes('conflict')) break;
  }

  if (btn) {
    btn.textContent = offlineCreate ? 'SAVE DRAFT' : '＋ CREATE SAMPLE';
    btn.disabled = false;
  }

  if (!inserted) {
    const msg = lastError?.message || 'unknown error';
    if (errEl) errEl.textContent = 'Save failed: ' + msg;
    showToast('Could not create sample: ' + msg, 'error');
    return;
  }

  logSampleHistory({ sampleId: inserted.id, testNo: inserted.test_no || null, action: 'created', details: { test_category: inserted.test_category || _slNsCat, queued: !!queued } });

  document.getElementById('slNewSampleOverlay').classList.remove('open');
  if (queued) {
    if (typeof renderLabtrakOfflineDrafts === 'function') renderLabtrakOfflineDrafts();
    showToast(inserted.test_no
      ? ('Saved on this device as ' + inserted.test_no + '. Other devices see it after a successful push.')
      : 'Saved on this device. Other devices see it after a successful push.', 'info');
    return;
  }

  allSamples.unshift(inserted);
  slRenderQueue();
  loadSamples();
  setTimeout(() => slLoadSample(inserted.id), 150);
  showToast(`Sample ${inserted.test_no} created and loaded ✓`, 'success');
}

function slFormText(id) {
  const el = document.getElementById(id);
  return el ? (String(el.value || '').trim() || null) : null;
}

function slFormNum(id) {
  const el = document.getElementById(id);
  const v = parseFloat(el && el.value);
  return Number.isFinite(v) ? v : null;
}

function slCollectSoilLab() {
  const cur = normalizeLabData(slCurrentSample && slCurrentSample.lab_data) || {};
  const nestId = getActiveSoilSieveNestId();
  return {
    moisture: {
      container_no: slFormText('sl_moist_tin'),
      wt_wet: slFormNum('sl_moist_wet'),
      wt_dry: slFormNum('sl_moist_dry'),
      wt_tare: slFormNum('sl_moist_tare'),
    },
    liquid_limit: atlCollectLL('sl'),
    plastic_limit: atlCollectPL('sl'),
    organic: {
      bottle_no: slFormText('sl_org_bottle'),
      wt_wet_soil_bottle: slFormNum('sl_org_pre'),
      wt_dry_bottle: slFormNum('sl_org_post'),
      wt_bottle: slFormNum('sl_org_tare'),
    },
    sieves: collectSoilSieveValuesFromForm(),
    total_sample_wt: slFormNum('sl_total_wt'),
    wash_sample_wt: isNoWashSplitNest(nestId) ? null : slFormNum('sl_wash_wt'),
    soil_sieve_nest: nestId,
    section_techs: cur.section_techs || {},
    notes: cur.notes || 'Manual entry — LabTrak soil lab',
  };
}

function slCollectAggLab() {
  const cur = normalizeLabData(slCurrentSample && slCurrentSample.lab_data) || {};
  const aggType = (slCurrentSample && slCurrentSample.agg_type) || cur.agg_type || null;
  const spec = aggType && AGG_TYPES[aggType];
  const sieveData = {};
  if (spec) {
    spec.sieves.forEach(key => {
      const v = slFormNum('sl_agg_' + key);
      if (v != null) sieveData[key] = v;
    });
  }
  const pan = slFormNum('sl_agg_pan');
  if (pan != null) {
    sieveData.pan_weight = pan;
    sieveData.pan = pan;
  }
  const before = slFormNum('sl_agg_wash_before');
  const after = slFormNum('sl_agg_wash_after');
  if (before != null) sieveData.wash_before = before;
  if (after != null) sieveData.wash_after = after;
  return {
    agg_type: aggType,
    sieve_data: sieveData,
    wash_before: before,
    wash_after: after,
    total_sample_wt: before != null ? before : pan,
    section_techs: cur.section_techs || {},
    notes: cur.notes || 'Manual entry — LabTrak soil lab',
  };
}

function slSectionSaveUpdates(lab) {
  const updates = { lab_data: lab };
  if (slCurrentSample && !slCurrentSample.date_tested) {
    updates.date_tested = labtrakTodayISO();
  }
  return updates;
}

function slRenderTestingBy(lab) {
  const el = document.getElementById('sl_testing_by');
  if (!el) return;
  const line = labTestingByLine(lab);
  el.textContent = line || '—';
}

function slUpdateMoisturePreview() {
  const el = document.getElementById('sl_moist_pct');
  if (!el) return;
  const pct = labMoisturePercent({
    wt_wet: slFormNum('sl_moist_wet'),
    wt_dry: slFormNum('sl_moist_dry'),
    wt_tare: slFormNum('sl_moist_tare'),
  });
  const txt = pct == null ? '—' : pct.toFixed(1) + '%';
  el.textContent = txt;
  const pm = document.getElementById('sl_phone_moist');
  if (pm) pm.textContent = txt;
}

function slAcceptSectionSave(saved, dirty) {
  ['moisture', 'limits', 'grain_size', 'organic'].forEach(sec => {
    if (dirty.has(sec)) slDirtySections.delete(sec);
  });
  slCurrentSample = saved;
  currentSample = saved;
  const isAgg = saved.test_category === 'aggregate';
  slPrefill(saved.lab_data || {}, isAgg, saved, slDirtySections);
  if (saved.date_tested) {
    const testedEl = document.getElementById('sl_date_tested');
    if (testedEl && !testedEl.value) testedEl.value = saved.date_tested;
  }
  slRenderQueue();
}

async function slSaveLabSection(section) {
  if (!slCurrentSample) { showToast('No sample loaded', 'error'); return; }
  if (slLabSaveInFlight) return;
  const isAgg = slCurrentSample.test_category === 'aggregate';
  if (isAgg && section !== 'grain_size') {
    showToast('This aggregate sample saves grain size.', 'info');
    return;
  }
  slDirtySections.add(section);
  const local = isAgg ? slCollectAggLab() : slCollectSoilLab();
  if (!labSectionHasEntry(local, section)) {
    showToast('Enter ' + labSectionLabel(section).toLowerCase() + ' before saving.', 'error');
    return;
  }
  slLabSaveInFlight = true;
  try {
    const dirty = new Set([section]);
    const saved = await slPersistMergedSample(slCurrentSample.id, slSectionSaveUpdates(local), dirty);
    if (!saved) return;
    slAcceptSectionSave(saved, dirty);
    const line = labTestingByLine(saved.lab_data);
    showToast(labSectionLabel(section) + ' saved. Testing By: ' + (line || '—'), 'success');
    logSampleHistory({
      sampleId: saved.id,
      testNo: saved.test_no,
      action: 'lab_section_saved',
      details: { section: section, tech: labCurrentTechName(), testing_by: line },
    });
  } finally {
    slLabSaveInFlight = false;
  }
}

function slNoteLabSectionInput(ev) {
  const el = ev && ev.target;
  if (!el || !el.closest) return;
  const host = el.closest('[data-lab-section]');
  if (!host) return;
  const sec = host.getAttribute('data-lab-section');
  if (!sec) return;
  slDirtySections.add(sec);
  if (sec === 'moisture') slUpdateMoisturePreview();
}

function slWatchOpenSample() {
  slStopLabWatch();
  if (!slCurrentSample || !slCurrentSample.id) return;
  slLabWatchId = slCurrentSample.id;
  slLabWatchTimer = setInterval(function () { void slPullOpenSample(); }, 4000);
}

function slStopLabWatch() {
  if (slLabWatchTimer) clearInterval(slLabWatchTimer);
  slLabWatchTimer = null;
  slLabWatchId = null;
}

async function slPullOpenSample() {
  try {
  const id = slLabWatchId;
  if (!id || slLabSaveInFlight || !db || document.hidden) return;
  if (!slCurrentSample || slCurrentSample.id !== id) return;
  const soillab = document.getElementById('soillab-view');
  if (!soillab || !soillab.classList.contains('active')) return;
  const read = await db.from('samples').select('*').eq('id', id);
  if (!read || read.error || !read.data || !read.data.length) return;
  const fresh = read.data[0];
  fresh.lab_data = normalizeLabData(fresh.lab_data);
  const prev = normalizeLabData(slCurrentSample.lab_data);
  if (labSameStamp(fresh.updated_at, slCurrentSample.updated_at)) return;
  if (labSame(prev, fresh.lab_data)) {
    slCurrentSample = Object.assign({}, slCurrentSample, fresh, { lab_data: fresh.lab_data });
    upsertAllSample(slCurrentSample);
    return;
  }
  const beforeLine = labTestingByLine(prev);
  const isAgg = fresh.test_category === 'aggregate';
  slCurrentSample = Object.assign({}, slCurrentSample, fresh, { lab_data: fresh.lab_data });
  currentSample = slCurrentSample;
  upsertAllSample(slCurrentSample);
  patchCachedSampleRow(slCurrentSample);
  slPrefill(fresh.lab_data || {}, isAgg, slCurrentSample, slDirtySections);
  const afterLine = labTestingByLine(fresh.lab_data);
  if (afterLine !== beforeLine) showToast('Testing By: ' + (afterLine || '—'), 'info');
  else showToast('Lab data updated from another device', 'info');
  } catch (e) {
    console.warn('slPullOpenSample', e);
  }
}

document.addEventListener('input', slNoteLabSectionInput);
document.addEventListener('change', slNoteLabSectionInput);
document.addEventListener('visibilitychange', function () {
  if (!document.hidden) void slPullOpenSample();
});
window.addEventListener('focus', function () { void slPullOpenSample(); });

// ── Clear form ─────────────────────────────────────────────────
function slClearEntry() {
  slDirtySections = new Set();
  if (slCurrentSample && slCurrentSample.lab_data) {
    slPrefill(slCurrentSample.lab_data, slCurrentSample.test_category === 'aggregate', slCurrentSample);
  } else {
    ['sl_moist_tin','sl_moist_wet','sl_moist_dry','sl_moist_tare',
     'sl_ll_bottle','sl_ll_wet','sl_ll_dry','sl_ll_tare','sl_ll_blows',
     'sl_pl_bottle','sl_pl_wet','sl_pl_dry','sl_pl_tare',
     'sl_org_bottle','sl_org_pre','sl_org_post','sl_org_tare',
     'sl_total_wt','sl_wash_wt','sl_s_in2','sl_s_in1','sl_s_in38',
     'sl_s_no4','sl_s_no10','sl_s_no40','sl_s_no200',
     'sl_agg_pan'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
    slUpdateMoisturePreview();
    slRenderTestingBy(null);
    atlPrefill('sl', {});
  }
  const status = document.getElementById('sl_status');
  if (status) status.textContent = '';
  showToast('Unsaved edits cleared', 'success');
}

// ══════════════════════════════════════════════
// MULTIPOINT ATTERBERG LIMITS (T 89 Method A / T 90 trials)
// Shared by the Soil Lab (sl_), the legacy Lab Entry panel (m_) and the report edit overlay (e_).
// ══════════════════════════════════════════════
const ATL_FORMS = {
  sl: { llAnchor: 'sl_ll_bottle', plAnchor: 'sl_pl_bottle' },
  m: { llAnchor: 'm_ll_bottle', plAnchor: 'm_pl_bottle' },
  e: { llAnchor: 'e_ll_bottle', plAnchor: 'e_pl_bottle' },
};
const atlState = {};

function atlEsc(v) {
  return v == null ? '' : String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function atlNum(v) {
  if (v == null || v === '') return null;
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
}
function atlText(v) {
  const s = v == null ? '' : String(v).trim();
  return s || null;
}
function atlHasLegacyLL(ll) {
  return !!ll && [ll.wt_wet_soil_bottle, ll.wt_dry_bottle, ll.wt_bottle, ll.blows].some(v => v != null && v !== '');
}
// Saved method, or for older records: one-point when a single LL trial was saved, multipoint for new entry.
function atlDefaultLLMethod(ll) {
  ll = ll || {};
  const m = String(ll.method == null ? '' : ll.method).trim().toUpperCase();
  if (m === 'A' || m === 'MULTIPOINT' || m === 'MULTI') return 'A';
  if (m === 'B' || m === 'ONEPOINT' || m === 'ONE-POINT') return 'B';
  if (atlHasLegacyLL(ll)) return 'B';
  return 'A';
}
function atlBlankLL() { return { bottle_no: '', blows: '', wt_wet_soil_bottle: '', wt_dry_bottle: '', wt_bottle: '' }; }
function atlBlankPL() { return { bottle_no: '', wt_wet_soil_bottle: '', wt_dry_bottle: '', wt_bottle: '' }; }
function atlTrialFrom(t) {
  t = t || {};
  const v = (x) => (x == null ? '' : x);
  return { bottle_no: v(t.bottle_no), blows: v(t.blows), wt_wet_soil_bottle: v(t.wt_wet_soil_bottle), wt_dry_bottle: v(t.wt_dry_bottle), wt_bottle: v(t.wt_bottle) };
}

function atlMount(prefix) {
  const f = ATL_FORMS[prefix];
  if (!f || atlState[prefix]) return atlState[prefix];
  const llAnchor = document.getElementById(f.llAnchor);
  const plAnchor = document.getElementById(f.plAnchor);
  if (!llAnchor || !plAnchor) return null;
  const llGrid = llAnchor.closest('.manual-grid');
  const plGrid = plAnchor.closest('.manual-grid');
  if (!llGrid || !plGrid) return null;
  const st = { prefix, method: 'A', llTrials: [atlBlankLL(), atlBlankLL(), atlBlankLL()], plTrials: [atlBlankPL(), atlBlankPL()] };
  atlState[prefix] = st;

  const llWrap = document.createElement('div');
  llWrap.className = 'atl-wrap';
  llWrap.id = prefix + '_ll_limits_ui';
  llWrap.setAttribute('data-atl-prefix', prefix);
  llWrap.innerHTML =
    '<div class="atl-method" role="radiogroup" aria-label="Liquid limit method">' +
      '<span class="atl-method-lbl">Method</span>' +
      '<button type="button" class="atl-method-btn" data-atl-method="A" id="' + prefix + '_ll_method_a">Multipoint (Method A)</button>' +
      '<button type="button" class="atl-method-btn" data-atl-method="B" id="' + prefix + '_ll_method_b">One-point (Method B)</button>' +
    '</div>' +
    '<div class="atl-multi" id="' + prefix + '_ll_multi"></div>' +
    '<div class="atl-onepoint-slot" id="' + prefix + '_ll_onepoint"></div>' +
    '<div class="atl-results" id="' + prefix + '_ll_results" aria-live="polite"></div>';
  llGrid.parentNode.insertBefore(llWrap, llGrid);
  llWrap.querySelector('.atl-onepoint-slot').appendChild(llGrid);
  llWrap.querySelectorAll('[data-atl-method]').forEach(btn => {
    btn.addEventListener('click', () => atlSetLLMethod(prefix, btn.getAttribute('data-atl-method')));
  });

  const plWrap = document.createElement('div');
  plWrap.className = 'atl-wrap';
  plWrap.id = prefix + '_pl_limits_ui';
  plWrap.innerHTML =
    '<div class="atl-multi" id="' + prefix + '_pl_multi"></div>' +
    '<div class="atl-legacy-slot" id="' + prefix + '_pl_legacy" hidden></div>' +
    '<div class="atl-results" id="' + prefix + '_pl_results" aria-live="polite"></div>';
  plGrid.parentNode.insertBefore(plWrap, plGrid);
  const legacySlot = plWrap.querySelector('.atl-legacy-slot');
  // The legacy single-trial grid stays in place (hidden) so the Non-plastic (NP) checkbox keeps its styling.
  legacySlot.appendChild(plGrid);
  legacySlot.hidden = false;
  legacySlot.classList.add('atl-pl-legacy');
  const np = document.getElementById(prefix + '_pl_np');
  if (np) np.addEventListener('change', () => atlRefresh(prefix));
  llWrap.addEventListener('input', (ev) => atlOnTrialInput(prefix, ev));
  plWrap.addEventListener('input', (ev) => atlOnTrialInput(prefix, ev));
  llWrap.addEventListener('click', (ev) => atlOnTrialClick(prefix, ev));
  plWrap.addEventListener('click', (ev) => atlOnTrialClick(prefix, ev));
  return st;
}

function atlMountAll() {
  Object.keys(ATL_FORMS).forEach(atlMount);
}

function atlMarkDirty(prefix) {
  if (prefix === 'sl' && typeof slDirtySections !== 'undefined' && slDirtySections) slDirtySections.add('limits');
}

function atlSetLLMethod(prefix, method) {
  const st = atlState[prefix] || atlMount(prefix);
  if (!st) return;
  const next = method === 'B' ? 'B' : 'A';
  if (next !== st.method && next === 'A') {
    // Carry a typed one-point trial into trial 1 when the multipoint rows are still empty.
    const one = {
      bottle_no: (document.getElementById(prefix + '_ll_bottle') || {}).value || '',
      wt_wet_soil_bottle: (document.getElementById(prefix + '_ll_wet') || {}).value || '',
      wt_dry_bottle: (document.getElementById(prefix + '_ll_dry') || {}).value || '',
      wt_bottle: (document.getElementById(prefix + '_ll_tare') || {}).value || '',
      blows: (document.getElementById(prefix + '_ll_blows') || {}).value || '',
    };
    const emptyMulti = st.llTrials.every(t => Object.values(t).every(v => v === '' || v == null));
    if (emptyMulti && Object.values(one).some(v => v !== '')) st.llTrials[0] = one;
  }
  if (next !== st.method && next === 'B') {
    const bEl = document.getElementById(prefix + '_ll_blows');
    const legacyEmpty = ['bottle', 'wet', 'dry', 'tare', 'blows'].every(k => { const el = document.getElementById(prefix + '_ll_' + k); return !el || !el.value; });
    const t = st.llTrials.find(x => Object.values(x).some(v => v !== '' && v != null));
    if (bEl && legacyEmpty && t) {
      const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v == null ? '' : v; };
      set(prefix + '_ll_bottle', t.bottle_no); set(prefix + '_ll_wet', t.wt_wet_soil_bottle);
      set(prefix + '_ll_dry', t.wt_dry_bottle); set(prefix + '_ll_tare', t.wt_bottle); set(prefix + '_ll_blows', t.blows);
    }
  }
  st.method = next;
  atlMarkDirty(prefix);
  atlRender(prefix);
}

function atlOnTrialInput(prefix, ev) {
  const el = ev.target;
  if (!el || !el.getAttribute) return;
  const kind = el.getAttribute('data-atl-kind');
  if (!kind) return;
  const st = atlState[prefix];
  if (!st) return;
  const i = parseInt(el.getAttribute('data-atl-i'), 10);
  const field = el.getAttribute('data-atl-field');
  const list = kind === 'll' ? st.llTrials : st.plTrials;
  if (!list[i] || !field) return;
  list[i][field] = el.value;
  atlRefresh(prefix);
}

function atlOnTrialClick(prefix, ev) {
  const btn = ev.target && ev.target.closest ? ev.target.closest('[data-atl-act]') : null;
  if (!btn) return;
  const st = atlState[prefix];
  if (!st) return;
  const act = btn.getAttribute('data-atl-act');
  const kind = btn.getAttribute('data-atl-kind');
  const list = kind === 'll' ? st.llTrials : st.plTrials;
  if (act === 'add') {
    list.push(kind === 'll' ? atlBlankLL() : atlBlankPL());
  } else if (act === 'remove') {
    const i = parseInt(btn.getAttribute('data-atl-i'), 10);
    const min = kind === 'll' ? 3 : 1;
    if (list.length <= min) return;
    list.splice(i, 1);
  }
  atlMarkDirty(prefix);
  atlRender(prefix);
}

function atlTrialMoistureText(t) {
  const m = atterbergMoistureParts(t || {});
  return m.raw == null ? '—' : m.raw.toFixed(1) + '%';
}

function atlLLTrialHtml(prefix, t, i, count) {
  const id = (k) => prefix + '_llm_' + i + '_' + k;
  const inp = (k, label, type, step) =>
    '<div class="mf"><label for="' + id(k) + '">' + label + '</label><input type="' + type + '"' + (step ? ' step="' + step + '"' : '') +
    (type === 'number' ? ' inputmode="decimal"' : '') + ' id="' + id(k) + '" data-atl-kind="ll" data-atl-i="' + i + '" data-atl-field="' + k + '" value="' + atlEsc(t[k]) + '"></div>';
  return '<div class="atl-trial" data-atl-trial="ll-' + i + '">' +
    '<div class="atl-trial-head"><span class="atl-trial-no">Trial ' + (i + 1) + '</span>' +
      '<span class="atl-trial-moist">Moisture <strong data-atl-moist="ll-' + i + '">' + atlTrialMoistureText(t) + '</strong></span>' +
      (count > 3 ? '<button type="button" class="atl-remove" data-atl-act="remove" data-atl-kind="ll" data-atl-i="' + i + '" aria-label="Remove LL trial ' + (i + 1) + '">Remove</button>' : '') +
    '</div>' +
    '<div class="atl-grid atl-grid-ll">' +
      inp('blows', 'Blows for Closure', 'number', '1') +
      inp('bottle_no', 'Bottle No.', 'text') +
      inp('wt_wet_soil_bottle', 'Wt. Wet Soil &amp; Bottle', 'number', '0.01') +
      inp('wt_dry_bottle', 'Wt. Dry Soil &amp; Bottle', 'number', '0.01') +
      inp('wt_bottle', 'Wt. Bottle (Tare)', 'number', '0.01') +
    '</div></div>';
}

function atlPLTrialHtml(prefix, t, i, count) {
  const id = (k) => prefix + '_plm_' + i + '_' + k;
  const inp = (k, label, type, step) =>
    '<div class="mf"><label for="' + id(k) + '">' + label + '</label><input type="' + type + '"' + (step ? ' step="' + step + '"' : '') +
    (type === 'number' ? ' inputmode="decimal"' : '') + ' id="' + id(k) + '" data-atl-kind="pl" data-atl-i="' + i + '" data-atl-field="' + k + '" value="' + atlEsc(t[k]) + '"></div>';
  return '<div class="atl-trial" data-atl-trial="pl-' + i + '">' +
    '<div class="atl-trial-head"><span class="atl-trial-no">Trial ' + (i + 1) + '</span>' +
      '<span class="atl-trial-moist">Moisture <strong data-atl-moist="pl-' + i + '">' + atlTrialMoistureText(t) + '</strong></span>' +
      (count > 1 ? '<button type="button" class="atl-remove" data-atl-act="remove" data-atl-kind="pl" data-atl-i="' + i + '" aria-label="Remove PL trial ' + (i + 1) + '">Remove</button>' : '') +
    '</div>' +
    '<div class="atl-grid atl-grid-pl">' +
      inp('bottle_no', 'Bottle No.', 'text') +
      inp('wt_wet_soil_bottle', 'Wt. Wet Soil &amp; Bottle', 'number', '0.01') +
      inp('wt_dry_bottle', 'Wt. Dry Soil &amp; Bottle', 'number', '0.01') +
      inp('wt_bottle', 'Wt. Bottle (Tare)', 'number', '0.01') +
    '</div></div>';
}

function atlFlowChartSvg(multi, ll) {
  const pts = (multi.usable || []).slice().sort((a, b) => a.blows - b.blows);
  if (!pts.length) return '';
  const W = 320, H = 190, L = 38, R = 10, T = 10, B = 30;
  const ns = pts.map(p => p.blows).concat([25]);
  let nMin = Math.min.apply(null, ns), nMax = Math.max.apply(null, ns);
  nMin = Math.max(1, Math.min(10, Math.floor(nMin * 0.85)));
  nMax = Math.max(40, Math.ceil(nMax * 1.15));
  const ms = pts.map(p => p.moisture);
  if (multi.fit) ms.push(multi.fit.llAt25);
  let mMin = Math.floor(Math.min.apply(null, ms) - 2), mMax = Math.ceil(Math.max.apply(null, ms) + 2);
  if (mMax - mMin < 4) { mMax += 2; mMin -= 2; }
  const x = (n) => L + (Math.log10(n) - Math.log10(nMin)) / (Math.log10(nMax) - Math.log10(nMin)) * (W - L - R);
  const y = (m) => T + (mMax - m) / (mMax - mMin) * (H - T - B);
  let g = '';
  [10, 15, 20, 25, 30, 35, 40, 50].filter(n => n >= nMin && n <= nMax).forEach(n => {
    g += '<line x1="' + x(n).toFixed(1) + '" y1="' + T + '" x2="' + x(n).toFixed(1) + '" y2="' + (H - B) + '" class="atl-grid-line' + (n === 25 ? ' atl-25' : '') + '"/>' +
      '<text x="' + x(n).toFixed(1) + '" y="' + (H - B + 13) + '" class="atl-axis" text-anchor="middle">' + n + '</text>';
  });
  const step = (mMax - mMin) > 12 ? 4 : 2;
  for (let m = Math.ceil(mMin / step) * step; m <= mMax; m += step) {
    g += '<line x1="' + L + '" y1="' + y(m).toFixed(1) + '" x2="' + (W - R) + '" y2="' + y(m).toFixed(1) + '" class="atl-grid-line"/>' +
      '<text x="' + (L - 5) + '" y="' + (y(m) + 3).toFixed(1) + '" class="atl-axis" text-anchor="end">' + m + '</text>';
  }
  if (multi.fit) {
    const f = multi.fit;
    const yA = f.intercept + f.slope * Math.log10(nMin), yB = f.intercept + f.slope * Math.log10(nMax);
    g += '<line x1="' + x(nMin).toFixed(1) + '" y1="' + y(yA).toFixed(1) + '" x2="' + x(nMax).toFixed(1) + '" y2="' + y(yB).toFixed(1) + '" class="atl-fit"/>';
    g += '<line x1="' + L + '" y1="' + y(f.llAt25).toFixed(1) + '" x2="' + x(25).toFixed(1) + '" y2="' + y(f.llAt25).toFixed(1) + '" class="atl-25"/>';
    g += '<circle cx="' + x(25).toFixed(1) + '" cy="' + y(f.llAt25).toFixed(1) + '" r="4.5" class="atl-ll-pt"/>';
  }
  pts.forEach(p => { g += '<circle cx="' + x(p.blows).toFixed(1) + '" cy="' + y(p.moisture).toFixed(1) + '" r="4" class="atl-pt"/>'; });
  g += '<text x="' + ((L + W - R) / 2).toFixed(1) + '" y="' + (H - 3) + '" class="atl-axis" text-anchor="middle">Blows for Closure, N (log scale)</text>';
  return '<svg class="atl-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Flow curve: moisture content vs. blows' + (ll != null ? ', liquid limit ' + ll : '') + '">' + g + '</svg>';
}

function atlCollectLab(prefix) {
  const st = atlState[prefix];
  if (!st) return null;
  return { liquid_limit: atlCollectLL(prefix), plastic_limit: atlCollectPL(prefix) };
}

function atlTrialOut(t, withBlows) {
  const o = {
    bottle_no: atlText(t.bottle_no),
    wt_wet_soil_bottle: atlNum(t.wt_wet_soil_bottle),
    wt_dry_bottle: atlNum(t.wt_dry_bottle),
    wt_bottle: atlNum(t.wt_bottle),
  };
  if (withBlows) o.blows = atlNum(t.blows);
  return o;
}
function atlTrialEmpty(o) {
  return Object.keys(o).every(k => o[k] == null);
}

function atlCollectLL(prefix) {
  const st = atlState[prefix];
  const g = (id) => document.getElementById(id);
  const txt = (id) => { const el = g(id); return el ? atlText(el.value) : null; };
  const num = (id) => { const el = g(id); return el ? atlNum(el.value) : null; };
  if (!st || st.method !== 'A') {
    return {
      bottle_no: txt(prefix + '_ll_bottle'),
      wt_wet_soil_bottle: num(prefix + '_ll_wet'),
      wt_dry_bottle: num(prefix + '_ll_dry'),
      wt_bottle: num(prefix + '_ll_tare'),
      blows: num(prefix + '_ll_blows'),
      method: 'B',
    };
  }
  const trials = st.llTrials.map(t => atlTrialOut(t, true));
  while (trials.length > 3 && atlTrialEmpty(trials[trials.length - 1])) trials.pop();
  // Mirror the trial closest to 25 blows into the single-trial fields for older readers.
  let mirror = null;
  trials.forEach(t => {
    if (t.blows == null && t.wt_wet_soil_bottle == null) return;
    if (!mirror) { mirror = t; return; }
    const d = t.blows == null ? Infinity : Math.abs(t.blows - 25);
    const dm = mirror.blows == null ? Infinity : Math.abs(mirror.blows - 25);
    if (d < dm) mirror = t;
  });
  mirror = mirror || {};
  return {
    bottle_no: mirror.bottle_no != null ? mirror.bottle_no : null,
    wt_wet_soil_bottle: mirror.wt_wet_soil_bottle != null ? mirror.wt_wet_soil_bottle : null,
    wt_dry_bottle: mirror.wt_dry_bottle != null ? mirror.wt_dry_bottle : null,
    wt_bottle: mirror.wt_bottle != null ? mirror.wt_bottle : null,
    blows: mirror.blows != null ? mirror.blows : null,
    method: 'A',
    trials,
  };
}

function atlCollectPL(prefix) {
  const st = atlState[prefix];
  const npEl = document.getElementById(prefix + '_pl_np');
  const np = npEl ? !!npEl.checked : !!(st && st.plNp);
  if (!st) {
    const txt = (id) => { const el = document.getElementById(id); return el ? atlText(el.value) : null; };
    const num = (id) => { const el = document.getElementById(id); return el ? atlNum(el.value) : null; };
    return { bottle_no: txt(prefix + '_pl_bottle'), wt_wet_soil_bottle: num(prefix + '_pl_wet'), wt_dry_bottle: num(prefix + '_pl_dry'), wt_bottle: num(prefix + '_pl_tare'), non_plastic: np };
  }
  const trials = st.plTrials.map(t => atlTrialOut(t, false));
  while (trials.length > 1 && atlTrialEmpty(trials[trials.length - 1])) trials.pop();
  const first = trials.find(t => !atlTrialEmpty(t)) || trials[0] || {};
  const out = {
    bottle_no: first.bottle_no != null ? first.bottle_no : null,
    wt_wet_soil_bottle: first.wt_wet_soil_bottle != null ? first.wt_wet_soil_bottle : null,
    wt_dry_bottle: first.wt_dry_bottle != null ? first.wt_dry_bottle : null,
    wt_bottle: first.wt_bottle != null ? first.wt_bottle : null,
    non_plastic: np,
  };
  if (trials.filter(t => !atlTrialEmpty(t)).length > 1) out.trials = trials;
  return out;
}

function atlPrefill(prefix, lab) {
  const st = atlState[prefix] || atlMount(prefix);
  if (!st) return;
  lab = lab || {};
  const ll = lab.liquid_limit || {};
  const pl = lab.plastic_limit || {};
  st.method = atlDefaultLLMethod(ll);
  const llSaved = Array.isArray(ll.trials) ? ll.trials : [];
  st.llTrials = llSaved.length ? llSaved.map(atlTrialFrom) : [atlBlankLL(), atlBlankLL(), atlBlankLL()];
  while (st.llTrials.length < 3) st.llTrials.push(atlBlankLL());
  const plSaved = Array.isArray(pl.trials) ? pl.trials : [];
  if (plSaved.length) st.plTrials = plSaved.map(atlTrialFrom);
  else if ([pl.bottle_no, pl.wt_wet_soil_bottle, pl.wt_dry_bottle, pl.wt_bottle].some(v => v != null && v !== '')) st.plTrials = [atlTrialFrom(pl)];
  else st.plTrials = [atlBlankPL(), atlBlankPL()];
  st.plNp = !!(pl.non_plastic || pl.np);
  // Legacy one-point inputs
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v == null ? '' : v; };
  if (st.method === 'B') {
    set(prefix + '_ll_bottle', ll.bottle_no); set(prefix + '_ll_wet', ll.wt_wet_soil_bottle);
    set(prefix + '_ll_dry', ll.wt_dry_bottle); set(prefix + '_ll_tare', ll.wt_bottle); set(prefix + '_ll_blows', ll.blows);
  }
  const npEl = document.getElementById(prefix + '_pl_np');
  if (npEl) npEl.checked = st.plNp;
  atlRender(prefix);
}

function atlRender(prefix) {
  const st = atlState[prefix];
  if (!st) return;
  const wrap = document.getElementById(prefix + '_ll_limits_ui');
  if (wrap) {
    wrap.querySelectorAll('[data-atl-method]').forEach(b => {
      const on = b.getAttribute('data-atl-method') === st.method;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  const multi = document.getElementById(prefix + '_ll_multi');
  const slot = document.getElementById(prefix + '_ll_onepoint');
  if (multi) {
    multi.style.display = st.method === 'A' ? '' : 'none';
    multi.innerHTML = st.llTrials.map((t, i) => atlLLTrialHtml(prefix, t, i, st.llTrials.length)).join('') +
      '<div class="atl-actions"><button type="button" class="btn atl-add" data-atl-act="add" data-atl-kind="ll" id="' + prefix + '_ll_add_trial">+ Add trial</button>' +
      '<span class="atl-hint">Method A: 3 or more trials, with blows in the 25-35, 20-30 and 15-25 ranges.</span></div>';
  }
  if (slot) slot.style.display = st.method === 'B' ? '' : 'none';
  const plMulti = document.getElementById(prefix + '_pl_multi');
  if (plMulti) {
    plMulti.innerHTML = st.plTrials.map((t, i) => atlPLTrialHtml(prefix, t, i, st.plTrials.length)).join('') +
      '<div class="atl-actions"><button type="button" class="btn atl-add" data-atl-act="add" data-atl-kind="pl" id="' + prefix + '_pl_add_trial">+ Add trial</button>' +
      '<span class="atl-hint">T 90: run more than one trial when possible. The plastic limit is the average.</span></div>';
  }
  atlRefresh(prefix);
}

function atlRefresh(prefix) {
  const st = atlState[prefix];
  if (!st) return;
  const lab = atlCollectLab(prefix);
  if (!lab) return;
  // One-point LL moisture preview uses the legacy inputs as typed.
  const at = atterbergCalc(lab);
  st.llTrials.forEach((t, i) => {
    const el = document.querySelector('[data-atl-moist="ll-' + i + '"][id], #' + prefix + '_ll_multi [data-atl-moist="ll-' + i + '"]');
    if (el) el.textContent = atlTrialMoistureText(t);
  });
  st.plTrials.forEach((t, i) => {
    const el = document.querySelector('#' + prefix + '_pl_multi [data-atl-moist="pl-' + i + '"]');
    if (el) el.textContent = atlTrialMoistureText(t);
  });
  const llBox = document.getElementById(prefix + '_ll_results');
  if (llBox) {
    if (st.method === 'A') {
      const multi = t89MultipointLL(lab.liquid_limit);
      const fi = at.flowIndex != null ? at.flowIndex.toFixed(1) : '—';
      llBox.innerHTML =
        '<div class="atl-stats">' +
          '<div class="atl-stat hl"><span>Liquid Limit (T-89 A)</span><strong id="' + prefix + '_ll_value">' + atlEsc(at.llDisplay || '—') + '</strong></div>' +
          '<div class="atl-stat"><span>Flow Index</span><strong id="' + prefix + '_ll_flow_index">' + fi + '</strong></div>' +
          '<div class="atl-stat"><span>Trials used</span><strong>' + multi.usable.length + '</strong></div>' +
        '</div>' +
        atlFlowChartSvg(multi, at.llValid ? at.ll : null) +
        (multi.warnings.length ? '<ul class="atl-warn" id="' + prefix + '_ll_warnings">' + multi.warnings.map(w => '<li>' + atlEsc(w) + '</li>').join('') + '</ul>' : '');
    } else {
      const one = atterbergMoistureParts(lab.liquid_limit);
      llBox.innerHTML = '<div class="atl-stats">' +
        '<div class="atl-stat"><span>Moisture</span><strong>' + (one.raw == null ? '—' : one.raw.toFixed(1) + '%') + '</strong></div>' +
        '<div class="atl-stat hl"><span>Liquid Limit (T-89 B)</span><strong id="' + prefix + '_ll_value">' + atlEsc(at.llDisplay || '—') + '</strong></div>' +
        '</div>';
    }
  }
  const plBox = document.getElementById(prefix + '_pl_results');
  if (plBox) {
    const npEl = document.getElementById(prefix + '_pl_np');
    const np = npEl ? npEl.checked : false;
    const pm = t90PlasticTrials(lab.plastic_limit);
    plBox.innerHTML = '<div class="atl-stats">' +
      '<div class="atl-stat"><span>Average moisture</span><strong>' + (np ? '—' : (pm.avg == null ? '—' : pm.avg.toFixed(1) + '%')) + '</strong></div>' +
      '<div class="atl-stat hl"><span>Plastic Limit (T-90)</span><strong id="' + prefix + '_pl_value">' + atlEsc(at.plDisplay) + '</strong></div>' +
      '<div class="atl-stat hl"><span>Plasticity Index</span><strong id="' + prefix + '_pi_value">' + atlEsc(at.piDisplay) + '</strong></div>' +
      '</div>' +
      (pm.warnings.length && !np ? '<ul class="atl-warn">' + pm.warnings.map(w => '<li>' + atlEsc(w) + '</li>').join('') + '</ul>' : '');
  }
  const setTxt = (id, v) => { const n = document.getElementById(id); if (n) n.textContent = v || '—'; };
  setTxt(prefix + '_ll_box_val', at.llDisplay);
  setTxt(prefix + '_pl_box_val', at.plDisplay);
  setTxt(prefix + '_sum_ll', at.llDisplay);
  setTxt(prefix + '_sum_pl', at.plDisplay);
  setTxt(prefix + '_sum_pi', at.piDisplay);
  setTxt(prefix + '_phone_ll', at.llDisplay);
  setTxt(prefix + '_phone_pl', at.plDisplay);
  setTxt(prefix + '_phone_pi', at.piDisplay);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', atlMountAll);
else atlMountAll();

async function slPhoneSaveDirty() {
  if (!slCurrentSample) { showToast('No sample loaded', 'error'); return; }
  const order = ['moisture', 'limits', 'grain_size', 'organic'];
  const dirty = order.filter(s => slDirtySections.has(s));
  if (dirty.length) {
    for (const sec of dirty) await slSaveLabSection(sec);
    return;
  }
  const isAgg = slCurrentSample.test_category === 'aggregate';
  await slSaveLabSection(isAgg ? 'grain_size' : 'moisture');
}
