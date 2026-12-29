'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const Guide = require('./core/guided-engine.js');
const { FIELD_CONTROL_FLOW } = require('./modules/guided-flows-fc.js');

// 1. Register & load flow
Guide.registerFlow(FIELD_CONTROL_FLOW);
const loaded = Guide.getFlow('field-control');
assert.ok(loaded, 'field-control flow should register');
assert.equal(loaded.steps.length, 15, 'field-control flow should have 15 steps');

// 2. Role filtering
const fieldSteps = Guide.filterStepsForUser(loaded, { role: 'field' });
const adminSteps = Guide.filterStepsForUser(loaded, { role: 'admin' });
const secAdminSteps = Guide.filterStepsForUser(loaded, { role: 'section_admin' });
const pmSteps = Guide.filterStepsForUser(loaded, { role: 'pm' });
const ccrlSteps = Guide.filterStepsForUser(loaded, { role: 'ccrl' });
const supplierSteps = Guide.filterStepsForUser(loaded, { role: 'supplier' });
const coreOnlySteps = Guide.filterStepsForUser(loaded, { role: 'core' });

assert.equal(fieldSteps.length, 15, 'field role gets all 15 steps');
assert.equal(adminSteps.length, 15, 'admin role gets all 15 steps');
assert.equal(secAdminSteps.length, 15, 'section_admin role gets all 15 steps');
assert.equal(pmSteps.length, 0, 'pm role is filtered out');
assert.equal(ccrlSteps.length, 0, 'ccrl role is filtered out');
assert.equal(supplierSteps.length, 0, 'supplier role is filtered out');
assert.equal(coreOnlySteps.length, 0, 'core-only role is filtered out');

// Step-level role filtering
const customFlow = {
  id: 'test-step-roles',
  title: 'Test',
  steps: [
    { id: 'all', title: 'All', body: 'All' },
    { id: 'admin-only', title: 'Admin', body: 'Admin', roles: ['admin'] },
  ],
};
assert.equal(Guide.filterStepsForUser(customFlow, { role: 'field' }).length, 1);
assert.equal(Guide.filterStepsForUser(customFlow, { role: 'admin' }).length, 2);

// 3. Field Control sequence checks (Aaron's exact workflow)
const ids = loaded.steps.map(s => s.id);
const idx = (id) => ids.indexOf(id);
assert.ok(idx('fc-start-density') < idx('fc-nuclear-std'), 'Start before Nuclear standard count');
assert.ok(idx('fc-nuclear-std') < idx('fc-nuclear-shot'), 'Standard count before Nuclear shot');
assert.ok(idx('fc-nuclear-shot') < idx('fc-dig-footprint'), 'Nuclear shot before digging at gauge footprint');
assert.ok(idx('fc-dig-footprint') < idx('fc-onepoint-t272'), 'Dig footprint before T 272 one-point');
assert.ok(idx('fc-onepoint-t272') < idx('fc-foc'), 'T 272 one-point before Family of Curves');
assert.ok(idx('fc-foc') < idx('fc-lb68'), 'Family of Curves before LB-68 max entry');
assert.ok(idx('fc-lb68') < idx('fc-bag-pull'), 'LB-68 before Lab bag pull');
assert.ok(idx('fc-bag-pull') < idx('fc-bag-submit'), 'Pulled a bag before Submit & QR');
assert.ok(idx('fc-bag-submit') < idx('fc-end-test'), 'Bag submit before End Test');

// Verify key instructional facts are present
const allText = loaded.steps.map(s => [s.title, s.body, s.note || ''].join(' ')).join('\n');
assert.match(allText, /T 272/i, 'mentions AASHTO T 272');
assert.match(allText, /gauge footprint/i, 'mentions digging at gauge footprint');
assert.match(allText, /Max dry density lives on the LB-68/i, 'states max density lives on LB-68');
assert.match(allText, /Pulled a bag/i, 'mentions + Pulled a bag?');
assert.match(allText, /gauge counts .* LB-68 .* lab bag/i, 'mentions next-step bar order');
assert.match(allText, /one-point.*first/i, 'mentions alternative one-point-first workflow');
assert.ok(!ids.some(id => id.includes('core-start') || id.includes('core-log')), 'does not send user into Core Drill flow');

