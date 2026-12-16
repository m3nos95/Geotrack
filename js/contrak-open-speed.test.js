'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { readLabtrakSource } = require('./test-support/labtrak-source');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'psa/psa-app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'psa/index.html'), 'utf8');
const sampletrack = readLabtrakSource();
const borelog = fs.readFileSync(path.join(root, 'deldot-borelog-v6-uscs.html'), 'utf8');

assert.ok(app.includes('CONTRAK_BUILD = "2026.12.09-open"'));
assert.ok(html.includes('psa-app.js?v=20261215-diskio'));
assert.ok(html.includes('psa-manager.js?v=20261209-open'));
assert.ok(html.includes('Professional services agreements'));
assert.ok(html.includes('Reading agreements from LabTrak'));

const appStart = html.indexOf('id="app"');
const toastAt = html.indexOf('id="toast"');
assert.ok(appStart > 0 && toastAt > appStart, 'picker shell must be in #app');
const shell = html.slice(appStart, toastAt);
assert.ok(shell.includes('Professional services agreements'), 'picker heading is in the HTML before scripts');
assert.ok(shell.includes('Reading agreements from LabTrak'), 'first paint is the picker, not a blank page');
assert.ok(!shell.includes('Checking LabTrak sign-in'), 'do not block the picker on a sign-in wait screen');

