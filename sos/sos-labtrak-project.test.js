'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { readLabtrakSource } = require('../js/test-support/labtrak-source');

const app = fs.readFileSync(path.join(__dirname, 'sos-app.js'), 'utf8');
const start = app.indexOf('function contractKey(raw)');
const end = app.indexOf('function readCachedLabtrakProjects');
assert.ok(start > 0 && end > start, 'contract match helpers are in sos-app.js');

const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(app.slice(start, end), sandbox);

assert.strictEqual(sandbox.contractKey('T2025-061-01'), 't202506101');
assert.strictEqual(sandbox.contractKey(' T202506101 '), 't202506101');
assert.ok(sandbox.projectMatchesContract({ contract: 'T202506101' }, 'T2025-061-01'));
assert.ok(sandbox.projectMatchesContract({ contract: 'T201709502' }, 't201709502'));
assert.ok(!sandbox.projectMatchesContract({ contract: 'T201709502' }, 'T201709503'));
assert.ok(!sandbox.projectMatchesContract({ contract: 'T201709502' }, ''));

const html = readLabtrakSource();
assert.ok(/labtrak_sos_ctx/.test(html), 'LabTrak passes the open project into Source of Supply');
assert.ok(/function openSourceOfSupply\(\)/.test(html) && /labtrak_sos_ctx/.test(html.slice(
  html.indexOf('function openSourceOfSupply()'),
  html.indexOf('function openSourceOfSupply()') + 900
)), 'open Source of Supply stashes the current LabTrak contract');

console.log('OK sos-labtrak-project: contract lookup matches LabTrak projects, including hyphen variants');
