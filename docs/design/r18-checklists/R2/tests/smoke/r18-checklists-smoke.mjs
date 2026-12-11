#!/usr/bin/env node
// R-18 checklist evaluations smoke: full flow in headless Chrome against an in-page
// Supabase stand-in (tests/smoke/golden/r18cl-mock-db.js): starter templates → activate
// with edition → start → mark → offline draft → sign & lock → Training & Evals row.
// Checks contrast (WCAG AA) on the runner, and the print record against a golden.
//   node tests/smoke/r18-checklists-smoke.mjs
//   UPDATE_GOLDEN=1 node tests/smoke/r18-checklists-smoke.mjs   (only when the print layout is meant to change)
//   SHOTS=dir node tests/smoke/r18-checklists-smoke.mjs          (also saves 1180×820 screenshots)
// SKIPs with exit 0 when Chrome is missing (same as labtrak-smoke).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.env.LABTRAK_ROOT || path.join(here, '..', '..'));
const mock = fs.readFileSync(path.join(here, 'golden', 'r18cl-mock-db.js'), 'utf8');
const goldenFile = path.join(here, 'golden', 'r18cl-print.html');
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null;
const fails = [];

const CONTRAST = `
  const parse = c => { const m = (c || '').match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = ({ r, g, b }) => [r, g, b].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const blend = (t, u) => ({ r: t.r * t.a + u.r * (1 - t.a), g: t.g * t.a + u.g * (1 - t.a), b: t.b * t.a + u.b * (1 - t.a), a: 1 });
  const bgOf = el => { const L = []; for (let n = el; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c && c.a > 0) { L.push(c); if (c.a >= 1) break; } } return L.reverse().reduce((acc, c) => blend(c, acc), { r: 4, g: 20, b: 40, a: 1 }); };
  const ratio = el => { if (!el) return -1; const fg = parse(getComputedStyle(el).color), bg = bgOf(el); const a = lum(blend(fg, bg)) + 0.05, b = lum(bg) + 0.05; return Number((Math.max(a, b) / Math.min(a, b)).toFixed(2)); };
`;

