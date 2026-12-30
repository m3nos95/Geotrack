'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

const html = read('deldot-sampletrack.html');
const sw = read('labtrak-sw.js');
const css = read('css/layout-concrete.css');
const js = read('js/layout-concrete.js');
const build = html.match(/const APP_BUILD = '([^']+)'/)[1];

const cssTag = '<link rel="stylesheet" id="layoutConcreteCss" media="screen" href="css/layout-concrete.css?v=' + build + '">';
assert.ok(html.includes(cssTag), 'layout stylesheet is loaded for screen use');
assert.ok(html.indexOf(cssTag) > html.indexOf('id="guidedModeCss"'), 'layout stylesheet follows guided mode styles');
const script = '<script src="js/layout-concrete.js?v=' + build + '"></script>';
assert.ok(html.indexOf(script) > html.indexOf('js/concrete-ticket-page.js?v='), 'layout script loads after ticket screens');
for (const f of ['css/layout-concrete.css', 'js/layout-concrete.js']) {
  assert.ok(sw.includes("'" + f + '?v=' + build + "'"), f + ' is precached');
}

// Printing copies every stylesheet rule, so the screen rules must also be wrapped inside the file.
assert.ok(css.includes('@media screen {'), 'screen layout rules are wrapped');
// Every selector that styles a view must stay within the scoped views.
const selectors = css.replace(/\/\*[\s\S]*?\*\//g, '').split('}').map(x => x.split('{').slice(-2, -1)[0] || '');
for (const selector of selectors) {
  if (!selector.includes(':root')) continue;
  const clean = selector.split('{').pop();
  if (clean.includes('.lc-backdrop')) continue;
  assert.ok(clean.includes('#concrete-view') && clean.includes('#etickets-view'), 'selector is limited to the redesigned views: ' + clean.trim());
}

const lastHidden = css.lastIndexOf('[class].lc-hidden');
assert.ok(lastHidden > css.lastIndexOf('.lc-split, :root :is(#concrete-view, #etickets-view) .sp-portal .lc-supplier-grid'), 'hidden layout panels stay hidden on desktop and phone');
assert.ok(lastHidden > css.indexOf('.lc-split { display: grid'), 'hidden panels override split layout');
assert.ok(!/DelDOT/i.test(js + css), 'no hard-coded agency name');
assert.ok(!js.includes('LabTrakSupplierPortal'), 'does not read the lazy supplier portal module');
assert.ok(js.includes('lc-drawer-btn') && js.includes('lc-savebar'), 'phone controls exist');
console.log('ok   layout-concrete');
