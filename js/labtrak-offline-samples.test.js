'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const Offline = require('./labtrak-offline-samples.js');
const { readLabtrakSource, readLabtrakCss, EXPECTED_APP_BUILD } = require('./test-support/labtrak-source');
const root = path.join(__dirname, '..');
const sampletrack = readLabtrakSource();
const css = readLabtrakCss();
const borelog = fs.readFileSync(path.join(root, 'deldot-borelog-v6-uscs.html'), 'utf8');
const sql = fs.readFileSync(path.join(root, 'supabase/migrations/20261207_labtrak_source.sql'), 'utf8');

assert.ok(sampletrack.includes(`APP_BUILD = '${EXPECTED_APP_BUILD}'`));
assert.ok(sampletrack.includes('js/labtrak-offline-samples.js'));
assert.ok(sampletrack.includes('js/hand-sheet-page.js?v=20261208c'));
const sheetPage = fs.readFileSync(path.join(root, 'js/hand-sheet-page.js'), 'utf8');
assert.ok(sheetPage.includes('Type the sample number. Nothing is saved until you confirm.'));
assert.ok(sheetPage.includes('Type the Set ID. Nothing is saved until you confirm.'));
assert.ok(sampletrack.includes('Type the sample number. It stays on this draft'));
assert.ok(sampletrack.includes('Type the Set ID. It stays on this draft'));
assert.ok(css.includes('background: #071e3a'));
assert.ok(css.includes('background: #0b2748'));
assert.ok(!/#offlineBanner[\s\S]{0,200}#1e293b/.test(css));
assert.ok(sampletrack.includes('Waiting to push'));
assert.ok(sampletrack.includes('labtrakQueueSampleCreate'));
assert.ok(sampletrack.includes('queueConcreteDraft'));
assert.ok(sampletrack.includes('prepareQueuedInsert'));
assert.ok(sampletrack.includes('preparePushInsert'));
assert.ok(sampletrack.includes('preparePushConcreteInsert'));
assert.ok(sampletrack.includes('pendingLiveUpserts'));
assert.ok(sampletrack.includes('ci_offline_drafts'));
assert.ok(sampletrack.includes('labtrakLabHasSampleNumber'));
assert.ok(sampletrack.includes('labtrakLabHasConcreteSetNo'));
assert.ok(sampletrack.includes('labtrakTagDuplicateError'));
assert.ok(sampletrack.includes('This draft stayed on this device'));
assert.ok(sql.includes('public.samples'));
assert.ok(sql.includes('st_current_role()'));
assert.strictEqual(borelog.includes('labtrakQueueSampleCreate'), false, 'do not edit BoreLog');
assert.ok(!/if \(!allSamples \|\| !allSamples.length\) offlineLoadCached\(\)/.test(sampletrack),
  'must not silently fill samples from this device after a cloud error');
assert.ok(sampletrack.includes("labelEl.textContent = 'UNREACHABLE'"));
assert.ok(sampletrack.includes('LabTrak will not use this device'));
assert.ok(!/fcInput\.disabled = offline/.test(sampletrack), 'sample number stays typeable offline');
assert.ok(!/ciInput\.disabled = offline/.test(sampletrack), 'Set ID stays typeable offline');
assert.ok(!/slInput\.disabled = offline/.test(sampletrack));

const id = Offline.newId();
assert.ok(Offline.isStableId(id), 'new ids are UUIDs');
assert.strictEqual(id, Offline.prepareQueuedInsert('samples', { contract: 'T1' }, { id: id }).id);
assert.ok(!Offline.isTempId(id));
assert.ok(Offline.isTempId('OFFLINE_1_abc'));

assert.strictEqual(Offline.shouldQueueWrite({ online: false, dbReady: true }), true);
assert.strictEqual(Offline.shouldQueueWrite({ online: true, dbReady: false }), true);
assert.strictEqual(Offline.shouldQueueWrite({ online: true, dbReady: true, networkFailed: true }), true);
assert.strictEqual(Offline.shouldQueueWrite({ online: true, dbReady: true }), false);

const queued = Offline.prepareQueuedInsert('samples', {
  id: id,
  contract: 'T201709502',
  test_no: '1143',
  sampled_by: 'Mills'
}, { group: 'g1' });
assert.strictEqual(queued.id, id, 'id stays on the draft');
assert.strictEqual(queued.test_no, '1143', 'typed sample number stays on the draft');
assert.ok(queued._offline);
assert.strictEqual(queued._draft_group, 'g1');
assert.ok(Offline.hasSampleNumber(queued));
assert.strictEqual(Offline.sampleNumberLabel(queued), '1143');

const pushed = Offline.preparePushInsert(queued, '1143');
assert.strictEqual(pushed.id, id, 'id stays stable across the push');
assert.strictEqual(pushed.test_no, '1143', 'push uses the typed number');
assert.strictEqual(pushed._offline, undefined);

const blankQueued = Offline.prepareQueuedInsert('samples', { id: id, contract: 'T1' });
assert.strictEqual(blankQueued.test_no, undefined, 'do not invent a number if they left it empty');
const blankPush = Offline.preparePushInsert(blankQueued, '');
assert.strictEqual(blankPush.test_no, undefined);

const tempPush = Offline.preparePushInsert({ id: 'OFFLINE_9', contract: 'T1', _offline: true }, '12');
assert.strictEqual(tempPush.id, undefined, 'legacy temp ids are not sent as primary keys');
assert.strictEqual(tempPush.test_no, '12');

const ops = [
  { op: 'insert', table: 'samples', payload: queued, tempId: id, matchId: id },
  { op: 'update', table: 'samples', payload: { id: 'cloud-1', location: 'Sta 12' }, matchId: 'cloud-1' },
  { op: 'update', table: 'samples', payload: { id: id, location: 'still draft' }, matchId: id }
];
const livePending = Offline.pendingLiveUpserts(ops, 'samples');
assert.strictEqual(livePending['cloud-1'].location, 'Sta 12');
assert.strictEqual(livePending[id], undefined, 'queued drafts are not in-flight live upserts');

const drafts = Offline.queuedDraftRows(ops, 'samples');
assert.strictEqual(drafts.length, 1);
assert.strictEqual(drafts[0].id, id);
assert.strictEqual(drafts[0].contract, 'T201709502');
assert.strictEqual(drafts[0].test_no, '1143');

const workingCloud = [{ id: 'cloud-1', name: 'Live', test_no: '100' }];
const working = (function () {
  const buildStart = sampletrack.indexOf('function buildLabtrakWorkingList');
  const buildEnd = sampletrack.indexOf('async function labtrakUpsertRow');
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(sampletrack.slice(buildStart, buildEnd) + '\nthis.buildLabtrakWorkingList = buildLabtrakWorkingList;', ctx);
  return ctx.buildLabtrakWorkingList(workingCloud, livePending, new Set());
})();
assert.ok(working.some(r => r.id === 'cloud-1'));
assert.ok(!working.some(r => r.id === id), 'local queue is not the live lab list');

const mixed = Offline.liveListExcludesDrafts([
  { id: 'live', test_no: '101' },
  { id: id, _offline: true, contract: 'T1', test_no: '1143' }
]);
assert.strictEqual(mixed.length, 1);
assert.strictEqual(mixed[0].id, 'live');

const assigned = {};
const first = Offline.numberForDraftGroup('g1', assigned, 88);
const second = Offline.numberForDraftGroup('g1', assigned, 99);
assert.strictEqual(first, '88');
assert.strictEqual(second, '88', 'linked field_test + sample share one lab number');

const filled = Offline.applyPushedSampleNumber(queued, { id: id, test_no: '1143' });
assert.strictEqual(filled.id, id);
assert.strictEqual(filled.test_no, '1143');
assert.ok(!filled._offline);

const fieldQueued = Offline.prepareQueuedInsert('field_tests', { test_no: '7', contract: 'T1' });
assert.ok(Offline.isStableId(fieldQueued.id));
assert.strictEqual(fieldQueued.test_no, '7');

const concId = Offline.newId();
const concQueued = Offline.prepareQueuedInsert('concrete_sets', {
  id: concId,
  setNo: 'CON-26-AAAA',
  testNo: 'E-36311',
  contract: 'T201709502',
  pourLocation: 'Deck span 3'
});
assert.strictEqual(concQueued.id, concId, 'concrete id stays on the draft');
assert.strictEqual(concQueued.setNo, 'CON-26-AAAA', 'typed Set ID stays on the draft');
assert.strictEqual(concQueued.testNo, 'E-36311', 'E-number is not the set id');
assert.ok(concQueued._offline);
assert.ok(Offline.hasSetNumber(concQueued));
assert.strictEqual(Offline.setNumberLabel(concQueued), 'CON-26-AAAA');
assert.ok(Offline.usesSetNumber('concrete_sets'));
assert.ok(!Offline.usesLabSampleNumber('concrete_sets'));

const concPushed = Offline.preparePushConcreteInsert(concQueued, 'CON-26-AAAA');
assert.strictEqual(concPushed.id, concId, 'concrete id stays stable across the push');
assert.strictEqual(concPushed.setNo, 'CON-26-AAAA', 'push uses the typed Set ID');
assert.strictEqual(concPushed.testNo, 'E-36311');
assert.strictEqual(concPushed._offline, undefined);

const concBlank = Offline.prepareQueuedInsert('concrete_sets', { id: concId, contract: 'T1' });
assert.strictEqual(concBlank.setNo, undefined, 'do not invent a CON- number if they left it empty');
const concBlankPush = Offline.preparePushConcreteInsert(concBlank, '');
assert.strictEqual(concBlankPush.setNo, undefined);

const liveConcId = 'CON-26-045';
assert.strictEqual(Offline.setNumberLabel({ id: liveConcId }), liveConcId);
assert.ok(!Offline.isDraftInsert({ op: 'insert', table: 'concrete_sets', payload: { id: liveConcId } }));

const concOps = [
  { op: 'insert', table: 'concrete_sets', payload: concQueued, tempId: concId, matchId: concId },
  { op: 'update', table: 'concrete_sets', payload: { id: liveConcId, pourLocation: 'live' }, matchId: liveConcId }
];
assert.strictEqual(Offline.queuedDraftRows(concOps, 'concrete_sets').length, 1);
assert.strictEqual(Offline.pendingLiveUpserts(concOps, 'concrete_sets')[liveConcId].pourLocation, 'live');
assert.strictEqual(Offline.pendingLiveUpserts(concOps, 'concrete_sets')[concId], undefined);

const concLive = Offline.liveListExcludesDrafts([
  { id: liveConcId, contract: 'T1' },
  { id: concId, _offline: true, setNo: 'CON-26-AAAA', contract: 'T1' }
]);
assert.strictEqual(concLive.length, 1);
assert.strictEqual(concLive[0].id, liveConcId);

const concFilled = Offline.applyPushedSetNumber(concQueued, { id: concId, setNo: 'CON-26-AAAA' });
assert.strictEqual(concFilled.id, concId);
assert.strictEqual(concFilled.setNo, 'CON-26-AAAA');
assert.ok(!concFilled._offline);

const dup = Offline.duplicateNumberError('sample', '1143');
assert.ok(dup.message.indexOf('1143') >= 0);
assert.ok(dup.message.indexOf('already in the lab') >= 0);
assert.ok(dup.message.indexOf('stayed on this device') >= 0);
assert.strictEqual(dup._labtrakDuplicateNumber, '1143');
const dupSet = Offline.duplicateNumberError('set', 'CON-26-AAAA');
assert.ok(dupSet.message.indexOf('Set ID') >= 0);
assert.ok(dupSet.message.indexOf('CON-26-AAAA') >= 0);

assert.ok(sampletrack.includes('function loadConcreteSets'));
assert.ok(sampletrack.includes('liveListExcludesDrafts(sets)'));
assert.ok(sampletrack.includes('typedSetNo'));
assert.ok(!/getNextTestNumber\(category\);\s*const n = next == null \? '' : String\(next\);\s*if \(group && n\) assignedByGroup\[group\] = n;\s*return n;/.test(sampletrack));

console.log('labtrak-offline-samples.test.js: typed numbers stay on drafts, live list stays cloud');
