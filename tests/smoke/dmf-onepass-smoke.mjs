#!/usr/bin/env node
// DMF-68C one-pass (build 2026.12.81-qr-sticker-select):
//  - the One-Point Proctor Specimen rows (N, O, P, Q, R, K2) sit directly under the Density Count grid;
//  - once Q and K2 are valid the curve is picked automatically (debounced, no click) and % compaction fills;
//  - it re-runs when Q or K2 changes;
//  - a curve picked by hand (Chart apply / Curve dropdown) or saved with the test is kept until Q or K2 changes;
//  - the Auto button re-runs the pick; the Chart button stays;
//  - a point outside the curve window shows the existing miss message inline;
//  - saved nuclear_data keeps its shape.
// Run: node tests/smoke/dmf-onepass-smoke.mjs   (SKIPs with exit 0 when Chrome is missing)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.env.LABTRAK_ROOT || path.join(here, '..', '..'));
const html = fs.readFileSync(path.join(root, 'deldot-sampletrack.html'), 'utf8');
const failures = [];
const check = (ok, msg) => { if (!ok) failures.push(msg); };

// Markup order: Density Count grid, then the one-point specimen rows, then Calculated Values.
const nuc = html.slice(html.indexOf('id="nuclearOverlay"'), html.indexOf('LB-68 DENSITY TEST OVERLAY'));
const at = (s) => nuc.indexOf(s);
check(at('DENSITY COUNT (3 Readings)') < at('id="nuc_N"'), 'one-point rows come after the Density Count grid');
check(at('id="nuc_K2"') < at('CALCULATED VALUES'), 'one-point rows (Q, K2) come before CALCULATED VALUES');
check(at('id="nuc_Q"') > at('DENSITY COUNT (3 Readings)') && at('id="nuc_Q"') < at('CALCULATED VALUES'), 'Q moved above CALCULATED VALUES');
check((nuc.match(/id="nuc_Q"/g) || []).length === 1 && (nuc.match(/id="nuc_K2"/g) || []).length === 1, 'Q and K2 appear once');
check(nuc.includes('Wet Density of Specimen (30×P)') && nuc.includes('Specimen Moisture % (measured from moisture tin)'), 'form labels kept');
check(nuc.includes('onclick="openFcCurvePicker(\'nuclear\')">Chart<') && nuc.includes('onclick="fcAutoPickFromOnePoint()">Auto<'), 'Chart and Auto buttons kept');
check(nuc.includes('id="nuc_onepoint_status"'), 'inline status element present');

const setup = [
  "(() => {",
  "  document.querySelectorAll('#userOverlay,#setupOverlay').forEach(el => { el.classList.remove('open'); el.style.display = 'none'; });",
  "  currentUser = { id: 'u1', name: 'Aaron W', role: 'admin' };",
  "  const ids = ['nuc_wd1','nuc_wd2','nuc_wd3','nuc_dd1','nuc_dd2','nuc_dd3','nuc_m1','nuc_m2','nuc_m3','nuc_pmy1','nuc_pmy2','nuc_pmy3','nuc_D','nuc_E','nuc_G','nuc_H','nuc_N','nuc_O','nuc_K2','nuc_S','nuc_T','nuc_U','nuc_family'];",
  "  ids.forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });",
  "  fcInitFamilyCurves(); fcFillCurveSelect('nuclear');",
  "  document.getElementById('nuc_family_note').innerHTML = '';",
  "  document.getElementById('nuclearOverlay').classList.add('open');",
  "  fcResetOnePointAutoPick(false);",
  "  window.__writes = [];",
  "  window.dbWrite = async (t, op, data, id) => { window.__writes.push({ t, op, data, id }); return { error: null }; };",
  "  window.showToast = (m, k) => { (window.__toasts = window.__toasts || []).push([m, k]); };",
  "  return 1;",
  "})()",
].join('\n');
// Type into a field the way a tech does: set value, fire oninput handler.
const type = (id, v) => "(() => { const el = document.getElementById('" + id + "'); el.value = '" + v + "'; el.dispatchEvent(new Event('input', { bubbles: true })); calcNuclear(); return 1; })()";
const state = "JSON.stringify((() => { const g = id => document.getElementById(id); const st = g('nuc_onepoint_status'); return { Q: g('nuc_Q').textContent, K2: g('nuc_K2').value, curve: g('nuc_family').value, S: g('nuc_S').value, T: g('nuc_T').value, U: g('nuc_U').value, V: g('nuc_V').textContent, status: st.hidden ? '' : st.textContent.trim(), statusClass: st.className, note: g('nuc_family_note').textContent.trim() }; })())";
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const WAIT = 1100; // > FC_ONEPOINT_AUTO_DELAY_MS

