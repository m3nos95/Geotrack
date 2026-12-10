'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { readLabtrakSource } = require('./test-support/labtrak-source');

const root = path.join(__dirname, '..');
const html = readLabtrakSource();

const start = html.indexOf('function r18NormName');
const end = html.indexOf('function r18SoilLabReporter');
assert.ok(start > 0 && end > start, 'r18 name match helpers not found');
const ctx = {};
vm.createContext(ctx);
vm.runInContext(
  html.slice(start, end) +
  '\nthis.r18MatchPerson = r18MatchPerson;\nthis.r18LastName = r18LastName;',
  ctx
);

const pack = {
  labtrak: [{ id: 'u_aaron', name: 'Aaron Wieczorek' }],
  people: [{
    id: 'r18_aaron',
    name: 'Aaron Wieczorek',
    labtrakUserId: 'u_aaron',
    assignedEquipment: ['pyc']
  }]
};

const lastOnly = ctx.r18MatchPerson('Wieczorek', pack);
assert.ok(lastOnly, 'last name on LB-44 must find the linked roster card');
assert.strictEqual(lastOnly.id, 'r18_aaron');

const full = ctx.r18MatchPerson('Aaron Wieczorek', pack);
assert.strictEqual(full && full.id, 'r18_aaron');

const rosterOnly = ctx.r18MatchPerson('Wieczorek', {
  labtrak: [],
  people: [{ id: 'r18_aaron', name: 'Aaron Wieczorek', labtrakUserId: 'u_aaron' }]
});
assert.strictEqual(rosterOnly && rosterOnly.id, 'r18_aaron', 'roster full name still matches last name on the report');

const clash = ctx.r18MatchPerson('Wieczorek', {
  labtrak: [
    { id: 'u_aaron', name: 'Aaron Wieczorek' },
    { id: 'u_bob', name: 'Bob Wieczorek' }
  ],
  people: [
    { id: 'r18_aaron', name: 'Aaron Wieczorek', labtrakUserId: 'u_aaron' },
    { id: 'r18_bob', name: 'Bob Wieczorek', labtrakUserId: 'u_bob' }
  ]
});
assert.strictEqual(clash, null, 'do not guess when two linked people share a last name');

assert.strictEqual(ctx.r18MatchPerson('Evans', pack), null);
assert.strictEqual(ctx.r18MatchPerson('', pack), null);
assert.strictEqual(ctx.r18LastName('Aaron Wieczorek Jr'), 'wieczorek');

console.log('r18-roster-match.test.js: last-name report finds unique linked roster person');
