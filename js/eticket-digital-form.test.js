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

const agg = CT.digitalFormKeys({ material_kind: 'aggregate' });
assert.ok(agg.indexOf('net_wt') >= 0);
assert.ok(agg.indexOf('slump_ordered_in') < 0);
assert.ok(agg.indexOf('air_pct') < 0);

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

console.log('eticket-digital-form.test.js: fillable SP 763520 form, asphalt hides QC');
