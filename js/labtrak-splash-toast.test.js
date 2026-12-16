'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { readLabtrakSource, EXPECTED_APP_BUILD, EXPECTED_BORELOG_BUILD } = require('./test-support/labtrak-source');

const root = path.join(__dirname, '..');
const sampletrack = readLabtrakSource();
const borelog = fs.readFileSync(path.join(root, 'deldot-borelog-v6-uscs.html'), 'utf8');

assert.ok(sampletrack.includes(`APP_BUILD = '${EXPECTED_APP_BUILD}'`));
assert.ok(sampletrack.includes(`BORELOG_BUILD = '${EXPECTED_BORELOG_BUILD}'`), 'do not regress BoreLog cache bust');
assert.strictEqual(borelog.includes('labtrakUserIsSignedIn'), false, 'do not edit BoreLog');
assert.strictEqual(borelog.includes('isLabtrakPreAuthSourceMessage'), false, 'do not edit BoreLog');

const helperStart = sampletrack.indexOf('function labtrakUserIsSignedIn');
const helperEnd = sampletrack.indexOf('function samplesReadAllowed');
assert.ok(helperStart > 0 && helperEnd > helperStart, 'signed-in helpers not found');

const ctx = { currentUser: null, overlayOpen: false };
vm.createContext(ctx);
vm.runInContext(
  'function signInOverlayOpen() { return overlayOpen; }\n' +
  sampletrack.slice(helperStart, helperEnd) +
  '\nthis.labtrakUserIsSignedIn = labtrakUserIsSignedIn;' +
  '\nthis.isLabtrakPreAuthSourceMessage = isLabtrakPreAuthSourceMessage;',
  ctx
);

ctx.currentUser = null;
ctx.overlayOpen = false;
assert.strictEqual(ctx.labtrakUserIsSignedIn(), false, 'no user is not signed in');
ctx.overlayOpen = true;
assert.strictEqual(ctx.labtrakUserIsSignedIn(), false, 'splash overlay is not signed in');
ctx.currentUser = { name: 'Aaron' };
assert.strictEqual(ctx.labtrakUserIsSignedIn(), false, 'user behind splash is not signed in');
ctx.overlayOpen = false;
assert.strictEqual(ctx.labtrakUserIsSignedIn(), true, 'currentUser with overlay closed is signed in');

assert.ok(ctx.isLabtrakPreAuthSourceMessage('permission denied for table concrete_sets'));
assert.ok(ctx.isLabtrakPreAuthSourceMessage(
  'The lab database could not be read: permission denied for table concrete_sets LabTrak will not use this device\'s saved list.'
));
assert.ok(ctx.isLabtrakPreAuthSourceMessage('The lab database is unreachable. LabTrak will not use this device\'s saved list.'));
assert.ok(!ctx.isLabtrakPreAuthSourceMessage('Welcome, Aaron ✓'));
assert.ok(!ctx.isLabtrakPreAuthSourceMessage('Database connected ✓'));

const unreachableStart = sampletrack.indexOf('function setLabtrakSourceUnreachable');
const unreachableEnd = sampletrack.indexOf('function labtrakSourceIsReady');
assert.ok(unreachableStart > 0 && unreachableEnd > unreachableStart, 'setLabtrakSourceUnreachable not found');
const unreachable = sampletrack.slice(unreachableStart, unreachableEnd);
assert.ok(unreachable.includes('labtrakUserIsSignedIn()'), 'source toast waits for a signed-in user');
assert.ok(!/if \(!signInOverlayOpen\(\) && typeof showToast/.test(unreachable),
  'do not toast only because the overlay class is missing');

const toastStart = sampletrack.indexOf('function showToast(msg, type = \'\')');
// Step 8: the sample history log moved to js/modules/samples.js; syncReportChrome now follows showToast.
const toastEnd = sampletrack.indexOf('function syncReportChrome', toastStart);
assert.ok(toastStart > 0 && toastEnd > toastStart, 'showToast not found');
const toast = sampletrack.slice(toastStart, toastEnd);
assert.ok(toast.includes('isLabtrakPreAuthSourceMessage(msg)'), 'showToast hides splash source errors');
assert.ok(toast.includes('labtrakUserIsSignedIn()'));

const toasts = [];
const toastCtx = {
  currentUser: null,
  overlayOpen: true,
  document: {
    getElementById() {
      return {
        textContent: '',
        className: '',
        classList: { add() { toasts.push('shown'); }, remove() {} }
      };
    }
  },
  setTimeout() {}
};
vm.createContext(toastCtx);
vm.runInContext(
  'function signInOverlayOpen() { return overlayOpen; }\n' +
  sampletrack.slice(helperStart, helperEnd) +
  sampletrack.slice(toastStart, toastEnd) +
  '\nthis.showToast = showToast;',
  toastCtx
);
toastCtx.showToast('permission denied for table concrete_sets', 'error');
assert.strictEqual(toasts.length, 0, 'splash does not show concrete_sets permission toast');
toastCtx.showToast('The lab database could not be read: x LabTrak will not use this device\'s saved list.', 'error');
assert.strictEqual(toasts.length, 0, 'splash does not show saved-list toast');
toastCtx.currentUser = { name: 'Aaron' };
toastCtx.overlayOpen = false;
toastCtx.showToast('permission denied for table concrete_sets', 'error');
assert.strictEqual(toasts.length, 1, 'signed-in user still sees a real permission toast');

const kickStart = sampletrack.indexOf('function kickoffLabtrakLiveLists');
const kickEnd = sampletrack.indexOf('function runPostAuthBackgroundSync');
assert.ok(kickStart > 0 && kickEnd > kickStart, 'kickoffLabtrakLiveLists not found');
const kick = sampletrack.slice(kickStart, kickEnd);
assert.ok(kick.includes('labtrakUserIsSignedIn()'), 'live lists wait for sign-in');

const bgStart = sampletrack.indexOf('function runPostAuthBackgroundSync');
const bgEnd = sampletrack.indexOf('function runBackgroundSync');
assert.ok(bgStart > 0 && bgEnd > bgStart, 'runPostAuthBackgroundSync not found');
const bg = sampletrack.slice(bgStart, bgEnd);
assert.ok(bg.includes('labtrakUserIsSignedIn()'), 'concrete leftover pull waits for sign-in');
assert.ok(bg.includes('pullAndMergeConcreteSets()'));

const loginStart = sampletrack.indexOf('function loginUser(user, silent = false)');
const loginEnd = sampletrack.indexOf('function applyRoleUI', loginStart);
assert.ok(loginStart > 0 && loginEnd > loginStart, 'loginUser not found');
const login = sampletrack.slice(loginStart, loginEnd);
assert.ok(login.includes('runPostAuthBackgroundSync()') || login.includes('pullAndMergeConcreteSets()'), 'after login, concrete leftover still runs');
assert.ok(login.includes('kickoffLabtrakLiveLists()'));

const authPanelStart = sampletrack.indexOf('function showAuthSignInPanel');
const authPanel = sampletrack.slice(authPanelStart, sampletrack.indexOf('async function requestPasswordReset'));
assert.ok(authPanel.includes("classList.add('open')"), 'sign-in panel opens the splash overlay');

console.log('labtrak-splash-toast.test.js: splash hides concrete_sets / saved-list toasts; post-login still shows them');
