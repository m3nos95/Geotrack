'use strict';
// Redundancy cleanup PR C: shared sample lists, one Help entry, leftover screens removed.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { ROOT } = require('./test-support/labtrak-source');
const rawHtml = fs.readFileSync(path.join(ROOT, 'deldot-sampletrack.html'), 'utf8');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
let passed = 0;
function check(name, fn) { fn(); passed++; console.log('ok   ' + name); }

check('sample lists share one status and date helper', () => {
  const helpers = read('js/core/helpers.js');
  assert.ok(helpers.includes('function labtrakSampleListStatus('));
  assert.ok(helpers.includes('function labtrakSampleListDate('));
  assert.ok(helpers.includes('function labtrakSampleListSource('));
  const samples = read('js/modules/samples.js');
  assert.ok(samples.includes('labtrakSampleListBadgeHtml(s)'));
  assert.ok(samples.includes('labtrakSampleListStatus(s)'));
  assert.ok(rawHtml.includes('labtrakSampleListBadgeHtml(s'));
  assert.ok(rawHtml.includes('labtrakSampleListSource(samples)'));
  const ctx = {
    getLabWorkflowStage(sample) {
      if (sample.status === 'complete') return { key: 'complete', label: 'COMPLETE', badgeClass: 'complete' };
      if (sample.date_received) return { key: 'arrived', label: 'ARRIVED', badgeClass: 'arrived' };
      return { key: 'awaiting', label: 'AWAITING', badgeClass: 'awaiting' };
    },
    labtrakFormatDate(v, empty) { return v ? 'formatted:' + v : (empty || ''); },
  };
  vm.createContext(ctx);
  const start = helpers.indexOf('function labtrakSampleListStatus(');
  vm.runInContext(helpers.slice(start), ctx);
  assert.equal(ctx.labtrakSampleListStatus({ status: 'pending', date_received: '2026-12-19' }).label, 'ARRIVED');
  assert.equal(ctx.labtrakSampleListStatus({ status: 'complete' }).label, 'COMPLETE');
  assert.equal(ctx.labtrakSampleListDate({ date_sampled: '2026-12-18' }), 'formatted:2026-12-18');
});

check('role sample lists are still present', () => {
  for (const id of ['sampleTableBody', 'sampleQueueList', 'sl_queue_list', 'lhub_queue', 'fhub_samples', 'phoneDashRecent']) {
    assert.ok(rawHtml.includes('id="' + id + '"'), id);
  }
});

check('Help button opens one menu with the three choices', () => {
  assert.ok(rawHtml.includes('id="ltHelpMenu"'));
  assert.ok(rawHtml.includes('Guide me through this screen'));
  assert.ok(rawHtml.includes('Getting started tour'));
  assert.ok(rawHtml.includes('Help for this screen'));
  assert.ok(rawHtml.includes('onclick="toggleLabTrakHelpMenu(event)"'));
  assert.ok(!rawHtml.includes('Getting Started tour (for your role)'));
  const css = read('css/labtrak.css');
  assert.ok(css.includes('.concrete-guide-toggle { display: none !important; }'));
  assert.ok(rawHtml.includes('id="btnSoilLabGuided"'), 'old guided buttons stay in the page, hidden');
  assert.ok(read('js/core/guided-engine.js').includes('function start('));
});

check('legacy lab entry, old map screen, hidden nav and duplicate rail items are gone', () => {
  assert.ok(!rawHtml.includes('id="lab-view"'));
  assert.ok(!rawHtml.includes('id="labmap-view"'));
  assert.ok(!rawHtml.includes('hidden legacy nav'));
  assert.ok(!rawHtml.includes('ri-hotmix-hidden'));
  assert.ok(!rawHtml.includes('ri-precast-hidden'));
  assert.ok(!rawHtml.includes('ri-chemlab-hidden'));
  assert.ok(rawHtml.includes('id="editOverlay"'), 'report edit overlay kept');
  assert.ok(rawHtml.includes('id="ri-hotmix"'), 'real Hot Mix rail item kept');
  assert.ok(!rawHtml.includes('function loadSampleIntoLab('));
  assert.ok(!rawHtml.includes('function submitLabEntry('));
  assert.ok(!rawHtml.includes('function generateFromManual('));
  assert.ok(!rawHtml.includes('function generateAggregateReport('));
  assert.ok(rawHtml.includes('function finishLabGeneration('));
  assert.ok(rawHtml.includes('labtrakReportSignoff('));
  assert.ok(!rawHtml.includes("v('l_reported_by')"));
  assert.ok(rawHtml.includes("if (name === 'labmap') name = 'maptrak';"));
  assert.ok(rawHtml.includes('id="maptrak-view"'));
});

check('verified unused functions removed, doubtful ones kept', () => {
  assert.ok(!rawHtml.includes('function doGPSCapture('));
  assert.ok(!rawHtml.includes('function showPlannedModuleNotice('));
  assert.ok(!rawHtml.includes('function openR18('));
  assert.ok(!read('js/modules/maptrak.js').includes('function initLabMapView('));
  assert.ok(rawHtml.includes('function openEditOverlay('), 'kept: report edit opener');
  assert.ok(rawHtml.includes('function captureGPS('));
});

console.log(passed + ' checks passed');
