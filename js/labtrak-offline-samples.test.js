'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const Offline = require('./labtrak-offline-samples.js');
const root = path.join(__dirname, '..');
const sampletrack = fs.readFileSync(path.join(root, 'deldot-sampletrack.html'), 'utf8');
const borelog = fs.readFileSync(path.join(root, 'deldot-borelog-v6-uscs.html'), 'utf8');
const sql = fs.readFileSync(path.join(root, 'supabase/migrations/20261207_labtrak_source.sql'), 'utf8');

assert.ok(sampletrack.includes("APP_BUILD = '2026.12.07-concrete-offline'"));
assert.ok(sampletrack.includes('js/labtrak-offline-samples.js'));
assert.ok(sampletrack.includes('js/hand-sheet-page.js?v=20261207b'));
const sheetPage = fs.readFileSync(path.join(root, 'js/hand-sheet-page.js'), 'utf8');
assert.ok(sheetPage.includes('Sample number fills in after a successful push'));
assert.ok(sampletrack.includes('Assigned after push'));
assert.ok(sampletrack.includes('background: #071e3a'));
assert.ok(sampletrack.includes('background: #0b2748'));
assert.ok(!/#offlineBanner[\s\S]{0,200}#1e293b/.test(sampletrack));
assert.ok(sampletrack.includes('Waiting to push'));
assert.ok(sampletrack.includes('labtrakQueueSampleCreate'));
assert.ok(sampletrack.includes('queueConcreteDraft'));
assert.ok(sampletrack.includes('prepareQueuedInsert'));
assert.ok(sampletrack.includes('preparePushInsert'));
assert.ok(sampletrack.includes('preparePushConcreteInsert'));
assert.ok(sampletrack.includes('pendingLiveUpserts'));
assert.ok(sampletrack.includes('ci_offline_drafts'));
assert.ok(sampletrack.includes('_awaiting_set_no'));
assert.ok(sampletrack.includes('Set ID fills in after a successful push'));
assert.ok(sampletrack.includes('labtrakPushQueuedConcreteSet'));
assert.ok(sql.includes('public.samples'));
assert.ok(sql.includes('st_current_role()'));
assert.strictEqual(borelog.includes('labtrakQueueSampleCreate'), false, 'do not edit BoreLog');
assert.ok(!/if \(!allSamples \|\| !allSamples.length\) offlineLoadCached\(\)/.test(sampletrack),
  'must not silently fill samples from this device after a cloud error');
assert.ok(sampletrack.includes("labelEl.textContent = 'UNREACHABLE'"));
assert.ok(sampletrack.includes('LabTrak will not use this device'));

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
assert.strictEqual(queued.test_no, undefined, 'sample number does not exist while offline');
assert.ok(queued._offline);
assert.ok(queued._awaiting_test_no);
assert.strictEqual(queued._draft_group, 'g1');
assert.strictEqual(Offline.hasSampleNumber(queued), false);
assert.strictEqual(Offline.sampleNumberLabel(queued), '');

const pushed = Offline.preparePushInsert(queued, '1144');
assert.strictEqual(pushed.id, id, 'id stays stable across the push');
assert.strictEqual(pushed.test_no, '1144', 'lab number fills in only after push');
assert.strictEqual(pushed._offline, undefined);
assert.strictEqual(pushed._awaiting_test_no, undefined);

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
assert.ok(!Offline.hasSampleNumber(drafts[0]));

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
  { id: id, _offline: true, contract: 'T1' }
]);
assert.strictEqual(mixed.length, 1);
assert.strictEqual(mixed[0].id, 'live');

const assigned = {};
const first = Offline.numberForDraftGroup('g1', assigned, 88);
const second = Offline.numberForDraftGroup('g1', assigned, 99);
assert.strictEqual(first, '88');
assert.strictEqual(second, '88', 'linked field_test + sample share one lab number');

const filled = Offline.applyPushedSampleNumber(queued, { id: id, test_no: '88' });
assert.strictEqual(filled.id, id);
assert.strictEqual(filled.test_no, '88');
assert.ok(!filled._offline);

const fieldQueued = Offline.prepareQueuedInsert('field_tests', { test_no: '7', contract: 'T1' });
assert.ok(Offline.isStableId(fieldQueued.id));
assert.strictEqual(fieldQueued.test_no, undefined);

const concId = Offline.newId();
const concQueued = Offline.prepareQueuedInsert('concrete_sets', {
  id: concId,
  setNo: 'CON-26-AAAA',
  testNo: 'E-36311',
  contract: 'T201709502',
  pourLocation: 'Deck span 3'
});
assert.strictEqual(concQueued.id, concId, 'concrete id stays on the draft');
assert.strictEqual(concQueued.setNo, undefined, 'set number does not exist while offline');
assert.strictEqual(concQueued.testNo, 'E-36311', 'E-number is not the set id');
assert.ok(concQueued._offline);
assert.ok(concQueued._awaiting_set_no);
assert.strictEqual(Offline.hasSetNumber(concQueued), false);
assert.strictEqual(Offline.setNumberLabel(concQueued), '');
assert.ok(Offline.usesSetNumber('concrete_sets'));
assert.ok(!Offline.usesLabSampleNumber('concrete_sets'));

const concPushed = Offline.preparePushConcreteInsert(concQueued, 'CON-26-B2K4');
assert.strictEqual(concPushed.id, concId, 'concrete id stays stable across the push');
assert.strictEqual(concPushed.setNo, 'CON-26-B2K4', 'set id fills in only after push');
assert.strictEqual(concPushed.testNo, 'E-36311');
assert.strictEqual(concPushed._offline, undefined);
assert.strictEqual(concPushed._awaiting_set_no, undefined);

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
  { id: concId, _offline: true, _awaiting_set_no: true, contract: 'T1' }
]);
assert.strictEqual(concLive.length, 1);
assert.strictEqual(concLive[0].id, liveConcId);

const concFilled = Offline.applyPushedSetNumber(concQueued, { id: concId, setNo: 'CON-26-B2K4' });
assert.strictEqual(concFilled.id, concId);
assert.strictEqual(concFilled.setNo, 'CON-26-B2K4');
assert.ok(!concFilled._offline);

assert.ok(sampletrack.includes('function loadConcreteSets'));
assert.ok(sampletrack.includes('liveListExcludesDrafts(sets)'));
assert.ok(!/if \(!setIdField\.value\.trim\(\)\) \{\s*setIdField\.value = nextConcreteId/.test(sampletrack));

console.log('labtrak-offline-samples.test.js: drafts have no sample number, ids stay, live list stays cloud');