// 4. Placement engine: zero overlap on desktop (1440x900) & mobile (390x844)
const desktopVP = { width: 1440, height: 900 };
const mobileVP = { width: 390, height: 844 };
const cardSize = { width: 380, height: 190 };

const desktopTargets = [
  { left: 60, top: 60, right: 320, bottom: 120, width: 260, height: 60 },
  { left: 60, top: 760, right: 420, bottom: 840, width: 360, height: 80 },
  { left: 520, top: 360, right: 920, bottom: 460, width: 400, height: 100 },
  { left: 1100, top: 300, right: 1400, bottom: 600, width: 300, height: 300 },
  { left: 20, top: 20, right: 1420, bottom: 880, width: 1400, height: 860 }, // full-viewport target -> falls back cleanly
];

for (const t of desktopTargets) {
  const p = Guide.computePlacement(t, cardSize, desktopVP);
  if (p.spotlightRect && p.cardRect) {
    assert.equal(
      Guide.rectsIntersect(p.spotlightRect, p.cardRect, 0),
      false,
      'desktop tooltip must never intersect spotlight rect: ' + JSON.stringify({ t, p })
    );
  }
}

const mobileTargets = [
  { left: 16, top: 80, right: 374, bottom: 180, width: 358, height: 100 },   // top target -> bottom sheet
  { left: 16, top: 680, right: 374, bottom: 790, width: 358, height: 110 },  // bottom target -> top sheet
  { left: 8, top: 40, right: 382, bottom: 810, width: 374, height: 770 },    // full-screen target -> card-only sheet
];

const m0 = Guide.computePlacement(mobileTargets[0], { width: 374, height: 180 }, mobileVP);
assert.equal(m0.mode, 'sheet-bottom');
assert.equal(Guide.rectsIntersect(m0.spotlightRect, m0.cardRect, 0), false);

const m1 = Guide.computePlacement(mobileTargets[1], { width: 374, height: 180 }, mobileVP);
assert.equal(m1.mode, 'sheet-top');
assert.equal(Guide.rectsIntersect(m1.spotlightRect, m1.cardRect, 0), false);

const m2 = Guide.computePlacement(mobileTargets[2], { width: 374, height: 180 }, mobileVP);
assert.equal(m2.mode, 'sheet-bottom-only');
assert.equal(m2.spotlightRect, null);

// 5. No backdrop-filter blur in guided CSS, fc-theme overlays, or generic overlays
const guidedCss = fs.readFileSync(path.join(ROOT, 'css/guided-mode.css'), 'utf8');
assert.ok(!/backdrop-filter\s*:\s*blur/i.test(guidedCss), 'css/guided-mode.css must not blur');

const fcCss = fs.readFileSync(path.join(ROOT, 'css/fc-theme.css'), 'utf8');
assert.ok(!/backdrop-filter\s*:\s*blur/i.test(fcCss), 'css/fc-theme.css must not blur DMF-68C / LB-68 overlays');

const ltCss = fs.readFileSync(path.join(ROOT, 'css/labtrak.css'), 'utf8');
const overlaySection = ltCss.slice(ltCss.indexOf('/* ── Overlays / modals ── */'), ltCss.indexOf('.overlay-card {'));
assert.ok(!/backdrop-filter\s*:\s*blur/i.test(overlaySection), 'generic overlay rule in css/labtrak.css must not blur');

// 6. Legacy Field Control dock & broken steps removed from HTML
const html = fs.readFileSync(path.join(ROOT, 'deldot-sampletrack.html'), 'utf8');
assert.ok(!html.includes('const FIELD_GUIDE_STEPS ='), 'old FIELD_GUIDE_STEPS removed');
assert.ok(!html.includes('id="fieldGuideDock"'), 'old #fieldGuideDock removed');

console.log('guided-engine.test.js: all assertions passed');

// ── PR 2: Concrete + Soil/Agg flows on the shared engine ──
const { CONCRETE_FLOW } = require('./modules/guided-flows-concrete.js');
const { LAB_HUB_FLOW, SOIL_LAB_FLOW, LAB_ARRIVAL_FLOW } = require('./modules/guided-flows-soil.js');
[CONCRETE_FLOW, LAB_HUB_FLOW, SOIL_LAB_FLOW, LAB_ARRIVAL_FLOW].forEach(f => Guide.registerFlow(f));

