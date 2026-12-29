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
