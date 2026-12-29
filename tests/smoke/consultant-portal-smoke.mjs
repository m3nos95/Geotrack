#!/usr/bin/env node
// Consultant portal smoke (headless Chrome, hermetic, 1440x900 desktop & 390x844 phone):
//  1. Two consultants (Alpha on T2026-ALPHA, Beta on T2026-BETA) each see ONLY their own
//     assigned project, source letters, and completed reports (never pending samples,
//     field tests, concrete sets, or each other's projects), with no create/edit/approve UI.
//  2. Consultant Guided Mode walks all 4 steps on desktop and phone with zero blur and zero overlap.
//  3. Admin opens Settings -> People, taps Consultant Alpha, sees assigned projects, and toggles
//     a project assignment ON and OFF cleanly.
// Set CONSULTANT_SHOT_DIR=/workspace/consultant-shots to save after screenshots.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SHOT_DIR = process.env.CONSULTANT_SHOT_DIR || '';

const PROJECTS = [
  { id: '11111111-1111-1111-1111-111111111111', contract: 'T2026-ALPHA', road: 'Route 1 Corridor', contractor: 'Alpha Paving Co', description: 'Northbound widening', deleted_at: null },
  { id: '22222222-2222-2222-2222-222222222222', contract: 'T2026-BETA', road: 'Bridge 42 Rehab', contractor: 'Beta Builders LLC', description: 'Deck overlay', deleted_at: null },
];

const LETTERS = [
  { id: 'l-alpha', contract: 'T2026-ALPHA', title: 'Alpha Sources', contractor: 'Alpha Paving Co', letter_date: '2026-12-20', revision: 1, sources: [{ source: 'Alpha Quarry #1' }], letter_html: '<h1>Approved Sources — T2026-ALPHA</h1><p>Alpha Quarry #1 approved for borrow.</p>', letter_text: 'Alpha Quarry #1 approved for borrow.', created_at: '2026-12-20T12:00:00Z', deleted_at: null },
  { id: 'l-beta', contract: 'T2026-BETA', title: 'Beta Sources', contractor: 'Beta Builders LLC', letter_date: '2026-12-22', revision: 2, sources: [{ source: 'Beta Pit #9' }], letter_html: '<h1>Approved Sources — T2026-BETA</h1><p>Beta Pit #9 approved for aggregate.</p>', letter_text: 'Beta Pit #9 approved for aggregate.', created_at: '2026-12-22T12:00:00Z', deleted_at: null },
];

const SAMPLES = [
  {
    id: 's-alpha-done', test_no: '26-101', contract: 'T2026-ALPHA', sample_type: 'Borrow Type C',
    location: 'STA 12+50 NB', status: 'approved', archived: false, deleted_at: null,
    date_sampled: '2026-12-18', test_category: 'soil',
    lab_data: { total_sample_wt: 500, wash_sample_wt: 420, sieves: { '4': 25, '10': 50, '40': 140, '200': 290 }, liquid_limit: { np: true }, plastic_limit: { np: true } }
  },
  {
    id: 's-alpha-pend', test_no: '26-102', contract: 'T2026-ALPHA', sample_type: 'Subbase',
    location: 'STA 14+00 NB', status: 'pending', archived: false, deleted_at: null,
    date_sampled: '2026-12-27', test_category: 'soil', lab_data: null
  },
  {
    id: 's-beta-done', test_no: '26-201', contract: 'T2026-BETA', sample_type: 'Aggregate #57',
    location: 'Pier 2 Footing', status: 'complete', archived: false, deleted_at: null,
    date_sampled: '2026-12-21', test_category: 'soil',
    lab_data: { total_sample_wt: 500, wash_sample_wt: 460, sieves: { '4': 30, '10': 60, '40': 150, '200': 310 }, liquid_limit: { np: true }, plastic_limit: { np: true } }
  },
];

const FIELD_TESTS = [
  { id: 'ft-alpha', test_no: 'FC-01', contract: 'T2026-ALPHA', test_category: 'Nuclear Density', location: 'Lift 1', status: 'complete', test_date: '2026-12-19' },
];
const CONCRETE_SETS = [
  { id: 'cs-alpha', test_no: 'C-01', contract: 'T2026-ALPHA', pour_location: 'Abutment A', supplier: 'Acme Ready Mix', cast_date: '2026-12-19' },
];

