'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'deldot-borelog-v6-uscs.html'), 'utf8');

function extractFn(src, sig) {
  const i = src.indexOf(sig);
  assert.ok(i >= 0, 'missing ' + sig);
  const b = src.indexOf('{', i);
  let depth = 0;
  for (let j = b; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') {
      depth--;
      if (depth === 0) return src.slice(i, j + 1);
    }
  }
  throw new Error('unclosed ' + sig);
}

const names = [
  'function aashto(p200, p10, p40, ll, pi)',
  'function uscsClassification(data)',
];
const ctx = {};
vm.createContext(ctx);
vm.runInContext(names.map(n => extractFn(html, n)).join('\n') + '\n' + names.map(n => {
  const fn = n.replace(/^function\s+/, '').replace(/\(.*$/, '');
  return 'this.' + fn + ' = ' + fn + ';';
}).join('\n'), ctx);

const aa = ctx.aashto(21.2, 73, 47.9, null, null);
assert.ok(aa && aa.full && aa.full.indexOf('A-') === 0, 'AASHTO classifies with no Atterberg');
const fine = ctx.aashto(55, 100, 90, null, null);
assert.ok(fine.full.indexOf('A-4') === 0, 'fine soil with no Atterberg is A-4');

const uscsFineNt = ctx.uscsClassification({ fines: 60, gravel: 5, coarseSand: 10, fineSand: 25 });
assert.strictEqual(uscsFineNt.symbol, 'ML/CL');

const uscsFineNp = ctx.uscsClassification({ fines: 60, gravel: 5, coarseSand: 10, fineSand: 25, pi: 'NP', nonPlastic: true });
assert.strictEqual(uscsFineNp.symbol, 'ML');

const uscsSand = ctx.uscsClassification({ fines: 8, gravel: 10, coarseSand: 50, fineSand: 32 });
assert.ok(uscsSand.symbol.indexOf('S') === 0, 'coarse soil classifies from grain size without Atterberg');

console.log('borelog-classify.test.js: AASHTO/USCS still classify with no Atterberg');
