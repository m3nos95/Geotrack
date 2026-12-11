'use strict';
// Field Control theme (T1): the stylesheet is linked last with the build tag, every
// rule is scoped to the .fc-theme containers, light themes/retro are excluded, and
// print resets to black on white. Styling only: no ids or handlers change.
// @font-face blocks are the self-hosted faces (not element selectors).
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { ROOT, EXPECTED_APP_BUILD, readLabtrakHtml } = require('./test-support/labtrak-source');

const html = readLabtrakHtml();
const sw = fs.readFileSync(path.join(ROOT, 'labtrak-sw.js'), 'utf8');
const cssPath = path.join(ROOT, 'css', 'fc-theme.css');
assert.ok(fs.existsSync(cssPath), 'css/fc-theme.css exists');
const css = fs.readFileSync(cssPath, 'utf8');

// 1. linked once, with the build tag, after the last inline <style> block
const link = '<link rel="stylesheet" id="fcThemeCss" href="css/fc-theme.css?v=' + EXPECTED_APP_BUILD + '">';
assert.strictEqual(html.split(link).length - 1, 1, 'fc-theme.css linked once with ?v=APP_BUILD');
assert.ok(html.indexOf(link) > html.lastIndexOf('</style>'), 'fc-theme.css loads after every inline <style>');

// 2. the Field Control containers carry the scope class (ids unchanged)
[
  /<div class="view fc-theme" id="fieldcontrol-view">/,
  /<div class="edit-overlay fc-theme" id="nuclearOverlay"/,
  /<div class="edit-overlay fc-theme" id="densityOverlay"/,
  /<div id="fcAddFamilyModal" class="fc-theme"/,
  /<div id="fcCurvePickerModal" class="fc-curve-modal fc-theme"/,
  /<div class="view fc-theme" id="coredrill-view">/,
].forEach(re => assert.ok(re.test(html), 'scope class on ' + re));
assert.strictEqual((html.match(/class="[^"]*\bfc-theme\b[^"]*"/g) || []).length, 6, 'exactly six .fc-theme containers (Field Control, Core Drill, two overlays, two modals)');

// 3. every selector outside @media print is scoped to .fc-theme / Field Control
const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
const printStart = noComments.indexOf('@media print');
assert.ok(printStart > 0, '@media print block present');
const screenCss = noComments.slice(0, printStart);
const selectors = [];
screenCss.replace(/([^{}]+)\{[^{}]*\}/g, (m, sel) => { selectors.push(sel.trim()); return m; });
assert.ok(selectors.length > 40, 'parsed rules: ' + selectors.length);
const splitTop = sel => { const out = []; let depth = 0, cur = '';
  for (const ch of sel) { if (ch === '(') depth++; if (ch === ')') depth--; if (ch === ',' && !depth) { out.push(cur); cur = ''; } else cur += ch; }
  out.push(cur); return out.map(x => x.trim()).filter(Boolean); };
