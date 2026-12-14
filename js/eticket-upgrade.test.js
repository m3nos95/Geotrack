'use strict';
const assert = require('assert');
const CT = require('./concrete-ticket.js');

const asphalt = CT.normalizeRead({
  ticket_no: 'HMA-100',
  ticket_date: '12/14/26',
  batch_time: '7:15 AM',
  material_kind: 'HMA',
  material_type: '9.5 mm',
  gross_wt: '42.006',
  tare_wt: '18.004',
  net_wt: '24.002',
  truck_no: '17',
  hauler_name: 'Shore Haul',
  item_no: '401001',
  plant: 'Dover Plant'
});
assert.strictEqual(asphalt.material_kind, 'asphalt');
assert.strictEqual(asphalt.ticket_date, '2026-12-14');
assert.strictEqual(asphalt.batch_time, '07:15');
assert.strictEqual(asphalt.gross_wt, '42.01');
assert.strictEqual(asphalt.tare_wt, '18.00');
assert.strictEqual(asphalt.net_wt, '24.00');
assert.strictEqual(CT.qtyLabel(asphalt), 'ton');
assert.strictEqual(CT.qtyValue(asphalt), '24.00');
assert.ok(!CT.isConcreteKind(asphalt));

const conc = CT.normalizeRead({ ticket_no: 'C-1', quantity_cy: '8.5', mix_name: 'Class A' });
assert.strictEqual(conc.material_kind, 'concrete');
assert.strictEqual(CT.qtyLabel(conc), 'cy');
assert.strictEqual(CT.qtyValue(conc), '8.5');

const missing = CT.missingRequiredFields(asphalt);
assert.ok(missing.indexOf('Contractor Name') >= 0);
assert.ok(missing.indexOf('Weighmaster Name') >= 0);
assert.ok(missing.indexOf('Hauler') < 0);
assert.ok(missing.indexOf('Quantity (cy)') < 0, 'asphalt is not paid in cy');
const missFlag = CT.missingRequiredFlag(asphalt);
assert.strictEqual(missFlag.code, 'MISSING_REQUIRED');
assert.strictEqual(missFlag.severity, 'warn');
assert.ok(/rejectable/i.test(missFlag.message));

const full = CT.normalizeRead({
  ticket_no: 'T-1',
  contract: 'T202604901',
  contract_name: 'SR 1 paving',
  contractor_name: 'Allan Myers',
  supplier_name: 'Eastern',
  plant: 'Plant 3',
  job_location: 'Sta 12+00',
  weighmaster_name: 'Lee',
  weighmaster_id: 'WM-9',
  mix_name: '9.5 mm',
  material_type: '9.5 mm Superpave',
  material_kind: 'asphalt',
  item_no: '401001',
  load_no: '4',
  truck_no: '17',
  hauler_name: 'Shore Haul',
  legal_gvw: '80000',
  ticket_date: '2026-12-14',
  batch_time: '07:15',
  gross_wt: '42.00',
  net_wt: '24.00',
  tare_wt: '18.00',
  daily_running_total: '96.00'
});
assert.deepStrictEqual(CT.missingRequiredFields(full), []);
assert.strictEqual(CT.missingRequiredFlag(full), null);

const tz = 'America/New_York';
const rules90 = {
  max_batch_to_discharge_min: 90,
  time_basis: 'discharge_end',
  water_allow_mode: 'ticket_withheld',
  batch_weight_tol_pct: 2,
  slump_min_in: 2,
  slump_max_in: 5,
  default_timezone: tz
};
const mixOk = { id: 'm1', name: 'A', status: 'approved', concreteClass: 'A', requiredFc: 4000 };
const ticketBase = {
  ticket_no: '1',
  ticket_date: '2026-07-04',
  batch_time: '10:00',
  quantity_cy: 10,
  mix_design_id: 'm1',
  mix_name: 'A',
  concrete_class: 'A',
  water_withheld_gal: 2,
  batch_at: CT.batchAt('2026-07-04', '10:00', tz)
};

const slumpConc = CT.previewFlags(ticketBase, { slump_in: 8 }, rules90, mixOk);
assert.ok(slumpConc.some(function (f) { return f.code === 'SLUMP_OUT'; }));

