#!/usr/bin/env node
// Core Drill module smoke (headless Chrome, hermetic):
//  1. Core Drill renders as its own view (#coredrill-view) and carries the Field Control theme.
//  2. Field Control no longer shows any core entry point (tab, forms, hub button, open-test rows).
//  3. A core-only role sees only Core Drill and lands there; admin and field can still reach it;
//     lab and concrete cannot.
//  4. Existing core records load, render and serialise exactly as before (golden captured on the
//     pre-split main and compared here: track list, session list, map popup, area labels, payload).
//  5. An open core session shows in Core Drill and only a one-line resume notice in Field Control.
// SKIPs with exit 0 when Chrome is missing. UPDATE_GOLDEN=1 rewrites golden/core-golden.json.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.env.LABTRAK_ROOT || path.join(here, '..', '..'));
const cases = fs.readFileSync(path.join(here, 'golden', 'core-cases.js'), 'utf8');
const goldenFile = path.join(here, 'golden', 'core-golden.json');
const shotDir = process.env.CORE_SHOT_DIR || '';

const CONTRAST_JS = `
  const parse = c => { const m = (c || '').match(/rgba?\\(([^)]+)\\)/); if (!m) return null;
    const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = ({ r, g, b }) => [r, g, b].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); })
    .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const blend = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
  const bgOf = el => { const layers = [];
    for (let n = el; n; n = n.parentElement) { const cs = getComputedStyle(n);
      let c = parse(cs.backgroundColor);
      if ((!c || c.a === 0) && /gradient/.test(cs.backgroundImage)) c = parse(cs.backgroundImage.replace(/^[^(]*\\(/, '').replace(/^[^,]*\\d+deg,\\s*/, ''));
      if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; } }
    return layers.reverse().reduce((acc, c) => blend(c, acc), { r: 4, g: 20, b: 40, a: 1 }); };
  const ratio = el => { const fg = parse(getComputedStyle(el).color); const bg = bgOf(el);
    const a = lum(blend(fg, bg)) + 0.05, b = lum(bg) + 0.05; return Math.max(a, b) / Math.min(a, b); };
`;