const PEOPLE = [
  { auth_user_id: 'f0000000-0000-0000-0000-000000000001', app_user_id: 'u_admin', display_name: 'Alex Admin', role: 'admin', active: true, can_approve_reports: true, email: 'alex.admin@example.test', recovery_email: 'alex.home@example.test', email_confirmed: true, created_at: '2026-01-01T00:00:00Z', last_sign_in_at: '2026-12-29T10:00:00Z' },
  { auth_user_id: 'f0000000-0000-0000-0000-000000000010', app_user_id: 'con_alpha', display_name: 'Sam Alpha', role: 'consultant', active: true, can_approve_reports: false, email: 'sam.alpha@example.test', created_at: '2026-12-01T00:00:00Z', last_sign_in_at: '2026-12-28T15:00:00Z' },
  { auth_user_id: 'f0000000-0000-0000-0000-000000000011', app_user_id: 'con_beta', display_name: 'Dana Beta', role: 'consultant', active: true, can_approve_reports: false, email: 'dana.beta@example.test', created_at: '2026-12-05T00:00:00Z', last_sign_in_at: '2026-12-28T16:00:00Z' },
];

function rectsOverlap(a, b) {
  return !(a.right <= b.left + 1 || a.left >= b.right - 1 || a.bottom <= b.top + 1 || a.top >= b.bottom - 1);
}

async function setVP(send, w, h, mobile = false) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
}

async function snap(send, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(SHOT_DIR, name), Buffer.from(shot.data, 'base64'));
}