const run = await withLabtrakPage(root, async ({ evaluate, errors }) => {
  const res = {};
  const st = async () => JSON.parse(await evaluate(state));
  await evaluate(setup);
  // density readings so C and % compaction can compute
  for (const [id, v] of [['nuc_dd1', 116.0], ['nuc_dd2', 116.4], ['nuc_dd3', 115.8], ['nuc_wd1', 128], ['nuc_wd2', 128.5], ['nuc_wd3', 127.9]]) await evaluate(type(id, v));

  // 1. auto-trigger: Q = 30 * (N - O) = 130.0, K2 = 11.0
  await evaluate(type('nuc_O', 10));
  await evaluate(type('nuc_N', 14.3333));
  await evaluate(type('nuc_K2', 11));
  res.early = await st();
  await sleep(WAIT);
  res.auto = await st();

  // 2. re-run when K2 changes (11 -> 12)
  await evaluate(type('nuc_K2', 12));
  await sleep(WAIT);
  res.rerunK2 = await st();

  // 3. manual override via Chart: apply a different curve by hand
  const other = await evaluate("(() => { const sel = document.getElementById('nuc_family'); const opts = [...sel.options].map(o => o.value).filter(Boolean); return opts.find(v => v !== sel.value) || ''; })()");
  await evaluate("openFcCurvePicker('nuclear'); fcSelectCurveInPicker(" + JSON.stringify(other) + "); fcApplyCurveFromPicker(); 1");
  res.manual = await st();
  // unrelated edit (gauge reading) must not overwrite the manual curve
  await evaluate(type('nuc_dd1', 116.2));
  await sleep(WAIT);
  res.manualAfterOtherEdit = await st();
  // Q changes afterwards -> auto picks again
  await evaluate(type('nuc_N', 14.2667)); // Q = 128.0
  await sleep(WAIT);
  res.manualAfterQChange = await st();

  // 4. manual override via the Curve dropdown
  const other2 = await evaluate("(() => { const sel = document.getElementById('nuc_family'); const opts = [...sel.options].map(o => o.value).filter(Boolean); return opts.find(v => v !== sel.value) || ''; })()");
  await evaluate("(() => { const sel = document.getElementById('nuc_family'); sel.value = " + JSON.stringify(other2) + "; fcOnCurveSelect('nuclear'); return 1; })()");
  await evaluate(type('nuc_wd2', 128.6));
  await sleep(WAIT);
  res.dropdownManual = Object.assign(await st(), { picked: other2 });

  // 5. Auto button re-runs and clears the manual hold
  await evaluate("document.querySelector('#nuclearOverlay .fc-nuc-actions button[onclick=\"fcAutoPickFromOnePoint()\"]').click(); 1");
  res.autoButton = await st();

  // 6. out of window: K2 = 18 %
  await evaluate(type('nuc_K2', 18));
  await sleep(WAIT);
  res.miss = await st();
  res.missExpected = await evaluate("fcMissMessage(fcActiveFamilyId('nuclear'), fcPickCurveFromOnePoint(128, 18, fcActiveFamilyId('nuclear')))");

  // 7. back in window
  await evaluate(type('nuc_K2', 11));
  await sleep(WAIT);
  res.backIn = await st();

  // 8. K2 missing: no auto pick (no fallback to K)
  await evaluate(type('nuc_K2', ''));
  await sleep(WAIT);
  res.noK2 = await st();

  // 9. saved test loads with its saved curve and is not overwritten
  await evaluate(type('nuc_K2', 11));
  await sleep(WAIT);
  const savedCurve = await evaluate("(() => { const sel = document.getElementById('nuc_family'); const opts = [...sel.options].map(o => o.value).filter(Boolean); return opts.find(v => v !== sel.value) || ''; })()");
  await evaluate([
    "(async () => {",
    "  const nd = { wd1: '128', wd2: '128.5', wd3: '127.9', dd1: '116', dd2: '116.4', dd3: '115.8', N: '14.3333', O: '10', K2: '11', family: " + JSON.stringify(savedCurve) + ", curveFamily: document.getElementById('nuc_curve_family').value, S: '111.0', T: '13.0', U: '111.0' };",
    "  window.fetchSample = async () => ({ id: 'sv1', test_no: 'S26-900', nuclear_data: nd, _fc_table: 'samples' });",
    "  window.fcResolveDensityRecordFromSample = async () => null;",
    "  document.getElementById('nuclearOverlay').classList.remove('open');",
    "  await openNuclearDensity('sv1');",
    "  return 1;",
    "})()",
  ].join('\n'));
  await sleep(WAIT);
  res.savedLoad = Object.assign(await st(), { savedCurve });
  // editing K2 on the saved test lets auto pick again
  await evaluate(type('nuc_K2', 12));
  await sleep(WAIT);
  res.savedAfterEdit = await st();

  // 10. save shape
  await evaluate("(async () => { currentNuclearSample = { id: 'sv1', _fc_table: 'samples' }; window.renderNuclearReport = async () => {}; await saveNuclearAndGenerate(); return 1; })()");
  res.savedKeys = await evaluate("window.__writes.length ? Object.keys(window.__writes[window.__writes.length - 1].data.nuclear_data).sort().join(',') : ''");
  res.errors = errors.filter(e => !/InjectContentScripts/.test(e));
  return res;
}, { settleMs: 5000 });