const fontFaces = selectors.filter(sel => splitTop(sel).every(s => /^@font-face\b/.test(s)));
assert.strictEqual(fontFaces.length, 9, '@font-face for the nine self-hosted weights');
selectors.forEach(sel => splitTop(sel).forEach(s => {
  if (/^@font-face\b/.test(s)) return;
  assert.ok(/\.fc-theme|#fieldcontrol-view/.test(s), 'unscoped selector: ' + s);
  assert.ok(/(:root|html):not\(\[data-skin="retro"\]\)/.test(s), 'selector not gated off for retro: ' + s);
}));
// light themes keep their own look
selectors.flatMap(splitTop).filter(s => /^:root/.test(s)).forEach(s =>
  assert.ok(s.includes(':not([data-theme="paper"]):not([data-theme="sun"])'), 'light themes excluded: ' + s.slice(0, 80)));

// 4. print: Field Control resets to black on white
const printCss = noComments.slice(printStart);
assert.ok(/\.fc-theme\s*\{\s*background:\s*#fff !important;\s*color:\s*#000 !important;/.test(printCss), 'print: .fc-theme white bg / black text');
assert.ok(/--fc-text:#000/.test(printCss) && /--text:#000/.test(printCss), 'print: text tokens are black');
// the official report sheets are not touched by the theme
['.dd-rpt', '.lb44', '#report-view', '.con-report'].forEach(s => assert.ok(!css.includes(s), 'theme must not style ' + s));

// 5. no tiny type: no declared font-size below 12px in the theme
(css.replace(/\[style\*="[^"]*"\]/g, '').match(/font-size:\s*(\d+(?:\.\d+)?)px/g) || []).forEach(d => {
  const px = parseFloat(d.split(':')[1]);
  assert.ok(px >= 12, 'font-size below 12px in theme: ' + d);
});

// 6. styling only: no handler/id rewrites introduced by the theme markup
assert.ok(!/fc-theme[^>]*onclick="(?!if\(event\.target===this\))/.test(html), 'scope class added without new handlers');

// 7. self-hosted OFL faces, cache-busted, and listed in the offline precache
const faces = [
  ['"DM Mono"', '400', 'fonts/dm-mono-400.woff2'],
  ['"DM Mono"', '500', 'fonts/dm-mono-500.woff2'],
  ['"Roboto Condensed"', '400', 'fonts/roboto-condensed-400.woff2'],
  ['"Roboto Condensed"', '600', 'fonts/roboto-condensed-600.woff2'],
  ['"Roboto Condensed"', '700', 'fonts/roboto-condensed-700.woff2'],
  ['"Inter"', '400', 'fonts/inter-400.woff2'],
  ['"Inter"', '500', 'fonts/inter-500.woff2'],
  ['"Inter"', '600', 'fonts/inter-600.woff2'],
  ['"Inter"', '700', 'fonts/inter-700.woff2'],
];
assert.ok(!/fonts\.googleapis\.com/.test(css), 'theme css does not load Google Fonts');
assert.strictEqual((css.match(/font-display:\s*swap/g) || []).length, faces.length, 'font-display: swap on every face');
faces.forEach(([family, weight, file]) => {
  const rel = '../' + file + '?v=' + EXPECTED_APP_BUILD;
  assert.ok(css.includes('font-family: ' + family), 'family ' + family);
  assert.ok(css.includes('font-weight: ' + weight), 'weight ' + weight);
  assert.ok(css.includes('url("' + rel + '")'), 'versioned url ' + rel);
  assert.ok(fs.existsSync(path.join(ROOT, file)), file + ' exists');
  assert.ok(sw.includes(file + '?v=' + EXPECTED_APP_BUILD), 'service worker precaches ' + file);
});
assert.ok(sw.includes('css/fc-theme.css?v=' + EXPECTED_APP_BUILD), 'service worker precaches the theme stylesheet');
const ofl = fs.readFileSync(path.join(ROOT, 'fonts', 'OFL.txt'), 'utf8');
assert.ok(/SIL Open Font License, Version 1\.1/.test(ofl), 'OFL 1.1');
assert.ok(/Inter Project Authors/.test(ofl) && /DM Mono Project Authors/.test(ofl) && /Roboto/.test(ofl), 'OFL names all three families');

// 8. T2: intent styling is classes, and DMF-68C rows A–W keep their ids
const fcJs = fs.readFileSync(path.join(ROOT, 'js/modules/field-control.js'), 'utf8');
const intentFn = fcJs.slice(fcJs.indexOf('function fcSetIntent'), fcJs.indexOf('function startFC_Session'));
assert.ok(intentFn.includes('classList.toggle'), 'fcSetIntent toggles a class');
assert.ok(!/style\.borderColor/.test(intentFn) && !/style\.background/.test(intentFn), 'fcSetIntent does not write border/background');
'ABCDEFGHIJKLMNOPQRSTUVW'.split('').forEach(letter => {
  assert.ok(html.includes('id="nuc_' + letter + '"'), 'row ' + letter);
});

console.log('fc-theme: ok (' + selectors.length + ' rules)');
