#!/usr/bin/env node
// Lazy modules (js/core/lazy.js) from a cold start:
//  1. boot: lazy modules are not loaded, their stubs are installed;
//  2. every screen opens through switchView (R-18 waits for its module), every rail button works,
//     and one representative inline-handler button per screen is clicked: no uncaught errors and
//     no "is not defined";
//  3. inline handler names (page + js/core + js/modules + lazy files) resolve: before any lazy load
//     only names defined inside a lazy module may be missing, after R-18 opens its names resolve,
//     and after all modules load every name resolves;
//  4. deep links: ?sample= / ?equip= / ?ticket= page loads, sample/ticket scan text, the equipment
//     QR stub (loads R-18), the supplier portal (loads supplier) and admin Settings > People
//     (loads people);
//  5. offline first open: after one online visit, origin fetches fail and a never-opened R-18
//     screen still opens from the service-worker precache.
// Run: node tests/smoke/lazy-screens-smoke.mjs   (SKIPs with exit 0 when Chrome is missing)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage } from './cdp-page.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.env.LABTRAK_ROOT || path.join(here, '..', '..'));
const cfg = JSON.parse(fs.readFileSync(path.join(here, 'labtrak-smoke.config.json'), 'utf8'));
// Known and unrelated: the Chrome extension noise labtrak-smoke also sees, and App Sources calling
// db.from() with no database in hermetic mode (same error on main before lazy loading).
const allow = [/\[InjectContentScripts\]/, /Cannot read properties of null \(reading 'from'\)\s+at srcLoad /]
  .concat((cfg.allowConsoleErrors || []).map(s => new RegExp(s)));
const lazySrc = fs.readFileSync(path.join(root, 'js/core/lazy.js'), 'utf8');
const MODULES = Function('return ' + lazySrc.match(/const LT_LAZY_MODULES = (\{[\s\S]*?\n\});/)[1])();
const lazyFiles = Object.values(MODULES).flat();
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const J = JSON.stringify;

