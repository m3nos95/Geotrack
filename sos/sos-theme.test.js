'use strict';
// Source of Supply chrome matches LabTrak tokens. The letter / print / PDF stay paper.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const {
  ROOT, EXPECTED_APP_BUILD, EXPECTED_BORELOG_BUILD, readLabtrakSource,
} = require('../js/test-support/labtrak-source');

const SOS_THEME_BUILD = '2026.12.81-qr-sticker-select';
const css = fs.readFileSync(path.join(ROOT, 'sos', 'sos.css'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'deldot-sos.html'), 'utf8');
const exportJs = fs.readFileSync(path.join(ROOT, 'sos', 'letter-export.js'), 'utf8');
const app = fs.readFileSync(path.join(ROOT, 'sos', 'sos-app.js'), 'utf8');
const sampletrack = readLabtrakSource();
const contrakApp = fs.readFileSync(path.join(ROOT, 'psa', 'psa-app.js'), 'utf8');
const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
const printStart = noComments.indexOf('@media print');
assert.ok(printStart > 0, 'sos.css has a print block');
const screenCss = noComments.slice(0, printStart);
const printCss = noComments.slice(printStart);
const letterDocMatch = screenCss.match(/(?:^|\n)\s*\.letter-doc\s*\{[^}]+\}/);
assert.ok(letterDocMatch, '.letter-doc paper rule present');
const letterDocRule = letterDocMatch[0];

// 1. cache-bust the SoS stylesheet; leave letter-export / ConTrak / LabTrak / BoreLog stamps
assert.ok(html.includes('sos/sos.css?v=' + SOS_THEME_BUILD), 'deldot-sos.html cache-busts sos.css');
assert.ok(sampletrack.includes('sos/sos.css?v=' + SOS_THEME_BUILD), 'PM letter iframe uses the themed sos.css');
assert.ok(/letter-export\.js\?v=2026.12.81-qr-sticker-select/.test(html), 'print/PDF script stamp unchanged');
assert.ok(contrakApp.includes('CONTRAK_BUILD = "2026.12.09-open"'), 'CONTRAK_BUILD unchanged');
assert.ok(sampletrack.includes(`APP_BUILD = '${EXPECTED_APP_BUILD}'`), 'LabTrak APP_BUILD unchanged');
assert.ok(sampletrack.includes(`BORELOG_BUILD = '${EXPECTED_BORELOG_BUILD}'`), 'LabTrak BORELOG_BUILD unchanged');
assert.strictEqual(EXPECTED_BORELOG_BUILD, '2026.12.09-drive');

// 2. LabTrak tokens on chrome (navy, orange, pills)
assert.ok(/--bg:\s*#041428/.test(screenCss), 'navy page background');
assert.ok(/--surface:\s*#071e3a/.test(screenCss), 'navy surface');
assert.ok(/--accent:\s*#f77706/.test(screenCss), 'LabTrak orange');
assert.ok(/--accent-2:\s*#ff8d2a/.test(screenCss), 'LabTrak orange-2');
assert.ok(/--gold:\s*#ffb15a/.test(screenCss), 'LabTrak gold labels');
assert.ok(/--value:\s*#9cc8ff/.test(screenCss), 'blue entered values');
assert.ok(/--radius-pill:\s*999px/.test(screenCss), 'rounded pills');
assert.ok(/'Inter'/.test(screenCss) && /'Roboto Condensed'/.test(screenCss) && /'DM Mono'/.test(screenCss),
  'LabTrak font stack');
assert.ok(html.includes('family=Inter') && html.includes('family=Roboto+Condensed') && html.includes('family=DM+Mono'),
  'SoS loads LabTrak fonts');
assert.ok(!/IBM\+Plex/.test(html), 'SoS dropped IBM Plex');
assert.ok(/\.btn-primary \{[^}]*background:\s*var\(--accent-2\)/.test(screenCss), 'primary buttons are orange');
assert.ok(/\.btn \{[^}]*border-radius:\s*var\(--radius-pill\)/.test(screenCss), 'buttons are pills');
assert.ok(/\.tab\.active \{[^}]*background:\s*var\(--accent-2\)/.test(screenCss), 'active tabs are orange pills');
assert.ok(/\.tabs \{[^}]*flex-shrink:\s*0/.test(screenCss), 'tab strip does not collapse in the left column');
assert.ok(/\.tabs \{[^}]*flex-wrap:\s*wrap/.test(screenCss), 'tab strip wraps so APL / Chart stays visible');
assert.ok(/\.letter-panel-header \{[^}]*flex-wrap:\s*wrap/.test(screenCss), 'letter toolbar wraps instead of clipping Highlight');
assert.ok(/\.import-zone \{[^}]*border:\s*2px dashed var\(--border\)/.test(screenCss), 'drop zone is dashed chrome');
assert.ok(/\.topbar \{[^}]*background:\s*var\(--bg\)/.test(screenCss), 'header is LabTrak navy');
assert.ok(/\.main-panel \{[^}]*background:\s*var\(--bg\)/.test(screenCss), 'left panel is LabTrak navy');

// 3. letter preview stays paper — not a LabTrak tile
assert.ok(/background:\s*#fff/.test(letterDocRule), 'on-screen letter is white paper');
assert.ok(/color:\s*#111/.test(letterDocRule), 'on-screen letter is black ink');
assert.ok(/Times New Roman/.test(letterDocRule), 'on-screen letter is Times');
assert.ok(/color-scheme:\s*light/.test(letterDocRule), 'letter does not inherit dark widgets');
assert.ok(!/#041428|#f77706|#ff8d2a/.test(letterDocRule), 'letter rule does not use LabTrak chrome colors');

// 4. print / PDF / Word stay paper (letter-export.js is the printed letter)
assert.ok(/Times New Roman/.test(exportJs), 'printed letter is Times');
assert.ok(/color:\s*#111/.test(exportJs), 'printed letter is black ink');
assert.ok(!/#041428|#f77706|#ff8d2a|--lt-/.test(exportJs), 'print/PDF CSS is not LabTrak chrome');
assert.ok(/printLetterCss\(\)/.test(app), 'Print / PDF uses letter-export, not the chrome stylesheet');
assert.ok(/@media \(max-width: 900px\)/.test(screenCss), 'narrow viewports stack the letter under the form');
assert.ok(/background:\s*#fff !important/.test(printCss), 'print forces white paper behind the letter');
assert.ok(/color:\s*#111 !important/.test(printCss), 'print forces black ink');

// 5. classic scripts only; GeoTrak stays under geotrak/; SoS is not bundled
assert.ok(!/<script[^>]*type=["']module["']/.test(html), 'no module scripts');
assert.ok(!/<script[^>]*type=["']module["']/.test(html) && /<script src="sos\//.test(html), 'classic script src files');
assert.ok(!fs.existsSync(path.join(ROOT, 'sos', 'package.json')), 'no sos bundler package.json');
assert.ok(!/geotrak\//.test(html) || /href="geotrak\/"/.test(html), 'GeoTrak link stays a granted app');
assert.ok(!/guideVoice|Speak/.test(html), 'Speak stays off Source of Supply');
assert.ok(!/lt-theme\.css|fc-theme\.css/.test(html), 'SoS does not load LabTrak/FC theme sheets');

console.log('OK sos-theme: chrome LabTrak, letter paper, stamp ' + SOS_THEME_BUILD);
