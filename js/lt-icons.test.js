'use strict';
// LabTrak icon set: js/lt-icons.js loads (Node and page), every icon the app references
// (<i class="lti lti-NAME">, LTIcons.svg('NAME'), data-lti="NAME", LTIcons.i('NAME')) exists in the set,
// every icon is drawn with currentColor-friendly stroke markup, it is linked once with the build tag and
// is in the offline file list, and the licence notice is in the repo.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { ROOT, EXPECTED_APP_BUILD, readLabtrakHtml } = require('./test-support/labtrak-source');

const icons = require('./lt-icons.js');
assert.ok(icons.names().length >= 100, 'icon set loaded: ' + icons.names().length);
for (const n of icons.names()) {
  assert.ok(/^[a-z0-9-]+$/.test(n), 'icon name ' + n);
  const s = icons.svg(n);
  assert.ok(s.startsWith('<svg') && s.includes('stroke="currentColor"') && s.includes('viewBox="0 0 24 24"'), n + ' is a currentColor stroke svg');
  assert.ok(!/fill="#|stroke="#|<image|<img/i.test(icons.ICONS[n]), n + ' has no hard-coded colour or raster');
}
for (const n of ['nuclear-gauge', 'sieve', 'core-drill', 'road', 'compaction', 'hammer', 'cylinder', 'clipboard-check', 'flask-conical', 'mountain', 'shovel']) {
  assert.ok(icons.has(n), 'purpose icon present: ' + n);
}
assert.ok(!icons.has('scale'), 'no scale icon: density work uses the gauge');
assert.ok(icons.css().includes('.lti-nuclear-gauge{'), 'css rules are generated for every icon');

const files = ['deldot-sampletrack.html', 'js/modules/field-control.js', 'js/modules/proctor.js', 'js/modules/r18-app.js',
  'js/modules/r18-checklists-ui.js', 'js/r18-checklists.js', 'js/r18-methods.js',
  'js/modules/concrete.js', 'js/modules/mix-designs.js', 'js/modules/sources.js',
  'js/modules/admin.js', 'js/modules/samples.js', 'js/modules/soil-lab.js',
  'config/tenant.js', 'js/core/helpers.js', 'js/core/data.js', 'js/core/supabase.js', 'js/core/sync.js', 'js/core/theme.js', 'js/core/auth.js', 'js/core/approvals.js', 'js/core/offline.js'];
const used = new Map();
const add = (n, f) => { if (!used.has(n)) used.set(n, new Set()); used.get(n).add(f); };
for (const f of files) {
  const t = fs.readFileSync(path.join(ROOT, f), 'utf8');
  let m;
  const classRe = /(?<![\w-])lti-([a-z0-9-]+)/g;
  while ((m = classRe.exec(t))) { if (!['lg', 'xl', 'svg', 'tile'].includes(m[1])) add(m[1], f); }
  const callRe = /LTIcons\.(?:svg|i)\(\s*'([a-z0-9-]+)'/g;
  while ((m = callRe.exec(t))) add(m[1], f);
  const dataRe = /data-lti="([a-z0-9-]+)"/g;
  while ((m = dataRe.exec(t))) add(m[1], f);
  const icRe = /\bic:\s*'([a-z0-9-]+)'/g;
  while ((m = icRe.exec(t))) add(m[1], f);
}
assert.ok(used.size >= 40, 'the app references many icons: ' + used.size);
for (const [n, fs_] of used) assert.ok(icons.has(n), 'icon "' + n + '" is used in ' + [...fs_].join(', ') + ' but missing from js/lt-icons.js');

const html = readLabtrakHtml();
const tag = '<script src="js/lt-icons.js?v=' + EXPECTED_APP_BUILD + '"></script>';
assert.strictEqual(html.split(tag).length - 1, 1, 'lt-icons.js linked once with ?v=APP_BUILD');
assert.ok(html.indexOf(tag) < html.indexOf('window._scriptsReady'), 'icons load before the page scripts');
assert.ok(fs.readFileSync(path.join(ROOT, 'labtrak-sw.js'), 'utf8').includes("'js/lt-icons.js?v=" + EXPECTED_APP_BUILD + "'"), 'icon module is in the offline file list');
assert.ok(/Lucide/.test(fs.readFileSync(path.join(ROOT, 'THIRD_PARTY_NOTICES.md'), 'utf8')), 'Lucide licence notice present');
// no picture emoji left as icons in markup the app builds as HTML (text-only toasts / <option> text are allowed)
const markup = html.split('\n').filter(l => /<(button|div|span|td|th|label|a)\b/.test(l) && !/<option|showToast|alert\(|confirm\(/.test(l)).join('\n');
const picto = markup.match(/[\u{1F300}-\u{1FAFF}]/gu) || [];
assert.ok(picto.length <= 40, 'few picture emoji remain in HTML markup: ' + picto.length);
console.log('lt-icons ok: ' + icons.names().length + ' icons, ' + used.size + ' in use');
