'use strict';
const assert = require('assert');
const CT = require('./concrete-ticket.js');

const blank = CT.normalizeRead({
  ticket_no: 'n/a',
  ticket_date: 'null',
  batch_time: '—',
  truck_no: '-',
  driver_name: 'none',
  quantity_cy: 'blank',
  mix_name: 'empty',
  water_batched_gal: 'NA'
});
assert.strictEqual(blank.ticket_no, '');
assert.strictEqual(blank.ticket_date, '');
assert.strictEqual(blank.batch_time, '');
assert.strictEqual(blank.truck_no, '');
assert.strictEqual(blank.driver_name, '');
assert.strictEqual(blank.quantity_cy, '');
assert.strictEqual(blank.mix_name, '');
assert.strictEqual(blank.water_batched_gal, '');

const dated = CT.normalizeRead({ ticket_date: '7/4/26', batch_time: '1:05 PM', quantity_cy: '10.5 CY', ticket_no: ' 1143 ' });
assert.strictEqual(dated.ticket_date, '2026-07-04');
assert.strictEqual(dated.batch_time, '13:05');
assert.strictEqual(dated.quantity_cy, '10.5');
assert.strictEqual(dated.ticket_no, '1143');

const iso = CT.normalizeRead({ ticket_date: '2026-07-04', batch_time: '13:05', unsure_fields: ['truck_no'] });
assert.strictEqual(iso.ticket_date, '2026-07-04');
assert.strictEqual(iso.batch_time, '13:05');
assert.deepStrictEqual(iso.unsure_fields, ['truck_no']);

assert.doesNotThrow(function () { CT.normalizeRead(null); });
assert.doesNotThrow(function () { CT.normalizeRead('garbage'); });
assert.doesNotThrow(function () { CT.normalizeRead(7); });
assert.strictEqual(CT.normalizeRead(null).ticket_no, '');

const csv = CT.parseCsv('\uFEFF"Ticket No","Qty, CY","Mix"\n"A-1","10.5","Class A"\nB-2;notthis');
assert.strictEqual(csv[0][0], 'Ticket No');
assert.strictEqual(csv[1][1], '10.5');
const semi = CT.parseCsv('Ticket;Qty\nT1;8');
assert.strictEqual(semi[0][0], 'Ticket');
assert.strictEqual(semi[1][1], '8');
const quotedNl = CT.parseCsv('Ticket,Notes\n"T3","line1\nline2"');
assert.strictEqual(quotedNl[1][1], 'line1\nline2');

const headers = ['Ticket #', 'Truck No', 'Cu Yds', 'Time Batched', 'Mix ID', 'Class', 'Water withheld', 'Slump'];
const mapping = CT.guessColumns(headers);
assert.strictEqual(mapping.ticket_no, 0);
assert.strictEqual(mapping.truck_no, 1);
assert.strictEqual(mapping.quantity_cy, 2);
assert.strictEqual(mapping.batch_time, 3);
assert.strictEqual(mapping.mix_name, 4);
assert.strictEqual(mapping.concrete_class, 5);
assert.strictEqual(mapping.water_withheld_gal, 6);
assert.strictEqual(mapping.slump_ordered_in, 7);

const rows = CT.rowsToTickets([
  ['100', '12', 'MixA'],
  ['100', '9', 'MixA'],
  ['=SUM(A1)', '4', 'MixB']
], { ticket_no: 0, quantity_cy: 1, mix_name: 2, ticket_date: 99 });
assert.ok(rows[1].problems.some(function (p) { return /duplicate/i.test(p); }));
assert.ok(rows[2].problems.some(function (p) { return /formula/i.test(p); }));

const missingMap = CT.rowsToTickets([['x']], { truck_no: 0 });
assert.ok(missingMap[0].problems.some(function (p) { return /ticket_no/.test(p); }));
assert.ok(missingMap[0].problems.some(function (p) { return /quantity_cy/.test(p); }));

const tz = 'America/New_York';
const b1 = CT.batchAt('2026-07-04', '23:40', tz);
const d1 = CT.batchAt('2026-07-05', '00:55', tz);
assert.ok(b1 && d1);
const mins = (Date.parse(d1) - Date.parse(b1)) / 60000;
assert.strictEqual(mins, 75);

const dstA = CT.batchAt('2026-03-08', '01:30', tz);
const dstB = CT.batchAt('2026-03-08', '03:30', tz);
const dstMins = (Date.parse(dstB) - Date.parse(dstA)) / 60000;
assert.strictEqual(dstMins, 60, 'spring-forward 1:30 to 3:30 is one hour');

const after = CT.batchAt('2026-07-05', '23:40', tz, d1);
assert.ok(Date.parse(after) < Date.parse(d1));

