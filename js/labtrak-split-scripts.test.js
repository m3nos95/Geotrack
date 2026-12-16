'use strict';
// Guards for split-out LabTrak scripts (js/core, js/modules, config).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const {
  ROOT, EXPECTED_APP_BUILD, EXPECTED_BORELOG_BUILD,
  readLabtrakHtml, readLabtrakSource, splitScripts, lazyMarkers,
} = require('./test-support/labtrak-source');

const html = readLabtrakHtml();
const source = readLabtrakSource();

// 1. Build strings live in one place.
assert.ok(html.includes(`const APP_BUILD = '${EXPECTED_APP_BUILD}';`), 'APP_BUILD matches test-support');
assert.ok(source.includes(`const BORELOG_BUILD = '${EXPECTED_BORELOG_BUILD}';`), 'BORELOG_BUILD unchanged');

// 2. Every split-out script exists, parses, is cache-busted with APP_BUILD, and is
//    a classic script (no ES module syntax; inline onclick handlers need globals).
const scripts = splitScripts(html);
const seen = new Set();
for (const s of scripts) {
  const file = path.join(ROOT, s.file);
  assert.ok(fs.existsSync(file), `${s.file} exists`);
  assert.ok(!seen.has(s.file), `${s.file} is loaded once`);
  seen.add(s.file);
  assert.strictEqual(s.version, EXPECTED_APP_BUILD, `${s.file} ?v= must equal APP_BUILD`);
  const body = fs.readFileSync(file, 'utf8');
  assert.ok(!/<\/script/i.test(body), `${s.file} has no </script>`);
  assert.ok(!/^\s*(import|export)\s/m.test(body), `${s.file} is a classic script`);
  execFileSync(process.execPath, ['--check', file]);
}
assert.ok(seen.has('js/modules/borelog-store.js'), 'js/modules/borelog-store.js is loaded');
assert.ok(seen.has('js/modules/contrak.js'), 'js/modules/contrak.js is loaded');
assert.ok(seen.has('js/modules/maptrak.js'), 'js/modules/maptrak.js is loaded');
assert.ok(seen.has('js/modules/concrete.js'), 'js/modules/concrete.js is loaded');
assert.ok(seen.has('js/modules/mix-designs.js'), 'js/modules/mix-designs.js is loaded');
assert.ok(seen.has('js/modules/sources.js'), 'js/modules/sources.js is loaded');
assert.ok(seen.has('js/modules/admin.js'), 'js/modules/admin.js is loaded');
assert.ok(seen.has('js/modules/samples.js'), 'js/modules/samples.js is loaded');
assert.ok(seen.has('js/modules/soil-lab.js'), 'js/modules/soil-lab.js is loaded');
assert.ok(seen.has('config/tenant.js'), 'config/tenant.js is loaded');
assert.ok(seen.has('js/core/helpers.js'), 'js/core/helpers.js is loaded');
assert.ok(seen.has('js/core/data.js'), 'js/core/data.js is loaded');
assert.ok(seen.has('js/core/supabase.js'), 'js/core/supabase.js is loaded');
assert.ok(seen.has('js/core/sync.js'), 'js/core/sync.js is loaded');
assert.ok(seen.has('js/core/theme.js'), 'js/core/theme.js is loaded');
assert.ok(seen.has('js/core/auth.js'), 'js/core/auth.js is loaded');
assert.ok(seen.has('js/core/approvals.js'), 'js/core/approvals.js is loaded');
assert.ok(seen.has('js/core/offline.js'), 'js/core/offline.js is loaded');

assert.ok(seen.has('js/core/lazy.js'), 'js/core/lazy.js is loaded');

// Lazy modules (js/core/lazy.js) are loaded by the registry instead of a script tag.
for (const l of lazyMarkers(html)) {
  assert.ok(!seen.has(l.file), l.file + ' is lazy, not script-tagged');
  assert.ok(fs.existsSync(path.join(ROOT, l.file)), l.file + ' exists');
  execFileSync(process.execPath, ['--check', path.join(ROOT, l.file)]);
  seen.add(l.file);
}

// 3. Nothing under js/core, js/modules or config is orphaned (on disk but not loaded).
for (const dir of ['js/core', 'js/modules', 'config']) {
  const abs = path.join(ROOT, dir);
  if (!fs.existsSync(abs)) continue;
  for (const f of fs.readdirSync(abs).filter(n => n.endsWith('.js'))) {
    assert.ok(seen.has(`${dir}/${f}`), `${dir}/${f} is referenced from deldot-sampletrack.html`);
  }
}

// 4. Reassembled source still has exactly one APP_BUILD / BORELOG_BUILD declaration.
assert.strictEqual((source.match(/const APP_BUILD = '/g) || []).length, 1);
assert.strictEqual((source.match(/const BORELOG_BUILD = '/g) || []).length, 1);

console.log(`labtrak-split-scripts: ${scripts.length} split script(s) OK`);
