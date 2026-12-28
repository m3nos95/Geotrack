'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { readLabtrakSource } = require('./test-support/labtrak-source');

const root = path.join(__dirname, '..');
const html = readLabtrakSource();
const sql = fs.readFileSync(path.join(root, 'supabase/migrations/20261119_supplier_profiles.sql'), 'utf8');

assert.ok(/id="ctab-company"/.test(html), 'Company tab exists');
assert.ok(/id="csub-company"/.test(html), 'Company panel exists');
assert.ok(/id="supplierProfileEditor"/.test(html), 'supplier edit form is wrapped');
assert.ok(/id="supplierProfileDirectory"/.test(html), 'staff directory exists');
assert.ok(/id="supplierProfileList"/.test(html), 'staff profile list exists');
assert.ok(/id="supplierProfileSheet"/.test(html), 'staff profile sheet exists');
assert.ok(/function renderSupplierCompanyTab/.test(html));
assert.ok(/function paintSupplierProfileDirectory/.test(html));
assert.ok(/function openSupplierProfileRow/.test(html));
assert.ok(/mixCompaniesBtn\.style\.display = \(!supplier && mixDesignCanReview\(\)\) \? '' : 'none'/.test(html),
  'Companies button inside Mixes is shown to mix reviewers');
assert.ok(/if \(tab === 'company'\)\s+renderSupplierCompanyTab\(\)/.test(html));
assert.ok(/if \(typeof applyMixDesignChrome === 'function'\) applyMixDesignChrome\(\)/.test(html),
  'Company tab is shown as soon as concrete opens');
assert.ok(/if \(currentUser\?\.role !== 'supplier'\)/.test(html), 'only a supplier can save a profile');
assert.ok(/The plant fills in its own company profile/.test(html));

const readBlock = html.slice(
  html.indexOf('function supplierProfileReadBlock'),
  html.indexOf('function deldotLockupSrc')
);
assert.ok(readBlock.includes("['Company', profile.companyName]"));
assert.ok(readBlock.includes("['Address', profile.address]"));
assert.ok(readBlock.includes("['Phone', profile.phone]"));
assert.ok(readBlock.includes("['Email', profile.email]"));
assert.ok(readBlock.includes("['Primary contact', profile.contactName]"));
assert.ok(readBlock.includes("['Years in service'"));
assert.ok(readBlock.includes("['Note', profile.note]"));
assert.ok(readBlock.includes('profile.logoData') || readBlock.includes('supplierLogoSrc(profile.logoData)'));
assert.ok(!/Admin note|internal comment|plant_key/.test(readBlock), 'do not invent extra admin-only fields');

const paint = html.slice(
  html.indexOf('function paintSupplierProfileDirectory'),
  html.indexOf('async function renderSupplierCompanyTab')
);
assert.ok(paint.includes('_labtrakSourceState') && paint.includes("=== 'error'"),
  'staff list must not show a local-only directory when the lab database is down');
assert.ok(paint.includes('_supplierProfileTableReady === false'),
  'staff list tells them to run company profile SQL when the table is missing');
assert.ok(!/readSupplierProfileMap\(\)/.test(paint),
  'staff paint path does not read localStorage itself');

assert.ok(sql.includes('supplier_profiles_supplier_insert'));
assert.ok(sql.includes("public.st_current_role() = 'supplier'"));
assert.ok(sql.includes('supplier_profiles_mix_reader'));
assert.ok(/st_current_role\(\) IS NOT NULL\s+AND public\.st_current_role\(\) != 'supplier'/.test(sql));

const preStart = html.indexOf('id="labtrakSourceSql"');
const preEnd = html.indexOf('</pre>', preStart);
const preSql = require('fs').readFileSync(require('path').join(__dirname, '..', 'sql', 'labtrak-source.sql'), 'utf8');
assert.ok(preSql.includes('supplier_profiles_mix_reader'));
assert.ok(preSql.includes("st_current_role() != 'supplier'"));

function tabStub() {
  const tabs = {};
  const doc = {
    getElementById: function (id) {
      if (!tabs[id]) {
        tabs[id] = {
          style: { display: 'none' },
          classList: { toggle: function () {} }
        };
      }
      return tabs[id];
    },
    querySelector: function () { return { style: { display: 'none' } }; }
  };
  return { tabs, doc };
}

const chromeCtx = {
  currentUser: { role: 'admin' },
  document: tabStub().doc,
  mixLibraryStatus: 'all'
};
vm.createContext(chromeCtx);
vm.runInContext(
  'function mixDesignCanReview() { const role = currentUser?.role || ""; return role === "admin" || role === "section_admin" || role === "concrete"; }\n' +
  'function mixDesignCanSubmit() { return mixDesignCanReview() || currentUser?.role === "supplier"; }\n' +
  html.slice(html.indexOf('function applyMixDesignChrome'), html.indexOf('function refreshApprovedMixDropdown')) +
  '\nthis.applyMixDesignChrome = applyMixDesignChrome;',
  chromeCtx
);

['admin', 'section_admin', 'concrete'].forEach(function (role) {
  const stub = tabStub();
  chromeCtx.document = stub.doc;
  chromeCtx.currentUser = { role: role };
  chromeCtx.applyMixDesignChrome();
  assert.strictEqual(stub.tabs['ctab-company'].style.display, 'none', role + ' does not clutter main tab bar with Company');
  assert.strictEqual(stub.tabs['btnMixCompanies'].style.display, '', role + ' sees Companies button in Mixes');
});

const supplierStub = tabStub();
chromeCtx.document = supplierStub.doc;
chromeCtx.currentUser = { role: 'supplier' };
chromeCtx.applyMixDesignChrome();
assert.strictEqual(supplierStub.tabs['ctab-company'].style.display, '', 'supplier still sees Company tab');
assert.strictEqual(supplierStub.tabs['btnMixCompanies'].style.display, 'none', 'supplier does not need staff Companies button');

const labStub = tabStub();
chromeCtx.document = labStub.doc;
chromeCtx.currentUser = { role: 'lab' };
chromeCtx.applyMixDesignChrome();
assert.strictEqual(labStub.tabs['ctab-company'].style.display, 'none', 'soil lab does not get Company tab');
assert.strictEqual(labStub.tabs['btnMixCompanies'].style.display, 'none', 'soil lab does not get Companies button');

console.log('labtrak-supplier-profiles.test.js: staff can open supplier profiles, suppliers still own writes');