const INSTALL_MOCK_DB = (seed) => `(() => {
  const S = ${JSON.stringify(seed)};
  window.__mockAssignments = S.assignments.slice();
  window.__mockQueries = [];
  function runFilter(rows, filters) {
    return rows.filter(r => filters.every(f => {
      if (f.op === 'eq') return String(r[f.col]) === String(f.val);
      if (f.op === 'ilike') return String(r[f.col] || '').toLowerCase() === String(f.val || '').toLowerCase();
      if (f.op === 'in') return f.val.map(String).includes(String(r[f.col]));
      if (f.op === 'is') return f.val === null ? r[f.col] == null : r[f.col] === f.val;
      return true;
    }));
  }
  function tableRows(table) {
    const role = currentUser && currentUser.role;
    const uid = currentUser && currentUser.id;
    const assignedProjectIds = new Set(window.__mockAssignments.filter(a => a.consultant_user_id === uid).map(a => a.project_id));
    const assignedContracts = new Set(S.projects.filter(p => assignedProjectIds.has(p.id)).map(p => p.contract));
    if (table === 'consultant_projects') {
      return role === 'consultant'
        ? window.__mockAssignments.filter(a => a.consultant_user_id === uid)
        : window.__mockAssignments.slice();
    }
    if (table === 'projects') {
      return role === 'consultant'
        ? S.projects.filter(p => assignedProjectIds.has(p.id))
        : S.projects.slice();
    }
    if (table === 'sos_letters') {
      return role === 'consultant'
        ? S.letters.filter(l => assignedContracts.has(l.contract))
        : S.letters.slice();
    }
    if (table === 'samples') {
      return role === 'consultant'
        ? S.samples.filter(s => assignedContracts.has(s.contract) && (s.status === 'complete' || s.status === 'approved'))
        : S.samples.slice();
    }
    if (table === 'field_tests') return role === 'consultant' ? [] : S.fieldTests.slice();
    if (table === 'concrete_sets') return role === 'consultant' ? [] : S.concreteSets.slice();
    return [];
  }
  function makeBuilder(table) {
    const filters = [];
    let mode = 'select';
    let payload = null;
    let single = false;
    const b = {
      select() { return b; },
      order() { return b; },
      limit() { return b; },
      range() { return b; },
      gt() { return b; },
      or() { return b; },
      eq(col, val) { filters.push({ op: 'eq', col, val }); return b; },
      ilike(col, val) { filters.push({ op: 'ilike', col, val }); return b; },
      in(col, val) { filters.push({ op: 'in', col, val }); return b; },
      is(col, val) { filters.push({ op: 'is', col, val }); return b; },
      maybeSingle() { single = true; return b; },
      insert(row) { mode = 'insert'; payload = row; return b; },
      delete() { mode = 'delete'; return b; },
      update(row) { mode = 'update'; payload = row; return b; },
      upsert(row) { mode = 'upsert'; payload = row; return b; },
      then(res, rej) {
        window.__mockQueries.push({ table, mode });
        if (table === 'consultant_projects' && mode === 'insert' && payload) {
          const exists = window.__mockAssignments.some(a => a.consultant_user_id === payload.consultant_user_id && a.project_id === payload.project_id);
          if (!exists) window.__mockAssignments.push({ consultant_user_id: payload.consultant_user_id, project_id: payload.project_id });
          return Promise.resolve({ data: [payload], error: null }).then(res, rej);
        }
        if (table === 'consultant_projects' && mode === 'delete') {
          window.__mockAssignments = window.__mockAssignments.filter(a => !runFilter([a], filters).length);
          return Promise.resolve({ data: [], error: null }).then(res, rej);
        }
        const rows = runFilter(tableRows(table), filters);
        return Promise.resolve({ data: single ? (rows[0] || null) : rows, error: null }).then(res, rej);
      }
    };
    return b;
  }
  window._dbConnected = true;
  _supabaseAuthSession = { user: { id: 'f0000000-0000-0000-0000-000000000010', email: 'sam.alpha@example.test', user_metadata: { password_set: true } } };
  db = {
    from: makeBuilder,
    rpc: async (name) => {
      if (name === 'st_admin_people') return { data: S.people, error: null };
      return { data: [], error: null };
    },
    channel() { return { on() { return this; }, subscribe() { return this; } }; },
    removeChannel() {},
    auth: {
      async getSession() { return { data: { session: null } }; },
      onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; },
      async resetPasswordForEmail() { return { data: {}, error: null }; }
    }
  };
  _stUsersCache = [
    { id: 'u_admin', name: 'Alex Admin', role: 'admin', active: true },
    { id: 'con_alpha', name: 'Sam Alpha', role: 'consultant', active: true },
    { id: 'con_beta', name: 'Dana Beta', role: 'consultant', active: true }
  ];
})()`;

const GUIDE_SNAP = `(() => {
  const st = LabTrakGuide.getState();
  const card = document.getElementById('ltGuideCard');
  const spot = document.getElementById('ltGuideSpotlight');
  const spotActive = spot && spot.classList.contains('active');
  const rr = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
  const blurred = Array.from(document.querySelectorAll('body *')).filter(el => {
    const cs = getComputedStyle(el);
    const bf = cs.backdropFilter || cs.webkitBackdropFilter || 'none';
    const f = cs.filter || 'none';
    if (!(bf.includes('blur') || f.includes('blur('))) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden';
  }).map(el => el.id || el.className).slice(0, 5);
  return {
    flowId: st.flowId,
    stepIndex: st.stepIndex,
    stepId: st.stepId,
    spotActive,
    cardRect: card ? rr(card) : null,
    spotRect: spotActive ? rr(spot) : null,
    blurred
  };
})()`;

async function walkConsultantGuide(evaluate, label) {
  await evaluate(`LabTrakGuide.start('consultant-portal', { restart: true })`);
  await new Promise(r => setTimeout(r, 320));
  for (let i = 0; i < 4; i++) {
    const s = await evaluate(GUIDE_SNAP);
    assert.equal(s.flowId, 'consultant-portal', label + ' step ' + i + ' active');
    assert.equal(s.stepIndex, i, label + ' stepIndex ' + i);
    assert.deepEqual(s.blurred, [], label + ' step ' + i + ' zero blur');
    if (s.spotActive && s.cardRect && s.spotRect) {
      assert.ok(!rectsOverlap(s.cardRect, s.spotRect), label + ' step ' + i + ' tooltip does not overlap spotlight');
    }
    if (i < 3) {
      await evaluate(`LabTrakGuide.next()`);
      await new Promise(r => setTimeout(r, 320));
    }
  }
  await evaluate(`LabTrakGuide.stop()`);
  await new Promise(r => setTimeout(r, 150));
}

