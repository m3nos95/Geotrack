'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execSync } = require('child_process');
const { readLabtrakSource, readLabtrakCss, EXPECTED_APP_BUILD, EXPECTED_BORELOG_BUILD } = require('./test-support/labtrak-source');

const root = path.join(__dirname, '..');
const html = readLabtrakSource();
const css = readLabtrakCss();

function extractFn(src, sig) {
  const i = src.indexOf(sig);
  assert.ok(i >= 0, 'missing ' + sig);
  const b = src.indexOf('{', i);
  let depth = 0;
  for (let j = b; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') {
      depth--;
      if (depth === 0) return src.slice(i, j + 1);
    }
  }
  throw new Error('unclosed ' + sig);
}

function runFns(fns, extra) {
  const sandbox = Object.assign({
    console,
    Date,
    JSON,
    Object,
    String,
    isFinite,
    localStorage: extra && extra.localStorage,
    currentUser: extra && extra.currentUser,
    fcPrefsKey: extra && extra.fcPrefsKey,
    mapDensityCompactionPct: extra && extra.mapDensityCompactionPct,
  }, extra || {});
  vm.createContext(sandbox);
  fns.forEach(fn => vm.runInContext(fn, sandbox));
  return sandbox;
}

// 1. Tab order
const dmf = html.indexOf('id="fctab-dmf68c"');
const lb68 = html.indexOf('id="fctab-lb68"');
const sample = html.indexOf('id="fctab-sample"');
assert.ok(dmf > 0 && lb68 > 0 && sample > 0, 'tab ids exist');
assert.ok(dmf < lb68 && lb68 < sample, 'nuclear tab before LB-68 before lab bag');
const applyFn = extractFn(html, 'function fcApplyIntentToTabs(intent, category)');
const densityBranch = applyFn.slice(
  applyFn.indexOf("intent === 'density'"),
  applyFn.indexOf("intent === 'lab'")
);
assert.ok(densityBranch.includes("switchFCTab('dmf68c')"), 'density opens nuclear');
assert.ok(!densityBranch.includes("switchFCTab('lb68')"), 'density does not open LB-68 first');

// 2. Dead toggle gone
assert.ok(!html.includes('Lab Sample Collected?'), 'no Lab Sample Collected? card');
assert.ok(!html.includes("id: 'lab-toggle'"), 'no guided lab-toggle step');
assert.ok(html.includes('function fcToggleLabSample('), 'fcToggleLabSample still exists');

// 3. Lab-submitted
const stubConstStart = html.indexOf('const FC_LAB_STUB_REMARKS = [');
assert.ok(stubConstStart >= 0, 'FC_LAB_STUB_REMARKS exists');
let stubEnd = html.indexOf('];', stubConstStart);
const stubConst = html.slice(stubConstStart, stubEnd + 2);
const labFn = extractFn(html, 'function fcHasLabSampleSubmitted(s)');
const labBox = runFns([stubConst, labFn]);
assert.strictEqual(labBox.fcHasLabSampleSubmitted(null), false);
assert.strictEqual(labBox.fcHasLabSampleSubmitted({ sample_type: 'Field Control' }), true);
assert.strictEqual(labBox.fcHasLabSampleSubmitted({ sample_type: 'Field Control', remarks: '' }), true);
assert.strictEqual(labBox.fcHasLabSampleSubmitted({
  sample_type: 'Field Control',
  record_kind: 'linked',
  remarks: 'wet, organic',
}), true);
assert.strictEqual(labBox.fcHasLabSampleSubmitted({
  sample_type: 'Field Control',
  remarks: 'FC lab-only field event — no gauge data.',
}), false);
assert.strictEqual(labBox.fcHasLabSampleSubmitted({
  sample_type: 'Field Control',
  remarks: 'FC linked field event — density + lab bag.',
}), false);