const asphaltFlags = CT.previewFlags(Object.assign({}, asphalt, {
  source: 'csv',
  slump_in: 99,
  water_withheld_gal: 0
}), { slump_in: 99, water_added_gal: 50, discharge_end_at: new Date().toISOString() }, rules90, mixOk);
assert.ok(!asphaltFlags.some(function (f) {
  return ['SLUMP_OUT', 'AIR_OUT', 'TEMP_OUT', 'OVER_WATER', 'OVER_TIME', 'OVER_REVS', 'MIX_NOT_FOUND', 'MIX_NOT_APPROVED', 'NO_TARGETS', 'BATCH_WEIGHT_OFF'].indexOf(f.code) >= 0;
}), 'asphalt must not run concrete-only rules: ' + asphaltFlags.map(function (f) { return f.code; }).join(','));
assert.ok(asphaltFlags.some(function (f) { return f.code === 'MISSING_REQUIRED'; }));

const blankTruck = CT.previewFlags(Object.assign({}, ticketBase, { truck_no: '' }), {}, rules90, mixOk);
assert.ok(blankTruck.some(function (f) { return f.code === 'TRUCK_BLANK'; }));

const mismatch = CT.previewFlags(Object.assign({}, ticketBase, { truck_no: '17' }), { truck_no_observed: '99' }, rules90, mixOk);
assert.ok(mismatch.some(function (f) { return f.code === 'TRUCK_MISMATCH'; }));

const paper = CT.previewFlags(Object.assign({}, ticketBase, {
  source: 'field_photo',
  paper_fallback: true,
  paper_fallback_reason: 'plant outage'
}), {}, rules90, mixOk);
assert.ok(paper.some(function (f) { return f.code === 'PAPER_FALLBACK'; }));
assert.ok(paper.some(function (f) { return f.code === 'UNVERIFIED_SOURCE'; }));

const items = CT.normalizePayItems([
  { item_no: '401001', designation: 'pay', quantity: '22.5' },
  { item_no: '401002', pay_or_source: 'source', qty: 1.5 },
  { item_no: 'x', designation: 'pay', quantity: 1 },
  { item_no: 'y', designation: 'pay', quantity: 1 }
]);
assert.strictEqual(items.length, 3);
assert.strictEqual(items[1].designation, 'source');

const rec = CT.reconcileQty({
  material_kind: 'asphalt',
  net_wt: '24.00',
  waste_qty: '0.50',
  delivered_qty: '24.00',
  accepted_qty_cy: '23.50'
});
assert.strictEqual(rec.unit, 'ton');
assert.strictEqual(rec.difference, 0);

const pkgOk = [
  { id: 'a', ticket_no: '1', status: 'accepted', material_kind: 'asphalt', net_wt: 10, waste_qty: 0.5, accepted_qty_cy: 9.5 },
  { id: 'b', ticket_no: '2', status: 'accepted', material_kind: 'asphalt', net_wt: 12, waste_qty: 0, accepted_qty_cy: 12 }
];
const sum = CT.packageSummary(pkgOk);
assert.strictEqual(sum.ticket_count, 2);
assert.strictEqual(sum.ticket_total, 22);
assert.strictEqual(sum.waste, 0.5);
assert.strictEqual(sum.revised_total, 21.5);
assert.ok(!CT.canAddToPackage({ package_id: 'p1', status: 'accepted' }));
assert.ok(!CT.canAddToPackage({ status: 'void' }));
assert.ok(CT.canAddToPackage({ status: 'accepted' }));

const roundTrip = CT.exportTicketsJson([full]);
assert.ok(roundTrip.mappingNote.indexOf('placeholder') >= 0 || /MDMS-1/.test(roundTrip.mappingNote));
assert.ok(roundTrip.mapping.every(function (m) { return m.mdms1Status === 'placeholder'; }));
assert.strictEqual(roundTrip.tickets[0].TicketNumber, 'T-1');
assert.strictEqual(roundTrip.tickets[0].NetWeight, '24.00');
assert.strictEqual(roundTrip.tickets[0].Hauler, 'Shore Haul');
const csv = CT.exportTicketsCsv([full]);
assert.ok(/^TicketNumber,/.test(csv));
assert.ok(csv.indexOf('T-1') >= 0);
const backJson = CT.importTickets(JSON.stringify(roundTrip), 'plant.json');
assert.strictEqual(backJson.length, 1);
assert.strictEqual(backJson[0].ticket.ticket_no, 'T-1');
assert.strictEqual(backJson[0].ticket.hauler_name, 'Shore Haul');
assert.strictEqual(backJson[0].ticket.net_wt, '24.00');
assert.strictEqual(backJson[0].ticket.material_kind, 'asphalt');
assert.ok(!backJson[0].problems.length, backJson[0].problems.join('; '));

