'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const M = require('./r18-methods.js');
const { readLabtrakSource, readLabtrakCss } = require('./test-support/labtrak-source');
const root = path.join(__dirname, '..');
const html = readLabtrakSource();
const css = readLabtrakCss();
const sql = fs.readFileSync(path.join(root, 'supabase/migrations/20261209_r18_methods.sql'), 'utf8');

assert.strictEqual(M.normalizeCode('T-88'), 'T-88');
assert.strictEqual(M.normalizeCode('T 88'), 'T-88');
assert.strictEqual(M.normalizeCode('AASHTO T 88'), 'T-88');
assert.strictEqual(M.normalizeCode('AASHTO T-27'), 'T-27');
assert.strictEqual(M.normalizeCode('R 75'), 'R-75');
assert.strictEqual(M.normalizeCode('t99'), 'T-99');
assert.deepStrictEqual(M.codesInText('AASHTO T 99, T 180, R 75'), ['T-99', 'T-180', 'R-75']);
assert.deepStrictEqual(M.codesInText('T-11 / T-27'), ['T-11', 'T-27']);

const labId = 'lab-1';
const methods = M.seedRecords(labId);
assert.ok(methods.some(m => m.code === 'T-88'));
assert.ok(methods.some(m => m.code === 'T-27'));
assert.ok(methods.find(m => m.code === 'T-88').reportKeys.indexOf('lb44') >= 0);
assert.ok(methods.find(m => m.code === 'T-27').reportKeys.indexOf('car') >= 0);

const t88 = methods.find(m => m.code === 'T-88');
const t27 = methods.find(m => m.code === 'T-27');
const t11 = methods.find(m => m.code === 'T-11');
const today = '2026-12-09';

const missing = M.methodStatus(t88, [], today);
assert.strictEqual(missing.status, 'missing');

const current = M.methodStatus(t88, [{
  methodId: t88.id,
  testMethod: 'AASHTO T 88',
  kind: 'evaluation',
  completedDate: '2026-01-15',
  expiresDate: '2027-01-15'
}], today);
assert.strictEqual(current.status, 'current');

const expired = M.methodStatus(t88, [{
  testMethod: 'T-88',
  kind: 'training',
  completedDate: '2024-01-15',
  expiresDate: '2025-01-15'
}], today);
assert.strictEqual(expired.status, 'expired');

const freeTextCoversT27 = M.methodStatus(t27, [{
  testMethod: 'AASHTO T 99, T 27, R 75',
  completedDate: '2026-02-01',
  expiresDate: '2027-02-01'
}], today);
assert.strictEqual(freeTextCoversT27.status, 'current');

const noDateIsCurrent = M.methodStatus(t88, [{
  methodId: t88.id,
  testMethod: 'T-88',
  kind: 'training',
  completedDate: '2026-01-01',
  expiresDate: null
}], today);
assert.strictEqual(noDateIsCurrent.status, 'current');

const evalBeatsExpiredTraining = M.methodStatus(t88, [
  { methodId: t88.id, kind: 'training', completedDate: '2024-01-01', expiresDate: '2025-01-01' },
  { methodId: t88.id, kind: 'evaluation', completedDate: '2026-06-01', expiresDate: '2027-06-01', result: 'pass' }
], today);
assert.strictEqual(evalBeatsExpiredTraining.status, 'current');
assert.strictEqual(evalBeatsExpiredTraining.evaluation.result, 'pass');

const carRows = M.certRows({
  methods,
  trainings: [{
    methodId: t27.id,
    testMethod: 'AASHTO T 27',
    kind: 'evaluation',
    completedDate: '2026-01-01',
    expiresDate: '2027-01-01'
  }],
  report: 'car',
  today
});
const carCodes = carRows.map(r => r.code);
assert.ok(carCodes.indexOf('T-27') >= 0);
assert.ok(carCodes.indexOf('T-11') >= 0);
assert.ok(carCodes.indexOf('T-88') < 0, 'soil methods stay off a CAR T-11/T-27 cert');
assert.strictEqual(carRows.find(r => r.code === 'T-27').statusKey, 'current');
assert.strictEqual(carRows.find(r => r.code === 'T-11').statusKey, 'missing');
const carSum = M.certSummary(carRows);
assert.ok(carSum.missing >= 1);
assert.strictEqual(carSum.expired, 0);

const lb44Rows = M.certRows({
  methods,
  trainings: [{ testMethod: 'T-88', expiresDate: '2025-01-01' }],
  report: 'lb44',
  today
});
assert.strictEqual(lb44Rows.find(r => r.code === 'T-88').statusKey, 'expired');
assert.strictEqual(lb44Rows.find(r => r.code === 'T-89').statusKey, 'missing');
assert.ok(lb44Rows.every(r => r.code !== 'T-22'));

