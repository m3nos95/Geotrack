'use strict';
// R-18 checklist evaluations: logic, IP guard rails, print record, SQL and wiring.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const C = require('./r18-checklists.js');
const M = require('./r18-methods.js');
const { ROOT, EXPECTED_APP_BUILD, readLabtrakHtml } = require('./test-support/labtrak-source');

// 1. Scope: checklists exist only for what DelDOT is accredited for (js/r18-scope.js).
const Scope = require('./r18-scope.js');
const scopeJson = require(path.join(ROOT, 'docs/design/r18-checklists/deldot-scope.json'));
assert.strictEqual(scopeJson.entries.length, 135, '135 tech-performed scope lines (137 minus R18 and C1222)');
assert.deepStrictEqual(scopeJson.skipped.map(x => x.standard), ['R18', 'C1222']);
const bySec = {}; scopeJson.entries.forEach(e => { bySec[e.section] = (bySec[e.section] || 0) + 1; });
assert.deepStrictEqual(bySec, { asphalt_binder: 10, emulsified_asphalt: 7, asphalt_mixture: 10, soil: 6, aggregate: 8, cement_chem: 24, cement_physical: 26, concrete: 28, slag_cement: 14, uhpc: 2 });
assert.strictEqual(scopeJson.templates.length, Scope.METHODS.length);
assert.deepStrictEqual(scopeJson.templates.map(t => t.key), Scope.METHODS.map(t => t.key), 'JS scope matches the JSON');
assert.strictEqual(Scope.METHODS.length, 94);
assert.strictEqual(new Set(Scope.METHODS.map(m => m.key)).size, 94, 'unique template keys');
assert.strictEqual(Scope.METHODS.filter(m => /^T-59#/.test(m.key)).length, 5, 'T59 parts stay separate');
assert.ok(scopeJson.entries.some(e => e.standard === 'C109') && scopeJson.entries.some(e => e.standard === 'T106'), 'AASHTO and ASTM equivalents are separate scope entries');
assert.ok(Scope.byKey('T-11') && Scope.byKey('t-11'), 'lookup is case-insensitive');
['T-99', 'T-180', 'T-310', 'T-272', 'T-224', 'R-75', 'T-267', 'T-191', 'T-21', 'T-23', 'R-18'].forEach(k => assert.strictEqual(Scope.byKey(k), null, k + ' is not on the DelDOT scope'));
scopeJson.entries.forEach(e => assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(e.accredited_since) && e.section && e.designation && e.test_name, 'scope entry complete: ' + e.standard));

// 2. Starters: every scope method has short steps in our own words; no digits, units or standard wording.
let specific = 0;
Scope.METHODS.forEach(m => {
  const steps = C.starterSteps(m.key, m);
  assert.ok(steps.length >= 12 && steps.length <= 15, m.key + ' has 7-10 method steps plus bookends, got ' + steps.length);
  assert.strictEqual(C.starterKind(m.key), 'specific', m.key + ' has method-specific steps (no generic sets left)');
  steps.forEach(s => {
    assert.ok(s.text.length <= 100, m.key + ' step is short: ' + s.text);
    assert.ok(!/\d/.test(s.text), m.key + ' step has no numbers: ' + s.text);
    assert.ok(!/\b(shall|AASHTO|ASTM|Section|must conform|±|mm|kg|lb|psi|kPa|°C|°F)\b/i.test(s.text) && !/[±°]/.test(s.text), m.key + ' step has no standard wording or units: ' + s.text);
  });
  assert.strictEqual(new Set(steps.map(s => s.id)).size, steps.length, m.key + ' unique step ids');
  if (C.starterKind(m.key) === 'specific') specific++;
});
const IH_KEYS = C.INHOUSE_DEFAULTS.map(d => d.key);
assert.deepStrictEqual(IH_KEYS, ['T-99', 'T-180', 'T-272', 'T-23', 'T-224', 'T-267', 'T-310', 'R-75']);
assert.strictEqual(Scope.METHODS.length + IH_KEYS.length, 102, '94 scope + 8 in-house = 102');
assert.strictEqual(Object.keys(C.STARTERS).filter(k => !Scope.byKey(k) && !IH_KEYS.includes(k)).length, 0, 'hand-written starters only for scope methods and the in-house defaults');

// 2b. In-house methods: not on the scope, real method steps, always tagged, allowed only via the admin list.
IH_KEYS.forEach(k => assert.ok(!Scope.byKey(k) && !C.isOnScope(k), k + ' is not on the DelDOT scope'));
C.INHOUSE_DEFAULTS.forEach(d => {
  assert.strictEqual(C.starterKind(d.key), 'specific', d.key + ' has method-specific steps');
  const st = C.starterTemplate(Object.assign({ inHouse: true }, d), 'L1', null);
  assert.strictEqual(st.status, 'draft'); assert.strictEqual(st.edition, C.editionFor(d.key)); assert.ok(st.steps.length >= 12 && st.steps.length <= 15, d.key + ' step count');
  assert.ok(/In-house method/.test(st.notes));
  st.steps.forEach(x => {
    assert.ok(x.text.length <= 100 && !/\d/.test(x.text), d.key + ' short, no numbers: ' + x.text);
    assert.ok(!/\b(shall|AASHTO|ASTM|Section|mm|kg|lb|psi|kPa)\b/i.test(x.text) && !/[±°]/.test(x.text), d.key + ' no standard wording: ' + x.text);
  });
  assert.strictEqual(C.templateErrors(Object.assign({}, st, { edition: '22' }), 'active').length, 0);
});
assert.notDeepStrictEqual(C.starterTemplate({ key: 'T-99', designation: 'AASHTO T 99', title: '' }, 'L1').steps.map(x => x.text), C.starterTemplate({ key: 'T-180', designation: 'AASHTO T 180', title: '' }, 'L1').steps.map(x => x.text), 'T 99 and T 180 differ (rammer)');
assert.strictEqual(C.scopeKindOf('T-119'), 'scope'); assert.strictEqual(C.scopeKindOf('T-99'), 'in_house'); assert.strictEqual(C.scopeKindOf('AASHTO T 272'), 'in_house');
assert.strictEqual(C.methodAllowed('T-119', []), true, 'scope methods are always allowed');
assert.strictEqual(C.methodAllowed('T-99', []), false, 'in-house needs the admin list');
assert.strictEqual(C.methodAllowed('AASHTO T 99', [{ methodCode: 'T-99', active: true }]), true);
assert.strictEqual(C.methodAllowed('T-99', [{ methodCode: 'T-99', active: false }]), false, 'removed from the list');
assert.strictEqual(C.methodAllowed('T-21', C.INHOUSE_DEFAULTS.map(d => ({ methodCode: d.key, active: true }))), false, 'a method on neither list is refused');
assert.strictEqual(C.methodAllowed('T-191', C.INHOUSE_DEFAULTS.map(d => ({ methodCode: d.key, active: true }))), false, 'a method on neither list is refused');
assert.strictEqual(C.methodAllowed('T-310', C.INHOUSE_DEFAULTS.map(d => ({ methodCode: d.key, active: true }))), true, 'T 310 is in-house now');
{
  const mk = (code) => Object.assign(C.starterTemplate(code === 'T-99' ? Object.assign({ inHouse: true }, C.INHOUSE_DEFAULTS[0]) : Scope.byKey(code), 'L1'), { id: 'x' + code, edition: '22', status: 'active' });
  const evIH = C.newEvaluation({ id: 'e1', template: mk('T-99'), person: { id: 'u1', name: 'A Tech' }, labId: 'L1', date: '2026-12-11', evaluatorName: 'Eve' });
  const evSc = C.newEvaluation({ id: 'e2', template: mk('T-119'), person: { id: 'u1', name: 'A Tech' }, labId: 'L1', date: '2026-12-11', evaluatorName: 'Eve' });
  assert.strictEqual(evIH.templateSnapshot.scope_kind, 'in_house'); assert.strictEqual(evSc.templateSnapshot.scope_kind, 'scope');
  const pIH = C.printHtml(evIH), pSc = C.printHtml(evSc);
  assert.ok(pIH.includes('In-house (not on AASHTO scope)') && /does not claim accreditation/.test(pIH), 'print record carries the in-house tag');
  assert.ok(!/In-house/.test(pSc), 'a scope method prints with no in-house tag');
  assert.ok(/current edition of the AASHTO standard governs/.test(pIH) && !/<script/i.test(pIH));
  assert.ok(/In-house/.test(C.trainingRowFor(Object.assign({}, evIH, { overall: 'pass', evalDate: '2026-12-11', nextDue: '2028-12-11' }), 't1').notes));
}
assert.strictEqual(specific, 94, 'every scope method has specific steps: ' + specific);
assert.strictEqual(C.starterKind('C-39'), 'specific', 'ASTM equivalent shares the AASHTO starter');
assert.strictEqual(C.starterKind('T-59#DEMULSIBILITY'), 'specific');
assert.strictEqual(C.starterKind('C-109'), 'specific'); assert.deepStrictEqual(C.starterSteps('C-109').map(x => x.text), C.starterSteps('T-106').map(x => x.text), 'C 109 shares T 106 steps');
assert.ok(/current edition of the AASHTO standard governs/.test(C.GOVERNS_NOTE));

// 2c. Editions: prefilled from the public catalog for confirmed methods only, never guessed.
{
  const ed = require('../docs/design/r18-checklists/editions.json');
  assert.strictEqual(ed.methods.length, 102, 'editions table covers all 102 templates');
  ed.methods.forEach(r => {
    assert.ok(r.checked === '2026-12-11' && r.source_url && /^https:/.test(r.source_url), r.key + ' has a source and check date');
    if (r.status === 'confirmed') { assert.ok(C.EDITION_RE.test(r.edition), r.key + ' edition form ' + r.edition); assert.strictEqual(C.editionFor(r.key), r.edition, r.key + ' seed matches editions.json'); }
    else { assert.strictEqual(r.status, 'unconfirmed'); assert.strictEqual(r.edition, ''); assert.strictEqual(C.editionFor(r.key), '', r.key + ' unconfirmed stays blank'); }
  });
  assert.deepStrictEqual(ed.methods.filter(r => r.status !== 'confirmed').map(r => r.key), ['T-23', 'T-224']);
  const t27 = C.starterTemplate(Scope.byKey('T-27'), 'L1');
  assert.strictEqual(t27.edition, '26'); assert.strictEqual(t27.status, 'draft', 'prefilled starters are still drafts');
  assert.ok(t27.notes.includes(C.EDITION_HINT) && /verify against lab copy/.test(C.EDITION_HINT));
  assert.strictEqual(C.labelWithEdition(C.starterTemplate(Scope.byKey('T-89'), 'L1')), 'AASHTO T 89-22 (2026)');
  assert.strictEqual(C.labelWithEdition(C.starterTemplate(Scope.byKey('C-31'), 'L1')), 'ASTM C31-26b');
  const t23 = C.starterTemplate(Object.assign({ inHouse: true }, C.INHOUSE_DEFAULTS[3]), 'L1');
  assert.strictEqual(t23.edition, ''); assert.ok(/unconfirmed/.test(t23.notes));
  ['26', '2026', '26a', '25e1', '22 (2026)', '18R23'].forEach(e => assert.ok(C.EDITION_RE.test(e), e));
  ['', '2', 'latest', '22-26', '<b>'].forEach(e => assert.ok(!C.EDITION_RE.test(e), 'rejects ' + e));
}

// 3. Templates: starter is a draft (edition prefilled when confirmed); activation needs edition; clone bumps version.
const t119 = Scope.byKey('T-119');
const tpl = Object.assign(C.starterTemplate(t119, 'L1', { id: 'm1' }), { id: 'tpl1' });
assert.strictEqual(tpl.methodCode, 'T-119');
assert.strictEqual(tpl.methodId, 'm1');
assert.strictEqual(C.starterTemplate(Scope.byKey('C-1856-C-39'), 'L1').methodId, null, 'no catalog row → no method id');
assert.strictEqual(tpl.status, 'draft');
assert.strictEqual(tpl.edition, '23', 'T 119 prefilled from the catalog (T 119M/T 119-23)');
tpl.edition = '';
assert.strictEqual(tpl.intervalMonths, 24);
assert.ok(C.templateErrors(tpl, 'draft').length === 0);
assert.ok(C.templateErrors(tpl, 'active').some(e => /edition/.test(e)));
assert.strictEqual(C.labelWithEdition(tpl), 'AASHTO T 119, edition not set');
tpl.edition = '22'; tpl.status = 'active';
assert.deepStrictEqual(C.templateErrors(tpl), []);
assert.strictEqual(C.labelWithEdition(tpl), 'AASHTO T 119-22');
assert.strictEqual(C.labelWithEdition(Object.assign({}, C.starterTemplate(Scope.byKey('T-59#SIEVE-TEST'), 'L1'), { edition: '22' })), 'AASHTO T 59 (Sieve Test), ed. 22');
const long = Object.assign({}, tpl, { steps: [{ id: 's1', text: 'x'.repeat(141) }] });
assert.ok(C.templateErrors(long).some(e => /own words/.test(e)), 'long pasted text is rejected');
const v2 = C.cloneTemplate(tpl, [tpl]);
assert.strictEqual(v2.version, 2); assert.strictEqual(v2.edition, ''); assert.strictEqual(v2.status, 'draft');
assert.strictEqual(v2.supersedesId, 'tpl1');
assert.strictEqual(C.cloneTemplate(tpl, [tpl, Object.assign({}, v2, { version: 3 })]).version, 4);
assert.throws(() => C.newEvaluation({ template: v2, person: { id: 'p' } }), /active/);

// 3. Evaluation: snapshot, marks, fail rule, sign checks, due date.
const ev = C.newEvaluation({ id: 'e1', template: tpl, person: { id: 'r1', name: 'Terry Tech', labtrakUserId: 'u-tech' }, date: '2026-12-11', location: 'Dover soils lab', evaluatorName: 'Pat Evaluator' });
assert.strictEqual(ev.templateSnapshot.edition, '22');
assert.strictEqual(ev.templateSnapshot.steps.length, ev.steps.length);
assert.strictEqual(ev.techLabtrakUserId, 'u-tech');
tpl.steps[0].text = 'changed later';
assert.notStrictEqual(ev.templateSnapshot.steps[0].text, 'changed later', 'record keeps the version it was done on');
assert.ok(C.signErrors(ev, 'Pat').some(e => /still need/.test(e)));
ev.steps.forEach(s => C.setMark(ev, s.id, 'pass'));
assert.strictEqual(C.suggestedOverall(ev), 'pass');
C.setMark(ev, 's03', 'fail');
assert.strictEqual(C.suggestedOverall(ev), 'fail');
ev.overall = 'pass';
const errs = C.signErrors(ev, 'Pat Evaluator');
assert.ok(errs.some(e => /overall result is fail/.test(e)));
assert.ok(errs.some(e => /Step 3 failed: add a short note/.test(e)));
C.setMark(ev, 's03', 'na'); ev.overall = 'pass';
assert.deepStrictEqual(C.signErrors(ev, 'Pat Evaluator'), []);
assert.ok(C.signErrors(ev, '  ').some(e => /Type your name/.test(e)));
assert.strictEqual(C.nextDueFor(ev), '2028-12-11');
assert.strictEqual(C.addMonths('2026-08-31', 6), '2027-02-28');
ev.status = 'signed';
assert.throws(() => C.setMark(ev, 's01', 'fail'), /locked/);

// 4. Due list: latest signed per person+method; overdue first.
const mk = (id, user, code, date, overall, extra) => Object.assign({ id, r18UserId: user, techName: user, methodCode: code, evalDate: date, overall, status: 'signed', kind: 'evaluation', templateSnapshot: { designation: 'AASHTO ' + code, edition: '22', interval_months: 24 } }, extra || {});
const due = C.dueList([
  mk('a', 'Ann', 'T-119', '2024-01-10', 'pass'),
  mk('b', 'Ann', 'T-119', '2025-06-01', 'pass'),
  mk('c', 'Bob', 'T-310', '2025-01-15', 'pass'),
  mk('d', 'Cy', 'T-89', '2026-11-01', 'fail'),
  mk('e', 'Dee', 'T-90', '2026-01-01', 'pass', { status: 'superseded' }),
  mk('f', 'Eve', 'T-119', '2026-12-01', 'pass', { kind: 'training' })
], '2026-12-11');
assert.deepStrictEqual(due.map(r => r.r18UserId + ':' + r.state), ['Cy:failed', 'Bob:due_soon', 'Ann:current']);
assert.strictEqual(due.find(r => r.r18UserId === 'Ann').nextDue, '2027-06-01');
assert.strictEqual(C.dueList([mk('g', 'Gus', 'T-119', '2024-11-01', 'pass')], '2026-12-11')[0].state, 'overdue');

// 5. Bridge row for the existing r18_trainings status matrix.
ev.nextDue = '2028-12-11';
const row = C.trainingRowFor(ev, 'tr1');
assert.strictEqual(row.kind, 'evaluation'); assert.strictEqual(row.result, 'pass');
assert.strictEqual(row.testMethod, 'AASHTO T 119-22');
assert.strictEqual(row.expiresDate.slice(0, 10), '2028-12-11');
assert.strictEqual(row.evaluationId, 'e1');
assert.ok(M.recordsForMethod({ code: 'T-119', designation: 'AASHTO T 119' }, [row]).length === 1, 'R18Methods matches the bridged row to T-119');

// 6. Draft cache (iPad / offline).
const mem = { d: {}, get length() { return Object.keys(this.d).length; }, key(i) { return Object.keys(this.d)[i]; }, getItem(k) { return this.d[k] ?? null; }, setItem(k, v) { this.d[k] = String(v); }, removeItem(k) { delete this.d[k]; } };
const draft = Object.assign({}, ev, { id: 'd1', status: 'draft', updatedAt: '2026-12-11T10:00:00Z' });
assert.ok(C.saveDraftLocal(mem, draft, true));
assert.strictEqual(C.loadDraftsLocal(mem).length, 1);
const local = C.loadDraftsLocal(mem);
local[0].savedAt = '2026-12-11T11:00:00Z';
assert.strictEqual(C.mergeDrafts([draft], local)[0].pending, true, 'newer local draft wins');
assert.strictEqual(C.mergeDrafts([Object.assign({}, draft, { status: 'signed' })], local)[0].ev.status, 'signed', 'server signed copy wins');
C.dropDraftLocal(mem, 'd1');
assert.strictEqual(C.loadDraftsLocal(mem).length, 0);

// 7. Print record: black on white, note, signatures, no script, escaped.
ev.techName = 'Terry <b>Tech</b>';
ev.evaluatorSignature = { name: 'Pat Evaluator', signed_at: '2026-12-11T15:04:00Z', drawn: 'javascript:alert(1)' };
const html = C.printHtml(ev, { labName: 'DelDOT Materials & Research', build: 'b1' });
assert.ok(/background:#fff;color:#000/.test(html));
assert.ok(!/<script/i.test(html), 'print page has no script');
assert.ok(html.includes('Terry &lt;b&gt;Tech&lt;/b&gt;'));
assert.ok(!html.includes('javascript:alert'), 'only data:image signatures render');
assert.ok(html.includes('current edition of the AASHTO standard governs'));
assert.ok(html.includes('AASHTO T 119-22'));
assert.ok(/Signed and locked/.test(html));
const colours = (C.PRINT_CSS.match(/#[0-9a-f]{3,6}\b/gi) || []).map(c => c.toLowerCase());
assert.ok(colours.every(c => ['#fff', '#000', '#ffffff', '#000000'].includes(c)), 'print CSS is black and white only: ' + colours);
assert.ok(/DRAFT\. Not signed/.test(C.printHtml(Object.assign({}, ev, { status: 'draft' }), {})));

// 8. SQL file: tables, lock, RPCs, RLS, core excluded.
const sql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261214_r18_eval_checklists.sql'), 'utf8');
['r18_checklist_templates', 'r18_evaluations', 'r18_evaluation_audit', 'r18_inhouse_methods'].forEach(t => {
  assert.ok(new RegExp('CREATE TABLE IF NOT EXISTS public\\.' + t).test(sql), t);
  assert.ok(new RegExp('ALTER TABLE public\\.' + t + ' ENABLE ROW LEVEL SECURITY').test(sql), t + ' RLS');
});
['r18_eval_sign', 'r18_eval_acknowledge', 'r18_eval_revise', 'r18_eval_link_training'].forEach(f => assert.ok(sql.includes('FUNCTION public.' + f + '('), f));
assert.ok(/signed and locked/.test(sql));
assert.ok(/ADD COLUMN IF NOT EXISTS evaluation_id/.test(sql));
assert.ok(!/'core'\)\s*,\s*FALSE\)/.test(sql) && /r18cl_is_staff[\s\S]*?\('admin', 'section_admin', 'field', 'lab', 'concrete', 'hotmix', 'precast', 'chemlab', 'ccrl'\)/.test(sql), 'staff list excludes core, supplier, pm');
assert.ok(/NOTIFY pgrst, 'reload schema'/.test(sql));

console.log('r18-checklists: ok');

// 9. Sync scope into Accredited methods: plan is idempotent, never deletes or renames, links checklist rows.
{
  const M = require('./r18-methods.js');
  const catalog = M.seedRecords('L1');
  assert.strictEqual(catalog.length, 28);
  const inhouse = C.INHOUSE_DEFAULTS.map(d => ({ methodCode: d.key, designation: d.designation, title: d.title, active: true }));
  const templates = [{ id: 'tp1', methodCode: 'R-28', methodId: null }, { id: 'tp2', methodCode: 'T-119', methodId: 'meth-L1-T-119' }, { id: 'tp3', methodCode: 'T-99', methodId: null }];
  const evals = [{ id: 'ev1', methodCode: 'R-28', methodId: null, status: 'signed' }, { id: 'ev2', methodCode: 'T-30', methodId: null, status: 'draft' }];
  const trainings = [{ id: 'tr1', evaluationId: 'ev1', methodId: null }, { id: 'tr2', evaluationId: null, methodId: null }];
  const base = { labId: 'L1', scope: Scope.METHODS, inhouse, catalog, templates, evals, trainings, includeInhouse: inhouse.map(r => r.methodCode) };
  const p1 = C.planCatalogSync(base);
  assert.strictEqual(p1.add.filter(a => !a.inHouse).length, 76, 'scope methods missing from the catalog');
  assert.strictEqual(p1.add.filter(a => a.inHouse).length, 0, 'all 8 in-house methods are already in the catalog');
  assert.strictEqual(p1.already.length, 18 + 8);
  assert.strictEqual(new Set(p1.add.map(a => a.id)).size, p1.add.length, 'unique ids');
  p1.add.forEach(a => { assert.deepStrictEqual(a.reportKeys, ['r18_only'], 'new rows do not show on report certification blocks'); assert.ok(a.active); });
  const r28 = p1.add.find(a => a.code === 'R-28');
  assert.strictEqual(r28.id, 'meth-L1-R-28');
  assert.deepStrictEqual(p1.templateLinks.map(l => l.id).sort(), ['tp1', 'tp3']);
  assert.deepStrictEqual(p1.evalLinks.map(l => l.id), ['ev2'], 'drafts only: signed evaluations are locked');
  assert.strictEqual(p1.signedLocked, 1);
  assert.deepStrictEqual(p1.trainingLinks, [{ id: 'tr1', methodId: 'meth-L1-R-28', methodCode: 'R-28' }], 'signed record reaches the matrix through its training row');
  // apply, then plan again: nothing to do
  const cat2 = catalog.concat(p1.add.map(a => Object.assign({}, a)));
  const tpl2 = templates.map(t => { const l = p1.templateLinks.find(x => x.id === t.id); return l ? Object.assign({}, t, { methodId: l.methodId }) : t; });
  const ev2 = evals.map(e => { const l = p1.evalLinks.find(x => x.id === e.id); return l ? Object.assign({}, e, { methodId: l.methodId }) : e; });
  const tr2 = trainings.map(t => { const l = p1.trainingLinks.find(x => x.id === t.id); return l ? Object.assign({}, t, { methodId: l.methodId }) : t; });
  const p2 = C.planCatalogSync(Object.assign({}, base, { catalog: cat2, templates: tpl2, evals: ev2, trainings: tr2 }));
  assert.strictEqual(p2.add.length, 0, 'second run adds nothing');
  assert.strictEqual(p2.templateLinks.length + p2.evalLinks.length + p2.trainingLinks.length, 0, 'second run links nothing');
  assert.strictEqual(p2.changes, 0);
  assert.strictEqual(cat2.length, 28 + 76);
  // existing rows are untouched by planning
  assert.deepStrictEqual(catalog, M.seedRecords('L1'));
  // in-house option off: no in-house links; a new in-house method not in the catalog is added only when ticked, and tagged
  const ihNew = inhouse.concat([{ methodCode: 'T-191', designation: 'AASHTO T 191', title: 'Sand cone', active: true }]);
  const cat3 = catalog.filter(m => m.code !== 'T-191');
  const off = C.planCatalogSync(Object.assign({}, base, { inhouse: ihNew, catalog: cat3, includeInhouse: [] }));
  assert.strictEqual(off.add.filter(a => a.inHouse).length, 0);
  const on = C.planCatalogSync(Object.assign({}, base, { inhouse: ihNew, catalog: cat3, includeInhouse: ['T-191'] }));
  const added191 = on.add.find(a => a.code === 'T-191');
  assert.ok(added191 && added191.inHouse && /In-house \(not on AASHTO scope\)/.test(added191.title), 'new in-house catalog row is tagged');
  // sub-test and ASTM keys get their own catalog rows
  ['T-59#SIEVE-TEST', 'C-39', 'C-1856-C-39', 'D-3549'].forEach(k => assert.ok(p1.add.some(a => a.code === k), k + ' added'));
  assert.ok(sql.includes('r18_catalog_sync_log'), 'sync log table');
}
