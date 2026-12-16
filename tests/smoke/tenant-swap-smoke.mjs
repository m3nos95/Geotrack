#!/usr/bin/env node
// Step 10: swap config/tenant.js for a fake agency and check the page shows it with no DelDOT
// leaking into the converted spots. Also checks the real (DelDOT) config paints the same values
// the page used to hard-code. Headless Chrome, hermetic. SKIP when Chrome is missing.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert';
import { fileURLToPath } from 'node:url';
import { withLabtrakPage, findChrome } from './cdp-page.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.env.LABTRAK_ROOT || path.join(here, '..', '..'));
if (!findChrome()) { console.log('SKIP tenant-swap-smoke: no Chrome'); process.exit(0); }

export const FAKE_LOCKUP = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 227 63"><rect width="227" height="63" fill="#0a5"/><text x="10" y="44" font-size="38" fill="#fff" font-family="sans-serif">ACME</text></svg>');

export function fakeTenantSource(real) {
  let s = real.replace(/lockup: "[^"]*"/, 'lockup: ' + JSON.stringify(FAKE_LOCKUP));
  const swaps = [
    ['DelDOT', 'AcmeDOT'], ['Delaware', 'Acmeland'], ['DELAWARE', 'ACMELAND'], ['Dover', 'Acmeton'], ['DOVER', 'ACMETON'], [', DE', ', AC'],
    ['(302) 760-2400', '(555) 010-0000'], ['DMF-68C', 'AC-68X'], ['LB-68', 'AC-68'], ['LB-44', 'AC-44'],
    ['DMF-13', 'AC-13'], ['DMP-15', 'AC-15'], ['deldot-logo.png', 'acme-logo.png'], ['you@delaware.gov', 'you@acme.gov'],
    ['compactionMinPct: 95', 'compactionMinPct: 97'], ['hilfOversizePcf: 130', 'hilfOversizePcf: 135'],
  ];
  for (const [a, b] of swaps) s = s.split(a).join(b);
  return s;
}

// A copy of the site whose config/ folder holds the fake tenant; everything else is a symlink.
export function makeFakeRoot(realRoot) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lt-tenant-'));
  for (const e of fs.readdirSync(realRoot)) {
    if (e === 'config' || e === '.git') continue;
    fs.symlinkSync(path.join(realRoot, e), path.join(dir, e));
  }
  fs.mkdirSync(path.join(dir, 'config'));
  for (const e of fs.readdirSync(path.join(realRoot, 'config'))) {
    if (e !== 'tenant.js') fs.symlinkSync(path.join(realRoot, 'config', e), path.join(dir, 'config', e));
  }
  fs.writeFileSync(path.join(dir, 'config', 'tenant.js'), fakeTenantSource(fs.readFileSync(path.join(realRoot, 'config', 'tenant.js'), 'utf8')));
  return dir;
}

const probe = String.raw`(() => {
  const strip = el => {
    const c = el.cloneNode(false);
    [...c.attributes].forEach(a => { if (a.name.startsWith('data-lt-') || a.name === 'src') c.removeAttribute(a.name); });
    return c.outerHTML + (el.getAttribute('data-lt-text') || el.getAttribute('data-lt-lead') ? el.textContent : '');
  };
  const painted = [...document.querySelectorAll('[data-lt-alt],[data-lt-placeholder],[data-lt-value],[data-lt-text],[data-lt-lead],[data-lt-src]')];
  return JSON.stringify({
    title: document.title,
    painted: painted.map(strip),
    alts: [...document.querySelectorAll('.labtrak-lockup')].map(i => i.alt),
    sideSrc: (document.querySelector('.r18-side-logo') || {}).src || '',
    headSrc: (document.querySelector('.r18-header-logo') || {}).src || '',
    fcBrand: [...document.querySelectorAll('.fc-brand')].map(e => e.firstChild && e.firstChild.nodeValue),
    authPh: document.getElementById('authEmail').placeholder,
    sbUrl: document.getElementById('sbUrl').value,
    banner: ddRptBanner('SOIL ANALYSIS REPORT', LT_TENANT.forms.soilAnalysis.banner),
    footer: LT_TENANT.forms.soilAnalysis.footer + ' ' + LT_TENANT.forms.compression.footer,
    agency: DD_RPT_AGENCY,
    email: buildReportEmailBody({ contract: 'T1' }, {}, 'Soil', true),
    help: HELP_FIELD_REGISTRY.fc_s_testno.body + ' ' + HELP_FIELD_REGISTRY.ci_contract.body,
    compaction: LT_TENANT.specs.compactionMinPct,
    hilf: fcHilfCorrectedMaxDry(120, 20),
    fcRequired: (typeof fcResultFromRecord === 'function' && typeof mapDensityCompactionPct === 'function') ? null : null,
    lab: (typeof LAB_SPEC_STORAGE_KEY !== 'undefined') ? DEFAULT_SOIL_SIEVE_NESTS.deldot_two_split.label : '',
  });
})()`;