const extra = M.unmatchedTrainings(methods, [
  { testMethod: 'T-88' },
  { testMethod: 'Internal safety course' }
]);
assert.strictEqual(extra.length, 1);
assert.strictEqual(extra[0].testMethod, 'Internal safety course');

assert.ok(/CREATE TABLE IF NOT EXISTS public\.r18_test_methods/.test(sql));
assert.ok(/ALTER TABLE public\.r18_trainings/.test(sql));
assert.ok(/ADD COLUMN IF NOT EXISTS method_id TEXT/.test(sql));
assert.ok(/ADD COLUMN IF NOT EXISTS kind TEXT/.test(sql));
assert.ok(/ADD COLUMN IF NOT EXISTS result TEXT/.test(sql));
assert.ok(/st_current_role\(\)/.test(sql));
assert.ok(/NOTIFY pgrst, 'reload schema'/.test(sql));
assert.ok(!/r18_roster_lastname|last-name/.test(sql));

assert.ok(/id="r18SqlSection"/.test(html));
assert.ok(/Copy R-18 SQL/.test(html));
assert.ok(/copyR18Sql\(\)/.test(html));
assert.ok(/20261209_r18_methods\.sql/.test(html));
assert.ok(/id="r18Sql"/.test(html));
assert.ok(/js\/r18-methods\.js/.test(html));
assert.ok(/showR18SqlSection/.test(html));

const pre = html.match(/<pre id="r18Sql"[^>]*>([\s\S]*?)<\/pre>/);
assert.ok(pre, 'Settings inlines Copy R-18 SQL');
assert.strictEqual(require('fs').readFileSync(require('path').join(__dirname, '..', 'sql', 'r18.sql'), 'utf8').replace(/\s+/g, ' ').trim(), sql.replace(/\s+/g, ' ').trim());

assert.ok(/r18_openMethodCatalog/.test(html) || /Accredited methods/.test(html));
assert.ok(/id="t-method-id"/.test(html) || /t-method-id/.test(html));
assert.ok(!/placeholder="e\.g\. AASHTO T 99, T 180, R 75"/.test(html), 'new trainings pick from the catalog, not free text');
assert.ok(/report: 'car'/.test(html) || /report: "car"/.test(html) || /report:'car'/.test(html));
assert.ok(/report: 'lb44'/.test(html) || /report: "lb44"/.test(html) || /report:'lb44'/.test(html));
assert.ok(/Missing/.test(html));
assert.ok(/r18-cert missing/.test(css) || /r18-cert\.missing/.test(css));
assert.ok(/kind: document\.getElementById\('t-kind'\)/.test(html) || /id="t-kind"/.test(html));

assert.strictEqual(M.testById('soil_sieve').methods.join(','), 'T-88');
assert.strictEqual(M.testById('soil_liquid_limit').methods.join(','), 'T-89');
assert.strictEqual(M.testById('soil_plastic_limit').methods.join(','), 'T-90');
assert.deepStrictEqual(M.methodCodesForTests(['soil_sieve']), ['T-88']);
assert.deepStrictEqual(M.methodCodesForTests(['soil_liquid_limit']), ['T-89']);
assert.deepStrictEqual(M.methodCodesForTests(['soil_plastic_limit']), ['T-90']);
assert.ok(M.LABTRAK_TESTS.every(t => t.methods.every(c => methods.some(m => m.code === c))),
  'every mapped LabTrak test points at a catalog method');

const sieveOnly = M.detectTests({ lab_data: { sieves: { no4: 10 }, total_sample_wt: 500 } });
assert.deepStrictEqual(sieveOnly, ['soil_sieve']);
const limits = M.detectTests({
  lab_data: {
    liquid_limit: { wt_wet_soil_bottle: 30.68, wt_dry_bottle: 27.42, wt_bottle: 20.11 },
    plastic_limit: { wt_wet_soil_bottle: 30, wt_dry_bottle: 29.01, wt_bottle: 20.10 }
  }
});
assert.ok(limits.indexOf('soil_liquid_limit') >= 0);
assert.ok(limits.indexOf('soil_plastic_limit') >= 0);
assert.ok(limits.indexOf('soil_sieve') < 0);

const sieveRows = M.certRows({
  methods,
  trainings: [{ testMethod: 'T-88', expiresDate: '2027-01-01' }],
  record: { lab_data: { sieves: { no200: 81.1 }, total_sample_wt: 1026.7 } },
  report: 'lb44',
  today
});
assert.deepStrictEqual(sieveRows.map(r => r.code), ['T-88']);
assert.strictEqual(sieveRows[0].statusKey, 'current');

const llRows = M.certRows({
  methods,
  trainings: [],
  record: { lab_data: { liquid_limit: { blows: 25, wt_wet_soil_bottle: 1, wt_dry_bottle: 1, wt_bottle: 0.5 } } },
  today
});
assert.deepStrictEqual(llRows.map(r => r.code), ['T-89']);
assert.strictEqual(llRows[0].statusKey, 'missing');