const rules90 = {
  max_batch_to_discharge_min: 90,
  time_basis: 'discharge_end',
  water_allow_mode: 'ticket_withheld',
  batch_weight_tol_pct: 2,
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

const pass90 = CT.previewFlags(ticketBase, { discharge_end_at: new Date(Date.parse(ticketBase.batch_at) + 90 * 60000).toISOString() }, rules90, mixOk);
assert.ok(!pass90.some(function (f) { return f.code === 'OVER_TIME'; }), 'exactly 90 minutes passes');

const fail901 = CT.previewFlags(ticketBase, { discharge_end_at: new Date(Date.parse(ticketBase.batch_at) + 91 * 60000).toISOString() }, rules90, mixOk);
assert.ok(fail901.some(function (f) { return f.code === 'OVER_TIME' && f.severity === 'fail'; }), '90:01 flags');

const waterOk = CT.previewFlags(ticketBase, { water_added_gal: 2 }, rules90, mixOk);
assert.ok(!waterOk.some(function (f) { return f.code === 'OVER_WATER' && f.severity === 'fail'; }));
const waterFail = CT.previewFlags(ticketBase, { water_added_gal: 3 }, rules90, mixOk);
assert.ok(waterFail.some(function (f) { return f.code === 'OVER_WATER' && f.severity === 'fail'; }));

const both = Object.assign({}, rules90, { water_allow_gal_per_cy: 0.1 });
const waterMin = CT.previewFlags(ticketBase, { water_added_gal: 1.5 }, both, mixOk);
assert.ok(waterMin.some(function (f) { return f.code === 'OVER_WATER'; }), 'smaller of withheld vs gal-per-yard');

const noAllow = CT.previewFlags(Object.assign({}, ticketBase, { water_withheld_gal: '' }), { water_added_gal: 1 }, { max_batch_to_discharge_min: 90 }, mixOk);
assert.ok(noAllow.some(function (f) { return f.code === 'OVER_WATER' && f.severity === 'warn'; }));

const noTargets = CT.previewFlags(ticketBase, {}, rules90, mixOk);
assert.ok(noTargets.some(function (f) { return f.code === 'NO_TARGETS'; }));

const withTargets = Object.assign({}, mixOk, { batchTargets: { cement_lb: 100, scm_lb: 0, water_lb: 30, fine_agg_lb: 200, coarse_agg_lb: 300 } });
const weightsOk = CT.previewFlags(Object.assign({}, ticketBase, { batch_weights: { cement_lb: 1000, scm_lb: 0, water_lb: 300, fine_agg_lb: 2000, coarse_agg_lb: 3000 } }), {}, rules90, withTargets);
assert.ok(!weightsOk.some(function (f) { return f.code === 'BATCH_WEIGHT_OFF'; }));
const weightsOff = CT.previewFlags(Object.assign({}, ticketBase, { batch_weights: { cement_lb: 1030 } }), {}, rules90, withTargets);
assert.ok(weightsOff.some(function (f) { return f.code === 'BATCH_WEIGHT_OFF'; }));

const freshOff = CT.previewFlags(ticketBase, { slump_in: 8 }, Object.assign({}, rules90, { slump_min_in: 2, slump_max_in: 5 }), mixOk);
assert.ok(freshOff.some(function (f) { return f.code === 'SLUMP_OUT'; }));
const freshNull = CT.previewFlags(ticketBase, { slump_in: 8, air_pct: 9, conc_temp_f: 95 }, rules90, mixOk);
assert.ok(!freshNull.some(function (f) { return f.code === 'SLUMP_OUT' || f.code === 'AIR_OUT' || f.code === 'TEMP_OUT'; }), 'null ranges are not checked');

const url = CT.buildTicketUrl('https://example.test/app/deldot-sampletrack.html?x=1#hash', 'abc123token');
assert.strictEqual(url, 'https://example.test/app/deldot-sampletrack.html?ticket=abc123token');
assert.deepStrictEqual(CT.parseTicketScan(url), { type: 'ticket', token: 'abc123token' });
assert.strictEqual(CT.parseTicketScan('https://example.test/app/deldot-sampletrack.html?sample=S1'), null);
assert.strictEqual(CT.parseTicketScan('https://example.test/app/deldot-sampletrack.html?ltnext=1'), null);
assert.strictEqual(CT.parseTicketScan('not a ticket'), null);
assert.deepStrictEqual(CT.parseTicketScan('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'), { type: 'ticket', token: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' });

const q = CT.queueItem('receive', 'tid', { slump_in: 4 }, 3);
assert.strictEqual(q.op, 'receive');
assert.strictEqual(q.ticket_id, 'tid');
assert.strictEqual(q.expected_version, 3);
assert.ok(q.client_op_id);
assert.ok(q.device_at);

console.log('concrete-ticket.test.js: normalize, csv, batchAt, flags, qr');