async function run(r) {
  const res = await withLabtrakPage(r, async ({ evaluate }) => evaluate(probe), { allowNetwork: false, settleMs: 4000 });
  return { data: JSON.parse(res.value), res };
}

const real = await run(root);
const d = real.data;
assert.strictEqual(d.title, 'DelDOT LabTrak — Materials & Research Lab');
assert.ok(d.alts.length >= 5 && d.alts.every(a => a === 'DelDOT'), 'lockup alt is DelDOT');
assert.ok(d.fcBrand.every(t => t === 'DelDOT LabTrak'), 'fc brand');
assert.strictEqual(d.authPh, 'you@delaware.gov');
assert.ok(/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(d.sbUrl), 'sbUrl default');
assert.ok(d.sideSrc.startsWith('data:image/svg+xml,') && d.sideSrc === d.headSrc, 'r18 logos painted');
assert.ok(d.banner.includes('Form LB-44 (Rev 5/2003)') && d.banner.includes('DELAWARE DEPARTMENT OF TRANSPORTATION'), 'DelDOT banner');
assert.strictEqual(d.hilf, Math.round((120 + 0.2 * (130 - 120)) * 10) / 10);

const fakeRoot = makeFakeRoot(root);
let fake;
try { fake = await run(fakeRoot); } finally { fs.rmSync(fakeRoot, { recursive: true, force: true }); }
const f = fake.data;
const LEAK = /DelDOT|Delaware|DELAWARE|Dover|DOVER|LB-44|DMP-15|DMF-13|DMF-68C|760-2400/;
assert.strictEqual(f.title, 'AcmeDOT LabTrak — Materials & Research Lab');
assert.ok(f.alts.every(a => a === 'AcmeDOT'), 'fake lockup alt');
assert.ok(f.fcBrand.every(t => t === 'AcmeDOT LabTrak'), 'fake fc brand');
assert.strictEqual(f.authPh, 'you@acme.gov');
assert.strictEqual(f.sideSrc, FAKE_LOCKUP, 'fake lockup painted');
assert.ok(f.banner.includes('Form AC-44 (Rev 5/2003)') && f.banner.includes('ACMELAND DEPARTMENT OF TRANSPORTATION') && f.banner.includes('alt="AcmeDOT"'), 'fake banner');
assert.ok(f.footer.includes('AC-44') && f.footer.includes('AC-15'), 'fake form numbers');
assert.ok(f.email.includes('AcmeDOT LabTrak'), 'fake email');
assert.ok(f.help.includes('AcmeDOT'), 'fake help text');
assert.strictEqual(f.compaction, 97);
assert.strictEqual(f.hilf, Math.round((120 + 0.2 * (135 - 120)) * 10) / 10, 'hilf uses tenant pcf');
for (const [k, v] of Object.entries(f)) {
  const text = Array.isArray(v) ? v.join('\n') : String(v);
  assert.ok(!LEAK.test(text), 'DelDOT leaked in ' + k + ': ' + (text.match(LEAK) || [''])[0]);
}
assert.deepStrictEqual(fake.res.errors || [], [], 'no page errors with the fake tenant');
console.log('PASS tenant-swap-smoke: painted=' + f.painted.length + ' title="' + f.title + '"');
