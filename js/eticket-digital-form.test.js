'use strict';
const assert = require('assert');
const CT = require('./concrete-ticket.js');

const conc = CT.emptyTicket();
assert.strictEqual(conc.material_kind, 'concrete');
const concKeys = CT.digitalFormKeys(conc);
['ticket_no', 'contract', 'contract_name', 'contractor_name', 'supplier_name', 'plant',
  'job_location', 'weighmaster_name', 'weighmaster_id', 'mix_name', 'material_type',
  'item_no', 'load_no', 'truck_no', 'hauler_name', 'legal_gvw', 'ticket_date', 'batch_time',
  'quantity_cy', 'daily_running_total', 'slump_ordered_in', 'air_pct', 'revolutions',
  'water_batched_gal', 'water_withheld_gal', 'batch_weights', 'is_calibration', 'truck_marked'
].forEach(function (k) {
  assert.ok(concKeys.indexOf(k) >= 0, 'concrete form missing ' + k);
});
assert.ok(concKeys.indexOf('gross_wt') < 0, 'concrete form hides gross tons');
assert.ok(concKeys.indexOf('net_wt') < 0, 'concrete form hides net tons');

const specNos = {};
CT.digitalFormSections(conc).concat(CT.digitalFormSections({ material_kind: 'asphalt' })).forEach(function (sec) {
  sec.fields.forEach(function (f) {
    if (f.specNo) specNos[f.specNo] = true;
  });
});
[1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 23].forEach(function (n) {
  assert.ok(specNos[n], 'spec field ' + n + ' is on the digital form');
});
assert.ok(!specNos[10], 'field 10 stays blank');
assert.ok(!specNos[22], 'field 22 Void is not a fill-in');

const asphalt = CT.normalizeRead({ material_kind: 'asphalt' });
const aKeys = CT.digitalFormKeys(asphalt);
['gross_wt', 'tare_wt', 'net_wt', 'daily_running_total', 'ticket_no'].forEach(function (k) {
  assert.ok(aKeys.indexOf(k) >= 0, 'asphalt form missing ' + k);
});
['quantity_cy', 'slump_ordered_in', 'air_pct', 'revolutions', 'water_batched_gal',
  'water_withheld_gal', 'batch_weights'].forEach(function (k) {
  assert.ok(aKeys.indexOf(k) < 0, 'asphalt form should hide ' + k);
});
assert.ok(!CT.isConcreteKind(asphalt));

// Aggregate is no longer an e-ticket material; imports flag it instead of converting it to concrete.
['aggregate', 'Aggregate', 'agg', 'stone', 'gravel'].forEach(function (kind) {
  const keys = CT.digitalFormKeys({ material_kind: kind });
  assert.ok(keys.indexOf('slump_ordered_in') < 0);
  assert.strictEqual(CT.normalizeRead({ material_kind: kind }).material_kind, 'unsupported');
  const jsonRow = CT.importJsonTickets([{ ticket_no: 'X1', material_kind: kind, net_wt: 20 }])[0];
  assert.ok(jsonRow.problems.some(function (p) { return /only Concrete and Hot Mix/.test(p); }));
  const csvRow = CT.importCsvTickets(['ticket_no,net_wt,material_kind', 'X1,20,' + kind].join('\n'))[0];
  assert.ok(csvRow.problems.some(function (p) { return /only Concrete and Hot Mix/.test(p); }));
});
['Concrete', 'Hot Mix', 'asphalt'].forEach(function (kind) {
  const row = CT.importCsvTickets(['ticket_no,net_wt,material_kind', 'X2,20,' + kind].join('\n'))[0];
  assert.deepStrictEqual(row.problems, []);
  assert.strictEqual(row.ticket.material_kind, kind === 'Concrete' ? 'concrete' : 'asphalt');
});

const typed = CT.normalizeRead({
  ticket_no: 'DT-1',
  contract: 'T202604901',
  quantity_cy: '9',
  mix_name: 'Class A',
  material_kind: 'concrete',
  slump_ordered_in: '4',
  air_pct: '6.5',
  revolutions: '70',
  water_batched_gal: '28',
  source: 'manual'
});
assert.strictEqual(typed.ticket_no, 'DT-1');
assert.strictEqual(typed.quantity_cy, '9');
assert.strictEqual(typed.source, 'manual');
assert.ok(typed.ticket_no && typed.quantity_cy, 'typed form can issue without an upload');

const mem = CT.collectFormMemory([
  { status: 'issued', contract: 'T201904', plant: 'sup_a1', owner_id: 'sup_a1', hauler_name: 'Shore Haul', truck_no: '17', mix_name_raw: 'Old Mix', weighmaster_name: 'Lee' },
  { status: 'issued', contract: 'T201904', plant: 'ACME Dover', owner_id: 'sup_a1', hauler_name: 'Other Haul', truck_no: '17' },
  { status: 'void', contract: 'VOID-1', plant: 'gone', hauler_name: 'Nope' },
  { status: 'draft', contract: 'DRAFT-1' },
  { status: 'rejected', contract: 'REJ-1' },
  { status: 'blocked', contractor_name: 'Allan Myers', job_location: 'Sta 12+00' }
]);
assert.deepStrictEqual(mem.contract, ['T201904']);
assert.deepStrictEqual(mem.plant, ['ACME Dover']);
assert.ok(mem.plant.indexOf('sup_a1') < 0, 'plant key is not suggested as the plant name');
assert.deepStrictEqual(mem.hauler_name, ['Shore Haul', 'Other Haul']);
assert.deepStrictEqual(mem.truck_no, ['17']);
assert.ok(mem.contractor_name.indexOf('Allan Myers') >= 0);
assert.ok(mem.contract.indexOf('VOID-1') < 0);
assert.ok(mem.contract.indexOf('DRAFT-1') < 0);
assert.ok(mem.contract.indexOf('REJ-1') < 0);
assert.ok(!mem.mix_name, 'ticket history does not own Mix Design ID');

const mixes = CT.approvedMixNames([
  { name: 'ACME 4500 Class A', status: 'approved' },
  { name: 'Pending Mix', status: 'pending' },
  { name: 'Rejected Mix', status: 'rejected' },
  { name: 'acme 4500 class a', status: 'approved' },
  { name: '  ', status: 'approved' },
  { name: 'Bridge Mix', status: 'approved' }
]);
assert.deepStrictEqual(mixes, ['ACME 4500 Class A', 'Bridge Mix']);

const sug = CT.digitalFormSuggestions(mem, mixes);
assert.deepStrictEqual(sug.mix_name, ['ACME 4500 Class A', 'Bridge Mix']);
assert.deepStrictEqual(sug.contract, ['T201904']);
assert.ok(sug.hauler_name.indexOf('Shore Haul') >= 0);
assert.ok(CT.FORM_MEMORY_KEYS.indexOf('mix_name') < 0, 'mix_name is approved mixes only');

const typedNew = CT.normalizeRead({ mix_name: 'Brand New Mix', contract: 'NEW-1', source: 'manual' });
assert.strictEqual(typedNew.mix_name, 'Brand New Mix');
assert.strictEqual(typedNew.contract, 'NEW-1');

console.log('eticket-digital-form.test.js: fillable SP 763520 form, asphalt hides QC, supplier memory');