const xlsxAt = html.indexOf('xlsx.full.min.js');
const pdfjsAt = html.indexOf('pdfjs-dist');
const supabaseAt = html.indexOf('supabase-js');
const appJsAt = html.indexOf('psa-app.js');
assert.ok(appJsAt > 0 && xlsxAt > appJsAt, 'Excel library must not block ConTrak JS');
assert.ok(pdfjsAt > appJsAt, 'PDF.js must not block ConTrak JS');
assert.ok(supabaseAt > appJsAt, 'Supabase JS must not block the picker');
assert.ok(/xlsx\.full\.min\.js" async/.test(html), 'xlsx loads after first paint');
assert.ok(/pdf\.min\.js" async/.test(html), 'pdf.js loads after first paint');
assert.ok(/id="contrak-supabase"[\s\S]*async/.test(html), 'Supabase JS loads after first paint');

assert.ok(!app.includes('<h2 style="margin-top:14px">Loading ConTrak</h2>'),
  'picker/home must not wait behind a full-page Loading ConTrak screen');
assert.ok(app.includes('Reading agreements from LabTrak'));
assert.ok(app.includes('emptyPickerState'));
assert.ok(app.includes('paintContrakPickerFromCloud'));
assert.ok(app.includes('fetchContrakBookRows'));
assert.ok(app.includes('from("st_users")'), 'live LabTrak users still come from Supabase');
assert.ok(app.includes('from("contrak_books")'), 'live books still come from Supabase');
assert.ok(app.includes('from("contrak_access")'), 'grants still come from Supabase');
assert.ok(app.includes('UNREACHABLE'));
assert.ok(app.includes('ConTrak will not use this device'));
assert.ok(!/Saved on this browser only/.test(app), 'must not silently keep local books as the working copy');
assert.ok(!/home-app-contrak/.test(app), 'ConTrak stays a granted app, not LabTrak home');
assert.ok(sampletrack.includes('function openConTrak()'));
assert.ok(sampletrack.includes('contrakTile.hidden = !userCanOpenConTrak(currentUser)'));
assert.ok(sampletrack.includes("window.location.href = 'psa/'"));
assert.strictEqual(borelog.includes('paintContrakPickerFromCloud'), false, 'do not edit BoreLog');
assert.strictEqual(sampletrack.includes('paintContrakPickerFromCloud'), false, 'do not edit LabTrak boot');

const bootWhoStart = app.indexOf('function bootWho()');
const bootWhoEnd = app.indexOf('function switchWho', bootWhoStart);
assert.ok(bootWhoStart > 0 && bootWhoEnd > bootWhoStart, 'bootWho not found');
const bootWho = app.slice(bootWhoStart, bootWhoEnd);
assert.ok(bootWho.includes('emptyPickerState()'), 'open on an empty picker, not seed ledgers');
assert.ok(!bootWho.includes('defaultState()'), 'seed 2216F/2019F must not flash before live books');
assert.ok(bootWho.includes('ui.view = "pick"'));

const boot = app.slice(app.lastIndexOf('who.signedOut = true;'));
assert.ok(boot.includes('bootWho();'));
const bootRenderAt = boot.indexOf('render();');
const bootWaitAt = boot.indexOf('waitForSupabase()');
const bootPullAt = boot.indexOf('pullCloud();');
assert.ok(bootRenderAt >= 0 && bootWaitAt > bootRenderAt, 'picker paints before waiting on the Supabase library');
assert.ok(bootPullAt > bootWaitAt, 'live pull starts after the picker');
assert.ok(!boot.includes('confirmedLabTrakUser'), 'do not wait on getUser before the picker');
assert.ok(!boot.includes('Checking LabTrak sign-in'));
assert.ok(app.includes('function waitForSupabase()'));
assert.ok(app.includes('function ready()') || app.includes('window.supabase.createClient'));
assert.ok(app.includes('n > 800'), 'do not treat a slow Supabase CDN as a missing database');
assert.ok(!/if \(!window\.supabase[\s\S]{0,80}who\.client = null/.test(app),
  'missing Supabase library must not stick the client at null');

const paintStart = app.indexOf('function paintContrakPickerFromCloud');
const paintEnd = app.indexOf('function pullCloudNow');
assert.ok(paintStart > 0 && paintEnd > paintStart, 'paintContrakPickerFromCloud not found');
const paint = app.slice(paintStart, paintEnd);
assert.ok(paint.includes('fetchContrakAccessRows(client)'));
assert.ok(paint.includes('fetchContrakBookRows(client, who.me && who.me.id)'),
  'first cards use this person\'s book, not every ledger');
assert.ok(paint.includes('Promise.all([accessP, myBookP])'), 'access and the viewing book load together');
assert.ok(paint.includes('pullLabUsersNow(client).then'), 'LabTrak users refresh in the background');
assert.ok(!/return pullLabUsersNow/.test(paint), 'st_users must not block the picker');
assert.ok(!paint.includes('pushLeftover'), 'leftover uploads must not block first paint');
const paintRenderAt = paint.indexOf('if (!typingInApp()) render();');
const paintFinishAt = paint.indexOf('return finishContrakCloudSync');
assert.ok(paintRenderAt >= 0 && paintFinishAt > paintRenderAt,
  'picker renders before leftover / full-book sync');

const finishStart = app.indexOf('function finishContrakCloudSync');
const finishEnd = paintStart;
assert.ok(finishStart > 0 && finishEnd > finishStart, 'finishContrakCloudSync not found');
const finish = app.slice(finishStart, finishEnd);
assert.ok(finish.includes('pushLeftoverContrakAccess'));
assert.ok(finish.includes('pushLeftoverContrakBooks'));
assert.ok(finish.includes('fetchContrakBookRows(client, null)'), 'the rest of the books still load from Supabase');
assert.ok(finish.includes('buildContrakWorkingBooks'));
assert.ok(finish.includes('applyWorkingBooks'));

const fetchStart = app.indexOf('function fetchContrakBookRows');
const fetchEnd = app.indexOf('function cloudIdSet');
assert.ok(fetchStart > 0 && fetchEnd > fetchStart, 'fetchContrakBookRows not found');
const fetchFn = app.slice(fetchStart, fetchEnd);
assert.ok(fetchFn.includes('.eq("user_id", onlyUserId)'), 'viewing book is a single-row read');
assert.ok(fetchFn.includes('fetchAllContrakRows'), 'full office list still pages past a 30-row cap');

console.log('contrak-open-speed.test.js: picker/home before leftover, users, and full ledger');