// 4. Carry-forward job
const clearFn = extractFn(html, 'async function clearFC_Session()');
assert.ok(!/fc_s_contract['"]\s*,/.test(clearFn) && !clearFn.includes("'fc_s_contract'"),
  'clearFC_Session does not clear fc_s_contract');
assert.ok(!clearFn.includes("'fc_s_road'"), 'does not clear fc_s_road');
assert.ok(!clearFn.includes("'fc_s_material'"), 'does not clear fc_s_material');
assert.ok(!clearFn.includes("'fc_s_location'"), 'does not clear fc_s_location');
assert.ok(!clearFn.includes("'fc_s_tech'"), 'does not clear fc_s_tech');
assert.ok(clearFn.includes("'fc_s_testno'"), 'still clears test number');

const prefsFn = extractFn(html, 'function fcPrefsKey()');
const jobKeyFn = extractFn(html, 'function fcJobStorageKey()');
const readJobFn = extractFn(html, 'function fcReadStoredJob()');
const writeJobFn = extractFn(html, 'function fcWriteStoredJob(job)');
assert.ok(!/sharedOfficeSave\s*\(\s*'fc_job'/.test(jobKeyFn + readJobFn + writeJobFn));
assert.ok(readJobFn.includes('localStorage') && writeJobFn.includes('localStorage'));
assert.ok(!readJobFn.includes('sharedOfficeSave') && !writeJobFn.includes('sharedOfficeSave'));

const store = {};
const jobBox = runFns([prefsFn, jobKeyFn, readJobFn, writeJobFn], {
  currentUser: { id: 'tech-1' },
  localStorage: {
    getItem: k => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; },
  },
});
assert.strictEqual(jobBox.fcJobStorageKey(), 'fc_prefs_tech-1:job');
jobBox.fcWriteStoredJob({ contract: 'T201109502', road: 'Route 1' });
assert.ok(store['fc_prefs_tech-1:job']);
assert.strictEqual(jobBox.fcReadStoredJob().contract, 'T201109502');
assert.ok(!Object.keys(store).some(k => k.includes('labtrak_shared')));

// 5. Gauge/day carry-forward
const prefillFn = extractFn(html, 'function fcGaugeDayPrefill(carry, hasSavedNuclear, today)');
const gaugeBox = runFns([prefillFn]);
const today = '2026-12-11';
const same = gaugeBox.fcGaugeDayPrefill({
  date: today, serial: '12345', standardCm: '2354', operator: 'Mills', curveFamily: 'deldot-historical', testType: 'F/C',
}, false, today);
assert.strictEqual(same.apply, true);
assert.strictEqual(same.serial, '12345');
assert.strictEqual(same.standardCm, '2354');
assert.strictEqual(same.operator, 'Mills');
assert.strictEqual(same.warnStaleStandard, false);

const stale = gaugeBox.fcGaugeDayPrefill({
  date: '2026-12-10', serial: '12345', standardCm: '2354', operator: 'Mills',
}, false, today);
assert.strictEqual(stale.apply, true);
assert.strictEqual(stale.serial, '12345');
assert.strictEqual(stale.operator, 'Mills');
assert.strictEqual(stale.standardCm, '');
assert.strictEqual(stale.warnStaleStandard, true);

const saved = gaugeBox.fcGaugeDayPrefill({
  date: today, serial: '12345', standardCm: '2354', operator: 'Mills',
}, true, today);
assert.strictEqual(saved.apply, false);
assert.strictEqual(saved.standardCm, '');

// 6. Next-step bar
const stepFn = extractFn(html, 'function fcPickNextStep(state)');
const stepBox = runFns([stepFn]);
assert.strictEqual(stepBox.fcPickNextStep({ intent: 'both', hasNuclear: false, hasDensity: false, hasLab: false }).label,
  'Next: enter gauge counts');
assert.strictEqual(stepBox.fcPickNextStep({ intent: 'both', hasNuclear: true, hasDensity: false, hasLab: false }).label,
  'Next: review LB-68');
assert.strictEqual(stepBox.fcPickNextStep({ intent: 'density', hasNuclear: true, hasDensity: true, hasLab: false }).label,
  'Done. Start next test on this job');
assert.strictEqual(stepBox.fcPickNextStep({ intent: 'both', hasNuclear: true, hasDensity: true, hasLab: true }).label,
  'Done. Start next test on this job');
assert.strictEqual(stepBox.fcPickNextStep({ intent: 'lab', hasNuclear: false, hasDensity: false, hasLab: false }).label,
  'Next: label the bag');

// 7. No schema / other-module change
if (process.env.LABTRAK_SCOPE_GUARD === 'field-control') {
const migrationDir = path.join(root, 'supabase/migrations');
const migrationFiles = fs.readdirSync(migrationDir).filter(f => f.endsWith('.sql')).sort();
const knownMigrations = [
  '20260617_prep_profiles_table.sql',
  '20260617_production_rls.sql',
  '20260617_r18_procedures.sql',
  '20260624_bootstrap_profiles_data.sql',
  '20260625_audit_report_versions.sql',
  '20260630_core_drills.sql',
  '20260630_core_drills_ensure_columns.sql',
  '20260630_core_drills_status_patch.sql',
  '20260630_field_tests_core_no.sql',
  '20260630_field_tests_ensure_columns.sql',
  '20260701_borelog_sync.sql',
  '20260701_lab_spec_config.sql',
  '20260701_samples_fc_columns.sql',
  '20260707_projects_rls_repair.sql',
  '20261031_concrete_sets_save.sql',
  '20261102_mix_designs.sql',
  '20261102_supplier_role.sql',
  '20261103_r18_roster.sql',
  '20261104_contrak_access.sql',
  '20261106_pm_portal.sql',
  '20261107_labtrak_shared.sql',
  '20261107_security_lockdown.sql',
  '20261107_sos_letters.sql',
  '20261110_r18_form_templates.sql',
  '20261113_ccrl_assessor.sql',
  '20261115_geotrak_access.sql',
  '20261119_supplier_profiles.sql',
  '20261124_borelog_shared.sql',
  '20261124_geotrak_office.sql',
  '20261204_labtrak_glossary.sql',
  '20261206_borelog_source.sql',
  '20261207_contrak_sos_source.sql',
  '20261207_geotrak_source.sql',
  '20261207_labtrak_source.sql',
  '20261208_labtrak_glossary_project.sql',
  '20261209_concrete_tickets.sql',
  '20261209_r18_methods.sql',
  '20261210_concrete_sets_supplier_read.sql',
  '20261211_soil_aggregate_rls_hardening.sql',
  '20261212_source_supply_hardening.sql',
].sort();
assert.deepStrictEqual(migrationFiles, knownMigrations, 'no new migration files');

const stat = execSync('git diff --name-only origin/main --', { cwd: root, encoding: 'utf8' });
const touched = stat.split('\n').map(line => line.trim()).filter(Boolean);
const allowed = new Set([
  'deldot-sampletrack.html',
  'js/field-control-flow.test.js',
  'js/labtrak-source.test.js',
  'js/labtrak-stuck-loading.test.js',
  'js/labtrak-all-samples-speed.test.js',
  'js/concrete-ticket-page.test.js',
  'js/labtrak-login-speed.test.js',
  'js/labtrak-offline-samples.test.js',
  'js/labtrak-sample-pages.test.js',
  'js/source-supply.test.js',
  'js/field-labonly-sample.test.js',
  'supabase/migrations/20261212_source_supply_hardening.sql',
  'sos/sos-lists.test.js',
  'sos/corpus-learn.test.js',
  '.gitignore',
  'sos/README.md',
]);
touched.forEach(file => {
  assert.ok(allowed.has(file), 'unexpected diff file: ' + file);
});
}

// 8. Hand-sheet contract
assert.ok(html.includes('hs-sheet-card'), 'hs-sheet-card still on hub');
const startState = html.slice(html.indexOf('id="fc_start_state"'), html.indexOf('id="fc_active_state"'));
assert.ok(!startState.includes('hs-sheet-card'), 'handwritten sheets not on start screen');

// 9. Agg types
// Step 10: the default agg spec table lives in config/tenant.js (LT_TENANT.specs.aggTypes).
const aggStart = html.indexOf('const aggTypes = {');
assert.ok(aggStart >= 0);
let depth = 0;
let aggEnd = -1;
for (let j = html.indexOf('{', aggStart); j < html.length; j++) {
  if (html[j] === '{') depth++;
  else if (html[j] === '}') {
    depth--;
    if (depth === 0) { aggEnd = j; break; }
  }
}
const aggObj = html.slice(aggStart, aggEnd + 1);
const keys = [...aggObj.matchAll(/^ {2}'([^']+)': \{/gm)].map(m => m[1]);
assert.ok(keys.includes('fine'), 'DEFAULT_AGG_TYPES includes fine');
const aggSelect = html.slice(html.indexOf('id="f_agg_type"'), html.indexOf('</select>', html.indexOf('id="f_agg_type"')));
keys.forEach(k => {
  assert.ok(aggSelect.includes('value="' + k + '"'), 'f_agg_type missing ' + k);
});

// 10. iPad CSS
assert.ok(/@media \(pointer: coarse\)/.test(css), 'pointer: coarse media query');
const cssAt = css.indexOf('@media (pointer: coarse)');
const cssBlock = css.slice(cssAt, cssAt + 2500);
assert.ok(cssBlock.includes('#fieldcontrol-view'), 'CSS scoped to fieldcontrol-view');
assert.ok(cssBlock.includes('#nuclearOverlay'), 'CSS scoped to nuclearOverlay');
assert.ok(cssBlock.includes('#densityOverlay'), 'CSS scoped to densityOverlay');
assert.ok(cssBlock.includes('min-height: 48px') || cssBlock.includes('min-height:48px'));
assert.ok(cssBlock.includes('font-size: 16px') || cssBlock.includes('font-size:16px'));

// 11. APP_BUILD / BORELOG_BUILD
assert.ok(html.includes(`const APP_BUILD = '${EXPECTED_APP_BUILD}'`));
assert.ok(html.includes(`const BORELOG_BUILD = '${EXPECTED_BORELOG_BUILD}'`));

console.log('field-control-flow.test.js ok');
