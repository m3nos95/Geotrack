import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const SHOT_DIR = process.env.GUIDED4_SHOT_DIR || '';

function rectsOverlap(a, b) {
  return !(a.right <= b.left + 1 || a.left >= b.right - 1 || a.bottom <= b.top + 1 || a.top >= b.bottom - 1);
}

async function setVP(send, w, h, mobile = false) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
}

async function snapShot(send, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(SHOT_DIR, name), Buffer.from(shot.data, 'base64'));
}

const SNAP = `(() => {
  const st = LabTrakGuide.getState();
  const card = document.getElementById('ltGuideCard');
  const spot = document.getElementById('ltGuideSpotlight');
  const spotActive = spot && spot.classList.contains('active');
  const rr = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
  const blurred = Array.from(document.querySelectorAll('body *')).filter(el => {
    const cs = getComputedStyle(el);
    const bf = cs.backdropFilter || cs.webkitBackdropFilter || 'none';
    const f = cs.filter || 'none';
    if (!(bf.includes('blur') || /blur\\(/.test(f))) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden';
  }).map(el => el.id || el.className).slice(0, 5);
  return {
    flowId: st.flowId,
    stepIndex: st.stepIndex,
    stepId: st.stepId,
    fallback: st.fallback,
    badge: document.getElementById('ltGuideBadge')?.textContent || '',
    spotActive,
    cardRect: card ? rr(card) : null,
    spotRect: spotActive ? rr(spot) : null,
    blurred,
    view: typeof getActiveViewName === 'function' ? getActiveViewName() : '',
  };
})()`;

async function walkFlow(evaluate, send, flowId, label, expectedTotal, shotSteps = {}) {
  await evaluate(`LabTrakGuide.start(${JSON.stringify(flowId)}, { restart: true })`);
  await new Promise(r => setTimeout(r, 320));
  const total = await evaluate(`LabTrakGuide.getState().stepCount`);
  assert.equal(total, expectedTotal, `${label}: expected ${expectedTotal} steps, got ${total}`);
  let highlightedCount = 0;
  let fallbackCount = 0;
  const fallbacks = [];
  for (let i = 0; i < total; i++) {
    await new Promise(r => setTimeout(r, 320));
    const snap = await evaluate(SNAP);
    assert.equal(snap.flowId, flowId, `${label}: flow active`);
    assert.equal(snap.stepIndex, i, `${label}: step ${i} index mismatch (got ${snap.stepIndex}, id=${snap.stepId}) — no silent skipping`);
    assert.equal(snap.badge, `Step ${i + 1} of ${total}`, `${label}: badge mismatch on ${snap.stepId}`);
    assert.ok(snap.cardRect && snap.cardRect.width > 100 && snap.cardRect.height > 60, `${label}: card visible on ${snap.stepId}`);
    assert.equal(snap.blurred.length, 0, `${label}: blur found on ${snap.stepId}: ${snap.blurred.join(', ')}`);
    if (snap.spotActive && snap.spotRect) {
      highlightedCount++;
      assert.ok(snap.spotRect.width > 4 && snap.spotRect.height > 4, `${label}: non-empty spotlight on ${snap.stepId}`);
      assert.equal(rectsOverlap(snap.cardRect, snap.spotRect), false,
        `${label}: tooltip overlaps spotlight on ${snap.stepId}: card=${JSON.stringify(snap.cardRect)} spot=${JSON.stringify(snap.spotRect)}`);
    } else {
      fallbackCount++;
      fallbacks.push(snap.stepId + (snap.fallback ? '' : '(large)'));
    }
    if (shotSteps[snap.stepId]) {
      await snapShot(send, shotSteps[snap.stepId]);
    }
    if (i < total - 1) await evaluate(`LabTrakGuide.next()`);
  }
  await evaluate(`LabTrakGuide.stop()`);
  return { total, highlightedCount, fallbackCount, fallbacks };
}