const plRows = M.certRows({
  methods,
  trainings: [],
  record: { lab_data: { plastic_limit: { wt_wet_soil_bottle: 1, wt_dry_bottle: 1, wt_bottle: 0.5 } } },
  today
});
assert.deepStrictEqual(plRows.map(r => r.code), ['T-90']);

assert.ok(/data-r18-test="soil_sieve"/.test(html));
assert.ok(/data-r18-test="soil_liquid_limit"/.test(html));
assert.ok(/data-r18-test="soil_plastic_limit"/.test(html));
assert.ok(/Grain Size — Sieve Analysis \(T-88\)/.test(html));
assert.ok(/record: sample/.test(html) || /record:sample/.test(html));
assert.ok(/LABTRAK_TESTS/.test(html + require('fs').readFileSync(require('path').join(__dirname, '..', 'sql', 'r18.sql'), 'utf8')));
assert.ok(M.UNMAPPED.some(u => u.id === 'core_drill'));
assert.ok(M.UNMAPPED.some(u => u.id === 'hotmix'));

assert.deepStrictEqual(M.equipmentKindsForCode('T-88'), ['sieve_shaker', 'soil_sieve_nest']);
assert.deepStrictEqual(M.equipmentKindLabelsForCode('T-88'), ['Sieve shakers', 'Soil sieve nest']);
assert.deepStrictEqual(M.equipmentKindsForCode('T-89'), ['grooving_tool']);
assert.ok(M.LABTRAK_TESTS.every(t => t.methods.every(c => Object.prototype.hasOwnProperty.call(M.METHOD_EQUIPMENT, c))),
  'every mapped LabTrak method has an equipment link list');

const shakerA = { id: 'eq-1', name: 'Soil Shakers', refId: '25579' };
const shakerB = { id: 'eq-2', name: 'Soil Shakers', refId: '10995' };
const nest = { id: 'eq-3', name: 'Soil Sieve Nest', refId: 'AMRL' };
const oven = { id: 'eq-4', name: 'Oven', refId: '750F' };
const shakerDupId = { id: 'eq-1', name: 'Soil Shakers', refId: '25579' };
const shakerDupKey = { id: 'eq-9', name: 'Soil Shakers', refId: '25579', labId: 'other-lab' };
const assigned = [shakerA, shakerDupId, shakerB, nest, oven, shakerDupKey];

assert.strictEqual(M.uniqueEquipment(assigned).length, 4, 'same id and same name+serial collapse; two shakers with different serials stay');
assert.deepStrictEqual(M.uniqueEquipment(assigned).map(e => e.id), ['eq-1', 'eq-2', 'eq-3', 'eq-4']);

const t88Gear = M.filterEquipmentForMethods(assigned, ['T-88']);
assert.deepStrictEqual(t88Gear.map(e => e.id), ['eq-1', 'eq-2', 'eq-3']);
assert.ok(t88Gear.every(e => e.id !== 'eq-4'), 'T-88 report does not list the oven');

const t89Gear = M.filterEquipmentForMethods([
  { id: 'g', name: 'Grooving Tool', refId: 'AMRL' },
  shakerA, oven
], ['T-89']);
assert.deepStrictEqual(t89Gear.map(e => e.name), ['Grooving Tool']);

const sieveOnlyCert = M.certRows({
  methods,
  trainings: [
    { testMethod: 'T-88', expiresDate: '2027-01-01' },
    { testMethod: 'T-89', expiresDate: '2027-01-01' },
    { testMethod: 'T-265', expiresDate: '2027-01-01' }
  ],
  record: { lab_data: { sieves: { no200: 81.1 }, total_sample_wt: 1026.7 } },
  report: 'lb44',
  today
});
assert.deepStrictEqual(sieveOnlyCert.map(r => r.code), ['T-88'], 'LB-44 with only sieve data does not list every soil method');

const emptyRecord = M.certRows({
  methods,
  trainings: [{ testMethod: 'T-88', expiresDate: '2027-01-01' }],
  record: { lab_data: {} },
  report: 'lb44',
  today
});
assert.deepStrictEqual(emptyRecord.map(r => r.code), [], 'a report with no detected tests does not dump the whole catalog');

assert.ok(/equipmentKindLabelsForCode/.test(html));
assert.ok(/filterEquipmentForMethods/.test(html));
assert.ok(/uniqueEquipment/.test(html));
assert.ok(/Sieve shakers/.test(html) || /equipmentKindLabelsForCode/.test(html));
assert.ok(/Each piece is listed once for this lab/.test(html));
assert.ok(/repo\.query\('equipment', 'labId'/.test(html));
assert.ok(!/if \(!\(state\.allEquipment \|\| \[\]\)\.length/.test(html), 'assign-equipment UI does not load every lab');

console.log('OK r18 accredited methods + LabTrak test assignment');
