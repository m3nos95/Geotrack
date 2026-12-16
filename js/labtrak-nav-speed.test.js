'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { readLabtrakSource, readLabtrakCss, EXPECTED_APP_BUILD, EXPECTED_BORELOG_BUILD } = require('./test-support/labtrak-source');

const root = path.join(__dirname, '..');
const sampletrack = readLabtrakSource();
const html = fs.readFileSync(path.join(root, 'deldot-sampletrack.html'), 'utf8');
const css = readLabtrakCss();
const borelog = fs.readFileSync(path.join(root, 'deldot-borelog-v6-uscs.html'), 'utf8');
const fc = fs.readFileSync(path.join(root, 'js/modules/field-control.js'), 'utf8');

assert.ok(sampletrack.includes(`APP_BUILD = '${EXPECTED_APP_BUILD}'`));
assert.ok(sampletrack.includes(`BORELOG_BUILD = '${EXPECTED_BORELOG_BUILD}'`), 'do not regress BoreLog cache bust');
assert.strictEqual(borelog.includes('navDismissStaleSignInOverlay'), false, 'do not edit BoreLog');
assert.strictEqual(borelog.includes('_samplesCloudAt'), false, 'do not edit BoreLog');
assert.ok(!sampletrack.includes('cursor/photograph-camera-or-file'));

