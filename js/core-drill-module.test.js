'use strict';
// Core Drill as its own module: role wiring and the SQL migration, checked from source text.
// (The rendered behaviour is covered by tests/smoke/core-drill-smoke.mjs.)
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { ROOT, readLabtrakSource } = require('./test-support/labtrak-source');

const src = readLabtrakSource();
const html = fs.readFileSync(path.join(ROOT, 'deldot-sampletrack.html'), 'utf8');
const sql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261213_core_drill_role.sql'), 'utf8');

// role table: evaluate the real ROLE_DEFS / ROLE_HOME literals
const defs = new Function(src.match(/const ROLE_DEFS = \{[\s\S]*?\n\};/)[0] + '; return ROLE_DEFS;')();
const home = new Function(src.match(/const ROLE_HOME = \{[^}]*\};/)[0] + '; return ROLE_HOME;')();
assert.deepStrictEqual(defs.core.tabs, ['coredrill'], 'core role sees only the Core Drill module');
assert.strictEqual(home.core, 'coredrill', 'core role lands on Core Drill');
['admin', 'field'].forEach(r => assert.ok(defs[r].tabs.includes('coredrill'), r + ' can reach Core Drill'));
['lab', 'concrete', 'supplier', 'pm', 'ccrl'].forEach(r => assert.ok(!defs[r].tabs.includes('coredrill'), r + ' cannot reach Core Drill'));

// the view guard in switchView clamps a core user to Core Drill (same pattern as ccrl)
assert.ok(/if \(currentUser\?\.role === 'core' && name !== 'coredrill'\) name = 'coredrill';/.test(src), 'switchView clamp for core');
// sign-in picker, add-user and auth-provision forms offer the role
assert.strictEqual((html.match(/<option value="core">Core Driller<\/option>/g) || []).length, 2, 'role option in both user forms');
assert.ok(/role: 'core', label: 'Core Driller'/.test(src) && /role:'core', label:'Core Driller'/.test(src), 'login picker tile');
// a core-only login skips the sample and project pulls
const kickoff = src.slice(
  src.indexOf('function kickoffLabtrakLiveLists'),
  src.indexOf('function runPostAuthBackgroundSync')
);
assert.ok(/if \(coreOnlyUser\(\)\) \{[\s\S]*?return;\s*\}[\s\S]*loadSamples\(\)/.test(kickoff),
  'core-only login does not pull samples');
// the in-app role SQL (Settings → copy role SQL) allows the role too
assert.ok(/'hotmix', 'precast', 'chemlab', 'supplier', 'pm', 'ccrl', 'core'/.test(require('fs').readFileSync(require('path').join(__dirname, '..', 'sql', 'supplier-role.sql'), 'utf8')), 'in-app role SQL lists core');

// migration: role list, narrow grants, a deny for everything else, the test-number helper
assert.ok(/CHECK \(role IN \([\s\S]*'ccrl', 'core'\s*\)\)/.test(sql), 'role CHECK includes core');
assert.ok(/CREATE POLICY "core_drills core role" ON public\.core_drills\s+FOR ALL TO authenticated\s+USING \(public\.st_current_role\(\) = 'core'\)/.test(sql));
assert.ok(/CREATE POLICY "field_tests core role" ON public\.field_tests[\s\S]*field_workflow = 'core_drill'/.test(sql), 'core sees only core-workflow field_tests');
assert.ok(/AS RESTRICTIVE FOR ALL TO authenticated/.test(sql) && /IS DISTINCT FROM 'core'/.test(sql), 'restrictive deny for the core role');
assert.ok(/allowed text\[\] := ARRAY\['core_drills', 'field_tests', 'st_user_profiles', 'st_users', 'labtrak_shared'\]/.test(sql), 'allow-list is exactly the five tables');
assert.ok(/SECURITY DEFINER SET search_path = public/.test(sql) && /REVOKE ALL ON FUNCTION public\.st_last_test_no/.test(sql), 'helper is locked down');
assert.ok(!/DROP TABLE|DELETE FROM|TRUNCATE|ALTER TABLE public\.(samples|projects)/i.test(sql.replace(/--.*$/gm, '')), 'migration changes no data or other tables');

// the client uses the helper only for a core-only login
assert.ok(/coreOnlyUser\(\)[\s\S]{0,400}st_last_test_no/.test(src), 'getLastTestNumber uses st_last_test_no for core-only users');

// Contract number is required on Core Drill entry + save; attach is by contract text.
assert.ok(/id="fc_cd_contract"/.test(html) && /Contract No\.[\s\S]{0,180}id="fc_cd_contract"/.test(html),
  'start form has a contract field');
assert.ok(/id="fc_core_contract"/.test(html) && html.includes('fcCoreProjectDropdown'),
  'log form has contract; start form has a project picker');
assert.ok(/if \(!typedContract\) \{ showToast\('Contract number is required'/.test(src),
  'startFC_CoreSession requires a contract');
assert.ok(/if \(!contract\) \{ showToast\('Contract number is required'/.test(src),
  'fcSaveCore requires a contract');
assert.ok(!/core[\s\S]{0,80}\|\| ['"]Reference['"]/.test(src) && !src.includes("s.contract || 'Reference'"),
  'does not default contract to Reference');

function extractFn(srcText, sig) {
  const i = srcText.indexOf(sig);
  assert.ok(i >= 0, 'missing ' + sig);
  const b = srcText.indexOf('{', i);
  let depth = 0;
  for (let j = b; j < srcText.length; j++) {
    if (srcText[j] === '{') depth++;
    else if (srcText[j] === '}') {
      depth--;
      if (depth === 0) return srcText.slice(i, j + 1);
    }
  }
  throw new Error('unclosed ' + sig);
}

const keyFn = extractFn(src, 'function fcContractKey(value)');
const eqFn = extractFn(src, 'function fcContractsEqual(a, b)');
const findFn = extractFn(src, 'function fcFindProjectByContract(contract, projects)');
const box = new Function(
  keyFn + '\n' + eqFn + '\n' + findFn + '\n' +
  'return { fcContractKey, fcContractsEqual, fcFindProjectByContract };'
)();

assert.strictEqual(box.fcContractKey('  T201109502 '), 't201109502');
assert.strictEqual(box.fcContractKey(null), '');
assert.ok(box.fcContractsEqual(' T201109502', 't201109502'));
assert.ok(!box.fcContractsEqual('', 'Reference'));
assert.ok(!box.fcContractsEqual(null, 'Reference'));

const projects = [
  { id: 'p-ref', contract: 'Reference', road: 'Reference' },
  { id: 'p-t', contract: 'T201109502', road: 'SR-1' },
];
assert.strictEqual(box.fcFindProjectByContract('  t201109502 ', projects).id, 'p-t');
assert.strictEqual(box.fcFindProjectByContract('', projects), null);
assert.strictEqual(box.fcFindProjectByContract(null, projects), null);
assert.strictEqual(box.fcFindProjectByContract('missing', projects), null);
assert.strictEqual(box.fcFindProjectByContract('Reference', projects).id, 'p-ref',
  'a typed Reference contract still matches that project; empty does not default to it');

console.log('core-drill-module.test.js: ok');
