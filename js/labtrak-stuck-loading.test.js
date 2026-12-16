'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { readLabtrakSource, EXPECTED_APP_BUILD, EXPECTED_BORELOG_BUILD } = require('./test-support/labtrak-source');

const root = path.join(__dirname, '..');
const sampletrack = readLabtrakSource();
const borelog = fs.readFileSync(path.join(root, 'deldot-borelog-v6-uscs.html'), 'utf8');

assert.ok(sampletrack.includes(`APP_BUILD = '${EXPECTED_APP_BUILD}'`));
assert.ok(sampletrack.includes(`BORELOG_BUILD = '${EXPECTED_BORELOG_BUILD}'`), 'do not regress BoreLog cache bust');
assert.strictEqual(borelog.includes('kickoffLabtrakLiveLists'), false, 'do not edit BoreLog');
assert.strictEqual(borelog.includes('finishSamplesList'), false, 'do not edit BoreLog');
assert.ok(!sampletrack.includes('cursor/photograph-camera-or-file'));

const connectStart = sampletrack.indexOf('async function connectSupabase');
// Step 9: offlineLoadCached moved to js/core/sync.js; scrollActiveViewTop now follows the connect code.
const connectEnd = sampletrack.indexOf('function scrollActiveViewTop', connectStart);
assert.ok(connectStart > 0 && connectEnd > connectStart, 'connectSupabase not found');
const connect = sampletrack.slice(connectStart, connectEnd);
const onlineTry = connect.indexOf('setSyncInProgress(true)');
assert.ok(onlineTry > 0, 'online connect path not found');
const online = connect.slice(onlineTry);

const authAt = online.indexOf('await finishLabtrakHomeAuth()');
assert.ok(authAt > 0, 'connect must finish home auth before live lists');
const kickAt = online.indexOf('kickoffLabtrakLiveLists()');
assert.ok(kickAt > authAt, 'home / queue lists must start right after auth');
const bgAt = online.indexOf('runPostAuthBackgroundSync()');
assert.ok(bgAt > kickAt, 'leftover / BoreLog must not run before live lists');
assert.ok(!/await loadSamples\(/.test(online), 'connect must not wait on samples extras');
assert.ok(!/await loadProjects\(/.test(online), 'connect must not wait on projects before paint');
assert.ok(!/await pullAndMergeBorelogCloud/.test(online), 'BoreLog IndexedDB must not block tiles');
assert.ok(!/await pushLeftoverLabtrakLocalRows/.test(online), 'leftover uploads must not block tiles');
assert.ok(!/await pullAndMergeConcreteSets/.test(online), 'concrete leftover must not block tiles');

const kickStart = sampletrack.indexOf('function kickoffLabtrakLiveLists');
const kickEnd = sampletrack.indexOf('function runPostAuthBackgroundSync');
assert.ok(kickStart > 0 && kickEnd > kickStart, 'kickoffLabtrakLiveLists not found');
const kick = sampletrack.slice(kickStart, kickEnd);
assert.ok(kick.includes('loadSamples()'));
assert.ok(kick.includes('loadProjects()'));
assert.ok(kick.includes('loadDensityRecords()'));
assert.ok(kick.includes('startLabtrakSampleLive()'));
assert.ok(!kick.includes('pullAndMergeBorelogCloud'));
assert.ok(!kick.includes('pushLeftoverLabtrakLocalRows'));

const bgStart = sampletrack.indexOf('function runPostAuthBackgroundSync');
const bgEnd = sampletrack.indexOf('function runBackgroundSync');
assert.ok(bgStart > 0 && bgEnd > bgStart, 'runPostAuthBackgroundSync not found');
const bg = sampletrack.slice(bgStart, bgEnd);
assert.ok(bg.includes('pushLeftoverLabtrakLocalRows'));
assert.ok(bg.includes('pullAndMergeBorelogCloud'));
assert.ok(!bg.includes('loadSamples()'), 'background leftover must not re-gate the sample list');

const ensureStart = sampletrack.indexOf('async function ensureSamplesLoaded');
// Step 8: isSoilLabSample moved to js/modules/soil-lab.js; in samples.js the data-maintenance block follows.
const ensureEnd = sampletrack.indexOf('let _dmOrphanCache', ensureStart);
assert.ok(ensureStart > 0 && ensureEnd > ensureStart, 'ensureSamplesLoaded not found');
const ensure = sampletrack.slice(ensureStart, ensureEnd);
assert.ok(ensure.includes('return _samplesListPromise'), 'Soil Lab queue must not wait on extras');
assert.ok(!/if \(_samplesLoadPromise\) return _samplesLoadPromise/.test(ensure),
  'do not wait on extras for hub / queue paint');
assert.ok(ensure.includes("setLabtrakSourceUnreachable('The lab database is not configured.')"));

const implStart = sampletrack.indexOf('async function _loadSamplesImpl');
const implEnd = sampletrack.indexOf('async function unarchiveSample', implStart); // step 8: next function in js/modules/samples.js
assert.ok(implStart > 0 && implEnd > implStart, '_loadSamplesImpl not found');
const impl = sampletrack.slice(implStart, implEnd);
assert.ok(impl.includes('finishSamplesList()'));
assert.ok(impl.includes('await extrasPromise'));
const firstListAt = impl.indexOf('finishSamplesList()');
const extrasAwaitAt = impl.indexOf('await extrasPromise');
assert.ok(firstListAt > 0 && firstListAt < extrasAwaitAt, 'queue / home must finish before extras');
assert.ok(impl.includes('setLabtrakSourceUnreachable'));
assert.ok(impl.includes('allSamples = []'));
assert.ok(!impl.includes('offlineLoadCached'));

const dashStart = sampletrack.indexOf('function renderDashboard()');
const dashEnd = sampletrack.indexOf('function _getCalNotes');
assert.ok(dashStart > 0 && dashEnd > dashStart, 'renderDashboard not found');
const dash = sampletrack.slice(dashStart, dashEnd);
assert.ok(!dash.includes('loadDensityRecords'), 'home paint must not start a new field-test pull');

assert.ok(sampletrack.includes('setLabtrakSourceUnreachable'));
assert.ok(sampletrack.includes('LabTrak will not use this device'));
assert.ok(sampletrack.includes("labelEl.textContent = 'UNREACHABLE'"));
assert.ok(!/if \(!allSamples \|\| !allSamples.length\) offlineLoadCached\(\)/.test(sampletrack),
  'must not silently fill samples from this device after a cloud error');

const soillab = sampletrack.slice(
  sampletrack.indexOf('async function loadSoilLab'),
  sampletrack.indexOf('function slSetFilter')
);
assert.ok(soillab.includes('await ensureSamplesLoaded()'));
assert.ok(soillab.includes('slRenderQueue()'));

console.log('labtrak-stuck-loading.test.js: home / queue paint without leftover or extras click');