const SEED_MOCK = `(() => {
  const M = {
    projects: [{ id: 'proj-1', contract: 'T202601', road: 'SR 1 Corridor', contractor: 'Diamond State Paving', created_at: '2026-12-01T10:00:00Z' }],
    samples: [{ id: 'samp-1', test_no: 'S-26-014', contract: 'T202601', sample_type: 'Soil', status: 'pending', date_sampled: '2026-12-12', location: 'Sta 14+50', archived: false }],
    field_tests: [{ id: 'ft-1', test_no: 'FC-26-008', contract: 'T202601', test_category: 'Nuclear Density', location: 'Sta 14+50', status: 'complete', test_date: '2026-12-14', gps_lat: 39.158, gps_lng: -75.524 }],
    approved_sources: [{ id: 'src-1', name: 'York Sand & Gravel', location: 'Dover, DE', statuses: { '57': { status: 'approved', sample_date: '2026-12-01', sample_no: 'A-26-101' } } }],
    r18_labs: [{ id: 'lab-1', name: 'Dover Central Lab', location: 'Dover, DE', active: true }],
    r18_equipment: [{ id: 'eq-1', lab_id: 'lab-1', name: 'Compression Machine #1', serial_number: 'CM-4401', status: 'active' }],
    r18_procedures: [{ id: 'proc-1', lab_id: 'lab-1', equipment_id: 'eq-1', procedure_name: 'Annual Calibration', interval_days: 365, last_done: '2026-06-01', next_due: '2027-06-01' }],
    r18_procedure_history: [{ id: 'ph-1', lab_id: 'lab-1', equipment_id: 'eq-1', procedure_name: 'Annual Calibration', performed_at: '2026-06-01', performed_by: 'J. Doe', result: 'pass' }],
    r18_corrective_actions: [{ id: 'ca-1', lab_id: 'lab-1', title: 'Sieve #200 wear', status: 'open', opened_at: '2026-12-10' }],
    r18_methods: [{ id: 'm-1', code: 'AASHTO T 22', title: 'Compressive Strength of Cylindrical Concrete Specimens', active: true }],
    app_users: [{ id: 'u-1', name: 'Aaron Admin', role: 'admin', email: 'admin@lab.example', can_approve: true }],
  };
  function mkQuery(tbl) {
    const rows = Array.isArray(M[tbl]) ? M[tbl].slice() : [];
    const res = { data: rows, error: null, count: rows.length };
    const q = {
      select() { return q; }, eq() { return q; }, neq() { return q; }, in() { return q; },
      ilike() { return q; }, or() { return q; }, is() { return q; }, not() { return q; },
      gte() { return q; }, lte() { return q; }, order() { return q; }, limit() { return q; },
      range() { return q; },
      single() { return Promise.resolve({ data: rows[0] || null, error: null }); },
      maybeSingle() { return Promise.resolve({ data: rows[0] || null, error: null }); },
      insert() { return Promise.resolve({ data: rows[0] || {}, error: null }); },
      update() { return q; }, upsert() { return Promise.resolve({ data: rows, error: null }); },
      delete() { return q; },
      then(resolve, reject) { return Promise.resolve(res).then(resolve, reject); },
    };
    return q;
  }
  window.db = {
    from: (tbl) => mkQuery(tbl),
    rpc: () => Promise.resolve({ data: [], error: null }),
    auth: {
      getSession: () => Promise.resolve({ data: { session: { user: { id: 'u-1', email: 'admin@lab.example' } } }, error: null }),
      getUser: () => Promise.resolve({ data: { user: { id: 'u-1', email: 'admin@lab.example' } }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: '' } }) }) },
  };
  if (typeof allSamples !== 'undefined') allSamples = M.samples.slice();
  if (typeof allProjects !== 'undefined') allProjects = M.projects.slice();
  if (typeof allUsers !== 'undefined') allUsers = M.app_users.slice();
  return true;
})()`;

async function setRole(evaluate, user) {
  await evaluate(`(() => {
    document.querySelectorAll('#setupOverlay,#userOverlay').forEach(e => e.style.display = 'none');
    if (typeof closeSettingsGroup === 'function') try { closeSettingsGroup(); } catch {}
    currentUser = window.currentUser = ${JSON.stringify(user)};
    if (typeof applyRoleUI === 'function') applyRoleUI(currentUser.role);
    if (typeof updateGuidedHelpVisibility === 'function') updateGuidedHelpVisibility();
    const gTile = document.getElementById('home-app-geotrak');
    if (gTile && (currentUser.role === 'admin' || currentUser.role === 'section_admin')) gTile.hidden = false;
    const cTile = document.getElementById('home-app-contrak');
    if (cTile && (currentUser.role === 'admin' || currentUser.role === 'section_admin')) cTile.hidden = false;
    const pwa = document.getElementById('ltInstallBanner');
    if (pwa) pwa.hidden = false;
    return currentUser.role;
  })()`);
  await new Promise(r => setTimeout(r, 150));
}

