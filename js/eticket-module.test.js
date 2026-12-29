'use strict';
// E-Ticketing is its own top-level LabTrak module (home tile + rail + etickets-view).
// Concrete keeps Intake / Mixes / Log / Schedule / Break / Report; Loads moved out.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { readLabtrakSource } = require('./test-support/labtrak-source');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'deldot-sampletrack.html'), 'utf8');
const source = readLabtrakSource();
const auth = fs.readFileSync(path.join(root, 'js/core/auth.js'), 'utf8');
const concrete = fs.readFileSync(path.join(root, 'js/modules/concrete.js'), 'utf8');
const mix = fs.readFileSync(path.join(root, 'js/modules/mix-designs.js'), 'utf8');
const page = fs.readFileSync(path.join(root, 'js/concrete-ticket-page.js'), 'utf8');
const admin = fs.readFileSync(path.join(root, 'js/modules/admin.js'), 'utf8');
const ltTheme = fs.readFileSync(path.join(root, 'css/lt-theme.css'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css/labtrak.css'), 'utf8');

// ── Markup: tile, rail, dedicated view; Loads tab gone from Concrete ──
assert.ok(/id="home-app-etickets" data-view="etickets" onclick="switchView\('etickets'\)"/.test(html), 'Home tile');
assert.ok(/<span class="home-app-name">E-Ticketing<\/span>/.test(html));
assert.ok(html.indexOf('id="home-app-concrete"') < html.indexOf('id="home-app-etickets"'), 'tile sits next to Concrete');
assert.ok(/id="ri-etickets"[^>]*onclick="switchView\('etickets'\)"/.test(html), 'rail item');
assert.ok(/<div class="view lt-theme" id="etickets-view">/.test(html), 'dedicated lt-theme view');
const etkStart = html.indexOf('id="etickets-view"');
const concStart = html.indexOf('id="concrete-view"');
assert.ok(etkStart > 0 && concStart > etkStart);
const etkMarkup = html.slice(etkStart, concStart);
assert.ok(etkMarkup.includes('id="ltLoadsRoot"') && etkMarkup.includes('data-guide="loads-scan"'));
assert.strictEqual((html.match(/id="ltLoadsRoot"/g) || []).length, 1, 'one loads root');
assert.ok(!html.includes('id="ctab-loads"') && !html.includes('id="csub-loads"'));
['intake', 'mixes', 'log', 'break', 'report', 'tickets', 'approved', 'company', 'portal'].forEach(t => {
  assert.ok(html.includes('id="ctab-' + t + '"'), 'Concrete keeps ' + t);
});
assert.ok(!html.includes('id="ctab-schedule"'), 'Schedule merged into Breaks tab');
assert.ok(html.includes('id="csub-mixes"'), 'Mix Designs stay in Concrete');

// ── Routing: switchView + legacy switchConcreteTab('loads') ──
assert.ok(source.includes("if (name === 'etickets') {"), 'switchView renders E-Ticketing');
assert.ok(source.includes("window.LabTrakTickets.renderLoads();\n    if (typeof concreteGuideOnViewChange === 'function') concreteGuideOnViewChange();"));
const concreteFlowSrc = fs.readFileSync(path.join(__dirname, 'modules', 'guided-flows-concrete.js'), 'utf8');
assert.ok(concrete.includes("if (tab === 'loads') {\n    if (typeof switchView === 'function') switchView('etickets', opts);\n    return;\n  }"));
assert.ok(concrete.indexOf("tab = 'portal';") < concrete.indexOf("if (tab === 'loads') {"), 'suppliers are sent to the portal before the loads redirect');
assert.ok(!/\['intake','loads'/.test(concrete) && !/'report', 'loads'\]/.test(mix));
assert.ok(source.includes("etickets: 'E-Tickets'"), 'VIEW_LABELS');
assert.ok(source.includes("etickets: LTIcons.svg('clipboard-list'"), 'phone nav icon');
assert.ok(source.includes("etickets:'E-Ticketing'"), 'top bar section label');
// Old Concrete dock (which also showed on E-Ticketing) is removed; Concrete Guided Mode runs on the shared engine.
assert.ok(!source.includes('id="concreteGuideDock"'), 'old Concrete guide dock removed');
assert.ok(!source.includes('const CONCRETE_GUIDE_STEPS ='), 'old Concrete guide steps removed');
assert.ok(source.includes('js/modules/guided-flows-concrete.js'), 'new Concrete guide flow loaded');
assert.ok(concreteFlowSrc.includes("id: 'concrete',"), 'Concrete flow registered on shared engine');

// ── Ticket page: scans and ?ticket= open E-Ticketing, cast cylinders returns to Concrete ──
assert.ok(page.includes('function showLoadsView()'));
const scanFn = page.slice(page.indexOf('async function openFromScan'), page.indexOf('async function openTicket'));
assert.strictEqual((scanFn.match(/showLoadsView\(\);/g) || []).length, 2, 'live + cached scan paths');
assert.ok(!scanFn.includes("switchView('concrete')"));
const bootFn = page.slice(page.indexOf('function bootTicketParam'), page.indexOf('bootTicketParam();'));
assert.ok(bootFn.includes("get('ticket')") && bootFn.includes('await openFromScan(token)'), '?ticket= deep link uses openFromScan');
const castFn = page.slice(page.indexOf('function castCylinders'), page.indexOf('async function linkSet'));
assert.ok(castFn.indexOf("switchView('concrete')") < castFn.indexOf("switchConcreteTab('intake')"));
assert.ok(castFn.indexOf("switchView('concrete')") > 0);
assert.ok(page.includes('if (loadsRenderPromise) { try { await loadsRenderPromise; } catch (e) {} }'), 'ticket detail waits for an in-flight render');
assert.ok(page.includes('CT.approvedMixNames(mixes)'), 'E-Ticketing still reads approved Concrete mix designs');

// ── Role visibility ──
const ctx = {};
vm.runInNewContext(auth.slice(0, auth.indexOf('// A core-only user')) + '\nthis.ROLE_DEFS = ROLE_DEFS; this.ROLE_HOME = ROLE_HOME;', ctx);
['admin', 'field', 'lab', 'concrete'].forEach(r => assert.ok(ctx.ROLE_DEFS[r].tabs.includes('etickets'), r + ' sees E-Ticketing'));
['supplier', 'pm', 'ccrl', 'core'].forEach(r => assert.ok(!ctx.ROLE_DEFS[r].tabs.includes('etickets'), r + ' does not'));
assert.strictEqual(ctx.ROLE_HOME.supplier, 'concrete', 'suppliers still land on their portal');
assert.ok(auth.includes("etickets: 'ri-etickets'"));
assert.ok(auth.includes("'home-app-etickets': ['etickets'],"));
assert.ok(auth.includes("const adminHomeViews = ['labhub', 'conchub', 'etickets',"), 'open-home section admins');
assert.ok(/effectiveTabs\.includes\('conchub'\) \|\| effectiveTabs\.includes\('concrete'\)\)\s*&& !effectiveTabs\.includes\('etickets'\)/.test(auth),
  'restricted admins with Concrete keep E-Ticketing');
assert.ok(admin.includes("{id:'etickets',label:'E-Ticketing'}"), 'hub restriction picker');
assert.ok(source.includes("if (currentUser?.role === 'supplier' && name !== 'concrete') name = 'concrete';"), 'supplier guard unchanged');

// ── Theme: etickets-view uses the LabTrak dark theme + Concrete phone column ──
assert.strictEqual((ltTheme.match(/#concrete-view, #etickets-view, /g) || []).length,
  (ltTheme.match(/#concrete-view, /g) || []).length, 'every lt-theme view list includes etickets-view');
assert.ok(css.includes('#etickets-view .concrete-phone .btn-row'));
assert.ok(!css.includes('body.concrete-guide-on #etickets-view'), 'old concrete-guide-on dock CSS removed');

console.log('eticket-module.test.js: tile, rail, etickets-view, legacy loads redirect, scans, cast cylinders, roles, theme');