assert.ok(!html.includes('const CONCRETE_GUIDE_STEPS ='), 'old Concrete guide removed');
assert.ok(!html.includes('id="concreteGuideDock"'), 'old Concrete dock removed');
assert.ok(html.includes('js/modules/guided-flows-concrete.js'), 'concrete flow script loaded');
assert.ok(html.includes('js/modules/guided-flows-soil.js'), 'soil flow script loaded');
const concreteSrc = fs.readFileSync(path.join(ROOT, 'js/modules/concrete.js'), 'utf8');
assert.ok(!concreteSrc.includes("concreteGuideAdvanceTo('break')"), 'opening Breaks no longer auto-advances past the Breaks queue step');

const cIds = CONCRETE_FLOW.steps.map(s => s.id);
const cIdx = (id) => cIds.indexOf(id);
assert.equal(new Set(cIds).size, cIds.length, 'concrete step ids unique');
assert.ok(cIdx('conc-intake-job') < cIdx('conc-intake-fresh'), 'Job info before Fresh concrete');
assert.ok(cIdx('conc-intake-fresh') < cIdx('conc-intake-cylinders'), 'Fresh concrete before Cylinders (Intake card order)');
assert.ok(cIdx('conc-intake-cylinders') < cIdx('conc-intake-extras'), 'Cylinders before optional Extras');
assert.ok(cIdx('conc-intake-extras') < cIdx('conc-intake-materials'), 'Extras before extended fields');
assert.ok(cIdx('conc-intake-materials') < cIdx('conc-intake-create'), 'Extended fields before Create set');
assert.ok(cIdx('conc-breaks-queue') < cIdx('conc-breaks-groups') && cIdx('conc-breaks-groups') < cIdx('conc-break-record'), 'Breaks queue before Record break');
const cText = CONCRETE_FLOW.steps.map(s => [s.title, s.body, s.note || ''].join(' ')).join('\n');
for (const t of ['T 23', 'T 22', 'T-119', 'T-152', 'Contract No.', 'Companies', 'Cyl C', 'SAVE DRAFT']) {
  assert.ok(cText.includes(t), 'concrete guide mentions ' + t);
}
assert.ok(!cText.includes('Contract Number'), 'uses the live label Contract No.');
assert.equal(Guide.filterStepsForUser(CONCRETE_FLOW, { role: 'concrete' }).length, CONCRETE_FLOW.steps.length);
for (const role of ['supplier', 'pm', 'ccrl', 'core']) {
  assert.equal(Guide.filterStepsForUser(CONCRETE_FLOW, { role }).length, 0, role + ' does not get the Concrete guide');
}

const labAll = Guide.filterStepsForUser(SOIL_LAB_FLOW, { role: 'lab' });
const labAdmin = Guide.filterStepsForUser(SOIL_LAB_FLOW, { role: 'admin' });
assert.equal(labAdmin.length, SOIL_LAB_FLOW.steps.length, 'admin gets all Soil Lab steps');
assert.ok(!labAll.some(s => s.id === 'sl-specs'), 'Specs & Sieves step is admin-only');
assert.equal(labAll.length, SOIL_LAB_FLOW.steps.length - 1);
for (const role of ['supplier', 'pm', 'ccrl', 'concrete']) {
  assert.equal(Guide.filterStepsForUser(SOIL_LAB_FLOW, { role }).length, 0, role + ' does not get the Soil Lab guide');
  assert.equal(Guide.filterStepsForUser(LAB_HUB_FLOW, { role }).length, 0, role + ' does not get the lab hub guide');
}
assert.ok(Guide.filterStepsForUser(LAB_ARRIVAL_FLOW, { role: 'field' }).length > 0, 'field role gets Lab Arrival guide');
const sIds = SOIL_LAB_FLOW.steps.map(s => s.id);
const sIdx = (id) => sIds.indexOf(id);
assert.ok(sIdx('sl-moisture') < sIdx('sl-liquid-limit') && sIdx('sl-liquid-limit') < sIdx('sl-plastic-limit'));
assert.ok(sIdx('sl-plastic-limit') < sIdx('sl-organic') && sIdx('sl-organic') < sIdx('sl-grain-size'));
assert.ok(sIdx('sl-grain-size') < sIdx('sl-report-fields') && sIdx('sl-report-fields') < sIdx('sl-generate-report'));
const sText = SOIL_LAB_FLOW.steps.map(s => [s.title, s.body, s.note || ''].join(' ')).join('\n');
for (const t of ['T 265', 'T 89', 'T 90', 'T 267', 'T 88', 'T 11', 'T 27', 'Specs & Sieves', 'CREATE SAMPLE']) {
  assert.ok(sText.includes(t), 'soil guide mentions ' + t);
}

