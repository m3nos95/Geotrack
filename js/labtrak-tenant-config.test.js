'use strict';
// Step 10: per-customer config. config/tenant.js holds the DelDOT values, loads before every
// other app script, and the converted code reads LT_TENANT instead of hard-coding DelDOT.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { ROOT, EXPECTED_APP_BUILD, readLabtrakHtml } = require('./test-support/labtrak-source');

const html = readLabtrakHtml();
const tenantSrc = fs.readFileSync(path.join(ROOT, 'config/tenant.js'), 'utf8');

// 1. tenant.js is the first external script and is cache-busted with APP_BUILD.
const firstSrc = html.match(/<script src="([^"]+)"><\/script>/);
assert.strictEqual(firstSrc[1], 'config/tenant.js?v=' + EXPECTED_APP_BUILD, 'config/tenant.js loads before every other app script');
assert.ok(html.indexOf('ltTenantApply(document)') > 0, 'markup is painted from the tenant');
const sw = fs.readFileSync(path.join(ROOT, 'labtrak-sw.js'), 'utf8');
assert.ok(sw.includes("'config/tenant.js?v=" + EXPECTED_APP_BUILD + "'"), 'service worker precaches config/tenant.js');

// 2. The DelDOT values are exactly what the page used to hard-code.
const ctx = { document: { title: '' } };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(tenantSrc, ctx);
const T = ctx.LT_TENANT;
assert.strictEqual(T.agencyShort, 'DelDOT');
assert.strictEqual(T.agencyName, 'Delaware Department of Transportation');
assert.strictEqual(ctx.document.title, 'DelDOT LabTrak — Materials & Research Lab');
assert.strictEqual(T.logo.pdf, 'psa/assets/deldot-logo.png');
assert.ok(/^data:image\/svg\+xml,/.test(T.logo.lockup), 'lockup is the SVG data URL');
assert.strictEqual(T.specs.compactionMinPct, 95);
assert.strictEqual(T.specs.hilfOversizePcf, 130);
assert.ok(/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(T.supabase.url), 'supabase url');
assert.ok(/^eyJ/.test(T.supabase.anonKey), 'supabase anon key');
assert.strictEqual(T.reportAgencyHtml, 'MATERIALS AND RESEARCH LABORATORY<br>DELAWARE DEPARTMENT OF TRANSPORTATION<br>DOVER, DELAWARE (302) 760-2400');
assert.strictEqual(T.forms.soilAnalysis.banner, 'Form LB-44 (Rev 5/2003)<br>Doc # 55-08/04/07/20');
assert.strictEqual(T.forms.compression.footer, 'DMP-15 (REV 10/2022)');
assert.deepStrictEqual(Object.keys(T.specs.soilSieveNests), ['deldot_two_split', 'single_stack']);
assert.ok(T.specs.aggTypes['57'] && T.specs.aggTypes.fine, 'agg spec table');
assert.strictEqual(ctx.ltTenantText('Note for {agencyShort}'), 'Note for DelDOT');
assert.ok(!/LT_TENANT\s*=\s*Object\.freeze/.test(tenantSrc), 'tables stay plain objects (callers clone them)');

// 3. Converted files no longer hard-code the agency. Known leftovers are listed in the PR.
const ALLOWED = [/DelDOT Historical Family/, /DelDOT BoreLog/, /DelDOT Two-Split/, /DelDOT staff who can read mixes/];
const files = ['deldot-sampletrack.html']
  .concat(fs.readdirSync(path.join(ROOT, 'js/core')).map(f => 'js/core/' + f))
  .concat(fs.readdirSync(path.join(ROOT, 'js/modules')).map(f => 'js/modules/' + f)
    .filter(f => !/(r18-app|proctor|maptrak|borelog-store)\.js$/.test(f)));
const leaks = [];
for (const f of files) {
  fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n').forEach((line, i) => {
    if (!/DelDOT|Delaware|DELAWARE/.test(line)) return;
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
    if (ALLOWED.some(re => re.test(line))) return;
    leaks.push(f + ':' + (i + 1) + ': ' + line.trim().slice(0, 120));
  });
}
assert.deepStrictEqual(leaks, [], 'hard-coded agency text in converted files');
for (const v of ['qlwaqdlldldyoshyglmu', "placeholder:'95'", '(130 - maxDry)', 'psa/assets/deldot-logo.png']) {
  for (const f of files.concat(['js/modules/r18-app.js', 'js/modules/proctor.js'])) {
    assert.ok(!fs.readFileSync(path.join(ROOT, f), 'utf8').includes(v), f + ' still hard-codes ' + v);
  }
}
console.log('labtrak-tenant-config ok');
