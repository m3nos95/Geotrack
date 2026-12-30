import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SHOT_DIR = process.env.GUIDED3_SHOT_DIR || '';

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
    await new Promise(r => setTimeout(r, 300));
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
    supplier_profiles: [{
      id: 'prof-1', company_id: 'sup-1', plant_key: 'sup-1',
      company_name: 'Eastern Concrete Co.', address: '120 Quarry Rd, Dover, DE 19901',
      phone: '302-555-0199', email: 'dispatch@easternconcrete.example', contact_name: 'Pat Rivera',
      logo_url: '', updated_at: '2026-12-20T12:00:00Z'
    }],
    mix_designs: [{
      id: 'mix-1', owner_id: 'sup-1', company_id: 'sup-1',
      name: 'Class A — 4000 psi', supplier: 'Eastern Concrete Co.', concrete_class: 'A',
      required_fc: 4000, cement_sks: '6.0', plant: 'Dover Plant 1',
      cement1: 'Riverside', cement1_pct: 75, cement2: 'EarthCem', cement2_pct: 25,
      status: 'pending', submitted_by: 'Pat Rivera', updated_at: '2026-12-28T12:00:00Z'
    }, {
      id: 'mix-2', owner_id: 'sup-1', company_id: 'sup-1',
      name: 'Class B — 3500 psi', supplier: 'Eastern Concrete Co.', concrete_class: 'B',
      required_fc: 3500, cement_sks: '5.5', plant: 'Dover Plant 1',
      cement1: 'Riverside', cement1_pct: 100,
      status: 'approved', submitted_by: 'Pat Rivera', updated_at: '2026-12-20T12:00:00Z'
    }],
    concrete_tickets: [{
      id: 't-101', owner_id: 'sup-1', status: 'issued', ticket_no: 'ETK-101', truck_no: '42',
      contract: 'T202601', ticket_date: '2026-12-29', quantity_cy: 9.5, material_kind: 'concrete',
      material_type: 'Class A — 4000 psi', mix_name_raw: 'Class A — 4000 psi', mix_design_id: 'mix-2',
      plant: 'Dover Plant 1', supplier_name: 'Eastern Concrete Co.', job_location: 'SR 1 Bridge Deck',
      batch_time: '2026-12-29T12:00:00Z', flags: [{ code: 'time_warn', label: 'Near discharge limit', severity: 'warn' }]
    }],
    concrete_sets: [{
      id: 'set-1', test_no: 'C-26-001', contract: 'T202601', pour_location: 'Pier 2 Footing',
      cast_date: '2026-12-01', supplier: 'Eastern Concrete Co.', mix_design: 'Class B — 3500 psi',
      required_fc: 3500, approved: true, released: true
    }],
    concrete_cylinders: [{
      id: 'cyl-1', set_id: 'set-1', label: 'Cyl A', age_days: 28, strength_psi: 4320, break_date: '2026-12-29'
    }],
    projects: [{
      id: 'proj-1', contract: 'T202601', road: 'SR 1 Corridor Improvements', contractor: 'Diamond State Paving',
      pm_id: 'pm-1', pm_name: 'Jordan PM', created_at: '2026-12-01T10:00:00Z'
    }],
    sos_letters: [{
      id: 'let-1', contract: 'T202601', title: 'Aggregate Source Letter', contractor: 'Diamond State Paving',
      letter_date: '2026-12-10', revision: 'Rev 1', sources: [{ name: 'York Sand' }], created_at: '2026-12-10T10:00:00Z'
    }],
    samples: [{
      id: 'samp-1', test_no: 'S-26-014', contract: 'T202601', sample_type: 'Soil', status: 'complete',
      date_sampled: '2026-12-12', location: 'Sta 14+50', archived: false, lab_data: { approved: true }
    }],
    field_tests: [{
      id: 'ft-1', test_no: 'FC-26-008', contract: 'T202601', test_category: 'Nuclear Density',
      location: 'Sta 14+50', status: 'complete', test_date: '2026-12-14'
    }],
    ticket_rules: [{ id: 1, max_batch_to_discharge_min: 90, max_water_added_gal: 5, unapproved_mix_action: 'flag' }],
    r18_labs: [{ id: 'lab-1', name: 'Dover Central Lab', location: 'Dover, DE', active: true }],
    r18_equipment: [{ id: 'eq-1', lab_id: 'lab-1', name: 'Compression Machine #1', serial_number: 'CM-4401', status: 'active' }],
    r18_procedures: [{ id: 'proc-1', lab_id: 'lab-1', equipment_id: 'eq-1', name: 'Annual Load Calibration', interval_months: 12, next_due: '2027-06-01' }],
  };
  const q = (t) => {
    const b = {
      select() { return b; }, order() { return b; }, limit() { return b; }, gt() { return b; },
      eq() { return b; }, in() { return b; }, range() { return b; }, is() { return b; },
      gte() { return b; }, neq() { return b; }, ilike() { return b; }, or() { return b; },
      match() { return b; }, single() { return b; }, maybeSingle() { return b; },
      upsert() { return b; }, insert() { return b; }, update() { return b; }, delete() { return b; },
      then(res, rej) {
        const rows = (M[t] || []).slice();
        return Promise.resolve({ data: rows, error: null, count: rows.length }).then(res, rej);
      }
    };
    return b;
  };
  db = window.db = {
    from: q,
    rpc: () => q('rpc'),
    channel() { return { on() { return this; }, subscribe() { return this; } }; },
    removeChannel() {},
    auth: {
      getSession: async () => ({ data: { session: null } }),
      getUser: async () => ({ data: { user: null } }),
      onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }
    },
    storage: { from() { return { createSignedUrl: async () => ({ data: null }), getPublicUrl: () => ({ data: { publicUrl: '' } }) }; } }
  };
  allProjects = window.allProjects = M.projects.slice();
  try {
    localStorage.setItem('labtrak_mix_designs', JSON.stringify(M.mix_designs.map(d => ({
      id: d.id, ownerId: d.owner_id, name: d.name, supplier: d.supplier, concreteClass: d.concrete_class,
      requiredFc: d.required_fc, cementSks: d.cement_sks, plant: d.plant, cement1: d.cement1, cement1Pct: d.cement1_pct,
      cement2: d.cement2, cement2Pct: d.cement2_pct, status: d.status, submittedBy: d.submitted_by, updatedAt: d.updated_at
    }))));
  } catch {}
  return true;
})()`;

const res = await withLabtrakPage(ROOT, async ({ evaluate, send }) => {
  await evaluate(SEED_MOCK);

  const login = (role, extra = {}) => evaluate(`(() => {
    document.querySelectorAll('#setupOverlay,#userOverlay').forEach(e => e.style.display = 'none');
    currentUser = window.currentUser = Object.assign({ id: '${role}-1', username: 'smoke-${role}', name: 'Smoke ${role}', role: '${role}', email: 'smoke@deldot.gov' }, ${JSON.stringify(extra)});
    if (typeof applyRoleUI === 'function') applyRoleUI('${role}');
    if (typeof updateGuidedHelpVisibility === 'function') updateGuidedHelpVisibility();
    try { localStorage.removeItem('labtrak_guide_progress_v2'); } catch {}
    return true;
  })()`);

  const out = {};
  const sizes = [[1440, 900, false, 'desktop'], [390, 844, true, 'mobile']];

  for (const [w, h, m, tag] of sizes) {
    await setVP(send, w, h, m);

    // 1. E-Ticketing as admin (all 10 steps, incl. Missing Tickets)
    await login('admin');
    await evaluate(`switchView('etickets'); true`);
    await new Promise(r => setTimeout(r, 650));
    out[tag + '-etickets-admin'] = await walkFlow(
      evaluate, send, 'etickets', tag + '-etickets-admin', 10,
      tag === 'desktop' ? { 'etk-missing': '01-etickets-missing-desktop.png' } : { 'etk-scan': '02-etickets-scan-mobile.png' }
    );

    // 1b. E-Ticketing as field (7 steps, no office More menu)
    await login('field');
    await evaluate(`switchView('etickets'); true`);
    await new Promise(r => setTimeout(r, 350));
    out[tag + '-etickets-field'] = await walkFlow(evaluate, send, 'etickets', tag + '-etickets-field', 7);

    // 2. Mix Designs & Companies as concrete tech (8 steps)
    await login('concrete');
    await evaluate(`switchView('concrete'); switchConcreteTab('mixes'); true`);
    await new Promise(r => setTimeout(r, 350));
    const concBtns = await evaluate(`(() => {
      const c = document.getElementById('btnConcreteGuidedTabs');
      const s = document.getElementById('btnSupplierGuided');
      return { concVis: !c.hidden, supVis: !s.hidden, helpMenu: !!document.getElementById('ltHelpMenu') };
    })()`);
    assert.deepEqual(concBtns, { concVis: true, supVis: false, helpMenu: true }, tag + ': concrete role keeps the Concrete guide available, not the Supplier guide, and Help menu exists');
    out[tag + '-mix-designs'] = await walkFlow(
      evaluate, send, 'mix-designs', tag + '-mix-designs', 8,
      tag === 'desktop' ? { 'md-review': '03-mix-designs-review-desktop.png' } : {}
    );

    // 3. Supplier Portal as supplier (9 steps)
    await login('supplier', { id: 'sup-1', company_id: 'sup-1', name: 'Eastern Concrete Co.' });
    await evaluate(`(async () => {
      switchView('concrete');
      switchConcreteTab('portal');
      if (typeof ltLoadModule === 'function') await ltLoadModule('supplier');
      if (typeof renderSupplierPortal === 'function') await renderSupplierPortal();
      return true;
    })()`);
    await new Promise(r => setTimeout(r, 450));
    const supBtns = await evaluate(`(() => {
      const c = document.getElementById('btnConcreteGuidedTabs');
      const s = document.getElementById('btnSupplierGuided');
      return { concVis: !c.hidden, supVis: !s.hidden, helpMenu: !!document.getElementById('ltHelpMenu') };
    })()`);
    assert.deepEqual(supBtns, { concVis: false, supVis: true, helpMenu: true }, tag + ': supplier role keeps the Supplier guide available, not the Concrete guide, and Help menu exists');
    out[tag + '-supplier'] = await walkFlow(
      evaluate, send, 'supplier-portal', tag + '-supplier', 9,
      tag === 'desktop' ? { 'sp-home': '04-supplier-portal-desktop.png' } : { 'sp-tickets-form': '05-supplier-tickets-mobile.png' }
    );

    // 4. PM Portal as pm (5 steps)
    await login('pm', { id: 'pm-1', name: 'Jordan PM' });
    await evaluate(`(async () => {
      switchView('projects');
      if (typeof renderProjectCards === 'function') await renderProjectCards(window.allProjects || []);
      if (typeof refreshPmPortalChrome === 'function') refreshPmPortalChrome();
      return true;
    })()`);
    await new Promise(r => setTimeout(r, 350));
    out[tag + '-pm'] = await walkFlow(
      evaluate, send, 'pm-portal', tag + '-pm', 5,
      tag === 'desktop' ? { 'pm-packet': '06-pm-portal-desktop.png' } : {}
    );

    // 5. CCRL Assessor as ccrl (7 steps, launched via header button since Settings is hidden)
    await login('ccrl', { id: 'ccrl-1', name: 'CCRL Assessor' });
    await evaluate(`(async () => {
      switchView('r18');
      if (typeof ltLoadModule === 'function') await ltLoadModule('r18');
      await new Promise(r => setTimeout(r, 300));
      if (typeof window.r18_init === 'function') await window.r18_init(); if (typeof window.r18_openTab === 'function') window.r18_openTab('dashboard');
      return true;
    })()`);
    await new Promise(r => setTimeout(r, 450));
    // Confirm Settings is hidden for CCRL and header button works
    const ccrlUi = await evaluate(`(() => {
      const sb = document.getElementById('btnAppSettings');
      const gb = document.getElementById('btnCcrlGuided');
      return { settingsHidden: !sb || sb.hidden || getComputedStyle(sb).display === 'none', guideBtnVisible: !!gb && !gb.hidden };
    })()`);
    assert.equal(ccrlUi.settingsHidden, true, tag + ': CCRL has no Settings access');
    assert.equal(ccrlUi.guideBtnVisible, true, tag + ': CCRL Guided Mode remains available');
    const helpShown = await evaluate(`(() => { const b = document.getElementById('btnTourHelp'); return !!b && getComputedStyle(b).display !== 'none' && !!document.getElementById('ltHelpMenu'); })()`);
    assert.equal(helpShown, true, tag + ': CCRL can open the Help menu');

    out[tag + '-ccrl'] = await walkFlow(
      evaluate, send, 'ccrl-assessor', tag + '-ccrl', 7,
      tag === 'desktop' ? { 'ccrl-dashboard': '07-ccrl-r18-desktop.png' } : {}
    );
  }

  return out;
});

if (res.skipped) {
  console.log('SKIP guided-etickets-portals-smoke:', res.skipped);
  process.exit(0);
}
assert.equal(res.errors.length, 0, 'page errors: ' + res.errors.join('; '));
assert.equal(res.missing404.length, 0, '404s: ' + res.missing404.join('; '));
console.log('ok   tests/smoke/guided-etickets-portals-smoke.mjs', JSON.stringify(res.value));