async function runViewport(w, h, mobile, tag) {
  await withLabtrakPage(ROOT, async ({ evaluate, send }) => {
    await setVP(send, w, h, mobile);
    await evaluate(INSTALL_MOCK_DB({
      projects: PROJECTS,
      letters: LETTERS,
      samples: SAMPLES,
      fieldTests: FIELD_TESTS,
      concreteSets: CONCRETE_SETS,
      people: PEOPLE,
      assignments: [
        { consultant_user_id: 'con_alpha', project_id: PROJECTS[0].id },
        { consultant_user_id: 'con_beta', project_id: PROJECTS[1].id },
      ]
    }));

    // 1. Login as Consultant Alpha
    await evaluate(`loginUser({ id: 'con_alpha', name: 'Sam Alpha', role: 'consultant', active: true }, true)`);
    await evaluate(`loadProjects(true)`);
    await new Promise(r => setTimeout(r, 250));

    const alphaState = await evaluate(`(() => {
      const cards = Array.from(document.querySelectorAll('#projectsGrid .project-card')).map(c => c.textContent);
      const newBtn = document.getElementById('btnNewProject');
      const searchBtn = document.querySelector('.btn-cmd-search');
      const guideBtn = document.getElementById('btnConsultantGuided');
      return {
        view: getActiveViewName(),
        cards,
        newBtnVisible: newBtn ? getComputedStyle(newBtn).display !== 'none' : false,
        editBtns: document.querySelectorAll('#projectsGrid .pc-action-btn').length,
        searchHidden: searchBtn ? (searchBtn.hidden && getComputedStyle(searchBtn).display === 'none') : true,
        guideVisible: guideBtn ? !guideBtn.hidden : false
      };
    })()`);
    assert.equal(alphaState.view, 'projects', tag + ' Alpha lands on projects');
    assert.equal(alphaState.cards.length, 1, tag + ' Alpha sees exactly 1 project');
    assert.ok(alphaState.cards[0].includes('T2026-ALPHA') && !alphaState.cards[0].includes('T2026-BETA'), tag + ' Alpha sees only T2026-ALPHA');
    assert.ok(alphaState.cards[0].includes('1') && alphaState.cards[0].includes('REPORTS'), tag + ' Alpha card shows 1 completed report');
    assert.equal(alphaState.newBtnVisible, false, tag + ' no + New project for consultant');
    assert.equal(alphaState.editBtns, 0, tag + ' no Map/Edit/Delete buttons on cards');
    assert.equal(alphaState.searchHidden, true, tag + ' global search hidden for consultant');
    assert.equal(alphaState.guideVisible, true, tag + ' Consultant Guided Mode button visible');

    // Open Alpha's project packet
    await evaluate(`window.__mockQueries = []`);
    await evaluate(`openPmProject('${PROJECTS[0].id}')`);
    await new Promise(r => setTimeout(r, 250));
    const alphaPacket = await evaluate(`(() => {
      const box = document.getElementById('pmProjectDetail');
      const txt = box ? box.textContent : '';
      const queriedField = window.__mockQueries.some(q => q.table === 'field_tests' || q.table === 'concrete_sets');
      return { txt, queriedField };
    })()`);
    assert.ok(alphaPacket.txt.includes('Source letters') && alphaPacket.txt.includes('Alpha Quarry #1'), tag + ' Alpha sees own source letter');
    assert.ok(alphaPacket.txt.includes('Completed reports') && alphaPacket.txt.includes('26-101'), tag + ' Alpha sees completed report');
    assert.ok(!alphaPacket.txt.includes('26-102'), tag + ' Alpha does NOT see pending sample');
    assert.ok(!alphaPacket.txt.includes('Field tests') && !alphaPacket.txt.includes('Concrete'), tag + ' Alpha packet omits Field tests and Concrete');
    assert.equal(alphaPacket.queriedField, false, tag + ' consultant never queries field_tests or concrete_sets');
    assert.ok(!alphaPacket.txt.includes('T2026-BETA') && !alphaPacket.txt.includes('Beta Pit'), tag + ' Alpha sees nothing from Beta');

    await snap(send, `after-consultant-portal-${tag}.png`);

    // Open source letter modal and close it
    await evaluate(`openPmLetter('l-alpha')`);
    await new Promise(r => setTimeout(r, 150));
    const letterOpen = await evaluate(`document.getElementById('pmLetterOverlay')?.classList.contains('open') && document.getElementById('pmLetterFrame')?.getAttribute('sandbox') === ''`);
    assert.equal(letterOpen, true, tag + ' source letter modal opens with sandbox=""');
    await evaluate(`closePmLetter()`);

    // Walk Consultant Guided Mode (4 steps, zero blur, zero overlap)
    await walkConsultantGuide(evaluate, tag);

    // 2. Switch to Consultant Beta and assert strict isolation
    await evaluate(`loginUser({ id: 'con_beta', name: 'Dana Beta', role: 'consultant', active: true }, true)`);
    await evaluate(`loadProjects(true)`);
    await new Promise(r => setTimeout(r, 250));
    const betaCards = await evaluate(`Array.from(document.querySelectorAll('#projectsGrid .project-card')).map(c => c.textContent)`);
    assert.equal(betaCards.length, 1, tag + ' Beta sees exactly 1 project');
    assert.ok(betaCards[0].includes('T2026-BETA') && !betaCards[0].includes('T2026-ALPHA'), tag + ' Beta sees ONLY T2026-BETA');

    await evaluate(`openPmProject('${PROJECTS[1].id}')`);
    await new Promise(r => setTimeout(r, 250));
    const betaTxt = await evaluate(`document.getElementById('pmProjectDetail')?.textContent || ''`);
    assert.ok(betaTxt.includes('Beta Pit #9') && betaTxt.includes('26-201'), tag + ' Beta sees own letter & report');
    assert.ok(!betaTxt.includes('Alpha Quarry') && !betaTxt.includes('26-101'), tag + ' Beta sees nothing from Alpha');

    // 3. Admin opens Settings -> People, assigns/unassigns a project for Consultant Alpha
    await evaluate(`loginUser({ id: 'u_admin', name: 'Alex Admin', role: 'admin', active: true }, true)`);
    await new Promise(r => setTimeout(r, 200));
    await evaluate(`openSettingsGroup('people')`);
    await new Promise(r => setTimeout(r, 350));
    await evaluate(`document.querySelector('#pdList [data-pd-open="f0000000-0000-0000-0000-000000000010"]')?.click()`);
    await new Promise(r => setTimeout(r, 300));

    const beforeAssign = await evaluate(`(() => {
      const box = document.getElementById('pdConsultantProjects');
      const boxes = box ? Array.from(box.querySelectorAll('[data-pd-consultant-proj]')) : [];
      return {
        count: box ? (box.querySelector('.pd-kv b')?.textContent || '') : '',
        checked: boxes.filter(b => b.checked).map(b => b.getAttribute('data-pd-consultant-proj')),
        total: boxes.length
      };
    })()`);
    assert.equal(beforeAssign.total, 2, tag + ' admin sees both active projects');
    assert.deepEqual(beforeAssign.checked, [PROJECTS[0].id], tag + ' Alpha starts with only T2026-ALPHA checked');
    assert.equal(beforeAssign.count, '1', tag + ' count starts at 1');

    // Toggle Beta ON for Alpha
    await evaluate(`(() => {
      const cb = document.querySelector('[data-pd-consultant-proj="${PROJECTS[1].id}"]');
      cb.checked = true;
      cb.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await new Promise(r => setTimeout(r, 200));
    const afterOn = await evaluate(`document.querySelector('#pdConsultantProjects .pd-kv b')?.textContent || ''`);
    assert.equal(afterOn, '2', tag + ' count updates to 2 after assigning Beta');

    await snap(send, `after-people-consultant-${tag}.png`);

    // Toggle Beta back OFF
    await evaluate(`(() => {
      const cb = document.querySelector('[data-pd-consultant-proj="${PROJECTS[1].id}"]');
      cb.checked = false;
      cb.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await new Promise(r => setTimeout(r, 200));
    const afterOff = await evaluate(`document.querySelector('#pdConsultantProjects .pd-kv b')?.textContent || ''`);
    assert.equal(afterOff, '1', tag + ' count returns to 1 after removing Beta');

    // 4. Admin opens Edit Project for T2026-ALPHA, sees Consultant checkbox checked with Alpha,
    //    adds Beta, saves, verifies consultant_projects has both, then unchecks "Consultant on this project"
    //    and saves to verify all links for T2026-ALPHA are deleted.
    await evaluate(`document.querySelector('[data-pd-close]')?.click(); closeSettingsGroup(); switchView('projects');`);
    await evaluate(`loadProjects(true)`);
    await new Promise(r => setTimeout(r, 250));
    await evaluate(`openEditProject('${PROJECTS[0].id}')`);
    await new Promise(r => setTimeout(r, 250));

    const projEditInit = await evaluate(`(() => {
      const cb = document.getElementById('proj_has_consultant');
      const wrap = document.getElementById('projConsultantPickerWrap');
      const boxes = Array.from(document.querySelectorAll('#projConsultantList [data-proj-consultant-id]'));
      return {
        checked: !!(cb && cb.checked),
        wrapVisible: wrap ? getComputedStyle(wrap).display !== 'none' : false,
        checkedIds: boxes.filter(b => b.checked).map(b => b.getAttribute('data-proj-consultant-id')),
        total: boxes.length
      };
    })()`);
    assert.equal(projEditInit.checked, true, tag + ' Edit Project starts with Consultant checkbox checked');
    assert.equal(projEditInit.wrapVisible, true, tag + ' Edit Project picker visible');
    assert.deepEqual(projEditInit.checkedIds, ['con_alpha'], tag + ' Edit Project has Sam Alpha checked');
    assert.equal(projEditInit.total, 2, tag + ' Edit Project lists both consultants');

    // Check Dana Beta too, screenshot Edit Project modal, then save
    await evaluate(`(() => {
      const cb = document.querySelector('#projConsultantList [data-proj-consultant-id="con_beta"]');
      cb.checked = true;
    })()`);
    await new Promise(r => setTimeout(r, 100));
    await snap(send, `after-project-edit-consultant-${tag}.png`);

    await evaluate(`saveProject()`);
    await new Promise(r => setTimeout(r, 250));
    const alphaLinksAfterAdd = await evaluate(`window.__mockAssignments.filter(a => a.project_id === '${PROJECTS[0].id}').map(a => a.consultant_user_id).sort()`);
    assert.deepEqual(alphaLinksAfterAdd, ['con_alpha', 'con_beta'], tag + ' Edit Project save synced both consultants to consultant_projects');

    // Re-open Edit Project, uncheck "Consultant on this project", save -> deletes all links for T2026-ALPHA
    await evaluate(`openEditProject('${PROJECTS[0].id}')`);
    await new Promise(r => setTimeout(r, 200));
    await evaluate(`(() => {
      const cb = document.getElementById('proj_has_consultant');
      cb.checked = false;
      toggleProjectConsultantPicker();
    })()`);
    const wrapHidden = await evaluate(`getComputedStyle(document.getElementById('projConsultantPickerWrap')).display === 'none'`);
    assert.equal(wrapHidden, true, tag + ' unchecking hides consultant picker');
    await evaluate(`saveProject()`);
    await new Promise(r => setTimeout(r, 250));
    const alphaLinksAfterClear = await evaluate(`window.__mockAssignments.filter(a => a.project_id === '${PROJECTS[0].id}')`);
    assert.equal(alphaLinksAfterClear.length, 0, tag + ' unchecking + saving deletes all consultant links on that project');
  });
}

await runViewport(1440, 900, false, 'desktop-1440');
await runViewport(390, 844, true, 'phone-390');
console.log('ok   consultant-portal-smoke (1440x900 + 390x844)');