// Inline handler names, like the 676-handler resolution check.
const sources = [read('deldot-sampletrack.html')]
  .concat(...['js/core', 'js/modules'].map(d => fs.readdirSync(path.join(root, d)).filter(f => f.endsWith('.js')).map(f => read(d + '/' + f))))
  .concat(lazyFiles.filter(f => !/^js\/(core|modules)\//.test(f)).map(read));
const HANDLER = /\bon[a-z]+=\\?["']\s*(?:return\s+|void\s+|await\s+|if\s*\([^)]*\)\s*)?([A-Za-z_$][\w$]*)\s*\(/g;
const handlerNames = new Set();
const KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'return', 'typeof', 'function', 'new', 'await', 'void']);
for (const t of sources) for (const m of t.matchAll(HANDLER)) if (!KEYWORDS.has(m[1])) handlerNames.add(m[1]);
const handlers = [...handlerNames].sort();
// Names a lazy module defines (window.X = ..., or root.X = ... in the UMD files).
const lazyDefines = {};
for (const [mod, files] of Object.entries(MODULES)) {
  lazyDefines[mod] = new Set();
  for (const f of files) {
    const t = read(f);
    const re = /^\s*(?:'use strict';\s*)?\(function \(root\b/m.test(t) ? /\b(?:window|root)\.([A-Za-z_$][\w$]*)\s*=(?!=)/g : /\bwindow\.([A-Za-z_$][\w$]*)\s*=(?!=)/g;
    for (const m of t.matchAll(re)) lazyDefines[mod].add(m[1]);
  }
}
const allLazyDefines = new Set(Object.values(lazyDefines).flatMap(s => [...s]));

const preScript = "(() => { const F = new Date('2026-12-16T12:00:00-05:00').getTime(); const D = Date; class FD extends D { constructor(...a) { if (a.length) super(...a); else super(F); } static now() { return F; } } FD.UTC = D.UTC; FD.parse = D.parse; window.Date = FD; })();";
const FIXTURE = [
  '(() => {',
  "  document.querySelectorAll('#userOverlay,#setupOverlay,#labtrakSourceBanner,#offlineBanner').forEach(el => { el.classList.remove('open'); el.style.display = 'none'; });",
  "  const app = document.getElementById('app'); if (app) app.style.display = 'grid';",
  "  currentUser = { id: 'u1', name: 'Aaron W', role: 'admin', can_approve_reports: true };",
  "  _labtrakSourceState = 'ok'; _samplesCloudComplete = true; _samplesCloudAt = Date.now();",
  "  const mk = (i, o) => Object.assign({ id: 's' + i, test_no: 'S26-' + (100 + i), contract: 'T201904', location: 'Sta ' + (10 + i) + '+00', material_type: 'Borrow Type A', sampled_by: 'Tech', date_sampled: '2026-12-1' + (i % 6), created_at: '2026-12-1' + (i % 6) + 'T10:00:00Z', status: 'pending', test_category: 'soil', sample_type: 'soil' }, o);",
  "  allSamples = [mk(1, {}), mk(2, { status: 'in_progress' }), mk(3, { status: 'complete' }), mk(4, { test_category: 'aggregate', sample_type: 'aggregate' })];",
  "  if (typeof applyRoleUI === 'function') applyRoleUI('admin');",
  '  return allSamples.length;',
  '})()',
].join('\n');
const CLOSE = "(() => { document.querySelectorAll('.modal.open,.modal-overlay.open,.overlay.open,.sheet.open,[role=dialog].open').forEach(e => e.classList.remove('open')); const r = document.getElementById('r18-modal-root'); if (r) r.innerHTML = ''; document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); if (typeof hideSetup === 'function') { try { hideSetup(); } catch (e) {} } return 1; })()";
// Clicks the first visible, non-destructive inline-handler control inside a screen.
const CLICK_ONE = (sel) => [
  '(() => {',
  '  const host = document.querySelector(' + J(sel) + ');',
  "  if (!host) return 'no host';",
  '  const bad = /(delete|remove|archive|logout|signout|sign_out|reset|wipe|clear|approve|reject|submit|save|upload|sync|print|export|download|import|revoke|scan|camera|scanner|close|cancel|hide|confirm|location\\.|window\\.open|reload|purge|drop)/i;',
  "  const els = [...host.querySelectorAll('[onclick]')].filter(e => e.offsetParent !== null && !e.disabled && !bad.test(e.getAttribute('onclick')));",
  "  const el = els.find(e => /tab|filter|toggle|open|show|set|view|switch|sort|go/i.test(e.getAttribute('onclick'))) || els[0];",
  "  if (!el) return 'none';",
  "  const h = el.getAttribute('onclick').slice(0, 80);",
  '  el.click();',
  '  return h;',
  '})()',
].join('\n');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const failures = [];
const report = {};
const notAllowed = (errs) => errs.filter(e => !allow.some(r => r.test(e)));
const waitView = (name) => '(async () => { switchView(' + J(name) + '); for (let i = 0; i < 100 && currentView !== ' + J(name) + ' && !PLANNED_MODULES[' + J(name) + ']; i++) await new Promise(r => setTimeout(r, 50)); await new Promise(r => setTimeout(r, 500)); return currentView; })()';

// Main cold-start run
const run = await withLabtrakPage(root, async ({ evaluate, errors, missing404 }) => {
  const res = {};
  res.boot = JSON.parse(await evaluate('JSON.stringify({ build: APP_BUILD, loaded: Object.keys(LT_LAZY_MODULES).filter(ltModuleLoaded), tags: [...document.scripts].map(s => s.getAttribute("src") || "").filter(s => ' + J(lazyFiles) + '.some(f => s.startsWith(f))), stubs: Object.values(LT_LAZY_STUBS).flat().filter(n => !(window[n] && window[n].__ltLazyStub)), r18: typeof window.R18ChecklistUI, people: typeof window.LabTrakPeopleDirectory, supplier: typeof window.LabTrakSupplierPortal })'));
  const unresolved = async () => JSON.parse(await evaluate('JSON.stringify(' + J(handlers) + '.filter(n => { try { return typeof (0, eval)(n) !== "function"; } catch (e) { return true; } }))'));
  res.handlersAtBoot = await unresolved();
  res.fixture = await evaluate(FIXTURE);
  const views = await evaluate('[...document.querySelectorAll("[id$=\'-view\']")].map(e => e.id.slice(0, -5))');
  res.views = {};
  for (const v of views) {
    const before = errors.length;
    let state;
    try { state = await evaluate(waitView(v)); } catch (e) { state = 'EVAL ' + e.message; }
    const clicked = await evaluate(CLICK_ONE('#' + v + '-view')).catch(e => 'EVAL ' + e.message);
    await sleep(500);
    await evaluate(CLOSE).catch(() => {});
    res.views[v] = { currentView: state, clicked, errors: notAllowed(errors.slice(before)) };
    if (v === 'r18') res.handlersAfterR18 = await unresolved();
  }
  // Rail / hub buttons outside the screens.
  const before = errors.length;
  res.rail = await evaluate('(async () => { const out = []; const els = [...document.querySelectorAll("[onclick^=\'switchView(\']")].filter(e => e.offsetParent !== null && !e.closest("[id$=\'-view\']")); for (const e of els) { e.click(); await new Promise(r => setTimeout(r, 250)); out.push(e.getAttribute("onclick").slice(0, 40) + " -> " + currentView); } return out; })()');
  res.railErrors = notAllowed(errors.slice(before));
  // Deep links in-page.
  const d0 = errors.length;
  res.deep = {};
  res.deep.sampleScan = await evaluate("(async () => { switchView('home'); if (typeof ltHandleScanText !== 'function') return 'no ltHandleScanText'; return String(await ltHandleScanText(location.origin + '/deldot-sampletrack.html?sample=s3')); })()").catch(e => 'EVAL ' + e.message);
  await evaluate(CLOSE).catch(() => {});
  res.deep.ticketScan = await evaluate("(async () => { if (typeof ltHandleScanText !== 'function') return 'no ltHandleScanText'; return String(await ltHandleScanText(location.origin + '/deldot-sampletrack.html?ticket=0123456789abcdef0123456789abcdef')); })()").catch(e => 'EVAL ' + e.message);
  await evaluate(CLOSE).catch(() => {});
  res.deep.equipStub = await evaluate("(async () => { switchView('home'); try { await window.r18_openEquipmentFromLink('E-404'); } catch (e) { return 'THROW ' + e.message; } return { r18: ltModuleLoaded('r18'), real: !window.r18_openEquipmentFromLink.__ltLazyStub }; })()").catch(e => 'EVAL ' + e.message);
  await evaluate(CLOSE).catch(() => {});
  res.deep.settingsPeople = await evaluate("(async () => { switchView('home'); showSetup(); openSettingsGroup('people'); for (let i = 0; i < 60 && !ltModuleLoaded('people'); i++) await new Promise(r => setTimeout(r, 50)); await new Promise(r => setTimeout(r, 400)); const root = document.getElementById('peopleDirectoryRoot'); return { people: ltModuleLoaded('people'), api: typeof window.LabTrakPeopleDirectory, html: root ? root.innerHTML.length : -1 }; })()").catch(e => 'EVAL ' + e.message);
  await evaluate("(() => { try { closeSettingsGroup(); } catch (e) {} return 1; })()").catch(() => {});
  await evaluate(CLOSE).catch(() => {});
  res.deep.supplierPortal = await evaluate("(async () => { currentUser = { id: 'sup1', name: 'Plant One', role: 'supplier' }; applyRoleUI('supplier'); switchView('concrete'); for (let i = 0; i < 60 && !ltModuleLoaded('supplier'); i++) await new Promise(r => setTimeout(r, 50)); await new Promise(r => setTimeout(r, 400)); const root = document.getElementById('supplierPortalRoot'); const out = { supplier: ltModuleLoaded('supplier'), api: typeof window.LabTrakSupplierPortal, view: currentView, html: root ? root.textContent.trim().slice(0, 60) : null }; currentUser = { id: 'u1', name: 'Aaron W', role: 'admin', can_approve_reports: true }; applyRoleUI('admin'); switchView('home'); return out; })()").catch(e => 'EVAL ' + e.message);
  res.deepErrors = notAllowed(errors.slice(d0));
  await evaluate('Promise.all(Object.keys(LT_LAZY_MODULES).map(ltLoadModule)).then(() => 1)');
  res.handlersAfterAll = await unresolved();
  res.stubsAfterAll = await evaluate('Object.values(LT_LAZY_STUBS).flat().filter(n => typeof window[n] !== "function" || window[n].__ltLazyStub)');
  res.lazyTagsAfter = await evaluate('[...document.scripts].map(s => s.getAttribute("src") || "").filter(s => ' + J(lazyFiles) + '.some(f => s.startsWith(f)))');
  res.missing404 = missing404.slice();
  res.allErrors = notAllowed(errors.slice());
  return res;
}, { preScript, settleMs: Number(process.env.SMOKE_SETTLE_MS || 5000) });
if (run.skipped) { console.log('SKIP lazy-screens-smoke: ' + run.skipped); process.exit(0); }
const v = run.value;
report.main = v;
if (v.boot.loaded.length) failures.push('lazy modules loaded at boot: ' + v.boot.loaded.join(','));
if (v.boot.tags.length) failures.push('lazy files script-tagged at boot: ' + v.boot.tags.join(','));
if (v.boot.stubs.length) failures.push('stubs missing at boot: ' + v.boot.stubs.join(','));
if (v.boot.r18 !== 'undefined' || v.boot.people !== 'undefined' || v.boot.supplier !== 'undefined') failures.push('lazy objects defined at boot');
const badBoot = v.handlersAtBoot.filter(n => !allLazyDefines.has(n));
if (badBoot.length) failures.push('handlers unresolved at boot that no lazy module defines: ' + badBoot.join(','));
const badR18 = (v.handlersAfterR18 || []).filter(n => lazyDefines.r18.has(n));
if (badR18.length) failures.push('r18 handlers unresolved after opening R-18: ' + badR18.join(','));
if (v.handlersAfterAll.length) failures.push('handlers unresolved after all lazy modules: ' + v.handlersAfterAll.join(','));
if (v.stubsAfterAll.length) failures.push('stubs not replaced by real functions: ' + v.stubsAfterAll.join(','));
for (const [name, s] of Object.entries(v.views)) {
  if (s.errors.length) failures.push('view ' + name + ': ' + s.errors.join(' | '));
  if (/EVAL|THROW/.test(String(s.currentView))) failures.push('view ' + name + ' switch failed: ' + s.currentView);
}
if (!v.views.r18 || v.views.r18.currentView !== 'r18') failures.push('R-18 did not open: ' + J(v.views.r18));
if (v.railErrors.length) failures.push('rail: ' + v.railErrors.join(' | '));
if (v.deepErrors.length) failures.push('deep links: ' + v.deepErrors.join(' | '));
if (!v.deep.equipStub || v.deep.equipStub.r18 !== true || v.deep.equipStub.real !== true) failures.push('equipment QR stub: ' + J(v.deep.equipStub));
if (!v.deep.settingsPeople || v.deep.settingsPeople.people !== true || v.deep.settingsPeople.api !== 'object') failures.push('settings people: ' + J(v.deep.settingsPeople));
if (!v.deep.supplierPortal || v.deep.supplierPortal.supplier !== true || v.deep.supplierPortal.view !== 'concrete' || !v.deep.supplierPortal.html) failures.push('supplier portal: ' + J(v.deep.supplierPortal));
if (v.missing404.length) failures.push('local 4xx: ' + v.missing404.join(','));
if (v.allErrors.some(e => /is not defined/.test(e))) failures.push('"is not defined" seen');
const dupTags = v.lazyTagsAfter.filter((s, i, a) => a.indexOf(s) !== i);
if (dupTags.length) failures.push('lazy file injected twice: ' + dupTags.join(','));

// Deep-link page loads
for (const q of ['?sample=s3', '?equip=E-404', '?ticket=0123456789abcdef0123456789abcdef']) {
  const r = await withLabtrakPage(root, async ({ evaluate }) => evaluate('JSON.stringify({ build: typeof APP_BUILD, r18: ltModuleLoaded("r18") })'), { page: 'deldot-sampletrack.html' + q, preScript, settleMs: 4000 });
  const errs = notAllowed(r.errors);
  report['load' + q] = { value: r.value, errors: errs };
  if (errs.length) failures.push('page load ' + q + ': ' + errs.join(' | '));
}

// Offline first open of a never-visited lazy screen
const off = await withLabtrakPage(root, async ({ evaluate, goOffline, reload, errors }) => {
  const ready = await evaluate("(async () => { if (!navigator.serviceWorker) return 'no sw'; await Promise.race([navigator.serviceWorker.ready, new Promise(r => setTimeout(r, 15000))]); if (!navigator.serviceWorker.controller) await Promise.race([new Promise(r => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true })), new Promise(r => setTimeout(r, 5000))]); return !!navigator.serviceWorker.controller; })()");
  const cached = await evaluate('(async () => { const out = []; for (const f of ' + J(lazyFiles) + ') out.push(f + ":" + !!(await caches.match(new URL(f + "?v=" + APP_BUILD, location.href).href))); return out; })()');
  goOffline();
  await reload();
  await sleep(4000);
  const e0 = errors.length;
  await evaluate(FIXTURE);
  const opened = await evaluate("(async () => { performance.clearResourceTimings(); const before = ltModuleLoaded('r18'); switchView('r18'); for (let i = 0; i < 100 && currentView !== 'r18'; i++) await new Promise(r => setTimeout(r, 50)); await new Promise(r => setTimeout(r, 800)); const sw = performance.getEntriesByType('resource').filter(e => e.name.indexOf('js/modules/r18-app.js') >= 0).map(e => e.workerStart > 0); return { before, after: ltModuleLoaded('r18'), view: currentView, viaSW: sw, ui: typeof window.R18ChecklistUI }; })()");
  return { ready, cached, opened, errors: errors.slice(e0) };
}, { preScript, settleMs: 5000 });
const o = off.value || {};
report.offline = Object.assign({}, o, { errors: notAllowed(o.errors || []) });
if (o.ready !== true) failures.push('service worker not controlling: ' + o.ready);
if ((o.cached || []).some(s => s.endsWith(':false'))) failures.push('lazy files not precached: ' + o.cached.filter(s => s.endsWith(':false')).join(','));
if (!o.opened || o.opened.before !== false || o.opened.after !== true || o.opened.view !== 'r18' || o.opened.ui !== 'object') failures.push('offline R-18 open: ' + J(o.opened));
if (!o.opened || !o.opened.viaSW || !o.opened.viaSW.length || !o.opened.viaSW.every(Boolean)) failures.push('offline r18-app.js not served by the service worker: ' + J(o.opened && o.opened.viaSW));
if (report.offline.errors.length) failures.push('offline: ' + report.offline.errors.join(' | '));

if (process.env.LAZY_SMOKE_JSON) fs.writeFileSync(process.env.LAZY_SMOKE_JSON, JSON.stringify(report, null, 1));
const viewCount = Object.keys(v.views).length;
const clicked = Object.values(v.views).filter(s => s.clicked && !/^(none|no host|EVAL)/.test(s.clicked)).length;
console.log('lazy-screens-smoke: views=' + viewCount + ' clicked=' + clicked + ' rail=' + v.rail.length + ' handlers=' + handlers.length +
  ' unresolvedAtBoot=' + v.handlersAtBoot.length + ' unresolvedAfterAll=' + v.handlersAfterAll.length + ' offlineR18=' + J(o.opened && o.opened.view));
if (failures.length) { console.log('FAIL lazy-screens-smoke'); failures.forEach(f => console.log('  ' + f)); process.exit(1); }
console.log('PASS lazy-screens-smoke');
