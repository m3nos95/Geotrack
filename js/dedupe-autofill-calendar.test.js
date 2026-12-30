'use strict';
// Redundancy cleanup PR B: project sign-off fields, contract autofill, supplier picker, shared calendar notes.
const assert = require('assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./test-support/labtrak-source');

const rawHtml = fs.readFileSync(path.join(ROOT, 'deldot-sampletrack.html'), 'utf8');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

function extractFn(src, sig) {
  const i = src.indexOf(sig);
  assert.ok(i >= 0, 'missing ' + sig);
  const b = src.indexOf('{', i);
  let depth = 0;
  for (let j = b; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(i, j + 1); }
  }
  throw new Error('unclosed ' + sig);
}

let passed = 0;
function check(name, fn) { fn(); passed++; console.log('ok   ' + name); }

check('project folder has the four sign-off fields', () => {
  for (const id of ['proj_reported_by', 'proj_reviewed_by', 'proj_qa_sup', 'proj_geo_eng']) {
    assert.ok(rawHtml.includes('id="' + id + '"'), id + ' input exists');
  }
  const save = extractFn(rawHtml, 'async function saveProject()');
  assert.ok(save.includes("reported_by:        gv('proj_reported_by')"));
  assert.ok(save.includes("reviewed_by:        gv('proj_reviewed_by')"));
  assert.ok(save.includes("qa_supervisor:      gv('proj_qa_sup')"));
  assert.ok(save.includes("geo_engineer:       gv('proj_geo_eng')"));
  const edit = extractFn(rawHtml, 'async function openEditProject(id)');
  assert.ok(edit.includes("sv('proj_reported_by', proj.reported_by || '')"));
  assert.ok(edit.includes("sv('proj_geo_eng', proj.geo_engineer || '')"));
  const schema = read('supabase/schema.sql');
  assert.ok(/reported_by\s+TEXT/.test(schema) && /geo_engineer\s+TEXT/.test(schema), 'existing projects columns');
});

check('one shared contract lookup', () => {
  const helpers = read('js/core/helpers.js');
  const ctx = { allProjects: [
    { contract: 'T201109502', road: 'Road A', deleted_at: null },
    { contract: 'T000', deleted_at: '2026-01-01' },
  ] };
  vm.createContext(ctx);
  vm.runInContext(extractFn(helpers, 'function labtrakContractKey(') + '\n' + extractFn(helpers, 'function labtrakFindProjectByContract('), ctx);
  assert.strictEqual(ctx.labtrakFindProjectByContract(' t201109502 ').road, 'Road A');
  assert.strictEqual(ctx.labtrakFindProjectByContract('T000'), null, 'deleted projects are skipped');
  assert.strictEqual(ctx.labtrakFindProjectByContract(''), null);
  const fill = extractFn(rawHtml, 'function autoFillFromProject(contract)');
  assert.ok(fill.includes('labtrakFindProjectByContract(contract)'));
  assert.ok(fill.includes("set('es_fa_project'") && fill.includes("set('es_contractor'") && fill.includes("set('es_road'"));
  assert.ok(rawHtml.includes('id="es_contract" onchange="autoFillFromProject(this.value)"'), 'Edit sample info fills from contract');
});

check('supplier e-ticket fills contract name and contractor', () => {
  const page = read('js/concrete-ticket-page.js');
  assert.ok(page.includes("contractEl.addEventListener('change', function () { fillDigitalContractFromProject(contractEl.value); })"));
  const fn = extractFn(page, 'async function fillDigitalContractFromProject(contract)');
  assert.ok(fn.includes("fill('contract_name', name)") && fn.includes("fill('contractor_name', contractor)"));
  assert.ok(fn.includes('digitalPriorTickets'), 'falls back to earlier tickets when Projects cannot be read');
  assert.ok(fn.includes("!String(el.value || '').trim()"), 'does not overwrite typed values');
});

check('Concrete Supplier is pick-or-type', () => {
  assert.ok(rawHtml.includes('id="ci_supplier" placeholder="Eastern Concrete" list="ci_supplier_list"'));
  assert.ok(rawHtml.includes('<datalist id="ci_supplier_list">'));
  const c = read('js/modules/concrete.js');
  const fn = extractFn(c, 'function concreteSupplierChoices()');
  assert.ok(fn.includes('supplierProfiles()') && fn.includes('loadConcreteSets()'));
});

check('glossary suggestions attach to main form fields', () => {
  const helpers = read('js/core/helpers.js');
  assert.ok(helpers.includes('function labtrakAttachGlossarySuggestions('));
  assert.ok(helpers.includes("es_contractor: 'contractor'"));
  assert.ok(helpers.includes("if (el.getAttribute('list')) return;"), 'does not replace an existing picker');
});

check('calendar notes use one store', () => {
  assert.ok(rawHtml.includes("const LABTRAK_DASH_NOTE_HUB = 'dashboard';"));
  const save = extractFn(rawHtml, 'async function saveCalNote()');
  assert.ok(save.includes("db.from('st_hub_notes')"), 'Dashboard notes save to the shared store');
  assert.ok(!save.includes("insert({ user_id"), 'Dashboard no longer inserts into st_cal_notes');
  const dash = extractFn(rawHtml, 'async function _loadCalNotes()');
  assert.ok(dash.includes("db.from('st_hub_notes')"), 'Dashboard reads hub notes');
  assert.ok(dash.includes("db.from('st_cal_notes')"), 'old Dashboard notes are still read');
  const hub = extractFn(rawHtml, 'async function _loadHubNotes(hub)');
  assert.ok(hub.includes(".in('hub', [hub, LABTRAK_DASH_NOTE_HUB])"), 'hub calendars include Dashboard notes');
  assert.ok(hub.includes("db.from('st_cal_notes')"), 'hub calendars still read uncopied Dashboard notes');
  const mig = extractFn(rawHtml, 'async function labtrakMigrateDashNotes()');
  assert.ok(mig.includes('seen.has('), 'copy skips notes already copied');
  assert.ok(!/from\('st_cal_notes'\)\s*\.delete/.test(mig), 'copy does not delete old notes');
});

check('no SQL migration needed and note policies unchanged', () => {
  assert.ok(!fs.existsSync(path.join(ROOT, 'supabase/migrations/20261230_calendar_notes_unify.sql')));
  const schema = read('supabase/schema.sql');
  assert.ok(schema.includes('CREATE POLICY "st_hub_notes staff all" ON st_hub_notes'));
  assert.ok(schema.includes('CREATE POLICY "st_cal_notes staff all" ON st_cal_notes'));
});

check('no DelDOT hard-coded in new code', () => {
  const helpers = read('js/core/helpers.js');
  const added = helpers.slice(helpers.indexOf('// PROJECT LOOKUP BY CONTRACT'));
  assert.ok(!/DelDOT/.test(added));
});

console.log(passed + ' checks passed');
