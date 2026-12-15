'use strict';
// CI net for the LabTrak service worker: a real file at repo root, baked APP_BUILD,
// required precache (HTML + every local script/CSS/font with the page's ?v=), no blob
// register, and no intercept of GeoTrak / ConTrak / BoreLog. Node only — no Chrome.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const {
  ROOT, EXPECTED_APP_BUILD, EXPECTED_BORELOG_BUILD, readLabtrakHtml, readLabtrakSource,
} = require('./test-support/labtrak-source');

const swPath = path.join(ROOT, 'labtrak-sw.js');
assert.ok(fs.existsSync(swPath), 'labtrak-sw.js exists at repo root');
execFileSync(process.execPath, ['--check', swPath]);
const sw = fs.readFileSync(swPath, 'utf8');
const html = readLabtrakHtml();

assert.ok(!/^\s*import\s/m.test(sw), 'labtrak-sw.js has no import');
assert.ok(!/^\s*export\s/m.test(sw), 'labtrak-sw.js has no export');
assert.ok(!/\bimportScripts\s*\(/.test(sw), 'labtrak-sw.js has no importScripts');

assert.ok(sw.includes("APP_BUILD = '" + EXPECTED_APP_BUILD + "'"),
  'worker APP_BUILD equals EXPECTED_APP_BUILD');
assert.ok(/CACHE\s*=\s*'labtrak-'\s*\+\s*APP_BUILD/.test(sw),
  'cache name includes APP_BUILD, not a bare labtrak-v1');
assert.ok(!/CACHE\s*=\s*'labtrak-v1'/.test(sw), 'must not use unversioned labtrak-v1 cache');

assert.ok(sw.includes("'deldot-sampletrack.html'"), 'precache includes deldot-sampletrack.html');
assert.ok(sw.includes("'index.html'"), 'precache includes index.html');

const localScripts = [];
html.replace(/<script src="((?:js|config)\/[^"]+)"><\/script>/g, (_, src) => {
  localScripts.push(src);
  return _;
});
assert.ok(localScripts.length >= 14, 'expected local <script src> tags, got ' + localScripts.length);
localScripts.forEach(src => {
  assert.ok(sw.includes("'" + src + "'") || sw.includes('"' + src + '"'),
    'precache includes local script ' + src);
});

['css/labtrak.css', 'css/motion.css', 'css/lt-theme.css', 'css/fc-theme.css', 'css/r18-checklists.css'].forEach(file => {
  const tagged = file + '?v=' + EXPECTED_APP_BUILD;
  assert.ok(html.includes(tagged), 'page links ' + tagged);
  assert.ok(sw.includes(tagged), 'precache includes ' + tagged);
});

const fonts = [
  'fonts/dm-mono-400.woff2',
  'fonts/dm-mono-500.woff2',
  'fonts/roboto-condensed-400.woff2',
  'fonts/roboto-condensed-600.woff2',
  'fonts/roboto-condensed-700.woff2',
  'fonts/inter-400.woff2',
  'fonts/inter-500.woff2',
  'fonts/inter-600.woff2',
  'fonts/inter-700.woff2',
];
assert.strictEqual(fonts.length, 9, 'nine self-hosted fonts');
fonts.forEach(file => {
  const tagged = file + '?v=' + EXPECTED_APP_BUILD;
  assert.ok(sw.includes(tagged), 'precache includes ' + tagged);
  assert.ok(fs.existsSync(path.join(ROOT, file)), file + ' exists');
});

const fetchIdx = sw.indexOf("addEventListener('fetch'");
assert.ok(fetchIdx > 0, 'fetch handler present');
const fetchHandler = sw.slice(fetchIdx);
['geotrak/', 'psa/', 'deldot-borelog'].forEach(frag => {
  const i = fetchHandler.indexOf(frag);
  assert.ok(i >= 0, 'fetch handler mentions ' + frag);
  const after = fetchHandler.slice(i);
  const ret = after.indexOf('return');
  const respond = after.indexOf('respondWith');
  assert.ok(ret >= 0 && (respond < 0 || ret < respond),
    'fetch handler returns before respondWith for ' + frag);
});

const registers = html.match(/navigator\.serviceWorker\.register\s*\([^)]*\)/g) || [];
assert.strictEqual(registers.length, 1, 'exactly one serviceWorker.register call, got: ' + registers.join(' | '));
assert.ok(
  /register\(\s*'labtrak-sw\.js\?v='\s*\+\s*APP_BUILD\s*,\s*\{\s*scope:\s*'\.\/'\s*\}\s*\)/.test(html),
  "register is labtrak-sw.js?v=' + APP_BUILD with scope: './'"
);
assert.ok(!html.includes("register('#')") && !html.includes('register("#")'),
  'HTML must not register("#")');
assert.ok(!html.includes('new Blob([swCode]'), 'HTML must not blob-register a worker');
assert.ok(!/createObjectURL\([^)]*\)\s*;?\s*\n\s*navigator\.serviceWorker\.register/.test(html),
  'createObjectURL must not be used to register a worker');
assert.ok(!html.includes('const swCode'), 'inline swCode template is gone');

assert.ok(readLabtrakSource().includes("BORELOG_BUILD = '" + EXPECTED_BORELOG_BUILD + "'"),
  "BORELOG_BUILD stays '" + EXPECTED_BORELOG_BUILD + "'");
assert.strictEqual(EXPECTED_BORELOG_BUILD, '2026.12.09-drive');

console.log('labtrak-sw: ok (scripts=' + localScripts.length + ', fonts=' + fonts.length + ')');