const cmdRule = ltCss.slice(ltCss.indexOf('#cmdOverlay {'), ltCss.indexOf('#cmdOverlay.open'));
assert.ok(!/backdrop-filter\s*:\s*blur/i.test(cmdRule), 'command palette #cmdOverlay must not blur');

console.log('guided-engine.test.js: PR 2 Concrete + Soil/Agg assertions passed');

// ── PR 3: E-Ticketing, Mix Designs & Companies, Supplier, PM, CCRL ──
const { ETICKETS_FLOW, MIX_DESIGNS_FLOW } = require('./modules/guided-flows-etickets');
const { SUPPLIER_PORTAL_FLOW, PM_PORTAL_FLOW, CONSULTANT_PORTAL_FLOW, CCRL_ASSESSOR_FLOW } = require('./modules/guided-flows-portals');

assert.equal(ETICKETS_FLOW.steps.length, 10, 'E-Ticketing has 10 steps for office/admin roles');
assert.equal(Guide.filterStepsForUser(ETICKETS_FLOW, { role: 'admin' }).length, 10);
assert.equal(Guide.filterStepsForUser(ETICKETS_FLOW, { role: 'concrete' }).length, 10);
assert.equal(Guide.filterStepsForUser(ETICKETS_FLOW, { role: 'field' }).length, 7, 'field gets 7 E-Ticketing steps (no office More menu)');
assert.equal(Guide.filterStepsForUser(ETICKETS_FLOW, { role: 'lab' }).length, 7, 'lab gets 7 E-Ticketing steps');
for (const role of ['supplier', 'pm', 'ccrl', 'core']) {
  assert.equal(Guide.filterStepsForUser(ETICKETS_FLOW, { role }).length, 0, role + ' does not get E-Ticketing guide');
}
const etkText = ETICKETS_FLOW.steps.map(s => [s.title, s.body].join(' ')).join('\n');
for (const t of ['Scan ticket QR', 'SP 763520', 'paper fallback', 'Missing tickets', 'Find missing', 'Cast cylinders from this load']) {
  assert.ok(etkText.includes(t), 'E-Ticketing guide mentions ' + t);
}

assert.equal(MIX_DESIGNS_FLOW.steps.length, 8, 'Mix Designs has 8 steps');
for (const role of ['concrete', 'admin', 'section_admin']) {
  assert.equal(Guide.filterStepsForUser(MIX_DESIGNS_FLOW, { role }).length, 8, role + ' gets all Mix Designs steps');
}
for (const role of ['field', 'lab', 'supplier', 'pm', 'ccrl', 'core']) {
  assert.equal(Guide.filterStepsForUser(MIX_DESIGNS_FLOW, { role }).length, 0, role + ' does not get staff Mix Designs guide');
}
const mdText = MIX_DESIGNS_FLOW.steps.map(s => [s.title, s.body].join(' ')).join('\n');
for (const t of ['Approve', 'Send back', 'View approval', 'Companies', '100%']) {
  assert.ok(mdText.includes(t), 'Mix Designs guide mentions ' + t);
}

