'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'geotrak/index.html'), 'utf8');
const reportCenter = fs.readFileSync(path.join(root, 'geo-report-center/Geo_Report_Center.html'), 'utf8');
const Layers = require(path.join(root, 'geo-report-center/layer-checks.js'));
const Drive = require(path.join(root, 'geo-report-center/drive-folder.js'));
const { readLabtrakSource } = require('./test-support/labtrak-source');
const borelog = fs.readFileSync(path.join(root, 'deldot-borelog-v6-uscs.html'), 'utf8');
const sampletrack = readLabtrakSource();

assert.ok(html.includes("GEOTRAK_BUILD = '2026.12.09-borelog-drive'"));
assert.ok(html.includes('geotrak-version" content="0.99.67"'));
assert.ok(reportCenter.includes("GEOTRAK_BUILD = '2026.12.09-borelog-drive'"));
assert.strictEqual(html.includes("GEOTRAK_BUILD = '2026.12.09-borelog-drive'"), reportCenter.includes("GEOTRAK_BUILD = '2026.12.09-borelog-drive'"));

const start = html.indexOf('async function loadDriveProject');
const end = html.indexOf('async function tryAutoOpenDrive');
assert.ok(start > 0 && end > start, 'loadDriveProject is present');
const fn = html.slice(start, end);
assert.ok(fn.includes('const pointsPromise=pullGeotrakMapPoints({ leftoverDb:null })'));
assert.ok(fn.includes('await pointsPromise'));
assert.ok(fn.includes('renderAll()'));
assert.ok(!fn.includes('await restoreCheckedDriveLayers'), 'first useful map does not wait on Drive layers');
assert.ok(fn.includes('restoreCheckedDriveLayers().catch'));
assert.ok(fn.includes('leftoverPromise.then'));
assert.ok(!/leftoverDb=normalizeDb\(JSON\.parse/.test(fn), 'leftover db.json does not block first paint');
const renderAt = fn.indexOf('renderAll()');
const loadingFalseAt = fn.indexOf('projectLoading=false');
const restoreAt = fn.indexOf('restoreCheckedDriveLayers().catch');
assert.ok(renderAt >= 0 && loadingFalseAt > renderAt, 'map paints before projectLoading clears');
assert.ok(restoreAt > loadingFalseAt, 'layer restore starts after the map is usable');

assert.ok(html.includes('GeoLayers.restorePlan'));
assert.ok(html.includes('GeoLayers.runPool'));
assert.ok(html.includes('restoreDriveFileBatch'));
assert.ok(html.includes('plan.now') && html.includes('plan.later'));
assert.ok(html.includes('too large to draw in the browser'));
assert.ok(html.includes('Statewide GeoJSON stays on Drive'));
assert.ok(html.includes('downloadLeftoverDriveDb'));
assert.ok(html.includes('downloadLeftoverDriveOverlay'));
assert.ok(html.includes('borelog-drive.js'));
assert.ok(Drive.catalogFor(
  [{ id: 'db1', name: 'db.json', mimeType: 'application/json', size: '12' }],
  [{ id: 'soils', name: 'soils.geojson', mimeType: 'application/geo+json', size: String(2 * 1024 * 1024 * 1024) }]
).downloadIds[0] === 'db1');

const catalog = [
  { id: 's1', name: 'soils.geojson', size: 2000000000 },
  { id: 'w', name: 'dgir_wells.json', size: 4000 }
];
const plan = Layers.restorePlan(catalog, ['soils', 'dgir_wells']);
assert.deepStrictEqual(plan.now.map(f => f.id), ['w']);
assert.ok(plan.tooLarge.some(f => f.id === 's1'));

assert.strictEqual(borelog.includes('restoreCheckedDriveLayers'), false, 'do not edit BoreLog');
assert.strictEqual(sampletrack.includes('restoreCheckedDriveLayers'), false, 'do not edit LabTrak');
assert.ok(!html.includes('cursor/photograph-camera-or-file'));
assert.ok(!html.includes('20261116_geotrak_lab_borings'));

console.log('geotrak-layers-speed ok');