if (run.skipped) { console.log('SKIP dmf-onepass-smoke: ' + run.skipped); process.exit(0); }
const r = run.value;
check(r.early && !r.early.curve, 'no pick before the debounce: ' + JSON.stringify(r.early));
check(r.auto && r.auto.Q === '130.0' && r.auto.curve && r.auto.T && r.auto.U && r.auto.V !== '—', 'auto pick fills Curve, T, U and % compaction: ' + JSON.stringify(r.auto));
check(r.auto && /^Auto: /.test(r.auto.status), 'auto pick shows inline status');
check(r.rerunK2 && r.rerunK2.curve && (r.rerunK2.curve !== r.auto.curve || r.rerunK2.T !== r.auto.T), 're-runs when K2 changes: ' + JSON.stringify(r.rerunK2));
check(r.manual && r.manual.curve !== r.rerunK2.curve, 'manual Chart curve applied: ' + JSON.stringify(r.manual));
check(r.manualAfterOtherEdit && r.manualAfterOtherEdit.curve === r.manual.curve, 'manual curve kept while Q/K2 unchanged: ' + JSON.stringify(r.manualAfterOtherEdit));
check(r.manualAfterQChange && r.manualAfterQChange.Q === '128.0' && /^Auto: /.test(r.manualAfterQChange.status), 'auto picks again after Q changes: ' + JSON.stringify(r.manualAfterQChange));
check(r.dropdownManual && r.dropdownManual.curve === r.dropdownManual.picked, 'Curve dropdown pick kept: ' + JSON.stringify(r.dropdownManual));
check(r.autoButton && r.autoButton.curve !== r.dropdownManual.picked && /^Auto: /.test(r.autoButton.status), 'Auto button re-runs: ' + JSON.stringify(r.autoButton));
check(r.miss && r.miss.status.includes(r.missExpected) && /is-miss/.test(r.miss.statusClass), 'miss message inline: ' + JSON.stringify(r.miss) + ' expected ' + r.missExpected);
check(r.miss && /check the readings or run a full proctor|Run a full proctor/i.test(r.miss.status), 'miss message mentions checking readings / full proctor');
check(r.miss && !r.miss.curve, 'auto-picked curve cleared on a miss: ' + JSON.stringify(r.miss));
check(r.backIn && r.backIn.curve && r.backIn.V !== '—', 'picks again back in window: ' + JSON.stringify(r.backIn));
check(r.noK2 && !r.noK2.curve, 'no auto pick without K2: ' + JSON.stringify(r.noK2));
check(r.savedLoad && r.savedLoad.curve === r.savedLoad.savedCurve && r.savedLoad.U === '111.0', 'saved curve kept on load: ' + JSON.stringify(r.savedLoad));
check(r.savedAfterEdit && /^Auto: /.test(r.savedAfterEdit.status), 'saved test re-picks after K2 edit: ' + JSON.stringify(r.savedAfterEdit));
const keys = (r.savedKeys || '').split(',');
for (const k of ['N', 'O', 'K2', 'S', 'T', 'U', 'family', 'curveFamily', 'wd1', 'dd1']) check(keys.includes(k), 'saved nuclear_data has ' + k);
check(!keys.includes('Q') && !keys.includes('onepoint'), 'saved shape unchanged (no new keys): ' + r.savedKeys);
check(!r.errors.length, 'page errors: ' + r.errors.join(' | '));

console.log(JSON.stringify(r, null, 1));
if (failures.length) { console.log('FAIL dmf-onepass-smoke'); failures.forEach(f => console.log('  ' + f)); process.exit(1); }
console.log('PASS dmf-onepass-smoke');