assert.equal(SUPPLIER_PORTAL_FLOW.steps.length, 9, 'Supplier Portal has 9 steps');
assert.equal(Guide.filterStepsForUser(SUPPLIER_PORTAL_FLOW, { role: 'supplier' }).length, 9);
for (const role of ['admin', 'section_admin', 'concrete', 'field', 'lab', 'pm', 'ccrl']) {
  assert.equal(Guide.filterStepsForUser(SUPPLIER_PORTAL_FLOW, { role }).length, 0, role + ' does not get Supplier Portal guide');
}
const spText = SUPPLIER_PORTAL_FLOW.steps.map(s => [s.title, s.body].join(' ')).join('\n');
for (const t of ['Company profile', 'Submit for approval', 'Issue e-ticket', 'QR / print', 'Re-check mix', 'Break results']) {
  assert.ok(spText.includes(t), 'Supplier Portal guide mentions ' + t);
}

assert.equal(PM_PORTAL_FLOW.steps.length, 5, 'PM Portal has 5 steps');
assert.equal(Guide.filterStepsForUser(PM_PORTAL_FLOW, { role: 'pm' }).length, 5);
for (const role of ['admin', 'section_admin', 'concrete', 'field', 'lab', 'supplier', 'ccrl', 'consultant']) {
  assert.equal(Guide.filterStepsForUser(PM_PORTAL_FLOW, { role }).length, 0, role + ' does not get PM Portal guide');
}
const pmText = PM_PORTAL_FLOW.steps.map(s => [s.title, s.body].join(' ')).join('\n');
assert.ok(!pmText.includes('+ New project'), 'PM read-only guide must not instruct + New project');
for (const t of ['Source letters', 'Samples', 'Field tests', 'Concrete', 'View letter', 'View report']) {
  assert.ok(pmText.includes(t), 'PM Portal guide mentions ' + t);
}

assert.equal(CONSULTANT_PORTAL_FLOW.steps.length, 4, 'Consultant Portal has 4 steps');
assert.equal(Guide.filterStepsForUser(CONSULTANT_PORTAL_FLOW, { role: 'consultant' }).length, 4);
for (const role of ['admin', 'section_admin', 'concrete', 'field', 'lab', 'supplier', 'pm', 'ccrl', 'core']) {
  assert.equal(Guide.filterStepsForUser(CONSULTANT_PORTAL_FLOW, { role }).length, 0, role + ' does not get Consultant Portal guide');
}
const conText = CONSULTANT_PORTAL_FLOW.steps.map(s => [s.title, s.body].join(' ')).join('\n');
assert.ok(!conText.includes('+ New project'), 'Consultant read-only guide must not instruct + New project');
for (const t of ['Source letters', 'Completed reports', 'View letter', 'View report']) {
  assert.ok(conText.includes(t), 'Consultant Portal guide mentions ' + t);
}

assert.equal(CCRL_ASSESSOR_FLOW.steps.length, 7, 'CCRL Assessor has 7 steps');
assert.equal(Guide.filterStepsForUser(CCRL_ASSESSOR_FLOW, { role: 'ccrl' }).length, 7);
for (const role of ['admin', 'section_admin', 'concrete', 'field', 'lab', 'supplier', 'pm']) {
  assert.equal(Guide.filterStepsForUser(CCRL_ASSESSOR_FLOW, { role }).length, 0, role + ' does not get CCRL guide');
}
const ccrlText = CCRL_ASSESSOR_FLOW.steps.map(s => [s.title, s.body].join(' ')).join('\n');
for (const t of ['read-only', 'Dashboard', 'Inventory', 'Procedure History', 'Training & Evals', 'Quality Manual', 'Reports']) {
  assert.ok(ccrlText.includes(t), 'CCRL guide mentions ' + t);
}

console.log('guided-engine.test.js: PR 3 E-Ticketing + Mix Designs + Portals assertions passed');

// ── PR 4: Core Drill, R-18 Staff, MapTrak/GeoTrak, ConTrak, BoreLog, Sources/SOS, Handwritten, Section Admin, Admin/Settings, Getting Started ──
const {
  CORE_DRILL_FLOW,
  R18_STAFF_FLOW,
  MAPTRAK_GEOTRAK_FLOW,
  CONTRAK_FLOW,
  BORELOG_FLOW,
  SOURCES_SOS_FLOW,
  HANDWRITTEN_SHEETS_FLOW,
} = require('./modules/guided-flows-ops.js');
const {
  SECTION_ADMIN_FLOW,
  ADMIN_SETTINGS_FLOW,
  GETTING_STARTED_FLOW,
} = require('./modules/guided-flows-admin.js');

