'use strict';
// LabTrak theme (L1): css/lt-theme.css is linked once with the build tag just before
// fc-theme.css, every screen rule is gated (retro / paper / sun excluded) and scoped to
// the .lt-theme containers, the container list in the CSS matches the markup, Source /
// ConTrak / GeoTrak / report sheets are never styled, and print resets to black on white.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { ROOT, EXPECTED_APP_BUILD, readLabtrakHtml } = require('./test-support/labtrak-source');

const html = readLabtrakHtml();
const sw = fs.readFileSync(path.join(ROOT, 'labtrak-sw.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'css', 'lt-theme.css'), 'utf8');
const fcCss = fs.readFileSync(path.join(ROOT, 'css', 'fc-theme.css'), 'utf8');

// 1. linked once, with the build tag, right before fc-theme.css (Field Control wins ties)
const link = '<link rel="stylesheet" id="ltThemeCss" href="css/lt-theme.css?v=' + EXPECTED_APP_BUILD + '">';
assert.strictEqual(html.split(link).length - 1, 1, 'lt-theme.css linked once with ?v=APP_BUILD');
assert.ok(html.indexOf(link) > html.lastIndexOf('</style>'), 'lt-theme.css loads after every inline <style>');
assert.ok(html.indexOf(link) < html.indexOf('id="fcThemeCss"'), 'lt-theme.css loads before fc-theme.css');
assert.ok(sw.includes('css/lt-theme.css?v=' + EXPECTED_APP_BUILD), 'lt-theme.css is in the offline file list');

// 2. the gate's id list == the containers that carry .lt-theme in the markup
const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
const gate = noComments.match(/:root:not\(\[data-skin="retro"\]\):not\(\[data-theme="paper"\]\):not\(\[data-theme="sun"\]\) :is\(([^)]*)\)\.lt-theme/);
assert.ok(gate, 'gate present');
const gateIds = gate[1].split(',').map(s => s.trim().replace(/^#/, '')).sort();
const marked = [];
html.replace(/<(?:div|nav)\b[^>]*>/g, tag => {
  const c = tag.match(/class="([^"]*)"/); const i = tag.match(/id="([^"]+)"/);
  if (c && /\blt-theme\b/.test(c[1])) { assert.ok(i, 'every .lt-theme container has an id: ' + tag); marked.push(i[1]); }
  return tag; });
assert.deepStrictEqual(marked.slice().sort(), gateIds, 'CSS gate ids match the .lt-theme containers');
const allGates = noComments.match(/:is\(#[^)]*\)\.lt-theme/g);
allGates.forEach(g => assert.strictEqual(g, allGates[0], 'one identical gate everywhere'));

// 3. never theme Source, ConTrak, GeoTrak, Field Control or report sheets
['appsources-view', 'src-cell-modal', 'src-add-stockpile-modal', 'src-mat-modal', 'report-view', 'lb44Output', 'fieldcontrol-view']
  .forEach(id => assert.ok(!gateIds.includes(id), id + ' must not be in the LabTrak gate'));
['.dd-rpt', '.lb44', '#report-view', '.con-report', '#appsources-view', '.src-'].forEach(s => assert.ok(!noComments.includes(s), 'theme must not style ' + s));
['deldot-sos.html', 'psa/index.html', 'geotrak/index.html'].forEach(p => {
  const t = fs.readFileSync(path.join(ROOT, p), 'utf8');
  assert.ok(!/lt-theme|fc-theme/.test(t), p + ' does not load the LabTrak theme'); });

// 4. every selector outside @media print is gated
const printStart = noComments.indexOf('@media print');
assert.ok(printStart > 0, '@media print block present');
const screenCss = noComments.slice(0, printStart);
const splitTop = sel => { const out = []; let depth = 0, cur = '';
  for (const ch of sel) { if (ch === '(') depth++; if (ch === ')') depth--; if (ch === ',' && !depth) { out.push(cur); cur = ''; } else cur += ch; }
  out.push(cur); return out.map(x => x.trim()).filter(Boolean); };
const selectors = [];
screenCss.replace(/([^{}]+)\{[^{}]*\}/g, (m, sel) => { selectors.push(sel.trim()); return m; });
assert.ok(selectors.length > 40, 'parsed rules: ' + selectors.length);
selectors.flatMap(splitTop).forEach(s => {
  assert.ok(/^(:root|html):not\(\[data-skin="retro"\]\):not\(\[data-theme="paper"\]\):not\(\[data-theme="sun"\]\)/.test(s), 'ungated selector: ' + s.slice(0, 90));
  assert.ok(/\.lt-theme|\.fc-theme|^:root:not\([^ ]*$/.test(s), 'unscoped selector: ' + s.slice(0, 90));
});

// 5. print + type floor + one palette
const printCss = noComments.slice(printStart);
assert.ok(/\.lt-theme\s*\{\s*background:\s*#fff !important;\s*color:\s*#000 !important;/.test(printCss), 'print: white bg / black text');
(noComments.replace(/\[style\*="[^"]*"\]/g, "").match(/font-size:\s*(\d+(?:\.\d+)?)px/g) || []).forEach(d => assert.ok(parseFloat(d.replace(/\D+/, '')) >= 12, 'font-size under 12px: ' + d));
['bg', 'panel', 'text', 'accent-2', 'on-accent', 'gold', 'value'].forEach(k =>
  assert.ok(new RegExp('--fc-' + k + ':\\s*var\\(--lt-' + k + ',').test(fcCss), 'Field Control --fc-' + k + ' aliases --lt-' + k));
console.log('ok lt-theme: ' + gateIds.length + ' containers, ' + selectors.length + ' rules');