await withLabtrakPage(ROOT, async ({ evaluate, send }) => {
  await evaluate(SEED_MOCK);

  // Verify Settings -> Help lists all role-filtered guides for admin vs core vs ccrl
  await setRole(evaluate, { id: 'adm-1', name: 'Aaron Admin', role: 'admin', can_approve: true });
  const adminVisibleSwitches = await evaluate(`
    Array.from(document.querySelectorAll('#settingsGroup-help .comfort-mode-control'))
      .filter(el => !el.hidden).map(el => el.id)
  `);
  assert.ok(adminVisibleSwitches.includes('coreDrillGuidedModeControl'), 'admin sees Core Drill switch');
  assert.ok(adminVisibleSwitches.includes('r18StaffGuidedModeControl'), 'admin sees R-18 Staff switch');
  assert.ok(adminVisibleSwitches.includes('adminSettingsGuidedModeControl'), 'admin sees Admin & Settings switch');
  assert.ok(!adminVisibleSwitches.includes('ccrlGuidedModeControl'), 'admin does not see CCRL switch');
  assert.ok(!adminVisibleSwitches.includes('supplierGuidedModeControl'), 'admin does not see Supplier switch');
  assert.ok(!adminVisibleSwitches.includes('pmGuidedModeControl'), 'admin does not see PM switch');

  const summary = [];

  for (const vp of [
    { name: 'desktop', w: 1440, h: 900, mobile: false },
    { name: 'mobile', w: 390, h: 844, mobile: true },
  ]) {
    await setVP(send, vp.w, vp.h, vp.mobile);

    // 1. Core Drill (core role)
    await setRole(evaluate, { id: 'core-1', name: 'Chris Core', role: 'core' });
    await evaluate(`switchView('coredrill')`);
    await new Promise(r => setTimeout(r, 250));
    const cdBtnVisible = await evaluate(`(() => { const b = document.getElementById('btnCoreDrillGuided'); return !!b && !b.hidden; })()`);
    assert.equal(cdBtnVisible, true, `${vp.name}: Core Drill header button visible for core role`);
    const cdRes = await walkFlow(evaluate, send, 'core-drill', `${vp.name} core-drill`, 6, {
      'cd-start': `${vp.name}-coredrill-start.png`,
    });
    summary.push(`${vp.name} core-drill: ${cdRes.highlightedCount}/${cdRes.total} highlighted, ${cdRes.fallbackCount} fallback${cdRes.fallbacks.length ? ' [' + cdRes.fallbacks.join(',') + ']' : ''}`);

    // 2. R-18 Staff (lab role)
    await setRole(evaluate, { id: 'lab-1', name: 'Morgan Lab', role: 'lab' });
    await evaluate(`switchView('r18')`);
    await new Promise(r => setTimeout(r, 500));
    const r18StaffBtn = await evaluate(`(() => { const b = document.getElementById('btnR18StaffGuided'); return !!b && !b.hidden; })()`);
    assert.equal(r18StaffBtn, true, `${vp.name}: R-18 Staff header button visible for lab role`);
    const r18Res = await walkFlow(evaluate, send, 'r18-staff', `${vp.name} r18-staff`, 8, {
      'r18s-checklists': `${vp.name}-r18-checklists.png`,
    });
    summary.push(`${vp.name} r18-staff: ${r18Res.highlightedCount}/${r18Res.total} highlighted, ${r18Res.fallbackCount} fallback${r18Res.fallbacks.length ? ' [' + r18Res.fallbacks.join(',') + ']' : ''}`);

    // 3. MapTrak & GeoTrak (admin)
    await setRole(evaluate, { id: 'adm-1', name: 'Aaron Admin', role: 'admin', can_approve: true });
    const mtRes = await walkFlow(evaluate, send, 'maptrak-geotrak', `${vp.name} maptrak-geotrak`, 6, {
      'mt-layers': `${vp.name}-maptrak-layers.png`,
    });
    summary.push(`${vp.name} maptrak-geotrak: ${mtRes.highlightedCount}/${mtRes.total} highlighted, ${mtRes.fallbackCount} fallback${mtRes.fallbacks.length ? ' [' + mtRes.fallbacks.join(',') + ']' : ''}`);

    // 4. ConTrak (admin)
    const ctRes = await walkFlow(evaluate, send, 'contrak', `${vp.name} contrak`, 5);
    summary.push(`${vp.name} contrak: ${ctRes.highlightedCount}/${ctRes.total} highlighted, ${ctRes.fallbackCount} fallback${ctRes.fallbacks.length ? ' [' + ctRes.fallbacks.join(',') + ']' : ''}`);

    // 5. BoreLog (lab)
    await setRole(evaluate, { id: 'lab-1', name: 'Morgan Lab', role: 'lab' });
    const blRes = await walkFlow(evaluate, send, 'borelog', `${vp.name} borelog`, 5);
    summary.push(`${vp.name} borelog: ${blRes.highlightedCount}/${blRes.total} highlighted, ${blRes.fallbackCount} fallback${blRes.fallbacks.length ? ' [' + blRes.fallbacks.join(',') + ']' : ''}`);

    // 6. Approved Sources & SOS (field)
    await setRole(evaluate, { id: 'fld-1', name: 'Taylor Field', role: 'field' });
    const srcRes = await walkFlow(evaluate, send, 'sources-sos', `${vp.name} sources-sos`, 6);
    summary.push(`${vp.name} sources-sos: ${srcRes.highlightedCount}/${srcRes.total} highlighted, ${srcRes.fallbackCount} fallback${srcRes.fallbacks.length ? ' [' + srcRes.fallbacks.join(',') + ']' : ''}`);

    // 7. Handwritten Sheets (field)
    const hwRes = await walkFlow(evaluate, send, 'handwritten-sheets', `${vp.name} handwritten-sheets`, 5);
    summary.push(`${vp.name} handwritten-sheets: ${hwRes.highlightedCount}/${hwRes.total} highlighted, ${hwRes.fallbackCount} fallback${hwRes.fallbacks.length ? ' [' + hwRes.fallbacks.join(',') + ']' : ''}`);

    // 8. Section Admin (section_admin)
    await setRole(evaluate, { id: 'sa-1', name: 'Sam Section', role: 'section_admin', can_approve: true });
    const saRes = await walkFlow(evaluate, send, 'section-admin', `${vp.name} section-admin`, 6);
    summary.push(`${vp.name} section-admin: ${saRes.highlightedCount}/${saRes.total} highlighted, ${saRes.fallbackCount} fallback${saRes.fallbacks.length ? ' [' + saRes.fallbacks.join(',') + ']' : ''}`);

    // 9. Admin & Settings (admin)
    await setRole(evaluate, { id: 'adm-1', name: 'Aaron Admin', role: 'admin', can_approve: true });
    const admRes = await walkFlow(evaluate, send, 'admin-settings', `${vp.name} admin-settings`, 7, {
      'adm-people-dir': `${vp.name}-admin-people.png`,
    });
    summary.push(`${vp.name} admin-settings: ${admRes.highlightedCount}/${admRes.total} highlighted, ${admRes.fallbackCount} fallback${admRes.fallbacks.length ? ' [' + admRes.fallbacks.join(',') + ']' : ''}`);

    // 10. Getting Started Tour (admin)
    const gsRes = await walkFlow(evaluate, send, 'getting-started', `${vp.name} getting-started`, 7, {
      'gs-install-pwa': `${vp.name}-tour-pwa.png`,
    });
    summary.push(`${vp.name} getting-started: ${gsRes.highlightedCount}/${gsRes.total} highlighted, ${gsRes.fallbackCount} fallback${gsRes.fallbacks.length ? ' [' + gsRes.fallbacks.join(',') + ']' : ''}`);
  }

  console.log('guided-ops-admin-smoke.mjs passed (0 skipped, 0 overlap, 0 blur):');
  for (const line of summary) console.log('  ' + line);
});