const cssMain = fs.readFileSync(path.join(ROOT, 'css/labtrak.css'), 'utf8');
assert.ok(!html.includes('const LABTRAK_TOUR_STEPS'), 'old un-filtered LABTRAK_TOUR_STEPS removed');
assert.ok(!cssMain.includes('#concreteGuideDock'), 'dead #concreteGuideDock CSS removed');
assert.ok(!cssMain.includes('#fieldGuideDock'), 'dead #fieldGuideDock CSS removed');

// Settings -> Help switches and view-header buttons wired
for (const id of [
  'coreDrillGuidedModeSwitch', 'r18StaffGuidedModeSwitch', 'maptrakGuidedModeSwitch',
  'contrakGuidedModeSwitch', 'borelogGuidedModeSwitch', 'sourcesGuidedModeSwitch',
  'handwrittenGuidedModeSwitch', 'sectionAdminGuidedModeSwitch', 'adminSettingsGuidedModeSwitch',
  'btnCoreDrillGuided', 'btnR18StaffGuided', 'btnMaptrakGuided', 'btnSourcesGuided',
]) {
  assert.ok(html.includes('id="' + id + '"'), 'HTML has ' + id);
}

// Core Drill
assert.equal(CORE_DRILL_FLOW.steps.length, 6, 'Core Drill has 6 steps');
for (const role of ['core', 'field', 'admin', 'section_admin']) {
  assert.equal(Guide.filterStepsForUser(CORE_DRILL_FLOW, { role }).length, 6, role + ' gets Core Drill');
}
for (const role of ['lab', 'concrete', 'supplier', 'pm', 'ccrl']) {
  assert.equal(Guide.filterStepsForUser(CORE_DRILL_FLOW, { role }).length, 0, role + ' does not get Core Drill');
}

// R-18 Staff (editable — never CCRL/supplier/pm/core)
assert.equal(R18_STAFF_FLOW.steps.length, 8, 'R-18 Staff has 8 steps');
for (const role of ['admin', 'section_admin', 'lab', 'field', 'concrete']) {
  assert.equal(Guide.filterStepsForUser(R18_STAFF_FLOW, { role }).length, 8, role + ' gets R-18 Staff');
}
for (const role of ['ccrl', 'supplier', 'pm', 'core']) {
  assert.equal(Guide.filterStepsForUser(R18_STAFF_FLOW, { role }).length, 0, role + ' does not get R-18 Staff');
}

// MapTrak / GeoTrak
assert.equal(MAPTRAK_GEOTRAK_FLOW.steps.length, 6, 'MapTrak/GeoTrak has 6 steps');
for (const role of ['admin', 'section_admin', 'lab', 'field', 'concrete']) {
  assert.equal(Guide.filterStepsForUser(MAPTRAK_GEOTRAK_FLOW, { role }).length, 6);
}
for (const role of ['supplier', 'pm', 'ccrl', 'core']) {
  assert.equal(Guide.filterStepsForUser(MAPTRAK_GEOTRAK_FLOW, { role }).length, 0);
}

// ConTrak
assert.equal(CONTRAK_FLOW.steps.length, 5, 'ConTrak has 5 steps');
for (const role of ['admin', 'section_admin']) {
  assert.equal(Guide.filterStepsForUser(CONTRAK_FLOW, { role }).length, 5);
}
for (const role of ['field', 'lab', 'concrete', 'supplier', 'pm', 'ccrl', 'core']) {
  assert.equal(Guide.filterStepsForUser(CONTRAK_FLOW, { role }).length, 0);
}
assert.ok(CONTRAK_FLOW.steps.map(s => s.body).join(' ').includes('contrak_books'), 'ConTrak mentions contrak_books');

// BoreLog
assert.equal(BORELOG_FLOW.steps.length, 5, 'BoreLog has 5 steps');
for (const role of ['lab', 'admin', 'section_admin']) {
  assert.equal(Guide.filterStepsForUser(BORELOG_FLOW, { role }).length, 5);
}
for (const role of ['field', 'concrete', 'supplier', 'pm', 'ccrl', 'core']) {
  assert.equal(Guide.filterStepsForUser(BORELOG_FLOW, { role }).length, 0);
}