const run = await withLabtrakPage(root, async ({ evaluate, send }) => {
  await send('Emulation.setDeviceMetricsOverride', { width: 1180, height: 820, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setTimezoneOverride', { timezoneId: 'America/New_York' });
  await evaluate(`document.querySelectorAll('#setupOverlay,#userOverlay').forEach(e => e.style.display = 'none')`);
  const golden = await evaluate(cases);

  const shot = async (name) => {
    if (!shotDir) return;
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(shotDir, { recursive: true });
    fs.writeFileSync(path.join(shotDir, name + '.png'), Buffer.from(r.data, 'base64'));
  };

  const structure = await evaluate(`(() => {
    const cd = document.getElementById('coredrill-view');
    const fc = document.getElementById('fieldcontrol-view');
    const coreIds = ['fc_core_state','fc_core_start_card','fcsub-core','fc_cd_coreno','fc_cd_contract','fcCoreProjectDropdown','fc_core_no','fc_core_contract','fc_core_thickness',
      'fc_core_layer','fc_core_gps','fc_core_photo_btn','fc_core_session_list','fc_core_track_list','fc_core_filter_contract'];
    const hub = document.getElementById('fieldhub-view');
    return {
      hasView: !!cd, themed: !!cd && cd.classList.contains('fc-theme'),
      idsInCore: coreIds.filter(id => cd && cd.querySelector('#' + id)),
      idsInFc: coreIds.filter(id => fc && fc.querySelector('#' + id)),
      dup: coreIds.filter(id => document.querySelectorAll('#' + id).length !== 1),
      fcCoreNodes: fc ? fc.querySelectorAll('[id^="fc_core_"]:not(#fc_core_open_notice), [id^="fc_cd_"], #fcmode-core, #fcsub-core, #fctab-core').length : -1,
      fcTabs: fc ? [...fc.querySelectorAll('#fcModuleModeTabs .lab-mode-tab')].map(b => b.id) : [],
      fcCoreText: fc ? /core drill/i.test(fc.innerText.replace(/A core session is open[^\\n]*/i, '')) : null,
      hubCoreBtn: hub ? !!hub.querySelector('[data-guide="hub-core"], [onclick*="fcOpenCoreDrillFromHub"]') : null,
      noticeHidden: (() => { const n = document.getElementById('fc_core_open_notice'); return !n || getComputedStyle(n).display === 'none'; })(),
    };
  })()`);

  const safe = async (p) => { try { return await p; } catch (e) { return { error: String(e.message).slice(0, 200) }; } };
  const roles = await safe(evaluate(`(async () => {
    const visibleRail = () => [...document.querySelectorAll('#railItems .rail-item')].filter(el => el.style.display !== 'none' && el.dataset.view).map(el => el.dataset.view);
    const act = () => (document.querySelector('.view.active') || {}).id;
    const res = {};
    for (const role of ['core', 'field', 'admin', 'lab', 'concrete']) {
      currentUser = { id: 'u-' + role, name: 'Test ' + role, role };
      applyRoleUI(role);
      const landed = act();
      const rail = visibleRail();
      switchView('fieldcontrol'); const afterFc = act();
      switchView('home'); const afterHome = act();
      switchView('projects'); const afterProjects = act();
      switchView('coredrill'); const afterCore = act();
      res[role] = { landed, rail, afterFc, afterHome, afterProjects, afterCore, coreTile: !document.getElementById('home-app-core').hidden,
        search: !document.querySelector('.btn-cmd-search')?.hidden };
    }
    // section admin: follows the hub restrictions
    currentUser = { id: 'u-sa1', name: 'SA1', role: 'section_admin', restricted_hubs: ['coredrill'] };
    applyRoleUI('section_admin'); res.sa_core = { rail: visibleRail() };
    currentUser = { id: 'u-sa2', name: 'SA2', role: 'section_admin', restricted_hubs: ['fieldhub'] };
    applyRoleUI('section_admin'); res.sa_field = { rail: visibleRail() };
    return res;
  })()`));

  const session = await safe(evaluate(`(async () => {
    const vis = id => { const e = document.getElementById(id); return !!e && getComputedStyle(e).display !== 'none'; };
    const act = () => (document.querySelector('.view.active') || {}).id;
    currentUser = { id: 'u-core', name: 'Core Tester', role: 'core' };
    applyRoleUI('core');
    const out = { startShown: vis('fc_core_start_card'), logHidden: !vis('fcsub-core'), status: document.getElementById('cd_status_sync').textContent };
    const toasts = [];
    const prevToast = typeof showToast === 'function' ? showToast : null;
    showToast = (msg) => { toasts.push(String(msg || '')); };
    document.getElementById('fc_cd_contract').value = '';
    await startFC_CoreSession();
    out.needContract = toasts.slice();
    out.stillStart = vis('fc_core_start_card');
    if (prevToast) showToast = prevToast;
    fcActivateSession({ intent: 'core', category: 'soil', table: 'field_tests', coreNo: '4',
      primary: { id: 'ft-smoke', test_no: '61', core_no: '4', field_workflow: 'core_drill', contract: 'T201109502', status: 'open' },
      fieldTest: { id: 'ft-smoke' } });
    out.afterStart = { view: act(), startHidden: !vis('fc_core_start_card'), logShown: vis('fcsub-core'), label: document.getElementById('fc_core_session_label').textContent, end: vis('fc_core_end_btn') };
    // an admin with that core session open: Field Control stays a normal field screen
    currentUser = { id: 'u-admin', name: 'Admin', role: 'admin' }; applyRoleUI('admin');
    switchView('fieldcontrol');
    out.inFieldControl = { view: act(), banner: vis('fc_session_banner'), notice: vis('fc_core_open_notice'), start: vis('fc_start_state'), active: vis('fc_active_state') };
    document.querySelector('#fc_core_open_notice button').click();
    out.noticeTarget = act();
    fcSetModuleMode('core'); out.aliasTarget = act();
    await clearFC_Session();
    out.afterEnd = { view: act(), startShown: vis('fc_core_start_card'), logHidden: !vis('fcsub-core') };
    switchView('fieldcontrol'); out.noticeAfterEnd = vis('fc_core_open_notice');
    return out;
  })()`));

  const look = await safe(evaluate(`(async () => { ${CONTRAST_JS}
    currentUser = { id: 'u-core', name: 'Core Tester', role: 'core' }; applyRoleUI('core'); switchView('coredrill');
    const pick = { label: '#coredrill-view #fc_core_start_card label', cardTitle: '#coredrill-view #fc_core_start_card .card-title',
      input: '#fc_cd_contract', hint: '#fc_cd_coreno_hint', toolbar: '#coredrill-view .fc-lib-toolbar > div', status: '#fc_core_track_list',
      startBtn: '#coredrill-view .btn-core-start' };
    const ratios = {};
    for (const [k, q] of Object.entries(pick)) { const e = document.querySelector(q); ratios[k] = e ? Number(ratio(e).toFixed(2)) : null; }
    const cd = document.getElementById('coredrill-view'); const cs = getComputedStyle(cd);
    const sizes = [...cd.querySelectorAll('label,.card-title,.btn,input,select')].map(e => parseFloat(getComputedStyle(e).fontSize));
    document.getElementById('fc_cd_coreno').scrollIntoView();
    return { ratios, bg: cs.backgroundColor, themed: cd.classList.contains('fc-theme'), minFont: Math.min(...sizes),
      crumb: getComputedStyle(cd.querySelector('.fc-crumb'), '::after').content };
  })()`));
  await shot('core-drill-module-core-user');
  await evaluate(`(() => { currentUser = { id: 'u-field', name: 'Field Tester', role: 'field' }; applyRoleUI('field'); switchView('fieldcontrol'); fcSetModuleMode('event'); })()`);
  await shot('field-control-after');
  return { golden, structure, roles, session, look };
}, { settleMs: Number(process.env.SMOKE_SETTLE_MS || 4000) });

if (run.skipped) { console.log('SKIP core-drill-smoke: ' + run.skipped); process.exit(0); }
const { golden, structure, roles, session, look } = run.value;
const fails = [...run.errors];
const check = (cond, msg) => { if (!cond) fails.push(msg); };

// 4. golden
if (process.env.UPDATE_GOLDEN || !fs.existsSync(goldenFile)) {
  fs.writeFileSync(goldenFile, JSON.stringify(golden, null, 2) + '\n');
  console.log('core-drill-smoke: wrote ' + path.relative(root, goldenFile));
} else {
  try { assert.deepStrictEqual(golden, JSON.parse(fs.readFileSync(goldenFile, 'utf8'))); }
  catch (e) { fails.push('core golden changed (record rendering / payload differs from pre-split main): ' + String(e.message).slice(0, 1500)); }
}

// 1. own view
check(structure.hasView && structure.themed, 'Core Drill is not its own themed view (#coredrill-view.fc-theme)');
check(structure.dup.length === 0, 'duplicate or missing core ids: ' + structure.dup.join(','));
check(structure.idsInCore.length === 15, 'core ids missing from #coredrill-view: ' + structure.idsInCore.length + '/15');
// 2. Field Control has none of it
check(structure.idsInFc.length === 0, 'core ids still inside Field Control: ' + structure.idsInFc.join(','));
check(structure.fcCoreNodes === 0, 'Field Control still has core nodes: ' + structure.fcCoreNodes);
check(JSON.stringify(structure.fcTabs) === JSON.stringify(['fcmode-event', 'fcmode-proctors']), 'Field Control module tabs: ' + structure.fcTabs.join(','));
check(structure.fcCoreText === false, 'Field Control still mentions Core drill in its text');
check(structure.hubCoreBtn === false, 'Field Hub still has a Core drill button');
check(structure.noticeHidden, 'core resume notice visible with no core session open');
// 3. roles
if (roles.error) fails.push('role checks could not run: ' + roles.error);
if (session.error) fails.push('session checks could not run: ' + session.error);
if (look.error) fails.push('theme checks could not run: ' + look.error);
const R = roles.error ? null : roles;
if (R && !session.error && !look.error) {
check(R.core.landed === 'coredrill-view', 'core role landed on ' + R.core.landed);
check(JSON.stringify(R.core.rail) === JSON.stringify(['coredrill']), 'core role rail: ' + R.core.rail.join(','));
check(R.core.afterFc === 'coredrill-view' && R.core.afterHome === 'coredrill-view' && R.core.afterProjects === 'coredrill-view', 'core role can leave Core Drill: ' + R.core.afterFc + ' / ' + R.core.afterHome + ' / ' + R.core.afterProjects);
check(R.core.search === false, 'core role still sees global search');
['field', 'admin'].forEach(r => {
  check(R[r].rail.includes('coredrill'), r + ' role cannot reach Core Drill from the rail');
  check(R[r].afterCore === 'coredrill-view', r + ' role cannot open Core Drill');
  check(R[r].coreTile, r + ' role has no Core Drill home tile');
  check(R[r].afterFc === 'fieldcontrol-view' || r === 'admin', r + ' role cannot open Field Control');
});
['lab', 'concrete'].forEach(r => check(!R[r].rail.includes('coredrill') && !R[r].coreTile, r + ' role sees Core Drill'));
check(R.sa_core.rail.includes('coredrill') && !R.sa_field.rail.includes('coredrill'), 'section admin hub restriction does not control Core Drill: ' + JSON.stringify([R.sa_core.rail, R.sa_field.rail]));
// 5. session
check(session.startShown && session.logHidden, 'Core Drill start card not shown before a session');
check(session.needContract && session.needContract.some(t => /Contract number is required/i.test(t)) && session.stillStart,
  'start without a contract: ' + JSON.stringify({ needContract: session.needContract, stillStart: session.stillStart }));
check(session.afterStart.view === 'coredrill-view' && session.afterStart.startHidden && session.afterStart.logShown && session.afterStart.end && session.afterStart.label === 'Core #4', 'core session did not open in Core Drill: ' + JSON.stringify(session.afterStart));
check(!session.inFieldControl.banner && session.inFieldControl.notice && session.inFieldControl.start && !session.inFieldControl.active, 'Field Control with an open core session: ' + JSON.stringify(session.inFieldControl));
check(session.noticeTarget === 'coredrill-view' && session.aliasTarget === 'coredrill-view', 'resume notice / fcSetModuleMode(core) alias target: ' + session.noticeTarget + ' / ' + session.aliasTarget);
check(session.afterEnd.view === 'coredrill-view' && session.afterEnd.startShown && session.afterEnd.logHidden && !session.noticeAfterEnd, 'after ending the core session: ' + JSON.stringify(session.afterEnd) + ' notice=' + session.noticeAfterEnd);
// theme
check(look.themed && look.bg === 'rgb(4, 20, 40)', 'Core Drill not on the Field Control navy: ' + look.bg);
for (const [k, r] of Object.entries(look.ratios)) { if (r == null) fails.push('missing contrast element ' + k); else if (r < 4.5) fails.push(`contrast ${k} ${r} < 4.5`); }
check(look.minFont >= 12, 'text under 12px in Core Drill: ' + look.minFont);
check(/Core drill/.test(look.crumb), 'Core Drill header crumb: ' + look.crumb);

}
if (R && !look.error) console.log('core-drill-smoke: rail(core)=' + R.core.rail.join('+') + ' rail(field)=' + R.field.rail.join('+') + ' contrast=' + JSON.stringify(look.ratios) + ' minFont=' + look.minFont);
if (fails.length) { console.error('FAIL core-drill-smoke\n  ' + fails.join('\n  ')); process.exit(1); }
console.log('PASS core-drill-smoke');