const backCsv = CT.importTickets(csv, 'plant.csv');
assert.strictEqual(backCsv[0].ticket.ticket_no, 'T-1');
assert.strictEqual(backCsv[0].ticket.contract, 'T202604901');
assert.ok(!backCsv[0].problems.length, backCsv[0].problems.join('; '));

const headers = ['Ticket Number', 'Hauler', 'Net Weight', 'Material Kind', 'Item No.'];
const mapping = CT.guessColumns(headers);
assert.strictEqual(mapping.ticket_no, 0);
assert.strictEqual(mapping.hauler_name, 1);
assert.strictEqual(mapping.net_wt, 2);

assert.deepStrictEqual(CT.paperLoads([full, { source: 'field_photo', ticket_no: 'P1' }]).map(function (t) { return t.ticket_no; }), ['P1']);
assert.strictEqual(CT.missingTicketRows(
  [{ truck_no: '17' }, { truck_no: '4' }],
  [{ truck_no: '17', ticket_no: 'T-1' }]
).length, 1);
const parsedExpected = CT.parseExpectedTicketList('T-1\n4\n\n17');
assert.strictEqual(parsedExpected.length, 3);
assert.strictEqual(CT.missingTicketRows(parsedExpected, [{ ticket_no: 'T-1', truck_no: '17' }]).length, 1);
assert.strictEqual(CT.missingTicketRows(parsedExpected, [{ ticket_no: 'T-1', truck_no: '17' }])[0].ticket_no, '4');
assert.strictEqual(CT.expectedTicketListKey('T201904', '2026-12-14'), JSON.stringify(['T201904', '2026-12-14']));

assert.ok(CT.reissueNeedsEngineerNotice({ status: 'accepted' }));
assert.ok(CT.reissueNeedsEngineerNotice({ status: 'rejected' }));
assert.ok(!CT.reissueNeedsEngineerNotice({ status: 'issued' }));
const draft = CT.reissueDraft(Object.assign({}, full, { id: 'abc', ticket_no: 'T-1', status: 'accepted' }), 'engineer notified');
assert.strictEqual(draft.original_ticket_id, 'abc');
assert.strictEqual(draft.reissue_of, 'T-1');
assert.strictEqual(draft.status, 'draft');

assert.ok(CT.MDMS1_PLACEHOLDER_MAP.every(function (m) { return m.mdms1 == null; }), 'do not invent MDMS-1 names');

const fs = require('fs');
const path = require('path');
const evalSql = fs.readFileSync(path.join(__dirname, '..', 'supabase/migrations/20261220_eticket_deldot.sql'), 'utf8');
const evalFix = fs.readFileSync(path.join(__dirname, '..', 'supabase/migrations/20261221_eticket_evaluate_fix.sql'), 'utf8');
assert.ok(evalSql.includes("rtrim(v_missing, ', ')"));
assert.ok(!/\$\$;,\s*''\)/.test(evalSql));
assert.ok(evalSql.includes("IF v_kind <> 'concrete' THEN"));
assert.ok(/AS \$fn\$/.test(evalSql));
assert.ok(/AS \$fn\$/.test(evalFix));
assert.ok(evalFix.includes('CREATE OR REPLACE FUNCTION public.ticket_evaluate'));
assert.ok(evalSql.includes("to_regprocedure('public.st_current_role()')"));
assert.ok(evalSql.includes('IF to_regclass(\'public.concrete_tickets\') IS NULL THEN RETURN; END IF;'));
const reviewSql = fs.readFileSync(path.join(__dirname, '..', 'supabase/migrations/20261223_eticket_review_fixes.sql'), 'utf8');
assert.ok(reviewSql.includes('AS RESTRICTIVE'));
assert.ok(reviewSql.includes('supplier role excluded'));
assert.ok(reviewSql.includes('core role excluded'));
assert.ok(reviewSql.includes('(SELECT public.st_current_role())'));
assert.ok(reviewSql.includes("COALESCE(btrim(company_id), '') = ''"));
assert.ok(reviewSql.includes('ticket_evaluate'));
assert.ok(reviewSql.includes('v_verified := (v_role = \'supplier\')'));
assert.ok(reviewSql.includes("'[]'::jsonb, NULL"));
const recSql = fs.readFileSync(path.join(__dirname, '..', 'supabase/migrations/20261218_admin_recovery_email.sql'), 'utf8');
assert.ok(recSql.includes('DROP FUNCTION IF EXISTS public.st_admin_people();'));

console.log('eticket-upgrade.test.js: mapping, missing-required, asphalt rules, import/export, packages');