const run = await withLabtrakPage(root, async ({ evaluate: evaluateRaw, send }) => {
  let evaluate = evaluateRaw;
  await send('Emulation.setDeviceMetricsOverride', { width: 1180, height: 820, deviceScaleFactor: 1, mobile: false });
  const shot = async (name) => {
    if (!shots) return;
    await new Promise(r => setTimeout(r, 250));
    await evaluate(`document.querySelectorAll('#r18-toast-root > *').forEach(e => e.remove()); (() => { const t = document.getElementById('toast'); if (t) { t.classList.remove('show'); t.style.transition = 'none'; t.style.opacity = '0'; t.style.visibility = 'hidden'; t.style.display = 'none'; } })()`);
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(shots, { recursive: true });
    fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from(data, 'base64'));
  };
  await evaluate(mock);
  const ev0 = evaluate;
  evaluate = (code) => ev0('(window.__r18clUser && (currentUser = window.__r18clUser)), ' + code);
  const setup = await evaluate(`(async () => {
    document.querySelectorAll('#setupOverlay,#userOverlay').forEach(e => e.style.display = 'none');
    db = window.__r18clMockDb;
    window.__r18clUser = { id: 'u-eval', name: 'Pat Evaluator', role: 'admin', can_approve_reports: true }; currentUser = window.__r18clUser;
    const T = window.__r18clTables;
    T.r18_labs = [{ id: 'lab1', name: 'DelDOT Materials & Research', type: 'primary', created_at: '2026-01-01' }];
    T.r18_users = [
      { id: 'r-terry', lab_id: 'lab1', name: 'Terry Tech', role: 'technician', section: 'soil', labtrak_user_id: 'u-tech', created_at: '2026-01-02' },
      { id: 'r-ana', lab_id: 'lab1', name: 'Ana Ruiz', role: 'technician', section: 'field', labtrak_user_id: 'u-ana', created_at: '2026-01-03' }];
    T.r18_test_methods = R18Methods.SEED.map((m, i) => ({ id: 'm-' + m.code, lab_id: 'lab1', code: m.code, designation: m.designation, title: m.title, section: m.section, report_keys: m.reportKeys, active: true, sort_order: i, created_at: '2026-01-01' }));
    T.r18_trainings = [{ id: 'old-1', user_id: 'r-terry', test_method: 'AASHTO T 119', method_id: 'm-T-119', kind: 'evaluation', result: 'pass', completed_date: '2024-11-20T12:00:00Z', expires_date: '2026-11-20T12:00:00Z', certified_by: 'J. Smith (paper sheet)', notes: '', created_at: '2024-11-20' }];
    switchView('r18');
    await new Promise(r => setTimeout(r, 1500));
    const s = window.r18_state;
    return { lab: s.currentLabId, users: (s.users || []).length, methods: (s.methods || []).length, ui: !!window.R18ChecklistUI, scope: !!window.R18Scope && R18Scope.METHODS.length === 94 };
  })()`);
  if (!setup.ui || !setup.scope || setup.users !== 2 || !setup.methods) fails.push('R-18 did not load against the mock: ' + JSON.stringify(setup));

  // Before-style view of the person's records, now with the checklist block.
  await evaluate(`r18_openTrainingsModal('r-terry')`);
  await evaluate(`(() => { const m = document.querySelector('#r18-modal-root .modal'); if (m) m.scrollTop = 99999; })()`);
  await shot('r18cl-after-1-trainings-modal');
  const modal = await evaluate(`(() => ({ block: !!document.querySelector('#r18-modal-root .r18cl-inline'), start: /Start checklist evaluation/.test(document.getElementById('r18-modal-root').textContent) }))()`);
  if (!modal.block || !modal.start) fails.push('Trainings modal is missing the checklist block');
  // Opening a checklist sheet from inside the R-18 modal must sit on top of it.
  const onTop = await evaluate(`(() => { window.r18cl_state.templates = [{ id: 'tmp', status: 'active', methodCode: 'T-119', designation: 'AASHTO T 119', edition: '22', steps: [{ id: 's01', text: 'x' }], version: 1 }];
    r18cl_pickNew('r-terry', 'T-119'); const h = document.elementFromPoint(590, 300); const ok = !!(h && h.closest('.r18cl-sheet'));
    r18cl_close(); window.r18cl_state.templates = []; return ok; })()`);
  if (!onTop) fails.push('checklist sheet opens underneath the R-18 modal');
  await evaluate(`r18_closeModal()`);

  const tpl = await evaluate(`(async () => {
    r18_state.currentTab = 'training-evals'; r18_state.trainingSubTab = 'checklists'; r18_renderView();
    await new Promise(r => setTimeout(r, 300));
    r18cl_sub('templates'); await r18cl_addStarters();
    const S = r18cl_state;
    const allDraft = S.templates.every(t => t.status === 'draft' && t.edition === R18Checklists.editionFor(t.methodCode));
    const prefilled = S.templates.filter(t => t.edition).length;
    const t119 = S.templates.find(t => t.methodCode === 'T-119');
    r18cl_editTemplate(t119.id);
    const hint = (document.getElementById('r18cl-t-edhint') || {}).textContent || '';
    document.getElementById('r18cl-t-ed').value = '';
    await r18cl_tplSave('active');
    const blocked = /Set the edition/.test(document.getElementById('r18cl-t-err').textContent);
    document.getElementById('r18cl-t-ed').value = t119.edition || '23';
    await r18cl_tplSave('active');
    const t22 = S.templates.find(t => t.methodCode === 'T-22');
    r18cl_editTemplate(t22.id); await r18cl_tplSave('active'); // keeps the prefilled edition
    var msgs; const nScope = S.templates.length;
    await r18cl_startTemplate('T-21'); // on neither list: must not create anything
    const refused = S.templates.length === nScope;
    // in-house list (admin only)
    const keepUser = currentUser;
    currentUser = Object.assign({}, keepUser, { role: 'lab' });
    document.getElementById('r18cl-ih-des') && (document.getElementById('r18cl-ih-des').value = 'AASHTO T 310');
    await r18cl_inhouseDefaults();
    currentUser = keepUser; window.__r18clUser = keepUser;
    const nonAdminBlocked = S.inhouse.length === 0;
    msgs = []; const st0 = window.showToast; window.showToast = m => msgs.push(m);
    await r18cl_inhouseDefaults(); window.showToast = st0;
    const ihCodes = S.inhouse.map(r => r.methodCode).sort().join();
    await r18cl_startTemplate('T-99');
    if (!document.getElementById('r18cl-t-ed')) return { debug: { msgs, ih: S.inhouse.length, role: currentUser && currentUser.role, u: window.__r18clUser && window.__r18clUser.role, t: !!S.templates.find(t => t.methodCode === 'T-99') } };
    await r18cl_tplSave('active'); // T 99 keeps its prefilled edition
    await r18cl_startTemplate('T-180'); r18cl_close();
    const t272 = S.inhouse.find(r => r.methodCode === 'T-272'); await r18cl_inhouseToggle(t272.id);
    await r18cl_startTemplate('T-272'); // removed from the list: no checklist
    const removedBlocked = !S.templates.some(t => t.methodCode === 'T-272');
    const ihDraft = S.templates.find(t => t.methodCode === 'T-180');
    const extraRows = S.templates.filter(t => !R18Checklists.methodAllowed(t.methodCode, S.inhouse)).length;
    const n = nScope;
    // picker: scope + active in-house, in-house tagged. A rogue active T 310 (on neither list) and a removed T 272 must not appear.
    S.templates.push({ id: 'rogue', methodCode: 'T-21', designation: 'AASHTO T 21', edition: '22', status: 'active', version: 1, steps: [{ id: 's01', text: 'x' }], title: 'rogue' });
    S.templates.push({ id: 'rogue2', methodCode: 'T-272', designation: 'AASHTO T 272', edition: '22', status: 'active', version: 1, steps: [{ id: 's01', text: 'x' }], title: 'removed' });
    r18cl_pickNew('r-terry', 'T-119');
    const opts = [...document.querySelectorAll('#r18cl-n-tpl option')].map(o => o.textContent.trim());
    r18cl_close(); S.templates = S.templates.filter(t => t.id !== 'rogue' && t.id !== 'rogue2');
    const pick = { t99: opts.filter(o => /T 99/.test(o) && /In-house [(]not on AASHTO scope[)]/.test(o)).length, t119: opts.filter(o => /T 119/.test(o) && !/In-house/.test(o)).length, count: opts.length };
    r18cl_sub('templates');
    const tags = document.querySelectorAll('#r18cl-inhouse .r18cl-pill.inhouse').length;
    return { n, allDraft, prefilled, hint, blocked, refused, nonAdminBlocked, ihCodes, removedBlocked, extraRows, pick, tags, t180Draft: ihDraft && ihDraft.status, active: S.templates.filter(t => t.status === 'active').map(t => t.methodCode + '-' + t.edition).sort() };
  })()`);
  if (tpl.debug) fails.push('debug ' + JSON.stringify(tpl.debug));
  if (tpl.n !== 94 || !tpl.allDraft || !tpl.blocked || !tpl.refused || !tpl.nonAdminBlocked || tpl.ihCodes !== 'R-75,T-180,T-224,T-23,T-267,T-272,T-310,T-99' || !tpl.removedBlocked || tpl.extraRows !== 0
    || tpl.pick.t99 !== 1 || tpl.pick.t119 !== 1 || tpl.pick.count !== 3 || tpl.tags < 8 || tpl.t180Draft !== 'draft' || tpl.active.join() !== 'T-119-23,T-22-26,T-99-26' || tpl.prefilled !== 94 || !/verify against lab copy/.test(tpl.hint)) fails.push('templates: ' + JSON.stringify(tpl));
  await shot('r18cl-after-2-templates');
  await evaluate(`(() => { const t = r18cl_state.templates.find(x => x.methodCode === 'T-27'); r18cl_editTemplate(t.id); })()`);
  await shot('r18cl-after-2d-editor-edition-hint');
  await evaluate(`(() => { r18cl_close(); })()`);
  await evaluate(`(() => { const e = document.getElementById('r18cl-inhouse'); if (e) { e.open = true; document.querySelectorAll('details.r18cl-sec:not(.inhouse)').forEach(d => { d.open = false; }); window.scrollTo(0, 0); } })()`);
  await shot('r18cl-after-2b-in-house-list');
  await evaluate(`(() => { const e = document.getElementById('r18cl-tab-root'); e && e.scrollIntoView({ block: 'start' }); window.scrollTo(0, 0); })()`);

  const ihRun = await evaluate(`(() => {
    const tpl = r18cl_state.templates.find(t => t.methodCode === 'T-99' && t.status === 'active');
    const ev = R18Checklists.newEvaluation({ id: 'ih-tmp', template: tpl, person: { id: 'r-terry', name: 'Terry Tech' }, labId: r18_state.currentLabId, date: '2026-12-11', evaluatorName: 'Pat Evaluator' });
    r18cl_state.evals.unshift(ev); r18cl_openEval(ev.id);
    const pill = !!document.querySelector('.r18cl-sheet .r18cl-pill.inhouse');
    const html = R18Checklists.printHtml(ev);
    return { pill, print: /In-house \\(not on AASHTO scope\\)/.test(html) && /does not claim accreditation/.test(html), steps: ev.steps.length };
  })()`);
  if (!ihRun.pill || !ihRun.print || ihRun.steps !== 14) fails.push('in-house runner/print: ' + JSON.stringify(ihRun));
  await shot('r18cl-after-2c-in-house-runner');
  await evaluate(`(() => { r18cl_close(); r18cl_state.evals = r18cl_state.evals.filter(e => e.id !== 'ih-tmp'); })()`);

  const mid = await evaluate(`(async () => { ${CONTRAST}
    r18cl_pickNew('r-terry', 'T-119');
    document.getElementById('r18cl-n-loc').value = 'Dover soils lab';
    document.getElementById('r18cl-n-date').value = '2026-12-11';
    await r18cl_createEval();
    const ev = r18cl_state.evals[0];
    ev.steps.slice(0, 7).forEach(s => r18cl_mark(s.id, 'pass'));
    r18cl_mark(ev.steps[4].id, 'na');
    r18cl_note(ev.steps[4].id, 'Moisture points run by lab helper, observed separately');
    r18cl_openEval(ev.id);
    const q = s => document.querySelector(s);
    return { id: ev.id, marked: R18Checklists.progress(ev).marked, govern: !!q('.r18cl-govern'),
      ratios: { step: ratio(q('.r18cl-step-txt')), seg: ratio(q('.r18cl-seg:not(.on)')), segOn: ratio(q('.r18cl-seg.pass.on')), muted: ratio(q('#r18cl-tally')), kicker: ratio(q('.r18cl-kicker')), primary: ratio(q('.r18cl-btn.primary')), govNote: ratio(q('.r18cl-govern')) },
      touch: Math.min(...[...document.querySelectorAll('.r18cl-seg')].map(b => b.getBoundingClientRect().height)) };
  })()`);
  if (mid.marked !== 7 || !mid.govern) fails.push('marking: ' + JSON.stringify(mid));
  for (const [k, v] of Object.entries(mid.ratios)) if (!(v >= 4.5)) fails.push(`contrast ${k} ${v} < 4.5`);
  if (mid.touch < 44) fails.push('touch target ' + mid.touch + 'px < 44');
  await shot('r18cl-after-3-checklist-in-use');

  const offline = await evaluate(`(async () => {
    const ev = r18cl_state.evals.find(e => e.id === '${mid.id}');
    window.__r18clFail = true;
    ev.steps.slice(7).forEach(s => r18cl_mark(s.id, 'pass'));
    await new Promise(r => setTimeout(r, 900));
    const local = localStorage.getItem(R18Checklists.DRAFT_PREFIX + ev.id);
    document.getElementById('r18cl-sig-name').value = 'Pat Evaluator';
    await r18cl_sign();
    const msg = document.getElementById('r18cl-err').textContent;
    window.__r18clFail = false;
    return { pending: ev._pending, local: !!local && JSON.parse(local).ev.steps.every(s => s.result), msg, still: ev.status };
  })()`);
  if (!offline.pending || !offline.local || offline.still !== 'draft' || !/saved on this device/i.test(offline.msg)) fails.push('offline: ' + JSON.stringify(offline));

  const signed = await evaluate(`(async () => {
    const ev = r18cl_state.evals.find(e => e.id === '${mid.id}');
    document.getElementById('r18cl-ack-name').value = 'Terry Tech'; r18cl_ackInPerson();
    document.getElementById('r18cl-sig-name').value = 'Pat Evaluator';
    await r18cl_sign();
    await new Promise(r => setTimeout(r, 300));
    const row = window.__r18clTables.r18_trainings.find(t => t.evaluation_id === ev.id);
    const segs = [...document.querySelectorAll('.r18cl-seg')];
    let threw = false; try { R18Checklists.setMark(ev, ev.steps[0].id, 'fail'); } catch (e) { threw = true; }
    return { status: ev.status, overall: ev.overall, nextDue: ev.nextDue, hash: !!ev.contentHash, ack: ev.techAck && ev.techAck.how,
      disabled: segs.length > 0 && segs.every(b => b.disabled), threw, local: localStorage.getItem(R18Checklists.DRAFT_PREFIX + ev.id),
      row: row && { kind: row.kind, result: row.result, test_method: row.test_method, expires: String(row.expires_date).slice(0, 10) },
      linked: window.__r18clTables.r18_evaluations.find(e => e.id === ev.id).training_id === (row && row.id) };
  })()`);
  const want = { status: 'signed', overall: 'pass', nextDue: '2028-12-11', hash: true, ack: 'in_person', disabled: true, threw: true, local: null,
    row: { kind: 'evaluation', result: 'pass', test_method: 'AASHTO T 119-23', expires: '2028-12-11' }, linked: true };
  if (JSON.stringify(signed) !== JSON.stringify(want)) fails.push('sign: ' + JSON.stringify(signed));
  await evaluate(`document.querySelector('.r18cl-body').scrollTop = 99999`);
  await shot('r18cl-after-4-signed-locked');

  const rev = await evaluate(`(async () => {
    window.prompt = () => 'Wrong location'; await r18cl_revise();
    const S = r18cl_state; const draft = S.evals.find(e => e.revisionOf === '${mid.id}');
    return { rev: draft && draft.revision, reason: draft && draft.revisionReason, editable: !document.querySelector('.r18cl-seg').disabled };
  })()`);
  if (rev.rev !== 2 || rev.reason !== 'Wrong location' || !rev.editable) fails.push('revise: ' + JSON.stringify(rev));
  await evaluate(`r18cl_close(); r18_openTrainingsModal('r-terry')`);
  await new Promise(r => setTimeout(r, 400));
  const after = await evaluate(`(() => ({ checklistBtn: [...document.querySelectorAll('#r18-modal-root button')].some(b => b.textContent.trim() === 'Checklist'),
    status: [...document.querySelectorAll('#r18-modal-root .r18-method-st')].map(e => e.textContent).join() }))()`);
  if (!after.checklistBtn || !/current/.test(after.status)) fails.push('Training & Evals not updated: ' + JSON.stringify(after));
  await evaluate(`(() => { const m = document.querySelector('#r18-modal-root .modal'); if (m) m.scrollTop = 99999; })()`);
  await shot('r18cl-after-5-trainings-modal-signed');
  await evaluate(`r18_closeModal()`);

  // Catalog sync: admin-only, preview first, run twice; the second run adds nothing.
  const sync = await evaluate(`(async () => {
    const T = window.__r18clTables;
    const t272 = r18cl_state.inhouse.find(r => r.methodCode === 'T-272'); if (t272 && t272.active === false) await r18cl_inhouseToggle(t272.id);
    r18_state.trainingSubTab = 'checklists'; r18_renderView(); await new Promise(r => setTimeout(r, 300)); r18cl_sub('templates');
    // an evaluation on a scope method that is not in the catalog yet
    await r18cl_startTemplate('R-28'); document.getElementById('r18cl-t-ed').value = '22'; await r18cl_tplSave('active');
    r18cl_pickNew('r-ana', 'R-28'); document.getElementById('r18cl-n-date').value = '2026-12-11'; await r18cl_createEval();
    const ev = r18cl_state.evals.find(e => e.methodCode === 'R-28');
    ev.steps.forEach(s => r18cl_mark(s.id, 'pass'));

    r18cl_overall('pass');
    if (!ev.overall) ev.overall = 'pass';
    document.getElementById('r18cl-sig-name').value = 'Pat Evaluator';
    await r18cl_sign(); await new Promise(r => setTimeout(r, 300));
    const tr = T.r18_trainings.find(t => t.evaluation_id === ev.id);
    const before = { status: ev.status, methodId: ev.methodId, trainingMethodId: tr ? tr.method_id : 'none', catalog: T.r18_test_methods.length };
    r18cl_close(); r18cl_sub('templates');
    const btn = !!document.getElementById('r18cl-sync-open');
    await r18cl_syncOpen();
    const SY = r18cl_sync_state;
    const preview = { add: SY.plan.add.length, scopeAdd: SY.plan.add.filter(a => !a.inHouse).length, ihAdd: SY.plan.add.filter(a => a.inHouse).length,
      counts: document.getElementById('r18cl-sync-counts').textContent.replace(/\s+/g, ' ').trim(),
      ihChecked: [...document.querySelectorAll('#r18cl-sync input[data-ih]')].filter(i => i.checked).length, ihBoxes: document.querySelectorAll('#r18cl-sync input[data-ih]').length,
      catalogUnchangedByPreview: T.r18_test_methods.length === before.catalog };
    return { before, btn, preview, evId: ev.id };
  })()`);
  if (!sync.btn || sync.preview.scopeAdd !== 76 || sync.preview.ihAdd !== 0 || sync.preview.ihChecked !== 8 || sync.preview.ihBoxes !== 8 || !sync.preview.catalogUnchangedByPreview || sync.before.status !== 'signed') fails.push('sync preview: ' + JSON.stringify(sync));
  await evaluate(`(() => { document.querySelectorAll('details.r18cl-sec, #r18cl-sync details').forEach(d => { d.open = false; }); const e = document.getElementById('r18cl-sync'); e && e.scrollIntoView({ block: 'start' }); })()`);
  await shot('r18cl-after-7-sync-preview');

  const syncRun = await evaluate(`(async () => {
    const T = window.__r18clTables;
    const catBefore = JSON.stringify(T.r18_test_methods.map(m => [m.id, m.code, m.designation, m.title]));
    await r18cl_syncRun();
    const SY = r18cl_sync_state;
    const first = SY.result;
    const cat = T.r18_test_methods;
    const kept = JSON.parse(catBefore).every(([id, code, des, title]) => { const m = cat.find(x => x.id === id); return m && m.code === code && m.designation === des && m.title === title; });
    const log1 = (T.r18_catalog_sync_log || []).length;
    const tplLinked = T.r18_checklist_templates.filter(t => t.method_code === 'R-28').map(t => t.method_id);
    const tr = T.r18_trainings.find(t => t.evaluation_id === '${sync.evId}');
    const afterFirst = { n: cat.length, kept, log: log1, tplLinked, trainingMethodId: tr && tr.method_id, changes: SY.plan.changes };
    // second run
    await r18cl_syncRun();
    const second = { result: SY.result, n: T.r18_test_methods.length, log: (T.r18_catalog_sync_log || []).length, changes: SY.plan.changes, goDisabled: document.getElementById('r18cl-sync-go').disabled };
    // matrix for Ana: R 28 should now be current
    r18cl_syncClose();
    r18_openTrainingsModal('r-ana'); await new Promise(r => setTimeout(r, 400));
    const rows = [...document.querySelectorAll('#r18-modal-root tr, #r18-modal-root .r18-method-row')].map(e => e.textContent.replace(/\s+/g, ' ').trim());
    const r28 = rows.find(t => /R 28/.test(t)) || '';
    return { first, afterFirst, second, r28, matrixRows: rows.length };
  })()`);
  if (!syncRun.first || syncRun.first.added !== 76 || !syncRun.afterFirst.kept || syncRun.afterFirst.n !== 28 + 76 || !syncRun.afterFirst.trainingMethodId || !/^meth-/.test(String(syncRun.afterFirst.trainingMethodId))
    || syncRun.second.result.added !== 0 || syncRun.second.n !== 28 + 76 || syncRun.second.changes !== 0 || !syncRun.second.goDisabled
    || !/current/i.test(syncRun.r28)) fails.push('sync run: ' + JSON.stringify(syncRun));
  await evaluate(`(() => { const m = document.querySelector('#r18-modal-root .modal'); const r = [...document.querySelectorAll('#r18-modal-root tr')].find(e => /R 28/.test(e.textContent)); if (r) r.scrollIntoView({ block: 'center' }); })()`);
  await shot('r18cl-after-8-matrix-after-sync');
  await evaluate(`r18_closeModal()`);

  // Golden print record: fixed inputs, so the HTML is byte-stable.
  const print = await evaluate(`(() => {
    const C = R18Checklists;
    const tpl = C.starterTemplate(R18Scope.byKey('T-119'), 'lab1', { id: 'm-T-119' });
    Object.assign(tpl, { id: 'tpl-golden', edition: '23', status: 'active' });
    const ev = C.newEvaluation({ id: '11111111-2222-4333-8444-555555555555', template: tpl, person: { id: 'r-terry', name: 'Terry Tech' }, date: '2026-12-11', location: 'Dover soils lab', evaluatorName: 'Pat Evaluator' });
    ev.steps.forEach(s => C.setMark(ev, s.id, 'pass'));
    C.setMark(ev, 's07', 'na', 'Moisture points run by lab helper, observed separately');
    Object.assign(ev, { overall: 'pass', comments: 'Good technique. Watch rammer drop on the last layer.', status: 'signed', nextDue: '2028-12-11',
      evaluatorSignature: { name: 'Pat Evaluator', signed_at: '2026-12-11T15:04:00Z' }, techAck: { name: 'Terry Tech', how: 'in_person', acked_at: '2026-12-11T15:02:00Z' },
      contentHash: '9f2c'.repeat(16) });
    return C.printHtml(ev, { labName: 'DelDOT Materials & Research', build: 'GOLDEN', audit: [
      { at: '2026-12-11T14:20:00Z', action: 'create', actorName: 'Pat Evaluator' }, { at: '2026-12-11T15:04:00Z', action: 'sign', actorName: 'Pat Evaluator' }] });
  })()`);
  if (process.env.UPDATE_GOLDEN || !fs.existsSync(goldenFile)) { fs.writeFileSync(goldenFile, print); console.log('r18-checklists-smoke: wrote golden'); }
  else if (fs.readFileSync(goldenFile, 'utf8') !== print) fails.push('print record differs from tests/smoke/golden/r18cl-print.html (UPDATE_GOLDEN=1 only if meant)');

  // Render the record as printed: white page, black text, fits letter width.
  const look = await evaluate(`(async () => {
    const html = ${JSON.stringify(print)};
    document.open(); document.write(html); document.close();
    await new Promise(r => setTimeout(r, 300));
    const b = getComputedStyle(document.body), td = getComputedStyle(document.querySelector('.steps td'));
    return { bg: b.backgroundColor, color: b.color, td: td.color, border: td.borderTopColor, scripts: document.scripts.length, rows: document.querySelectorAll('.steps tbody tr').length };
  })()`);
  if (look.bg !== 'rgb(255, 255, 255)' || look.color !== 'rgb(0, 0, 0)' || look.td !== 'rgb(0, 0, 0)' || look.scripts !== 0 || look.rows !== 14) fails.push('print look: ' + JSON.stringify(look));
  await send('Emulation.setEmulatedMedia', { media: 'print' });
  await shot('r18cl-after-6-printed-record');
  return { tpl, ratios: mid.ratios, touch: mid.touch, look, sync, syncRun };
}, { settleMs: Number(process.env.SMOKE_SETTLE_MS || 4000) });

if (run.skipped) { console.log('SKIP r18-checklists-smoke: ' + run.skipped); process.exit(0); }
const errs = run.errors.filter(e => !/R18 |Failed to fetch|favicon/.test(e));
if (errs.length) fails.push('console/uncaught: ' + errs.slice(0, 5).join(' | '));
const m404 = run.missing404.filter(u => !/favicon\.ico/.test(u));
if (m404.length) fails.push('local 4xx: ' + m404.join(', '));
if (run.value && run.value.syncRun) console.log('sync: ' + JSON.stringify({ preview: run.value.sync.preview.counts, before: run.value.sync.before, first: run.value.syncRun.first, afterFirst: run.value.syncRun.afterFirst, second: run.value.syncRun.second, r28: run.value.syncRun.r28 }));
console.log('r18-checklists-smoke: ' + JSON.stringify({ templates: run.value && run.value.tpl.n, active: run.value && run.value.tpl.active, contrast: run.value && run.value.ratios, touch: run.value && run.value.touch, print: run.value && run.value.look }));
if (fails.length) { console.error('FAIL r18-checklists-smoke\n  ' + fails.join('\n  ')); process.exit(1); }
console.log('PASS r18-checklists-smoke');
