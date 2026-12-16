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
assert.strictEqual(borelog.includes('finishLabtrakHomeAuth'), false, 'do not edit BoreLog');

const connectStart = sampletrack.indexOf('async function connectSupabase');
// Step 9: offlineLoadCached moved to js/core/sync.js; scrollActiveViewTop now follows the connect code.
const connectEnd = sampletrack.indexOf('function scrollActiveViewTop', connectStart);
assert.ok(connectStart > 0 && connectEnd > connectStart, 'connectSupabase not found');
const connect = sampletrack.slice(connectStart, connectEnd);
const onlineTry = connect.indexOf('setSyncInProgress(true)');
assert.ok(onlineTry > 0, 'online connect path not found');
const online = connect.slice(onlineTry);

const authAt = online.indexOf('await finishLabtrakHomeAuth()');
assert.ok(authAt > 0, 'connect must finish home auth before data sync');
const kickAt = online.indexOf('kickoffLabtrakLiveLists()');
assert.ok(kickAt > authAt, 'live lists start after welcome / tiles');
const bgAt = online.indexOf('runPostAuthBackgroundSync()');
assert.ok(bgAt > kickAt, 'leftover / BoreLog stay off the welcome path');

const blockers = [
  'pushLeftoverLabtrakLocalRows',
  'pullAndMergeConcreteSets',
  'pullAndMergeBorelogCloud',
  'flushSampleHistoryQueue',
  'loadSamples',
  'loadProjects',
  'loadDensityRecords',
  'pullLabTrakGlossary',
  'umRenderUsers'
];
for (const name of blockers) {
  const at = online.indexOf(name);
  if (at < 0) continue;
  assert.ok(at > authAt, name + ' must not block welcome / module tiles');
}
assert.ok(!/await loadSamples\(/.test(online));
assert.ok(!/await pullAndMergeBorelogCloud/.test(online));

const helperStart = sampletrack.indexOf('async function finishLabtrakHomeAuth');
const helperEnd = sampletrack.indexOf('async function connectSupabase', helperStart);
assert.ok(helperStart > 0 && helperEnd > helperStart, 'finishLabtrakHomeAuth not found');
const helper = sampletrack.slice(helperStart, helperEnd);
assert.ok(helper.includes('completeAuthLogin()') || helper.includes('loginUser('));
assert.ok(helper.includes('markLabtrakBootDone()'));
assert.ok(!helper.includes('loadSamples'));
assert.ok(!helper.includes('pullAndMergeBorelogCloud'));
assert.ok(!helper.includes('pullLabTrakGlossary'));
assert.ok(!helper.includes('pushLeftoverLabtrakLocalRows'));

const loginStart = sampletrack.indexOf('function loginUser(user, silent = false)');
const loginEnd = sampletrack.indexOf('function applyRoleUI', loginStart);
assert.ok(loginStart > 0 && loginEnd > loginStart, 'loginUser not found');
const login = sampletrack.slice(loginStart, loginEnd);
assert.ok(login.includes('showToast(`Welcome, ${user.name} ✓`'), 'welcome toast stays in loginUser');
assert.ok(login.includes('pullGeoTrakAccess()'), 'GeoTrak grants refresh on login');
assert.ok(login.includes('await loadContrakAccess()'), 'ConTrak access loads from Supabase before tiles');
const loadAt = login.indexOf('loadContrakAccess()');
const applyAt = login.indexOf('applyRoleUI(user.role)');
assert.ok(loadAt >= 0 && applyAt > loadAt, 'ConTrak access must load before home tiles render');
assert.ok(login.includes('Promise.all(grantPulls)'), 'GeoTrak grants must not delay the welcome toast');
assert.ok(!/await pullGeoTrakAccess/.test(login));
assert.ok(!/await pullContrakAccess/.test(login));

assert.ok(sampletrack.includes('applyRoleUI(user.role)'));
assert.ok(sampletrack.includes('contrakTile.hidden = !userCanOpenConTrak(currentUser)'));
assert.ok(sampletrack.includes('geotrakTile.hidden = !userCanOpenGeoTrak(currentUser)'));

assert.ok(sampletrack.includes('setLabtrakSourceUnreachable'));
assert.ok(sampletrack.includes('LabTrak will not use this device'));
assert.ok(sampletrack.includes("labelEl.textContent = 'UNREACHABLE'"));
assert.ok(!/if \(!allSamples \|\| !allSamples.length\) offlineLoadCached\(\)/.test(sampletrack),
  'must not silently fill samples from this device after a cloud error');
assert.ok(sampletrack.includes('labtrakQueueSampleCreate'));
assert.ok(sampletrack.includes('queueConcreteDraft'));

console.log('labtrak-login-speed.test.js: welcome + tiles before leftover/glossary/borelog/sample pulls');