const switchStart = sampletrack.indexOf('function switchView(name, opts)');
const switchEnd = sampletrack.indexOf('function getTourSteps');
assert.ok(switchStart > 0 && switchEnd > switchStart, 'switchView not found');
const sw = sampletrack.slice(switchStart, switchEnd);
assert.ok(sw.includes('const restoring = !!opts.skipHistory'), 'Back must mark restoring');
assert.ok(sw.includes('paintAllSamples()'), 'All Samples paints from memory before a refetch');
assert.ok(sw.includes('renderProjectCards(allProjects)'), 'Projects paints from memory on Back');
assert.ok(sw.includes('slRenderQueue()'), 'Soil Lab paints the queue before waiting');
assert.ok(/if \(name === 'home'\)[\s\S]*refreshApprovalBadge\(\)/.test(sw), 'home Back does not wait 500ms to paint');
assert.ok(!sw.includes('setTimeout(refreshApprovalBadge, 500)'), 'home Back must not stall on the approval badge timer');
assert.ok(sw.includes("_renderDashCal()"), 'calendar paints before waiting on samples');
assert.ok(!/if \(name === 'calendar'\) \{\s*void \(async \(\) => \{\s*try \{ await ensureSamplesLoaded/.test(sw),
  'calendar must not wait on samples before the first paint');

const loadStart = sampletrack.indexOf('async function loadSamples(force)');
const loadEnd = sampletrack.indexOf('function paintAllSamplesViews');
assert.ok(loadStart > 0 && loadEnd > loadStart, 'loadSamples not found');
const loadFn = sampletrack.slice(loadStart, loadEnd);
assert.ok(loadFn.includes('_samplesCloudComplete'), 'revisiting a list must reuse the in-memory samples');
assert.ok(loadFn.includes('4000'), 'sample list reuse has a short freshness window');

const projStart = sampletrack.indexOf('async function loadProjects(force)');
const projEnd = sampletrack.indexOf('async function _loadProjectsImpl');
assert.ok(projStart > 0 && projEnd > projStart, 'loadProjects not found');
const projFn = sampletrack.slice(projStart, sampletrack.indexOf('async function renderProjectCards'));
assert.ok(!projFn.includes('pushLeftoverProjects()'), 'opening Projects must not wait on leftover uploads');
assert.ok(projFn.includes('_projectsCloudComplete'), 'Projects reuse the in-memory list on Back');

const cardsStart = sampletrack.indexOf('async function renderProjectCards');
const cardsEnd = sampletrack.indexOf('async function filterByProject');
assert.ok(cardsStart > 0 && cardsEnd > cardsStart);
const cards = sampletrack.slice(cardsStart, cardsEnd);
assert.ok(cards.includes('allSamples'), 'project counts use the in-memory sample list');

const paintStart = sampletrack.indexOf('function paintAllSamplesViews');
const paintFn = sampletrack.slice(paintStart, sampletrack.indexOf('async function _loadSamplesImpl'));
assert.ok(!paintFn.includes("getActiveViewName() === 'home'"), 'paintAllSamplesViews must not duplicate Home KPI paint');
assert.ok(paintFn.includes('refreshSampleDependentViews()'), 'dependent views still refresh after a sample paint');
const depStart = sampletrack.indexOf('function refreshSampleDependentViews');
const depFn = sampletrack.slice(depStart, sampletrack.indexOf('function scheduleLabtrakSampleLive'));
assert.ok(depFn.includes("name === 'home'"), 'Home KPIs still refresh from refreshSampleDependentViews');

const navStart = sampletrack.indexOf('function navDismissStaleSignInOverlay');
const navEnd = sampletrack.indexOf('function navPushCurrent');
assert.ok(navStart > 0 && navEnd > navStart, 'stale splash helper not found');
const nav = sampletrack.slice(navStart, navEnd);
assert.ok(nav.includes("classList.remove('open')"), 'leftover splash class is cleared');
assert.ok(nav.includes("id === 'userOverlay' && currentUser"), 'signed-in leftover splash must not steal Back');
assert.ok(sampletrack.includes('navDismissStaleSignInOverlay()'));

const goStart = sampletrack.indexOf('async function navGoBack');
const goFn = sampletrack.slice(goStart, sampletrack.indexOf('const VIEW_LABELS'));
assert.ok(goFn.includes('navDismissStaleSignInOverlay()'), 'Back clears leftover splash before history');

const boot = html.slice(html.indexOf('window._scriptsReady'), html.indexOf('End offline-safe script loader'));
assert.ok(css.includes('body:has(#userOverlay.open) #labtrakSourceBanner'), 'source banner must not cover Sign In');
assert.ok(css.includes('body:has(#userOverlay.open) #toast'), 'saved-list toast must not cover Sign In');

assert.ok(boot.includes('_markSupabaseCdn'), 'connect starts when Supabase is ready');
assert.ok(boot.includes('_supabaseCdnReady'), 'supabase CDN ready flag exists');
assert.ok(boot.includes('_markSupabaseCdn(); _scriptLoaded();'), 'supabase onload fires cdnReady without waiting for PDF libs');
assert.ok(boot.indexOf('_markSupabaseCdn(); _scriptLoaded();') < boot.indexOf('html2pdf.bundle.min.js'),
  'html2pdf must not gate sign-in');

const initStart = sampletrack.indexOf('window.addEventListener(\'DOMContentLoaded\'');
const initEnd = sampletrack.indexOf('LEAFLET MAP');
const init = sampletrack.slice(initStart, initEnd);
assert.ok(init.includes('_supabaseCdnReady') || init.includes("typeof supabase !== 'undefined'"),
  'boot must not wait for a missed cdnReady');
assert.ok(!init.includes('setTimeout(refreshSessionActionsUI, 3000)'),
  'drop leftover 3s session-UI timer');

const connectStart = sampletrack.indexOf('async function connectSupabase');
// Step 9: offlineLoadCached moved to js/core/sync.js; scrollActiveViewTop now follows the connect code.
const connectEnd = sampletrack.indexOf('function scrollActiveViewTop', connectStart);
const connect = sampletrack.slice(connectStart, connectEnd);
const online = connect.slice(connect.indexOf('setSyncInProgress(true)'));
const authAt = online.indexOf('await finishLabtrakHomeAuth()');
assert.ok(authAt > 0);
assert.ok(online.indexOf('loadMixDesigns') > authAt, 'mix designs wait for sign-in');
assert.ok(online.indexOf('umRenderUsers') > authAt, 'people list waits for sign-in');
assert.ok(online.includes("labtrakUserIsSignedIn()"), 'connect leftover waits for a real user');
assert.ok(connect.includes("currentView === 'home'"), 'splash finally must not rebuild Home');

const loginStart = sampletrack.indexOf('function loginUser(user, silent = false)');
const login = sampletrack.slice(loginStart, sampletrack.indexOf('function applyRoleUI', loginStart));
assert.ok(login.includes('runPostAuthBackgroundSync()'), 'login leftover shares one background path');
assert.ok(!login.includes('setTimeout(refreshApprovalBadge, 800)'), 'login must not queue leftover badge timers');
assert.ok(!login.includes('setTimeout(refreshApprovalBadge, 2500)'));

assert.ok(fc.includes('loadAllFieldTestsFromCloud()'), 'Field Control revisit must not force a field-test pull');
assert.ok(!fc.includes('loadAllFieldTestsFromCloud(true)'), 'do not bypass the field-test freshness window on Back');
assert.ok(fc.includes('_fcOpenSessionsAt'), 'open-session list has a short reuse window');

const mapStart = sampletrack.indexOf('function initMapTrakView');
const mapFn = sampletrack.slice(mapStart, sampletrack.indexOf('function maptrakClearMarkers'));
assert.ok(mapFn.includes('15000'), 'MapTrak Back reuses the last plot instead of refetching');

const phoneStart = sampletrack.indexOf('let _phoneSetupObs');
assert.ok(phoneStart > 0, 'phone settings observer is reused, not stacked');

console.log('labtrak-nav-speed.test.js: Back paints from memory; splash leftover does not steal Back; boot does not wait on PDF libs');