// Approved Sources & SOS
assert.equal(SOURCES_SOS_FLOW.steps.length, 6, 'Sources/SOS has 6 steps');
for (const role of ['admin', 'section_admin', 'lab', 'field', 'concrete']) {
  assert.equal(Guide.filterStepsForUser(SOURCES_SOS_FLOW, { role }).length, 6);
}
for (const role of ['supplier', 'pm', 'ccrl', 'core']) {
  assert.equal(Guide.filterStepsForUser(SOURCES_SOS_FLOW, { role }).length, 0);
}

// Handwritten Sheets
assert.equal(HANDWRITTEN_SHEETS_FLOW.steps.length, 5, 'Handwritten Sheets has 5 steps');
for (const role of ['field', 'concrete', 'lab', 'admin', 'section_admin']) {
  assert.equal(Guide.filterStepsForUser(HANDWRITTEN_SHEETS_FLOW, { role }).length, 5);
}
for (const role of ['supplier', 'pm', 'ccrl', 'core']) {
  assert.equal(Guide.filterStepsForUser(HANDWRITTEN_SHEETS_FLOW, { role }).length, 0);
}

// Section Admin
assert.equal(SECTION_ADMIN_FLOW.steps.length, 6, 'Section Admin has 6 steps');
for (const role of ['section_admin', 'admin']) {
  assert.equal(Guide.filterStepsForUser(SECTION_ADMIN_FLOW, { role }).length, 6);
}
for (const role of ['field', 'lab', 'concrete', 'supplier', 'pm', 'ccrl', 'core']) {
  assert.equal(Guide.filterStepsForUser(SECTION_ADMIN_FLOW, { role }).length, 0);
}

// Admin & Settings
assert.equal(ADMIN_SETTINGS_FLOW.steps.length, 7, 'Admin & Settings has 7 steps');
assert.equal(Guide.filterStepsForUser(ADMIN_SETTINGS_FLOW, { role: 'admin' }).length, 7);
for (const role of ['section_admin', 'field', 'lab', 'concrete', 'supplier', 'pm', 'ccrl', 'core']) {
  assert.equal(Guide.filterStepsForUser(ADMIN_SETTINGS_FLOW, { role }).length, 0);
}
const admText = ADMIN_SETTINGS_FLOW.steps.map(s => s.title + ' ' + s.body).join(' ');
for (const t of ['People directory', 'Ticket rules', 'ConTrak', 'GeoTrak', 'Report glossary']) {
  assert.ok(admText.includes(t), 'Admin & Settings mentions ' + t);
}

// Getting Started (role-aware tour)
assert.equal(Guide.filterStepsForUser(GETTING_STARTED_FLOW, { role: 'admin' }).length, 7, 'admin gets 7 Getting Started steps');
assert.equal(Guide.filterStepsForUser(GETTING_STARTED_FLOW, { role: 'field' }).length, 7, 'field gets 7 Getting Started steps');
assert.equal(Guide.filterStepsForUser(GETTING_STARTED_FLOW, { role: 'supplier' }).length, 4, 'supplier gets 4 Getting Started steps');
assert.equal(Guide.filterStepsForUser(GETTING_STARTED_FLOW, { role: 'pm' }).length, 4, 'pm gets 4 Getting Started steps');
assert.equal(Guide.filterStepsForUser(GETTING_STARTED_FLOW, { role: 'ccrl' }).length, 4, 'ccrl gets 4 Getting Started steps');
assert.equal(Guide.filterStepsForUser(GETTING_STARTED_FLOW, { role: 'core' }).length, 4, 'core gets 4 Getting Started steps');
const ccrlTourText = Guide.filterStepsForUser(GETTING_STARTED_FLOW, { role: 'ccrl' }).map(s => s.body).join(' ');
assert.ok(!ccrlTourText.includes('Settings → Help'), 'CCRL Getting Started tour does not instruct Settings -> Help');

console.log('guided-engine.test.js: PR 4 Ops + Admin + Tour assertions passed');
